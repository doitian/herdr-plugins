// Start work on a task: pick the host, the repo, the agent and its model, and cc-sync does the rest in the background
// (a worktree on the task's branch, its setup, the whole issue as the agent's first message). props: { item, overlay }
// The first message is shown in step 2 as cc-sync builds it — the issue read just now, in Linear's prompt format — so
// that you can edit it before Start: the job carries what you leave in the box. The branch name is a field in step 1,
// which a fast agent's answer fills while you read the rest.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { spaces, panes, props, theme, knownAgents, closeOverlay, shared, setShared, home, appHome, notify, readTextFile, writeTextFile, machines, settings } from "herdr";
import { addPr, addTicket, dropPr, dropTicket, hasPr, hasTicket } from "./parts.js";
import { branchAnswer, branchEdited, branchName, branchProblem, keyLowercase, ownBranch, typedName } from "./branch.js";
import { agentPlan, startAgent } from "./agents.js";
import { effortLevels } from "./effort.js";
import { modelSelection } from "./model.js";
import { destinationRepo, effectiveRepo } from "./repos.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-start", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const SHELL = { key: "shell", name: "Shell", run: null };
// The agents Start starts from before a host answers, and what it shows for a host with no agent of its own.
const FIRST_AGENTS = [{ key: "claude", name: "Claude Code", run: ["claude"] }, SHELL];
// The models to offer when settings name none: Claude Code's aliases for its latest ones.
const MODELS = { claude: ["fable", "opus", "sonnet", "haiku"] };
const SOURCE = { linear: "Linear", jira: "Jira", github: "GitHub", review: "GitHub" };
// The branch name a fast agent writes, asked for as the dialog opens and read here.
const BRANCH_ASK = "cc.start.branch.ask";
const BRANCH_ANSWER = "cc.start.branch";

// How long an ask waits for its answer: a minute, or five when settings name a writer, which takes its time. The dialog
// says so in the ask (`until`), so cc-sync keeps one that queued behind a slow build instead of taking it for a dialog
// that closed.
const askWait = (writer) => (writer ? 300_000 : 60_000);

const tilde = (p) => p.replace(home(), "~");
const shortTitle = (s) => s.split(/\s+/).reduce((acc, w) => (acc.length + w.length < 26 ? `${acc} ${w}`.trim() : acc), "");
const label = (item) => (item.repo ? `${item.repo.split("/").pop()}#${item.number}` : item.identifier);
const saved = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };

// install.mjs gives the new-tab menu's apps (Lazygit, Neovim, ...) programs.json entries too, so they count as
// "installed agents"; what starts work on a task leaves them out, as it does a program retired from the menus.
async function menuApps() {
  try { return new Set(JSON.parse((await readTextFile(`${appHome()}/command-center-programs.json`)) ?? "{}").apps ?? []); }
  catch { return new Set(); }
}

// A GitHub issue or PR names its repo. Otherwise the repo whose name appears in the issue's project or title
// (inbound-se for "… Inbound SE"); longest wins.
function suggest(item, repos) {
  if (item.repo) return repos.find((r) => (r.slugs ?? []).some((slug) => slug.toLowerCase() === item.repo.toLowerCase())) ?? null;
  const text = ` ${`${item.project ?? ""} ${item.title}`.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return repos.filter((r) => r.name.length >= 4 && text.includes(` ${r.name.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `))
    .sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

// The repos Start can pick, on this computer and on each machine Herdr reaches: the repos open as spaces (the shown
// one's first), then every repo cc-sync found under the folders (a remote's own settings'). A repo is its main
// checkout, whichever of its worktrees is open: a new worktree's branch starts from the main checkout's HEAD.
function repoList() {
  const known = shared("cc.repos") ?? {}, byMain = new Map(), key = (machine, root) => `${machine ?? ""}:${root}`;
  for (const s of [...spaces()].sort((a, b) => Number(b.active) - Number(a.active))) {
    const tabs = new Set(s.tabs.map((t) => t.id));
    for (const p of panes()) {
      const repo = tabs.has(p.tab) && p.cwd ? known.byCwd?.[`${s.machine ? `${s.machine}:` : ""}${p.cwd}`] : null;
      if (!repo) continue;
      const at = key(s.machine, repo.main);
      const entry = byMain.get(at) ?? { root: repo.main, name: repo.name, slugs: repo.slugs, machine: s.machine ?? null, open: true, space: null };
      // "New tab in the repo" goes to the space that is on the main checkout itself.
      if (repo.root === repo.main) entry.space ??= s.id;
      byMain.set(at, entry);
    }
  }
  for (const r of known.list ?? []) {
    const at = key(r.machine, r.root);
    if (!byMain.has(at)) byMain.set(at, { root: r.root, name: r.name, slugs: r.slugs, machine: r.machine ?? null, open: false, space: null });
  }
  return [...byMain.values()];
}

export default class Start extends View {
  init(_props, cx) {
    const item = props()?.item;
    if (!item) return;
    const last = saved("last", {});
    this.where = "worktree";
    this.step = 1;
    // The agents this computer starts from, and the one the dialog starts on: the one it started on last, unless that
    // program retired from the menus, which starts it on the first agent here (agents.js).
    this.agents = [...FIRST_AGENTS];
    this.agent = startAgent(last.agent, this.agents[0].key);
    // Start where you are: the space you are in, else the host you started on last.
    const active = spaces().find((s) => s.active);
    this.host = active ? active.machine ?? "" : typeof last.host === "string" ? last.host : "";
    this.models = saved("models", {});
    this.modelDrafts = Object.create(null);
    // A Linear or Jira issue that isn't started yet moves to In Progress when the work starts; GitHub has no such move.
    this.move = (item.provider === "linear" || item.provider === "jira") && item.stateType !== "started";
    this.repo = null;
    // Where Next sent the work: the repo that was highlighted then, as { machine, root }. Step 2 starts there, even if
    // the scan lists other repos in between; a list that no longer has it sends you back.
    this.destination = null;
    this.query = "";
    this.filter = InputState.new({ placeholder: "Filter repos" });
    this.filter.on("change", (_e, cx) => { this.query = this.filter.value().trim().toLowerCase(); cx.notify(); });
    this.model = InputState.new({ placeholder: "the agent's default", value: this.models[this.agent] ?? "" });
    this.model.on("change", (_e, cx) => cx.notify());
    // The branch Start makes, in a field of its own: it follows the item and settings while it still holds the name it
    // was given, and a name you type in it is the branch. An emptied field leaves it to them again. A fast agent's answer
    // goes in while the field still holds that name (see askBranch).
    this.branch = InputState.new({ placeholder: "the branch to make", value: branchName(item, keyLowercase(item.identifier, shared("cc.settings")?.branch)) ?? "" });
    this.branchDraft = this.branch.value();
    // The ask for the agent's branch name while this dialog waits for it ({ id, at, until, item }), else null: going on
    // without the answer, or any change to the field, sets it back to null, which is what ignores a late answer.
    this.branchAsk = null;
    this.branchStatus = null;
    // Any change of the field is the person's, an emptied one included, and the answer is nobody's from then on: it is the
    // name it was given that the answer may replace, not what sits there after an edit.
    this.branch.on("change", (_e, cx) => { if (branchEdited(this.branch.value(), this.branchDraft)) this.dropBranchAsk(); cx.notify(); });
    // No `rows`: the 240 px box below is its height, and a rows count on top of that leaves the message's last line
    // out of reach when the box is scrolled to the end.
    this.message = TextareaState.new({ placeholder: "Reading the issue…" });
    // The box is the message, so a checkbox with text in the box follows the text: the parts it carries are the last
    // thing the box said, which is what an emptied box leaves them. Until there is an answer, and while the box is
    // empty, both are checked, as they are whenever the dialog opens.
    this.message.on("change", (_e, cx) => {
      if (this.message.value().trim()) {
        this.wantPr = this.prOn();
        this.wantTicket = this.ticketOn();
      }
      cx.notify();
    });
    this.pr = ""; // the PR sentence, once cc-sync's answer names it
    this.wantPr = true;
    // The issue itself in the box: the line on where it was read from, then the tags (or the prose an agent wrote).
    // `ticket` is that text, so a box you edited gets it added or dropped.
    this.ticket = "";
    this.wantTicket = true;
    this.texts = []; // the answer's message for each pair of checkboxes, so an untouched box shows the right one
    // Whether the box holds cc-sync's answer yet: "asking", "done" or "failed" (Start reads the issue itself then).
    this.messageState = "asking";
    this.messageError = "";
    this.reqId = "";
    this.drafted = ""; // the text the last answer wrote, so what you typed is told apart
    // Scrolling needs a height and the content-sized box never scrolls, so the fields measure themselves: laid out to
    // their content at first (a short step keeps the dialog small), and once they fill the room the window leaves they
    // take exactly that and scroll. They measure when their box is laid out or changes size (fit()).
    this.fields = ScrollHandle.new();
    this.fieldsFit = true;
    this.handle = cx.focus_handle();
    this.asked = 0;
    spawn(cx, async (cx) => {
      setShared("cc.repos.scan", Date.now());
      await this.loadAgents(this.host);
      cx.notify();
    });
    this.askBranch(cx);
  }

  fit(cx) {
    if (!this.fieldsFit) return;
    const measured = Math.round(this.fields.content_size().height);
    if (measured < 1 || measured < this.cap() - 1) return;
    this.fieldsFit = false;
    cx.notify();
  }

  // The tallest the fields may be: Herdr stops a dialog 8% short of the window's top and bottom, and the title and
  // the buttons around them take about 180 px. Viewport sizes are at zoom 1.
  cap() {
    const room = window.viewport_size().height / (Number(settings()?.zoom) || 1);
    return Math.max(80, Math.round(room * 0.84) - 180);
  }

  // The agents installed on the host the work starts on: knownAgents asks that machine's own shell, and what it says
  // decides the seg and which agent is picked (agents.js). A machine that didn't answer, or has none installed, leaves
  // this computer's list; one that has programs installed but no agent Start starts has the shell alone. Only the latest
  // ask counts, so an answer for a host that is no longer picked is dropped.
  async loadAgents(host) {
    const mine = ++this.asked;
    const menu = await menuApps();
    const answer = await knownAgents(host ? { on: host } : undefined).catch(() => null);
    if (mine !== this.asked) return;
    const plan = agentPlan({ reported: answer, menuApps: menu, shell: SHELL, remembered: this.agent });
    if (!plan) {
      if (host) await this.loadAgents("");
      return;
    }
    this.agents = plan.agents;
    if (plan.key !== this.agent) this.pick(plan.key);
  }

  pick(agent) {
    if (agent === this.agent) return;
    this.modelDrafts[this.agent] = this.model.value();
    this.agent = agent;
    this.model.set_value(this.modelDrafts[agent] ?? this.models[agent] ?? "");
  }

  // The message is built where the tokens are (cc-sync): the dialog asks for it when step 2 opens and polls for the
  // answer, since a dialog's own tasks run only while it is open. One ask, and one more after a read that failed; none
  // once you have edited the box: your words are the message then. A read that fails, or an agent settings' ai.prompt
  // names that takes its time, leaves the box as it is and Start leaves cc-sync to read the issue when it starts.
  // The answer carries the message for every pair of checkboxes, and the ticket part on its own, for editing.
  ask(cx) {
    const asked = this.reqId && this.messageState !== "failed";
    if (asked || !this.untouched()) return;
    // What the last draft wrote goes (your own words stay, above), so a Start before this answer arrives leaves cc-sync to
    // read the issue rather than sending the text of a read that failed.
    if (this.drafted) {
      this.message.set_value("");
      this.drafted = "";
    }
    const item = props().item, wait = askWait(shared("cc.settings")?.ai?.prompt?.agent);
    const id = `${Date.now()}-${item.identifier}`;
    this.reqId = id;
    this.messageState = "asking";
    // `until`: how long this dialog waits for it, so that cc-sync keeps an ask that queued behind a slow build.
    setShared("cc.start.ask", { id, at: Date.now(), until: Date.now() + wait, item });
    spawn(cx, async (cx) => {
      for (let waited = 0; waited < wait; waited += 250) {
        // A request that was replaced has its own answer to show.
        if (this.reqId !== id) return;
        const answer = shared("cc.start.message");
        if (answer?.id === id) {
          // An answer with a fallback message shows it, but counts as a failed read: going back asks again.
          this.messageState = !answer.error && answer.texts?.length ? "done" : "failed";
          this.messageError = answer.error ?? "";
          this.pr = answer.pr ?? "";
          this.ticket = answer.ticket ?? "";
          this.texts = answer.texts ?? [];
          // Anything typed while the issue was being read stays: it is the message now.
          if (answer.texts?.length && this.untouched()) {
            const said = this.version(this.wantPr, this.wantTicket);
            this.message.set_value(said);
            this.drafted = said;
          }
          return cx.notify();
        }
        await cx.sleep(250);
      }
      if (this.reqId !== id) return;
      this.messageState = "failed";
      cx.notify();
    });
  }

  // Whether the box still holds what the last answer wrote.
  untouched() {
    return this.message.value().trim() === this.drafted.trim();
  }

  // The answer's message for a pair of checkboxes, as cc-sync composed it.
  version(pr, ticket) {
    return this.texts.find((v) => v.pr === pr && v.ticket === ticket)?.text ?? "";
  }

  // What each checkbox shows: while the box has text and the answer names the part, the text says (the PR sentence filled
  // in, the tags edited), and an empty or unread box leaves it to the checkbox itself.
  prOn() {
    const text = this.message.value();
    return this.pr && text.trim() ? hasPr(text) : this.wantPr;
  }

  ticketOn() {
    const text = this.message.value();
    return this.ticket && text.trim() ? hasTicket(text) : this.wantTicket;
  }

  // A checkbox flips from what it shows, so that a click always changes the box: `flip` swaps or edits from there.
  togglePr() {
    const on = !this.prOn();
    this.wantPr = on;
    this.flip(this.pr, on, addPr, dropPr);
  }

  toggleTicket() {
    const on = !this.ticketOn();
    this.wantTicket = on;
    this.flip(this.ticket, on, addTicket, dropTicket);
  }

  // A part of the message in or out, its checkbox just flipped to `on`. The box is the message, so this changes its
  // text: an untouched box swaps the answer's texts, so it stays the answer's (a later ask may still refill it, and a
  // Start still names its ask), while a text you wrote gets the part added or dropped and is your own from then on. An
  // empty or unread box has nothing to change yet: the job carries the checkboxes for it.
  flip(part, on, add, drop) {
    const text = this.message.value();
    if (!part || !text.trim()) return;
    const said = this.version(this.wantPr, this.wantTicket);
    if (this.untouched() && said && said !== text) {
      this.message.set_value(said);
      this.drafted = said;
      return;
    }
    this.message.set_value(on ? add(text, part) : drop(text, part));
  }

  // What the box holds, said under it.
  messageNote(item) {
    const what = item.provider === "review" ? "pull request" : "issue";
    if (this.messageState === "asking") return `Reading the ${what}…`;
    if (this.messageError) return `Couldn't read the ${what}: ${this.messageError}`;
    if (this.messageState === "failed") return `Couldn't read the ${what} here; Start reads it again.`;
    return this.agent === "shell" ? "Copied to the clipboard when the shell opens; edit it as you like." : "The message as the agent gets it; edit it as you like.";
  }

  // Whether the item's key comes out in lower case: settings' `branch`, whose `overrides` hold a rule per ticket prefix
  // ("SC": { "lowercase": false }). Nothing is read here: cc-sync publishes the settings as it reads them.
  keyCase() {
    return keyLowercase(props()?.item?.identifier, shared("cc.settings")?.branch);
  }

  // Whether the dialog shows the branch field: a worktree of a task that isn't a review, whose branch is the PR's.
  branchField(item) {
    return this.where === "worktree" && Boolean(item) && item.provider !== "review";
  }

  // A fast agent writes the branch name from the title, so that the field may show it while you read the rest: asked
  // once, as the dialog opens (shared "cc.start.branch.ask", answered in "cc.start.branch"), and read here, since a
  // dialog's own tasks run only while it is open. Nothing waits for it — the field keeps the name the item and settings
  // give it until an answer arrives — and branchAnswer says whether this answer is still the field's to take. Back asks
  // again for nothing: Next abandoned the answer for good. A name the item carries itself (a review's PR branch, a
  // Linear issue's own branch name) is nobody's to write, so no agent is asked for it at all.
  askBranch(cx) {
    const item = props()?.item;
    if (this.branchAsk || !this.branchField(item) || ownBranch(item)) return;
    const wait = askWait(shared("cc.settings")?.ai?.branch?.agent);
    const ask = { id: `${Date.now()}-${item.identifier}`, at: Date.now(), until: Date.now() + wait, item };
    this.branchAsk = ask;
    this.branchStatus = "running";
    setShared(BRANCH_ASK, ask);
    spawn(cx, async (cx) => {
      let name = "";
      for (;;) {
        // Gone on without it: the answer is nobody's now.
        if (this.branchAsk !== ask) return;
        const answer = shared(BRANCH_ANSWER);
        if (answer?.id === ask.id) {
          name = branchAnswer({ answer, ask, item: props()?.item, field: this.branch.value(), draft: this.branchDraft, step: this.step, lowercase: this.keyCase() });
          break;
        }
        const left = ask.until - Date.now();
        if (left <= 0) break;
        await cx.sleep(Math.min(left, 250));
      }
      this.branchStatus = name ? "done" : "failed";
      this.dropBranchAsk();
      // The field's own name from then on, not the derived one: a later settings read doesn't replace it.
      if (name) this.branch.set_value(name);
      cx.notify();
    });
  }

  // The ask goes, so that cc-sync skips one still queued behind the issue's read, and an answer that arrives for it after
  // this is nobody's: the field keeps what it has.
  dropBranchAsk() {
    const ask = this.branchAsk;
    this.branchAsk = null;
    if (this.branchStatus === "running") this.branchStatus = null;
    if (ask && shared(BRANCH_ASK)?.id === ask.id) setShared(BRANCH_ASK, null);
  }

  // The branch this dialog names: the field's own name — one you typed, or the one an agent wrote in it — else the one
  // the item and settings make (an emptied field included).
  branchNow() {
    return typedName(this.branch.value(), this.branchDraft) || branchName(props()?.item, this.keyCase()) || "";
  }

  // The field takes the name the item and settings give it: only called while it still holds the name it was given (see
  // render), so a name you typed stays.
  followBranch(cx) {
    const next = branchName(props()?.item, this.keyCase()) ?? "";
    // The draft first: the field's change is not a name typed in it.
    this.branchDraft = next;
    this.branch.set_value(next);
    cx.notify();
  }

  start(repo) {
    const item = props().item, key = `${item.provider}:${item.identifier}`;
    // A tab carries no branch of its own; a worktree that of the field. A name you typed is checked here too, since the
    // field can change after Next and a name git refuses would come back after the dialog went.
    const typed = this.where === "worktree" ? typedName(this.branch.value(), this.branchDraft) : "";
    const problem = typed ? branchProblem(typed) : "";
    if (problem) return notify({ title: problem, level: "error", timeout: 5000 });
    const branch = this.where === "worktree" ? this.branchNow() : branchName(item);
    closeOverlay(props().overlay);
    const jobs = shared("cc.start.jobs") ?? [];
    if (jobs.some((j) => `${j.item.provider}:${j.item.identifier}` === key))
      return notify({ title: `${label(item)} is already on its way`, level: "info", timeout: 4000 });
    const agent = this.agents.find((a) => a.key === this.agent);
    const selection = modelSelection(this.agent, this.model.value());
    // Remember models, not effort. An effort-only draft uses the default for this launch without replacing a saved model.
    for (const [key, draft] of Object.entries(this.modelDrafts)) {
      if (key === this.agent) continue;
      const { model, effortPick } = modelSelection(key, draft);
      if (model || !effortPick) this.models[key] = model;
    }
    if (selection.model || !selection.effortPick) this.models[this.agent] = selection.model;
    localStorage.setItem("last", JSON.stringify({ agent: this.agent, host: repo.machine ?? "" }));
    localStorage.setItem("models", JSON.stringify(this.models));
    setShared("cc.start.jobs", [...jobs, { id: `${Date.now()}-${key}`, at: Date.now(), item, where: this.where, machine: repo.machine ?? null, repoRoot: repo.root, space: repo.space ?? null,
      branch, name: `${label(item)} ${shortTitle(item.title)}`, agent: agent?.run ? { key: agent.key, run: agent.run } : null, ...selection, message: this.message.value().trim(),
      // What the message carries: cc-sync composes it that way when the box has none to send.
      pr: this.wantPr, ticket: this.wantTicket,
      // The ask only while it is still being read, and the box is as it left it: a box you emptied, or a draft of the
      // other destination, must not come back from the answer it already got.
      askId: this.messageState === "asking" && this.untouched() ? this.reqId : "", move: this.move }]);
    const host = repo.machine ? ` on ${repo.machine}` : "";
    notify({ title: `Starting ${label(item)}`, body: this.where === "worktree" ? `A worktree of ${repo.name} on ${branch}${host}` : `A tab in ${repo.name}${host}`, level: "info", timeout: 5000 });
  }

  // Next goes on only with a repo to start in: the filter can leave none shown, and a host can have none yet.
  noRepo() {
    const filtered = Boolean(this.query);
    notify({ title: filtered ? "The filter leaves no repo to start in" : "There is no repo to start in yet", level: "error", timeout: 5000,
      body: filtered ? "Clear the filter, or pick another host." : "Wait for the scan, or pick another host." });
  }

  // Step 2 starts in the repo Next highlighted: taking the fallback again there would move the work when the scan
  // publishes another repo, so the way on is back to step 1 rather than somewhere else.
  noDestination() {
    notify({ title: "That repo is gone from the list", body: "Go Back and pick it again.", level: "error", timeout: 5000 });
  }

  render(cx) {
    const t = theme();
    const item = props()?.item;
    if (!item) return div();
    const all = repoList();
    // The machines Herdr reaches, this computer first: a worktree can be made and an agent started on any of them.
    const hosts = ["", ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name)];
    const host = hosts.includes(this.host) ? this.host : "";
    const repos = all.filter((r) => (r.machine ?? "") === host), suggested = suggest(item, repos);
    const shown = repos.filter((r) => !this.query || r.name.toLowerCase().includes(this.query) || r.root.toLowerCase().includes(this.query));
    // Your pick, else the suggestion, else the first, out of the list the filter shows: the row that is highlighted is
    // the repo Next acts on. `this.repo` stays your pick, so clearing the filter brings it back.
    const repo = effectiveRepo(shown, this.repo, suggested);
    // What this step starts in: on step 1 the highlighted row; on step 2 the repo Next confirmed, on the machine it
    // confirmed it on, whether or not the live host filter would show it now. `machine` is the machine the work starts
    // on, and the destination is gone when that machine is no longer offered.
    const target = this.step === 2 ? destinationRepo(all, hosts, this.destination) : repo, gone = this.step === 2 && !target;
    const machine = this.step === 2 ? this.destination?.machine ?? "" : host;
    const efforts = effortLevels(this.agent);
    const { model, effortPick } = modelSelection(this.agent, this.model.value());
    // Settings' `models` lists the ones you use, per agent, by its key ("claude") or its name here ("Claude Code").
    const agent = this.agents.find((a) => a.key === this.agent), listed = shared("cc.settings")?.models ?? MODELS;
    const names = [this.agent, agent?.name ?? ""].map((n) => n.toLowerCase());
    const offered = [...new Set(Object.entries(listed).filter(([name, list]) => names.includes(name.toLowerCase()) && Array.isArray(list)).flatMap(([, list]) => list.map(String)))];
    // A worktree on another machine is set up with that machine's own command, which cc-sync publishes as "cc.hosts".
    const remote = machine ? shared("cc.hosts")?.[machine] : null;
    const setup = String((remote?.setup ?? shared("cc.settings")?.worktree?.setup) ?? "").trim();
    const setupNote = remote?.error ? "; its settings can't be read there" : setup ? `; set up with ${setup}` : "";
    // An agent settings' ai.prompt names writes the message as its own prose, which no pill can drop: the ticket one is
    // hidden while that is what an empty box would get.
    const writer = Boolean(shared("cc.settings")?.ai?.prompt?.agent);
    const path = (r) => (r.machine ? r.root : tilde(r.root));
    // Two steps: where the work starts, then who does it. Each one scrolls when the window is too short for it. The
    // branch is a field of step 1, so the summary there names the space rather than repeating it.
    const summary = gone ? "That repo is gone from the list; Back and pick it again."
      : !target ? "Pick a repo"
      : this.where !== "worktree" ? `In ${path(target)}, on the branch it has checked out${target.space ? "" : ", as a new space"}`
      : this.step === 2 ? `Branch ${this.branchNow()}, in a new space${machine ? ` on ${machine}` : ""}${setupNote}`
      : `A new space${machine ? ` on ${machine}` : ""}${setupNote}`;
    // What keeps a name you typed from being a branch: shown under the field, and the way on to step 2 stops there. The
    // item's own name is git's to take.
    const branchField = this.branchField(item), typed = branchField ? typedName(this.branch.value(), this.branchDraft) : "",
      problem = typed ? branchProblem(typed) : "", branchStatus = this.branchStatus;
    // A dialog opened before settings loaded, or a save while it is open: the field follows them while it still holds the
    // name it was given (a name you typed stays, and so does an emptied field), and the summary with it.
    if (branchField && this.branch.value() === this.branchDraft && this.branchNow() !== this.branch.value())
      spawn(cx, async (cx) => this.followBranch(cx));
    const cap = this.cap();

    const heading = (text) => div().pt(14).pb(6).text_size(11).font_medium().text_color(t.dim).child(text);
    const seg = (id, options, value, pick) => h_flex().p(3).gap(2).rounded(8).bg(t.background).border_1().border_color(t.border).children(options.map((o) =>
      div().id(`${id}-${o.id}`).flex_1().py(6).rounded(6).text_center().text_size(12.5).cursor_pointer()
        .bg(value === o.id ? t.selected : t.background).text_color(value === o.id ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).on_click(click((_e, cx) => { pick(o.id, cx); cx.notify(); })).child(o.label)));
    const button = (id, text, primary, action, enabled = true, denied) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).opacity(enabled ? 1 : 0.5)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(enabled ? 0.88 : 0.5)).on_click(click((_e, cx) => enabled ? action(cx) : denied?.(cx))).child(text);
    // A pill that adds or drops a part of the message, drawn as the task list's filters are: short labels, one row.
    const pill = (id, text, on, action) => h_flex().id(id).flex_none().h(24).px(10).items_center().rounded(12).border_1().text_size(12).cursor_pointer()
      .border_color(on ? t.selected : t.border).when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover)).on_click(click((_e, cx) => { action(); cx.notify(); })).child(text);
    // A step's content is laid out afresh: it fits again until it says otherwise.
    const go = (step, cx) => { this.step = step; this.fieldsFit = true; if (step === 2) { this.dropBranchAsk(); this.ask(cx); } cx.notify(); };

    return v_flex().id("cc-start").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.dropBranchAsk(); closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().p(20).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(12).text_color(t.accent).child(label(item)))
        .child(div().text_size(11.5).text_color(t.dim).child([item.provider === "review" ? "Review requested" : SOURCE[item.provider], item.state, item.project].filter(Boolean).join(" · ")))
        .child(div().flex_1()).child(div().text_size(11).text_color(t.dim).child(`Step ${this.step} of 2`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(6).text_size(16).font_semibold().child(item.title))
      // One id per step: a step's box reports its first size, even when it is the size the last step's was.
      .child((this.fieldsFit ? v_flex().max_h(cap) : v_flex().h(cap)).id(`cc-start-fields-${this.step}`).on_size_change((_size, cx) => this.fit(cx))
        .pr(9).overflow_y_scrollbar().track_scroll(this.fields)
        .when(this.step === 1, (el) => el
          .child(heading("WHERE"))
          .child(seg("where", [{ id: "worktree", label: "New worktree" }, { id: "tab", label: "New tab in the repo" }], this.where,
            (v) => { this.where = v; if (!this.branchField(item)) this.dropBranchAsk(); }))
          .when(hosts.length > 1, (el) => el
            .child(heading("HOST"))
            .child(seg("host", hosts.map((m) => ({ id: m || "local", label: m || "This computer" })), host || "local", (v, cx) => {
              this.host = v === "local" ? "" : v;
              this.repo = null;
              // That machine's own agents, with this computer's list meanwhile.
              spawn(cx, async (cx) => { await this.loadAgents(this.host); cx.notify(); });
            })))
          .child(Input.new(this.filter).mt(8).h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5))
          // overflow_y_scrollbar() would wrap the list and clip its border, so the frame and the scrolling list are separate.
          .child(div().mt(8).h(150).flex_none().relative().rounded(8).border_1().border_color(t.border).bg(t.background).overflow_hidden()
            .child(v_flex().id("repo-list").absolute().inset_0().overflow_y_scroll().p(4).gap(1)
              .children(shown.map((r, n) => h_flex().id(`repo-${n}`).flex_none().h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
                .bg(repo === r ? t.selected : t.background).hover((s) => s.bg(t.hover))
                .on_click(click((_e, cx) => { this.repo = r.root; cx.notify(); }))
                .child(div().flex_none().text_size(12.5).text_color(repo === r ? t.foreground : t.muted).child(r.name))
                .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(path(r)))
                .when(Boolean(r.open), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.done).child("open")))
                .when(suggested === r, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.accent).child("suggested")))))
              .when(!repos.length, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child("Looking for repos… Open one as a space, or list folders in settings' repoRoots."))))
            .child(Scrollbar.vertical("repo-list").absolute().inset_0()))
          .when(branchField, (el) => el
            .child(heading("BRANCH"))
            .child(h_flex().mt(8).gap(8).items_center()
              .child(Input.new(this.branch).flex_1().min_w(0).h(30).px(9).rounded(7).border_1().border_color(problem ? t.blocked : t.input).bg(t.background).text_size(12.5))
              .when(Boolean(branchStatus), (el) => el.child(div().flex_none().w(76).text_size(11.5)
                .text_color(branchStatus === "failed" ? t.blocked : branchStatus === "done" ? t.done : t.dim)
                .child(branchStatus === "running" ? "Generating…" : branchStatus === "done" ? "Done" : "Failed"))))
            .when(Boolean(problem), (el) => el.child(div().pt(4).text_size(11.5).text_color(t.blocked).child(problem))))
          .child(div().pt(6).text_size(11.5).text_color(t.dim).child(summary)))
        .when(this.step === 2, (el) => el
          .child(heading("AGENT"))
          .child(seg("agent", this.agents.map((a) => ({ id: a.key, label: a.name })), this.agent, (v) => this.pick(v)))
          .when(this.agent !== "shell", (el) => el
            .child(h_flex().pt(8).gap(6).items_center()
              .child(div().flex_none().text_size(12).text_color(t.muted).child("Model"))
              .child(Input.new(this.model).flex_1().h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5)))
            .when(efforts.length > 0, (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim)
              .child(`Effort: :${efforts.join(", :")}. Use alone or append to a model.`)))
            .when(this.agent === "opencode" && Boolean(model), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim)
              .child("OpenCode takes a model only in its minimal interface, so this starts `opencode mini`.")))
            .when(offered.length > 0, (el) => el.child(h_flex().pt(6).gap(6).flex_wrap()
              .children(offered.map((m, n) => div().id(`model-${n}`).flex_none().px(8).py(4).rounded(6).border_1().text_size(12).cursor_pointer()
                .border_color(model === m ? t.accent : t.border).text_color(model === m ? t.accent : t.muted).hover((s) => s.bg(t.hover))
                .on_click(click((_e, cx) => { this.model.set_value(`${model === m ? "" : m}${effortPick ? `:${effortPick}` : ""}`); cx.notify(); })).child(m))))))
          // The heading, and beside it what the message carries as two pills drawn like the task list's filters: shown
          // while the box is empty (an empty box is composed from them at Start) and once the answer names their part; a
          // box you have written in hides the ones the answer hasn't named, since they could not change it. The ticket
          // pill is not there for an empty box an ai.prompt writer would fill, whose prose is the message itself.
          .child(h_flex().pt(14).pb(6).gap(8).items_center()
            .child(div().text_size(11).font_medium().text_color(t.dim).child(this.agent === "shell" ? "PROMPT, COPIED WHEN THE SHELL OPENS" : "FIRST MESSAGE"))
            .child(div().flex_1())
            .when(item.provider !== "review", (el) => el.children([
              (this.pr || !this.message.value().trim()) && pill("pr", "PR", this.prOn(), () => this.togglePr()),
              (this.ticket || (!this.message.value().trim() && !writer)) && pill("ticket", "Ticket", this.ticketOn(), () => this.toggleTicket()),
            ].filter(Boolean))))
          .child(div().pt(8))
          .child(div().h(240).px(10).py(8).rounded(8).border_1().border_color(t.input).bg(t.background).child(Textarea.new(this.message).size_full().text_size(12.5)))
          .child(div().pt(6).text_size(11.5).text_color(this.messageError || this.messageState === "failed" ? t.blocked : t.dim).child(this.messageNote(item)))
          .child(div().pt(14).text_size(11.5).text_color(gone ? t.blocked : t.dim).child(summary))))
      .child(h_flex().pt(18).gap(8).items_center()
        .child(div().flex_1().text_size(11.5).text_color(t.dim).child("Starts in the background; a toast says when it's ready"))
        .child(button("cs-cancel", "Cancel", false, () => { this.dropBranchAsk(); closeOverlay(props().overlay); }))
        .when(this.step === 2, (el) => el.child(button("cs-back", "Back", false, (cx) => go(1, cx))))
        .child(this.step === 1
          ? button("cs-next", "Next", true, (cx) => {
            if (!repo) return this.noRepo();
            if (problem) return notify({ title: problem, level: "error", timeout: 5000 });
            this.destination = { machine: repo.machine ?? null, root: repo.root };
            return go(2, cx);
          })
          : button("cs-start", "Start", true, () => this.start(target), Boolean(target), () => this.noDestination())));
  }
}
