// How a program starts in a tab so that quitting it closes the tab: `exec` replaces the Unix login shell. Windows'
// PowerShell has no exec, so Invoke-Expression runs the program in the shell itself, then exits with its code.
// A mod's imports stay in its own folder, so cc-sync and cc-new-menu keep their own copy (test/launch.test.mjs).

export function launchArgv(argv, windows) {
  if (!windows) return ["exec", ...argv];
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  return ["Invoke-Expression", `& ${argv.map(quote).join(" ")}; exit $LASTEXITCODE`];
}

// `uname -s`'s answer as the `windows` the two above take: its Unix names are Unix shells, and an answer that names
// anything else is PowerShell's. An answer that names nothing is no answer at all (`null`) — a machine whose `uname`
// prints nothing, or a shell that says something else, must not have PowerShell's wrapper sent to it.
const UNIX = /^(Linux|Darwin|FreeBSD|OpenBSD|NetBSD|DragonFly|SunOS|AIX)/;
export function windowsFrom(uname) {
  const name = uname.trim();
  return name ? !UNIX.test(name) : null;
}

// The same for a tab on another machine, whose shell is `windowsFrom`'s answer — or nothing at all when that machine
// didn't answer: the argv then goes without a wrapper, exactly as it did before there was one, so a probe that fails
// or times out can't keep a note from opening. cc-sync's `hosts.js` is deliberately the other way round, taking no
// answer as Unix: there a tab left as a shell costs less than a program that never starts.
export function remoteArgv(argv, windows) {
  return windows === null || windows === undefined ? argv : launchArgv(argv, windows);
}

// The argv a note's tab gets: this computer's shell answers at once, and another machine's is asked, which may come back
// with nothing. Both answers are the caller's (`windowsHost` here, `shells.js`'s probe there), so the local path is
// decided without asking any machine and can be tested as `edit()` takes it.
export async function noteArgv(argv, machine, windowsHost, windowsOn) {
  return machine ? remoteArgv(argv, await windowsOn(machine)) : launchArgv(argv, windowsHost());
}
