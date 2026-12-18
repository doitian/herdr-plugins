// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { ICON, PLANNOTATOR, UNSET, plannotatorArgv, plannotatorLaunch, onHost, terminalAt, reviewName, reviewAddress, runsReview, tabHolding } from "../mods/cc-new-menu/plannotator.js";
import { APPS, launchArgv, menuAction } from "../mods/cc-new-menu/apps.js";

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

// The letters the menu was asked for, each to the command it starts: t is tuicr's own app row, and f is only the key
// of the row still named Open. The letters these rows had before, v and i, start nothing now.
test("t starts tuicr, and r, f and l are the plannotator commands", () => {
  assert.equal(APPS.tuicr.letter, "t");
  // The rows as main.js shows them, entry and all: the index t answers with is the tuicr row and no other, and that
  // row is the one whose run the menu starts.
  const apps = ["fa", "tuicr", "nvim", "lazygit", "yazi"].map((key) => ({ key, ...APPS[key] }));
  const row = apps[menuAction("t", apps, 0).app];
  assert.equal(row.key, "tuicr");
  assert.deepEqual(row.run, ["tuicr"]);
  assert.deepEqual(launchArgv(row.run, false), ["exec", "tuicr"]);
  const runs = (letter) => menuAction(letter, [], 0)?.plannotator;
  assert.deepEqual(plannotatorArgv(runs("r"), "t42"),
    ["plannotator-tui", "hc", "review", "--pick", "--terminal", "t42"]);
  assert.deepEqual(plannotatorArgv(runs("f"), "t42"), ["plannotator-tui", "hc", "open", "--terminal", "t42"]);
  assert.deepEqual(plannotatorArgv(runs("l"), "t42"), ["plannotator-tui", "hc", "last", "--terminal", "t42"]);
  assert.equal(PLANNOTATOR.find((p) => p.letter === "f").name, "Open");
  for (const gone of ["v", "i"]) assert.equal(menuAction(gone, [], 0), null);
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
  // A space's id is read by the same rule, for the label that gives a review a tab in it.
  assert.equal(onHost("d7l/sp1", "d7l"), "sp1");
  assert.equal(onHost("sp1", null), "sp1");
});

// plannotator-tui names the terminal it starts for the target: "annotate-" plus 23 characters of it at most, one a-z
// 0-9 - _ each. A menu that has to hand Herdr the review it started looks for that name in hc's list.
test("a review's terminal is named after the terminal it reviews, as hc accepts names", () => {
  assert.equal(reviewName("t42"), "annotate-t42");
  assert.equal(reviewName("My Agent"), "annotate-my-agent");
  assert.equal(reviewName("T_1"), "annotate-t_1");
  assert.equal(reviewName("x".repeat(80)), `annotate-${"x".repeat(23)}`);
  assert.match(reviewName("x".repeat(80)), /^[a-z0-9_-]{1,32}$/);
});

// A review of another machine's terminal runs on that machine: this computer's terminal of the same name is another
// review's, and handing Herdr that one would show something else.
test("the review is the terminal of that name on the machine that reviews, never this computer's", () => {
  const argv = ["env", "/Users/me/.cargo/bin/plannotator-tui", "hc", "pane", "--held", "open", "/w/x.md"];
  const terminals = [
    { address: "t9", name: "annotate-t42", state: "live", argv },
    { address: "d7l/t80", name: "annotate-t42", state: "finished", argv },
    { address: "d7l/t81", name: "annotate-t42", state: "live", argv },
    { address: "d7l/t82", name: "annotate-t7", state: "live", argv },
    { address: "d7l/t83", name: null, state: "live", argv },
  ];
  assert.equal(reviewAddress(terminals, "d7l", "annotate-t42"), "d7l/t81");
  assert.equal(reviewAddress(terminals, null, "annotate-t42"), "t9");
  assert.equal(reviewAddress(terminals, "d7l", "annotate-t9"), null);
  assert.equal(reviewAddress(terminals, "d7r", "annotate-t42"), null);
  // A review that has finished, before `--rm` takes it, is not the one that was just started.
  assert.equal(reviewAddress([{ address: "d7l/t81", name: "annotate-t42", state: "finished", argv }], "d7l",
    "annotate-t42"), null);
  assert.equal(reviewAddress([], "d7l", "annotate-t42"), null);
});

// The letter and the click ask one function what to do, so both get the label a review on another machine needs to be
// shown there, and both get the plain launcher on this computer.
test("an entry's letter and its click ask for the same launch, label and all", () => {
  const remote = plannotatorLaunch("review", "t42", "d7l", "d7l/sp1");
  assert.deepEqual(remote, { argv: ["plannotator-tui", "hc", "review", "--pick", "--terminal", "t42"],
    label: { name: "annotate-t42", space: "sp1" } });
  const here = plannotatorLaunch("review", "t42", null, "sp1");
  assert.deepEqual(here, { argv: remote.argv, label: null });
  // The label `row()`'s click hands the launcher is the one the launcher wraps the program in.
  assert.match(launchArgv(remote.argv, false, UNSET, remote.label).join(" "), /hc label "\$name" "\$key"/);
  assert.deepEqual(launchArgv(here.argv, false, UNSET, here.label), ["exec", "env", "-u", "HC_TERMINAL_ID", ...here.argv]);
  for (const action of ["open", "last"]) assert.equal(plannotatorLaunch(action, "t42", "d7l", "d7l/sp1").label.name,
    "annotate-t42");
  assert.equal(plannotatorLaunch("review", null, "d7l", "d7l/sp1"), null);
  assert.equal(plannotatorLaunch("annotate", "t42", "d7l", "d7l/sp1"), null);
  // A space that is not on that machine names no space to label: nothing to show it in.
  assert.equal(plannotatorLaunch("review", "t42", "d7l", "sp1").label, null);
});

// A review's terminal is found by its name and by the program it runs: hc takes any name a person gives it, so a
// terminal that only borrowed this one — Last on a plain shell that failed, say — is not a review to show.
test("a terminal that only borrowed the review's name is not the review", () => {
  const review = { address: "d7l/t81", name: "annotate-t42", state: "live",
    argv: ["env", "/home/ian/.cargo/bin/plannotator-tui", "hc", "pane", "--held", "last"] };
  const borrowed = { address: "d7l/t82", name: "annotate-t42", state: "live", argv: ["claude"] };
  assert.equal(runsReview(review), true);
  assert.equal(runsReview(borrowed), false);
  assert.equal(runsReview({ argv: ["C:\\Tools\\plannotator-tui.exe", "hc"] }), true);
  assert.equal(runsReview({}), false);
  assert.equal(reviewAddress([borrowed], "d7l", "annotate-t42"), null);
  assert.equal(reviewAddress([borrowed, review], "d7l", "annotate-t42"), "d7l/t81");
});

// Herdr gives a terminal a tab when the label arrives, a moment after the terminal is made: the tab is read from where
// the terminal has got to, not guessed at.
test("the tab a review landed in is the one holding its terminal, or none yet", () => {
  const panes = [{ terminal: "d7l/t80", tab: "d7l/tb1" }, { terminal: "d7l/t81", tab: "d7l/adopt:tb:t81" }];
  assert.equal(tabHolding(panes, "d7l/t81"), "d7l/adopt:tb:t81");
  assert.equal(tabHolding(panes, "d7l/t99"), null);
  assert.equal(tabHolding([], "d7l/t81"), null);
});
