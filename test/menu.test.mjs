// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { APPS, checkLetters, menuAction, menuRows, launchArgv } from "../mods/cc-new-menu/apps.js";

const shown = (...keys) => keys.map((key) => ({ key }));

test("an app's letter starts it, whatever the case", () => {
  const apps = shown("fa", "nvim", "lazygit", "yazi");
  for (const key of ["fa", "nvim", "lazygit", "yazi"]) {
    const app = apps.findIndex((a) => a.key === key);
    assert.deepEqual(menuAction(APPS[key].letter, apps, 4), { app });
    assert.deepEqual(menuAction(APPS[key].letter.toUpperCase(), apps, 4), { app });
  }
});

// Git Changes left the menu, and its letter went with it: no row and no icon left to draw it, and `t` is free again.
test("tuicr is not a row, and t starts nothing", () => {
  assert.equal(APPS.tuicr, undefined);
  const apps = shown("fa", "nvim", "lazygit", "yazi");
  assert.equal(menuAction("t", apps, 0), null);
  assert.equal(menuAction("T", apps, 0), null);
  assert.equal(existsSync(new URL("../mods/cc-new-menu/icons/tuicr.svg", import.meta.url)), false);
});

// install.mjs keeps a programs.json entry the person wrote themselves, so a machine can still report tuicr installed
// after its row left: knownAgents() answers with it, and every other program it isn't an app of becomes an agent row,
// which a digit or a click starts. It is neither, whatever the machine has.
test("an installed tuicr is offered neither as a row nor as an agent", () => {
  const installed = [
    { key: "tuicr", installed: true },
    { key: "claude", installed: true },
    { key: "fa", installed: true },
    { key: "nvim", installed: true },
    { key: "lazygit", installed: false },
  ];
  const { apps, agents } = menuRows(installed);
  assert.deepEqual(apps.map((a) => a.key), ["fa", "nvim"]);
  assert.deepEqual(agents.map((a) => a.key), ["claude"]);
  assert.deepEqual(menuAction("t", apps, agents.length), null);
  assert.deepEqual(menuAction("1", apps, agents.length), { agent: 0 });
  assert.equal(menuAction("2", apps, agents.length), null);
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
  assert.deepEqual(menuAction("b", [], 0), { bots: true });
  assert.deepEqual(menuAction("B", [], 0), { bots: true });
  assert.deepEqual(menuAction("enter", [], 0), { terminal: true });
  assert.deepEqual(menuAction("return", [], 0), { terminal: true });
  assert.deepEqual(menuAction("n", [], 0), { space: true });
  assert.deepEqual(menuAction("w", [], 0), { worktree: "new" });
  assert.deepEqual(menuAction("o", [], 0), { worktree: "open" });
  assert.equal(menuAction("Escape", [], 0), null);
  assert.equal(menuAction("g", [], 0), null);
});

test("the plannotator entries' letters pick their command, whatever the case", () => {
  assert.deepEqual(menuAction("r", [], 0), { plannotator: "review" });
  assert.deepEqual(menuAction("f", [], 0), { plannotator: "open" });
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
  const windows = launchArgv(argv, true, ["HC_TERMINAL_ID"], label);
  assert.deepEqual(windows, ["Invoke-Expression",
    "$env:HC_TERMINAL_ID = $null; $LASTEXITCODE = 1; & 'plannotator-tui' 'hc' 'open' '--terminal' 't42'; "
    + "$code = $LASTEXITCODE; if ($code -eq 0) { & hc label 'annotate-t42' 'herdr.space=sp1' *> $null }; exit $code"]);
  // PowerShell sets no exit code for a program it cannot find, so the wrapper must not start from the shell's last one:
  // a profile whose last native command succeeded would leave 0 and the label would go on by name anyway.
  assert.match(windows[1], /\$LASTEXITCODE = 1; & /);
  assert.ok(windows[1].indexOf("$LASTEXITCODE = 1") < windows[1].indexOf("& 'plannotator-tui'"));
  assert.ok(windows[1].indexOf("$code = $LASTEXITCODE") < windows[1].indexOf("hc label"));
});

// Nothing else in the menu changes: an app, an agent or a local review starts exactly as it did.
test("a launcher with no review to label is the one it was", () => {
  assert.deepEqual(launchArgv(["nvim", "x"], false, ["A"]), ["exec", "env", "-u", "A", "nvim", "x"]);
  assert.deepEqual(launchArgv(["nvim"], true, ["A"]),
    ["Invoke-Expression", "$env:A = $null; & 'nvim'; exit $LASTEXITCODE"]);
});

// The label goes on a terminal the program it wraps has just made, so a program that failed gets nothing labelled: hc
// would take any other terminal of that name — one a person made, another agent's — and Herdr would put that in the
// review's tab. Run the launcher the way a tab does, with an hc that records what it was asked.
test("a launcher labels nothing when the program it wraps failed", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-new-menu-launch-"));
  const bin = join(dir, "bin"), log = join(dir, "hc.log");
  mkdirSync(bin);
  writeFileSync(join(bin, "hc"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`, { mode: 0o755 });
  const label = { name: "annotate-t42", space: "sp1" }, env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  // A tab runs the words in its shell, which is what exec first word replaces.
  const launch = (program) => {
    rmSync(log, { force: true });
    const { status } = spawnSync("sh", ["-c", '"$@"', "sh", ...launchArgv(["sh", "-c", program], false, [], label)],
      { env, encoding: "utf8" });
    return { status, labelled: existsSync(log) ? readFileSync(log, "utf8").trim() : "" };
  };
  assert.deepEqual(launch("exit 0"), { status: 0, labelled: "label annotate-t42 herdr.space=sp1" });
  assert.deepEqual(launch("exit 3"), { status: 3, labelled: "" });
  // The refusal plannotator-tui gives for a second review of the same terminal is such a failure.
  assert.deepEqual(launch("echo 'a review of t42 is already open' >&2; exit 1"), { status: 1, labelled: "" });
  rmSync(dir, { recursive: true, force: true });
});

test("letters must be one per app and not the menu's own keys", () => {
  assert.doesNotThrow(() => checkLetters());
  assert.throws(() => checkLetters({ one: { letter: "x" }, two: { letter: "x" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: { letter: "n" } }), /needs a letter/);
  // The plannotator entries' letters and the bot picker's are taken too.
  assert.throws(() => checkLetters({ one: { letter: "b" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: { letter: "r" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: { letter: "A" } }), /needs a letter/);
  assert.throws(() => checkLetters({ one: {} }), /needs a letter/);
});
