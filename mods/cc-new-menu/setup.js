// The worktree setup as the command a new space's first tab runs. A mod loads only its own modules, so this is the
// menu's copy of what cc-sync's setup-argv.js gives Start's jobs: settings' worktree.setup, shell text, with the
// repo's main checkout in $ROOT_WORKTREE_PATH (which a linked worktree's setup copies from).

const pwshQuote = (s) => `'${s.replace(/'/g, "''")}'`;

// Without an agent to chain, the setup alone: it runs and the terminal's own shell is there after it.
export function setupArgv(main, setup, windows) {
  if (windows) return ["Invoke-Expression", `$env:ROOT_WORKTREE_PATH = ${pwshQuote(main)}\n${setup}`];
  return ["env", `ROOT_WORKTREE_PATH=${main}`, "sh", "-c", setup];
}
