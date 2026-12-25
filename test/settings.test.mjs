// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, settleSettings, withDefaults, loadSettings, publishedSettings } from "../mods/cc-sync/settings.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

test("models, branch.overrides and notes.machines keep every key you put in them", () => {
  const file = defaults();
  file.models = { claude: ["haiku"], "Claude Code": ["fable", "opus"], pi: ["openai-codex/gpt"] };
  file.branch.overrides = { SC: { lowercase: false }, docs: false };
  file.notes.machines = { d7l: "d7l", d7r: "d7l" };
  const { settings, added, removed } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, []);
  assert.deepEqual(settings.models, file.models);
  assert.deepEqual(settings.branch.overrides, file.branch.overrides);
  assert.deepEqual(settings.branch, file.branch);
  assert.deepEqual(settings.notes.machines, { d7l: "d7l", d7r: "d7l" });
  // The machine name is an option like the rest: absent, it is added empty, and a name you set is kept.
  delete file.notes.machine;
  assert.deepEqual(settleSettings(file).added, ["notes.machine"]);
  assert.equal(settleSettings(file).settings.notes.machine, "");
  file.notes.machine = "d7l";
  assert.equal(settleSettings(file).settings.notes.machine, "d7l");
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

// A file as cc-sync reads it: the text, then the settings cc-tasks acts on.
async function fromFile(settings) {
  const path = join(mkdtempSync(join(tmpdir(), "cc-settings-")), "command-center.json");
  writeFileSync(path, JSON.stringify(settings, null, 2));
  return (await loadSettings(path)).settings;
}

test("space exclusions survive settings updates and reach Tasks", async () => {
  const ignoreSpaces = ["gr-gradual-platform", "hc-bots"];
  const configured = settleSettings({ ignoreSpaces }).settings;
  assert.deepEqual(publishedSettings(await fromFile(configured)).ignoreSpaces, ignoreSpaces);
  assert.deepEqual(publishedSettings(await fromFile({})).ignoreSpaces, []);
});

test("the settings other mods read carry holdHours, as the file sets it", async () => {
  const ready = { ready: () => true };
  const sources = { github: ready, linear: ready, jira: ready };
  const of = async (file) => publishedSettings(await fromFile(file), { file: "/x/command-center.json", error: null, sources });
  // The file's own value, not the default: 0 is a choice and has to survive publishing.
  assert.equal((await of({ ...defaults(), holdHours: 0 })).holdHours, 0);
  assert.equal((await of({ ...defaults(), holdHours: 48 })).holdHours, 48);
  // Without one in the file, the default, and everything else the other mods use.
  const none = defaults();
  delete none.holdHours;
  const published = await of(none);
  assert.equal(published.holdHours, DEFAULTS.holdHours);
  assert.deepEqual(published.stages, DEFAULTS.stages);
  assert.deepEqual(published.github, { enabled: true, ready: true, everyMin: DEFAULTS.github.everyMin });
  // The tokens stay behind.
  assert.equal(published.linear.apiKey, undefined);
  assert.equal(published.jira.apiToken, undefined);
  assert.equal(withDefaults({}).holdHours, DEFAULTS.holdHours);
});

test("the standup's settings and its writer are published, and its rules are lists taken whole", () => {
  const file = defaults();
  file.standup.include = [{ source: "linear", team: "SOL", labels: ["work"] }];
  const { settings, added } = settleSettings(file);
  assert.deepEqual(added, []);
  assert.deepEqual(settings.standup.include, [{ source: "linear", team: "SOL", labels: ["work"] }]);
  const published = publishedSettings(withDefaults(file));
  assert.equal(published.standup.hours, 24);
  assert.deepEqual(published.ai.standup, { agent: "claude", model: "haiku", effort: "" });
});
