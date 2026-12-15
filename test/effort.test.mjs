// node --test
// One table says which agents take an effort level, under which flag, and how each level is named there: Start's dialog
// reads it for its control, agent-argv.js for the command. A mod's imports stay in its own folder, so cc-start has a
// copy, and the two must not drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EFFORTS, effortArgv, effortLevels } from "../mods/cc-sync/effort.js";
import * as copied from "../mods/cc-start/effort.js";

const KEYS = ["claude", "pi", "opencode", "future", "shell", "", "constructor", "toString"];
const LEVELS = ["", "default", "low", "medium", "high", "xhigh", "max", "minimal", "off", "turbo", "constructor"];

test("cc-start's copy is cc-sync's file", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("../mods/cc-start/effort.js"), read("../mods/cc-sync/effort.js"));
});

test("cc-start's copy of the table answers as cc-sync's does", () => {
  assert.deepEqual(copied.EFFORTS, EFFORTS);
  for (const key of KEYS) {
    assert.deepEqual(copied.effortLevels(key), effortLevels(key), key);
    for (const level of LEVELS) assert.deepEqual(copied.effortArgv(key, level), effortArgv(key, level), `${key} ${level}`);
  }
});

test("Claude Code and pi have the dialog's chips; OpenCode and an unnamed agent have no control at all", () => {
  assert.deepEqual(effortLevels("claude").map((e) => e.id), ["low", "medium", "high", "xhigh", "max"]);
  assert.deepEqual(effortLevels("pi").map((e) => e.id), ["low", "medium", "high", "xhigh", "max"]);
  // OpenCode's minimal interface has no effort or variant flag, and no contributor has named one for another agent.
  for (const key of ["opencode", "future", "shell", ""]) assert.deepEqual(effortLevels(key), [], key);
});

test("the flag each agent takes the level with, and the level as it names it", () => {
  for (const level of ["low", "medium", "high", "xhigh", "max"]) {
    assert.deepEqual(effortArgv("claude", level), ["--effort", level]);
    assert.deepEqual(effortArgv("pi", level), ["--thinking", level]);
  }
  assert.deepEqual(effortArgv("claude", "max"), ["--effort", "max"]);
  assert.deepEqual(effortArgv("pi", "xhigh"), ["--thinking", "xhigh"]);
});

test("no level, or one the agent doesn't name, is no flag at all", () => {
  for (const key of KEYS) {
    for (const level of ["", undefined, "default", "turbo"]) assert.deepEqual(effortArgv(key, level), [], `${key} ${level}`);
    assert.deepEqual(effortArgv(key, "high"), effortLevels(key).length ? effortArgv(key, "high") : []);
  }
  // pi's off and minimal are not chips the dialog offers, so they are not levels it hands over either.
  assert.deepEqual(effortArgv("pi", "minimal"), []);
  assert.deepEqual(effortArgv("pi", "off"), []);
});

test("every chip an agent shows is a level it can be told, and every level it names has a chip", () => {
  for (const key of ["claude", "pi"]) {
    assert.deepEqual(effortLevels(key).map((e) => e.id), EFFORTS.map((e) => e.id));
    for (const { id } of effortLevels(key)) assert.equal(effortArgv(key, id).length, 2, `${key} ${id}`);
  }
});

test("an agent or a level named like an object's own key is none, not the object's", () => {
  for (const key of ["constructor", "toString", "__proto__"]) {
    assert.deepEqual(effortLevels(key), [], key);
    assert.deepEqual(effortArgv(key, "high"), [], key);
  }
  assert.deepEqual(effortArgv("claude", "constructor"), []);
  assert.deepEqual(effortArgv("pi", "toString"), []);
});

test("a level read off a job that doesn't name it is dropped, not clamped", () => {
  assert.deepEqual(effortArgv("future", "max"), []);
  assert.deepEqual(effortArgv("opencode", "max"), []);
  assert.deepEqual(effortArgv("claude", "minimal"), []);
});
