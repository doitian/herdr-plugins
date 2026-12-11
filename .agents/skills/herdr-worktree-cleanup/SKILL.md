---
name: herdr-worktree-cleanup
description: Clean up git worktrees left behind by closed herdr-core (hc) agents and terminals, on this machine and on connected hc machines. Removes each worktree, deletes its local branch, deletes its remote branch when no PR was ever opened for it, and runs `mbx clean` for cargo projects. Use when asked to clean up, prune or tidy worktrees, branches or herdr spaces of finished agents.
---

# Clean up worktrees of closed herdr-core agents

`scripts/cleanup.mjs` (Node, no dependencies) does the scan and the cleanup.
It reads `hc ls --all`, takes the folders of **finished** terminals, and keeps
those that are linked git worktrees (herdr creates them as
`~/.herdr/worktrees/<repo>/<branch>`). Remote machines go through
`hc exec --on <machine>`; unreachable machines are skipped and named.

## Steps

1. Dry run, always first. It changes nothing:

   ```sh
   node .agents/skills/herdr-worktree-cleanup/scripts/cleanup.mjs
   ```

   Add `--since 7d` when the user says "recent" with a window, or
   `--machine <name>` (`local` for this computer) to narrow the scan.

2. Show the user the plan, grouped as the script prints it:
   - `READY`: will be cleaned.
   - `BLOCKED`: needs their say: uncommitted changes, commits that are on no
     remote, or a folder already gone whose branch was guessed from its name.
   - Every `git push <remote> --delete` line, with any "N commit(s) not on
     <default>" note, since that deletes unmerged work from the remote.

   Ask which to clean and whether any blocked one should be forced. Don't
   apply without that answer.

3. Apply exactly what was approved. Pass each approved worktree with
   `--only` so worktrees that closed after the dry run are not swept in,
   and `--force` for each blocked one the user chose:

   ```sh
   node .agents/skills/herdr-worktree-cleanup/scripts/cleanup.mjs --apply \
     --only <path> --only <path> --force <blocked path>
   ```

   For remote machines, pass the path as that machine sees it (without the
   `machine:` prefix shown in the plan). Add `--keep-remote` if the user
   wants remote branches left alone.

4. Report what ran (`ok` / `FAIL` per command) and anything that failed. A
   failed step stops the rest of that worktree's steps, except `mbx clean`.

## What each worktree gets, in order

1. `mbx clean <worktree>` when the checkout has a root `Cargo.toml` and mbx
   is installed on that machine (drops mbx's managed target and learned
   state for that path).
2. `git worktree remove <worktree>` from the main checkout (`--force` only
   when forced and dirty); `git worktree prune` if the folder is already
   gone but still registered.
3. `git branch -D <branch>`.
4. `git push <remote> --delete <branch>` only when the remote branch exists
   and `gh pr list --head <branch> --state all` returned no PR. Any PR (open,
   closed or merged) keeps the remote branch; so does a failed PR lookup.

## Never touched

- A worktree any live terminal uses, by launch or current folder.
- Main checkouts, and `main`, `master`, `develop`, `trunk`, the main
  checkout's current branch, or a branch checked out in another worktree.
- Worktrees with no closed hc terminal in them: this is not a sweep of
  every worktree on disk.

The PR lookup uses `gh` in the main checkout, so it sees the repository gh
resolves there (with several remotes, the one `gh repo set-default` names).
