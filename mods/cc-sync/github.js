// GitHub through `gh`: the issues assigned to you, the PRs that ask for your review, your own recent PRs, and the
// newest PR of every branch checked out in a terminal (someone else's, or an old one of yours). A branch checked out
// on another machine is asked of that machine's `gh` too when this host's token can't see its repository (an org
// with SAML, for one), since that machine may be signed in to it.

import { exec } from "herdr";
import { githubData } from "./github-query.js";

// A request that got no answer (a dropped connection) is sent again.
const ATTEMPTS = 3;

// A GraphQL request through `gh`, on this computer or `on` another machine. A repo you can't see makes gh exit 1
// with the rest of the answer intact, so the answer counts, not the exit code.
async function ask(query, on) {
  // Another machine gets a shorter wait; an unreachable one rejects at once, while a dropped request still retries.
  let r, body = null;
  for (let attempt = 0; attempt < ATTEMPTS && !body?.data; attempt++) {
    r = await exec("gh", ["api", "graphql", "-f", `query=${query}`], { timeout: on ? 15_000 : 30_000, ...(on ? { on } : {}) });
    try { body = JSON.parse(r.stdout); } catch {}
  }
  if (!body?.data) throw new Error((r?.stderr || r?.stdout || "gh api graphql failed").trim().split("\n")[0]);
  return body;
}

// reviews "direct": PRs that ask for you by name; "all" adds your teams' requests, which can be dozens.
// branches: [{ repo: "owner/name", branch, on }], `on` naming the machine it is checked out on (null here).
// previous: the last answer's shared state, whose PRs stay when their branch can't be asked about now.
export async function github(reviews, branches = [], previous = null) {
  return githubData(reviews, branches, previous, ask);
}

// The whole issue for Start's first message, in the shape linear.js and jira.js return.
export async function fullIssue(item) {
  let r;
  for (let attempt = 0; attempt < ATTEMPTS && r?.code !== 0; attempt++)
    r = await exec("gh", ["issue", "view", String(item.number), "-R", item.repo, "--json", "body,comments"], { timeout: 30_000 });
  if (r.code !== 0) throw new Error((r.stderr || "gh issue view failed").trim().split("\n")[0]);
  const data = JSON.parse(r.stdout);
  return {
    description: data.body ?? "",
    comments: (data.comments ?? []).map((c) => ({ body: c.body ?? "", createdAt: c.createdAt, author: { name: c.author?.login ?? "" } })),
    partial: false,
  };
}
