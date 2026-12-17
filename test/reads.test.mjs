// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { current, opened } from "../mods/cc-tasks/reads.js";

// The notes of a task whose document the Create action just made: a read of them that was in the air when the document
// was written, and one the panel asked for before it had the address, must not land over it.
test("an older read's answer is dropped once a write or a later read opens its own", () => {
  const reads = {}, id = "SOL:document:Solopreneur/SOL-12";
  // The minute refresh (first) and the read a shown task starts (second): the answer of the first is not the notes.
  const refresh = opened(reads, id), shown = opened(reads, id);
  assert.equal(current(reads, id, refresh), false);
  assert.equal(current(reads, id, shown), true);
  // The row's create finishes while that read is still in the air: nothing opened before the write may land, and the
  // read the write asks for is the one kept.
  const afterWrite = opened(reads, id);
  assert.equal(current(reads, id, shown), false);
  const reread = opened(reads, id);
  assert.equal(current(reads, id, afterWrite), false);
  assert.equal(current(reads, id, reread), true);
});

test("another task's read is its own, and a task never read has nothing to keep", () => {
  const reads = {};
  const first = opened(reads, "a"), second = opened(reads, "b");
  assert.equal(current(reads, "a", first), true);
  assert.equal(current(reads, "b", second), true);
  // The panel keeps one number per task's notes: a second read of one leaves the other's answer its own.
  const again = opened(reads, "a");
  assert.equal(current(reads, "a", first), false);
  assert.equal(current(reads, "a", again), true);
  assert.equal(current(reads, "b", second), true);
  assert.equal(current(reads, "never", undefined), true);
  assert.equal(current(reads, "a", undefined), false);
});
