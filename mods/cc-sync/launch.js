// How a program starts in a tab so that quitting it closes the tab: `exec` replaces the Unix login shell. Windows'
// PowerShell has no exec, so Invoke-Expression runs the program in the shell itself, then exits with its code.
// A mod's imports stay in its own folder, so cc-tasks and cc-new-menu keep their own copy (test/launch.test.mjs).

export function launchArgv(argv, windows) {
  if (!windows) return ["exec", ...argv];
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  return ["Invoke-Expression", `& ${argv.map(quote).join(" ")}; exit $LASTEXITCODE`];
}