// node --test
// The branch Start makes: a review keeps the PR's, a Linear issue the name Linear gave it, and every other task gets
// its key and its title. The key is lower case unless settings' `branch` says otherwise, per ticket prefix. A fast
// agent's answer may replace the name while the field still holds it, and only then.
import { test } from "node:test";
import assert from "node:assert/strict";
import { branchAnswer, branchEdited, branchName, branchProblem, keyLowercase, typedName } from "../mods/cc-start/branch.js";

const jira = (identifier, title, more) => ({ provider: "jira", identifier, title, ...more });
const linear = (identifier, title, more) => ({ provider: "linear", identifier, title, ...more });

test("a key in lower case by default, and the title after it", () => {
  assert.equal(branchName(jira("SC-1120", "Add user export")), "sc-1120-add-user-export");
  assert.equal(branchName(linear("SOL-8", "Switch plans")), "sol-8-switch-plans");
});

test("with the repo's setting off, the key keeps its own case", () => {
  assert.equal(branchName(jira("SC-1120", "Add user export"), false), "SC-1120-add-user-export");
  assert.equal(branchName(linear("SOL-8", "Switch plans"), false), "SOL-8-switch-plans");
});

test("a title's own capitals go either way, since the key is what a repo's rule names", () => {
  assert.equal(branchName(jira("SC-1120", "Fix API OAuth"), false), "SC-1120-fix-api-oauth");
});

test("a branch that is already named is its own: a review's and Linear's branchName", () => {
  assert.equal(branchName({ provider: "review", branch: "me/SC-1120-add-user-export" }, false), "me/SC-1120-add-user-export");
  assert.equal(branchName(linear("SOL-8", "Switch", { branchName: "ian/sol-8-switch" }), false), "ian/SOL-8-switch");
  // A name that never carried the key is left alone.
  assert.equal(branchName(linear("SOL-8", "Switch", { branchName: "ian/switch-plans" }), false), "ian/switch-plans");
  // A key the settings keep as written is written that way inside Linear's own name too.
  assert.equal(branchName(linear("SC-1120", "Switch", { branchName: "ian/sc-1120-switch" }), false), "ian/SC-1120-switch");
  assert.equal(branchName(linear("SC-1120", "Switch", { branchName: "ian/sc-1120-switch" }), true), "ian/sc-1120-switch");
});

test("a GitHub issue is its number, which no case changes", () => {
  assert.equal(branchName({ provider: "github", number: 57, title: "Crash on save" }), "57-crash-on-save");
  assert.equal(branchName({ provider: "github", number: 57, title: "Crash on save" }, false), "57-crash-on-save");
});

test("the little words go, so the name reads shorter", () => {
  assert.equal(branchName(jira("SC-1", "Fix the login redirect for an admin")), "sc-1-fix-login-redirect-for-admin");
  assert.equal(branchName(jira("SC-1", "An order and the day")), "sc-1-order-day");
  // A preposition is not one of them: it can be what a name means.
  assert.equal(branchName(jira("SC-1", "Crash on save")), "sc-1-crash-on-save");
  // A title of nothing but little words keeps them: a branch is never just its key and a dash.
  assert.equal(branchName(jira("SC-1", "The")), "sc-1-the");
});

test("long titles are cut at a word boundary, inside a word only when it is that long alone", () => {
  const long = branchName(jira("SC-1", "implement support for the quarterly reporting dashboard export"));
  assert.equal(long, "sc-1-implement-support-for-quarterly-reporting");
  assert.equal(long.endsWith("-"), false);
  // One word longer than the 48 allowed characters is cut inside it.
  assert.equal(branchName(jira("SC-1", "a".repeat(60))), `sc-1-${"a".repeat(48)}`);
});

test("punctuation between words is one dash", () => {
  assert.equal(branchName(jira("SC-1", "  Fix -- the (login) redirect!  ")), "sc-1-fix-login-redirect");
});

test("a title that makes no slug leaves the key alone", () => {
  assert.equal(branchName(jira("SC-1", "")), "sc-1");
  assert.equal(branchName(jira("SC-1", "!!!")), "sc-1");
  assert.equal(branchName(jira("SC-1", "实施修复")), "sc-1");
});

test("the field's name is what you typed, until it is the name it was given", () => {
  assert.equal(typedName("my-name", "auto-name"), "my-name");
  assert.equal(typedName("  my name  ", "auto-name"), "my-name");
  // Still the name it was given, or emptied: the item's and the repo's name stands.
  assert.equal(typedName("auto-name", "auto-name"), "");
  assert.equal(typedName(" auto-name ", "auto-name"), "");
  assert.equal(typedName("", "auto-name"), "");
  assert.equal(typedName(undefined, ""), "");
});

test("what git won't take as a branch is caught before it is made", () => {
  assert.equal(branchProblem("sc-1-fix-login"), "");
  // A branch name goes to git as one argument, so what git takes is all that is checked: `;` and other letters a
  // shell would mind are fine, and so is a name that isn't ASCII.
  assert.equal(branchProblem("ian/sc-1-fix;rm"), "");
  assert.equal(branchProblem("ian/修复"), "");
  for (const bad of ["", "a b", "a~b", "a^", "a:b", "a?", "a*", "a[b", "a\\b", "-a", "a..b", "a@{", "a//b", "/a", "a/", "a.",
    "a.lock", "a.lock/b", ".a", "a/.b", "@", "HEAD", "a\u0001b"])
    assert.notEqual(branchProblem(bad), "", JSON.stringify(bad));
});

test("settings' branch says how a key is written, and a rule for its prefix has its own say", () => {
  // Lower case unless the settings say otherwise.
  assert.equal(keyLowercase("SC-1120", undefined), true);
  assert.equal(keyLowercase("SC-1120", {}), true);
  assert.equal(keyLowercase("SC-1120", { lowercase: true }), true);
  assert.equal(keyLowercase("SC-1120", { lowercase: false }), false);
  assert.equal(keyLowercase("SC-1120", null), true);
  // A rule for the key's prefix wins over the default, in either case's spelling, and `false` is the short of it.
  const branch = { lowercase: true, overrides: { SC: { lowercase: false } } };
  assert.equal(keyLowercase("SC-1120", branch), false);
  assert.equal(keyLowercase("sc-1120", branch), false);
  assert.equal(keyLowercase("SOL-8", branch), true);
  assert.equal(keyLowercase("SC-1120", { overrides: { sc: false } }), false);
  assert.equal(keyLowercase("SC-1120", { overrides: null }), true);
  // `sc` and `SC` are one rule, and SC-1's prefix is not S-1's.
  assert.equal(keyLowercase("SOL-8", { overrides: { sol: { lowercase: false } } }), false);
  assert.equal(keyLowercase("S-1", { overrides: { SC: { lowercase: false } } }), true);
  // Only a key shaped like a ticket's is asked about: a GitHub identifier has no prefix to match.
  assert.equal(keyLowercase("herdr-plugins#12", { overrides: { herdr: { lowercase: false } } }), true);
});

// The ask Start's dialog makes for the name a fast agent writes, as the dialog holds it.
const asked = (item = jira("SC-1", "Add user export"), more = {}) =>
  ({ id: "1-SC-1", at: Date.now(), until: Date.now() + 60_000, item, ...more });
const answer = (name, id = "1-SC-1") => ({ id, name });
const given = "sc-1-add-user-export";

test("an answer goes into the field only while the field still holds the name it was given", () => {
  const ask = asked(), item = ask.item;
  const take = (field, more = {}) => branchAnswer({ answer: answer("sc-1-add-user-export"), ask, item, field, draft: given, step: 1, ...more });
  assert.equal(take(given), "sc-1-add-user-export");
  // Still the name it was given, or an emptied field: the derived name stands.
  assert.equal(take(""), "");
  // A name typed in the field is never overwritten.
  assert.equal(take("my-own-name"), "");
  assert.equal(take("sc-1-add-user-export-2"), "");
  // Going on to step 2 abandons the answer for good.
  assert.equal(take(given, { step: 2 }), "");
  // So does the dialog it was asked for: another item's field, or no ask at all.
  assert.equal(branchAnswer({ answer: answer("sc-1-add-user-export"), ask, item: jira("SC-2", "Other"), field: given, draft: given, step: 1 }), "");
  assert.equal(branchAnswer({ answer: answer("sc-1-add-user-export"), ask: null, item, field: given, draft: given, step: 1 }), "");
  // A late answer, or one for another ask, is nobody's.
  assert.equal(take(given, { answer: answer("sc-1-add-user-export", "0-SC-1") }), "");
  assert.equal(branchAnswer({ answer: answer("sc-1-add-user-export"), ask: asked(item, { until: Date.now() - 1 }), item, field: given, draft: given, step: 1 }), "");
  // A name the item carries itself stays, ask and answer matching though they are: no agent is asked for one, and an
  // answer for it is nobody's. A tracker's own name is its team's template, prefix and all.
  const named = { ...linear("SOL-8", "Switch plans"), branchName: "ian/sol-8-switch" };
  const own = { answer: answer("sol-8-switch"), ask: asked(named), item: named, field: named.branchName, draft: named.branchName, step: 1 };
  assert.equal(branchAnswer(own), "");
  const review = { provider: "review", identifier: "acme/api#7", number: 7, title: "Fix redirect", branch: "me/fix-redirect" };
  assert.equal(branchAnswer({ ...own, ask: asked(review), item: review, field: review.branch, draft: review.branch }), "");
  // And an unusable answer leaves the derived name: no key, or punctuation a branch can't carry.
  assert.equal(take(given, { answer: answer("add-user-export") }), "");
  assert.equal(take(given, { answer: answer("sc-1-add.lock") }), "");
});

test("an emptied field, or anything changed in it, is the person's and drops the ask", () => {
  assert.equal(branchEdited(given, given), false);
  assert.equal(branchEdited(` ${given} `, given), false);
  // An emptied field is a change like any other: the ask goes, so the answer can't come back over what you typed next.
  assert.equal(branchEdited("", given), true);
  assert.equal(branchEdited("my-own-name", given), true);
  assert.equal(branchEdited(undefined, ""), false);
});

test("the name an answer puts in the field is the branch Start makes, in the case settings give the key", () => {
  const ask = asked(), item = ask.item, field = given;
  assert.equal(branchAnswer({ answer: answer("Sc-1-Add-User-Export"), ask, item, field, draft: field, step: 1 }), "sc-1-add-user-export");
  // A key kept as written is written that way in the field, and Start sends the field's name.
  const kept = branchAnswer({ answer: answer("sc-1-add-user-export"), ask, item, field, draft: field, step: 1, lowercase: false });
  assert.equal(kept, "SC-1-add-user-export");
  assert.equal(typedName(kept, field), kept);
});
