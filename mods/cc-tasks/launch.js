// How a program starts in a tab so that quitting it closes the tab: `exec` replaces the Unix login shell. Windows'
// PowerShell has no exec, so Invoke-Expression runs the program in the shell itself, then exits with its code.
// A mod's imports stay in its own folder, so cc-sync and cc-new-menu keep their own copy (test/launch.test.mjs).

export function launchArgv(argv, windows) {
  if (!windows) return ["exec", ...argv];
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  return ["Invoke-Expression", `& ${argv.map(quote).join(" ")}; exit $LASTEXITCODE`];
}

// `uname -s`'s answer as the `windows` the two above take: the Unix names are Unix shells, and a machine that answered
// anything else is PowerShell's.
const UNIX = /^(Linux|Darwin|FreeBSD|OpenBSD|NetBSD|DragonFly|SunOS|AIX)/;
export const windowsFrom = (uname) => !UNIX.test(uname.trim());

// The same for a tab on another machine, whose shell is `windowsFrom`'s answer — or nothing at all when that machine
// didn't answer: the argv then goes without a wrapper, exactly as it did before there was one, so a probe that fails
// or times out can't keep a note from opening. cc-sync's `hosts.js` is deliberately the other way round, taking no
// answer as Unix: there a tab left as a shell costs less than a program that never starts.
export function remoteArgv(argv, windows) {
  return windows === null || windows === undefined ? argv : launchArgv(argv, windows);
}
