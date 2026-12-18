// A mod folder is replaced by one rename, and a copy that fails leaves the mod it was replacing as it was. The app reads
// a missing mod in a layout's block as a broken layout: a window that *starts* on one comes up on `main` with nothing in
// `errors`, and the Tasks pane is gone with no reason anywhere. So an install that fails half-way must not leave a
// layout's mod missing or half-written.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { POSIX, appHome, install, root } from "./install-home.mjs";

const SETTINGS = JSON.stringify(DEFAULTS, null, 2) + "\n";
const only = { skip: !POSIX };
const repo = (name) => readFileSync(join(root, "mods", "cc-tasks", name), "utf8");
const mods = (app) => readdirSync(join(app, "mods"));

test("an install swaps each mod in, and leaves none of the copy behind", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    assert.deepEqual(mods(app).filter((name) => /\.(new|old)-/.test(name)), []);
    assert.equal(existsSync(join(app, ".install-staging")), false);
    assert.equal(readFileSync(join(app, "mods", "cc-tasks", "main.js"), "utf8"), repo("main.js"));
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A file-size limit of 150 blocks is 150 KB under bash's `ulimit -f` and 75 KB under dash's: over everything the install
// writes before its mods (the biggest is 2.3 KB), under cc-tasks's main.js (163 KB), which comes after them — so the
// second install dies while copying the mod a layout puts on screen.
const SMALL_DISK = 150;

test("a copy that fails leaves the mod it was replacing as it was", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const before = readdirSync(join(app, "mods", "cc-tasks")).sort();
    const { status } = install(app, SMALL_DISK);
    assert.notEqual(status, 0);
    assert.deepEqual(readdirSync(join(app, "mods", "cc-tasks")).sort(), before);
    assert.equal(readFileSync(join(app, "mods", "cc-tasks", "main.js"), "utf8"), repo("main.js"));
    assert.equal(existsSync(join(app, ".install-staging")), false);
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

// A run killed between the two renames leaves a mod's folder missing and its replacement in the staging folder, and
// `process.on("exit")` never runs on SIGKILL: the next run puts it back before it does anything else, so a start in
// between is not a layout without the mod.
test("a run killed between the renames has its mod put back on the next one", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    mkdirSync(join(app, ".install-staging"), { recursive: true });
    renameSync(join(app, "mods", "cc-tasks"), join(app, ".install-staging", "cc-tasks"));
    assert.equal(existsSync(join(app, "mods", "cc-tasks")), false);
    // This run dies at the settings write (4 KB, before its mods), so only the recovery could have put the mod back.
    const { status } = install(app, 8);
    assert.notEqual(status, 0);
    assert.equal(readFileSync(join(app, "mods", "cc-tasks", "main.js"), "utf8"), repo("main.js"));
    assert.equal(existsSync(join(app, ".install-staging")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});
