// Repo facts and the worktree setup command, shared by the fetcher, Start's jobs and the New worktree watcher.

import { exec, home, readTextFile, window as appWindow, settings } from "herdr";
import { GIT_STATE_SCRIPT, parseGitState } from "./git-state.js";
import { hostInfo } from "./hosts.js";
import { setupArgv as buildSetupArgv } from "./setup-argv.js";

// In a checkout's git folder once its setup has been started, so no worktree is set up twice.
export const SETUP_DONE = "cc-setup-done";

export const ok = async (program, args, opts) => (await exec(program, args, opts).catch(() => null))?.code === 0;
export const quote = (s) => (/^[\w@%+=:,./~-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
// This computer's launcher shell is PowerShell on Windows outside WSL (Start's jobs run there, on local repos).
export const windowsHost = () => appWindow()?.platform === "windows" && !settings().wsl;
export const tilde = (p) => p.replace(home(), "~");

// owner/name from a GitHub remote, in either spelling (git@github.com:o/n.git, https://github.com/o/n).
export const slugOf = (url) => (url ?? "").trim().match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] ?? null;

// `git remote -v` as [{ name, slug }], one per GitHub repo, origin first.
export function remotesOf(text) {
  const found = [];
  for (const [, name, url] of (text ?? "").matchAll(/(\S+)\s+(\S+)\s+\((?:fetch|push)\)/g)) {
    const slug = slugOf(url);
    if (slug && !found.some((f) => f.slug === slug)) found.push({ name, slug });
  }
  return found.sort((a, b) => Number(b.name === "origin") - Number(a.name === "origin"));
}

// A bare repo hidden beside its worktrees (<project>/.bare) is named after its project.
export const repoName = (main) => { const parts = main.split("/"); return parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1); };

// The checkout a folder is in, its repo's main checkout (which a linked worktree's setup copies from) and its
// GitHub names: every remote's, since a fork's issues and PRs live in its upstream. null outside git.
export async function repoOf(cwd, on) {
  const r = await exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { cwd, on });
  if (r.code !== 0) return null;
  const [root, common] = r.stdout.trim().split("\n");
  if (!root || !common) return null;
  const main = common.endsWith("/.git") ? common.slice(0, -5) : common;
  const remotes = await exec("git", ["remote", "-v"], { cwd, on }).catch(() => null);
  return { root, main, name: repoName(main), slugs: remotesOf(remotes?.code === 0 ? remotes.stdout : "").map((r) => r.slug) };
}

// What a shell prompt would show of a checkout, which the sidebar shows beside its branch: how many files it has
// changed (untracked included), and how far its branch is from the upstream it tracks, as of the last fetch. null
// when it couldn't be asked (a machine that didn't answer): the caller then keeps what it last knew. A folder that
// isn't a checkout answers {} — nothing to show — so its entry doesn't outlive it. git-state.js has the script and
// the parse.
export async function gitState(root, on) {
  const r = await exec("sh", ["-c", GIT_STATE_SCRIPT], { cwd: root, on, timeout: 15_000 }).catch(() => null);
  if (!r) return null;
  if (r.code === 3) return {};
  return r.code === 0 ? parseGitState(r.stdout) : null;
}

// Where Herdr's own New worktree puts checkouts, on this computer or on `machine`: settings.json's
// worktrees.directory, default ~/.herdr/worktrees. The file and the home `~` means are that machine's own.
export async function worktreesRoot(machine) {
  const info = await hostInfo(machine);
  if (!info) throw new Error(`${machine} didn't answer.`);
  let directory = "~/.herdr/worktrees";
  try { directory = JSON.parse((await readTextFile(`${info.appHome}/settings.json`, machine ? { on: machine } : undefined)) ?? "{}")?.worktrees?.directory || directory; } catch {}
  return directory.trim().replace(/^~(?=\/|$)/, info.home).replace(/\/+$/, "");
}

// The setup command as a program to run in the new worktree, with the main checkout in $ROOT_WORKTREE_PATH: "env
// ROOT_WORKTREE_PATH=<main> sh -c '<setup>' …", or PowerShell on a Windows host. setup-argv.js builds it, and is
// plain JavaScript so node --test covers its quoting; `windows` is this computer's unless a job starts on a machine.
export const setupArgv = (main, setup, then = [], windows = windowsHost()) => buildSetupArgv(main, setup, then, windows);
