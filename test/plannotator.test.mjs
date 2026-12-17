// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ICON, PLANNOTATOR, UNSET, plannotatorArgv, onHost, terminalAt } from "../mods/cc-new-menu/plannotator.js";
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
  assert.match(ICON, /^mods\/cc-new-menu\/icons\/.+\.svg$/);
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

// hc parents a background terminal to the terminal it was started from, and that is the launcher tab, which exits as
// soon as plannotator-tui returns: the review would go with it. The tab drops the variable that says where it runs.
test("the launcher drops HC_TERMINAL_ID, so the review it starts outlives it", () => {
  assert.deepEqual(UNSET, ["HC_TERMINAL_ID"]);
  const argv = plannotatorArgv("open", "t42");
  assert.deepEqual(launchArgv(argv, false, UNSET),
    ["exec", "env", "-u", "HC_TERMINAL_ID", "plannotator-tui", "hc", "open", "--terminal", "t42"]);
  assert.deepEqual(launchArgv(argv, true, UNSET), ["Invoke-Expression",
    "$env:HC_TERMINAL_ID = $null; & 'plannotator-tui' 'hc' 'open' '--terminal' 't42'; exit $LASTEXITCODE"]);
});

// Herdr's focus API, not panes(): a shown replacement is what the person sees and what takes the commands, and a
// layout terminal block or an overlay's terminal has no pane at all. No guess among a tab's several terminals.
test("the terminal named is the focused one, and a shown replacement over it", () => {
  assert.equal(terminalAt({ pane: "p1", terminal: "t2", shown: null }), "t2");
  assert.equal(terminalAt({ pane: "p1", terminal: "t2", shown: "t5" }), "t5");
  assert.equal(terminalAt({ pane: null, terminal: "t7", shown: null }), "t7");
  assert.equal(terminalAt({ pane: "p9", terminal: null, shown: null }), null);
  assert.equal(terminalAt({ pane: "p9", terminal: null, shown: "" }), null);
  assert.equal(terminalAt(null), null);
});

test("a remote space's terminal is named bare on its own machine, and a terminal of another machine not at all", () => {
  assert.equal(onHost("t42", null), "t42");
  assert.equal(onHost("d7l/t42", "d7l"), "t42");
  assert.equal(onHost("d7l/t42", null), null);
  assert.equal(onHost("d7l/t42", "d7r"), null);
  // A bare address is this computer's: on a remote core it could name a different terminal of the same id, so a tab
  // started there must not be handed it — a local terminal focused on a layout while a remote space is active.
  assert.equal(onHost("t42", "d7l"), null);
  assert.equal(onHost(null, "d7l"), null);
  assert.equal(onHost("d7l/", "d7l"), null);
});
