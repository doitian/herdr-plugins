// The worktree setup command as the program a new terminal runs. No Herdr imports, so node --test covers its
// quoting: git.js picks this computer's shell kind, Start's jobs the one of the machine they start on.

const pwshQuote = (s) => `'${s.replace(/'/g, "''")}'`;

// The setup runs in the new worktree with the main checkout in $ROOT_WORKTREE_PATH. With `then` (an agent and its
// first message), that starts in the same terminal once the setup succeeds; a failed setup stops there, its output on
// screen. `windows`: the setup is PowerShell text, run in the launcher's own shell (Invoke-Expression), which exits
// after the agent so quitting it closes the tab.
export function setupArgv(main, setup, then = [], windows) {
  if (windows) {
    const head = `$env:ROOT_WORKTREE_PATH = ${pwshQuote(main)}\n${setup}`;
    const script = then.length
      ? `${head}\nif (-not $?) { Write-Host ''; Write-Host "Worktree setup failed (exit $LASTEXITCODE), so the agent wasn't started."; exit 1 }\n& ${then.map(pwshQuote).join(" ")}\nexit $LASTEXITCODE`
      : head;
    return ["Invoke-Expression", script];
  }
  const script = then.length
    ? `${setup}\ncode=$?\nif [ $code -ne 0 ]; then echo; echo "Worktree setup failed (exit $code), so the agent wasn't started."; exit $code; fi\nexec "$@"`
    : setup;
  return ["env", `ROOT_WORKTREE_PATH=${main}`, "sh", "-c", script, "sh", ...then];
}