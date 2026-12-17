// node --test test/
// The notes editor is settings' `notes.editor`: its own words, then the file it is to open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editorArgv } from "../mods/cc-tasks/editor.js";

const FILE = "/home/me/repo/.agents/tasks/api-t42.md";

test("the arguments are the editor's own and the file, whatever the editor", () => {
  for (const editor of [["nvim"], ["code"], ["emacs"], ["nvim", "-p"], ["zed", "--wait"]]) {
    assert.deepEqual(editorArgv(editor, FILE), [...editor, FILE]);
  }
});

test("an editor nobody named is nvim", () => {
  assert.deepEqual(editorArgv([], FILE), ["nvim", FILE]);
});

// A repo's root comes from Git, which spells a Windows path with slashes: the file is handed on so spelled.
test("a Windows root keeps its spelling", () => {
  assert.deepEqual(editorArgv(["nvim"], "C:/repo/.agents/tasks/api-t42.md"), ["nvim", "C:/repo/.agents/tasks/api-t42.md"]);
});
