import { test } from "node:test";
import assert from "node:assert/strict";
import { InboxSync } from "../mods/cc-sync/inbox.js";
import { inboxButtonDot, inboxFocus, inboxSummary, inboxTargets, runsReview, startInbox, INBOX_FOCUS_TRIES } from "../mods/cc-tasks/inbox.js";

const minute = 60_000;
const ready = (name) => ({ name, layout: "ready" });
const agent = (address, status) => ({ address, status });

function scanner(counts, lookup = async () => { throw new Error("unreachable"); }) {
  const calls = [], jobs = [];
  let time = 0, rows;
  const exec = async (program, _args, { on }) => {
    if (program !== "hc-inbox-cli") return lookup(program, on);
    calls.push(on);
    const count = await counts.get(on);
    if (count instanceof Error) throw count;
    return { code: 0, stdout: `${count}\n` };
  };
  const cx = {};
  let wake;
  const sync = new InboxSync(exec, (cx, body) => jobs.push(body(cx)), (value) => { rows = value; },
    (cx) => { wake = sync.check(cx); }, () => time);
  const hosts = [...counts.keys()].map(ready);
  const check = (immediate) => sync.check(cx, immediate);
  return { calls, check, get rows() { return rows; }, get wake() { return wake; }, advance: (ms) => { time += ms; },
    observe: (agents = [], machines = hosts) => sync.observe(machines, agents),
    async drain() { await Promise.all(jobs.splice(0)); },
    async scan(immediate) { check(immediate); await this.drain(); return calls.splice(0); },
  };
}

test("aggregate only connected hosts; failed counts aren't zero or truncated lists", async () => {
  const counts = new Map([[null, 1001], ["desk", 2], ["old", new Error("unreachable")]]);
  const s = scanner(counts);
  s.observe([], [ready(null), ready("desk"), ready("old"), { name: "off", layout: "unavailable" }, { name: "slow", layout: "loading" }]);
  assert.deepEqual(await s.scan(), [null, "desk", "old"]);
  assert.equal(inboxSummary(s.rows).total, 1003);
  assert.equal(inboxSummary(s.rows).partial, true);
  counts.set("desk", "");
  await s.scan(true);
  assert.match(inboxSummary(s.rows).tip, /desk: 2 pending \(last known\)/);
  s.observe([], [ready(null)]);
  assert.equal(inboxSummary(s.rows).total, 1001);
  assert.equal(inboxSummary(s.rows).partial, false);
  counts.set("desk", 4);
  s.observe([], [ready("desk")]);
  assert.deepEqual(await s.scan(), ["desk"]);
  assert.equal(inboxSummary(s.rows).total, 1005);
});

test("no CLI disables the bar and stops scheduled, agent and peek scans", async () => {
  const s = scanner(new Map([[null, new Error("not found")]]), async () => ({ code: 1 }));
  s.observe();
  await s.scan();
  assert.deepEqual(s.rows, []);
  assert.equal(s.wake, Infinity);
  s.advance(17 * minute);
  s.observe([agent("t1", "blocked")]);
  assert.deepEqual(await s.scan(), []);
  assert.deepEqual(await s.scan(true), []);
});

test("a missing CLI drops the host's old count, not other inboxes; reconnect probes again", async () => {
  const counts = new Map([[null, 2], ["pc", 3]]);
  const s = scanner(counts, async (program) => {
    if (program === "sh") throw new Error("no shell");
    return { code: 1 };
  });
  s.observe();
  await s.scan();
  counts.set("pc", new Error("not found"));
  await s.scan(true);
  assert.equal(inboxSummary(s.rows).total, 2);
  assert.equal(inboxSummary(s.rows).partial, false);
  assert.deepEqual(inboxTargets(s.rows, null), []);
  s.observe([agent("pc/t1", "working")]);
  assert.deepEqual(await s.scan(true), [null]);
  s.observe([], [ready(null)]);
  counts.set("pc", 4);
  s.observe();
  assert.deepEqual(await s.scan(), ["pc"]);
  assert.equal(inboxSummary(s.rows).total, 6);
});

test("a remote inbox still works without a local CLI; a timeout on an installed host is retried", async () => {
  const counts = new Map([[null, new Error("not found")], ["desk", 4]]);
  const s = scanner(counts, async (_program, machine) => ({ code: machine ? 0 : 1 }));
  s.observe();
  await s.scan();
  assert.equal(inboxTargets(s.rows)[0].machine, "desk");
  counts.set("desk", new Error("timeout"));
  await s.scan(true);
  assert.equal(inboxSummary(s.rows).total, 4);
  assert.equal(inboxSummary(s.rows).partial, true);
  counts.set("desk", 0);
  s.advance(2 * minute);
  assert.deepEqual(await s.scan(), ["desk"]);
  assert.equal(inboxSummary(s.rows).total, 0);
  assert.equal(inboxSummary(s.rows).partial, false);
});

test("full scans wait 2, 4, 8, 16, 16 minutes from completion and reset when the total changes", async () => {
  const counts = new Map([[null, 0], ["desk", 0]]), s = scanner(counts);
  s.observe();
  await s.scan();
  for (const delay of [2, 4, 8, 16, 16]) {
    assert.equal(s.wake, delay * minute);
    s.advance(delay * minute - 1);
    assert.equal(s.check(), 1);
    s.advance(1);
    assert.deepEqual(await s.scan(), [null, "desk"]);
  }
  counts.set("desk", 1);
  s.advance(16 * minute);
  await s.scan();
  assert.equal(s.check(), 2 * minute);
});

test("agent transitions only refresh affected hosts, coalescing all reports within two minutes", async () => {
  const s = scanner(new Map([[null, 0], ["a", 1], ["b", 2]]));
  s.observe([agent("a/t1", "working")]);
  await s.scan();
  s.advance(2 * minute);
  await s.scan();
  s.observe([agent("a/t1", "blocked")]);
  assert.deepEqual(await s.scan(), ["a"]);
  s.observe([agent("a/t1", "blocked")]);
  assert.deepEqual(await s.scan(), []);
  s.observe([agent("a/t1", "blocked"), agent("b/t1", "idle"), agent("t2", "working")]);
  s.advance(2 * minute - 1);
  assert.equal(s.check(), 1);
  s.observe([agent("a/t1", "blocked"), agent("b/t1", "working")]);
  s.advance(1);
  assert.deepEqual(await s.scan(), [null, "b"]);
  assert.equal(s.check(), 2 * minute);
});

test("opening a peek joins an active scan, ignores a disconnected host's late result and updates live while idle", async () => {
  const slow = Promise.withResolvers();
  const counts = new Map([[null, 1], ["a", slow.promise], ["b", 0]]), s = scanner(counts);
  s.observe();
  s.check();
  s.check(true);
  assert.deepEqual(s.calls, [null]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(s.calls, [null, "a"]);
  s.advance(5000);
  s.observe([], [ready("b")]);
  s.check(true);
  slow.resolve(5);
  await s.drain();
  assert.deepEqual(s.calls.splice(0), [null, "a", "b"]);
  assert.equal(s.check(), 2 * minute);
  assert.equal(inboxSummary(s.rows).total, 1);
  counts.set(null, 0);
  counts.set("b", 3);
  assert.deepEqual(await s.scan(true), [null, "b"]);
  assert.equal(inboxSummary(s.rows).total, 3);
  assert.deepEqual(inboxTargets(s.rows, null).map((row) => row.machine), ["b"]);
  counts.set("b", 0);
  await s.scan(true);
  assert.equal(inboxSummary(s.rows).total, 0);
  assert.deepEqual(inboxTargets(s.rows, "b"), []);
  assert.equal(inboxTargets(s.rows)[0].machine, null);
});

test("a report arriving during a targeted scan isn't lost or run in parallel", async () => {
  const counts = new Map([[null, 1], ["a", 1], ["b", 1]]), s = scanner(counts);
  s.observe();
  await s.scan();
  s.advance(2 * minute);
  await s.scan();
  s.observe([agent("a/t1", "working")]);
  s.check();
  s.observe([agent("a/t1", "working"), agent("b/t2", "blocked")]);
  s.check();
  await s.drain();
  assert.deepEqual(s.calls.splice(0), ["a"]);
  s.advance(2 * minute);
  assert.deepEqual(await s.scan(), ["b"]);
});

test("cycle both ways past empty machines, including when the current inbox drains or disconnects", async () => {
  const rows = [null, "a", "b", "c"].map((machine, i) => ({ machine, count: [2, 0, 1, 3][i] }));
  const cycle = (current, step) => inboxTargets(rows, current, step).map((row) => row.machine);
  assert.deepEqual(cycle(null, 1), ["b", "c"]);
  assert.deepEqual(cycle(null, -1), ["c", "b"]);
  assert.deepEqual(cycle("a", -1), [null, "c", "b"]);
  assert.deepEqual(cycle("c", 1), [null, "b"]);
  assert.deepEqual(cycle("gone", -1), ["c", "b", null]);
  const hc = async (args) => args.includes("--on")
    ? { code: 0, stdout: JSON.stringify({ address: `${args[args.indexOf("--on") + 1]}/t7` }) }
    : { code: 1, stderr: "hc-inbox-tui not found" };
  const peek = await startInbox(hc, inboxTargets(rows));
  assert.equal(peek.terminal, "b/t7");
  assert.match(peek.failed[0], /This computer/);
});

test("collapsed Tasks button shows the inbox dot only when pending messages exist", () => {
  const pending = [{ machine: null, count: 0, stale: false }, { machine: "desk", count: 2, stale: false }];
  assert.equal(inboxButtonDot(pending, true), null);
  assert.equal(inboxButtonDot(undefined, false), null);
  assert.equal(inboxButtonDot([], false), null);
  assert.equal(inboxButtonDot([{ machine: null, count: null, stale: true }], false), null);
  assert.equal(inboxButtonDot([{ machine: null, count: 0, stale: false }], false), null);
  assert.deepEqual(inboxButtonDot(pending, false), {
    total: 2,
    partial: false,
    tip: "This computer: 0 pending\ndesk: 2 pending",
  });
});

test("a review terminal is found by its plannotator argv, whatever it is named", () => {
  assert.equal(runsReview({ argv: ["/opt/hc", "run", "--", "env", "/Users/me/.cargo/bin/plannotator-tui", "hc", "pane"] }), true);
  assert.equal(runsReview({ argv: ["plannotator-tui.exe", "hc", "pane"] }), true);
  assert.equal(runsReview({ argv: ["plannotator-tui-helper", "hc", "pane"] }), false);
  assert.equal(runsReview({ argv: ["zsh", "-l"] }), false);
  assert.equal(runsReview(null), false);
});

test("focus leaves the inbox for a review and comes back when the review terminal closes", () => {
  const inbox = "t7", review = "t9", start = { review: null, tries: 0 };
  const open = inboxFocus(start, review, review, true, inbox);
  assert.deepEqual(open, { state: { review, tries: 0 }, focus: false });
  const still = inboxFocus(open.state, review, review, true, inbox);
  assert.deepEqual(still, { state: { review, tries: 0 }, focus: false });
  // Focus elsewhere while the review still runs is left alone.
  const elsewhere = inboxFocus(still.state, "t2", null, true, inbox);
  assert.deepEqual(elsewhere, { state: { review, tries: 0 }, focus: false });
  const closed = inboxFocus(elsewhere.state, "t2", null, false, inbox);
  assert.deepEqual(closed, { state: { review: null, tries: 1 }, focus: true });
});

test("the restore retries twice when Herdr has not settled, and never steals focus without a review", () => {
  const inbox = "t7";
  assert.deepEqual(inboxFocus({ review: null, tries: 0 }, "t2", null, false, inbox),
    { state: { review: null, tries: 0 }, focus: false });
  let step = inboxFocus({ review: "t9", tries: 0 }, null, null, false, inbox);
  assert.deepEqual(step, { state: { review: null, tries: 1 }, focus: true });
  step = inboxFocus(step.state, null, null, false, inbox);
  assert.deepEqual(step, { state: { review: null, tries: 2 }, focus: true });
  step = inboxFocus(step.state, null, null, false, inbox);
  assert.deepEqual(step, { state: { review: null, tries: 0 }, focus: false });
  assert.equal(INBOX_FOCUS_TRIES, 2);
  assert.deepEqual(inboxFocus({ review: "t9", tries: 0 }, inbox, null, false, inbox),
    { state: { review: null, tries: 0 }, focus: false });
});
