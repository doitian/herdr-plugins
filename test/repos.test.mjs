// node --test
// The repo Start acts on is the row the 150 px list highlights, so it has to come out of the list the filter shows:
// a pick the filter hides is not highlighted, and an empty list has nothing to start in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { destinationRepo, effectiveRepo, repoAt } from "../mods/cc-start/repos.js";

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

// Step 2 starts in the repo Next carried over, looked up in the list as it is now: a scan that publishes repos in
// between must not move it, and one that drops it must leave nothing rather than someone else's repo.
test("a scan publishing a repo ahead of the chosen one leaves the destination alone", () => {
  const destination = { machine: null, root: BETA.root };
  const later = [repo("/code/aaa-aardvark"), ALPHA, BETA, GAMMA];
  assert.equal(repoAt(later, destination), BETA);
  assert.equal(repoAt([ALPHA, BETA], destination).root, BETA.root);
  // A repo the fallback would have picked first is not the destination.
  assert.equal(repoAt(later, destination), repoAt(REPOS, destination));
});

test("a chosen root that vanishes leaves no destination", () => {
  const destination = { machine: null, root: BETA.root };
  assert.equal(repoAt([ALPHA, GAMMA], destination), null);
  assert.equal(repoAt([], destination), null);
  assert.equal(repoAt(undefined, destination), null);
  assert.equal(repoAt(REPOS, null), null);
  assert.equal(repoAt(REPOS, {}), null);
});

test("both the machine and the root have to match", () => {
  const local = repo("/code/alpha"), remote = { ...local, machine: "builder" };
  assert.equal(repoAt([local, remote], { machine: "builder", root: local.root }), remote);
  assert.equal(repoAt([local, remote], { machine: null, root: local.root }), local);
  assert.equal(repoAt([local, remote], { machine: "other", root: local.root }), null);
  // A remote repo is not the local one of the same path, and a destination with no machine is the local one.
  assert.equal(repoAt([local], { machine: "builder", root: local.root }), null);
  assert.equal(repoAt([remote], { root: local.root }), null);
});

// Step 2 resolves the destination on the machine Next confirmed it on, so a machine becoming ready afterwards — which
// changes the live step-1 host filter and its repo list — leaves it alone, and the confirmed machine going away (or
// its repo) leaves no destination rather than the same path on another computer.
test("an unrelated host becoming ready leaves the confirmed repo available", () => {
  const local = repo("/code/alpha"), remote = { ...local, machine: "builder" };
  // Step 1 with only this computer ready: local alpha is confirmed there, on a list showing nothing else.
  const confirmed = destinationRepo([local], [""], { machine: null, root: local.root });
  assert.equal(confirmed, local);
  // Builder's layout comes ready in between: the dialog's hosts and `all` both gain it, ahead of the local repo.
  const hosts = ["", "builder"], all = [remote, local, repo("/code/beta")];
  assert.equal(destinationRepo(all, hosts, { machine: null, root: local.root }), local);
  // Its own repos are not the destination either: only the confirmed machine's repo of that root is.
  assert.equal(destinationRepo(all, hosts, { machine: "builder", root: local.root }), remote);
});

test("the confirmed machine going away leaves no destination", () => {
  const remote = { ...repo("/code/alpha"), machine: "builder" };
  // Builder's repo is still listed, but its layout is no longer ready: nothing to start in, not the local repo of the
  // same path or anything else.
  assert.equal(destinationRepo([remote], [""], { machine: "builder", root: remote.root }), null);
  assert.equal(destinationRepo([remote, repo("/code/alpha")], ["", "other"], { machine: "builder", root: remote.root }), null);
  // A local destination needs no machine entry, and one with no destination at all has none.
  const local = repo("/code/alpha");
  assert.equal(destinationRepo([local], [""], { machine: null, root: local.root }), local);
  assert.equal(destinationRepo([local], [], { machine: null, root: local.root }), null);
  assert.equal(destinationRepo([local], [""], null), null);
});
