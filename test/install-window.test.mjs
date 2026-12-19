// Herdr shows one layout at a time and remembers it, so an install can be complete with no panel on screen: a window on
// another layout looks like a mod that failed to load, and nothing in the install said so. It says it now, from the
// app's own answer — which layout is shown, and which mods the app couldn't load — and says nothing where no window
// answers, or where the answer isn't the shape `status` prints: what isn't known isn't reported.

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { POSIX, appHome, check, install, installFailing, root, windowShows } from "./install-home.mjs";

const SETTINGS = JSON.stringify(DEFAULTS, null, 2) + "\n";
const SWITCH = process.platform === "darwin" ? "cmd-shift-l" : "ctrl-shift-l";
// The stub herdr-app that answers `status` is a shell script, so these are POSIX only.
const windowLines = (said) => said.split("\n").filter((line) => line.startsWith("  window:"));
const only = { skip: !POSIX };

// The block id the installed Command Center layout gives each mod: the Tasks column, and the strip.
const BLOCK = { "cc-tasks": "tasks-body", "cc-sync": "work-bottom" };
const NAMED = (mod) => `  window: ${mod}: installed but not on screen — the window is on the main layout, which has no ${BLOCK[mod]} block for it; ${SWITCH} switches to command-center, or install with --switch`;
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
    assert.deepEqual(said.split("\n").filter((line) => line.startsWith("  cc-")), ["  cc-bots: ok", "  cc-folders: ok", "  cc-new-menu: ok", "  cc-picker: ok", "  cc-start: ok", "  cc-sync: ok", "  cc-tasks: ok"]);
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

// A layout can declare a node hidden in the file itself, with no saved click: `hidden: true` on the node or an ancestor
// hides the block, and a saved click overrides it in either direction.
function letEdit(node, edit) {
  if (node && typeof node === "object") {
    edit(node);
    for (const child of node.children ?? []) letEdit(child, edit);
    if (node.content) letEdit(node.content, edit);
  }
}
const CLONED_HIDDEN = (app, id) => {
  const layout = JSON.parse(readFileSync(join(root, "layouts", "command-center.json"), "utf8"));
  letEdit(layout, (n) => { if (n.id === id) n.hidden = true; });
  mkdirSync(join(app, "layouts"), { recursive: true });
  writeFileSync(join(app, "layouts", "command-center-copy.json"), JSON.stringify(layout, null, 2) + "\n");
};

test("a block the layout declares hidden is named by --check, with no saved clicks", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    CLONED_HIDDEN(app, "tasks");
    windowShows(app, { layout: "command-center-copy", errors: [] });
    const { said, status } = check(app);
    assert.equal(status, 0);
    assert.deepEqual(windowLines(said), ["  window: cc-tasks: installed but not on screen — the tasks block is hidden in the command-center-copy layout; herdr-app do layout.show '{\"id\":\"tasks\"}' shows it"]);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A hide declared on an ancestor hides everything inside it: the reason names the ancestor the click command would show.
test("a block hidden by a declared ancestor is named with that ancestor", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    CLONED_HIDDEN(app, "work");
    windowShows(app, { layout: "command-center-copy", errors: [] });
    const { said, status } = check(app);
    assert.equal(status, 0);
    assert.deepEqual(windowLines(said), [
      "  window: cc-tasks: installed but not on screen — the work block is hidden in the command-center-copy layout; herdr-app do layout.show '{\"id\":\"work\"}' shows it",
      "  window: cc-sync: installed but not on screen — the work block is hidden in the command-center-copy layout; herdr-app do layout.show '{\"id\":\"work\"}' shows it",
    ]);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A saved click that shows the block wins over the file's declared hide: the pane is on screen and --check says nothing.
test("a saved click that shows a block declared hidden leaves it on screen", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    CLONED_HIDDEN(app, "tasks");
    HIDDEN(app, { tasks: { hidden: false } }, "command-center-copy");
    windowShows(app, { layout: "command-center-copy", errors: [] });
    const { said, status } = check(app);
    assert.equal(status, 0);
    assert.deepEqual(windowLines(said), []);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The generated tab-row copy is a required mod when the installed layout names it: --check must not miss it, and must
// stay quiet about it when the layout keeps Herdr's own sheet-tabs.
function referTabsCopy(app) {
  const file = join(app, "layouts", "command-center.json");
  const layout = JSON.parse(readFileSync(file, "utf8"));
  letEdit(layout, (n) => { if (n.id === "tabs" && n.content?.mod === "sheet-tabs") n.content.mod = "cc-sheet-tabs"; });
  writeFileSync(file, JSON.stringify(layout, null, 2) + "\n");
}

test("--check names the generated cc-sheet-tabs when the layout requires it and it is missing", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    referTabsCopy(app);
    windowShows(app, { layout: "command-center", errors: [] });
    const { said, status } = check(app);
    assert.notEqual(status, 0);
    assert.match(said, /cc-sheet-tabs: not installed at .*cc-sheet-tabs; node install\.mjs puts it there/);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

test("--check says nothing of the generated copy when the layout uses Herdr's own sheet-tabs", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    windowShows(app, { layout: "command-center", errors: [] });
    const { said, status } = check(app);
    assert.equal(status, 0);
    assert.ok(!said.includes("cc-sheet-tabs"), said);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// --check reads only: it takes no lock, and a lock someone holds (or a lock file left by a dead run) stays as it was.
test("--check takes no lock and leaves the app home as it was", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    windowShows(app, { layout: "command-center", errors: [] });
    mkdirSync(join(app, "layouts"), { recursive: true });
    writeFileSync(join(app, ".install-lock"), "held by someone\n");
    const { said, status } = check(app);
    assert.equal(status, 0, said);
    assert.equal(readFileSync(join(app, ".install-lock"), "utf8"), "held by someone\n");
    assert.equal(existsSync(join(app, ".install-pause")), false);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// The expected placement comes from the installed Command Center layout, not from what remains in the shown layout: a
// layout with the Tasks button but no Tasks column still misses the pane.
test("a visible Tasks button doesn't stand in for a missing Tasks column in the shown layout", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    const alt = {
      id: "root", type: "row", children: [
        { id: "tasks-button", type: "block", content: { mod: "cc-tasks", props: { button: true } } },
        { id: "work-bottom", type: "block", content: { mod: "cc-sync" } },
      ],
    };
    writeFileSync(join(app, "layouts", "alt.json"), JSON.stringify(alt, null, 2) + "\n");
    windowShows(app, { layout: "alt", errors: [] });
    const line = `  window: cc-tasks: installed but not on screen — the window is on the alt layout, which has no tasks-body block for it; ${SWITCH} switches to command-center, or install with --switch`;
    const fromCheck = check(app);
    assert.equal(fromCheck.status, 0, fromCheck.said);
    assert.deepEqual(windowLines(fromCheck.said), [line]);
    const fromInstall = install(app);
    assert.equal(fromInstall.status, 0, fromInstall.said);
    assert.deepEqual(windowLines(fromInstall.said), [line]);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A mod that isn't installed has its own line, not a visibility line; and another layout is not recommended while the
// installed layout needs a mod that is missing.
test("--check doesn't report a missing mod as off screen, nor suggest a layout that needs it", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    MAIN(app);
    windowShows(app, { layout: "main", errors: [] });
    rmSync(join(app, "mods", "cc-tasks"), { recursive: true, force: true });
    const { said, status } = check(app);
    assert.notEqual(status, 0);
    assert.match(said, /cc-tasks: not installed at .*cc-tasks; node install\.mjs puts it there/);
    assert.ok(!said.includes("cc-tasks: installed but not on screen"), said);
    assert.ok(!said.includes(`switches to command-center`), said);
    assert.match(said, /cc-sync: installed but not on screen — the window is on the main layout, which has no work-bottom block for it; the command-center layout can't be shown until cc-tasks is installed/);
  } finally { rmSync(app, { recursive: true, force: true }); }
});

// A custom layout may rename the Tasks column into more than one block. With no block carrying the installed layout's
// id, a visible same-role block counts even when a hidden copy is listed before it.
test("a renamed visible Tasks column is not reported because a hidden same-role copy comes first", only, () => {
  const app = appHome(SETTINGS);
  try {
    assert.equal(install(app).status, 0);
    for (const hiddenFirst of [true, false]) {
      const layout = JSON.parse(readFileSync(join(root, "layouts", "command-center.json"), "utf8"));
      letEdit(layout, (n) => {
        if (n.id !== "tasks") return;
        const body = n.children.find((c) => c.id === "tasks-body");
        const left = { ...body, id: "left-tasks", hidden: true };
        const right = { ...body, id: "right-tasks" };
        n.children = hiddenFirst ? [left, right] : [right, left];
      });
      writeFileSync(join(app, "layouts", "custom.json"), JSON.stringify(layout, null, 2) + "\n");
      windowShows(app, { layout: "custom", errors: [] });
      const { said, status } = check(app);
      assert.equal(status, 0, said);
      assert.deepEqual(windowLines(said), [], hiddenFirst ? "hidden copy first" : "visible copy first");
    }
  } finally { rmSync(app, { recursive: true, force: true }); }
});
