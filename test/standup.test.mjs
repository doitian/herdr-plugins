// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spans, union, totalMs, clip, roundUp, parseDuration, formatDuration, ticketOf, keyIn, included, ruleMatches, rows, timeRows, canLog, noLogReason, standupMarkdown, MINUTE } from "../mods/cc-tasks/standup.js";

const at = (h, m = 0) => Date.UTC(2026, 11, 15, h, m);
const jira = (identifier, extra = {}) => ({ provider: "jira", identifier, title: identifier, url: `https://x/browse/${identifier}`, labels: [], ...extra });
const linear = (identifier, labels = []) => ({ provider: "linear", identifier, title: identifier, labels });

test("times close together are one span, padded past its last time", () => {
  assert.deepEqual(spans([at(9), at(9, 10), at(9, 20), at(10, 0)], 15 * MINUTE, 5 * MINUTE),
    [[at(9), at(9, 25)], [at(10), at(10, 5)]]);
});

test("a gap of exactly the limit still joins, and the order and repeats don't matter", () => {
  assert.deepEqual(spans([at(9, 15), at(9), at(9)], 15 * MINUTE, 0), [[at(9), at(9, 15)]]);
});

test("two agents on one ticket at once count that time once", () => {
  const merged = union([[[at(9), at(10)]], [[at(9, 30), at(11)], [at(12), at(12, 30)]]]);
  assert.deepEqual(merged, [[at(9), at(11)], [at(12), at(12, 30)]]);
  assert.equal(totalMs(merged), 150 * MINUTE);
});

test("spans are cut to the window", () => {
  assert.deepEqual(clip([[at(8), at(9)], [at(10), at(11)]], at(8, 30), at(10, 30)), [[at(8, 30), at(9)], [at(10), at(10, 30)]]);
});

test("time to log rounds up to the step", () => {
  assert.equal(roundUp(61 * MINUTE, 15 * MINUTE), 75 * MINUTE);
  assert.equal(roundUp(60 * MINUTE, 15 * MINUTE), 60 * MINUTE);
  assert.equal(roundUp(7, 0), 7);
});

test("durations read as typed and are written as Jira writes them", () => {
  assert.equal(parseDuration("1h 30m"), 5400);
  assert.equal(parseDuration("1h30m"), 5400);
  assert.equal(parseDuration("90m"), 5400);
  assert.equal(parseDuration("1.5h"), 5400);
  assert.equal(parseDuration("45"), 2700);
  assert.equal(parseDuration(""), null);
  assert.equal(parseDuration("soon"), null);
  assert.equal(parseDuration("h"), null);
  assert.equal(formatDuration(5400), "1h 30m");
  assert.equal(formatDuration(7200), "2h");
  assert.equal(formatDuration(2700), "45m");
  assert.equal(formatDuration(0), "0m");
});

const tasks = [{ key: "SC-12", title: "Fix", item: jira("SC-12") }, { key: "SOL-8", title: "Switch", item: linear("SOL-8") }];

test("a link by hand wins over the branch, and none keeps the work on no task", () => {
  const piece = { machine: null, cwd: "/w", branch: "sc-12-fix" };
  assert.equal(ticketOf(piece, { tasks, links: { ":/w": "SOL-8" } }), "SOL-8");
  assert.equal(ticketOf(piece, { tasks, links: { ":/w": "none" } }), null);
  assert.equal(ticketOf(piece, { tasks }), "SC-12");
});

test("a branch with a known prefix names a ticket no longer listed, before the folder's task", () => {
  const piece = { machine: "mac2", cwd: "/w", branch: "sc-99-done" };
  assert.equal(ticketOf(piece, { tasks, prefixes: { SC: "jira" }, homes: { "mac2:/w": "SOL-8" } }), "SC-99");
  assert.equal(ticketOf({ ...piece, branch: "" }, { tasks, prefixes: { SC: "jira" }, homes: { "mac2:/w": "SOL-8" } }), "SOL-8");
  assert.equal(ticketOf({ ...piece, branch: "main" }, { tasks }), null);
  assert.equal(keyIn("feature/SC-1234_x", { SC: "jira" }), "SC-1234");
  assert.equal(keyIn("disc-12", { SC: "jira" }), null);
});

test("include rules narrow only the source they name, and exclude rules take tasks out", () => {
  const filter = { include: [{ source: "linear", team: "SOL", labels: ["work"] }], exclude: [{ source: "linear", team: "LOG" }] };
  assert.equal(included(linear("SOL-1", [{ name: "Work" }]), filter), true);
  assert.equal(included(linear("SOL-2", ["home"]), filter), false);
  assert.equal(included(linear("LOG-3", ["work"]), filter), false);
  assert.equal(included(jira("SC-1"), filter), true);
  assert.equal(included(null, filter), true);
  assert.equal(included(null, { exclude: [{ source: "none" }] }), false);
  assert.equal(included(jira("SC-1"), { include: [{ team: "ENG" }] }), false);
  assert.equal(ruleMatches({ repo: "fiber" }, { provider: "github", identifier: "x", repo: "org/fiber" }), true);
});

const host = (machine, sessions, commits = []) => ({ machine, sessions, commits });
const piece = (branch, times, person = [], cwd = "/w") => ({ cwd, branch, at: times, person, text: "work", edits: [] });

test("rows add up each task's spans across agents and machines, and the rest is other", () => {
  const activity = [
    host(null, [{ agent: "Claude Code", file: "a", pieces: [piece("sc-12-fix", [at(9), at(9, 10)], [at(9)])] },
      { agent: "pi", file: "b", pieces: [piece("main", [at(11)])] }]),
    host("mac2", [{ agent: "Claude Code", file: "c", pieces: [piece("sc-12-fix", [at(9, 5), at(9, 40)])] }],
      [{ cwd: "/w", repo: "w", hash: "abc", at: at(9, 30), ref: "sc-12-fix", subject: "SC-12: fix" }]),
  ];
  const made = rows(activity, { tasks, since: at(0), until: at(23), gapMinutes: 15, padMinutes: 5 });
  // 9:00–9:15 here, 9:05–9:10 and 9:40–9:45 on mac2: 20 minutes once overlaps are merged.
  assert.deepEqual(made.rows.map((r) => [r.key, r.activeMs / MINUTE, r.youMs / MINUTE, r.commits.length]), [["SC-12", 20, 5, 1]]);
  assert.equal(made.rows[0].lastEnd, at(9, 45));
  assert.equal(made.other.activeMs, 5 * MINUTE);
  assert.equal(made.wallMs, 25 * MINUTE);
});

test("a Linear review counts toward Jira without duplicating overlaps, summaries or wall time", () => {
  const activity = [host(null, [{ pieces: [
    piece("sc-12-fix", [at(9), at(9, 10)], [at(9)]),
    piece("sol-8-review", [at(9, 2), at(9, 15)], [at(9, 2)]),
  ] }])];
  const made = rows(activity, { tasks: [tasks[0], { ...tasks[1], title: "Review sc-12 (SC-12)" }], since: at(0), until: at(23) });
  made.rows.find((r) => r.key === "SOL-8").done = ["Reviewed it"];
  const [issue, review] = timeRows(made.rows);
  assert.deepEqual([issue.key, issue.activeMs / MINUTE, issue.youMs / MINUTE, issue.lastEnd], ["SC-12", 20, 7, at(9, 20)]);
  assert.deepEqual(issue.spans, [[at(9), at(9, 20)]]);
  assert.deepEqual(issue.pieces.map((p) => p.via), [undefined, "SOL-8"]);
  assert.deepEqual([review.key, review.activeMs / MINUTE, review.youMs / MINUTE], ["SOL-8", 18, 5]);
  assert.equal(made.wallMs, 20 * MINUTE);
  assert.equal(made.rows.find((r) => r.key === "SC-12").activeMs, 15 * MINUTE);
  assert.equal(standupMarkdown([issue, review], null), standupMarkdown(made.rows, null));
});

test("Jira can have only review time, from several tickets, and only whole Jira keys count", () => {
  const activity = [host(null, [{ pieces: [piece("sol-8-review", [at(9)]), piece("main", [at(10)], [at(10)], "/pr")] }])];
  const made = rows(activity, { tasks: [{ ...tasks[1], title: "Review SC-12345" },
    { key: "app#1", title: "[SC-12345] and SC-2; not XSC-12, SC-12x or SOL-3", item: { provider: "review", identifier: "org/app#1", repo: "org/app" } }],
    links: { ":/pr": "app#1" }, since: at(0), until: at(23) });
  const shown = timeRows(made.rows, { jira: [jira("SC-12"), jira("SC-12345", { title: "Build it" })] });
  assert.deepEqual(shown.filter((r) => r.provider === "jira").map((r) => [r.key, r.title, r.activeMs / MINUTE, r.youMs / MINUTE, r.lastEnd]),
    [["SC-12345", "Build it", 10, 5, at(10, 5)], ["SC-2", "", 5, 5, at(10, 5)]]);
  assert.equal(made.other, null);
  assert.equal(made.wallMs, 10 * MINUTE);
});

test("a title learned from Linear counts after filtering both tickets, even in an old report", () => {
  const activity = [host(null, [{ pieces: [piece("sol-24-review", [at(9)])] }])];
  const made = rows(activity, { prefixes: { SOL: "linear" }, since: at(0), until: at(23) });
  delete made.rows[0].youSpans;
  const options = { jiraProjects: ["SC"], meta: { linear: { "SOL-24": { title: "Review SC-99", labels: ["work"] } } } };
  assert.deepEqual(timeRows(made.rows, options).map((r) => r.key), ["SC-99", "SOL-24"]);
  assert.deepEqual(timeRows(made.rows, { ...options, filter: { exclude: [{ labels: ["work"] }] } }), []);
  assert.deepEqual(timeRows(made.rows, { ...options, ignore: ["sc-99"] }).map((r) => r.key), ["SOL-24"]);
  options.meta.issues = { "SC-99": { title: "Fix", labels: ["private"] } };
  assert.deepEqual(timeRows(made.rows, { ...options, filter: { exclude: [{ source: "jira", labels: ["private"] }] } }).map((r) => r.key), ["SOL-24"]);
});

test("a task the rules leave out is dropped, not counted as other", () => {
  const activity = [host(null, [{ agent: "Claude Code", file: "a", pieces: [piece("sol-8-switch", [at(9)])] }])];
  const made = rows(activity, { tasks, filter: { exclude: [{ team: "SOL" }] }, since: at(0), until: at(23) });
  assert.deepEqual(made.rows, []);
  assert.equal(made.other, null);
  assert.equal(made.wallMs, 0);
});

test("the standup lists what each task did, what is next and what blocks", () => {
  const md = standupMarkdown([{ key: "SC-12", title: "Fix", done: ["Fixed it"], next: ["Ship it"], blockers: [] }], { done: ["Tidied"], next: [], blockers: ["Waiting on review"] });
  assert.match(md, /### Done\n- \*\*SC-12\*\* Fix\n {2}- Fixed it\n- \*\*Other\*\*\n {2}- Tidied/);
  assert.match(md, /### Next\n- \*\*SC-12\*\* Fix\n {2}- Ship it/);
  assert.match(md, /### Blockers\n- Waiting on review/);
});

test("a ticket whose labels aren't known yet passes a labels rule until they are", () => {
  const filter = { include: [{ source: "linear", team: "SOL", labels: ["work"] }] };
  assert.equal(included({ provider: "linear", identifier: "SOL-24" }, filter), true);
  assert.equal(included({ provider: "linear", identifier: "SOL-24", labels: ["home"] }, filter), false);
  assert.equal(included({ provider: "linear", identifier: "SOL-24", labels: ["work"] }, filter), true);
  assert.equal(included({ provider: "linear", identifier: "LOG-1" }, filter), false);
});

test("a ticket only its branch names is a row of its own, marked as not listed", () => {
  const activity = [host(null, [{ agent: "Claude Code", file: "a", pieces: [piece("sol-24-review", [at(9)]), piece("sc-12-fix", [at(10)])] }])];
  const made = rows(activity, { tasks, prefixes: { SOL: "linear", SC: "jira" }, since: at(0), until: at(23) });
  assert.deepEqual(made.rows.map((r) => [r.key, r.provider, r.title, r.unlisted]).sort(), [["SC-12", "jira", "Fix", false], ["SOL-24", "linear", "", true]]);
});

const PRS = [
  { number: 4973, repo: "gradual/gradual-platform", url: "https://github.com/gradual/gradual-platform/pull/4973" },
  { number: 15, repo: "doitian/herdr-plugins", url: "https://github.com/doitian/herdr-plugins/pull/15" },
  { number: 15, repo: "gradual/gradual-platform", url: "https://github.com/gradual/gradual-platform/pull/15" },
];

test("a line's PRs become links, by what the line calls a PR and the repo it names", async () => {
  const { linkPrs } = await import("../mods/cc-tasks/standup.js");
  assert.equal(linkPrs("PR #4973 open; all tests pass", { prs: PRS }), "PR [#4973](https://github.com/gradual/gradual-platform/pull/4973) open; all tests pass");
  assert.equal(linkPrs("Replied on PR 4973", { prs: PRS }), "Replied on PR [#4973](https://github.com/gradual/gradual-platform/pull/4973)");
  assert.equal(linkPrs("herdr-plugins: Clear resets filters (#15)", { prs: PRS }), "herdr-plugins: Clear resets filters ([#15](https://github.com/doitian/herdr-plugins/pull/15))");
  assert.equal(linkPrs("PRs #15 and #16 passed review", { prs: PRS, repos: ["herdr-plugins"], slugs: ["doitian/herdr-plugins"] }),
    "PRs [#15](https://github.com/doitian/herdr-plugins/pull/15) and [#16](https://github.com/doitian/herdr-plugins/pull/16) passed review");
});

test("a number nobody calls a PR, or one with no repo to go by, stays as it is", async () => {
  const { linkPrs } = await import("../mods/cc-tasks/standup.js");
  assert.equal(linkPrs("Search finds ticket #123 by its number", { prs: PRS, slugs: ["gradual/gradual-platform"] }), "Search finds ticket #123 by its number");
  assert.equal(linkPrs("PR #15 merged", { prs: PRS }), "PR #15 merged");
  assert.equal(linkPrs("PR #77 merged", { prs: PRS, slugs: ["a/b", "c/d"] }), "PR #77 merged");
  assert.equal(linkPrs("already [#4973](x) linked", { prs: PRS }), "already [#4973](x) linked");
});

test("the standup links the PRs of each row's repos", () => {
  const md = standupMarkdown([{ key: "SC-1", title: "T", done: ["PR #4973 open"], next: [], blockers: [], repos: ["gradual-platform"], slugs: [] }], null, PRS);
  assert.match(md, /PR \[#4973\]\(https:\/\/github\.com\/gradual\/gradual-platform\/pull\/4973\) open/);
});

test("a line's ticket keys link to their tickets, and only whole keys it knows", async () => {
  const { linkKeys } = await import("../mods/cc-tasks/standup.js");
  const urls = { "SC-12": "https://x/browse/SC-12", "SOL-8": "https://linear.app/x/issue/SOL-8" };
  assert.equal(linkKeys("Sequenced after SC-12, then sol-8.", urls), "Sequenced after [SC-12](https://x/browse/SC-12), then [sol-8](https://linear.app/x/issue/SOL-8).");
  assert.equal(linkKeys("SC-123 and sc-12-fix stay", urls), "SC-123 and sc-12-fix stay");
  assert.equal(linkKeys("see [SC-12](y) and SC-99", urls), "see [SC-12](y) and SC-99");
});

test("each ticket in the standup links to it, before its lines and its blockers", () => {
  const md = standupMarkdown([{ key: "SC-12", title: "Fix", url: "https://x/browse/SC-12", done: ["Done after SOL-8"], next: [], blockers: ["Waits on review"] },
    { key: "SOL-8", title: "Switch", url: "https://l/SOL-8", done: [], next: ["Ship"], blockers: [] }], null);
  assert.match(md, /^- \*\*\[SC-12\]\(https:\/\/x\/browse\/SC-12\)\*\* Fix$/m);
  assert.match(md, /^ {2}- Done after \[SOL-8\]\(https:\/\/l\/SOL-8\)$/m);
  assert.match(md, /^- \*\*\[SOL-8\]\(https:\/\/l\/SOL-8\)\*\* Switch$/m);
  assert.match(md, /^- \[SC-12\]\(https:\/\/x\/browse\/SC-12\): Waits on review$/m);
});

test("only Jira tickets assigned to you with time tracking can be logged, and the rest say why", () => {
  assert.equal(canLog({ tracking: true, assignedToMe: true }), true);
  assert.equal(canLog({ tracking: true, assignedToMe: false }), false);
  assert.equal(canLog({ tracking: false, assignedToMe: true }), false);
  assert.equal(canLog({ tracking: true }), false);
  assert.equal(canLog(undefined), false);

  const sources = { linear: "Linear", github: "GitHub", review: "GitHub" };
  const row = { key: "SC-1", provider: "jira" };
  assert.equal(noLogReason({ key: "SOL-1", provider: "linear" }, null, { sources }), "Linear");
  assert.equal(noLogReason({ key: "" }, null, { sources }), "");
  assert.equal(noLogReason(row, null, { sources }), "…");
  assert.equal(noLogReason(row, { ready: false, issues: {} }, { sources }), "");
  assert.equal(noLogReason(row, { ready: true, issues: {} }, { pending: true, sources }), "…");
  assert.equal(noLogReason(row, { ready: true, issues: {} }, { sources }), "no time tracking");
  assert.equal(noLogReason(row, { ready: true, issues: { "SC-1": { tracking: true, assignedToMe: false } } }, { sources }), "not assigned");
  assert.equal(noLogReason(row, { ready: true, issues: { "SC-1": { tracking: false, assignedToMe: false } } }, { sources }), "not assigned");
  assert.equal(noLogReason(row, { ready: true, issues: { "SC-1": { tracking: false, assignedToMe: true } } }, { sources }), "no time tracking");
});
