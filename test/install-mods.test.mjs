// A mod is published into the folder it already has, one whole file at a time, and never taken out of `mods/`. The app
// reads a layout block whose mod is gone as a broken layout: a window that starts on one comes up on `main` with nothing
// in `errors`, and the pane is gone with no reason anywhere. So an install that dies, or fails, must leave the mod it was
// replacing installed and loadable.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { POSIX, appHome, install, installAsync, root } from "./install-home.mjs";

const SETTINGS = JSON.stringify(DEFAULTS, null, 2) + "\n";
const only = { skip: !POSIX };
const repo = (name) => readFileSync(join(root, "mods", "cc-tasks", name), "utf8");
const installed = (app, name) => join(app, "mods", "cc-tasks", name);
// Anything a publish left behind, anywhere under mods/.
const temps = (app) => {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (entry.name.includes(".cc-tmp-")) found.push(join(dir, entry.name));
    }
  };
  walk(join(app, "mods"));
  return found;
};

test("an install publishes each mod in place and leaves no half-written file behind", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
    assert.deepEqual(temps(app), []);
    // A second install, over the mod that is already there.
    assert.equal(install(app).status, 0);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
    assert.deepEqual(temps(app), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The state the reviewer asked about: what the app home looks like *during* an install, not after a rerun.
test("a mod's folder is never absent while an install runs", only, async () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const child = installAsync(app);
    let running = true, absent = 0;
    child.on("exit", () => { running = false; });
    const until = Date.now() + 60_000;
    while (running && Date.now() < until) {
      if (!existsSync(join(app, "mods", "cc-tasks"))) absent += 1;
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(running, false, "the install did not finish");
    assert.equal(absent, 0, "mods/cc-tasks was gone while the install ran");
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// 150 blocks of 512 bytes is 150 KB under bash's `ulimit -f` and 75 KB under dash's: over every file the install writes
// before cc-tasks's main.js (163 KB), which goes in last — so this install dies with the previous main.js still there.
const SMALL_DISK = 150;

test("a copy that fails leaves the mod installed, with the entry file it had", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    // The version the app has now, and an update to copy over it: a file already there unchanged is not written again.
    writeFileSync(installed(app, "main.js"), "// the version before the update\n");
    const before = readFileSync(installed(app, "main.js"), "utf8");
    const { status } = install(app, SMALL_DISK);
    assert.notEqual(status, 0);
    assert.ok(existsSync(join(app, "mods", "cc-tasks")), "the mod's folder is gone");
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), before);
    assert.deepEqual(temps(app), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A block whose mod is not installed is a broken layout, and the app answers one by dropping the window to `main` with
// nothing in `errors`: the pane is gone and every reason is silent. So the layout names only mods that ship here.
test("the layout names only mods this repository installs", () => {
  const layout = JSON.parse(readFileSync(join(root, "layouts", "command-center.json"), "utf8"));
  const named = [];
  const walk = (node) => {
    const mod = node?.content?.mod;
    if (typeof mod === "string" && mod.startsWith("cc-")) named.push(mod);
    for (const child of node?.children ?? []) walk(child);
  };
  walk(layout);
  assert.deepEqual([...new Set(named)].sort(), ["cc-sync", "cc-tasks"]);
  for (const mod of named) assert.ok(existsSync(join(root, "mods", mod)), `${mod} is in the layout but not in mods/`);
});

// A layout file can be a link to one kept elsewhere, and Herdr writes through it: a rename would replace the link with a
// plain file and leave the kept one stale, which is a change no report here is worth.
test("a linked layout stays a link, and its target is what gets the layout", only, () => {
  const app = appHome(SETTINGS);
  try {
    const kept = join(app, "kept", "command-center.json");
    mkdirSync(dirname(kept), { recursive: true });
    writeFileSync(kept, "{\n}\n");
    mkdirSync(join(app, "layouts"), { recursive: true });
    symlinkSync(kept, join(app, "layouts", "command-center.json"));
    assert.equal(install(app).status, 0);
    assert.equal(lstatSync(join(app, "layouts", "command-center.json")).isSymbolicLink(), true);
    const layout = JSON.parse(readFileSync(kept, "utf8"));
    assert.equal(layout.id, "root");
    assert.equal(typeof layout.children?.[0], "object");
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A mod path that is a link is the person's: their checkout, their files. The install must not follow it, write through it
// or sweep in it — that deleted a personal file from a linked directory and reported success.
test("a linked mod path is left alone, and nothing in its target is touched", only, () => {
  const app = appHome(SETTINGS);
  try {
    const kept = join(app, "kept-cc-tasks");
    mkdirSync(kept, { recursive: true });
    writeFileSync(join(kept, ".cc-managed"), "Installed from herdr-plugins; replaced on every install.\n");
    writeFileSync(join(kept, "main.js"), "// the checkout's own main.js\n");
    writeFileSync(join(kept, "personal.md"), "notes of mine\n");
    mkdirSync(join(app, "mods"), { recursive: true });
    symlinkSync(kept, join(app, "mods", "cc-tasks"));
    const { said, status } = install(app);
    assert.equal(status, 0);
    assert.equal(lstatSync(join(app, "mods", "cc-tasks")).isSymbolicLink(), true);
    assert.equal(readFileSync(join(kept, "main.js"), "utf8"), "// the checkout's own main.js\n");
    assert.equal(readFileSync(join(kept, "personal.md"), "utf8"), "notes of mine\n");
    assert.match(said, /cc-tasks: a link to .*; left it alone/);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A first install that dies leaves nothing at the mod's path: what is half-built waits in the staging folder, so a retry
// installs it rather than finding an unmarked folder it must skip. The reviewer's run skipped Tasks, wrote the layout and
// left a mod Herdr could not load.
test("a failed first install leaves no mod folder, and the retry installs it", only, () => {
  const app = appHome(SETTINGS);
  try {
    const first = install(app, SMALL_DISK);
    assert.notEqual(first.status, 0);
    assert.equal(existsSync(join(app, "mods", "cc-tasks")), false, "a half-built mod was left at its path");
    assert.equal(existsSync(join(app, "layouts", "command-center.json")), false, "the layout was written anyway");
    const retry = install(app);
    assert.equal(retry.status, 0);
    assert.equal(readFileSync(installed(app, "main.js"), "utf8"), repo("main.js"));
    assert.ok(existsSync(join(app, "layouts", "command-center.json")));
    // And the result is a mod Herdr really loads, not just files on disk.
    let herdr = true;
    try { execFileSync("herdr-app", ["--version"], { stdio: "ignore" }); } catch { herdr = false; }
    if (herdr) execFileSync("herdr-app", ["check", join(app, "mods", "cc-tasks")], { encoding: "utf8", stdio: "pipe" });
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The layout is the file that can leave the window on `main` for good: it must not be written while a mod it names has
// no entry file, which is what a skipped folder leaves.
test("the layout is not written while a mod it names cannot load", only, () => {
  const app = appHome(SETTINGS);
  try {
    mkdirSync(join(app, "mods", "cc-tasks"), { recursive: true });
    writeFileSync(join(app, "mods", "cc-tasks", "mod.json"), "{ \"place\": \"none\" }\n");
    const { said, status } = install(app);
    assert.notEqual(status, 0);
    assert.equal(existsSync(join(app, "layouts", "command-center.json")), false);
    assert.match(said, /layout: left as it is; cc-tasks doesn't load/);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A link inside a mod is the person's too: publishing never writes through one, and the sweep never removes it.
test("a linked file inside a mod is left as a link", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const kept = join(app, "kept-main.js");
    writeFileSync(kept, "// my own main\n");
    rmSync(installed(app, "main.js"));
    symlinkSync(kept, installed(app, "main.js"));
    assert.equal(install(app).status, 0);
    assert.equal(lstatSync(installed(app, "main.js")).isSymbolicLink(), true);
    assert.equal(readFileSync(kept, "utf8"), "// my own main\n");
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a linked folder inside a mod is neither written into nor swept", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const kept = join(app, "kept-assets");
    mkdirSync(kept, { recursive: true });
    writeFileSync(join(kept, "personal.md"), "notes of mine\n");
    symlinkSync(kept, join(app, "mods", "cc-tasks", "assets"));
    assert.equal(install(app).status, 0);
    assert.equal(lstatSync(join(app, "mods", "cc-tasks", "assets")).isSymbolicLink(), true);
    assert.equal(readFileSync(join(kept, "personal.md"), "utf8"), "notes of mine\n");
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A linked mod the layout names is held to the same loadability gate as any other: a working checkout is fine, a link
// to nothing is fatal and the layout stays as it was.
test("a referenced mod linked to a working copy is left alone and the layout is written", only, () => {
  const app = appHome(SETTINGS);
  try {
    const kept = join(app, "kept-cc-tasks");
    cpSync(join(root, "mods", "cc-tasks"), kept, { recursive: true });
    writeFileSync(join(kept, ".cc-managed"), "Installed from herdr-plugins; replaced on every install.\n");
    mkdirSync(join(app, "mods"), { recursive: true });
    symlinkSync(kept, join(app, "mods", "cc-tasks"));
    const { said, status } = install(app);
    assert.equal(status, 0);
    assert.equal(lstatSync(join(app, "mods", "cc-tasks")).isSymbolicLink(), true);
    assert.equal(existsSync(join(app, "layouts", "command-center.json")), true);
    assert.match(said, /cc-tasks: a link to .*; left it alone/);
    assert.equal(readFileSync(join(kept, "main.js"), "utf8"), repo("main.js"));
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("a referenced mod linked to nothing is fatal, and the layout is left alone", only, () => {
  const app = appHome(SETTINGS);
  try {
    mkdirSync(join(app, "mods"), { recursive: true });
    symlinkSync(join(app, "missing-checkout"), join(app, "mods", "cc-tasks"));
    const { said, status } = install(app);
    assert.notEqual(status, 0);
    assert.equal(lstatSync(join(app, "mods", "cc-tasks")).isSymbolicLink(), true);
    assert.equal(existsSync(join(app, "layouts", "command-center.json")), false);
    assert.match(said, /layout: left as it is; cc-tasks doesn't load/);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The gate covers every mod the layout names, Herdr's shipped ones included: a first install has none of them yet (the
// app supplies them on start), a copy that is there and fails the app's own check is fatal, and the old layout stays.
test("an unloadable referenced shipped mod leaves the existing layout untouched", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    for (const name of ["sheet-side", "sheet-tabs", "sheet-pane", "files", "changes"]) {
      mkdirSync(join(app, "mods", name), { recursive: true });
      writeFileSync(join(app, "mods", name, "main.js"), "// shipped\n");
    }
    assert.equal(install(app).status, 0, "all five shipped copies load");
    const layoutFile = join(app, "layouts", "command-center.json");
    writeFileSync(layoutFile, '{"id":"root","children":[],"note":"kept"}\n');
    rmSync(join(app, "mods", "sheet-pane", "main.js"));
    const { said, status } = install(app);
    assert.notEqual(status, 0);
    assert.match(said, /layout: left as it is; sheet-pane doesn't load/);
    assert.equal(readFileSync(layoutFile, "utf8"), '{"id":"root","children":[],"note":"kept"}\n');
  } finally { rmSync(app, { recursive: true, force: true }); }
});
