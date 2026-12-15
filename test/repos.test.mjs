// node --test
// The repo Start acts on is the row the 150 px list highlights, so it has to come out of the list the filter shows:
// a pick the filter hides is not highlighted, and an empty list has nothing to start in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { effectiveRepo } from "../mods/cc-start/repos.js";

const repo = (root) => ({ root, name: root.split("/").pop(), slugs: [] });

const ALPHA = repo("/code/alpha"), BETA = repo("/code/beta"), GAMMA = repo("/code/gamma");
const REPOS = [ALPHA, BETA, GAMMA];

test("a pick the filter keeps is the repo", () => {
  assert.equal(effectiveRepo(REPOS, BETA.root, ALPHA), BETA);
  assert.equal(effectiveRepo([BETA, GAMMA], BETA.root, null), BETA);
});

test("a pick the filter hides gives way to the first shown", () => {
  assert.equal(effectiveRepo([BETA, GAMMA], ALPHA.root, null), BETA);
  // The suggestion is hidden too: the first shown wins over both.
  assert.equal(effectiveRepo([GAMMA], ALPHA.root, BETA), GAMMA);
});

test("an empty filtered list has no repo", () => {
  assert.equal(effectiveRepo([], ALPHA.root, BETA), null);
  assert.equal(effectiveRepo([], null, null), null);
  assert.equal(effectiveRepo(undefined, ALPHA.root, ALPHA), null);
});

test("with no pick, the suggestion while it is shown, then the first", () => {
  assert.equal(effectiveRepo(REPOS, null, BETA), BETA);
  assert.equal(effectiveRepo(REPOS, "", GAMMA), GAMMA);
  assert.equal(effectiveRepo([BETA], null, ALPHA), BETA);
  assert.equal(effectiveRepo(REPOS, null, null), ALPHA);
});

test("a pick on another host's repos, or one that is gone, is not a repo here", () => {
  assert.equal(effectiveRepo(REPOS, "/elsewhere/delta", null), ALPHA);
  // A repo with no root is no pick at all.
  assert.equal(effectiveRepo([{ root: null, name: "odd" }, BETA], null, null).root, null);
});
