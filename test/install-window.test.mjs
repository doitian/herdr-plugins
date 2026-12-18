// Herdr shows one layout at a time and remembers it, so an install can be complete with no panel on screen: a window on
// another layout looks like a mod that failed to load, and nothing in the install said so. It says it now, from the
// app's own answer — which layout is shown, and which mods the app couldn't load — and says nothing where no window
// answers, or where the answer isn't the shape `status` prints: what isn't known isn't reported.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { POSIX, appHome, install, installFailing, windowShows } from "./install-home.mjs";

const SETTINGS = JSON.stringify(DEFAULTS, null, 2) + "\n";
const SWITCH = process.platform === "darwin" ? "cmd-shift-l" : "ctrl-shift-l";
// The stub herdr-app that answers `status` is a shell script, so these are POSIX only.
const windowLines = (said) => said.split("\n").filter((line) => line.startsWith("  window:"));
const only = { skip: !POSIX };

const NAMED = `  window: on the main layout, so the Tasks pane isn't on screen; ${SWITCH} switches to command-center, or install with --switch`;

test("a window on another layout is named, with the key that switches it", only, () => {
  // Errors not supplied at all is the shape too: nothing failed to load is nothing to say.
  for (const status of [{ layout: "main", errors: [] }, { layout: "main" }]) {
    const app = appHome(SETTINGS);
    windowShows(app, status);
    const installed = install(app);
    assert.equal(installed.status, 0);
    assert.deepEqual(windowLines(installed.said), [NAMED]);
  }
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
  for (const status of [null, {}, { layout: 5 }, { layout: "main", errors: {} }, { layout: "main", errors: "mod cc-tasks: boom" }, { layout: "main", errors: null }]) {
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
