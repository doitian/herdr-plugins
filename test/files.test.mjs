// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { notesArgs, clearArgs } from "../mods/cc-tasks/files.js";

const REMOTE = { root: "/Users/me/repo", key: "A-1", file: "A-1.md", section: null, heading: "A-1: Fix the thing", machine: "d9l" };

// Notes made here for a repo there leave the editor with no file to open: the machine they are on is part of the ask.
test("notes are made on the machine they are on, and here when that is this computer", () => {
  assert.deepEqual(notesArgs(REMOTE),
    { root: "/Users/me/repo", file: "A-1.md", section: null, heading: "A-1: Fix the thing", on: "d9l" });
  assert.equal(notesArgs({ ...REMOTE, machine: null }).on, null);
});

test("a summary is cleared on the machine it is on", () => {
  assert.deepEqual(clearArgs(REMOTE), { root: "/Users/me/repo", key: "A-1", on: "d9l" });
  assert.equal(clearArgs({ ...REMOTE, machine: null }).on, null);
});
