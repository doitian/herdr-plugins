// node --test test/
// A mod may not import another's file, so cc-sync and cc-tasks each have `open.js`; this keeps the two alike.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openHere as syncOpens } from "../mods/cc-sync/open.js";
import { openHere as tasksOpens } from "../mods/cc-tasks/open.js";

const BOTH = [syncOpens, tasksOpens];
const HERE = { id: "2", machine: null, active: false };
const THERE = { id: "box/7", machine: "box", active: true };
const ARGV = ["exec", "nvim", "/home/me/repo/.agents/tasks/SC-1.md"];

test("a file here opens in a space on this computer while another machine's is shown", () => {
  for (const openHere of BOTH) {
    assert.deepEqual(openHere([THERE, HERE], ARGV, "/home/me/repo", "Notes: SC-1"),
      ["tab.new", { space: "2", folder: "/home/me/repo", argv: ARGV, name: "Notes: SC-1" }]);
  }
});

test("the shown space is used when it is on this computer", () => {
  for (const openHere of BOTH) {
    assert.equal(openHere([{ ...HERE, active: true }, { ...HERE, id: "3" }], ARGV, "/a", "n")[1].space, "2");
  }
});

test("with no space here, a new one is made here, `machine` empty and not the shown space's", () => {
  const windows = ["Invoke-Expression", "& 'nvim' 'C:\\repo\\notes.md'; exit $LASTEXITCODE"];
  for (const openHere of BOTH) {
    assert.deepEqual(openHere([THERE], windows, "C:\\repo", "n"),
      ["space.new", { machine: "", folder: "C:\\repo", argv: windows, tab: "n" }]);
  }
});
