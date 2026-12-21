import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupOptions, closeAndClean, stepCleanupOption } from "../mods/cc-picker/close-terminal.js";

function fixture(t) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "picker-close-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const main = join(dir, "main"), worktree = join(dir, "linked checkout"), remote = join(dir, "remote.git");
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, encoding: "utf8", stdio: "pipe" });
  git(dir, "init", "-q", "-b", "main", main);
  git(main, "commit", "-qm", "Initial", "--allow-empty");
  git(dir, "init", "-q", "--bare", remote);
  git(main, "remote", "add", "publish", remote);
  git(main, "worktree", "add", "-qb", "feature/local", worktree);
  git(worktree, "push", "-qu", "publish", "HEAD:refs/heads/feature/published");
  git(worktree, "push", "-q", "publish", "HEAD:refs/heads/feature/local");
  const exec = async (_program, args, { cwd, on }) => {
    assert.equal(on, "builder");
    try { return { code: 0, stdout: git(cwd, ...args), stderr: "" }; }
    catch (error) { return { code: error.status, stdout: error.stdout, stderr: error.stderr }; }
  };
  return { git, exec, main, remote, worktree, target: { cwd: worktree, machine: "builder", pane: "builder/p2", terminal: "builder/t2" } };
}

test("cleanup waits for the selected terminal, removes the linked checkout, then deletes the exact branches", async (t) => {
  const { git, exec, main, remote, worktree, target } = fixture(t);
  const options = await cleanupOptions(exec, target);
  let closed = false;
  const events = [];
  const phase = closeAndClean(target, options, {
    closePane: (pane) => events.push(pane),
    isClosed: () => closed,
    sleep: () => new Promise((resolve) => { events.push(resolve); }),
    exec,
  });
  assert.equal(events[0], "builder/p2");
  assert.equal(existsSync(worktree), true);
  assert.match(git(main, "branch", "--list", "feature/local"), /feature\/local/);
  assert.match(git(remote, "branch", "--list", "feature/published"), /feature\/published/);
  closed = true;
  events[1]();
  assert.deepEqual(await phase, []);
  assert.equal(existsSync(worktree), false);
  assert.equal(git(main, "branch", "--list", "feature/local"), "");
  assert.equal(git(remote, "branch", "--list", "feature/published"), "");
  assert.match(git(remote, "branch", "--list", "feature/local"), /feature\/local/);
});

test("a dirty worktree is kept and an unselected remote branch is not deleted", async (t) => {
  const { git, exec, main, remote, worktree, target } = fixture(t);
  writeFileSync(join(worktree, "notes"), "uncommitted work");
  const [remove, local] = await cleanupOptions(exec, target);
  const failures = await closeAndClean(target, [remove, local], { closePane() {}, isClosed: () => true, exec });
  assert.match(failures[0], /Delete worktree.*untracked/s);
  assert.match(failures[1], /Delete local branch.*(checked out|used by worktree)/s);
  assert.equal(existsSync(join(worktree, "notes")), true);
  assert.match(git(main, "branch", "--list", "feature/local"), /feature\/local/);
  assert.match(git(remote, "branch", "--list", "feature/published"), /feature\/published/);
});

test("only applicable Git targets are offered", async (t) => {
  const { git, exec, main, remote, worktree, target } = fixture(t);
  assert.deepEqual(await cleanupOptions(exec, { ...target, cwd: remote }), []);
  const [removeMain, local, upstream] = await cleanupOptions(exec, { ...target, cwd: main });
  assert.equal(removeMain, null);
  assert.equal(local.target, "main");
  assert.equal(upstream, undefined);
  git(worktree, "checkout", "--detach", "-q");
  const [remove, detachedBranch, detachedUpstream] = await cleanupOptions(exec, target);
  assert.equal(realpathSync.native(remove.target), worktree);
  assert.equal(detachedBranch, undefined);
  assert.equal(detachedUpstream, undefined);
});

test("keyboard navigation skips unavailable cleanup options and wraps in both directions", () => {
  const options = [{ target: "worktree" }, null, { target: "upstream" }];
  assert.equal(stepCleanupOption(options, -1, 1), 0);
  assert.equal(stepCleanupOption(options, 0, 1), 2);
  assert.equal(stepCleanupOption(options, 2, 1), 0);
  assert.equal(stepCleanupOption(options, 0, -1), 2);
  assert.equal(stepCleanupOption(options, 2, -1), 0);
  assert.equal(stepCleanupOption([null, options[2]], -1, 1), 1);
  assert.equal(stepCleanupOption([], -1, 1), -1);
});

test("unconfirmed closure never runs cleanup, and no selected actions means no Git writes", async () => {
  const target = { pane: "p2", terminal: "t2" };
  const noGit = async () => assert.fail("must not run Git");
  const args = { closePane() {}, isClosed: () => false, sleep: async () => {}, exec: noGit };
  await assert.rejects(closeAndClean(target, [{ target: "the worktree" }], args), /No cleanup ran/);
  assert.deepEqual(await closeAndClean(target, [], { ...args, isClosed: () => true }), []);
});
