// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupArgv } from "../mods/cc-new-menu/setup.js";

const MAIN = "/Users/ian/codebase/fiber";

test("the menu's setup runs in the new worktree with the main checkout in the environment", () => {
  const setup = 'git-wta --setup "$ROOT_WORKTREE_PATH" .';
  assert.deepEqual(setupArgv(MAIN, setup, false), ["env", `ROOT_WORKTREE_PATH=${MAIN}`, "sh", "-c", setup]);
});

test("a Windows host runs it as PowerShell text, with its path as one quoted string", () => {
  assert.deepEqual(setupArgv("C:/code/Ian's fiber", "npm install", true),
    ["Invoke-Expression", "$env:ROOT_WORKTREE_PATH = 'C:/code/Ian''s fiber'\nnpm install"]);
});
