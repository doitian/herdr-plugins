// A mod is published into the folder it already has, one whole file at a time, and never taken out of `mods/`. The app
// reads a layout block whose mod is gone as a broken layout: a window that starts on one comes up on `main` with nothing
// in `errors`, and the pane is gone with no reason anywhere. So an install that dies, or fails, must leave the mod it was
// replacing installed and loadable.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
