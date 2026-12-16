// node --test test/
// A note on another machine opens in a tab of that machine, and its own shell is what closes the tab: `exec` on Unix,
// the shell that exits after the editor on Windows' PowerShell. A machine that doesn't answer gets the argv it has
// always been given there, unwrapped — the tab stays a shell, and the note still opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { launchArgv, remoteArgv, windowsFrom } from "../mods/cc-tasks/launch.js";

const FILE = "/Users/ian/codebase/fiber/.agents/tasks/api.md";
const ARGV = ["nvim", "+12", FILE];

test("a Unix machine's tab gets `exec`, as this computer's does", () => {
  assert.deepEqual(remoteArgv(ARGV, false), ["exec", "nvim", "+12", FILE]);
});

test("a machine whose shell is PowerShell gets the shell that exits with the editor", () => {
  assert.deepEqual(remoteArgv(ARGV, true),
    ["Invoke-Expression", `& 'nvim' '+12' '${FILE}'; exit $LASTEXITCODE`]);
});

test("a machine that didn't answer gets the argv as it was, with no wrapper", () => {
  assert.deepEqual(remoteArgv(ARGV, null), ARGV);
  assert.deepEqual(remoteArgv(ARGV, undefined), ARGV);
});

// This computer's shell is `windowsHost()`, which always answers: its argv is launchArgv's, as it has always been.
test("here the answer is a yes or a no, and the argv is the one this computer always gave", () => {
  for (const windows of [true, false]) assert.deepEqual(remoteArgv(ARGV, windows), launchArgv(ARGV, windows));
});

test("`uname -s` says which shell: its Unix names are Unix, and any other answer is PowerShell", () => {
  for (const name of ["Linux", "Darwin", "FreeBSD", "OpenBSD", "NetBSD", "DragonFly", "SunOS", "AIX"]) {
    assert.equal(windowsFrom(`${name}\n`), false, name);
  }
  assert.equal(windowsFrom("MINGW64_NT-10.0-19045\n"), true);
  assert.equal(windowsFrom("CYGWIN_NT-10.0\n"), true);
});

// A successful `uname` that names nothing says no more than one that failed: it is no answer, so the note opens with the
// argv it always had rather than with PowerShell's wrapper on a shell that has no Invoke-Expression.
test("an answer that names no shell is no answer at all", () => {
  for (const uname of ["", " \n", "\t"]) {
    assert.equal(windowsFrom(uname), null, JSON.stringify(uname));
    assert.deepEqual(remoteArgv(ARGV, windowsFrom(uname)), ARGV);
  }
});
