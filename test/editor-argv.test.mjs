// node --test test/
// The notes editor is settings' `notes.editor`, whose first word says how it takes a line, if it takes one at all.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editorArgv } from "../mods/cc-tasks/editor.js";

const FILE = "/home/me/repo/.agents/tasks/api.md";

test("with no line the arguments are the editor's own and the file, whatever the editor", () => {
  for (const editor of [["nvim"], ["code"], ["emacs"], ["nvim", "-p"], []]) {
    assert.deepEqual(editorArgv(editor, FILE, null), [...(editor.length ? editor : ["nvim"]), FILE]);
    assert.deepEqual(editorArgv(editor, FILE), [...(editor.length ? editor : ["nvim"]), FILE]);
  }
});

test("vim, code and the editors that take `file:line` are given the line in their own way", () => {
  assert.deepEqual(editorArgv(["nvim"], FILE, 12), ["nvim", "+12", FILE]);
  assert.deepEqual(editorArgv(["vim", "-p"], FILE, 1), ["vim", "-p", "+1", FILE]);
  assert.deepEqual(editorArgv([], FILE, 12), ["nvim", "+12", FILE]);
  assert.deepEqual(editorArgv(["code"], FILE, 12), ["code", "--goto", `${FILE}:12`]);
  assert.deepEqual(editorArgv(["codium"], FILE, 12), ["codium", "--goto", `${FILE}:12`]);
  assert.deepEqual(editorArgv(["hx"], FILE, 12), ["hx", `${FILE}:12`]);
  assert.deepEqual(editorArgv(["zed", "--wait"], FILE, 12), ["zed", "--wait", `${FILE}:12`]);
});

test("an editor not in the table opens at the top, the arguments as they were", () => {
  assert.deepEqual(editorArgv(["emacs"], FILE, 12), ["emacs", FILE]);
  assert.deepEqual(editorArgv(["nvim-qt"], FILE, 12), ["nvim-qt", FILE]);
});

// The line comes from a program's answer, so anything but a positive integer is no line at all.
test("a line that is not a whole number of at least 1 is no line", () => {
  for (const line of [0, -3, 1.5, "12", true, undefined]) {
    assert.deepEqual(editorArgv(["nvim"], FILE, line), ["nvim", FILE]);
  }
});

// A repo's root comes from Git, which spells a Windows path with slashes: the file is handed on so spelled, and the line
// is put around it, never into it.
test("a Windows root keeps its spelling, with the line added around it", () => {
  const file = "C:/repo/.agents/tasks/api.md";
  assert.deepEqual(editorArgv(["nvim"], file), ["nvim", file]);
  assert.deepEqual(editorArgv(["nvim"], file, 3), ["nvim", "+3", file]);
  assert.deepEqual(editorArgv(["code"], file, 3), ["code", "--goto", `${file}:3`]);
  assert.deepEqual(editorArgv(["emacs"], file, 3), ["emacs", file]);
});
