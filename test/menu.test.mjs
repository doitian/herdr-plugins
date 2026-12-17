// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { APPS, checkLetters, menuAction, launchArgv } from "../mods/cc-new-menu/apps.js";

const shown = (...keys) => keys.map((key) => ({ key }));

test("an app's letter starts it, whatever the case", () => {
  const apps = shown("fa", "tuicr", "nvim", "lazygit", "yazi");
  for (const key of ["fa", "tuicr", "nvim", "lazygit", "yazi"]) {
    const app = apps.findIndex((a) => a.key === key);
    assert.deepEqual(menuAction(APPS[key].letter, apps, 4), { app });
    assert.deepEqual(menuAction(APPS[key].letter.toUpperCase(), apps, 4), { app });
  }
});

test("an app that isn't shown has no key", () => {
  assert.equal(menuAction("y", shown("fa"), 0), null);
});

test("digits pick agents, only as many as are shown", () => {
  assert.deepEqual(menuAction("1", [], 3), { agent: 0 });
  assert.deepEqual(menuAction("3", [], 3), { agent: 2 });
  assert.deepEqual(menuAction("2", shown("fa"), 2), { agent: 1 });
  assert.equal(menuAction("4", [], 3), null);
  assert.equal(menuAction("0", [], 3), null);
});

test("the menu's own keys, and the ones it ignores", () => {
  assert.deepEqual(menuAction("enter", [], 0), { terminal: true });
  assert.deepEqual(menuAction("return", [], 0), { terminal: true });
  assert.deepEqual(menuAction("n", [], 0), { space: true });
  assert.deepEqual(menuAction("w", [], 0), { worktree: "new" });
  assert.deepEqual(menuAction("o", [], 0), { worktree: "open" });
  assert.equal(menuAction("Escape", [], 0), null);
  assert.equal(menuAction("g", [], 0), null);
});

test("the plannotator entries' letters pick their command, whatever the case", () => {
  assert.deepEqual(menuAction("v", [], 0), { plannotator: "review" });
  assert.deepEqual(menuAction("i", [], 0), { plannotator: "open" });
  assert.deepEqual(menuAction("l", [], 0), { plannotator: "last" });
  assert.deepEqual(menuAction("L", [], 0), { plannotator: "last" });
});

test("a Unix host starts a program with exec, so quitting it closes the tab", () => {
  assert.deepEqual(launchArgv(["nvim", "file name"], false), ["exec", "nvim", "file name"]);
});

test("a Windows host runs it in PowerShell and exits after, quoting each argument", () => {
  assert.deepEqual(launchArgv(["nvim"], true), ["Invoke-Expression", "& 'nvim'; exit $LASTEXITCODE"]);
  assert.deepEqual(launchArgv(["claude", "--model", "it's a 'test'"], true),
    ["Invoke-Expression", "& 'claude' '--model' 'it''s a ''test'''; exit $LASTEXITCODE"]);
});

// A review made on another machine is shown only for the label its terminal has to carry, and the launcher labels it
// once the program returns: nothing that only starts a program waits, but a review is not left to the window's timing.
test("a launcher that has to label a review still hands the program its words as arguments, not as shell text", () => {
  const label = { name: "annotate-t42", space: "sp1" };
  const argv = ["plannotator-tui", "hc", "open", "--terminal", "t42"];
  const unix = launchArgv(argv, false, ["HC_TERMINAL_ID"], label);
  assert.deepEqual(unix.slice(0, 5), ["exec", "sh", "-c", unix[3], "sh"]);
  assert.match(unix[3], /hc label "\$name" "\$key"/);
  assert.deepEqual(unix.slice(5), ["annotate-t42", "herdr.space=sp1", "env", "-u", "HC_TERMINAL_ID", ...argv]);
  const nasty = launchArgv(["plannotator-tui", "t 4; $(rm -rf ~)"], false, [], label);
  assert.equal(nasty.at(-1), "t 4; $(rm -rf ~)");
  // The tab still closes when the program returns: Herdr's tab shell is replaced, not left to open a login shell.
  assert.equal(nasty[0], "exec");
  assert.deepEqual(launchArgv(argv, true, ["HC_TERMINAL_ID"], label), ["Invoke-Expression",
    "$env:HC_TERMINAL_ID = $null; & 'plannotator-tui' 'hc' 'open' '--terminal' 't42'; $code = $LASTEXITCODE; "
    + "& hc label 'annotate-t42' 'herdr.space=sp1' *> $null; exit $code"]);
});

// Nothing else in the menu changes: an app, an agent or a local review starts exactly as it did.
test("a launcher with no review to label is the one it was", () => {
  assert.deepEqual(launchArgv(["nvim", "x"], false, ["A"]), ["exec", "env", "-u", "A", "nvim", "x"]);
  assert.deepEqual(launchArgv(["nvim"], true, ["A"]),
    ["Invoke-Expression", "$env:A = $null; & 'nvim'; exit $LASTEXITCODE"]);
});

test("letters must be one per app and not the menu's own keys", () => {
  assert.doesNotThrow(() => checkLetters());
  assert.throws(() => checkLetters({ one: { letter: "x" }, two: { letter: "x" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: { letter: "n" } }), /needs a letter/);
  // The plannotator entries' letters are taken too.
  assert.throws(() => checkLetters({ one: { letter: "v" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: { letter: "A" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: {} }), /needs a letter/);
});
