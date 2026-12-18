// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMIT, entries, record, step } from "../mods/cc-picker/history.js";

const ten = Array.from({ length: 10 }, (_, i) => `q${i + 1}`);

test("a query that ran goes to the front of the history, newest first", () => {
  assert.deepEqual(record([], "bofc"), ["bofc"]);
  assert.deepEqual(record(["a"], "b"), ["b", "a"]);
  // Typed with space around it, it is the same search: neither the space nor the query around it is kept.
  assert.deepEqual(record(["a"], "  b  "), ["b", "a"]);
  // Nothing typed, nothing to remember.
  assert.deepEqual(record(["a"], ""), ["a"]);
  assert.deepEqual(record(["a"], "   "), ["a"]);
  assert.deepEqual(record(["a"], null), ["a"]);
});

test("a search already remembered is moved to the front, not given a second slot", () => {
  // The same query twice in a row is one entry.
  assert.deepEqual(record(record(["a", "b"], "c"), "c"), ["c", "a", "b"]);
  // An old one comes back to the front.
  assert.deepEqual(record(["a", "b", "c"], "b"), ["b", "a", "c"]);
  // Matching ignores case, so the same search in another case is the same search, in the spelling just typed.
  assert.deepEqual(record(["bofc", "herdr"], "BOFC"), ["BOFC", "herdr"]);
  // Already the newest as typed: the same array comes back, so nothing is written.
  const list = ["c", "a"];
  assert.equal(record(list, "c"), list);
});

test("the history is exactly the last ten searches, and the eleventh drops the oldest", () => {
  assert.deepEqual(record(ten, "q11"), ["q11", ...ten.slice(0, 9)]);
  assert.equal(record(ten, "q11").length, LIMIT);
  // A search already in a full history moves up without pushing anything out.
  assert.deepEqual(record(ten, "q7"), ["q7", ...ten.filter((q) => q !== "q7")]);
  assert.deepEqual(record(ten, "q1"), ["q1", ...ten.slice(1)]);
});

test("what localStorage kept is read back, and nothing it can't read is a history", () => {
  assert.deepEqual(entries(JSON.stringify(["a", "b"])), ["a", "b"]);
  assert.deepEqual(entries(null), []);
  assert.deepEqual(entries(""), []);
  assert.deepEqual(entries("not json"), []);
  assert.deepEqual(entries('{"a":1}'), []);
  assert.deepEqual(entries('"a"'), []);
  // Only strings that say something, and no more than ten of them.
  assert.deepEqual(entries(JSON.stringify(["a", 42, null, "  ", "b", {}])), ["a", "b"]);
  assert.deepEqual(entries(JSON.stringify([...ten, "q11"])), ten);
});

test("ctrl+p from an empty history does nothing", () => {
  assert.equal(step({ history: [], query: "typed" }, -1), null);
  assert.equal(step({ history: [], query: "typed" }, 1), null);
});

test("ctrl+p shows the newest search and then one older each time", () => {
  const history = ["b", "a"];
  assert.deepEqual(step({ history, query: "typed" }, -1), { at: 0, draft: "typed", value: "b" });
  assert.deepEqual(step({ history, at: 0, draft: "typed", query: "b" }, -1), { at: 1, draft: "typed", value: "a" });
});

test("ctrl+p stops at the oldest search instead of wrapping, and keeps the draft", () => {
  const history = ["b", "a"];
  assert.equal(step({ history, at: 1, draft: "typed", query: "a" }, -1), null);
  // One entry: back once, then nowhere.
  assert.deepEqual(step({ history: ["only"], query: "" }, -1), { at: 0, draft: "", value: "only" });
  assert.equal(step({ history: ["only"], at: 0, draft: "", query: "only" }, -1), null);
});

test("ctrl+n walks back towards the newest, and past it puts back what was typed", () => {
  const history = ["c", "b", "a"], draft = "typed";
  assert.deepEqual(step({ history, at: 2, draft, query: "a" }, 1), { at: 1, draft, value: "b" });
  assert.deepEqual(step({ history, at: 1, draft, query: "b" }, 1), { at: 0, draft, value: "c" });
  // At the newest, forward is the box as it was before the first ctrl+p.
  assert.deepEqual(step({ history, at: 0, draft, query: "c" }, 1), { at: null, draft: null, value: "typed" });
  // An empty draft is an empty box.
  assert.deepEqual(step({ history: ["c"], at: 0, draft: "", query: "c" }, 1), { at: null, draft: null, value: "" });
});

test("ctrl+n does nothing when nothing was recalled", () => {
  assert.equal(step({ history: ["b", "a"], query: "typed" }, 1), null);
});

// A step onto the query already in the box still moves the position — the box is not redrawn, but the next ctrl+p must
// be the older entry and the next ctrl+n the one this came from.
test("a step onto what is already typed still moves the position", () => {
  const history = ["docs", "herdr"];
  assert.deepEqual(step({ history, query: "docs" }, -1), { at: 0, draft: "docs", value: "docs" });
  assert.deepEqual(step({ history, at: 0, draft: "docs", query: "docs" }, -1), { at: 1, draft: "docs", value: "herdr" });
  assert.deepEqual(step({ history, at: 1, draft: "docs", query: "herdr" }, 1), { at: 0, draft: "docs", value: "docs" });
});

test("a whole run goes back to the oldest and forward again to the draft", () => {
  const history = ["c", "b", "a"], draft = "half typed";
  let state = { history, at: null, draft: null, query: draft }, seen = [];
  for (;;) {
    const next = step(state, -1);
    if (!next) break;
    state = { history, at: next.at, draft: next.draft, query: next.value };
    seen.push(state.query);
  }
  assert.deepEqual(seen, ["c", "b", "a"]);
  seen = [];
  for (;;) {
    const next = step(state, 1);
    if (!next) break;
    state = { history, at: next.at, draft: next.draft, query: next.value };
    seen.push(state.query);
  }
  assert.deepEqual(seen, ["b", "c", draft]);
  assert.equal(state.at, null);
  // The draft is what the box held before the first ctrl+p, even though the box changed under it.
  assert.equal(state.draft, null);
});
