// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "../mods/cc-sync/settings.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const BACKUP = "command-center.json.before-command-center";
const settingsPath = (app) => join(app, "command-center.json");
const POSIX = process.platform !== "win32";

// A throwaway app home holding `text` as the settings file: the live one holds tokens and is never the install's target.
function appHome(text) {
  const app = mkdtempSync(join(tmpdir(), "cc-install-"));
  writeFileSync(settingsPath(app), text);
  return app;
}

// The installer checks each mod with herdr-app. PATH points nowhere, so that fails at once, alike on CI and on a
// machine that has the app, and install.mjs exits 1: what it printed is what these tests read.
function install(app) {
  const env = { ...process.env, HERDR_APP_HOME: app, PATH: "" };
  try { return execFileSync(process.execPath, [join(root, "install.mjs")], { encoding: "utf8", env, stdio: "pipe" }); }
  catch (e) { return `${e.stdout ?? ""}${e.stderr ?? ""}`; }
}

const read = (app, name) => readFileSync(join(app, name), "utf8");
const mode = (app, name) => statSync(join(app, name)).mode & 0o777;

test("an install adds what is missing, takes out what isn't an option, and keeps the file before", () => {
  const file = structuredClone(DEFAULTS);
  delete file.ai.summary.effort;
  delete file.jira.customFields;
  delete file.demo;
  file.jira.legacy = true;
  file.oldOption = 1;
  file.models = { claude: ["only"], "Claude Code": ["fable"] };
  file.stages = [{ id: "mine", name: "Mine" }];
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = appHome(text);
  try {
    // Looser than 0600, and a stale copy beside it: the install has to tighten both, not inherit either mode.
    if (POSIX) { chmodSync(settingsPath(app), 0o644); writeFileSync(join(app, BACKUP), "{}\n"); chmodSync(join(app, BACKUP), 0o644); }
    const said = install(app);
    assert.match(said, /settings: added .*; removed .*; the file before kept as command-center\.json\.before-command-center/);
    for (const path of ["ai.summary.effort", "jira.customFields", "demo", "jira.legacy", "oldOption"]) assert.ok(said.includes(path), `${path} in ${said}`);
    const settled = JSON.parse(read(app, "command-center.json"));
    assert.equal(settled.ai.summary.effort, DEFAULTS.ai.summary.effort);
    assert.deepEqual(settled.jira.customFields, DEFAULTS.jira.customFields);
    assert.equal(settled.demo, DEFAULTS.demo);
    assert.equal("legacy" in settled.jira, false);
    assert.equal("oldOption" in settled, false);
    assert.deepEqual(settled.models, file.models);
    assert.deepEqual(settled.stages, file.stages);
    assert.equal(read(app, BACKUP), text);
    if (POSIX) {
      assert.equal(mode(app, "command-center.json"), 0o600);
      assert.equal(mode(app, BACKUP), 0o600);
    }
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a file that is already current is not written, so cc-sync sees nothing", () => {
  // One line, so a rewrite would pretty-print it, and a timestamp to match.
  const text = JSON.stringify(DEFAULTS);
  const app = appHome(text);
  try {
    const before = statSync(settingsPath(app)).mtimeMs;
    const said = install(app);
    assert.doesNotMatch(said, /settings:/);
    assert.equal(read(app, "command-center.json"), text);
    assert.equal(statSync(settingsPath(app)).mtimeMs, before);
    // The install went on past the settings: the keys step after it ran.
    assert.ok(existsSync(join(app, "keys.json")));
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a file that isn't settings is left as it is, tokens included", () => {
  const files = ['{\n  "jira": { "apiToken": "secret", }\n}\n', "null", "[]", '"x"'];
  for (const text of files) {
    const app = appHome(text);
    try {
      const said = install(app);
      assert.match(said, /settings: .*(doesn't parse|isn't a settings object).*; left it as it is/);
      assert.equal(read(app, "command-center.json"), text);
      // Nothing was taken out, so nothing was put beside it either.
      assert.equal(existsSync(join(app, BACKUP)), false);
    } finally { rmSync(app, { recursive: true, force: true }); }
  }
});
