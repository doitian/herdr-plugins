// cc-sync's GitHub GraphQL query and what to read out of its answers, including answers from another host's `gh`
// for repositories this host's token can't see. No Herdr imports: test/github.test.mjs runs this under Node, while
// github.js runs `gh`.

const LABELS = "labels(first: 10) { nodes { name color } }";
export const PR = `number title url isDraft state reviewDecision headRefName repository { nameWithOwner } author { login } ${LABELS}
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;
// GitHub gives a label's colour as six hex digits.
const labels = (n) => (n.labels?.nodes ?? []).map((l) => ({ name: l.name, color: l.color ? `#${l.color}` : null }));
const CI = { SUCCESS: "pass", FAILURE: "fail", ERROR: "fail", PENDING: "pending", EXPECTED: "pending" };
const REVIEW = { APPROVED: "approved", CHANGES_REQUESTED: "changes", REVIEW_REQUIRED: "required" };

const pr = (n) => ({
  number: n.number, title: n.title, url: n.url, repo: n.repository?.nameWithOwner ?? "", branch: n.headRefName ?? "",
  author: n.author?.login ?? "", labels: labels(n),
  state: n.state === "OPEN" ? (n.isDraft ? "draft" : "open") : String(n.state ?? "").toLowerCase(),
  review: REVIEW[n.reviewDecision] ?? null,
  ci: CI[n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? "none",
});

// Query fields for one alias per branch, b0, b1, … in the order given.
export const branchFields = (branches, prFields = PR) => branches.map(({ repo, branch }, i) => {
  const [owner, name] = repo.split("/");
  return `b${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
        pullRequests(headRefName: ${JSON.stringify(branch)}, first: 1, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ${prFields} } } }`;
}).join("\n");

// The branches an answer left unanswered (its error names the alias, or its repository is null), or all of them when
// there was no answer at all.
export const unanswered = (body, branches) => {
  const failed = new Set((body?.errors ?? []).map((e) => e?.path?.[0]).filter(Boolean));
  return branches.filter((_, i) => !body?.data || failed.has(`b${i}`) || body.data[`b${i}`] == null);
};

// Branches checked out on other machines, by the machine whose `gh` can ask for them.
export const byHost = (branches) => {
  const out = new Map();
  for (const b of branches) if (b.on) out.set(b.on, [...(out.get(b.on) ?? []), b]);
  return out;
};

// The PR nodes of the branch aliases in one answer.
export const branchNodes = (data, branches) =>
  branches.flatMap((_, i) => data?.[`b${i}`]?.pullRequests?.nodes ?? []).filter((n) => n?.number);

// Ask every other machine, in parallel, for the branches this answer left unanswered; `ask(query, on)` runs `gh`
// there. Returns those machines' PR nodes and the branches neither host answered.
export async function resolveUnanswered(ask, body, branches, prFields) {
  const missing = unanswered(body, branches);
  const unresolved = missing.filter((b) => !b.on);
  const nodes = [];
  await Promise.all([...byHost(missing)].map(async ([on, list]) => {
    let remote = null;
    try { remote = await ask(`query {\n${branchFields(list, prFields)}\n}`, on); } catch { /* unanswered below */ }
    if (remote) nodes.push(...branchNodes(remote.data, list));
    unresolved.push(...unanswered(remote, list));
  }));
  return { nodes, unresolved };
}

// Keep the PRs last known for branches neither this host nor their own machine could answer for, so a machine that
// is out of reach doesn't drop its agents' PRs from the list.
export const keepPrevious = (prs, branches, previous) => {
  for (const p of previous ?? []) {
    if (!p?.number || prs.some((q) => q.url === p.url)) continue;
    if (branches.some((b) => (b.branch ?? "") === (p.branch ?? "") && (!b.repo || (p.repo ?? "").toLowerCase() === b.repo.toLowerCase())))
      prs.push(p);
  }
  return prs;
};

// The shared "cc.github" from one local answer through `ask(query, on)` and any machine asked for unanswered
// branches. reviews "direct": PRs that ask for you by name; "all" adds your teams' requests, which can be dozens.
// branches: [{ repo: "owner/name", branch, on }], `on` naming the machine it is checked out on (null here).
// previous: the last answer's shared state, whose PRs stay when their branch can't be asked about now.
export async function githubData(reviews, branches, previous, ask) {
  const asked = reviews === "all" ? "review-requested:@me" : "user-review-requested:@me";
  const query = `query {
    reviews: search(query: "is:open is:pr ${asked} archived:false", type: ISSUE, first: 30) { nodes { ... on PullRequest { ${PR} } } }
    issues: search(query: "is:open is:issue assignee:@me archived:false", type: ISSUE, first: 50) {
      nodes { ... on Issue { number title url body repository { nameWithOwner } ${LABELS} } } }
    prs: search(query: "is:pr author:@me archived:false sort:updated-desc", type: ISSUE, first: 50) { nodes { ... on PullRequest { ${PR} } } }
    ${branchFields(branches)}
  }`;
  const body = await ask(query, null), data = body.data;
  const nodes = (key) => (data[key]?.nodes ?? []).filter((n) => n?.number);
  const prs = nodes("prs").map(pr);
  const add = (list) => { for (const n of list) if (n?.number && !prs.some((p) => p.url === n.url)) prs.push(pr(n)); };
  add(branchNodes(data, branches));
  // The aliases this host couldn't see: ask their machines, in parallel, and only for those.
  const { nodes: remoteNodes, unresolved } = await resolveUnanswered(ask, body, branches, PR);
  add(remoteNodes);
  keepPrevious(prs, unresolved, previous?.prs);
  return {
    issues: nodes("issues").map((n) => {
      const repo = n.repository?.nameWithOwner ?? "";
      return { provider: "github", identifier: `${repo}#${n.number}`, number: n.number, repo, title: n.title, url: n.url,
        state: "Open", stateType: "unstarted", description: (n.body ?? "").slice(0, 600), labels: labels(n) };
    }),
    reviews: nodes("reviews").map((n) => {
      const p = pr(n);
      return { provider: "review", identifier: `${p.repo}#${p.number}`, number: p.number, repo: p.repo, title: p.title, url: p.url,
        branch: p.branch, author: p.author, labels: p.labels, pr: p };
    }),
    prs,
  };
}
