// node --test
// The branch name a fast agent writes from a task's title: what an agent's answer becomes as a branch, and what is
// dropped so that the name the item and settings make stays. Start's dialog shows the field, cc-sync runs the agent, and
// a mod's imports stay in its own folder, so the two have a copy each and must not drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentBranch, branchKey, branchProblem, keyLowercase, ownBranch } from "../mods/cc-sync/branch-answer.js";
import * as copied from "../mods/cc-start/branch-answer.js";

const jira = (identifier, title, more) => ({ provider: "jira", identifier, title, ...more });
const github = (number, title) => ({ provider: "github", identifier: `acme/api#${number}`, number, repo: "acme/api", title });
const sc = jira("SC-1", "Add user export");
const KEPT = { lowercase: false, overrides: {} };

test("cc-start's copy is cc-sync's file", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("../mods/cc-start/branch-answer.js"), read("../mods/cc-sync/branch-answer.js"));
});

test("cc-start's copy answers as cc-sync's does", () => {
  const items = [sc, github(57, "Crash on save"), jira("SOL-8", "Switch plans"), { provider: "linear", identifier: "SOL-8", title: "Switch", branchName: "ian/sol-8-switch" }];
  const answers = ["sc-1-add-user-export", "SC-1-Add-User-Export", "`Branch: sc-1 add user export`", "", "no key here", "57-Crash", "ian/SOL-8-switch"];
  for (const item of items) {
    for (const answer of answers) {
      for (const lowercase of [true, false]) {
        assert.equal(copied.agentBranch(answer, item, lowercase), agentBranch(answer, item, lowercase), `${answer} ${lowercase}`);
        assert.equal(copied.branchKey(item, lowercase), branchKey(item, lowercase));
        assert.equal(copied.ownBranch(item), ownBranch(item));
        assert.equal(copied.keyLowercase(item.identifier, { lowercase }), keyLowercase(item.identifier, { lowercase }));
      }
      assert.equal(copied.branchProblem(answer), branchProblem(answer));
    }
  }
});

test("an answer is the branch name when it already is one", () => {
  assert.equal(agentBranch("sc-1-add-user-export", sc), "sc-1-add-user-export");
  assert.equal(agentBranch("57-crash-on-save", github(57, "Crash on save")), "57-crash-on-save");
});

test("a messy answer is cleaned into one: the label and quotes around it, its capitals, its punctuation, its length", () => {
  assert.equal(agentBranch("  sc-1-add-user-export \n", sc), "sc-1-add-user-export");
  assert.equal(agentBranch("`sc-1-add-user-export`", sc), "sc-1-add-user-export");
  assert.equal(agentBranch(`"sc-1-add-user-export"`, sc), "sc-1-add-user-export");
  assert.equal(agentBranch("Branch: sc-1-add-user-export", sc), "sc-1-add-user-export");
  assert.equal(agentBranch("branch name: SC-1: Add user export", sc), "sc-1-add-user-export");
  assert.equal(agentBranch("SC-1 — Add user export.", sc), "sc-1-add-user-export");
  assert.equal(agentBranch("Here you go:\nsc-1-add-user-export\ntell me if you need more", sc), "");
  // Cut at a dash, never inside the key.
  assert.equal(agentBranch(`sc-1-${"word-".repeat(20)}end`, sc), `sc-1-${"word-".repeat(7)}word`);
});

test("an unusable answer is dropped, so the derived name stays", () => {
  assert.equal(agentBranch("", sc), "");
  assert.equal(agentBranch("   \n  ", sc), "");
  assert.equal(agentBranch("```", sc), "");
  assert.equal(agentBranch(undefined, sc), "");
  // The task's key is what the branch and the task list know the work by: an answer without it is no name here.
  assert.equal(agentBranch("add-user-export", sc), "");
  assert.equal(agentBranch("feature/sc-1-add-user-export", sc), "");
  assert.equal(agentBranch("sc-2-add-user-export", sc), "");
  // The cut lands on a dash, and the key has a dash of its own: an answer whose only dash before the cut is the key's
  // (a slash, then one long segment) is no name rather than the key's first word.
  const sc1120 = jira("SC-1120", "Add user export");
  assert.equal(agentBranch(`SC-1120/${"a".repeat(40)}-rest`, sc1120), "");
  // A cut that keeps the key is a name: the key, the slash, and what fits — and asking again gives that same name.
  const slashed = agentBranch(`SC-1120/${"a".repeat(30)}-rest`, sc1120);
  assert.equal(slashed, `sc-1120/${"a".repeat(30)}-rest`);
  assert.equal(agentBranch(slashed, sc1120), slashed);
  // A name git doesn't take is none either.
  assert.equal(agentBranch("sc-1-add..b", sc), "");
  assert.equal(agentBranch("sc-1-add.lock", sc), "");
  assert.equal(agentBranch("sc-1-//add", sc), "");
  // A title in a script the branch can't carry leaves its key alone or nothing.
  assert.equal(agentBranch("sc-1-实施修复", sc), "sc-1");
});

test("the key's case follows settings' branch, and only the key ever keeps it", () => {
  // A key kept as written is written here, whatever case the answer came back in.
  assert.equal(agentBranch("sc-1-add-user-export", sc, false), "SC-1-add-user-export");
  assert.equal(agentBranch("SC-1-Add-User-Export", sc, false), "SC-1-add-user-export");
  assert.equal(agentBranch("SC-1-Add-User-Export", sc), "sc-1-add-user-export");
  // A GitHub issue's key is its number, which no case changes.
  assert.equal(agentBranch("57-Crash-On-Save", github(57, "Crash on save"), false), "57-crash-on-save");
});

test("a name already cleaned is the same name, whichever case settings give the key", () => {
  const answers = ["sc-1-add-user-export", "SC-1-Add-User-Export", "`Branch: sc-1-add user export`", "sc-1-", "no key here", "sc-1/fix-redirect"];
  for (const lowercase of [true, false]) {
    for (const answer of answers) {
      const once = agentBranch(answer, sc, lowercase);
      assert.equal(agentBranch(once, sc, lowercase), once, `${answer} ${lowercase}`);
    }
  }
});

test("a name the item carries itself is not one an agent writes", () => {
  // A name Start derives from the key and title is the agent's to write; a tracker's own is not.
  assert.equal(ownBranch(jira("SC-1", "Add user export")), false);
  assert.equal(ownBranch(github(57, "Crash on save")), false);
  assert.equal(ownBranch(undefined), false);
  // Linear's own branch name carries the team's template (`ian/sol-8-switch`), and a review's branch is the PR's.
  assert.equal(ownBranch(jira("SC-1", "Add user export", { branchName: "ian/sc-1-add-user-export" })), true);
  assert.equal(ownBranch({ provider: "linear", identifier: "SOL-8", title: "Switch", branchName: "ian/sol-8-switch" }), true);
  assert.equal(ownBranch({ provider: "review", identifier: "acme/api#7", number: 7, branch: "me/fix-redirect" }), true);
});

test("the key a branch carries is the issue's identifier, or a GitHub issue's number", () => {
  assert.equal(branchKey(jira("SC-1", "Add")), "sc-1");
  assert.equal(branchKey(jira("SC-1", "Add"), false), "SC-1");
  assert.equal(branchKey(github(57, "Crash"), false), "57");
  assert.equal(branchKey({ provider: "linear", identifier: "SOL-8" }, false), "SOL-8");
});
