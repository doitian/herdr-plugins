// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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

// The installer checks each mod with herdr-app. A stub that passes every check keeps its exit code the settings step's
// own; PATH points nowhere else, so asking for `agent` or `grok` finds nothing, as on a machine without them.
function stubHerdr(app) {
  const bin = join(app, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "herdr-app"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  return bin;
}

function install(app, limit = null) {
  const env = { ...process.env, HERDR_APP_HOME: app, PATH: POSIX ? stubHerdr(app) : "" };
  const run = limit
    // A file-size limit makes a bigger write fail with EFBIG like a full disk does, rather than half-write it.
    ? ["/bin/sh", ["-c", 'trap "" XFSZ 2>/dev/null; ulimit -f "$1" || exit 1; shift; exec "$@"', "sh", String(limit), process.execPath, join(root, "install.mjs")]]
    : [process.execPath, [join(root, "install.mjs")]];
  try { return { said: execFileSync(run[0], run[1], { encoding: "utf8", env, stdio: "pipe" }), status: 0 }; }
  catch (e) { return { said: `${e.stdout ?? ""}${e.stderr ?? ""}`, status: e.status }; }
}

const read = (app, name) => readFileSync(join(app, name), "utf8");
const mode = (app, name) => statSync(join(app, name)).mode & 0o777;
// No staged write was left behind.
const temps = (app) => readdirSync(app).filter((name) => name.endsWith(".tmp"));

test("an install adds what is missing, takes out what isn't an option, and keeps the file before", () => {
  const file = structuredClone(DEFAULTS);
  delete file.ai.summary.effort;
  delete file.jira.customFields;
  delete file.demo;
  file.jira.legacy = true;
  file.jira.apiToken = "sk-live-TOKEN";
  file.oldOption = 1;
  file.models = { claude: ["only"], "Claude Code": ["fable"] };
  file.branch = { overrides: { SC: { lowercase: false } } };
  file.stages = [{ id: "mine", name: "Mine" }];
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = appHome(text);
  try {
    // Looser than 0600, and a stale copy beside it: the install has to tighten both, not inherit either mode.
    if (POSIX) { chmodSync(settingsPath(app), 0o644); writeFileSync(join(app, BACKUP), "{}\n"); chmodSync(join(app, BACKUP), 0o644); }
    const { said, status } = install(app);
    assert.match(said, /settings: added .*; removed .*; the file before kept as command-center\.json\.before-command-center/);
    for (const path of ["ai.summary.effort", "jira.customFields", "demo", "branch.lowercase", "jira.legacy", "oldOption"]) assert.ok(said.includes(path), `${path} in ${said}`);
    const settled = JSON.parse(read(app, "command-center.json"));
    assert.equal(settled.ai.summary.effort, DEFAULTS.ai.summary.effort);
    assert.deepEqual(settled.jira.customFields, DEFAULTS.jira.customFields);
    assert.equal(settled.branch.lowercase, DEFAULTS.branch.lowercase);
    assert.deepEqual(settled.branch.overrides, { SC: { lowercase: false } });
    assert.equal(settled.demo, DEFAULTS.demo);
    assert.equal("legacy" in settled.jira, false);
    assert.equal("oldOption" in settled, false);
    assert.deepEqual(settled.models, file.models);
    assert.deepEqual(settled.stages, file.stages);
    assert.equal(read(app, BACKUP), text);
    assert.ok(read(app, BACKUP).includes("sk-live-TOKEN"));
    assert.deepEqual(temps(app), []);
    if (POSIX) {
      assert.equal(status, 0);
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
    const { said, status } = install(app);
    assert.doesNotMatch(said, /settings:/);
    assert.equal(read(app, "command-center.json"), text);
    assert.equal(statSync(settingsPath(app)).mtimeMs, before);
    // The install went on past the settings: the keys step after it ran.
    assert.ok(existsSync(join(app, "keys.json")));
    assert.deepEqual(temps(app), []);
    if (POSIX) assert.equal(status, 0);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a file that isn't settings is left as it is, and the warning never echoes it", () => {
  const token = "sk-9f2a3c";
  // V8's own error for an unquoted value quotes the value, so a warning that printed the exception would echo the
  // token, as it used to. The warning is asserted whole, so bringing the exception back fails this.
  const files = [
    [`{"linear": {"apiKey": ${token}, "enabled": true}}\n`, "doesn't parse"],
    ["null", "isn't a settings object"],
    ["[]", "isn't a settings object"],
    ['"x"', "isn't a settings object"],
  ];
  for (const [text, why] of files) {
    const app = appHome(text);
    try {
      const { said, status } = install(app);
      assert.ok(said.includes(`settings: ${settingsPath(app)} ${why}; left it as it is`), said);
      assert.equal(said.includes(token), false, said);
      assert.equal(read(app, "command-center.json"), text);
      // Nothing was taken out, so nothing was put beside it either.
      assert.equal(existsSync(join(app, BACKUP)), false);
      assert.deepEqual(temps(app), []);
      if (POSIX) assert.equal(status, 0);
    } finally { rmSync(app, { recursive: true, force: true }); }
  }
});

test("a settings file that is a symlink stays linked", { skip: !POSIX }, () => {
  const file = structuredClone(DEFAULTS);
  delete file.demo;
  const app = mkdtempSync(join(tmpdir(), "cc-install-"));
  const repo = mkdtempSync(join(tmpdir(), "cc-dotfiles-"));
  try {
    writeFileSync(join(repo, "command-center.json"), JSON.stringify(file, null, 2) + "\n");
    symlinkSync(join(repo, "command-center.json"), settingsPath(app));
    const { said } = install(app);
    assert.match(said, /settings: added demo/);
    assert.ok(lstatSync(settingsPath(app)).isSymbolicLink());
    assert.equal(JSON.parse(readFileSync(join(repo, "command-center.json"), "utf8")).demo, DEFAULTS.demo);
  } finally { rmSync(app, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }); }
});

test("a settings link whose target is missing gets the defaults at the target, and stays a link", { skip: !POSIX }, () => {
  const app = mkdtempSync(join(tmpdir(), "cc-install-"));
  const repo = mkdtempSync(join(tmpdir(), "cc-dotfiles-"));
  const target = join(repo, "command-center.json");
  try {
    symlinkSync(target, settingsPath(app));
    const { said, status } = install(app);
    assert.match(said, /wrote default settings/);
    assert.equal(status, 0);
    assert.ok(lstatSync(settingsPath(app)).isSymbolicLink());
    assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), DEFAULTS);
  } finally { rmSync(app, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }); }
});

test("a relative link is followed where its directory really lives", { skip: !POSIX }, () => {
  // The app home is itself a link, as a stow-style dotfiles setup folds it, so `..` in the settings link's target means
  // the real app folder's parent, not the link's.
  const root = mkdtempSync(join(tmpdir(), "cc-dotfiles-"));
  const realApp = join(root, "real", "app"), linkedApp = join(root, "linked", "app");
  const target = join(root, "real", "shared", "cc.json");
  try {
    mkdirSync(realApp, { recursive: true });
    mkdirSync(join(root, "real", "shared"));
    mkdirSync(join(root, "linked"));
    symlinkSync(realApp, linkedApp);
    const file = structuredClone(DEFAULTS);
    delete file.demo;
    writeFileSync(target, JSON.stringify(file, null, 2) + "\n");
    symlinkSync(join("..", "shared", "cc.json"), join(realApp, "command-center.json"));
    const { said } = install(linkedApp);
    assert.match(said, /settings: added demo/);
    assert.ok(lstatSync(join(realApp, "command-center.json")).isSymbolicLink());
    assert.equal(JSON.parse(readFileSync(target, "utf8")).demo, DEFAULTS.demo);
    assert.equal(existsSync(join(root, "linked", "shared")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a relative link whose target is missing makes it where it really lives", { skip: !POSIX }, () => {
  const root = mkdtempSync(join(tmpdir(), "cc-dotfiles-"));
  const realApp = join(root, "real", "app"), linkedApp = join(root, "linked", "app");
  const target = join(root, "real", "shared", "cc.json");
  try {
    mkdirSync(realApp, { recursive: true });
    mkdirSync(join(root, "real", "shared"));
    mkdirSync(join(root, "linked"));
    symlinkSync(realApp, linkedApp);
    symlinkSync(join("..", "shared", "cc.json"), join(realApp, "command-center.json"));
    const { said } = install(linkedApp);
    assert.match(said, /wrote default settings/);
    assert.ok(lstatSync(join(realApp, "command-center.json")).isSymbolicLink());
    assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), DEFAULTS);
    assert.equal(existsSync(join(root, "linked", "shared")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a link whose target's folder is missing fails without touching the link", { skip: !POSIX }, () => {
  const app = mkdtempSync(join(tmpdir(), "cc-install-"));
  try {
    symlinkSync(join(app, "gone", "cc.json"), settingsPath(app));
    const link = readlinkSync(settingsPath(app));
    const { said, status } = install(app);
    assert.match(said, /settings: couldn't write .*\(ENOENT\)/);
    assert.equal(status, 1);
    assert.ok(lstatSync(settingsPath(app)).isSymbolicLink());
    assert.equal(readlinkSync(settingsPath(app)), link);
    assert.equal(existsSync(join(app, "gone")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a settings file linked at the backup's own path is refused before anything is written", { skip: !POSIX }, () => {
  const file = structuredClone(DEFAULTS);
  file.oldOption = 1;
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = mkdtempSync(join(tmpdir(), "cc-install-"));
  try {
    writeFileSync(join(app, BACKUP), text);
    symlinkSync(join(app, BACKUP), settingsPath(app));
    const { said, status } = install(app);
    assert.match(said, /is command-center\.json\.before-command-center, where its copy would go; left both as they are/);
    assert.equal(status, 1);
    assert.ok(lstatSync(settingsPath(app)).isSymbolicLink());
    // Neither path was written: the file still holds the option the settle would have removed.
    assert.equal(readFileSync(join(app, BACKUP), "utf8"), text);
    assert.equal(readFileSync(settingsPath(app), "utf8"), text);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a backup that is a link to another file is replaced, not written through", { skip: !POSIX }, () => {
  const file = structuredClone(DEFAULTS);
  file.oldOption = 1;
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = appHome(text);
  const other = join(app, "other.json");
  try {
    writeFileSync(other, "{}\n");
    symlinkSync(other, join(app, BACKUP));
    const { said } = install(app);
    assert.match(said, /the file before kept as/);
    assert.equal(readFileSync(other, "utf8"), "{}\n");
    assert.equal(lstatSync(join(app, BACKUP)).isSymbolicLink(), false);
    assert.equal(readFileSync(join(app, BACKUP), "utf8"), text);
    assert.equal(mode(app, BACKUP), 0o600);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a backup that links to the settings file keeps the original, not the settled file", { skip: !POSIX }, () => {
  const file = structuredClone(DEFAULTS);
  file.oldOption = 1;
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = appHome(text);
  try {
    symlinkSync(settingsPath(app), join(app, BACKUP));
    const { said } = install(app);
    assert.match(said, /removed oldOption/);
    assert.equal(lstatSync(join(app, BACKUP)).isSymbolicLink(), false);
    assert.equal(readFileSync(join(app, BACKUP), "utf8"), text);
    assert.equal("oldOption" in JSON.parse(readFileSync(settingsPath(app), "utf8")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The installer copies the layout's SVG (2,295 bytes) and the theme (305 bytes) before it settles the settings, so a
// limit of 8 blocks (4 KB) fails the settings write and nothing before it.
const SMALL_DISK = 8;

test("a write that fails leaves the file, and the setting it was going to add, untouched", { skip: !POSIX }, () => {
  const file = structuredClone(DEFAULTS);
  delete file.demo; // Additions only: no backup is made, so the file on disk is the only copy.
  file.repoRoots = "x".repeat(20_000); // Over the limit; the SVG and theme copied before it are under it.
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = appHome(text);
  try {
    const { said, status } = install(app, SMALL_DISK);
    assert.match(said, /settings: couldn't write .*\(EFBIG\); left it as it is/);
    assert.equal(status, 1);
    assert.equal(read(app, "command-center.json"), text);
    assert.equal(existsSync(join(app, BACKUP)), false);
    assert.deepEqual(temps(app), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a write that fails leaves an old backup as it was, so tokens never land in it at its old mode", { skip: !POSIX }, () => {
  const file = structuredClone(DEFAULTS);
  file.oldOption = 1; // Removals: the install wants a backup first.
  file.jira.apiToken = "sk-live-TOKEN";
  file.repoRoots = "x".repeat(20_000);
  const text = JSON.stringify(file, null, 2) + "\n";
  const app = appHome(text);
  try {
    writeFileSync(join(app, BACKUP), "{}\n");
    chmodSync(join(app, BACKUP), 0o644);
    const { said, status } = install(app, SMALL_DISK);
    assert.match(said, /settings: couldn't write .*\(EFBIG\); left it as it is/);
    assert.ok(said.includes(join(app, BACKUP)), said);
    assert.equal(status, 1);
    assert.equal(read(app, "command-center.json"), text);
    assert.equal(read(app, BACKUP), "{}\n");
    assert.equal(mode(app, BACKUP), 0o644);
    assert.deepEqual(temps(app), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});
