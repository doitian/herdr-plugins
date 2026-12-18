// Herdr shows one layout at a time and remembers it, so an install can be complete with no panel on screen: a window on
// another layout looks like a mod that failed to load, and nothing in the install said so. It says it now, from the
// app's own answer — which layout is shown, and which mods the app couldn't load — and says nothing where no window
// answers, or where the answer isn't the shape `status` prints: what isn't known isn't reported.

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { POSIX, appHome, check, install, installFailing, root, windowShows } from "./install-home.mjs";

const SETTINGS = JSON.stringify(DEFAULTS, null, 2) + "\n";
const SWITCH = process.platform === "darwin" ? "cmd-shift-l" : "ctrl-shift-l";
// The stub herdr-app that answers `status` is a shell script, so these are POSIX only.
const windowLines = (said) => said.split("\n").filter((line) => line.startsWith("  window:"));
const only = { skip: !POSIX };

const NAMED = (mod) => `  window: ${mod}: installed but not on screen — the window is on the main layout, which has no block for it; ${SWITCH} switches to command-center, or install with --switch`;
// The mods the installed layout puts on screen: the Tasks column and its tab-row button are one mod, so both are named once.
const PLACED = ["cc-tasks", "cc-sync"];

// Herdr's own layout, which ships with the app and draws no Tasks pane.
const MAIN = (app) => {
  mkdirSync(join(app, "layouts"), { recursive: true });
  writeFileSync(join(app, "layouts", "main.json"), JSON.stringify({ id: "root", type: "row", children: [] }) + "\n");
};

// A click that hid a block is saved in the shown layout's state and survives restarts: the pane is gone with no error.
const HIDDEN = (app, nodes, name = "command-center") => {
  mkdirSync(join(app, "layouts", ".state"), { recursive: true });
  writeFileSync(join(app, "layouts", ".state", `${name}.json`), JSON.stringify({ nodes }) + "\n");
};
// Herdr's `layout.clone` copies the layout, its mod blocks and its saved clicks under a new name, and switches to it.
const CLONED = (app) => {
  mkdirSync(join(app, "layouts"), { recursive: true });
  copyFileSync(join(root, "layouts", "command-center.json"), join(app, "layouts", "command-center-copy.json"));
};

test("a window on another layout names every mod it keeps off screen", only, () => {
  // Errors not supplied at all is the shape too: nothing failed to load is nothing to say.
  for (const status of [{ layout: "main", errors: [] }, { layout: "main" }]) {
    const app = appHome(SETTINGS);
    MAIN(app);
    windowShows(app, status);
    const installed = install(app);
    assert.equal(installed.status, 0);
    assert.deepEqual(windowLines(installed.said), PLACED.map(NAMED));
  }
});

// A name is not a set of blocks: a clone of this layout draws the same panes, so nothing is off screen.
test("a clone of the layout shows the panes, and says nothing", only, () => {
  const app = appHome(SETTINGS);
  CLONED(app);
  windowShows(app, { layout: "command-center-copy", errors: [] });
  const { said, status } = install(app);
  assert.equal(status, 0);
  assert.deepEqual(windowLines(said), []);
});

// A clone keeps its own saved clicks, so a block hidden in the clone is gone there and shown in the layout itself.
test("a block hidden in the clone is named there", only, () => {
  const app = appHome(SETTINGS);
  CLONED(app);
  windowShows(app, { layout: "command-center-copy", errors: [] });
  HIDDEN(app, { tasks: { hidden: true } }, "command-center-copy");
  const { said, status } = install(app);
  assert.equal(status, 0);
  assert.deepEqual(windowLines(said), ["  window: cc-tasks: installed but not on screen — the tasks block is hidden in the command-center-copy layout; herdr-app do layout.show '{\"id\":\"tasks\"}' shows it"]);
});

// With the layout shown, the window is right and the pane can still be gone: its block was hidden by a click.
test("a block a click hid is named, with the command that shows it again", only, () => {
  const app = appHome(SETTINGS);
  windowShows(app, { layout: "command-center", errors: [] });
  HIDDEN(app, { tasks: { hidden: true } });
  const { said, status } = install(app);
  assert.equal(status, 0);
  assert.deepEqual(windowLines(said), ["  window: cc-tasks: installed but not on screen — the tasks block is hidden in the command-center layout; herdr-app do layout.show '{\"id\":\"tasks\"}' shows it"]);
});

// The button in the tab row is the same mod: hiding it alone leaves the pane, so it is nothing to say.
test("hiding the Tasks button alone says nothing: the pane is still on screen", only, () => {
  const app = appHome(SETTINGS);
  windowShows(app, { layout: "command-center", errors: [] });
  HIDDEN(app, { "tasks-button": { hidden: true } });
  const { said, status } = install(app);
  assert.equal(status, 0);
  assert.deepEqual(windowLines(said), []);
});

// The layout the installer put there is the one to say nothing about, whatever else the app reports.
test("a window on the installed layout says nothing about the layout", only, () => {
  const app = appHome(SETTINGS);
  windowShows(app, { layout: "command-center", errors: [] });
  const { said, status } = install(app);
  assert.equal(status, 0);
  assert.deepEqual(windowLines(said), []);
});

// A mod that failed to load is the app's to report: the install carries its words, the line it starts with.
test("a mod the app couldn't load is named", only, () => {
  const app = appHome(SETTINGS);
  windowShows(app, { layout: "command-center", errors: ["mod cc-tasks: A draft is not defined\n    at <anonymous> (mods/cc-tasks/main.js?v=3:41:7)\n"] });
  const { said, status } = install(app);
  assert.equal(status, 0);
  assert.deepEqual(windowLines(said), ["  window: cc-tasks: A draft is not defined"]);
});

// No window, or an answer that isn't `status`'s: a layout that isn't a string, or errors that aren't a list, say
// nothing — reading them would throw, and a diagnostic that fails the install it is reporting on is worse than none.
test("a window that doesn't answer, or answers another shape, is left alone", only, () => {
  for (const status of [null, {}, { layout: 5 }, { layout: "main", errors: {} }, { layout: "main", errors: "mod cc-tasks: boom" }, { layout: "main", errors: null }, { layout: "nowhere", errors: [] }]) {
    const app = appHome(SETTINGS);
    if (status) windowShows(app, status);
    const { said, status: code } = install(app);
    assert.equal(code, 0);
    assert.deepEqual(windowLines(said), []);
  }
});

// The install that failed is not the one --switch would have put on screen, so it recommends nothing about the window.
test("a failed install says nothing about the window", only, () => {
  const app = appHome(SETTINGS);
  windowShows(app, { layout: "main", errors: [] });
  const { said, status } = installFailing(app);
  assert.equal(status, 1);
  assert.deepEqual(windowLines(said), []);
});

// The standalone diagnostic: the checks and the window's answer without an install, which is the repo's answer to a
// `herdr-app check` that cannot see the window.
test("--check runs the checks and says why the pane isn't on screen, and installs nothing", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    MAIN(app);
    windowShows(app, { layout: "main", errors: [] });
    const before = readFileSync(join(app, "mods", "cc-tasks", "main.js"), "utf8");
    const { said, status } = check(app);
    assert.equal(status, 0);
    assert.deepEqual(said.split("\n").filter((line) => line.startsWith("  cc-")), ["  cc-new-menu: ok", "  cc-picker: ok", "  cc-start: ok", "  cc-sync: ok", "  cc-tasks: ok"]);
    assert.deepEqual(windowLines(said), PLACED.map(NAMED));
    assert.equal(readFileSync(join(app, "mods", "cc-tasks", "main.js"), "utf8"), before);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// Nothing installed is a reason of its own, not silence.
test("--check says where a mod it can't find should be", only, () => {
  const app = appHome(SETTINGS);
  try {
    const { said, status } = check(app);
    assert.equal(status, 1);
    assert.match(said, /cc-tasks: not installed at .*; node install\.mjs puts it there/);
    assert.match(said, /window: the command-center layout isn't installed/);
  } finally { rmSync(app, { recursive: true, force: true }); }
});
