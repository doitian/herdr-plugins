// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { backoff } from "../mods/cc-sync/backoff.js";

test("the wait doubles with each quiet run in a row, from the first after news up to the most", () => {
  const minute = 60_000;
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((n) => backoff(n, minute, 8 * minute) / minute), [1, 2, 4, 8, 8, 8]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => backoff(n, minute, 15 * minute) / minute), [1, 2, 4, 8, 15, 15]);
});
