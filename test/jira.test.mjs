import { test } from "node:test";
import assert from "node:assert/strict";
import { epicOf, withEpics, sprintIssues } from "../mods/cc-sync/jira.js";

const issue = (identifier, level, parent = "") => ({ identifier, level, parent });
const known = (...issues) => new Map(issues.map((issue) => [issue.identifier, issue]));

// A Jira issue as its search API returns it, for the tests that go through sprintIssues.
const raw = (key, level, parent) => ({ key, fields: { summary: key, status: { name: "To Do", statusCategory: { key: "new" } },
  issuetype: { hierarchyLevel: level }, project: { name: "Solo" }, ...(parent ? { parent: { key: parent } } : {}) } });
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

// Answers Jira's reads with `handler` (given a search's JQL) and remembers the JQLs; no answer is an empty search.
function stubJira(handler) {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/rest/api/3/field")) return reply(200, []);
    const jql = JSON.parse(init.body).jql, answer = handler(jql);
    calls.push(jql);
    return answer ?? reply(200, { isLast: true, issues: [] });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const CONFIG = { site: "https://jira.example.com", email: "a", apiToken: "b" };

test("a Jira ticket's parent is the epic its parent field names", () => {
  assert.equal(epicOf(issue("SC-2", 0, "SC-1"), known(issue("SC-1", 1))), "SC-1");
});

test("an epic is nobody's child, and a ticket without a parent has none", () => {
  assert.equal(epicOf(issue("SC-1", 1, "SC-9"), known(issue("SC-9", 1))), "");
  assert.equal(epicOf(issue("SC-2", 0), known()), "");
});

test("a Sub-task takes its Story's epic, not the Story itself", () => {
  const map = known(issue("SC-1", 1), issue("SC-2", 0, "SC-1"));
  assert.equal(epicOf(issue("SC-3", -1, "SC-2"), map), "SC-1");
});

test("a parent Jira did not return leaves no parent", () => {
  assert.equal(epicOf(issue("SC-3", -1, "SC-2"), known()), "");
});

test("the tickets' epics are read too and added to the list", async () => {
  const issues = [issue("SC-2", 0, "SC-1"), issue("SC-3", -1, "SC-2")];
  const read = async (_cfg, keys) => new Map(keys.map((key) => [key, issue(key, 1)]));
  const all = await withEpics(undefined, issues, read);
  assert.deepEqual(all.map((i) => [i.identifier, i.parent]), [["SC-2", "SC-1"], ["SC-3", "SC-1"], ["SC-1", ""]]);
});

test("an epic already in the list is not read again", async () => {
  const issues = [issue("SC-1", 1), issue("SC-2", 0, "SC-1")];
  const read = async (_cfg, keys) => { assert.deepEqual(keys, []); return new Map(); };
  const all = await withEpics(undefined, issues, read);
  assert.deepEqual(all.map((i) => [i.identifier, i.parent]), [["SC-1", ""], ["SC-2", "SC-1"]]);
});

test("a lookup that fails leaves the tickets without a parent", async () => {
  const all = await withEpics(undefined, [issue("SC-3", -1, "SC-2")], async () => new Map());
  assert.deepEqual(all.map((i) => [i.identifier, i.parent]), [["SC-3", ""]]);
});

test("sprintIssues reads the tickets' epics, one key at a time when Jira refuses the batch", async () => {
  const jira = stubJira((jql) => {
    if (jql.startsWith("assignee = currentUser()"))
      return reply(200, { isLast: true, issues: [raw("SC-2", 0, "SC-1"), raw("SC-3", 0, "SC-4"), raw("SC-5", -1, "SC-2")] });
    if (jql === "key in (SC-1, SC-4)") return reply(400, { errorMessages: ["An issue with key 'SC-0' does not exist"] });
    if (jql === "key in (SC-1)") return reply(200, { isLast: true, issues: [raw("SC-1", 1)] });
    if (jql === "key in (SC-4)") return reply(200, { isLast: true, issues: [raw("SC-4", 1)] });
  });
  try {
    const issues = await sprintIssues(CONFIG, []);
    assert.deepEqual(issues.map((i) => [i.identifier, i.level, i.parent]),
      [["SC-2", 0, "SC-1"], ["SC-3", 0, "SC-4"], ["SC-5", -1, "SC-1"], ["SC-1", 1, ""], ["SC-4", 1, ""]]);
    assert.ok(jira.calls.includes("key in (SC-1, SC-4)"));
    assert.ok(jira.calls.includes("key in (SC-1)") && jira.calls.includes("key in (SC-4)"));
  } finally { jira.restore(); }
});

test("a linked issue outside the sprint is read with the epic above its Story", async () => {
  const jira = stubJira((jql) => {
    if (jql.includes("OR key in (SC-9)")) return reply(200, { isLast: true, issues: [raw("SC-9", -1, "SC-8")] });
    if (jql === "key in (SC-8)") return reply(200, { isLast: true, issues: [raw("SC-8", 0, "SC-7")] });
    if (jql === "key in (SC-7)") return reply(200, { isLast: true, issues: [raw("SC-7", 1)] });
  });
  try {
    const issues = await sprintIssues(CONFIG, ["SC-9"]);
    assert.deepEqual(issues.map((i) => [i.identifier, i.parent]), [["SC-9", "SC-7"], ["SC-7", ""]]);
    assert.ok(jira.calls.some((jql) => jql.startsWith("(assignee = currentUser()")));
  } finally { jira.restore(); }
});

test("a parent read that fails as a whole fails the read, so the last good list stands", async () => {
  const jira = stubJira((jql) => {
    if (jql.startsWith("assignee = currentUser()")) return reply(200, { isLast: true, issues: [raw("SC-2", 0, "SC-1")] });
    if (jql === "key in (SC-1)") return reply(500, { message: "boom" });
  });
  try {
    await assert.rejects(sprintIssues(CONFIG, []), /Jira answered 500: boom/);
  } finally { jira.restore(); }
});
