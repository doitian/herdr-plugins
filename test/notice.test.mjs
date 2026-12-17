// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIRM_MS, noticeShown } from "../mods/cc-tasks/notice.js";

const copied = { text: "Copied the prompt.", command: "prompt", at: 10_000 };

test("a confirmation stands for its moment after the action, and is gone once that has passed", () => {
  assert.equal(noticeShown(copied, 10_000), copied);
  assert.equal(noticeShown(copied, 10_000 + CONFIRM_MS - 1), copied);
  assert.equal(noticeShown(copied, 10_000 + CONFIRM_MS), null);
  assert.equal(noticeShown(copied, 10_000 + 3600_000), null);
});

test("a failure stands until another action on the task replaces it", () => {
  const failed = { text: "notes failed", command: "notes", error: true, at: 10_000 };
  assert.equal(noticeShown(failed, 10_000 + CONFIRM_MS), failed);
  assert.equal(noticeShown(failed, 10_000 + 86400_000), failed);
});

test("a task with no notice says nothing, and the confirmation of an action that said nothing shows nothing", () => {
  assert.equal(noticeShown(undefined, 10_000), null);
  assert.equal(noticeShown(null, 10_000), null);
});
