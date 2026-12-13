// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStep } from "../mods/cc-tasks/cycle.js";

// What the toggle leaves behind: the list if it shows the column, the details if it hides it.
const after = (shown, view, step) => step === "show" ? [true, "list"] : step === "details" ? [shown, "details"] : [false, "list"];

test("the detail page hides the column, a hidden one comes back as the list", () => {
  assert.equal(nextStep(true, "details"), "hide");
  assert.equal(nextStep(false, "list"), "show");
  assert.equal(nextStep(false, "details"), "show");
});

test("the list goes to the details, whichever task it shows", () => {
  assert.equal(nextStep(true, "list"), "details");
});

test("the round is hidden, the list, the details and back to hidden", () => {
  let state = [true, "list"], steps = [];
  for (let i = 0; i < 3; i++) {
    const step = nextStep(...state);
    steps.push(step);
    state = after(...state, step);
  }
  assert.deepEqual(steps, ["details", "hide", "show"]);
  assert.deepEqual(state, [true, "list"]);
});
