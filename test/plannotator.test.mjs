// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLANNOTATOR, plannotatorArgv, presenceArgv, terminalAt } from "../mods/cc-new-menu/plannotator.js";
import { launchArgv } from "../mods/cc-new-menu/apps.js";

test("each entry names the terminal the menu was opened from, with the flags that command takes", () => {
  assert.deepEqual(plannotatorArgv("review", "t42"),
    ["plannotator-tui", "hc", "review", "--pick", "--terminal", "t42"]);
  assert.deepEqual(plannotatorArgv("open", "t42"), ["plannotator-tui", "hc", "open", "--terminal", "t42"]);
  assert.deepEqual(plannotatorArgv("last", "t42"), ["plannotator-tui", "hc", "last", "--terminal", "t42"]);
});

test("the menu's three entries are the three commands asked for", () => {
  assert.deepEqual(PLANNOTATOR.map((p) => p.action), ["review", "open", "last"]);
  for (const entry of PLANNOTATOR) assert.match(entry.letter, /^[a-z]$/);
});

test("no terminal to point at runs nothing, rather than the tab it would run in", () => {
  for (const action of ["review", "open", "last"]) {
    assert.equal(plannotatorArgv(action, null), null);
    assert.equal(plannotatorArgv(action, undefined), null);
    assert.equal(plannotatorArgv(action, ""), null);
  }
  assert.equal(plannotatorArgv("annotate", "t42"), null);
});

// The id arrives as one argv word whatever it reads like: the tab's shell is handed arguments, not text to split or
// expand, so an id with a space or a `$` cannot become another flag.
test("an id that reads like shell text stays one argument, quoted on Windows too", () => {
  const argv = plannotatorArgv("review", "t 4; $(rm -rf ~)");
  assert.equal(argv.length, 6);
  assert.equal(argv[0], "plannotator-tui");
  assert.equal(argv.at(-2), "--terminal");
  assert.equal(argv.at(-1), "t 4; $(rm -rf ~)");
  assert.deepEqual(launchArgv(argv, false), ["exec", ...argv]);
  assert.deepEqual(launchArgv(argv, true), ["Invoke-Expression",
    "& 'plannotator-tui' 'hc' 'review' '--pick' '--terminal' 't 4; $(rm -rf ~)'; exit $LASTEXITCODE"]);
});

test("a machine is asked whether it has the program, the way install.mjs asks", () => {
  assert.deepEqual(presenceArgv("plannotator-tui", false), ["sh", ["-c", "command -v plannotator-tui"]]);
  assert.deepEqual(presenceArgv("plannotator-tui", true), ["where.exe", ["plannotator-tui"]]);
});

// A menu key pressed while the Tasks column has the focus focuses a mod pane: the terminal beside it is the one being
// read, and it is the one the entries name.
test("the terminal named is the focused pane's, else the one in its tab", () => {
  const pane = (tab, terminal, focused = false) => ({ tab, terminal, focused });
  assert.equal(terminalAt([pane("tab1", "t1"), pane("tab2", "t2", true)]), "t2");
  assert.equal(terminalAt([pane("tab1", "t1"), pane("tab2", "t2"), pane("tab2", null, true)]), "t2");
  assert.equal(terminalAt([pane("tab1", "t1"), pane("tab2", null, true)]), null);
  assert.equal(terminalAt([]), null);
});
