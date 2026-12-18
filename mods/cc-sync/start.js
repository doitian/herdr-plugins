// Starts work on a task in the background: the cc-start dialog posts a job in shared "cc.start.jobs" and closes, and
// this makes the checkout and opens the space, on this computer or on the machine the job names. The job carries the
// first message the dialog showed you; the dialog also asks for it while it is open ("cc.start.ask"), so that it can
// be read and edited before Start, and for a branch name a fast agent writes from the title ("cc.start.branch.ask"). The
// worktree's setup command runs in the new terminal, ahead of the agent, so its output is on screen.

import { exec, run, spaces, shared, setShared, appHome, notify, machines } from "herdr";
import { tilde, repoOf, remotesOf, worktreesRoot, setupArgv, windowsHost } from "./git.js";
import { windowsOn, hostSettings } from "./hosts.js";
import { copyText } from "./clipboard.js";
import { fullIssue as linearIssue } from "./linear.js";
import { fullIssue as jiraIssue } from "./jira.js";
import { fullIssue as githubIssue } from "./github.js";
import { composeMessage, commentsText, prSentence, ticketText } from "./message.js";
import { jobArgv } from "./agent-argv.js";
import { agentBranch, branchKey, keyLowercase, ownBranch } from "./branch-answer.js";

const JOBS = "cc.start.jobs";
// The dialog's ask for a branch name, and the answer it reads.
const BRANCH_ASK = "cc.start.branch.ask";
const BRANCH_ANSWER = "cc.start.branch";
// A job left in shared state this long waited for cc-sync to be mounted (another layout): the person has moved on.
const JOB_TTL = 60 * 60_000;
// An ask without the dialog's own deadline was meant to be answered within this long: a dialog that closed first
// leaves it behind.
const ASK_TTL = 60_000;
// A finished answer is kept this long, for the job of the dialog that asked: another dialog's answer can replace the
// shared one before that job looks for it.
const ANSWER_TTL = 10 * 60_000;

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

// The agent's first message: the whole issue, read now, in the format message.js writes, in every combination of Start's
// two checkboxes (`texts`: the PR sentence and the ticket, each in or out) and its `pr` sentence and `ticket` part, for
// the dialog to swap or edit. One read, and one ai.prompt run, makes them all. A failed read still starts, saying what's
// missing; the error is for the dialog to show, and "" when the read worked.
async function firstMessage(item, settings) {
  if (item.provider === "review") {
    const message = [`Review pull request ${item.identifier}: ${item.title}\n${item.url}`,
      `This checkout is on its branch. Read the description and the diff (gh pr view ${item.number}, gh pr diff ${item.number}), then review it for correctness, risks and missing tests. Report what you find here; don't push, comment or approve unless asked.`].join("\n\n");
    // A review asks for no PR and attaches no ticket: both texts are the same, and Start shows no checkbox for it.
    return { texts: [true, false].flatMap((ticket) => [true, false].map((pr) => ({ pr, ticket, text: message }))), ticket: "", error: "", pr: "" };
  }
  const sentence = prSentence(item);
  // An agent's prose from the issue is the message itself, not the ticket in tags: there is no part for Start to drop.
  const both = (full, written = "") => ({
    texts: [true, false].flatMap((ticket) => [true, false].map((pr) => ({ pr, ticket, text: composeMessage(item, full, written, { pr, ticket }) }))),
    ticket: written ? "" : ticketText(item, full), error: "", pr: sentence,
  });
  let full = null, error = "";
  try {
    full = settings.demo ? { description: item.description ?? "", comments: [] }
      : item.provider === "jira" ? await jiraIssue(settings.jira, item.identifier)
      : item.provider === "github" ? await githubIssue(item)
      : await linearIssue(settings.linear.apiKey, item.identifier);
  } catch (e) { error = String(e?.message ?? e).slice(0, 300); }
  if (!full) return { ...both(null), error };
  // With settings' ai.prompt naming an agent, that agent writes the message from the issue (cc-tasks' cc-task.mjs
  // prompt); if that fails, the issue goes as it is.
  const ai = settings.ai?.prompt;
  let written = "";
  if (ai?.agent && !settings.demo) {
    const said = commentsText(full.comments);
    const issue = [String(full.description ?? "").trim(), said && `Comments, oldest first:\n\n${said}`].filter(Boolean).join("\n\n");
    const r = await exec("node", [`${appHome()}/mods/cc-tasks/cc-task.mjs`, "prompt", JSON.stringify({ ai, title: `${item.identifier}: ${item.title}`, issue })], { timeout: 240_000 }).catch(() => null);
    try { written = r?.code === 0 ? JSON.parse(r.stdout.trim().split("\n").pop()).prompt : ""; } catch {}
  }
  return both(full, written);
}

// An answer's text as Start left its two checkboxes: the version with the PR sentence and the ticket, or without either.
// An answer that predates them carries no `texts`, and the issue is read afresh rather than sent with what it names.
const textOf = (answer, job) => (answer?.texts ?? [])
  .find((v) => v.pr === (job.pr !== false) && v.ticket === (job.ticket !== false))?.text ?? "";

// The branch name a fast agent writes from a task's title, checked into a name git takes: settings' `ai.branch` names
// the writer (a fast one unless you name another), the key goes in as a branch would carry it, and the answer comes back
// as `{ name }` — or as `{ name: "", error }` when the run failed or the answer can't be a branch of that task, so that
// the dialog keeps the name the item and settings make.
async function branchOf(item, settings) {
  const ai = settings.ai?.branch, lowercase = keyLowercase(item.identifier, settings.branch);
  const r = await exec("node", [`${appHome()}/mods/cc-tasks/cc-task.mjs`, "branch", JSON.stringify({ ai, key: branchKey(item, lowercase), title: item.title })], { timeout: 240_000 }).catch(() => null);
  let said = "";
  try { said = r?.code === 0 ? String(JSON.parse(r.stdout.trim().split("\n").pop()).branch ?? "") : ""; } catch {}
  const name = agentBranch(said, item, lowercase);
  return name ? { name, error: "" } : { name: "", error: (r?.stderr || "the answer was not a branch name").trim().split("\n")[0].slice(0, 200) };
}

// One job at a time: the person sees the space when it opens, not before.
export class StartJobs {
  constructor(spawn) { this.spawn = spawn; this.running = false; this.answered = ""; this.building = false; this.builds = new Map(); this.answers = new Map(); this.branchAnswered = ""; }

  // Call when shared state changes. `host` is cc-sync: its settings, and moveIssue for "Move to In Progress".
  check(cx, host) {
    this.draft(cx, host);
    this.branch(cx, host);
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
    this.spawn(cx, async (cx) => {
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

  // The message Start's dialog shows, so that you can edit it before Start: the dialog asks while it is open (shared
  // "cc.start.ask": {id, item, at, until}) and reads the answer ("cc.start.message": {id, texts, ticket, error, pr}).
  // The build is here because the tokens are, and because a dialog's own tasks stop when it closes.
  draft(cx, host) {
    const ask = shared("cc.start.ask");
    // One build at a time: an ask that a newer one replaced waits for this read to finish (its answer is dropped), and
    // the newer one is taken next, so the tracker and an AI prompt writer are never asked twice at once.
    if (!ask || this.answered === ask.id || this.building) return;
    this.answered = ask.id;
    // The dialog says how long it will wait for this (`until`, five minutes with an AI prompt writer): an ask past that
    // is one whose dialog closed, not one that queued behind a slow build.
    if (Date.now() > (ask.until ?? (ask.at ?? 0) + ASK_TTL)) return setShared("cc.start.ask", null);
    this.building = true;
    const build = (async () => {
      try { const m = await firstMessage(ask.item, host.settings); return { id: ask.id, texts: m.texts, ticket: m.ticket, error: m.error, pr: m.pr }; }
      catch (e) { return { id: ask.id, error: String(e?.message ?? e).slice(0, 300) }; }
    })();
    // Kept where a job can find it: Start before the answer arrives waits for this build instead of reading (and, with
    // an AI prompt writer, paying for) the issue a second time.
    this.builds.set(ask.id, build);
    this.spawn(cx, async (cx) => {
      try {
        const answer = await build;
        // A newer ask may have finished first: its answer is the one to keep, and this dialog isn't waiting for this one.
        if (this.answered === ask.id) {
          setShared("cc.start.message", answer);
          if (shared("cc.start.ask")?.id === ask.id) setShared("cc.start.ask", null);
        }
        // Another answer may replace it while the job that asked is still on its way: this one is kept for it, a while.
        this.answers.set(ask.id, { at: Date.now(), ...answer });
        for (const [id, kept] of this.answers) if (Date.now() - kept.at > ANSWER_TTL) this.answers.delete(id);
      } finally {
        if (this.builds.get(ask.id) === build) this.builds.delete(ask.id);
        this.building = false;
        cx.notify();
      }
    });
  }

  // The branch name a fast agent writes from the task's title, so that Start's field can show it while you read the
  // rest: the dialog asks as it opens (shared "cc.start.branch.ask": {id, item, at, until}) and reads the answer
  // ("cc.start.branch": {id, name, error}). This runs beside the issue's read, not behind it, and it publishes nothing
  // once the dialog has gone on without it — Next, or a name typed in the field, clears the ask, which is how a request
  // still queued here is skipped rather than paid for. `until` is how long the dialog waits for it. A name the item
  // carries itself is the tracker's own rule and no agent writes one over it, so no run is spent on it either.
  branch(cx, host) {
    const ask = shared(BRANCH_ASK);
    if (!ask || this.branchAnswered === ask.id) return;
    this.branchAnswered = ask.id;
    if (Date.now() > (ask.until ?? (ask.at ?? 0) + ASK_TTL)) return setShared(BRANCH_ASK, null);
    if (ownBranch(ask.item)) return setShared(BRANCH_ASK, null);
    this.spawn(cx, async (cx) => {
      // Gone on without it since this was queued (Next, a field edit, Cancel, Esc), or past the deadline: no run is
      // spent on an answer nobody waits for.
      if (shared(BRANCH_ASK)?.id !== ask.id || (ask.until && Date.now() > ask.until)) return cx.notify();
      const made = host.settings.demo ? { name: "", error: "" } : await branchOf(ask.item, host.settings);
      // Worth answering only while the ask is still the dialog's and before it gave up: an answer nobody waits for is
      // dropped here, so a late one never reaches the field.
      if (shared(BRANCH_ASK)?.id === ask.id && (!ask.until || Date.now() <= ask.until)) {
        setShared(BRANCH_ANSWER, { id: ask.id, ...made });
        setShared(BRANCH_ASK, null);
      }
      cx.notify();
    });
  }

  // The answer to the ask a job names: its build while that runs, the message it published, or the one still to come
  // while the ask waits in the queue behind another build. An answer already had comes first: a build that finishes
  // during the checkout publishes and clears the ask, so the answer can be there with no ask left to name it. Waiting
  // is all the deadline limits, and an ask it gives up on is dropped, so the fallback the job makes instead is never
  // doubled by the queued ask.
  async answerOf(id, cx) {
    const started = this.builds.get(id) ?? this.answers.get(id);
    if (started) return started;
    const answer = shared("cc.start.message");
    if (answer?.id === id) return answer;
    const ask = shared("cc.start.ask");
    if (ask?.id !== id) return null;
    const deadline = ask.until ?? Date.now() + ASK_TTL;
    while (Date.now() < deadline) {
      const build = this.builds.get(id) ?? this.answers.get(id);
      if (build) return build;
      const sent = shared("cc.start.message");
      if (sent?.id === id) return sent;
      if (shared("cc.start.ask")?.id !== id) return null;
      await cx.sleep(250);
    }
    if (shared("cc.start.ask")?.id === id) setShared("cc.start.ask", null);
    return null;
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
      }
    }
    // What the dialog showed, as you left it; a message you emptied has cc-sync read the issue when it starts. A dialog
    // still reading it, or waiting in the queue with its ask, hands that over by id (`askId`), so an early Start doesn't
    // read the issue — and run an AI prompt writer — a second time. `pr` and `ticket` are Start's checkboxes: the answer's
    // text is the one they pick.
    const answered = job.message?.trim() ? null : job.askId ? await this.answerOf(job.askId, cx) : null;
    const message = job.message?.trim() || textOf(answered, job) || textOf(await firstMessage(item, settings), job);
    let argv, copied = "";
    if (job.agent) {
      const agent = jobArgv(job, message);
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
