// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, settleSettings } from "../mods/cc-sync/settings.js";

const defaults = () => structuredClone(DEFAULTS);
const sorted = (paths) => [...paths].sort();

test("an option the file lacks is added at every level, with its default", () => {
  const file = defaults();
  delete file.demo;
  delete file.notes;
  delete file.ai.summary.effort;
  delete file.jira.customFields;
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(sorted(added), ["ai.summary.effort", "demo", "jira.customFields", "notes"]);
  assert.deepEqual(removed, []);
  assert.equal(settings.demo, DEFAULTS.demo);
  assert.deepEqual(settings.notes, DEFAULTS.notes);
  assert.equal(settings.ai.summary.effort, DEFAULTS.ai.summary.effort);
  assert.deepEqual(settings.jira.customFields, DEFAULTS.jira.customFields);
});

test("a value the file sets is kept, however unusual, never overwritten", () => {
  const file = defaults();
  file.repoRoots = "/somewhere/else";
  file.github.everyMin = "soon";
  file.notes.editor = ["code", "--wait"];
  file.linear = null;
  file.sync = "off";
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, []);
  assert.equal(settings.repoRoots, "/somewhere/else");
  assert.equal(settings.github.everyMin, "soon");
  assert.deepEqual(settings.notes.editor, ["code", "--wait"]);
  assert.equal(settings.linear, null);
  assert.equal(settings.sync, "off");
});

test("an option the code no longer has is taken out, at any level", () => {
  const file = defaults();
  file.oldOption = 1;
  file.jira.legacy = true;
  file.ai.summary.tone = "short";
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(sorted(removed), ["ai.summary.tone", "jira.legacy", "oldOption"]);
  assert.equal("oldOption" in settings, false);
  assert.equal("legacy" in settings.jira, false);
  assert.equal("tone" in settings.ai.summary, false);
});

test("models and branch.overrides keep every key you put in them", () => {
  const file = defaults();
  file.models = { claude: ["haiku"], "Claude Code": ["fable", "opus"], pi: ["openai-codex/gpt"] };
  file.branch.overrides = { SC: { lowercase: false }, docs: false };
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, []);
  assert.deepEqual(settings.models, file.models);
  assert.deepEqual(settings.branch.overrides, file.branch.overrides);
  assert.deepEqual(settings.branch, file.branch);
});

test("a branch that misses an option gains it with its default, and its rules stay", () => {
  const file = defaults();
  file.branch = { overrides: { SC: { lowercase: false } } };
  const missingLowercase = settleSettings(file);
  assert.deepEqual(missingLowercase.added, ["branch.lowercase"]);
  assert.deepEqual(missingLowercase.removed, []);
  assert.equal(missingLowercase.settings.branch.lowercase, DEFAULTS.branch.lowercase);
  assert.deepEqual(missingLowercase.settings.branch.overrides, { SC: { lowercase: false } });

  file.branch = { lowercase: false };
  const missingRules = settleSettings(file);
  assert.deepEqual(missingRules.added, ["branch.overrides"]);
  assert.deepEqual(missingRules.settings.branch, { lowercase: false, overrides: {} });
});

test("a models map that is missing is added whole; one that is there gains no key", () => {
  const file = defaults();
  delete file.models;
  const addedMap = settleSettings(file);
  assert.deepEqual(addedMap.added, ["models"]);
  assert.deepEqual(addedMap.settings.models, DEFAULTS.models);

  file.models = { "Claude Code": ["fable"] };
  const keptMap = settleSettings(file);
  assert.deepEqual(keptMap.added, []);
  assert.deepEqual(keptMap.settings.models, { "Claude Code": ["fable"] });
});

test("a list is a value: stages, ignore and jira.customFields are taken as they are", () => {
  const file = defaults();
  file.stages = [{ id: "ship", name: "Shipped" }];
  file.ignore = ["SC-1234", { odd: true }];
  file.jira.customFields = [];
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, []);
  assert.deepEqual(settings.stages, file.stages);
  assert.deepEqual(settings.ignore, file.ignore);
  assert.deepEqual(settings.jira.customFields, []);
});

test("a file that is already current comes back unchanged, with nothing to do", () => {
  const file = defaults();
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, []);
  // The same text, so install.mjs can leave the file, and its timestamp, alone.
  assert.equal(JSON.stringify(settings, null, 2), JSON.stringify(DEFAULTS, null, 2));
});
