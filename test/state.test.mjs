// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import * as nodeFs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalize, parseFile, merge, sharedChanges, syncPeers, fileText, localTransport } from "../mods/cc-sync/state.js";

const NOW = 1_000_000;
const now = () => NOW;
const state = (stage = {}, parents = {}, parentsAt = {}) => normalize({ stage, parents, parentsAt }, NOW);
const file = (body) => JSON.stringify({ version: 1, updatedAt: 1, ...body });

// A host's shared state.
function host(values = {}) {
  const m = new Map(Object.entries(structuredClone(values)));
  return { get: (k) => m.get(k), set: (k, v) => m.set(k, structuredClone(v)), all: () => Object.fromEntries(m) };
}

// A Herdr app: its shared state, its own file on disk, and what other apps pushed into its command-center-peers/.
function app(values = {}) {
  const path = join(mkdtempSync(join(tmpdir(), "cc-app-")), "command-center-state.json");
  const text = () => { try { return readFileSync(path, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
  const a = { ...host(values), path, text, inbox: new Map(), writes: 0,
    own: { read: async () => text(), write: async (s) => { a.writes++; writeFileSync(path, s); } } };
  return a;
}

// One round of `a`, connected to the apps in `remotes`: it reads their own files and pushes into their inboxes.
async function round(a, remotes = []) {
  const r = await syncPeers(a.own, async () => [...a.inbox.values(), ...remotes.map((b) => b.text())], a, now);
  for (const b of remotes) b.inbox.set(a.path, r.text);
  return r;
}

const sortedState = (o) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).sort())]));

test("the later stage wins, from either side", () => {
  const local = state({ "linear:A-1": { stage: "ready", at: 100 }, "linear:A-2": { stage: "shipped", at: 300 } });
  const remote = state({ "linear:A-1": { stage: "shipped", at: 200 }, "linear:A-2": { stage: "ready", at: 250 } });
  assert.deepEqual(merge(remote, local).stage, { "linear:A-1": { stage: "shipped", at: 200 }, "linear:A-2": { stage: "shipped", at: 300 } });
  assert.deepEqual(merge(local, remote), merge(remote, local));
});

test("In review is kept as a stage, and wins or loses by its time", () => {
  const ready = state({ "linear:A-1": { stage: "ready", at: 100 } }), review = state({ "linear:A-1": { stage: "review", at: 200 } });
  assert.equal(merge(ready, review).stage["linear:A-1"].stage, "review");
  const newer = state({ "linear:A-1": { stage: "ready", at: 300 } });
  assert.equal(merge(review, newer).stage["linear:A-1"].stage, "ready");
});

test("a bare stage, as stored before stages had a time, is the oldest, and stays bare while nothing beats it", () => {
  assert.deepEqual(state({ "linear:A-1": "ready" }).stage, { "linear:A-1": { stage: "ready", at: 0 } });
  const local = { stage: { "linear:A-1": "ready", "linear:A-2": "shipped" } };
  const merged = merge(state({ "linear:A-2": { stage: "review", at: 5 } }), normalize(local, NOW));
  assert.deepEqual(sharedChanges(local, merged), { "cc.stage": { "linear:A-1": "ready", "linear:A-2": { stage: "review", at: 5 } } });
});

test("a stage of its own is any slug the settings give it, and nothing else", () => {
  const s = state({ "linear:A-1": { stage: "code-review", at: 100 }, "linear:A-2": { stage: "In review", at: 100 },
    "linear:A-3": { stage: "", at: 100 }, "linear:A-4": { stage: 7, at: 100 }, "linear:A-5": "qa" });
  assert.deepEqual(s.stage, { "linear:A-1": { stage: "code-review", at: 100 }, "linear:A-5": { stage: "qa", at: 0 } });
  // Another host may have stages this one doesn't: they merge like any other choice.
  const mine = state({ "linear:A-1": { stage: "code-review", at: 100 } }), theirs = state({ "linear:A-1": { stage: "qa", at: 200 } });
  assert.equal(merge(mine, theirs).stage["linear:A-1"].stage, "qa");
});

test("a choice cleared by hand is a stage like any other: it merges by its time and is never dropped", () => {
  // "auto" is the id cc-tasks writes for "Use its own stage".
  const cleared = state({ "linear:A-1": { stage: "auto", at: 300 }, "linear:A-2": "auto" });
  assert.deepEqual(cleared.stage, { "linear:A-1": { stage: "auto", at: 300 }, "linear:A-2": { stage: "auto", at: 0 } });
  // It beats a stage another app chose earlier, from either side, and a later choice of theirs beats it.
  assert.equal(merge(state({ "linear:A-1": { stage: "ready", at: 100 } }), cleared).stage["linear:A-1"].stage, "auto");
  assert.equal(merge(state({ "linear:A-1": { stage: "shipped", at: 200 } }), cleared).stage["linear:A-1"].stage, "auto");
  assert.equal(merge(cleared, state({ "linear:A-1": { stage: "shipped", at: 400 } })).stage["linear:A-1"].stage, "shipped");
});

test("a cleared choice reaches another app, and stays", async () => {
  const a = app({ "cc.stage": { "jira:SC-1": { stage: "auto", at: 300 } } });
  const b = app({ "cc.stage": { "jira:SC-1": { stage: "ready", at: 100 } } });
  await round(b);
  await round(a, [b]);
  await round(b, [a]);
  for (const x of [a, b]) assert.deepEqual(x.get("cc.stage"), { "jira:SC-1": { stage: "auto", at: 300 } });
  assert.deepEqual(parseFile(a.text(), NOW).stage, { "jira:SC-1": { stage: "auto", at: 300 } });
});

test("parents: the later choice wins, and No parent is a choice too", () => {
  const a = state({}, { "linear:A-2": "linear:A-1" }, { "linear:A-2": 100 });
  const b = state({}, { "linear:A-2": "linear:A-3" }, { "linear:A-2": 200 });
  assert.equal(merge(a, b).parents["linear:A-2"], "linear:A-3");
  const none = state({}, { "linear:A-2": "" }, { "linear:A-2": 300 });
  assert.deepEqual([merge(b, none).parents["linear:A-2"], merge(b, none).parentsAt["linear:A-2"]], ["", 300]);
  const later = state({}, { "linear:A-2": "linear:A-1" }, { "linear:A-2": 400 });
  assert.equal(merge(none, later).parents["linear:A-2"], "linear:A-1");
  // A parent stored before there were times is the oldest.
  assert.equal(merge(state({}, { "linear:A-2": "linear:A-9" }), a).parents["linear:A-2"], "linear:A-1");
});

test("a tie goes the same way on every host", () => {
  const a = state({ "jira:SC-1": { stage: "ready", at: 100 } }, { "jira:SC-2": "jira:SC-1" }, { "jira:SC-2": 100 });
  const b = state({ "jira:SC-1": { stage: "shipped", at: 100 } }, { "jira:SC-2": "" }, { "jira:SC-2": 100 });
  assert.deepEqual(merge(a, b), merge(b, a));
  assert.equal(merge(a, b).stage["jira:SC-1"].stage, "shipped");
});

test("only tracker tasks are synced: a tab's key is another tab on another host", () => {
  const s = state({ "tab:t1": { stage: "ready", at: 1 }, "review:acme/api#8": { stage: "ready", at: 1 }, "github:acme/api#7": "shipped" },
    { "tab:t1": "linear:A-1", "linear:A-2": "tab:t9", "jira:SC-3": "jira:SC-1" }, { "linear:A-2": 5, "jira:SC-3": 5 });
  assert.deepEqual(Object.keys(s.stage), ["review:acme/api#8", "github:acme/api#7"]);
  // A tab parent means none to another host.
  assert.deepEqual(s.parents, { "linear:A-2": "", "jira:SC-3": "jira:SC-1" });
});

test("a tab's entries and a tab parent stay in shared state; a later parent from elsewhere replaces the tab", () => {
  const local = { stage: { "tab:t1": { stage: "ready", at: 1 } }, parents: { "linear:A-2": "tab:t9" }, parentsAt: { "linear:A-2": 50 } };
  assert.deepEqual(sharedChanges(local, merge(state(), normalize(local, NOW))), {});
  const changes = sharedChanges(local, merge(state({}, { "linear:A-2": "linear:A-1" }, { "linear:A-2": 60 }), normalize(local, NOW)));
  assert.deepEqual(changes, { "cc.parents": { "linear:A-2": "linear:A-1" }, "cc.parentsAt": { "linear:A-2": 60 } });
});

test("a time later than now is now", () => {
  const s = state({ "linear:A-1": { stage: "ready", at: NOW + 60_000 } }, { "linear:A-2": "" }, { "linear:A-2": NOW * 2 });
  assert.deepEqual([s.stage["linear:A-1"].at, s.parentsAt["linear:A-2"]], [NOW, NOW]);
  assert.deepEqual(parseFile(file({ stage: { "linear:A-1": { stage: "ready", at: NOW + 1 } } }), NOW).stage["linear:A-1"].at, NOW);
});

test("a missing file is empty; a corrupt, truncated or other version's file is not a file to merge", () => {
  assert.deepEqual(parseFile(null, NOW), state());
  for (const text of ["", "{", '{"version":1,"stage":{', "[]", "null", '{"stage":{}}', '{"version":2}', '{"version":1,"stage":[]}', '{"version":1,"parents":"x"}'])
    assert.equal(parseFile(text, NOW), null, text);
  assert.deepEqual(parseFile(file({ stage: { "linear:A-1": "ready" }, parents: { "linear:A-2": "linear:A-1" } }), NOW),
    state({ "linear:A-1": { stage: "ready", at: 0 } }, { "linear:A-2": "linear:A-1" }, { "linear:A-2": 0 }));
});

test("a missing own file is made from this app's choices, and nothing new writes nothing", async () => {
  const a = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 }, "tab:t1": { stage: "ready", at: 100 } } });
  assert.deepEqual((await round(a)).wrote, true);
  assert.deepEqual(JSON.parse(a.text()), { version: 1, updatedAt: NOW, stage: { "linear:A-1": { stage: "ready", at: 100 } }, parents: {}, parentsAt: {} });
  assert.deepEqual((await round(a)).wrote, false);
});

test("an own file that doesn't parse is written over: only this app writes it", async () => {
  const a = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 } } });
  writeFileSync(a.path, '{"version":1,"stage":{"linear:A-2"');
  assert.equal((await round(a)).wrote, true);
  assert.deepEqual(parseFile(a.text(), NOW).stage, { "linear:A-1": { stage: "ready", at: 100 } });
});

test("a peer's file that doesn't parse is left out, and the others still merge", async () => {
  const a = app(), b = app({ "cc.stage": { "jira:SC-1": { stage: "shipped", at: 100 } } });
  await round(b);
  const r = await syncPeers(a.own, async () => ['{"version":7}', '{"version":1,"stage":{', b.text()], a, now);
  assert.equal(r.skipped, 2);
  assert.deepEqual(a.get("cc.stage"), { "jira:SC-1": { stage: "shipped", at: 100 } });
});

test("with a peer unreachable, this app keeps working on its own and merges once it is back", async () => {
  const a = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 } } }), b = app({ "cc.stage": { "linear:A-9": { stage: "shipped", at: 50 } } });
  await round(b);
  await syncPeers(a.own, async () => [null], a, now);
  assert.deepEqual(a.get("cc.stage"), { "linear:A-1": { stage: "ready", at: 100 } });
  await round(a, [b]);
  assert.deepEqual(a.get("cc.stage"), { "linear:A-1": { stage: "ready", at: 100 }, "linear:A-9": { stage: "shipped", at: 50 } });
});

test("apps linked one way (A to B, B to C) end with every choice, the same everywhere, and then stop writing", async () => {
  const a = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 } } });
  const b = app({ "cc.parents": { "jira:SC-2": "jira:SC-1" }, "cc.parentsAt": { "jira:SC-2": 120 } });
  const c = app({ "cc.stage": { "linear:A-1": { stage: "shipped", at: 200 }, "github:x/y#3": { stage: "review", at: 50 } } });
  // C has no remotes: it only hears what is pushed to it, and is only heard by being read.
  for (let i = 0; i < 3; i++) { await round(a, [b]); await round(b, [c]); await round(c); }
  const want = { "cc.stage": { "github:x/y#3": { stage: "review", at: 50 }, "linear:A-1": { stage: "shipped", at: 200 } },
    "cc.parents": { "jira:SC-2": "jira:SC-1" }, "cc.parentsAt": { "jira:SC-2": 120 } };
  for (const x of [a, b, c]) assert.deepEqual(sortedState(x.all()), want);
  const writes = [a.writes, b.writes, c.writes];
  await round(a, [b]); await round(b, [c]); await round(c);
  assert.deepEqual([a.writes, b.writes, c.writes], writes);
});

test("a choice made after another app's wins, whichever app runs its round last", async () => {
  const a = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 } } });
  const b = app({ "cc.stage": { "linear:A-1": { stage: "review", at: 200 } } });
  await round(b, [a]);
  await round(a, [b]);
  await round(b, [a]);
  assert.deepEqual([a.get("cc.stage")["linear:A-1"], b.get("cc.stage")["linear:A-1"]], [{ stage: "review", at: 200 }, { stage: "review", at: 200 }]);
});

test("a choice made while the files are read is kept, in shared state and in the own file", async () => {
  const a = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 } } }), b = app({ "cc.stage": { "linear:A-1": { stage: "ready", at: 100 } } });
  await round(b);
  await syncPeers(a.own, async () => {
    const text = b.text();
    a.set("cc.stage", { "linear:A-1": { stage: "shipped", at: 900 } });
    return [text];
  }, a, now);
  assert.deepEqual(a.get("cc.stage"), { "linear:A-1": { stage: "shipped", at: 900 } });
  assert.deepEqual(parseFile(a.text(), NOW).stage, { "linear:A-1": { stage: "shipped", at: 900 } });
});

// Herdr's fs on a real folder, for an app's own file: writeTextFile writes only over the text it is given as expected (null: no file).
function ownFs(path, fail = null) {
  return {
    readFile: nodeFs.readFile,
    exists: (p) => nodeFs.access(p).then(() => true, () => false),
    writeTextFile: async (p, text, expected) => {
      if (fail) throw fail;
      const now = await nodeFs.readFile(p, "utf8").catch(() => null);
      if (now !== expected) throw new Error("stale snapshot");
      writeFileSync(`${p}.tmp`, text);
      renameSync(`${p}.tmp`, p);
    },
  };
}

test("own file: a missing file reads as none and is made, and what is written reads back", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "cc-own-")), "command-center-state.json");
  const t = localTransport(path, ownFs(path));
  assert.equal(await t.read(), null);
  await t.write("one");
  assert.equal(readFileSync(path, "utf8"), "one");
  assert.equal(await t.read(), "one");
  await t.write("two");
  assert.equal(await t.read(), "two");
  const a = host({ "cc.stage": { "jira:SC-1": { stage: "shipped", at: 100 } } });
  writeFileSync(path, fileText(state(), 1));
  assert.equal((await syncPeers(localTransport(path, ownFs(path)), async () => [], a, now)).wrote, true);
  assert.deepEqual(parseFile(readFileSync(path, "utf8"), NOW).stage, { "jira:SC-1": { stage: "shipped", at: 100 } });
});

test("own file: a read that fails for a file that is there is an error, not a missing file", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "cc-own-")), "command-center-state.json");
  writeFileSync(path, "x");
  const t = localTransport(path, { ...ownFs(path), readFile: async () => { throw new Error("EACCES"); } });
  await assert.rejects(t.read(), /EACCES/);
});

test("own file: a write something else got in before is skipped; any other failed write is an error", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "cc-own-")), "command-center-state.json");
  writeFileSync(path, "before");
  const t = localTransport(path, ownFs(path));
  assert.equal(await t.read(), "before");
  writeFileSync(path, "theirs");
  await t.write("ours");
  assert.equal(readFileSync(path, "utf8"), "theirs");
  const broken = localTransport(path, ownFs(path, new Error("disk full")));
  await broken.read();
  await assert.rejects(broken.write("ours"), /disk full/);
  assert.equal(readFileSync(path, "utf8"), "theirs");
});
