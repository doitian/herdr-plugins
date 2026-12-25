// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { branchFields, unanswered, byHost, branchNodes, resolveUnanswered, keepPrevious, githubData } from "../mods/cc-sync/github-query.js";

const FIELDS = "number";
const branch = (repo, name, on = null) => ({ repo, branch: name, on });

test("branch aliases ask each remote of a branch's checkout for its newest PR of that branch", () => {
  const query = branchFields([branch("acme/api", "eng-1-fix")], FIELDS);
  assert.match(query, /^b0: repository\(owner: "acme", name: "api"\)/);
  assert.match(query, /pullRequests\(headRefName: "eng-1-fix", first: 1/);
});

test("a partial GraphQL answer leaves only the inaccessible aliases unanswered", () => {
  const branches = [branch("acme/api", "a"), branch("org/private", "b"), branch("acme/web", "c")];
  const body = {
    data: { b0: { pullRequests: { nodes: [{ number: 1 }] } }, b1: null, b2: { pullRequests: { nodes: [] } } },
    errors: [{ path: ["b1"], message: "SAML" }],
  };
  assert.deepEqual(unanswered(body, branches), [branches[1]]);
  // No answer at all leaves every branch unanswered.
  assert.deepEqual(unanswered(null, branches), branches);
});

test("unanswered branches on other machines are grouped by their machine, local ones left out", () => {
  const branches = [branch("acme/api", "a"), branch("acme/api", "b", "d9l"), branch("acme/web", "c", "d9l")];
  assert.deepEqual([...byHost(branches)].map(([on, list]) => [on, list.map((b) => b.branch)]), [["d9l", ["b", "c"]]]);
});

test("branch PR nodes come from every answered alias", () => {
  const branches = [branch("acme/api", "a"), branch("acme/web", "c")];
  const data = { b0: { pullRequests: { nodes: [{ number: 1 }] } }, b1: null };
  assert.deepEqual(branchNodes(data, branches), [{ number: 1 }]);
});

test("a branch no host could ask about keeps the PR last known for that branch and repo", () => {
  const kept = { number: 4, url: "u4", repo: "Acme/API", branch: "a" };
  const other = { number: 5, url: "u5", repo: "acme/api", branch: "b" };
  const prs = [];
  keepPrevious(prs, [branch("acme/api", "a"), branch("acme/api", "b")], [kept, other, { ...kept }]);
  assert.deepEqual(prs.map((p) => p.url), ["u4", "u5"]);
  // A branch answered with no PR drops the one last known for it; it is not unresolved.
  assert.deepEqual(keepPrevious([], [], [kept]), []);
});

test("unanswered remote branches are asked of their own machine with aliases for that subset only", async () => {
  const branches = [branch("acme/api", "local-ok"), branch("org/private", "remote-branch", "d9l")];
  const localBody = { data: { b0: { pullRequests: { nodes: [{ number: 1 }] } }, b1: null },
    errors: [{ path: ["b1"], message: "SAML" }] };
  const asked = [];
  const ask = async (query, on) => {
    asked.push([on, query]);
    assert.match(query, /^query \{\n *b0: repository\(owner: "org", name: "private"\)/);
    assert.doesNotMatch(query, /acme/);
    return { data: { b0: { pullRequests: { nodes: [{ number: 5044, url: "u5044" }] } } } };
  };
  const { nodes, unresolved } = await resolveUnanswered(ask, localBody, branches, FIELDS);
  assert.deepEqual(asked.map(([on]) => on), ["d9l"]);
  assert.deepEqual(nodes, [{ number: 5044, url: "u5044" }]);
  assert.deepEqual(unresolved, []);
});

test("a remote machine that doesn't answer leaves the branch unresolved and its old PR kept", async () => {
  const branches = [branch("org/private", "remote-branch", "d9l")];
  const localBody = { data: { b0: null }, errors: [{ path: ["b0"] }] };
  const { nodes, unresolved } = await resolveUnanswered(async () => { throw new Error("unreachable"); }, localBody, branches, FIELDS);
  assert.deepEqual(nodes, []);
  assert.deepEqual(unresolved, branches);
});

test("the GitHub answer includes a remote agent's branch PR that this host's token couldn't see", async () => {
  const prNode = { number: 5044, title: "SC-15672", url: "u5044", headRefName: "SC-15672", state: "MERGED",
    repository: { nameWithOwner: "Gradual-Inc/gradual-platform" }, author: { login: "doitian" } };
  const localBody = { data: { issues: { nodes: [] }, reviews: { nodes: [] }, prs: { nodes: [] }, b0: null },
    errors: [{ path: ["b0"], message: "SAML" }] };
  const ask = async (query, on) => on === "d9l"
    ? { data: { b0: { pullRequests: { nodes: [prNode] } } } }
    : localBody;
  const branches = [branch("Gradual-Inc/gradual-platform", "SC-15672", "d9l")];
  const data = await githubData("direct", branches, { prs: [{ number: 1, url: "old", repo: "x/y", branch: "old" }] }, ask);
  assert.deepEqual(data.prs.map((p) => [p.number, p.repo, p.branch, p.state]), [[5044, "Gradual-Inc/gradual-platform", "SC-15672", "merged"]]);
});

test("a branch answered with no PR drops the previous one instead of keeping it", async () => {
  const localBody = { data: { issues: { nodes: [] }, reviews: { nodes: [] }, prs: { nodes: [] }, b0: null },
    errors: [{ path: ["b0"] }] };
  const ask = async (query, on) => on === "d9l"
    ? { data: { b0: { pullRequests: { nodes: [] } } } }
    : localBody;
  const branches = [branch("acme/api", "old-branch", "d9l")];
  const previous = { prs: [{ number: 1, url: "old", repo: "acme/api", branch: "old-branch" }] };
  const data = await githubData("direct", branches, previous, ask);
  assert.deepEqual(data.prs, []);
});
