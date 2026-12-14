// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStep } from "../mods/cc-tasks/cycle.js";

test("a hidden column and the details page come back as the list", () => {
  assert.equal(nextStep(false, "list"), "show");
  assert.equal(nextStep(false, "details"), "show");
  assert.equal(nextStep(true, "details"), "show");
});

test("the list hides the column", () => {
  assert.equal(nextStep(true, "list"), "hide");
});

test("the round is the list, hidden, and the list again", () => {
  let state = [true, "list"], steps = [];
  for (let i = 0; i < 2; i++) {
    const step = nextStep(...state);
    steps.push(step);
    state = step === "show" ? [true, "list"] : [false, "list"];
  }
  assert.deepEqual(steps, ["hide", "show"]);
  assert.deepEqual(state, [true, "list"]);
});
