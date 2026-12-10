// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGitState } from "../mods/cc-sync/git-state.js";

// The script's answer, as printf writes it: one tagged line per fact.
const answer = (...lines) => `${lines.join("\n")}\n`;

test("a checkout on a branch level with its upstream", () => {
  const state = parseGitState(answer("branch main", "upstream origin/main", "level 0\t0", "changed 0"));
  assert.deepEqual(state, { branch: "main", upstream: "origin/main", behind: 0, ahead: 0, changed: 0 });
});

test("macOS pads wc's count, and a branch can stand ahead of and behind its upstream", () => {
  const state = parseGitState(answer("branch eng-412-retry-webhooks", "upstream origin/eng-412-retry-webhooks", "level 1\t2", "changed       3"));
  assert.deepEqual(state, { branch: "eng-412-retry-webhooks", upstream: "origin/eng-412-retry-webhooks", behind: 1, ahead: 2, changed: 3 });
});

test("without an upstream the branch has no level, and its first commit counts as a change", () => {
  const state = parseGitState(answer("branch main", "upstream ", "level - -", "changed 1"));
  assert.deepEqual(state, { branch: "main", upstream: null, behind: null, ahead: null, changed: 1 });
});

test("a detached HEAD has no branch to name", () => {
  const state = parseGitState(answer("branch ", "upstream ", "level - -", "changed 0"));
  assert.deepEqual(state, { branch: null, upstream: null, behind: null, ahead: null, changed: 0 });
});

test("an answer that isn't one names no checkout", () => {
  assert.equal(parseGitState("fatal: not a git repository\n"), null);
  assert.equal(parseGitState(""), null);
  assert.equal(parseGitState(null), null);
});