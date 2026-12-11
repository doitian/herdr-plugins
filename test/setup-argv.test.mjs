// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupArgv } from "../mods/cc-sync/setup-argv.js";

const MAIN = "/Users/ian/codebase/fiber";

test("a setup with no agent is the setup itself, with the main checkout in the environment", () => {
  assert.deepEqual(setupArgv(MAIN, "git-wta --setup .", [], false), ["env", `ROOT_WORKTREE_PATH=${MAIN}`, "sh", "-c", "git-wta --setup .", "sh"]);
});

test("an agent runs after a setup that succeeds", () => {
  const argv = setupArgv(MAIN, "make deps", ["claude", "--permission-mode", "plan", "Work on ENG-412"], false);
  assert.equal(argv[0], "env");
  assert.equal(argv[1], `ROOT_WORKTREE_PATH=${MAIN}`);
  assert.equal(argv[2], "sh");
  // $0 for that sh, so the agent's words arrive as "$@": nothing in them is read as shell text.
  assert.deepEqual(argv.slice(6), ["claude", "--permission-mode", "plan", "Work on ENG-412"]);
  assert.match(argv[4], /^make deps\ncode=\$\?\n/);
  assert.match(argv[4], /exec "\$@"$/);
});

test("an issue's title reaches the agent as one argument, whatever it holds", () => {
  const title = `it's "quoted" \`tick\` $(touch PWNED) ; & | > /tmp/nope\nsecond line`;
  const argv = setupArgv(MAIN, "make deps", ["claude", title], false);
  assert.equal(argv.at(-1), title);
  assert.equal(argv.filter((a) => a === title).length, 1);
});

test("a Windows host runs the setup as PowerShell, which exits after the agent", () => {
  const argv = setupArgv("C:\\code\\fiber", "npm install", ["claude", "it's a title"], true);
  assert.deepEqual(argv.slice(0, 1), ["Invoke-Expression"]);
  assert.match(argv[1], /^\$env:ROOT_WORKTREE_PATH = 'C:\\code\\fiber'\nnpm install\n/);
  // A single quote in an argument is doubled, so PowerShell reads it as text.
  assert.match(argv[1], /& 'claude' 'it''s a title'\nexit \$LASTEXITCODE$/);
});

test("a Windows host without an agent runs only the setup", () => {
  assert.deepEqual(setupArgv("C:\\code\\fiber", "npm install", [], true), ["Invoke-Expression", "$env:ROOT_WORKTREE_PATH = 'C:\\code\\fiber'\nnpm install"]);
});