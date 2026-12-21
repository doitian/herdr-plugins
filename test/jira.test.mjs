import { test } from "node:test";
import assert from "node:assert/strict";
import { epicOf, withEpics, sprintIssues, jiraTime, timeInfo, logWork, sameWorklog } from "../mods/cc-sync/jira.js";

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

// Answers every Jira call by its path, and remembers what was asked.
function stubPaths(handler) {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(CONFIG.site, ""), body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method ?? "GET", body });
    return handler(path, body) ?? reply(404, { errorMessages: ["unexpected"] });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const ME = { accountId: "me" };

test("a worklog's time is local time with its offset", () => {
  assert.equal(jiraTime(Date.UTC(2026, 11, 15, 1, 0, 0, 0), 480), "2026-12-15T09:00:00.000+0800");
  assert.equal(jiraTime(Date.UTC(2026, 11, 15, 1, 0, 0, 0), -330), "2026-12-14T19:30:00.000-0530");
  assert.equal(jiraTime(Date.UTC(2026, 11, 15, 1, 0, 0, 0), 0), "2026-12-15T01:00:00.000+0000");
});

test("a ticket with an empty timetracking tracks time, and one without the field doesn't", async () => {
  const stub = stubPaths((path) => {
    if (path === "/rest/api/3/myself") return reply(200, ME);
    if (path === "/rest/api/3/search/jql") return reply(200, { issues: [
      { key: "SC-1", fields: { summary: "One", timetracking: {}, assignee: { accountId: "me", displayName: "Me" } } },
      { key: "SC-2", fields: { summary: "Two", timetracking: { timeSpentSeconds: 21600, remainingEstimateSeconds: 7200, originalEstimateSeconds: 7200 }, assignee: { accountId: "someone", displayName: "Alice" } } },
      { key: "SC-3", fields: { summary: "Three", assignee: null } },
    ] });
    if (path.startsWith("/rest/api/3/issue/SC-2/worklog")) return reply(200, { total: 2, worklogs: [
      { id: "1", author: { accountId: "me" }, started: "2026-12-15T09:00:00.000+0800", timeSpentSeconds: 3600 },
      { id: "2", author: { accountId: "someone" }, started: "2026-12-15T10:00:00.000+0800", timeSpentSeconds: 1800 },
    ] });
    if (path.startsWith("/rest/api/3/issue/SC-1/worklog")) return reply(200, { total: 0, worklogs: [] });
    return null;
  });
  try {
    const { issues } = await timeInfo(CONFIG, ["SC-1", "SC-2", "SC-3"], 1000);
    assert.equal(issues["SC-1"].tracking, true);
    assert.equal(issues["SC-1"].assignedToMe, true);
    assert.equal(issues["SC-1"].mineSeconds, 0);
    assert.deepEqual([issues["SC-2"].tracking, issues["SC-2"].assignedToMe, issues["SC-2"].assignee, issues["SC-2"].spentSeconds, issues["SC-2"].mineSeconds, issues["SC-2"].title], [true, false, "Alice", 21600, 3600, "Two"]);
    assert.equal(issues["SC-3"].tracking, false);
    assert.equal(issues["SC-3"].assignedToMe, false);
    assert.equal(issues["SC-3"].assignee, "");
    assert.ok(stub.calls.some((c) => c.path.startsWith("/rest/api/3/issue/SC-2/worklog?startedAfter=1000")));
    assert.ok(!stub.calls.some((c) => c.path.startsWith("/rest/api/3/issue/SC-3/worklog")));
  } finally { stub.restore(); }
});

test("logging work posts one worklog that lowers the remaining estimate, with the comment as ADF", async () => {
  const stub = stubPaths((path, body) => {
    if (path === "/rest/api/3/myself") return reply(200, ME);
    if (path === "/rest/api/3/issue/SC-9?fields=assignee") return reply(200, { fields: { assignee: ME } });
    if (path.startsWith("/rest/api/3/issue/SC-9/worklog?startedAfter=")) return reply(200, { total: 0, worklogs: [] });
    if (path === "/rest/api/3/issue/SC-9/worklog?adjustEstimate=auto") return reply(201, { id: "77", ...body });
    return null;
  });
  try {
    const started = Date.UTC(2026, 11, 15, 1);
    assert.deepEqual(await logWork(CONFIG, "SC-9", { seconds: 5400, started, comment: "- Fixed it" }), { id: "77" });
    const post = stub.calls.find((c) => c.method === "POST");
    assert.equal(post.body.timeSpentSeconds, 5400);
    assert.equal(post.body.started, jiraTime(started));
    assert.equal(post.body.comment.type, "doc");
  } finally { stub.restore(); }
});

test("logging work refuses an issue not assigned to you", async () => {
  for (const assignee of [null, { accountId: "someone" }]) {
    const stub = stubPaths((path) => {
      if (path === "/rest/api/3/myself") return reply(200, ME);
      if (path === "/rest/api/3/issue/SC-9?fields=assignee") return reply(200, { fields: { assignee } });
      return null;
    });
    try {
      await assert.rejects(logWork(CONFIG, "SC-9", { seconds: 3600, started: Date.UTC(2026, 11, 15, 1) }), /not assigned to you/);
      assert.ok(!stub.calls.some((c) => c.method === "POST"));
    } finally { stub.restore(); }
  }
});

test("a worklog you already have is not posted again", async () => {
  const started = Date.UTC(2026, 11, 15, 1);
  const stub = stubPaths((path) => {
    if (path === "/rest/api/3/myself") return reply(200, ME);
    if (path === "/rest/api/3/issue/SC-9?fields=assignee") return reply(200, { fields: { assignee: ME } });
    if (path.startsWith("/rest/api/3/issue/SC-9/worklog?startedAfter=")) return reply(200, { total: 1, worklogs: [
      { id: "5", author: { accountId: "me" }, started: new Date(started + 20_000).toISOString(), timeSpentSeconds: 5400 }] });
    return null;
  });
  try {
    assert.deepEqual(await logWork(CONFIG, "SC-9", { seconds: 5400, started }), { skipped: true });
    assert.ok(!stub.calls.some((c) => c.method === "POST"));
  } finally { stub.restore(); }
  assert.equal(sameWorklog([{ seconds: 5400, started }], { seconds: 3600, started }), false);
  assert.equal(sameWorklog([{ seconds: 5400, started }], { seconds: 5400, started: started + 120_000 }), false);
});

test("timeInfo gives a ticket's title, state, labels and link for the standup's rows", async () => {
  const stub = stubPaths((path) => {
    if (path === "/rest/api/3/myself") return reply(200, ME);
    if (path === "/rest/api/3/search/jql") return reply(200, { issues: [{ key: "SC-5", fields: { summary: "Five", status: { name: "Closed" }, labels: ["work"] } }] });
    return null;
  });
  try {
    const { issues } = await timeInfo(CONFIG, ["SC-5"], 0);
    assert.deepEqual([issues["SC-5"].title, issues["SC-5"].state, issues["SC-5"].labels, issues["SC-5"].url], ["Five", "Closed", ["work"], "https://jira.example.com/browse/SC-5"]);
    assert.deepEqual(stub.calls.find((c) => c.path === "/rest/api/3/search/jql").body.fields, ["summary", "status", "labels", "timetracking", "assignee"]);
  } finally { stub.restore(); }
});
