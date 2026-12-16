// node --test test/
// A note on another machine opens in a tab of that machine, and its own shell is what closes the tab: `exec` on Unix,
// the shell that exits after the editor on Windows' PowerShell. A machine that doesn't answer gets the argv it has
// always been given there, unwrapped — the tab stays a shell, and the note still opens. A note here asks no machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { noteArgv, remoteArgv, windowsFrom } from "../mods/cc-tasks/launch.js";

const FILE = "/Users/ian/codebase/fiber/.agents/tasks/api.md";
const ARGV = ["nvim", "+12", FILE];
const WINDOWS_ARGV = ["Invoke-Expression", `& 'nvim' '+12' '${FILE}'; exit $LASTEXITCODE`];
const UNIX_ARGV = ["exec", ...ARGV];

// A machine that was asked when it must not be, or a computer's own shell asked for a note elsewhere.
const unasked = (what) => () => { throw new Error(`${what} was asked`); };

test("a Unix machine's tab gets `exec`, as this computer's does", () => {
  assert.deepEqual(remoteArgv(ARGV, false), UNIX_ARGV);
});

test("a machine whose shell is PowerShell gets the shell that exits with the editor", () => {
  assert.deepEqual(remoteArgv(ARGV, true), WINDOWS_ARGV);
});

test("a machine that didn't answer gets the argv as it was, with no wrapper", () => {
  assert.deepEqual(remoteArgv(ARGV, null), ARGV);
  assert.deepEqual(remoteArgv(ARGV, undefined), ARGV);
});

// A note here is wrapped by windowsHost()'s answer and nothing else: no machine is asked, and both answers it gives are
// taken, so a local tab neither waits on a probe nor loses the wrapper it always had.
test("a note here is windowsHost()'s answer, and no machine is asked", async () => {
  const asked = [];
  const probe = (machine) => { asked.push(machine); return Promise.resolve(false); };
  assert.deepEqual(await noteArgv(ARGV, null, () => false, probe), UNIX_ARGV);
  assert.deepEqual(await noteArgv(ARGV, null, () => true, probe), WINDOWS_ARGV);
  assert.deepEqual(asked, []);
});

test("a note elsewhere is wrapped by what that machine answers, and this computer isn't asked", async () => {
  assert.deepEqual(await noteArgv(ARGV, "d9l", unasked("this computer's shell"), async () => false), UNIX_ARGV);
  assert.deepEqual(await noteArgv(ARGV, "box", unasked("this computer's shell"), async () => true), WINDOWS_ARGV);
  assert.deepEqual(await noteArgv(ARGV, "box", unasked("this computer's shell"), async () => null), ARGV);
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
