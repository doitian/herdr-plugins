import { test } from "node:test";
import assert from "node:assert/strict";
import { InboxSync } from "../mods/cc-sync/inbox.js";
import { inboxButtonDot, inboxSummary, inboxTargets, startInbox } from "../mods/cc-tasks/inbox.js";

const minute = 60_000;
const ready = (name) => ({ name, layout: "ready" });
const agent = (address, status) => ({ address, status });

const settle = () => new Promise((resolve) => setImmediate(resolve));

// A host is its count, an Error every read of it rejects with, or a promise of either. `legacy` hosts have a CLI
// before 0.8.0. Standing waits stay open until a test ends them.
function scanner(entries, { legacy = [], lookup = async () => { throw new Error("unreachable"); } } = {}) {
  const counts = new Map(entries), calls = [], waits = [], cx = {};
  const state = { time: 0, visible: true, rows: undefined, wake: undefined, published: 0 };
  const exec = async (program, args, { on, timeout }) => {
    if (program !== "hc-inbox-cli") {
      assert.equal(timeout, 5_000);
      return lookup(program, on);
    }
    const line = args.join(" ");
    calls.push(`${on ?? "local"}: ${line}`);
    if (args.includes("--wait")) {
      assert.equal(timeout, 315_000);
      assert.ok(!waits.some((w) => w.on === on), "one wait per host");
      const { promise, resolve, reject } = Promise.withResolvers();
      waits.push({ on, resolve, reject });
      return promise;
    }
    assert.equal(timeout, 5_000);
    if (legacy.includes(on) && args.includes("--waiting")) return { code: 2, stdout: "" };
    const count = await counts.get(on);
    if (count instanceof Error) throw count;
    return typeof count === "object" ? count : { code: 0, stdout: `${count}\n` };
  };
  const sync = new InboxSync(exec, (cx, body) => { body(cx); }, (rows) => { state.rows = rows; state.published++; },
    (cx) => { state.wake = sync.check(cx); }, () => state.time, () => state.visible);
  return {
    counts, state,
    summary: () => inboxSummary(state.rows),
    observe: (agents = [], machines = [...counts.keys()].map(ready)) => sync.observe(machines, agents),
    check: (immediate) => sync.check(cx, immediate),
    advance: (ms) => { state.time += ms; },
    waiting: () => waits.map((w) => w.on),
    async calls() { await settle(); return calls.splice(0); },
    async scan(immediate) { sync.check(cx, immediate); return this.calls(); },
    async end(on, outcome) {
      const [wait] = waits.splice(waits.findIndex((w) => w.on === on), 1);
      if (outcome instanceof Error) wait.reject(outcome);
      else wait.resolve(typeof outcome === "object" ? outcome : { code: 0, stdout: `${outcome}\n` });
      return this.calls();
    },
  };
}

const read = (host) => `${host}: count --waiting`;
const wait = (host, count) => `${host}: count --waiting --wait ${count} --timeout 5m`;
const poll = (host) => `${host}: count --status pending`;

test("a fast read opens a standing wait, which publishes each new count and waits on it", async () => {
  const s = scanner([[null, 1]]);
  s.observe();
  assert.deepEqual(await s.scan(), [read("local"), wait("local", 1)]);
  assert.deepEqual(s.state.rows, [{ machine: null, count: 1, stale: false, legacy: false }]);
  assert.deepEqual(await s.end(null, 3), [wait("local", 3)]);
  assert.deepEqual(s.state.rows, [{ machine: null, count: 3, stale: false, legacy: false }]);
  assert.equal(s.check(), Infinity);
});

test("a wait that ends unchanged is opened again without publishing", async () => {
  const s = scanner([[null, 2]]);
  s.observe();
  await s.scan();
  const { published } = s.state;
  s.advance(5 * minute);
  assert.deepEqual(await s.end(null, 2), [wait("local", 2)]);
  assert.equal(s.state.published, published);
});

test("immediate checks and agent reports don't duplicate a live wait or read", async () => {
  const slow = Promise.withResolvers();
  const s = scanner([[null, 1], ["desk", slow.promise]]);
  s.observe([agent("t1", "working")]);
  assert.deepEqual(await s.scan(), [read("local"), read("desk"), wait("local", 1)]);
  s.observe([agent("t1", "blocked")]);
  assert.deepEqual(await s.scan(true), []);
  slow.resolve(4);
  assert.deepEqual(await s.calls(), [wait("desk", 4)]);
});

test("an unchanged wait that ends at once is retried after 10 seconds, not in a loop", async () => {
  const s = scanner([[null, 2]]);
  s.observe();
  await s.scan();
  assert.deepEqual(await s.end(null, 2), []);
  assert.equal(s.summary().partial, false);
  assert.equal(s.state.wake, 10_000);
  s.advance(10_000);
  assert.deepEqual(await s.scan(), [read("local"), wait("local", 2)]);
});

test("an immediate check reads beside an old wait and replaces it only when they disagree", async () => {
  const s = scanner([[null, 2]], { lookup: async () => ({ code: 0 }) });
  s.observe();
  await s.scan();
  s.advance(minute);
  assert.deepEqual(await s.scan(true), [read("local")]);
  assert.deepEqual(s.waiting(), [null]);
  s.advance(minute);
  s.counts.set(null, new Error("timeout"));
  assert.deepEqual(await s.scan(true), [read("local")]);
  assert.equal(s.summary().partial, true);
  assert.equal(s.state.wake, 10_000);
  assert.deepEqual(await s.end(null, 9), []);
  assert.equal(s.summary().total, 2);
  s.advance(10_000);
  s.counts.set(null, 4);
  assert.deepEqual(await s.scan(), [read("local"), wait("local", 4)]);
});

test("a wait that ends during the read beside it wins", async () => {
  const slow = Promise.withResolvers(), s = scanner([[null, 2]]);
  s.observe();
  await s.scan();
  s.advance(minute);
  s.counts.set(null, slow.promise);
  assert.deepEqual(await s.scan(true), [read("local")]);
  assert.deepEqual(await s.end(null, 3), [wait("local", 3)]);
  slow.resolve(2);
  assert.deepEqual(await s.calls(), []);
  assert.equal(s.summary().total, 3);
});

test("a wait that fails during the read beside it doesn't allow a second read", async () => {
  const slow = Promise.withResolvers(), s = scanner([[null, 2]], { lookup: async () => ({ code: 0 }) });
  s.observe();
  await s.scan();
  s.advance(minute);
  s.counts.set(null, slow.promise);
  await s.scan(true);
  await s.end(null, new Error("timeout"));
  assert.deepEqual(await s.scan(true), []);
  slow.resolve(2);
  assert.deepEqual(await s.calls(), []);
  assert.equal(s.state.wake, 10_000);
  s.advance(10_000);
  assert.deepEqual(await s.scan(), [read("local"), wait("local", 2)]);
});

test("a window shown again during a wait reads beside it", async () => {
  const s = scanner([[null, 1]]);
  s.observe();
  await s.scan();
  s.advance(minute);
  s.state.visible = false;
  assert.deepEqual(await s.scan(), []);
  s.state.visible = true;
  assert.deepEqual(await s.scan(), [read("local")]);
  assert.deepEqual(await s.scan(), []);
});

test("an upgraded CLI is noticed at the next regular poll", async () => {
  const legacy = [null], s = scanner([[null, 1]], { legacy });
  s.observe();
  await s.scan();
  assert.equal(s.state.rows[0].legacy, true);
  legacy.pop();
  s.advance(2 * minute);
  assert.deepEqual(await s.scan(), [read("local"), wait("local", 1)]);
  assert.equal(s.state.rows[0].legacy, false);
});

test("a slow or failing host holds no other back; a disconnected host's late result is ignored", async () => {
  const slow = Promise.withResolvers();
  const s = scanner([[null, 1], ["slow", slow.promise], ["bad", new Error("unreachable")], ["desk", 2]]);
  s.observe([], [ready(null), ready("slow"), ready("bad"), ready("desk"), { name: "off", layout: "unavailable" }, { name: "loading", layout: "loading" }]);
  await s.scan();
  assert.deepEqual(s.waiting(), [null, "desk"]);
  assert.equal(s.summary().total, 3);
  assert.equal(s.summary().partial, true);
  assert.deepEqual(await s.end("desk", 5), [wait("desk", 5)]);

  s.observe([], [ready("desk")]);
  assert.equal(s.summary().total, 6);
  slow.resolve(50);
  assert.deepEqual(await s.calls(), []);
  assert.equal(s.summary().total, 6);

  s.observe([], []);
  s.observe([], [ready("desk")]);
  assert.deepEqual(await s.end("desk", 90), [read("desk"), wait("desk", 2)]);
  assert.equal(s.summary().total, 3);
});

test("a failed wait keeps the last count, retries after 10 seconds, then 2, 4, 8, 16, 16 minutes, then waits again", async () => {
  const s = scanner([[null, 3]], { lookup: async () => ({ code: 0 }) });
  s.observe();
  await s.scan();
  s.advance(5 * minute);
  s.counts.set(null, new Error("timeout"));
  assert.deepEqual(await s.end(null, new Error("timeout")), []);
  assert.deepEqual(s.state.rows, [{ machine: null, count: 3, stale: true, legacy: false }]);
  assert.match(s.summary().tip, /3 pending \(last known\)/);
  assert.equal(s.state.wake, 10_000);
  s.advance(10_000);
  assert.deepEqual(await s.scan(), [read("local")]);
  for (const delay of [2, 4, 8, 16, 16]) {
    assert.equal(s.state.wake, delay * minute);
    s.advance(delay * minute - 1);
    assert.deepEqual(await s.scan(), []);
    assert.equal(s.check(), 1);
    s.advance(1);
    assert.deepEqual(await s.scan(), [read("local")]);
  }
  s.advance(minute);
  assert.deepEqual(await s.scan(true), [read("local")]);
  assert.equal(s.check(), 15 * minute);
  s.counts.set(null, 3);
  assert.deepEqual(await s.scan(true), [read("local"), wait("local", 3)]);
  assert.deepEqual(s.state.rows, [{ machine: null, count: 3, stale: false, legacy: false }]);
  await s.end(null, "");
  assert.equal(s.summary().partial, true);
  assert.equal(s.state.wake, 2 * minute);
});

test("a missing CLI disables only its host until it reconnects", async () => {
  const s = scanner([[null, new Error("not found")], ["pc", 3]], { lookup: async (program) => {
    if (program === "sh") throw new Error("no shell");
    return { code: 1 };
  } });
  s.observe();
  await s.scan();
  assert.deepEqual(s.state.rows, [{ machine: "pc", count: 3, stale: false, legacy: false }]);
  await s.end("pc", { code: 127, stdout: "" });
  assert.deepEqual(s.state.rows, []);
  assert.equal(s.state.wake, Infinity);
  s.advance(17 * minute);
  s.observe([agent("pc/t1", "blocked")]);
  assert.deepEqual(await s.scan(), []);
  assert.deepEqual(await s.scan(true), []);
  s.observe([], []);
  s.observe();
  assert.deepEqual(await s.scan(), [read("pc"), wait("pc", 3)]);
});

test("a hidden window opens no waits; showing it reads first, then waits", async () => {
  const s = scanner([[null, 1]]);
  s.observe();
  await s.scan();
  s.state.visible = false;
  assert.deepEqual(await s.end(null, 2), []);
  assert.equal(s.summary().total, 2);
  assert.equal(s.state.wake, Infinity);
  assert.deepEqual(await s.scan(), []);
  s.counts.set(null, 4);
  assert.deepEqual(await s.scan(true), [read("local")]);
  assert.equal(s.summary().total, 4);
  s.counts.set(null, 5);
  s.state.visible = true;
  assert.deepEqual(await s.scan(), [read("local"), wait("local", 5)]);
  assert.equal(s.summary().total, 5);
});

test("a CLI before 0.8.0 is polled after 2, 4, 8, 16, 16 minutes, and asked again for --waiting on reconnect", async () => {
  const legacy = ["old"], s = scanner([[null, 1], ["old", 0]], { legacy });
  s.observe();
  assert.deepEqual((await s.scan()).filter((call) => call.startsWith("old")), [read("old"), poll("old")]);
  for (const delay of [2, 4, 8, 16, 16]) {
    assert.equal(s.check(), delay * minute);
    s.advance(delay * minute);
    assert.deepEqual(await s.scan(), [read("old"), poll("old")]);
  }
  s.counts.set("old", 1);
  assert.deepEqual(await s.scan(true), [read("local"), poll("old")]);
  assert.equal(s.summary().total, 2);
  assert.equal(s.check(), 2 * minute);
  s.advance(minute);
  assert.deepEqual(await s.scan(true), [read("local"), poll("old")]);
  assert.equal(s.check(), minute);
  legacy.pop();
  s.observe([], []);
  s.observe();
  assert.deepEqual(await s.scan(), [read("old"), wait("old", 1)]);
});

test("agent transitions refresh only their own legacy host, at most once every two minutes", async () => {
  const s = scanner([[null, 0], ["a", 1], ["b", 2]], { legacy: ["a", "b"] });
  s.observe([agent("a/t1", "working")]);
  await s.scan();
  s.advance(2 * minute);
  await s.scan();
  s.observe([agent("a/t1", "blocked"), agent("t2", "working")]);
  assert.deepEqual(await s.scan(), [poll("a")]);
  s.observe([agent("a/t1", "blocked"), agent("t2", "working")]);
  assert.deepEqual(await s.scan(), []);
  s.observe([agent("a/t1", "idle"), agent("t2", "working")]);
  s.advance(2 * minute - 1);
  assert.deepEqual(await s.scan(), []);
  assert.equal(s.check(), 1);
  s.advance(1);
  assert.deepEqual(await s.scan(), [poll("a")]);
});

test("a report arriving during a legacy read isn't lost or run in parallel", async () => {
  const s = scanner([[null, 1]], { legacy: [null] });
  s.observe();
  await s.scan();
  const slow = Promise.withResolvers();
  s.counts.set(null, slow.promise);
  s.observe([agent("t1", "working")]);
  assert.deepEqual(await s.scan(), [poll("local")]);
  s.observe([agent("t1", "blocked")]);
  assert.deepEqual(await s.scan(), []);
  slow.resolve(1);
  assert.deepEqual(await s.calls(), []);
  s.advance(2 * minute);
  assert.deepEqual(await s.scan(), [read("local"), poll("local")]);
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
