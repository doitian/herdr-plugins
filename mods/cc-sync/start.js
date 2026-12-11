// Starts work on a task in the background: the cc-start dialog posts a job in shared "cc.start.jobs" and closes, and
// this makes the checkout, reads the whole issue and opens the space, on this computer or on the machine the job names.
// It runs here because a dialog's own tasks stop when it closes. The worktree's setup command runs in the new terminal,
// ahead of the agent, so its output is on screen.

import { exec, run, spaces, shared, setShared, appHome, notify, machines } from "herdr";
import { SETUP_DONE, ok, tilde, repoOf, remotesOf, worktreesRoot, setupArgv, windowsHost } from "./git.js";
import { windowsOn, hostSettings } from "./hosts.js";
import { copyText } from "./clipboard.js";
import { fullIssue as linearIssue } from "./linear.js";
import { fullIssue as jiraIssue } from "./jira.js";
import { fullIssue as githubIssue } from "./github.js";

const JOBS = "cc.start.jobs";
// A job left in shared state this long waited for cc-sync to be mounted (another layout): the person has moved on.
const JOB_TTL = 60 * 60_000;
const SOURCE = { linear: "Linear", jira: "Jira", github: "GitHub" };

const jobs = () => shared(JOBS) ?? [];
// Slashes in the branch become dashes, as the shipped worktree mod names its folders.
const folderOf = (branch) => branch.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "branch";

// The branch's checkout: the one it already has anywhere, else a new one at path. A new branch starts from repoRoot's
// HEAD. Returns { path, created } or { error }. `on` is the machine it all happens on, null for this computer.
async function checkout(repoRoot, branch, path, on) {
  const git = (args) => exec("git", args, { cwd: repoRoot, on, timeout: 600_000 });
  const held = async () => (await git(["worktree", "list", "--porcelain"])).stdout.split(/\n\n+/).map((b) => b.split("\n"))
    .find((lines) => lines.includes(`branch refs/heads/${branch}`))?.[0].slice("worktree ".length);
  try {
    // A checkout whose folder was deleted still holds its branch until pruned.
    await git(["worktree", "prune"]);
    const there = await held();
    if (there) return { path: there, created: false };
    const exists = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])).code === 0;
    const r = await git(exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, "HEAD"]);
    return r.code === 0 ? { path, created: true } : { error: (r.stderr || r.stdout || "").trim() || "git worktree add failed." };
  } catch (error) { return { error: String(error?.message ?? error) }; }
}

// A PR's head as a local branch, so a review gets a checkout of it (forks included: GitHub keeps refs/pull/N/head
// in the PR's own repo, which may be another remote than origin). Fast-forward only: a local branch of that name with
// commits of its own, or one that is checked out, is left as it is and opened.
async function fetchPr(main, item, on) {
  const git = (args) => exec("git", args, { cwd: main, on, timeout: 120_000 });
  const remote = remotesOf((await git(["remote", "-v"])).stdout).find((r) => r.slug.toLowerCase() === item.repo.toLowerCase())?.name ?? "origin";
  const r = await git(["fetch", remote, `refs/pull/${item.number}/head:refs/heads/${item.branch}`]);
  if (r.code === 0 || (await git(["show-ref", "--verify", "--quiet", `refs/heads/${item.branch}`])).code === 0) return "";
  return (r.stderr || "").trim() || `Couldn't fetch PR #${item.number}.`;
}

// The agent's first message: the whole issue, read now. A failed read still starts, saying what's missing.
async function firstMessage(item, settings) {
  if (item.provider === "review") {
    return [`Review pull request ${item.identifier}: ${item.title}\n${item.url}`,
      `This checkout is on its branch. Read the description and the diff (gh pr view ${item.number}, gh pr diff ${item.number}), then review it for correctness, risks and missing tests. Report what you find here; don't push, comment or approve unless asked.`].join("\n\n");
  }
  const source = SOURCE[item.provider] ?? "the tracker";
  const head = `Work on ${item.identifier}: ${item.title}\n${item.url}`;
  const tail = `Keep notes on your plan, decisions and assumptions as you go. When done, open a PR ${item.provider === "github" ? `that closes #${item.number}` : `titled "${item.identifier}: …"`} and stop.`;
  let full = null;
  try {
    full = settings.demo ? { description: item.description ?? "", comments: [] }
      : item.provider === "jira" ? await jiraIssue(settings.jira, item.identifier)
      : item.provider === "github" ? await githubIssue(item)
      : await linearIssue(settings.linear.apiKey, item.identifier);
  } catch {}
  if (!full) {
    const start = (item.description ?? "").trim();
    return [head, `The full issue couldn't be loaded from ${source} when this started. Read it there first (description, comments, attachments); if you can't, stop and say so.`,
      start && `All that is copied here is the start of its description:\n\n${start}…`, tail].filter(Boolean).join("\n\n");
  }
  const said = full.comments.map((c) => `${c.author?.name || "Someone"}, ${String(c.createdAt).slice(0, 10)}:\n${String(c.body ?? "").trim()}`).join("\n\n");
  // With settings' ai.prompt naming an agent, that agent writes the message from the issue (cc-tasks' cc-task.mjs
  // prompt); if that fails, the issue goes as it is.
  const ai = settings.ai?.prompt;
  if (ai?.agent && !settings.demo) {
    const issue = [full.description.trim(), said && `Comments, oldest first:\n\n${said}`].filter(Boolean).join("\n\n");
    const r = await exec("node", [`${appHome()}/mods/cc-tasks/cc-task.mjs`, "prompt", JSON.stringify({ ai, title: `${item.identifier}: ${item.title}`, issue })], { timeout: 240_000 }).catch(() => null);
    let written = null;
    try { written = r?.code === 0 ? JSON.parse(r.stdout.trim().split("\n").pop()).prompt : null; } catch {}
    if (written) return [head, written, `This was written from the issue in ${source} when this started. Read the issue there yourself if you can, for its images, attachments and anything added since.`, tail].join("\n\n");
  }
  return [head, full.description.trim(), said && `Comments, oldest first:\n\n${said}`, full.partial && "Some comments may be missing here.",
    `The description and comments above were copied from ${source} when this started. Before planning, read the issue in ${source} yourself if you can, for its images, attachments and anything added since.`,
    tail].filter(Boolean).join("\n\n");
}

// An agent's command with its model and first message. Most take `--model <model>` and the message as an argument;
// Claude Code also its permission mode. OpenCode (2.4) takes the message as --prompt, and a model only in its
// minimal interface, `opencode mini`.
function agentArgv({ key, run }, { mode, model, message }) {
  if (key === "opencode") return [...run, ...(model ? ["mini", "--model", model] : []), "--prompt", message];
  return [...run, ...(key === "claude" && mode ? ["--permission-mode", mode] : []), ...(model ? ["--model", model] : []), message];
}

// One job at a time: the person sees the space when it opens, not before.
export class StartJobs {
  constructor() { this.running = false; }

  // Call often (every few seconds). `host` is cc-sync: its settings, and moveIssue for "Move to In Progress".
  check(cx, host) {
    if (this.running) return;
    const stale = jobs().filter((j) => Date.now() - (j.at ?? 0) > JOB_TTL);
    if (stale.length) {
      const ids = new Set(stale.map((j) => j.id));
      setShared(JOBS, jobs().filter((j) => !ids.has(j.id)));
      for (const j of stale) notify({ title: `${j.item.identifier} wasn't started`, body: "It waited too long; Start it again", level: "error", timeout: 20_000 });
      return;
    }
    const job = jobs()[0];
    if (!job) return;
    this.running = true;
    cx.spawn(async (cx) => {
      let error = "";
      try { error = await this.run(job, cx, host); }
      catch (e) { error = String(e?.message ?? e); }
      if (error) notify({ title: `${job.item.identifier} didn't start`, body: error.split("\n").filter(Boolean).slice(0, 2).join(" "), level: "error", timeout: 20_000 });
      this.running = false;
      // Taken off the queue only now: a copy that went away mid-job leaves it for the next one.
      setShared(JOBS, jobs().filter((j) => j.id !== job.id));
      cx.notify();
    });
  }

  // Returns an error or "".
  async run(job, cx, host) {
    const { item } = job, settings = host.settings, on = job.machine ?? null;
    if (on && !machines().some((m) => m.name === on && m.layout === "ready")) return `${on} can't be reached now.`;
    const repo = await repoOf(job.repoRoot, on);
    if (!repo) return on ? `${on} didn't answer, or ${job.repoRoot} isn't a git repo there.` : `${tilde(job.repoRoot)} isn't a git repo.`;
    let folder = repo.root, setup = "";
    if (job.where === "worktree") {
      // How that machine sets its worktrees up, read before anything is made there: a settings file that can't be
      // read is an error now, not after a checkout.
      const own = on ? await hostSettings(on) : null;
      if (item.provider === "review") { const failed = await fetchPr(repo.main, item, on); if (failed) return failed; }
      const co = await checkout(repo.root, job.branch, `${await worktreesRoot(on)}/${repo.name}/${folderOf(job.branch)}`, on);
      if (co.error) return co.error;
      folder = co.path;
      if (co.created) {
        // A machine's own settings say how its worktrees are set up (Start's dialog shows the same command).
        setup = String((own ?? settings).worktree.setup ?? "").trim();
        const gitDir = (await exec("git", ["rev-parse", "--absolute-git-dir"], { cwd: folder, on }).catch(() => null))?.stdout.trim();
        if (gitDir) await ok("node", ["-e", "require('fs').closeSync(require('fs').openSync(process.argv[1], 'a'))", `${gitDir}/${SETUP_DONE}`], { on });
      }
    }
    const message = [await firstMessage(item, settings), job.extra].filter(Boolean).join("\n\n");
    let argv, copied = "";
    if (job.agent) {
      const agent = agentArgv(job.agent, { mode: job.mode, model: job.model, message });
      argv = setup ? setupArgv(repo.main, setup, agent, on ? await windowsOn(on) : windowsHost()) : agent;
    } else {
      // A shell gets no first message: the prompt goes to the clipboard of the machine the shell opens on.
      copied = await copyText(message, on);
      if (setup) argv = setupArgv(repo.main, setup, [], on ? await windowsOn(on) : windowsHost());
    }
    // focus false: the person may be typing somewhere else by now. The toast goes there.
    const before = new Set(spaces().map((s) => s.id));
    const space = job.where === "tab" && spaces().find((s) => s.id === job.space);
    if (space) run("tab.new", { space: space.id, name: job.name, folder, argv, focus: false });
    else run("space.new", { folder, tab: job.name, argv, focus: false, ...(on ? { machine: on } : {}) });
    if (job.move) host.moveIssue(cx, item);
    let made = space || null;
    for (let i = 0; i < 20 && !made; i++) {
      await cx.sleep(50);
      made = spaces().find((s) => !before.has(s.id) && s.folder === folder);
    }
    notify({ title: `${item.identifier} is ready`, body: `${on ? `${on}:${folder}` : tilde(folder)}${job.agent ? "" : copied ? `; ${copied}` : ", the prompt is on the clipboard"}`,
      level: "success", timeout: 10_000, action: made ? { name: "space.select", args: { id: made.id } } : undefined });
    return "";
  }
}
