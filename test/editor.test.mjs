// node --test test/
// A mod may not import another's file, so cc-sync and cc-tasks each have `editor.js`; this keeps the two alike.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editorArgv as syncEdits } from "../mods/cc-sync/editor.js";
import { editorArgv as tasksEdits } from "../mods/cc-tasks/editor.js";

const BOTH = [syncEdits, tasksEdits];
const FILE = "/home/me/repo/.agents/tasks/SC-1.md";

test("settings' notes.editor wins over $EDITOR, its words split on whitespace", () => {
  for (const editorArgv of BOTH) {
    assert.deepEqual(editorArgv(FILE, "nvim -u NONE", "code --wait"), ["nvim", "-u", "NONE", FILE]);
    assert.deepEqual(editorArgv(FILE, " code  --wait ", "hx"), ["code", "--wait", FILE]);
  }
});

test("an empty or missing notes.editor uses $EDITOR's words, the file last", () => {
  for (const editorArgv of BOTH) {
    assert.deepEqual(editorArgv(FILE, "", "code --wait"), ["code", "--wait", FILE]);
    assert.deepEqual(editorArgv(FILE, "   ", " code --wait "), ["code", "--wait", FILE]);
    assert.deepEqual(editorArgv(FILE, undefined, "hx"), ["hx", FILE]);
    assert.deepEqual(editorArgv(FILE, null, "hx"), ["hx", FILE]);
  }
});

test("with neither, nvim, whatever the empty value is", () => {
  for (const editorArgv of BOTH) {
    for (const setting of ["", "  ", undefined, null]) {
      for (const editor of ["", " ", undefined, null]) {
        assert.deepEqual(editorArgv(FILE, setting, editor), ["nvim", FILE]);
      }
    }
  }
});
