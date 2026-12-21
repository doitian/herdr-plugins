export const CLEANUP_LABELS = ["Delete worktree", "Delete local branch", "Delete remote branch"];

export function stepCleanupOption(options, at, by) {
  const length = options?.length ?? 0;
  for (let i = 0; i < length; i++) {
    at = at < 0 ? (by > 0 ? 0 : length - 1) : (at + by + length) % length;
    if (options[at]) return at;
  }
  return -1;
}

const BRANCH_PREFIX = "refs/heads/";

export async function cleanupOptions(exec, { cwd, machine }) {
  if (!cwd) return [];
  const git = (args) => exec("git", args, { cwd, on: machine });
  const repo = await git(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"]);
  if (repo.code !== 0) return [];
  const [root, gitDir, common, extra] = repo.stdout.replace(/\r?\n$/, "").split(/\r?\n/);
  if (!root || !gitDir || !common || extra !== undefined) return [];

  const option = (target, ...args) => ({ target, cwd: common, machine, args: [`--git-dir=${common}`, ...args] });
  const options = [gitDir !== common ? option(root, "worktree", "remove", "--", root) : null];
  const head = await git(["symbolic-ref", "--quiet", "HEAD"]);
  const ref = head.stdout.trim();
  if (head.code !== 0 || !ref.startsWith(BRANCH_PREFIX)) return options;
  const refs = await git(["for-each-ref", "--format=%(refname)%09%(upstream:remotename)%09%(upstream:remoteref)", "--", ref]);
  const fields = refs.code === 0 && refs.stdout.split(/\r?\n/).map((line) => line.split("\t")).find(([name]) => name === ref);
  if (!fields) return options;

  const branch = ref.slice(BRANCH_PREFIX.length);
  options[1] = option(branch, "branch", "-d", "--", branch);
  const [, remote, upstream] = fields;
  if (remote && remote !== "." && upstream?.startsWith(BRANCH_PREFIX)) {
    options[2] = option(`${remote}/${upstream.slice(BRANCH_PREFIX.length)}`, "push", "--delete", "--", remote, upstream);
  }
  return options;
}

export async function closeAndClean(target, options, { closePane, isClosed, sleep, exec }) {
  closePane(target.pane);
  // The app command queues the close. Both the pane and the live core terminal must be gone before touching Git.
  for (let i = 0; !isClosed(target); i++) {
    if (i === 100) throw new Error(`Could not confirm that ${target.terminal} closed. No cleanup ran.`);
    await sleep(100);
  }

  const failures = [];
  for (const [i, option] of options.entries()) {
    if (!option) continue;
    try {
      const result = await exec("git", option.args, { cwd: option.cwd, on: option.machine });
      if (result.code !== 0) throw new Error(result.stderr.trim() || `Git exited with code ${result.code}`);
    } catch (error) {
      failures.push(`${CLEANUP_LABELS[i]} (${option.target}): ${error.message ?? error}`);
    }
  }
  return failures;
}
