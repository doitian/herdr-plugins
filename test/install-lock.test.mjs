// One install per app home. Two mutating runs at once is how one install deletes another's half-written file; the lock
// is a hard link to a complete file, so a dead owner's lock is taken over by a race one run wins, and a lock this
// installer cannot read is never taken for dead.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { POSIX, appHome, finished, install, installAsync, root, uninstall, waitForPause } from "./install-home.mjs";

const SETTINGS = JSON.stringify(DEFAULTS, null, 2) + "\n";
const only = { skip: !POSIX };
const LOCK = (app) => join(app, ".install-lock");
const PAUSE = (app) => join(app, ".install-pause");
const repo = (name) => readFileSync(join(root, "mods", "cc-tasks", name), "utf8");
const installed = (app, name) => join(app, "mods", "cc-tasks", name);
const quiet = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A pid that is certainly not running: a process that has just exited.
async function deadPid() {
  const child = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => child.once("exit", resolve));
  return child.pid;
}

// A stale lock is never taken over: removing or replacing it cannot be atomic against a new owner, so both runs stop
// and name it, leaving the file exactly as it was.
test("two runs meeting one stale lock both fail closed and leave it as it was", only, async () => {
  const app = appHome(SETTINGS);
  try {
    const dead = await deadPid();
    const text = JSON.stringify({ pid: dead, token: "dead" }) + "\n";
    writeFileSync(LOCK(app), text);
    const results = [install(app), install(app)];
    for (const { said, status } of results) {
      assert.notEqual(status, 0);
      assert.match(said, new RegExp(`an earlier install \\(pid ${dead}\\) left .*\\.install-lock behind; if no install is running, remove that file`));
    }
    assert.equal(readFileSync(LOCK(app), "utf8"), text);
    assert.equal(existsSync(join(app, "mods", "cc-tasks")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The forced schedule from the round-3 finding: one run pauses at the stale-lock decision while two more meet the same
// file. Nobody may enter the install, nobody may displace or remove the stale lock.
test("three runs around a stale lock: none displaces it, none enters", only, async () => {
  const app = appHome(SETTINGS);
  try {
    const dead = await deadPid();
    const text = JSON.stringify({ pid: dead, token: "dead" }) + "\n";
    writeFileSync(LOCK(app), text);
    const a = installAsync(app, { CC_INSTALL_PAUSE: "lock-stale" });
    assert.equal(await waitForPause(PAUSE(app), a), "paused");
    assert.equal(readFileSync(LOCK(app), "utf8"), text);
    const b = install(app), c = install(app);
    for (const { said, status } of [b, c]) {
      assert.notEqual(status, 0);
      assert.match(said, new RegExp(`an earlier install \\(pid ${dead}\\) left .*\\.install-lock behind`));
    }
    assert.equal(readFileSync(LOCK(app), "utf8"), text);
    rmSync(PAUSE(app), { force: true });
    const aResult = await finished(a);
    assert.notEqual(aResult.status, 0);
    assert.match(aResult.said, new RegExp(`an earlier install \\(pid ${dead}\\) left`));
    assert.equal(readFileSync(LOCK(app), "utf8"), text);
    assert.equal(existsSync(join(app, "mods", "cc-tasks")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a killed install leaves its lock, and the next install refuses it until it is removed", only, async () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const a = installAsync(app, { CC_INSTALL_PAUSE: "before:cc-tasks" });
    assert.equal(await waitForPause(PAUSE(app), a), "paused");
    const held = JSON.parse(readFileSync(LOCK(app), "utf8"));
    assert.equal(held.pid, a.pid);
    a.kill("SIGKILL");
    await finished(a);
    const left = readFileSync(LOCK(app), "utf8");
    const blocked = install(app);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.said, new RegExp(`an earlier install \\(pid ${a.pid}\\) left .*\\.install-lock behind; if no install is running, remove that file`));
    assert.equal(readFileSync(LOCK(app), "utf8"), left);
    rmSync(LOCK(app), { force: true });
    const after = install(app);
    assert.equal(after.status, 0);
    assert.equal(existsSync(LOCK(app)), false);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The sweep is limited to owned mod folders and exact installer temp names: an unmanaged mod's own files that merely
// contain `.cc-tmp-` are the person's and stay.
test("the sweep leaves an unmanaged mod's .cc-tmp-named files alone", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const own = join(app, "mods", "my-own-mod");
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, "notes.cc-tmp-archive.md"), "notes of mine\n");
    writeFileSync(join(own, ".main.js.cc-tmp-999999"), "not the installer's\n");
    assert.equal(install(app).status, 0);
    assert.equal(readFileSync(join(own, "notes.cc-tmp-archive.md"), "utf8"), "notes of mine\n");
    assert.equal(readFileSync(join(own, ".main.js.cc-tmp-999999"), "utf8"), "not the installer's\n");
    // An owned mod's stale installer temp of that exact shape is swept, though.
    writeFileSync(join(app, "mods", "cc-tasks", ".main.js.cc-tmp-999999"), "stale\n");
    assert.equal(install(app).status, 0);
    assert.equal(existsSync(join(app, "mods", "cc-tasks", ".main.js.cc-tmp-999999")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The owner's death is not the same as a lock nobody can read: that is never treated as dead, and nothing is touched.
test("a lock this installer can't read is never taken for dead", only, () => {
  const app = appHome(SETTINGS);
  try {
    mkdirSync(app, { recursive: true });
    writeFileSync(LOCK(app), "not a lock\n");
    const { said, status } = install(app);
    assert.notEqual(status, 0);
    assert.match(said, /\.install-lock is there and isn't a lock this installer writes/);
    assert.equal(readFileSync(LOCK(app), "utf8"), "not a lock\n");
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// Uninstall is a mutating run too: it waits for the lock rather than deleting files an install is publishing.
test("uninstall waits for an install's lock", only, async () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const a = installAsync(app, { CC_INSTALL_PAUSE: "lock" });
    assert.equal(await waitForPause(PAUSE(app), a), "paused");
    const blocked = uninstall(app);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.said, new RegExp(`another install is running \\(pid ${a.pid}\\); it holds .*\\.install-lock`));
    rmSync(PAUSE(app), { force: true });
    assert.equal((await finished(a)).status, 0);
    assert.equal(uninstall(app).status, 0);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// Under the lock every `.cc-tmp-*` in mods/ and the staging folder are a dead run's leftovers, and are swept.
test("stale publish temps and staged leftovers are swept under the lock", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    writeFileSync(join(app, "mods", "cc-tasks", ".main.js.cc-tmp-999999"), "junk\n");
    mkdirSync(join(app, ".install-staging", "cc-dead"), { recursive: true });
    writeFileSync(join(app, ".install-staging", "cc-dead", "main.js"), "junk\n");
    const { status } = install(app);
    assert.equal(status, 0);
    assert.equal(existsSync(join(app, "mods", "cc-tasks", ".main.js.cc-tmp-999999")), false);
    assert.deepEqual(readdirSync(join(app, ".install-staging")), []);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A paused publish is a live install's work: the second run stops at the lock and the first run's temp file is still
// there when the second has exited.
test("a second install cannot run, or sweep, while one is publishing", only, async () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    writeFileSync(installed(app, "main.js"), "// the version before this update\n");
    const a = installAsync(app, { CC_INSTALL_PAUSE: "publish:cc-tasks:main.js" });
    assert.equal(await waitForPause(PAUSE(app), a), "paused");
    const temps = readdirSync(join(app, "mods", "cc-tasks")).filter((name) => name.includes(".cc-tmp-"));
    assert.equal(temps.length, 1, "the paused publish should have one temp file");
    const b = install(app);
    assert.notEqual(b.status, 0);
    assert.match(b.said, new RegExp(`another install is running \\(pid ${a.pid}\\); it holds .*\\.install-lock`));
    assert.equal(existsSync(join(app, "mods", "cc-tasks", temps[0])), true, "the second run swept the first run's file");
    rmSync(PAUSE(app), { force: true });
    assert.equal((await finished(a)).status, 0);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
    assert.deepEqual(readdirSync(join(app, "mods", "cc-tasks")).filter((name) => name.includes(".cc-tmp-")), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A staged folder a SIGKILL left is inert: outside mods/, and swept before anything is installed.
test("a staged first install left by a killed run is swept, not taken for a mod", only, () => {
  const app = appHome(SETTINGS);
  try {
    mkdirSync(join(app, ".install-staging", "cc-tasks"), { recursive: true });
    writeFileSync(join(app, ".install-staging", "cc-tasks", "main.js"), "// half built\n");
    writeFileSync(join(app, ".install-staging", "cc-tasks", ".cc-managed"), "Installed from herdr-plugins; replaced on every install.\n");
    const { status } = install(app);
    assert.equal(status, 0);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
    assert.deepEqual(readdirSync(join(app, ".install-staging")), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});
