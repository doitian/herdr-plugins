// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { openHere } from "../mods/cc-sync/open.js";

const HERE = { id: "2", machine: null, active: false };
const THERE = { id: "box/7", machine: "box", active: true };
const ARGV = ["exec", "nvim", "/home/me/.config/herdr-app/command-center.json"];

test("the settings tab opens in a space on this computer while another machine's is shown", () => {
  assert.deepEqual(openHere([THERE, HERE], ARGV, "/home/me/.config/herdr-app", "Command Center settings"),
    ["tab.new", { space: "2", folder: "/home/me/.config/herdr-app", argv: ARGV, name: "Command Center settings" }]);
});

test("the shown space is used when it is on this computer", () => {
  assert.equal(openHere([{ ...HERE, active: true }, { ...HERE, id: "3" }], ARGV, "/a", "n")[1].space, "2");
});

test("with no space here, a new one is made here rather than where a space is shown", () => {
  const windows = ["Invoke-Expression", "& 'nvim' 'C:\\Users\\me\\.config\\herdr-app\\command-center.json'; exit $LASTEXITCODE"];
  assert.deepEqual(openHere([THERE], windows, "C:\\Users\\me\\.config\\herdr-app", "n"),
    ["space.new", { machine: "", folder: "C:\\Users\\me\\.config\\herdr-app", argv: windows, tab: "n" }]);
});
