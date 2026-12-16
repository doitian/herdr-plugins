// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { notesArgs, clearArgs, promptOf } from "../mods/cc-tasks/files.js";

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

// What is pasted into the terminal names the file, so the whole path, and the heading only where a section of a file
// holds the notes: a task with an issue or PR is its file.
const NOTE = { root: "/Users/me/repo", key: "SC-15153", file: "SC-15153.md", section: null };

test("a task's notes are referenced by their file, and a tab's by its file and the heading they are under", () => {
  assert.equal(promptOf(NOTE), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, file: "api.md", section: "t42" }), "@/Users/me/repo/.agents/tasks/api.md under heading \"## t42\"");
});

// A space ends a path in a shell, so the path alone takes quotes, after the `@`; the heading's own stay as they are.
test("a path with a space is quoted after the @, and nothing else is", () => {
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/my repo" }), "@\"/Users/me/my repo/.agents/tasks/SC-15153.md\"");
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/my repo", file: "api.md", section: "t42" }),
    "@\"/Users/me/my repo/.agents/tasks/api.md\" under heading \"## t42\"");
  assert.equal(promptOf({ ...NOTE, file: "a b.md", section: "t42" }), "@\"/Users/me/repo/.agents/tasks/a b.md\" under heading \"## t42\"");
});

// A Windows root comes with backslashes and a drive, and a prompt reads a path with slashes on every OS, a trailing
// separator or not.
test("a Windows root is spelled with slashes, with no doubled separator", () => {
  assert.equal(promptOf({ ...NOTE, root: "C:\\Users\\me\\codebase\\herdr-plugins" }),
    "@C:/Users/me/codebase/herdr-plugins/.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/repo/" }), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, root: "C:\\" }), "@C:/.agents/tasks/SC-15153.md");
});
