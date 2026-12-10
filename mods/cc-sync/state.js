// Ready, Shipped and Set parent between hosts (settings' `sync`): shared "cc.stage", "cc.parents" and
// "cc.parentsAt" merged with one JSON file on the hub, newest entry per task. No Herdr imports: sync.js gives
// syncOnce its transport and shared state, and test/state.test.mjs runs it under Node.
//
// The file: { version: 1, updatedAt, stage: { <key>: { stage, at } }, parents: { <child>: <parent> | "" },
// parentsAt: { <child>: at } }. A stage of "review" and a parent of "" are kept, not deleted: they are how
// "Move to In review" and "No parent" win over an older Ready or parent another host still has.

export const VERSION = 1;
// Tracker tasks only. A tab: key is a core's own tab id, which on another host is some other tab or none.
const SYNCED = /^(linear|jira|github|review):/;
export const synced = (key) => SYNCED.test(key);
const STAGES = new Set(["ready", "shipped", "review"]);

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
// A time from another host's clock is never later than now here: one in the future would win every merge until it
// passed, and stageOf wouldn't end Ready or Shipped when an agent worked meanwhile.
const time = (v, now) => (Number.isFinite(v) && v > 0 ? Math.min(v, now) : 0);
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const canon = (v) => JSON.stringify(v);

// A stage as { stage, at }, or null. A bare "ready" was stored before stages had a time: any dated one beats it.
export function stageEntry(v, now) {
  const [stage, at] = typeof v === "string" ? [v, 0] : isObject(v) ? [v.stage, v.at] : [];
  return STAGES.has(stage) ? { stage, at: time(at, now) } : null;
}

// A parent as sync sees it: a tab: parent exists only here, so to other hosts the child has none.
const parentValue = (v) => (typeof v === "string" && synced(v) ? v : "");

// The synced part of a state, from the file or from shared state, in one shape. Parents without a time (as stored
// before there were times) count as the oldest.
export function normalize({ stage, parents, parentsAt } = {}, now) {
  const out = { stage: {}, parents: {}, parentsAt: {} };
  for (const [key, v] of Object.entries(isObject(stage) ? stage : {})) {
    const entry = synced(key) && stageEntry(v, now);
    if (entry) out.stage[key] = entry;
  }
  const at = isObject(parentsAt) ? parentsAt : {};
  for (const [key, v] of Object.entries(isObject(parents) ? parents : {})) {
    if (!synced(key) || typeof v !== "string") continue;
    out.parents[key] = parentValue(v);
    out.parentsAt[key] = time(at[key], now);
  }
  return out;
}

// The file's state; text null is a file that isn't there yet. Anything that isn't a version 1 file, a truncated one
// included, is null: merging it as empty would write over everything every host had put there.
export function parseFile(text, now) {
  if (text === null) return normalize({}, now);
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!isObject(data) || data.version !== VERSION) return null;
  if (["stage", "parents", "parentsAt"].some((k) => data[k] !== undefined && !isObject(data[k]))) return null;
  return normalize(data, now);
}

// The later entry; on a tie the one whose JSON sorts last, so every host picks the same one.
const later = (a, b) => (!a ? b : !b ? a : a.at !== b.at ? (a.at > b.at ? a : b) : canon(a) >= canon(b) ? a : b);
const parentAt = (s, key) => (key in s.parents ? { value: s.parents[key], at: s.parentsAt[key] ?? 0 } : null);

export function merge(x, y) {
  const out = { stage: {}, parents: {}, parentsAt: {} };
  for (const key of new Set([...Object.keys(x.stage), ...Object.keys(y.stage)])) out.stage[key] = later(x.stage[key], y.stage[key]);
  for (const key of new Set([...Object.keys(x.parents), ...Object.keys(y.parents)])) {
    const { value, at } = later(parentAt(x, key), parentAt(y, key));
    out.parents[key] = value;
    out.parentsAt[key] = at;
  }
  return out;
}

const ordered = (s) => ({ stage: sorted(s.stage), parents: sorted(s.parents), parentsAt: sorted(s.parentsAt) });
// updatedAt and key order aside.
export const sameState = (a, b) => canon(ordered(a)) === canon(ordered(b));
export const fileText = (s, now) => `${JSON.stringify({ version: VERSION, updatedAt: now, ...ordered(s) }, null, 2)}\n`;

// What to set in shared state for the merged entries, by shared key, only those that changed. Entries only this host
// has (tab: keys, a tab: parent the merge didn't replace) stay, and so does an entry the merge only reads differently:
// a bare "ready" that nothing newer beat keeps holding as it did.
export function sharedChanges(local, merged) {
  const out = {};
  const stage = isObject(local.stage) ? local.stage : {};
  const nextStage = { ...stage };
  for (const [key, entry] of Object.entries(merged.stage)) if (canon(stageEntry(stage[key], Infinity)) !== canon(entry)) nextStage[key] = entry;
  if (canon(nextStage) !== canon(stage)) out["cc.stage"] = nextStage;
  const parents = isObject(local.parents) ? local.parents : {}, parentsAt = isObject(local.parentsAt) ? local.parentsAt : {};
  const nextParents = { ...parents }, nextAt = { ...parentsAt };
  for (const [key, value] of Object.entries(merged.parents)) {
    const at = merged.parentsAt[key];
    if (key in parents && parentValue(parents[key]) === value && time(parentsAt[key], Infinity) === at) continue;
    nextParents[key] = value;
    nextAt[key] = at;
  }
  if (canon(nextParents) !== canon(parents)) out["cc.parents"] = nextParents;
  if (canon(nextAt) !== canon(parentsAt)) out["cc.parentsAt"] = nextAt;
  return out;
}

// One round. transport: { read() → the file's text, or null when it isn't there, and throws on anything else;
// write(text) }. store: { get(key), set(key, value) }, shared state. Shared state is read after the file and set
// before writing it, with nothing awaited between, so a choice made while the file is read or written isn't lost.
// A host whose write another one overwrote still has its entries in shared state, and puts them back next round.
export async function syncOnce(transport, store, now = Date.now) {
  const text = await transport.read();
  const file = parseFile(text, now());
  if (!file) throw new Error("the state file is not a version 1 Command Center state file: fix or delete it");
  const at = now();
  const local = { stage: store.get("cc.stage"), parents: store.get("cc.parents"), parentsAt: store.get("cc.parentsAt") };
  const merged = merge(file, normalize(local, at));
  const changes = sharedChanges(local, merged);
  for (const [key, value] of Object.entries(changes)) store.set(key, value);
  const write = !sameState(merged, file);
  if (write) await transport.write(fileText(merged, at));
  return { changed: Object.keys(changes), wrote: write };
}

// The hub's own file, without starting node each round; fs is Herdr's (readFile, exists, writeTextFile), passed in.
// fs has no rename: writeTextFile replaces the file atomically, and only if it is still what was read.
export function localTransport(path, fs) {
  let read = null;
  return {
    read: async () => {
      try { read = await fs.readFile(path, "utf8"); } catch (e) {
        if (await fs.exists(path).catch(() => true)) throw e;
        read = null;
      }
      return read;
    },
    write: async (text) => {
      try { await fs.writeTextFile(path, text, read); } catch (e) {
        // A mirror wrote meanwhile: next round merges its file with what is still in shared state here.
        const now = await fs.readFile(path, "utf8").catch(() => null);
        if (now === read) throw e;
      }
    },
  };
}
