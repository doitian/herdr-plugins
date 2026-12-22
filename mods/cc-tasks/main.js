// The Tasks sidebar: Linear and Jira issues, GitHub issues, PRs that ask for your review and agents on nothing of
// the kind. One view at a time, picked in its header: the list, in stages, with the task of the pane you are in
// marked and scrolled to; or the details of one task (its agents, PR, your notes and a summary of the agent's work,
// from <repo>/.agents/tasks/). Clicking a task opens its details; moving to another pane shows that pane's task.
// An agent Herdr no longer runs stays on its task, greyed in its details, to be started again with a click.
// cc-sync fetches; this reads shared state and Herdr's live data. With props { button: true } it is the Tasks button
// at the end of the tab row instead; with props { menu: {…} } a task's popup menu (its Move button, or a right
// click on it); with props { link: {…} } or { parent: {…} } the popup that links an agent to a task, or gives a
// task a parent; with props { create: {…} } the dialog that makes a ticket for an agent that has none; with props
// { standup: true } the Standup dialog: what you and your agents did, and the time spent per ticket to log on Jira.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Popover, InputState, Input, TextareaState, Textarea, ScrollHandle, TextView } from "gpui-base";
import { spaces, panes, agents, terminals, machines, focused, shared, setShared, theme, run, exec, hc, knownAgents, notify, readTextFile, writeTextFile, watchFolder, openOverlay, closeOverlay, appHome, props, layout, nextCommand, checking, settings as appSettings, window as appWindow } from "herdr";
import { manualStages, unlabelled, stageList, FILTERS, DEPTHS, DEFAULT_DEPTH, shownAgents, shownClosed, keptAtDepth, buildTasks, goneAgents, sourceOf, highPriority, onMachine, hasFilters, anythingToClear, label, nextStage, nextStar, nextParents, nextReparent, settleStages, placeOf, hostsOf, repoKey, NO_STAGE } from "./tasks.js";
import { MINUTE, parseDuration, formatDuration, roundUp, timeRows, canLog, noLogReason, standupMarkdown } from "./standup.js";
import { findNode, isZoomed, zoomTree, restoreTree } from "./zoom.js";
import { nextStep } from "./cycle.js";
import { inboxButtonDot, inboxFocus, inboxName, inboxSummary, inboxTargets, runsReview, startInbox } from "./inbox.js";
import { noteArgv } from "./launch.js";
import { windowsOn } from "./shells.js";
import { editorArgv } from "./editor.js";
import { openHere } from "./open.js";
import { notesArgs, clearArgs, promptOf, notesRow, notesSection, notesAnswer, saidAt, notesCacheId, summaryCacheId, uploadAnswer, moveAnswer, notesCached,
  busyNotes, pickerDocIsCurrent, cacheMarkFile, firstPaintFile, unmarkedKind, notesLookupOwns, notesElsewhere, notesUnfound } from "./files.js";
import { docLabel, nameOfMachine, uploadBody } from "./docs.js";
import { CONFIRM_MS, noticeShown } from "./notice.js";
import { current, opened } from "./reads.js";
import { resourcesIn, rowLead } from "./links.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-tasks", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const STAR = (on) => `mods/cc-tasks/${on ? "star-filled" : "star"}.svg`;
const SCRIPT = () => `${appHome()}/mods/cc-tasks/cc-task.mjs`;
const TITLE = () => `${appHome()}/mods/cc-tasks/title.mjs`;
// Runs here; what it does on another machine (`on`) it does there through hc itself.
const taskScript = (command, arg, opts) => exec("node", [SCRIPT(), command, JSON.stringify(arg)], opts);
// HC_TERMINAL_ID as the agent's own computer sets it: d9l/t42 from here is t42 there.
const terminalId = (agent) => (agent.machine ? agent.address.split("/").pop() : agent.address);
// An agent outside a git repo has no folder to keep a file or a summary in: its notes can still be a Linear document,
// and are cached under the document's own identity (files.js), not under a file name two tasks can share.
const filesId = (n) => notesCacheId(n, docOn(), docTeam());
// Where a task's notes are on disk, and whose they are, for the command that may not make a document empty over notes it
// has not sent: the file, or the section a space's old file keeps for the terminal, on the machine it is on, under the
// identity the cache is kept by. Nothing where there is no repo: such a task has no file to send.
const notesPlace = (n) => (n?.root
  ? { root: n.root, file: n.file, terminal: n.terminal, legacy: n.legacy, github: n.github ?? "", id: filesId(n), on: n.machine ?? null }
  : {});
// Where the notes file a document's notes came from would be, keyed by everything that decides it: the machine, the
// checkout and the file, and the space's old file a terminal's section is read from. The notes are cached under their
// document's identity, which does not change when that place does — an issue that gains a lead agent, a lead that moves
// to another checkout or machine, a terminal whose own file name is another — so this is what tells a read apart.
const localSrc = (n) => (n?.root
  ? `${n.machine ?? ""}:${n.root}/.agents/tasks/${n.file}:${n.legacy ?? ""}:${n.terminal ?? ""}`
  : "");
// What the notes picker leaves for the panel: a popup has no Properties row to report in and no cache to hold a
// document in, so a document it made, and the words the row that asked for it says, are left here for the panel to take
// (shared, so every view re-renders on it).
const NOTES_MADE = "cc.notes.made";
// Whether the notes picker's rows are documents: what the settings say, or what it was opened for — the Notes row's
// Create asks for a document and goes on doing so if notes.documents is turned off while the picker is open, which is
// also what its answer would be refused for.
const pickDocs = (notes) => Boolean(notes?.n.doc) && (docOn() || Boolean(notes?.create));
const SOURCE = { linear: "Linear", jira: "Jira", github: "GitHub", review: "GitHub" };
const PROVIDER_ICON = { linear: "linear", jira: "jira", github: "github", review: "github" };
// The one column a Resources row's text stands after, and the row's own padding. One thing fills it: a check box's mark,
// or the site's icon of a row that names a link, so the mark and the icon never share it; a row with neither holds it
// empty, and every row's text stands at one x.
const RESOURCE_COLUMN = 12;
const RESOURCE_PAD = 4;
// The pixels a leading mark or icon drops into the row's first line, and the box both fill: a box, a tick and a site icon
// are one size and one centre, so a glyph is no text on a baseline beside them.
const RESOURCE_DROP = 2;
// The height a row holds for a first line when it has none to read — a check box whose item is an image alone — so two
// such rows' marks do not run into each other.
const RESOURCE_LINE = 18;
// A Jira epic is a ticket that groups others: Jira's levels put it above a Story (1) and a Sub-task (-1).
const isEpic = (item) => item?.provider === "jira" && item.level === 1;
// An epic's row says what it is with Jira's own mark, so it stands apart from the tickets it holds even with none of
// them listed beside it.
const epicTag = (t) => div().flex_none().flex().items_center().tooltip("Epic").child(svg("mods/cc-tasks/epic.svg").size(13).text_color(t.accent));
const STEP = { done: ["✓", "done"], now: ["◐", "working"], todo: ["○", "dim"] };
const KIND = { decision: ["DECISION", "accent"], assumption: ["ASSUMPTION", "working"], you_said: ["YOU SAID", "done"] };
// Linear's and Jira's priorities on one scale, as both trackers name them; 0 is none.
const PRIORITY = { 1: ["Urgent", "blocked"], 2: ["High", "working"], 3: ["Medium", "dim"], 4: ["Low", "dim"] };
const AGENT = { blocked: "needs you", done: "finished" };
const PR_STATE = { open: ["Open", "accent"], draft: ["Draft", "dim"], merged: ["Merged", "done"], closed: ["Closed", "dim"] };
const PR_CI = { pass: ["checks ✓", "done"], fail: ["checks ✗", "blocked"], pending: ["checks …", "working"] };
const PR_REVIEW = { approved: ["approved", "done"], changes: ["changes requested", "blocked"], required: ["review required", "dim"] };
// A checkout as a prompt shows it: `!` for files it has changed, then how far its branch is from its upstream.
const gitBits = (g) => !g ? [] : [
  g.changed ? ["!", "working"] : null,
  g.ahead ? [`↑${g.ahead}`, "done"] : null,
  g.behind ? [`↓${g.behind}`, "working"] : null,
].filter(Boolean);
const gitTip = (g) => [
  g.branch,
  g.changed ? `${g.changed} uncommitted change${g.changed === 1 ? "" : "s"}` : "nothing uncommitted",
  !g.upstream ? "no upstream" : g.ahead || g.behind
    ? [g.ahead ? `${g.ahead} ahead` : null, g.behind ? `${g.behind} behind` : null].filter(Boolean).join(", ") + ` of ${g.upstream}`
    : `level with ${g.upstream}`,
].filter(Boolean).join(" · ");
// In progress, Offline and To do's own colours; a stage you can move a task to brings its own from settings' `stages`,
// and one the theme doesn't know is `dim`.
const STAGE_TONE = { progress: "working", offline: "unknown", todo: "dim" };
const stageColor = (stages, id) => stages.find((s) => s.id === id)?.color ?? STAGE_TONE[id] ?? "dim";
// The stages a task can be moved to, in their order: settings' own, or cc-tasks' defaults until they load.
const manual = () => manualStages(shared("cc.settings")?.stages);
// The folder of the focused terminal, which a notes prompt's path is relative to while the notes are inside it; its
// pane is the one Herdr reports it in, as an agent's own folder is read from its pane.
const focusedCwd = () => {
  const pane = focused()?.pane;
  return (pane && panes().find((p) => p.pane === pane)?.cwd) || null;
};
const URGENT = ["blocked", "done", "working"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ago(ms) {
  const m = Math.floor((Date.now() - ms) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}

// A due date is a plain day (YYYY-MM-DD), read against today's local day.
function due(item) {
  const [y, m, d] = String(item?.dueDate ?? "").slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(y, m - 1, d) - today) / 86_400_000);
  return { label: days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : days < 0 ? `Overdue ${-days}d` : `Due ${MONTHS[m - 1]} ${d}`,
    // Red once it is overdue, green on the day, blue the day before; otherwise as the text around it.
    tone: days < 0 ? "blocked" : days === 0 ? "ansi2" : days === 1 ? "ansi4" : "dim" };
}

const ZOOM = "zoom";
const savedZoom = () => { try { return JSON.parse(localStorage.getItem(ZOOM) ?? "null"); } catch { return null; } };
const saveZoom = (saved) => { if (saved) localStorage.setItem(ZOOM, JSON.stringify(saved)); else localStorage.removeItem(ZOOM); };

// The view the header's tabs pick, in shared state so that the button and the key change it for the panel too: a set
// value re-renders every copy, a hidden column's as well. localStorage keeps the view it had before it was shared.
const VIEW = "cc.view";
const viewNow = () => ((shared(VIEW) ?? localStorage.getItem("view")) === "details" ? "details" : "list");
const setView = (view) => { setShared(VIEW, view); localStorage.setItem("view", view); };

// The list's filters: the sources, priorities and machines a task may show under, each a list, and empty for all of
// them. Shared, so a choice in the menu re-renders the list under it, and the filters come back with the window.
const FILTERS_KEY = "cc.filters";
const NO_FILTERS = { source: [], priority: [], machine: [], depth: DEFAULT_DEPTH };
// A filter's list; a bare string is one of the version before multiple choices.
const asFilter = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : typeof v === "string" && v ? [v] : []);
const loadFilters = () => {
  const saved = shared(FILTERS_KEY) ?? {};
  const depth = DEPTHS.some(([id]) => id === saved.depth) ? saved.depth : DEFAULT_DEPTH;
  return { source: asFilter(saved.source), priority: asFilter(saved.priority), machine: asFilter(saved.machine), depth };
};
const saveFilters = (filters) => setShared(FILTERS_KEY, filters);

// The terminal block gives way to the tasks column, which takes the sheet. Herdr keeps the hidden block and the
// column's size after a restart; an install replaces the layout file, so the size to go back to is in localStorage.
function toggleZoom(cx) {
  const tree = JSON.parse(JSON.stringify(layout()));
  if (isZoomed(tree)) { restoreTree(tree, savedZoom()); saveZoom(null); }
  else { const saved = zoomTree(tree); if (!saved) return; saveZoom(saved); }
  run("layout.set", { layout: tree });
  cx?.notify?.();
}

// The tab row's button, the palette and the key: the list when the column is hidden or shows a task's details, the
// column hidden when the list shows. Hiding it while zoomed must give the terminals back too, or the sheet is left with
// both the terminal block and the column hidden; cycle.js says which of the two steps this is.
function cycleTasks(cx) {
  const tree = JSON.parse(JSON.stringify(layout()));
  const column = findNode(tree, "tasks"), shown = Boolean(column) && !column.hidden;
  if (nextStep(shown, viewNow()) === "show") {
    if (!shown) run("layout.show", { id: "tasks" });
    setView("list");
  }
  else {
    if (isZoomed(tree)) { restoreTree(tree, savedZoom()); saveZoom(null); }
    column.hidden = true;
    run("layout.set", { layout: tree });
  }
  cx?.notify?.();
}

// A task's notes without their title: what the Notes section shows.
const notesBody = (text) => (text ? text.replace(/^# .*\n?/, "").trim() : "");

// Whether settings keep a task's notes in Linear documents (notes.documents) instead of the files in the repo, and the
// team those documents live in.
const docOn = () => Boolean(shared("cc.settings")?.notes?.documents?.enabled);
const docTeam = () => String(shared("cc.settings")?.notes?.documents?.team ?? "").trim();

// The notes a space's old file kept for a terminal under "## <terminal>", before each terminal had a file of its own:
// the cut `cc-task.mjs` makes (`keptSection`), which the panel reads for itself so that a terminal's notes show before
// its file is made, and an upload sends. A section runs to the next terminal's heading rather than to the next heading:
// a heading of the notes' own stays in them, unless it is spelled like a terminal's. A copy of the notes is trimmed at
// both ends; an upload takes the section as it was written, so that a heading's or a code block's own leading spaces and
// a last line's hard break survive it.
const keptSection = (text, terminal) => {
  const lines = text.split(/\r?\n/), at = lines.findIndex((l) => l.trimEnd() === `## ${terminal}`);
  if (at < 0) return "";
  const next = lines.findIndex((l, i) => i > at && l.startsWith("## ") && /^t[0-9a-z]+$/.test(l.trimEnd().slice(3)));
  return lines.slice(at + 1, next < 0 ? lines.length : next).join("\n");
};
const keptNotes = (text, terminal) => keptSection(text, terminal).trim();

function setStage(key, stage, live) {
  setShared("cc.stage", nextStage(shared("cc.stage"), key, stage, live, Date.now()));
}

// Starred tasks lead their stage, in every window.
function setStar(key, on) {
  setShared("cc.starred", nextStar(shared("cc.starred"), key, on));
}

// An agent belongs to the task its terminal's `cc.task` label names (a key as the sidebar shows it, or "none"),
// else to the one its branch names. The label is the terminal's own, so it lasts as long as the agent, every Herdr
// window sees it, and an agent can set it itself: hc label $HC_TERMINAL_ID cc.task=SC-1234
const LINK = "cc.task";
// An agent Herdr no longer runs stays on the task it was on: what was seen of it is kept (`seen`, in localStorage) and
// the details show it greyed, a click starting it again. A record goes after a month, or when a live agent of the same
// program in the same folder takes its place; the terminal itself is gone, so nothing is lost with it.
const SEEN = "seen";
const SEEN_DAYS = 30;
// How an agent carries on the conversation it closed on: the flags its own command takes. Others start afresh, which
// is still a resume of the work, if not of the words.
const CONTINUE = { claude: ["--continue"], pi: ["--continue"], opencode: ["--continue"], grok: ["--continue"], codex: ["resume", "--last"] };
// An issue's labels as { name, color }; what was fetched before labels had colours is bare names.
const labelsOf = (item) => (item?.labels ?? []).map((l) => (typeof l === "string" ? { name: l, color: null } : l));
const linkTo = (agent) => openOverlay({ mod: "cc-tasks", kind: "popup", width: 360, height: 330,
  props: { link: { address: agent.address, name: agent.label, current: agent.link } } });

// Set back to back, nothing awaited between: cc-sync's sync must never read a parent with another one's time.
function setParent(key, parent, live) {
  const { parents, parentsAt } = nextParents(shared("cc.parents"), shared("cc.parentsAt"), key, parent, live, Date.now());
  setShared("cc.parentsAt", parentsAt);
  setShared("cc.parents", parents);
}
// of: { key, title, current }, the task and its parent's key now ("" for none).
const parentOf = (of) => openOverlay({ mod: "cc-tasks", kind: "popup", width: 360, height: 330, props: { parent: of } });
// The parent changes the list has yet to show, by task key: { was, to, stage, at }. The stages of the parents move
// once the task is listed under its new one, so a change a tracker turns down, which never shows, moves nothing.
const REPARENT = "cc.reparent";

// A ticket for a task that is only an agent: drafted from that agent's transcript, made by cc-sync.
const createFor = (task) => {
  const agent = task.notes?.agent ?? task.agents[0];
  const n = task.notes;
  return { address: agent.address, terminal: terminalId(agent), machine: agent.machine, name: agent.label, app: agent.app, cwd: agent.cwd, title: task.title,
    notes: n ? { root: n.root, key: n.key, file: n.file, terminal: n.terminal, legacy: n.legacy, on: n.machine } : null };
};
// rundll32 hands the URL to the default browser without cmd's `start`, which would read `&` in a query as its own.
const OPENER = { macos: ["open"], windows: ["rundll32", "url.dll,FileProtocolHandler"], linux: ["xdg-open"] };
const browse = (url) => {
  const [program, ...args] = OPENER[appWindow()?.platform] ?? OPENER.linux;
  return exec(program, [...args, url]).catch(() => null);
};
// This computer's launcher shell is PowerShell on Windows outside WSL, so a tab there starts an editor without `exec`.
const windowsHost = () => appWindow()?.platform === "windows" && !appSettings().wsl;

const createTicket = (create) => openOverlay({ mod: "cc-tasks", kind: "dialog", width: 640, props: { create } });
// Zoomed, the dialog takes most of the window, for a long report; it opens as it was last left. `carry` is what a
// dialog zoomed in or out hands the one that replaces it: the window picked, the rows unfolded, the times typed.
const STANDUP_ZOOM = "standupZoom";
const openStandup = (carry = null) => {
  const zoomed = localStorage.getItem(STANDUP_ZOOM) === "1";
  return openOverlay({ mod: "cc-tasks", kind: "dialog", ...(zoomed ? { width: 0.94, height: 0.92 } : { width: 780 }), props: { standup: { zoomed, carry } } });
};
// The PRs GitHub gave cc-sync, yours and those that ask for your review, for the links in the standup.
const knownPrs = () => {
  const g = shared("cc.github") ?? {};
  return [...(g.prs ?? []), ...(g.reviews ?? [])].filter((p) => p?.number && p.url).map((p) => ({ number: p.number, repo: p.repo, url: p.url }));
};
// cc-task.mjs standup writes it; the dialog shows the last one until you make another.
const STANDUP_FILE = () => `${appHome()}/data/cc-standup/last.json`;
// A standup older than this is made again when the dialog opens; a newer one is shown as it is, at no cost.
const STANDUP_FRESH = 12 * 3_600_000;
const clockOf = (ms) => new Date(ms).toTimeString().slice(0, 5);
// A time of the window, with its day when that isn't today's: "Dec 14 19:38".
const whenOf = (ms) => {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? clockOf(ms) : `${MONTHS[d.getMonth()]} ${d.getDate()} ${clockOf(ms)}`;
};
// What the standup's script needs of a tracker item: what onBranch and the include rules read, and what the row shows.
const slimItem = (item) => ({ provider: item.provider, identifier: item.identifier, branchName: item.branchName, repo: item.repo, number: item.number,
  branch: item.branch, title: item.title, url: item.url, state: item.state, labels: labelsOf(item).map((l) => l.name) });
// The agent's icon from the app's program table: a one-color glyph in `color`, or a picture as it is.
const pic = (a, size, color) => !a?.icon ? null
  : div().flex_none().when(Boolean(a.program ?? a.app), (el) => el.tooltip(a.program ?? a.app))
    .child(a.tint ? svg(a.icon).size(size).text_color(color) : image(a.icon).w(size).h(size));
const TYPES = ["Story", "Task", "Bug", "Chore"];

// An agent as the store keeps it: what the sidebar shows and needs to start it again, and nothing of its work's state.
const snapshot = (a) => ({ app: a.app, program: a.program, programKey: a.programKey, icon: a.icon, tint: a.tint, space: a.space,
  spaceName: a.spaceName, tab: a.tab, tabName: a.tabName, machine: a.machine, label: a.label, cwd: a.cwd, branch: a.branch, repo: a.repo, link: a.link, depth: a.depth });

export default class Tasks extends View {
  // Every agent this sidebar has seen, as it was when last seen, by address (`seen` in localStorage).
  seenStore() {
    if (this.known) return this.known;
    let store = {};
    try { store = JSON.parse(localStorage.getItem(SEEN) ?? "{}"); } catch { /* a store nobody can read is no store */ }
    this.known = store && typeof store === "object" && !Array.isArray(store) ? store : {};
    return this.known;
  }

  saveSeen() {
    localStorage.setItem(SEEN, JSON.stringify(this.known));
  }

  init(_props, cx) {
    if (props()?.inbox) {
      this.role = "inbox";
      this.inboxFocus = { review: null, tries: 0 };
      // Only this window's title bar requests live counts. Its timers go away with the terminal.
      if (!checking()) {
        cx.timer.every(2_000, () => run("cc-sync.inbox"));
        cx.timer.every(200, () => this.restoreInboxFocus());
      }
      return;
    }
    this.role = props()?.button ? "button" : props()?.menu ? "menu" : props()?.notes || props()?.link || props()?.parent ? "pick" : props()?.create ? "create"
      : props()?.standup ? "standup" : "panel";
    this.known = this.seenStore();
    this.resuming = new Set();
    // The terminals resumes made: a second resume in the same folder must not find, and label, the first one's.
    this.claimed = new Set();
    // Herdr's agents arrive a moment after the window: until then, every recorded one would look gone.
    this.settled = false;
    spawn(cx, async (cx) => { await cx.sleep(2000); this.settled = true; cx.notify(); });
    if (this.role === "create") this.initCreate(cx);
    if (this.role === "standup") this.initStandup(cx);
    if (this.role === "pick") {
      this.query = "";
      this.at = 0;
      this.scroll = ScrollHandle.new();
      const picking = props()?.notes;
      this.search = InputState.new({ placeholder: picking ? (pickDocs(picking) ? `Search documents · ${picking.n.doc.title}` : "Search notes · api-t42.md")
        : "Search tasks · SC-123 or text" });
      this.search.on("change", (_e, cx) => { this.query = this.search.value().trim().toLowerCase(); this.at = 0; cx.notify(); });
      this.search.on("submit", (_e, cx) => (props().notes ? this.takeNotes(cx, this.offers()[this.at]) : this.choose(cx, this.choices()[this.at])));
      this.search.focus();
    }
    // The tab row's button stays shown while the column is hidden, so it takes the palette's and the key's commands;
    // the panel keeps to the view commands and the header's own buttons.
    if (this.role === "button") {
      spawn(cx, async (cx) => {
        for (;;) {
          const c = await nextCommand();
          if (c === "toggle") cycleTasks(cx);
          if (c === "zoom") toggleZoom(cx);
          if (c === "standup") openStandup();
          cx.notify();
        }
      });
      return;
    }
    if (this.role !== "panel") return;
    this.view = viewNow();
    this.folded = JSON.parse(localStorage.getItem("folded") ?? "{}");
    this.closedParents = new Set(JSON.parse(localStorage.getItem("closedParents") ?? "[]"));
    this.closed = JSON.parse(localStorage.getItem("closed") ?? "{}");
    // { <task key>: [agent addresses] } its summary leaves out: what isn't listed, a new agent too, is read.
    this.leftOut = JSON.parse(localStorage.getItem("leftOut") ?? "{}");
    // Whether the filters menu is open: the Popover is controlled, so its open state is this one's.
    this.openFilter = null;
    this.query = "";
    this.search = InputState.new({ placeholder: "Search · SC-123 or text" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value().trim().toLowerCase(); cx.notify(); });
    this.scroll = ScrollHandle.new();
    this.files = {};
    // The number of each read of a task's notes that the panel opened, so that an older read's answer cannot land over
    // one a write made since (reads.js).
    this.reads = {};
    // A task's summary is its checkout's, so it is kept apart from its notes (files.js's summaryCacheId).
    this.summaries = {};
    this.watching = new Set();
    // A bare link's page title, by URL: "" for a page that has none. Fetched once, four at a time.
    this.titles = {};
    this.titling = new Set();
    this.titleQueue = [];
    this.titleRunning = 0;
    this.running = {};
    this.message = {};
    cx.timer.every(60_000, (cx) => {
      for (const k of Object.keys(this.files)) if (this.files[k].on || this.files[k].doc) this.files[k].stale = true;
      for (const k of Object.keys(this.summaries)) if (this.summaries[k].on || this.summaries[k].doc) this.summaries[k].stale = true;
      cx.notify();
    });
    // A parent change the list has yet to show, while one waits: once it does, both parents' stages follow it.
    cx.timer.every(1_000, (cx) => {
      if (!Object.keys(shared(REPARENT) ?? {}).length) return;
      if (this.recalibrate(this.allTasks())) cx.notify();
    });
    // `cc-tasks.list` and `cc-tasks.details` (a key, or `herdr-app do`) switch the view, as the header's tabs do.
    spawn(cx, async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "list" || c === "details") this.show(c);
        if (c === "inbox") this.openInbox(cx);
        if (c === "inbox-next" || c === "inbox-prev") this.openInbox(cx, c === "inbox-next" ? 1 : -1);
        cx.notify();
      }
    });
  }

  close() {
    if (this.role !== "inbox") return;
    const { terminal } = props().inbox;
    if (this.inboxLive(terminal)) run("terminal.kill", { terminal });
    run("cc-sync.inbox");
  }

  inboxLive(address) {
    return terminals().some((term) => term.address === address && term.state === "live" && term.labels?.["cc.inbox"] === "peek");
  }

  openInbox(cx, step) {
    const rows = shared("cc.inbox");
    if (!rows?.length || this.openingInbox || checking()) return;
    run("cc-sync.inbox");
    const current = this.peek;
    // A second click must not replace a live answer form with a fresh TUI.
    const live = current && this.inboxLive(current.terminal);
    if (step ? !live : live) return;
    const targets = inboxTargets(rows, step ? current.machine : undefined, step);
    if (!targets.length) {
      if (!step) notify({ title: "No inbox available", body: "Check that hc-inbox-cli supports count and the inbox server is running.", level: "warning" });
      return;
    }
    this.openingInbox = true;
    spawn(cx, async (cx) => {
      try {
        const { terminal, machine, failed } = await startInbox(hc, targets);
        if (failed.length) notify({ title: "Couldn’t open hc-inbox-tui", body: failed.join("\n").slice(0, 300), level: "warning" });
        if (!terminal) return;
        // The core can return the address before the window has received the terminal's creation.
        for (let i = 0; i < 50 && !this.inboxLive(terminal); i++) await cx.sleep(50);
        if (!this.inboxLive(terminal)) {
          await hc(["kill", terminal]).catch(() => null);
          notify({ title: `Couldn’t attach to hc-inbox-tui on ${inboxName(machine)}`, level: "warning" });
          return;
        }
        if (step && !this.inboxLive(current.terminal)) {
          run("terminal.kill", { terminal });
          return;
        }
        if (step) closeOverlay(current.overlay);
        const inbox = { terminal, machine };
        // Herdr focuses the first terminal in a dialog layout, but not in a floating window.
        const overlay = openOverlay({ kind: "dialog", modal: true, width: 0.82, height: 0.82, layout: { type: "column", children: [
          { type: "block", size: { px: 36 }, content: { mod: "cc-tasks", props: { inbox } } },
          { type: "block", content: { terminal } },
        ] } });
        this.peek = { ...inbox, overlay };
      } finally {
        this.openingInbox = false;
        cx.notify();
      }
    });
  }

  // Closing a review peek can leave the keyboard on the tab under the inbox dialog, so
  // put it back on the inbox terminal once the review terminal has gone.
  restoreInboxFocus() {
    const inbox = props()?.inbox?.terminal;
    if (!inbox || appWindow()?.visible === false) return;
    const at = focused()?.terminal ?? null;
    const term = at && at !== inbox ? terminals().find((t) => t.address === at) : null;
    const reviewAt = term?.state === "live" && runsReview(term) ? at : null;
    const reviewLive = this.inboxFocus.review != null
      && terminals().some((t) => t.address === this.inboxFocus.review && t.state === "live");
    const next = inboxFocus(this.inboxFocus, at, reviewAt, reviewLive, inbox);
    this.inboxFocus = next.state;
    if (next.focus) run("pane.focus", { terminal: inbox });
  }

  inboxHeader(t) {
    const { inbox: { machine }, overlay } = props(), rows = shared("cc.inbox") ?? [];
    const here = rows.find((row) => row.machine === machine);
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, text, tip, action) => div().id(id).h(24).px(8).flex_none().flex().items_center().rounded(5)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", stop).on_click(click(action)).child(text);
    const cycle = (step) => {
      const next = inboxTargets(rows, machine, step)[0];
      const forward = step > 0, id = forward ? "inbox-next" : "inbox-prev";
      return button(id, forward ? "Next ›" : "‹ Previous", `${inboxName(next.machine)} · ${next.count} pending`, () => run(`cc-tasks.${id}`));
    };
    return h_flex().size_full().px(12).items_center().gap(8).bg(t.surface).border_b(1).border_color(t.border).text_size(12).text_color(t.muted)
      .child(div().font_semibold().text_color(t.foreground).child("Inbox"))
      .child(div().min_w(0).truncate().child(inboxName(machine)))
      .child(div().flex_none().child(here?.count == null ? "Unavailable" : `${here.count} pending${here.stale ? " (last known)" : ""}`))
      .child(div().flex_1())
      .when(rows.some((row) => row.machine !== machine && row.count > 0), (el) => el.child(cycle(-1)).child(cycle(1)))
      .child(button("close-inbox", "✕", "Close inbox", () => closeOverlay(overlay)));
  }

  show(view) {
    this.view = view;
    this.openFilter = null;
    if (view === "list") this.reveal = true;
    setView(view);
  }

  allTasks() {
    const settings = shared("cc.settings") ?? {};
    const terms = terminals();
    const links = Object.fromEntries(terms.filter((x) => x.labels?.[LINK]).map((x) => [x.address, x.labels[LINK]]));
    const parents = Object.fromEntries(terms.filter((x) => x.parent).map((x) => [x.address, x.parent]));
    const live = agents(), offline = machines().filter((m) => m.name && m.layout === "unavailable").map((m) => m.name);
    // The agents Herdr no longer runs, from the last time it did; none while the window is still filling in. Every
    // live agent counts here, a labelled one too: one remembered from before its label is running, not closed.
    const { closed, kept } = this.settled && spaces().length
      ? goneAgents(this.known, live, offline, Date.now(), SEEN_DAYS * 86400_000)
      : { closed: [], kept: this.known };
    const tasks = buildTasks({ linear: shared("cc.linear"), jira: shared("cc.jira"), github: shared("cc.github"),
      repos: shared("cc.repos")?.byCwd, git: shared("cc.git"), chosen: shared("cc.stage"), starred: shared("cc.starred"),
      ignore: settings.ignore, parents: shared("cc.parents"), stages: settings.stages, holdHours: settings.holdHours,
      documents: Boolean(settings.notes?.documents?.enabled), notes: settings.notes },
      { agents: unlabelled(live, terms, settings.ignoreLabels), panes: panes(), spaces: spaces(), links, offline, closed, parents });
    this.remember(tasks, kept);
    return tasks;
  }

  // A task that changed parent takes the stage its family stood in over to the new one, and the parent it left, with
  // no children of that family left in it, drops its own choice. Read off the list rather than the popup's tick: the
  // choice is only real once the task is listed under its new parent, which a tracker's refusal keeps from happening.
  // Answers whether it wrote anything.
  recalibrate(tasks) {
    const stage = shared("cc.stage"), settled = settleStages(stage, shared(REPARENT), tasks, manual().map((s) => s.id));
    if (!settled.changed) return false;
    setShared(REPARENT, settled.pending);
    if (settled.stage !== stage) setShared("cc.stage", settled.stage);
    return true;
  }

  // What Herdr runs now is remembered for when it is gone: `kept` is what was remembered before, less a record a live
  // agent answers for (that address runs again, so it is this agent's, not a lost one).
  remember(tasks, kept) {
    const now = Date.now(), living = tasks.flatMap((task) => task.agents), next = {};
    const addresses = new Set(living.map((a) => a.address));
    for (const [address, record] of Object.entries(kept)) if (!addresses.has(address)) next[address] = record;
    for (const a of living) {
      const was = this.known[a.address], snap = snapshot(a);
      const same = was && JSON.stringify({ ...was, at: 0 }) === JSON.stringify({ ...snap, at: 0 });
      next[a.address] = { ...snap, at: same ? was.at ?? now : now };
    }
    if (JSON.stringify(next) === JSON.stringify(this.known)) return;
    this.known = next;
    this.saveSeen();
  }

  // A closed agent starts again where it worked, in a tab of its space while that is still there, else in a space of
  // its own, carrying on its conversation where its program can. Its link by hand goes with it. Its record goes once
  // the agent itself is running; one that makes no terminal, or a program that dies at once, keeps it to try again.
  resume(cx, a) {
    if (this.resuming.has(a.address)) return;
    this.resuming.add(a.address);
    cx.notify();
    spawn(cx, async (cx) => {
      const on = a.machine ?? null, fail = (why) => notify({ title: `${a.label} didn't resume`, body: why, level: "error", timeout: 20_000 });
      try {
        if (on && machines().find((m) => m.name === on)?.layout === "unavailable") return fail(`${on} can't be reached now.`);
        const known = await knownAgents(on ? { on } : undefined).catch(() => null);
        if (!known) return fail(`couldn't ask ${on ?? "this computer"} which agents it has.`);
        const program = known.find((p) => p.key && p.key === a.programKey) ?? null;
        if (!program?.run?.length) return fail(`${a.program ?? a.app ?? "Its program"} isn't installed there any more.`);
        if (!a.cwd) return fail("Its folder is unknown.");
        // A folder that can't be asked about is taken to be there: the tab would report it otherwise.
        const there = await exec("test", ["-d", a.cwd], { on }).then((r) => r.code === 0, () => true);
        if (!there) return fail(`${a.cwd} is gone.`);
        const argv = [...program.run, ...(CONTINUE[program.key] ?? [])];
        const before = new Set([...terminals().map((t) => t.address), ...this.claimed]);
        const space = spaces().find((s) => s.id === a.space && (s.machine ?? null) === on);
        if (space) run("tab.new", { space: space.id, folder: a.cwd, name: a.tabName || a.label, argv, focus: true });
        else run("space.new", { folder: a.cwd, tab: a.tabName || a.label, argv, focus: true, ...(on ? { machine: on } : {}) });
        // The app makes the terminal a moment later, and the program reports a moment after that: it is found by its
        // new address and its folder, and takes the link the closed agent had, so that it is on the same task again.
        let made = null;
        for (let i = 0; i < 60 && !made; i++) {
          await cx.sleep(250);
          made = terminals().find((t) => !before.has(t.address) && t.cwd === a.cwd) ?? null;
        }
        if (!made) return fail("Herdr made no terminal for it.");
        this.claimed.add(made.address);
        // The record names the terminal it became: once that runs, the record goes, however long the program took to
        // report and whether or not this window was reloaded while it waited.
        if (this.known[a.address]) { this.known[a.address] = { ...this.known[a.address], resumedAs: made.address }; this.saveSeen(); }
        if (a.link && a.link !== "none") await hc(["label", made.address, `${LINK}=${a.link}`]).catch(() => null);
        for (let i = 0; i < 80 && !agents().some((x) => x.address === made.address); i++) await cx.sleep(250);
        if (!agents().some((x) => x.address === made.address)) return fail("its program isn't running; its record is kept.");
        delete this.known[a.address];
        this.saveSeen();
      } catch (e) {
        fail(String(e?.message ?? e));
      } finally {
        this.resuming.delete(a.address);
        cx.notify();
      }
    });
  }

  forget(a) {
    delete this.known[a.address];
    this.saveSeen();
  }

  // A bare link's page title: the row shows the URL until the page names itself, once, and no more than four pages are
  // asked at a time. title.mjs fetches it (the mod runtime's own fetch is capability-gated, a program's is not), and a
  // page that doesn't answer, answers with something else or takes over 8 s has no title to show.
  title(cx, url) {
    if (checking() || this.titles[url] !== undefined || this.titling.has(url)) return;
    this.titling.add(url);
    this.titleQueue.push(url);
    this.nextTitle(cx);
  }

  nextTitle(cx) {
    while (this.titleRunning < 4 && this.titleQueue.length) {
      const url = this.titleQueue.shift();
      this.titleRunning += 1;
      spawn(cx, async (cx) => {
        let title = "";
        try {
          const answer = await exec("node", [TITLE(), url], { timeout: 15_000 });
          if (answer.code === 0) title = answer.stdout.trim();
        } catch { /* a page that doesn't answer has no title to show */ }
        this.titles[url] = title;
        this.titling.delete(url);
        this.titleRunning -= 1;
        this.nextTitle(cx);
        cx.notify();
      });
    }
  }

  // Notes of a task, read once and again whenever its folder changes. Another computer's folder can't be watched: it
  // is read again each minute and after each job run on it from here. Notes kept in a Linear document have no folder to
  // watch, and are refreshed from Linear again each minute and after each action — into the same local file a file-backed
  // task's notes are in, which is what the section shows first. The summary is read apart from them: it belongs to the
  // checkout, not to the notes.
  load(cx, n) {
    const dir = n.root ? `${n.root}/.agents/tasks` : null, doc = docOn() && n.doc ? n.doc : null;
    this.summaryOf(cx, n);
    // A repo with the notes in files is watched for them; one whose notes are documents is watched for nothing, and its
    // summary is read again a minute after the last read instead (the timer), so that no `.agents/tasks/` is made in a
    // repo that never had one.
    if (!doc && dir && !n.machine && !this.watching.has(dir)) {
      this.watching.add(dir);
      spawn(cx, async (cx) => {
        for (;;) {
          // A repo with no notes folder yet can't be watched: look again in a while rather than at once.
          if (!(await watchFolder(dir).then(() => true, () => false))) await cx.sleep(30_000);
          for (const k of Object.keys(this.files)) if (this.files[k].dir === dir && !this.files[k].on && !this.files[k].doc) delete this.files[k];
          for (const k of Object.keys(this.summaries)) if (this.summaries[k].dir === dir && !this.summaries[k].on) delete this.summaries[k];
          cx.notify();
        }
      });
    }
    // A stale entry is shown until it has been read again, and one read as a file while the settings have moved the
    // notes into documents is stale too. A document the notes picker made in its own view is taken here first: it is
    // this task's notes now, and the read below is the one that shows them.
    this.tookMade(cx, n);
    const id = filesId(n), on = n.machine ?? null, had = this.files[id], src = doc ? localSrc(n) : "";
    if (notesCached(had, { doc: Boolean(doc), src })) return had;
    const read = opened(this.reads, id);
    // Where the local file is read from can move under the document's identity: what was read there says nothing of what
    // this place holds, so it is dropped until the read below answers rather than offering an upload of another file.
    // Nothing is known of the place until the read answers: a file's notes and whether the file is this task's at all
    // wait for it, and the row that copies the prompt is not offered until then.
    this.files[id] = { ...had, dir, on, doc: Boolean(doc), stale: false, src, reading: true, checked: false,
      ...(doc && had?.src !== src ? { local: null } : {}) };
    spawn(cx, async (cx) => {
      let next;
      // A read that failed keeps the notes it last had, with what went wrong beside them; a document cleared in Linear
      // is no notes at all, and one that left Linear says so.
      if (doc) {
        // The cache file first, from disk, before Linear is asked: the section paints the notes it holds without waiting
        // for a network call. Nothing is known of the document yet, so the file is no Upload's until the read says
        // Linear has none (files.js's notesSection).
        const held = await this.cachedNotes(n);
        if (!current(this.reads, id, read)) return;
        this.files[id] = { ...this.files[id], dir, on, doc: true, notes: notesBody(held ?? ""), reading: true,
          url: had?.url ?? null, error: null, gone: had?.gone ?? false, missing: had?.missing ?? null,
          local: null, checked: false };
        cx.notify();
        // Then Linear: the answer writes the document over the cache (`cc-task.mjs docread`), and the section shows it.
        const docRead = await this.readDoc(doc, n);
        // The local file the notes had before they went to Linear, while there is one: it is the Notes section's
        // Upload, and it is read here so that a file that is gone takes its action with it.
        const local = await this.localNotes(n);
        if (!current(this.reads, id, read)) return;
        next = docRead?.error
          ? { ...this.files[id], error: docRead.error, reading: false, local, checked: true }
          : { ...this.files[id], notes: notesBody(docRead.text ?? ""), url: docRead.doc?.url ?? null, docId: docRead.doc?.id ?? null,
            docParent: docRead.doc?.parent ?? null, docParentId: docRead.doc?.parentId ?? null,
            error: null, gone: Boolean(docRead.missing && had?.url), missing: Boolean(docRead.missing), cacheError: docRead.cacheError ?? null,
            legacy: Boolean(docRead.legacy), unknown: Boolean(docRead.unknown), foreign: Boolean(docRead.foreign),
            reading: false, local, checked: true };
      } else if (dir) {
        const md = await readTextFile(`${dir}/${n.file}`, { on }).catch(() => null);
        // A terminal whose notes are still a section of its space's old file has them there, until its own file is made.
        const old = md === null && n.legacy && n.terminal ? await readTextFile(`${dir}/${n.legacy}`, { on }).catch(() => null) : null;
        // The owner-qualified path can hold an old naming rule's file for another task: it is left as it is, and not
        // shown as this task's notes.
        const foreign = md !== null && unmarkedKind(md, n.github) === "foreign";
        next = { dir, on, src, legacy: foreign, notes: foreign ? "" : notesBody(old === null ? md : keptNotes(old, n.terminal)) };
      } else {
        next = { dir, on, src, notes: "" };
      }
      // An answer that arrives after a later read was opened, or after a write opened one of its own, is not the notes
      // as they are: a read that saw no document may not put the row's Create back over the document made since.
      if (!current(this.reads, id, read)) return;
      this.files[id] = next;
      cx.notify();
    });
    return this.files[id];
  }

  // The summary the task has in its checkout, read from `<root>/.agents/tasks/.summary/<key>.json` of the machine the
  // lead agent is on, and kept under that file (files.js's summaryCacheId): a lead that moves to another checkout has
  // another summary, and a task with no repo has none. What it last had is shown until the read is done.
  summaryOf(cx, n) {
    const id = summaryCacheId(n);
    if (!id) return null;
    const dir = `${n.root}/.agents/tasks`, on = n.machine ?? null, had = this.summaries[id];
    if (had && !had.stale) return had.summary;
    if (!had?.reading) {
      this.summaries[id] = { ...had, dir, on, doc: Boolean(docOn() && n.doc), reading: true, stale: false };
      spawn(cx, async (cx) => {
        const json = await readTextFile(`${dir}/.summary/${n.key}.json`, { on }).catch(() => null);
        let summary = null;
        try { summary = json ? JSON.parse(json) : null; } catch {}
        this.summaries[id] = { dir, on, doc: Boolean(docOn() && n.doc), summary, stale: false };
        cx.notify();
      });
    }
    return had?.summary ?? null;
  }

  // The notes file a document's notes are cached in, read where it is and before Linear is asked: the section's first
  // paint comes from here, with no network call in it. A generated cache that names other notes — two tasks whose notes
  // files share a name — is not this task's notes, and is not shown. A terminal's notes still in its space's old file
  // are not this cache either: what is shown first is the file the document's read refreshes.
  async cachedNotes(n) {
    if (!n.root) return null;
    const dir = `${n.root}/.agents/tasks`, on = n.machine ?? null;
    const [text, mark] = await Promise.all([
      readTextFile(`${dir}/${n.file}`, { on }).catch(() => null),
      readTextFile(`${dir}/${cacheMarkFile(n.file)}`, { on }).catch(() => null),
    ]);
    let cache = null;
    try { cache = mark ? JSON.parse(mark) : null; } catch { cache = null; }
    // A GitHub task's unmarked file may be one the naming rule this change replaces made for another task, at a path
    // the two rules share. The same classifier the read uses says whether the file names this task: only then is it
    // shown before Linear answers — a foreign or untellable one waits for the read.
    return firstPaintFile(text, cache, n.github, notesLookupOwns(cache?.lookup, n, docOn(), docTeam()));
  }

  // A task's notes kept in a Linear document, read by `cc-task.mjs docread` here, with the file they are cached in: the
  // document is Linear's own, so there is no folder to watch, and no editor the section opens (Open in Linear is where a
  // document is written). The answer says what the section shows (`text`), whether the read wrote the cache file, and
  // whether this file is another task's (`legacy`, `unknown`, `foreign`), the document gone, or none at all.
  async readDoc(doc, n) {
    const r = await taskScript("docread", { doc, id: filesId(n), root: n.root, file: n.file, heading: n.heading,
      terminal: n.terminal, legacy: n.legacy, github: n.github, on: n.machine ?? null }, { timeout: 60_000 })
      .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
    const said = (r.code === 0 ? r.stdout : r.stderr || r.stdout || "Notes failed").trim().split("\n").pop();
    if (r.code !== 0) return { error: said };
    try { return JSON.parse(said); } catch { return { error: said }; }
  }

  // The notes file a task kept before its notes went to Linear, read where it is: `{ text, title }`, `title` whether the
  // text is the whole file, whose first line is the title the document already has, or the section a space's old file
  // kept for the terminal, whose headings are the notes' own. The Notes section's Upload offers itself while there is
  // notes to send, and nothing is uploaded without the click that reads them again.
  async localNotes(n) {
    if (!n.root) return null;
    const dir = `${n.root}/.agents/tasks`, on = n.machine ?? null;
    const md = await readTextFile(`${dir}/${n.file}`, { on }).catch(() => null);
    if (md !== null) return { text: md, title: true };
    const old = n.legacy && n.terminal ? await readTextFile(`${dir}/${n.legacy}`, { on }).catch(() => null) : null;
    return old === null ? null : { text: keptSection(old, n.terminal), title: false };
  }

  // The notes as a line to paste into an agent's terminal, which is where the task's work is done. The clipboard is
  // this app's own: pasting happens there, not through a shell here or on another computer. Notes kept in a Linear
  // document are pasted as the document's address, or its name until there is an address to paste.
  copyPrompt(n, cx) {
    // A GitHub task's file is classified now, not from what the panel last read: the row may be drawn before the disk
    // read answered, or from a file replaced since, and an old naming rule's file for another task is no prompt.
    if (!docOn() && n.github) return this.copiedPrompt(n, cx, true);
    this.copiedPrompt(n, cx, false);
  }

  copiedPrompt(n, cx, check) {
    if (!check) return this.writePrompt(n, cx);
    spawn(cx, async (cx) => {
      // Read where the notes are: the check runs on the machine the panel's own read came from, another one included.
      const where = { root: n.root, file: n.file, terminal: n.terminal, legacy: n.legacy, on: n.machine ?? null };
      const r = await taskScript("doccheck", where, { timeout: 15_000 })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      const said = (r.code === 0 ? r.stdout : r.stderr || r.stdout || "the notes file could not be read").trim().split("\n").pop();
      let held = null;
      try { held = r.code === 0 ? JSON.parse(said) : null; } catch { held = null; }
      // Fail closed: a file that cannot be read now is not vouched for, and another task's is never copied.
      if (!held) return this.say(cx, n, `The notes file could not be checked: ${said}`, { error: true, command: "prompt" });
      if (held.text !== null && unmarkedKind(held.text, n.github) === "foreign")
        return this.say(cx, n, "The file at this path was made for another task by the naming rule this change replaces: there is no prompt to copy from it.", { error: true, command: "prompt" });
      this.writePrompt(n, cx);
    });
  }

  writePrompt(n, cx) {
    const doc = docOn() && n.doc ? { ...n.doc, url: this.files[filesId(n)]?.url ?? null } : null;
    cx.write_to_clipboard(promptOf(n, focusedCwd(), doc));
    this.say(cx, n, "Copied the prompt.", { command: "prompt" });
  }

  // What the details panel says after an action it took there, kept with when it was said: a confirmation is taken
  // away once its moment has passed, a failure stays until another action on that task replaces it (notice.js). Storing
  // it does not redraw the view, so it is invalidated here for the notice to show, and again when the moment passes.
  // `id` is the notes it is said about: the ones the action ran for, which are the row's own unless the settings moved.
  say(cx, n, text, { error = false, command, id = filesId(n) }) {
    const at = Date.now();
    this.message[id] = { text, error, command, at };
    cx.notify();
    if (error) return;
    spawn(cx, async (cx) => {
      await cx.sleep(CONFIRM_MS);
      if (this.message[id]?.at === at) { delete this.message[id]; cx.notify(); }
    });
  }

  // The Notes row's own action while the task has no document: `cc-task.mjs notes` makes the one the settings' hierarchy
  // puts the notes in, and the row that was clicked reports it rather than Linear opening — the Notes section's Open in
  // Linear stays how a document is written. It asks as Open does, so an agent on no task with its space's documents to
  // carry on with is offered those first, and nothing is made before that is answered. The team it asks for is the one
  // the row is about, so that a team changed while the answer is being picked refuses the write instead of making a
  // document in another team, which the row would then keep the address of under this one.
  createNotes(cx, n) {
    const team = docTeam();
    return this.script(cx, n, "notes", { ...notesArgs(n, { omit: this.notesInUse(n, true), create: true, team }, docOn()), ...notesPlace(n) }, undefined,
      { create: true, team });
  }

  // The Notes section's Upload: the notes file, read by `cc-task.mjs docupload` where the file is — another computer's
  // too — and written into the task's document, appended to what it holds and into a new document when Linear has none.
  // Only a click runs this: opening a task or its Notes uploads nothing, and the file is left as it is. The answer is
  // said in the notes' body, so the section is opened first when it is folded away: a write whose result cannot be seen
  // is no better than no result.
  upload(cx, n) {
    if (this.closed.notes) { this.closed.notes = false; localStorage.setItem("closed", JSON.stringify(this.closed)); }
    const team = docTeam();
    return this.script(cx, n, "docupload", { doc: n.doc, id: filesId(n), root: n.root, file: n.file, heading: n.heading,
      terminal: n.terminal, legacy: n.legacy, github: n.github, on: n.machine ?? null, ...(team ? { team } : {}) }, 120_000, { upload: true, team });
  }

  // The Notes section's Move: the ticket's document moved under the document its key's prefix names, from the project
  // document the rule this change replaces named, where a read found it and the section says so. The document the read
  // answered is named to the command — its id, and the id of the parent it was under — so that the move is about the
  // document the user saw and not another of the same title that appeared since; one that changed, or that clashes with
  // a document the prefix already has, is refused with the section saying so. Nothing moves without this click — not a
  // read, not Open notes, not Upload — and the one document moved is this ticket's own. The answer is said in the notes'
  // body, so the section is opened first when it is folded away.
  move(cx, n) {
    if (this.closed.notes) { this.closed.notes = false; localStorage.setItem("closed", JSON.stringify(this.closed)); }
    const team = docTeam(), found = this.files[filesId(n)] ?? {};
    const from = found.docId ? { id: found.docId, parentId: found.docParentId ?? null, url: found.url ?? null } : null;
    return this.script(cx, n, "docmove", { doc: n.doc, from, ...(team ? { team } : {}) }, 60_000, { team });
  }

  // A document the notes have, kept under the notes it was made for before they are read again: the row names its
  // address at once, so a read that fails leaves it there rather than offering to make it once more, and whatever read
  // was in the air can no longer land over it (reads.js). It is never kept under the settings as they are now: a team or
  // a provider changed under the request is other notes, and another row.
  keepDoc(id, doc) {
    opened(this.reads, id);
    this.files[id] = { ...this.files[id], doc: true, url: doc.url ?? null, ...(doc.parent === undefined ? {} : { docParent: doc.parent }),
      ...(doc.id === undefined ? {} : { docId: doc.id }), ...(doc.parentId === undefined ? {} : { docParentId: doc.parentId }),
      error: null, gone: false, missing: false, reading: false, stale: true };
  }

  // The document a Notes row's create made, from the panel itself or from the notes picker, and the words an Upload's
  // answer leaves: the document is kept under the notes the request ran for, and the words are said where they belong
  // (files.js's saidAt).
  completed(cx, n, { id, doc = null, text = "", error = false, command = "create" }) {
    if (doc) this.keepDoc(id, doc);
    if (text) this.say(cx, n, text, { error, command, id: saidAt({ id, live: filesId(n), error }) });
  }

  // What the notes picker left for the panel (shared `NOTES_MADE`): the document it made, under the notes the request ran
  // for, and the words the Properties row that asked for it says. Taken here, where the row and the cache are; the read
  // `load` starts next shows the notes.
  tookMade(cx, n) {
    const made = shared(NOTES_MADE);
    if (!made || made.key !== n.key) return;
    setShared(NOTES_MADE, {});
    this.completed(cx, n, made);
  }

  // cc-task.mjs does the file work, on another machine when `on` names it: `notes` makes the file before the editor
  // opens it, `summarize` is one Haiku run over the agent's transcript since the last summary, `clear` deletes the
  // summary. Notes kept in a Linear document open there instead: Linear's own editor is where a document is written.
  // `create` is the Notes row making that document — it opens nothing, and the row says what Linear did — and `team` is
  // the team it asked for: both say which notes this request is for, and the cache it completes into is that one's.
  // `upload` is the Notes section writing the local file's text into the document: the words are said there, and the
  // document the answer names is kept so that a read that failed cannot take its address away.
  script(cx, n, command, arg, timeout, { create = false, upload = false, team = "" } = {}) {
    const id = create ? notesCacheId(n, true, team) : filesId(n);
    if (this.running[id]) return;
    this.running[id] = create ? "create" : command;
    delete this.message[id];
    cx.notify();
    spawn(cx, async (cx) => {
      const r = await taskScript(command, arg, { timeout })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      delete this.running[id];
      const said = (r.code === 0 ? r.stdout : r.stderr || r.stdout || `${command} failed`).trim().split("\n").pop();
      let done = null;
      if (command === "notes") {
        // An agent without a task may have none of its own yet, and files of its space to carry on with: the popup
        // picks one, and the file it names is renamed for this terminal. The path is spelled here as it always was: Git
        // gives a Windows root with slashes, and a tab's editor should be handed the file it was handed before.
        let made = null;
        try { made = r.code === 0 ? JSON.parse(said) : null; } catch { /* not JSON: a file was made */ }
        done = notesAnswer({ answer: made, error: r.code === 0 ? null : said, create });
        if (done.offers) this.offerNotes(n, id, team, done.offers, create);
        else if (done.made) this.completed(cx, n, { id, doc: done.made, text: done.text });
        else if (done.open) this.openDoc(cx, n, done.open);
        // A document asked for that is there already, and there is none: nothing was made. The panel reads again, which
        // is what offers Upload, and says what Linear has.
        else if (done.missing) {
          // Asked for a document that is not there, and nothing was made: the panel reads again, which is what offers
          // Upload where there is none, and says what Linear has — or why a document was not made over the notes here.
          this.say(cx, n, done.text || "Linear has no document for these notes yet.", { error: create, command: create ? "create" : "notes" });
        }
        else if (done.file) await this.edit(`${n.root}/.agents/tasks/${n.file}`, n.root, `Notes: ${n.file.replace(/\.md$/, "")}`, n.machine && n.agent.space, n.machine ?? null);
        else this.say(cx, n, done.error, { error: true, command: create ? "create" : command });
      } else if (command === "docupload") {
        // What went into Linear, or why nothing did, said in the Notes section that asked (files.js's uploadAnswer).
        let made = null;
        try { made = r.code === 0 ? JSON.parse(said) : null; } catch { /* not JSON: the failure is said as it came */ }
        done = uploadAnswer({ answer: made, error: r.code === 0 ? null : said });
        this.completed(cx, n, { id, doc: done.doc, text: done.text, error: Boolean(done.error), command: "upload" });
      } else if (command === "docmove") {
        // Where the document is now, or why it is where it was, said in the Notes section that asked (files.js's
        // moveAnswer). The answer names the document as it is under the prefix: kept, so that the row's address stays if
        // the read below fails, and the section stops saying the notes are under the old parent.
        let moved = null;
        try { moved = r.code === 0 ? JSON.parse(said) : null; } catch { /* not JSON: the failure is said as it came */ }
        done = moveAnswer({ answer: moved, error: r.code === 0 ? null : said });
        this.completed(cx, n, { id, doc: done.doc, text: done.text, error: Boolean(done.error), command: "move" });
      } else if (said) this.say(cx, n, said, { error: r.code !== 0, command });
      // What the panel knew of the notes is read again below: a document the row just made is kept so that the row names
      // it, and a create that failed leaves Linear with no document still, so the row keeps offering to make one rather
      // than a read that fails on the same setting taking the offer away. An upload or a move keeps the document it
      // named, so that a read that failed leaves its address in the row rather than the name of notes that are there.
      // Everything else is read as it now is.
      const keep = Boolean(done?.made) || upload || command === "docmove" || (create && Boolean(done?.error));
      if (!keep) delete this.files[id];
      delete this.summaries[summaryCacheId(n)];
      cx.notify();
    });
  }

  // `exec` replaces the shell Herdr starts programs under, so quitting the editor closes its tab; Windows' PowerShell
  // has none, so the editor runs in the shell and that exits with it. A file on another computer opens in a tab of
  // `space`, one of that computer's, or in a new space on `machine` once that space is gone (its agent closed and its
  // tab taken away), and asks that computer's own shell for the argv that closes its tab (`shells.js`); one that
  // doesn't answer gets the argv as it always has here, unwrapped, so a probe can't keep a note from opening. A file
  // here gets a tab of a space here instead (`open.js`), which may not be the shown space, and asks nothing.
  async edit(file, folder, name, space, machine = null) {
    const editor = (shared("cc.settings")?.notes?.editor ?? "").trim().split(/\s+/).filter(Boolean);
    const argv = editorArgv(editor, file);
    const wrapped = await noteArgv(argv, machine, windowsHost, windowsOn);
    if (!machine) {
      const [command, args] = openHere(spaces(), wrapped, folder, name);
      run(command, args);
      return;
    }
    // That machine's spaces are read now, once it has answered, not before the probe: one closed while it was out is
    // gone, and a tab asked for by its id would never come back, where a new space still opens the note.
    const there = space && spaces().some((s) => s.id === space && (s.machine ?? null) === machine) ? space : null;
    if (there) run("tab.new", { space: there, folder, argv: wrapped, name });
    else run("space.new", { machine, folder, argv: wrapped, tab: name });
  }

  // Open in Linear (Open notes for a file's notes): the document in Linear, where it is written, or the file in the
  // editor. A document is only made where the panel's own read has found that Linear has none and the notes have
  // nothing to send: an ask from a panel that does not know yet — a read in the air, or one that failed — is for a
  // document that is there already, so that no empty one is made under notes that have not been seen.
  openNotes(cx, n) {
    const known = this.files[filesId(n)];
    // Only a read that found no document, with the notes here read in the same pass, may ask for one to be made: anything
    // else asks for a document that is there already (`existing`), and cc-task.mjs refuses to make one over notes it
    // finds at their place however this panel got there.
    const docs = docOn() && Boolean(n.doc);
    const make = docs && Boolean(known?.checked) && known?.missing === true;
    return this.script(cx, n, "notes", { ...notesArgs(n, { omit: this.notesInUse(n) }, docOn()),
      ...(docs ? notesPlace(n) : {}), ...(docs && !make ? { existing: true } : {}) });
  }

  // Opens a Linear document in the browser, which is where one is written: a document's own address, and nothing else.
  openDoc(cx, n, doc) {
    const url = /^https?:\/\//i.test(String(doc?.url ?? "")) ? doc.url : null;
    if (url) return browse(url);
    this.say(cx, n, "Linear gave the notes document no address to open.", { error: true, command: "notes" });
    return null;
  }

  // The notes files or documents another agent is still working in (files.js's busyNotes): not ones a terminal with
  // none of its own is offered to carry on with. `documents` is what the ask is about, which is the settings unless
  // the Notes row's Create is asking: its answer cannot be files however the settings moved.
  notesInUse(n, documents = docOn()) {
    return busyNotes(n, { agents: agents(), spaces: spaces(), notes: shared("cc.settings")?.notes, documents });
  }

  // An agent without a task whose own notes are not there yet, and whose space has some: the popup picks one to carry
  // on with, and it takes this terminal's name where it lives (`cc-task.mjs` does it, here or on its machine). `create`
  // is the Notes row asking for a document rather than for one to be opened: what the popup makes is that row's, and
  // goes there (see `leftNotes`). `id` and `team` are the notes the request was made for, which the popup answers with:
  // the settings may name another team, or files, by the time it does, and the command refuses that rather than making
  // a document the panel would keep under the wrong address.
  offerNotes(n, id, team, files, create = false) {
    openOverlay({ mod: "cc-tasks", kind: "popup", width: 360, height: 330, props: { notes: { n, id, team, files, create } } });
  }

  // The file picked takes this terminal's name, and the editor opens on it: the `notes` the panel asks for, run from
  // the popup, which has no panel under it to report in. "Start a new file" writes one for this terminal. The popup is
  // kept until the file is there, as the others are while what they asked for is under way. A document picked is
  // renamed the same way, and opens in Linear, which is where a document is written — unless the Notes row asked for the
  // document rather than for it to be opened: then nothing opens, and what the popup made is left for that row.
  takeNotes(cx, choice) {
    if (!choice || this.busy) return;
    const { n, id, team, create } = props().notes;
    // The document was named when the picker opened. If the machine settings moved since — a name cleared, renamed or
    // mapped elsewhere — that title is not one this terminal or the panel finds now, and renaming into it would put the
    // notes where nothing reads them: refuse, and ask for the picker again under the settings as they are. A file pick
    // is no document, and none of this is about it.
    if (pickDocs(props().notes) && !pickerDocIsCurrent(n, shared("cc.settings")?.notes)) {
      closeOverlay(props().overlay);
      return notify({ title: "The notes didn't open", level: "error", timeout: 20_000,
        body: "The machine name these notes go by changed while the picker was open: open them again to pick under the new name." });
    }
    this.busy = true;
    cx.notify();
    spawn(cx, async () => {
      // The offer is answered with the space as it is now, not as it was when the popup opened: a document another agent
      // has taken since is no longer this terminal's to take, and one renamed since is not the one this row named. What
      // the notes are is the ask's own, though: a Create goes on asking for a document (`create` in notesArgs) for the
      // team it was made in if the settings moved while this was open, and cc-task.mjs refuses that rather than writing
      // files or a document of another team nobody asked for. `pick: false` is the answer to the offers — the space's
      // documents were offered and this one was chosen from them, or "Start a new document" asked for none of them.
      const r = await taskScript("notes", { ...notesArgs(n, {
        pick: false, omit: this.notesInUse(n, create || docOn()), create, team,
        from: choice.fresh ? null : (choice.id ?? choice.file), fromTitle: choice.fresh ? null : (choice.title ?? choice.label),
      }, docOn()), ...notesPlace(n) })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      closeOverlay(props().overlay);
      const said = (r.code === 0 ? r.stdout : r.stderr || r.stdout || "notes failed").trim().split("\n").pop();
      let made = null;
      try { made = r.code === 0 ? JSON.parse(said) : null; } catch { /* not JSON: a file was made */ }
      const done = notesAnswer({ answer: made, error: r.code === 0 ? null : said, create });
      // The row that asked for this document is not this popup's: its words and the document are left where that view
      // reads them, and the popup opens nothing.
      if (create) return this.leftNotes(n, id, done);
      if (done.error) return notify({ title: "The notes didn't open", body: done.error, level: "error", timeout: 20_000 });
      if (done.missing) return notify({ title: "The notes didn't open", level: "error", timeout: 20_000,
        body: done.text || "Linear has no document for these notes yet." });
      if (done.open) return this.openDoc(cx, n, done.open);
      await this.edit(`${n.root}/.agents/tasks/${n.file}`, n.root, `Notes: ${n.file.replace(/\.md$/, "")}`, n.machine && n.agent.space, n.machine ?? null);
    });
  }

  // What the popup made, for the view that asked: the Notes row has the words to say and the panel has the cache to keep
  // the document in, and this popup has neither. Shared state is what both read, and setting it re-renders every view,
  // so the row shows the document at once rather than up to a minute later (`tookMade` takes it in). The task's key says
  // which row it is for; `id` is the notes the request ran for, not the settings as they are now.
  leftNotes(n, id, done) {
    setShared(NOTES_MADE, { key: n.key, id, doc: done.made ?? null, text: done.error || done.text || "", error: Boolean(done.error || done.missing) });
  }

  // The Create ticket dialog: where the ticket goes (what settings name, else what was used last, else for Jira the
  // project most of your sprint is in), and a title and description that are drafted as it opens.
  initCreate(cx) {
    const settings = shared("cc.settings") ?? {};
    let last = {};
    try { last = JSON.parse(localStorage.getItem("ticket")) ?? {}; } catch {}
    const projects = {};
    for (const issue of shared("cc.jira")?.issues ?? []) { const key = issue.identifier.split("-")[0]; projects[key] = (projects[key] ?? 0) + 1; }
    const usual = Object.entries(projects).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    this.targets = ["linear", "jira"].filter((name) => settings[name]?.enabled !== false && settings[name]?.ready);
    this.provider = this.targets.includes(last.provider) ? last.provider : this.targets[0] ?? null;
    this.team = InputState.new({ placeholder: "ENG", value: settings.create?.linear?.team || last.team || "" });
    this.project = InputState.new({ placeholder: "SC", value: settings.create?.jira?.project || last.project || usual });
    this.type = InputState.new({ placeholder: "Task", value: last.type || settings.create?.jira?.type || "Task" });
    this.heading = InputState.new({ placeholder: "Title" });
    // No `rows`: the 270 px box below is its height, as in Start's first message.
    this.body = TextareaState.new({ placeholder: "Description" });
    for (const input of [this.team, this.project, this.type, this.heading]) input.on("change", (_e, cx) => cx.notify());
    this.handle = cx.focus_handle();
    spawn(cx, async () => setShared("cc.create.meta.request", { at: Date.now(), project: this.project.value().trim().toUpperCase() }));
    this.draft(cx);
  }

  // One run over the agent's transcript (cc-task.mjs draft), by the agent and model settings' ai.ticket names. It
  // fills only what you haven't written yourself.
  draft(cx) {
    if (this.drafting) return;
    const c = props().create;
    this.drafting = true;
    this.error = "";
    spawn(cx, async (cx) => {
      const r = await taskScript("draft", { agent: c.app, cwd: c.cwd, terminal: c.terminal ?? c.address, on: c.machine, title: c.title, notes: c.notes, ai: shared("cc.settings")?.ai?.ticket }, { timeout: 240_000 })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      this.drafting = false;
      let made = null;
      try { made = r.code === 0 ? JSON.parse(r.stdout.trim().split("\n").pop()) : null; } catch {}
      if (!made) this.error = (r.stderr || r.stdout || "The draft failed").trim().split("\n").pop();
      else {
        if (!this.heading.value().trim()) this.heading.set_value(made.title);
        if (!this.body.value().trim()) this.body.set_value(made.description);
      }
      cx.notify();
    });
  }

  ticket() {
    const jira = this.provider === "jira";
    return { provider: this.provider, title: this.heading.value().trim(), description: this.body.value().trim(),
      ...(jira ? { project: this.project.value().trim().toUpperCase(), type: this.type.value().trim() } : { team: this.team.value().trim().toUpperCase() }) };
  }

  // Creating is cc-sync's: it has the tokens. The dialog stays until it says how it went, so a refusal keeps your text.
  send() {
    const ticket = this.ticket(), id = `${Date.now()}`;
    localStorage.setItem("ticket", JSON.stringify({ provider: ticket.provider, team: this.team.value().trim(), project: this.project.value().trim(), type: this.type.value().trim() }));
    setShared("cc.create.jobs", [...(shared("cc.create.jobs") ?? []), { id, at: Date.now(), address: props().create.address, ...ticket }]);
    this.sent = id;
    this.error = "";
  }

  // The Standup dialog: the last standup made (one older than STANDUP_FRESH is made again at once), and for its Jira
  // tickets what cc-sync says of their time tracking and the time you logged on them in the window.
  initStandup(cx) {
    const carry = props().standup?.carry ?? null;
    this.handle = cx.focus_handle();
    this.zoomed = Boolean(props().standup?.zoomed);
    this.tableOpen = localStorage.getItem("standupTable") !== "closed";
    this.span = carry?.span ?? "hours";
    this.report = null;
    this.generating = false;
    this.error = "";
    this.said = "";
    // { <ticket key>: { input, ticked } } for the Jira tickets assigned to you that track time, once cc-sync has said so.
    this.logs = {};
    // What the dialog this one replaced had typed and ticked: { <ticket key>: { value, ticked } }, put back once.
    this.carried = carry?.logs ?? null;
    this.unfolded = new Set(carry?.unfolded ?? []);
    // The worklog jobs sent from here, by id, to their ticket.
    this.sent = carry?.sent ?? {};
    this.meta = null;
    spawn(cx, async (cx) => {
      await this.loadStandup(cx);
      if (!carry && (!this.report || Date.now() - (this.report.madeAt ?? 0) > STANDUP_FRESH)) this.generate(cx);
    });
  }

  zoomStandup() {
    const logs = Object.fromEntries(Object.entries(this.logs).map(([key, l]) => [key, { value: l.input.value(), ticked: l.ticked }]));
    localStorage.setItem(STANDUP_ZOOM, this.zoomed ? "0" : "1");
    openStandup({ span: this.span, unfolded: [...this.unfolded], logs: { ...this.carried, ...logs }, sent: this.sent });
    closeOverlay(props().overlay);
  }

  async loadStandup(cx) {
    const text = await readTextFile(STANDUP_FILE()).catch(() => null);
    let report = null;
    try { report = text ? JSON.parse(text) : null; } catch { /* a file being written is read again after */ }
    this.report = report;
    this.logs = {};
    this.askWorklogs(cx);
    cx.notify();
  }

  // cc-sync reads the Jira side; the fields are made when it answers, with what is left to log: the time active less
  // what you logged in the window, rounded up.
  askWorklogs(cx, extra = null) {
    if (!extra) this.meta = null;
    const rows = this.shownRows();
    const keys = extra ?? rows.filter((r) => r.provider === "jira").map((r) => r.key);
    const linear = extra ? [] : rows.filter((r) => r.provider === "linear" && (r.unlisted || !r.title)).map((r) => r.key);
    if (!keys.length && !linear.length) { this.metaId = null; return; }
    const id = extra ? `${this.meta.id}-jira` : `${Date.now()}`;
    this.metaId = id;
    setShared("cc.worklog.request", { id, keys, linear, since: this.report.since });
    spawn(cx, async (cx) => {
      for (let i = 0; i < 240 && this.metaId === id; i++) {
        const meta = shared("cc.worklog.meta");
        if (meta?.id === id) {
          this.meta = extra ? { ...meta, linear: this.meta.linear, issues: { ...this.meta.issues, ...meta.issues } } : meta;
          if (!extra) this.logs = {};
          const rows = this.shownRows();
          const round = (Number(shared("cc.settings")?.standup?.roundMinutes) || 0) * MINUTE;
          for (const r of rows) {
            const info = meta.issues?.[r.key];
            if (!canLog(info)) continue;
            const left = roundUp(Math.max(0, r.activeMs - info.mineSeconds * 1000), round), kept = this.carried?.[r.key];
            const input = InputState.new({ placeholder: "0m", value: kept ? kept.value : left >= MINUTE ? formatDuration(left / 1000) : "" });
            input.on("change", (_e, cx) => cx.notify());
            this.logs[r.key] = { input, ticked: kept ? kept.ticked : left >= MINUTE };
          }
          // A title just fetched from Linear can name another Jira ticket. Keep the first fields usable while it loads.
          const more = linear.length && meta.ready && !meta.error ? rows.filter((r) => r.provider === "jira" && !keys.includes(r.key)).map((r) => r.key) : [];
          if (more.length) this.askWorklogs(cx, more);
          else this.carried = null;
          return cx.notify();
        }
        await cx.sleep(250);
      }
      if (this.metaId === id) this.carried = null;
    });
  }

  // What cc-task.mjs standup is asked: the window, the machines to read, and what the sidebar knows that ties a
  // transcript to a task — the tasks, the agents' links by hand and the folders they work in, and their repos' remotes.
  standupArgs() {
    const settings = shared("cc.settings") ?? {}, s = settings.standup ?? {};
    const until = Date.now(), hours = this.span === "72" ? 72 : Number(s.hours) > 0 ? Number(s.hours) : 24;
    const since = this.span === "last" && this.report?.until ? this.report.until : until - hours * 3_600_000;
    const tasks = this.allTasks(), byCwd = shared("cc.repos")?.byCwd ?? {};
    const links = {}, homes = {}, slugs = {}, mixed = new Set(), shown = {};
    for (const task of tasks) {
      const key = task.item ? label(task.item) : null;
      if (key) shown[task.key] = key;
      for (const a of [...task.agents, ...(task.closed ?? [])]) {
        if (!a.cwd) continue;
        const where = `${a.machine ?? ""}:${a.cwd}`;
        if (a.link) { if (links[where] && links[where] !== a.link) mixed.add(where); else links[where] = a.link; }
        if (key) { if (homes[where] && homes[where] !== key) mixed.add(where); else homes[where] = key; }
        const repo = byCwd[repoKey(a.cwd, a.machine)];
        if (repo?.slugs) slugs[where] = repo.slugs;
      }
    }
    // A folder two tasks' agents share says nothing of which one a transcript there was for.
    for (const where of mixed) { delete links[where]; delete homes[where]; }
    const stages = manual(), named = (id) => stages.find((x) => x.id === id)?.name ?? (id === "todo" ? "To do" : id);
    const moves = Object.entries(shared("cc.stage") ?? {})
      .filter(([key, c]) => shown[key] && c?.at >= since && c.stage !== NO_STAGE)
      .map(([key, c]) => ({ key: shown[key], name: named(c.stage), at: c.at }));
    return { since, until, machines: [null, ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name)],
      tasks: tasks.filter((x) => x.item).map((x) => ({ key: label(x.item), title: x.title, item: slimItem(x.item) })),
      prefixes: Object.fromEntries(tasks.filter((x) => x.item && /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(x.item.identifier))
        .map((x) => [x.item.identifier.split("-")[0].toUpperCase(), x.item.provider])),
      links, homes, slugs, stages: moves, gapMinutes: Number(s.gapMinutes) || 15, padMinutes: Number(s.padMinutes) || 0,
      filter: { include: s.include ?? [], exclude: s.exclude ?? [] }, prs: knownPrs(), ai: settings.ai?.standup };
  }

  generate(cx) {
    if (this.generating) return;
    this.generating = true;
    this.error = "";
    this.said = "";
    cx.notify();
    spawn(cx, async (cx) => {
      // The agents Herdr closed are known a moment after the window opens.
      for (let i = 0; i < 20 && !this.settled; i++) await cx.sleep(250);
      const r = await taskScript("standup", this.standupArgs(), { timeout: 900_000 })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      this.generating = false;
      const said = (r.code === 0 ? r.stdout : r.stderr || r.stdout || "The standup failed").trim().split("\n").pop();
      if (r.code === 0) { this.said = said === "Standup written." ? "" : said; await this.loadStandup(cx); }
      else this.error = said;
      cx.notify();
    });
  }

  // The report's rows as the dialog shows them: with the title, link and state the trackers gave for a ticket the
  // sidebar doesn't list, and without one settings' include and exclude rules leave out once its labels are known.
  shownRows() {
    const settings = shared("cc.settings") ?? {};
    return timeRows(this.report?.rows ?? [], { jira: shared("cc.jira")?.issues, jiraProjects: this.report?.jiraProjects,
      meta: this.meta, filter: settings.standup, ignore: settings.ignore });
  }

  // The rows ticked, with their time as typed: { row, seconds } (seconds null when it doesn't read).
  ticked(rows = this.shownRows()) {
    return rows.filter((r) => this.logs[r.key]?.ticked).map((r) => ({ row: r, seconds: parseDuration(this.logs[r.key].input.value()) }));
  }

  // Logging is cc-sync's: it has the token. Each ticket is one worklog, ending when its last span of work did, with its
  // done lines as the comment unless settings' standup.comment is false. The Jira side is read again once all are in.
  logTime(cx) {
    const comment = shared("cc.settings")?.standup?.comment !== false, now = Date.now();
    const jobs = this.ticked().filter((x) => x.seconds > 0).map(({ row, seconds }) => ({ id: `${now}-${row.key}`, key: row.key, seconds,
      started: Math.min(row.lastEnd || now, now) - seconds * 1000, comment: comment ? (row.done ?? []).map((d) => `- ${d}`).join("\n") : "" }));
    if (!jobs.length) return;
    for (const job of jobs) this.sent[job.id] = job.key;
    setShared("cc.worklog.jobs", [...(shared("cc.worklog.jobs") ?? []), ...jobs]);
    spawn(cx, async (cx) => {
      for (let i = 0; i < 480 && jobs.some((j) => !shared("cc.worklog.results")?.[j.id]); i++) await cx.sleep(250);
      this.askWorklogs(cx);
      cx.notify();
    });
  }

  standupView(t) {
    const report = this.report, meta = this.meta, results = shared("cc.worklog.results") ?? {}, rows = this.shownRows();
    // Made again from the rows, so a ticket's title the tracker gave later is in it, and a ticket left out is not.
    const markdown = report ? standupMarkdown(rows, report.other, [...knownPrs(), ...(report.prs ?? [])]) : "";
    const room = (globalThis.window?.viewport_size?.().height ?? 900) / (Number(appSettings()?.zoom) || 1);
    // The body's height: what a dialog may take (Herdr keeps 8% of the window free above and below) or, zoomed, the
    // dialog's own 92%, less the header and the foot. The report takes what the time table leaves, or all of it.
    const cap = Math.max(160, Math.round(room * (this.zoomed ? 0.92 : 0.84)) - 150);
    const reportHeight = !this.tableOpen ? cap - 60 : this.zoomed ? Math.round(cap * 0.55) : Math.min(320, Math.round(cap * 0.45));
    const pending = Object.keys(this.sent).filter((id) => !results[id]);
    const ticked = this.ticked(rows), bad = ticked.find((x) => !(x.seconds > 0));
    const total = ticked.reduce((sum, x) => sum + (x.seconds > 0 ? x.seconds : 0), 0);
    const fmt = (ms) => (ms > 0 ? formatDuration(ms / 1000) : "—");
    const heading = (text, extra) => h_flex().pt(4).gap(8).items_center()
      .child(div().text_size(10.5).font_medium().text_color(t.dim).child(text)).child(div().flex_1()).when(Boolean(extra), (el) => el.child(extra));
    const chip = (id, text) => div().id(`span-${id}`).flex_none().px(8).py(3).rounded(6).border_1().text_size(11.5).cursor_pointer()
      .border_color(this.span === id ? t.accent : t.border).text_color(this.span === id ? t.accent : t.muted).hover((st) => st.bg(t.hover))
      .on_click(click((_e, cx) => { this.span = id; cx.notify(); })).child(text);
    const button = (id, text, primary, action, enabled = true) => h_flex().id(id).h(32).px(14).items_center().rounded(8).flex_none()
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).opacity(enabled ? 1 : 0.5)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((st) => st.opacity(enabled ? 0.88 : 0.5)).on_click(click((_e, cx) => { if (enabled) { action(cx); cx.notify(); } })).child(text);
    const cell = (w, text, color = t.muted) => div().w(w).flex_none().text_right().text_size(12).text_color(color).child(text);
    const hours = Number(shared("cc.settings")?.standup?.hours) > 0 ? Number(shared("cc.settings").standup.hours) : 24;

    const state = (r) => {
      const sent = Object.entries(this.sent).filter(([, key]) => key === r.key).map(([id]) => results[id] ?? { pending: true }).pop();
      if (!sent) return null;
      if (sent.pending) return div().w(14).flex_none().text_size(12).text_color(t.working).child("…");
      return div().w(14).flex_none().text_size(12).text_color(sent.ok ? t.done : t.blocked).tooltip(sent.ok ? (sent.skipped ? "Already logged" : "Logged") : sent.error)
        .child(sent.ok ? "✓" : "✗");
    };
    const toLog = (r) => {
      const log = this.logs[r.key];
      if (log) {
        const wrong = log.ticked && !(parseDuration(log.input.value()) > 0);
        return Input.new(log.input).w(84).flex_none().h(26).px(7).rounded(6).border_1().border_color(wrong ? t.blocked : t.input).bg(t.background).text_size(12);
      }
      const info = meta?.issues?.[r.key];
      const why = noLogReason(r, meta, { pending: Boolean(this.metaId && meta?.id !== this.metaId), sources: SOURCE });
      return div().w(84).flex_none().text_size(11).text_color(t.dim).truncate()
        .when(why === "not assigned", (el) => el.tooltip(info?.assignee ? `Assigned to ${info.assignee}` : "Not assigned to you"))
        .child(why);
    };
    const row = (r, other = false) => {
      const log = this.logs[r.key], open = this.unfolded.has(r.key || "other"), info = meta?.issues?.[r.key];
      return v_flex().flex_none()
        .child(h_flex().id(`row-${r.key || "other"}`).h(34).px(6).gap(8).items_center().rounded(6).hover((s) => s.bg(t.hover))
          .child(div().id(`tick-${r.key || "other"}`).w(16).h(16).flex_none().flex().items_center().justify_center().rounded(4)
            .when(Boolean(log), (el) => el.border_1().border_color(log.ticked ? t.accent : t.input).cursor_pointer()
              .on_click(click((_e, cx) => { log.ticked = !log.ticked; cx.notify(); }))
              .when(log.ticked, (el) => el.child(svg(ICON("check")).size(12).text_color(t.accent)))))
          .child(h_flex().id(`fold-${r.key || "other"}`).flex_1().min_w(0).gap(6).items_center().cursor_pointer()
            .on_click(click((_e, cx) => { const k = r.key || "other"; if (this.unfolded.has(k)) this.unfolded.delete(k); else this.unfolded.add(k); cx.notify(); }))
            .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
            .when(!other, (el) => el.child(div().id(`key-${r.key}`).flex_none().text_size(12).text_color(t.accent).cursor_pointer()
              .when(Boolean(r.url), (el) => el.hover((s) => s.opacity(0.75)).on_click(click((_e, cx) => { browse(r.url); cx.stop_propagation(); })))
              .child(r.key)))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(other ? t.muted : t.foreground)
              .child(other ? "Other: agents on no ticket" : r.title || "")))
          .child(cell(64, fmt(r.activeMs), t.foreground))
          .child(cell(56, fmt(r.youMs)))
          .child(cell(64, info?.tracking ? fmt(info.mineSeconds * 1000) : ""))
          .child(toLog(r))
          .child(state(r) ?? div().w(14).flex_none()))
        .when(open, (el) => el.child(v_flex().pl(52).pr(6).pb(6).gap(2).text_size(11.5).text_color(t.dim)
          .children(r.pieces.map((p) => div().truncate().child([`${clockOf(p.spans[0][0])}–${clockOf(p.spans[p.spans.length - 1][1])}`, p.agent,
            p.machine ? `on ${p.machine}` : "", p.branch || p.cwd.split("/").pop(), p.via].filter(Boolean).join(" · "))))
          .children(r.commits.map((c) => div().truncate().child(`${clockOf(c.at)} · commit ${c.hash} · ${c.repo} · ${c.subject}`)))));
    };

    const status = this.generating ? "Reading the transcripts on each machine and writing the standup… (1–3 min)"
      : this.error || this.said || (pending.length ? `Logging ${pending.length}…`
        : bad ? `${bad.row.key} needs a time like 1h 30m.`
          : meta?.error ? `Jira: ${meta.error}`
            : meta?.ready === false && rows.some((r) => r.provider === "jira") ? "Set jira.site, email and apiToken in settings to log time."
              : ticked.length ? `Logs ${formatDuration(total)} on ${ticked.length} ticket${ticked.length === 1 ? "" : "s"} as your worklogs. Nothing is sent until you press Log.`
                : "Tick a Jira ticket to log its time.");

    return v_flex().id("cc-standup").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().p(20).gap(10).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().text_size(16).font_semibold().child("Standup"))
        .child(div().w(6))
        .child(chip("hours", `Last ${hours} h`)).child(chip("72", "Last 72 h"))
        .when(Boolean(report?.until), (el) => el.child(chip("last", "Since the last one")))
        .child(div().flex_1())
        .when(Boolean(report), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim)
          .child(`${whenOf(report.since)} – ${whenOf(report.until)}, made ${ago(report.madeAt)}`)))
        .child(div().id("cc-standup-zoom").flex_none().w(26).h(26).flex().items_center().justify_center().rounded(6)
          .opacity(this.generating ? 0.4 : 1).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(this.generating ? "Wait for the standup" : this.zoomed ? "Back to a dialog" : "Zoom the report over the window")
          .on_click(click((_e, cx) => { if (!this.generating) this.zoomStandup(); cx.notify(); }))
          .child(svg(`mods/cc-tasks/${this.zoomed ? "unzoom" : "zoom"}.svg`).size(14).text_color(t.muted)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(v_flex().id("cc-standup-body").when(this.zoomed, (el) => el.h(cap)).when(!this.zoomed, (el) => el.max_h(cap)).pr(9).gap(8).overflow_y_scrollbar()
        .when(!report, (el) => el.child(div().py(20).text_color(t.muted).child(this.generating ? "Making your first standup…" : "No standup yet: press Make.")))
        .when(Boolean(report), (el) => el
          .child(heading("STANDUP", div().id("cc-standup-copy").flex_none().text_size(11.5).text_color(t.accent).cursor_pointer().hover((s) => s.opacity(0.75))
            .on_click(click((_e, cx) => { cx.write_to_clipboard(markdown); this.said = "Copied the standup."; cx.notify(); })).child("Copy")))
          // Its own height, scrolling, so the time table under it is in sight from the start.
          .child(div().flex_none().h(reportHeight).px(12).py(10).rounded(8).bg(t.raised)
            .child(TextView.markdown("cc-standup-text", markdown).size_full().text_size(12.5).text_color(t.foreground).selectable(true).scrollable(true)))
          // A click on the heading folds the table, which gives its room to the report; folded, it says what Log would do.
          .child(h_flex().id("cc-standup-table").pt(4).gap(6).items_center().cursor_pointer()
            .on_click(click((_e, cx) => { this.tableOpen = !this.tableOpen; localStorage.setItem("standupTable", this.tableOpen ? "open" : "closed"); cx.notify(); }))
            .child(svg(ICON(this.tableOpen ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
            .child(div().text_size(10.5).font_medium().text_color(t.dim).child("TIME SPENT"))
            .child(div().flex_1())
            .child(div().flex_none().text_size(11).text_color(t.dim).child(this.tableOpen ? `all of it, without overlaps: ${fmt(report.wallMs)}`
              : `${rows.length} ticket${rows.length === 1 ? "" : "s"}, ${fmt(report.wallMs)} in all${ticked.length ? `; ${ticked.length} ticked, ${formatDuration(total)}` : ""}`)))
          .when(this.tableOpen, (el) => el.child(h_flex().px(6).gap(8).text_size(10.5).text_color(t.dim)
            .child(div().w(16).flex_none()).child(div().flex_1().child("Ticket"))
            .child(cell(64, "Active", t.dim)).child(cell(56, "You", t.dim)).child(cell(64, "Logged", t.dim))
            .child(div().w(84).flex_none().child("To log")).child(div().w(14).flex_none()))
          .when(!rows.length && !report.other, (el) => el.child(div().px(6).py(8).text_color(t.muted).child("No activity in the window.")))
          .children(rows.map((r) => row(r)))
          .when(Boolean(report.other), (el) => el.child(row({ ...report.other, key: "" }, true))))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(this.error || bad ? t.blocked : t.dim).child(status))
        .child(button("cc-standup-make", report ? "Make again" : "Make", false, (cx) => this.generate(cx), !this.generating))
        .child(button("cc-standup-close", "Close", false, () => closeOverlay(props().overlay)))
        .child(button("cc-standup-log", `Log ${ticked.length || ""}`.trim(), true, (cx) => this.logTime(cx),
          Boolean(ticked.length && !bad && !pending.length && !this.generating))));
  }

  creator(t) {
    const c = props().create, meta = shared("cc.create.meta") ?? {}, ticket = this.ticket(), jira = this.provider === "jira";
    const result = shared("cc.create.result");
    if (this.sent && result?.id === this.sent) {
      if (result.ok) { closeOverlay(props().overlay); return div(); }
      this.error = result.error;
      this.sent = null;
    }
    const ready = Boolean(this.provider && ticket.title && (jira ? ticket.project && ticket.type : ticket.team)) && !this.sent;
    const label = (text) => div().flex_none().text_size(12).text_color(t.muted).child(text);
    const field = (state, width) => Input.new(state).h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5)
      .when(Boolean(width), (el) => el.w(width).flex_none()).when(!width, (el) => el.flex_1());
    const chip = (id, text, on, pick) => div().id(id).flex_none().px(8).py(4).rounded(6).border_1().text_size(12).cursor_pointer()
      .border_color(on ? t.accent : t.border).text_color(on ? t.accent : t.muted).hover((st) => st.bg(t.hover)).on_click(click((_e, cx) => { pick(); cx.notify(); })).child(text);
    const button = (id, text, primary, action, enabled = true) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).opacity(enabled ? 1 : 0.5)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((st) => st.opacity(enabled ? 0.88 : 0.5)).on_click(click((_e, cx) => { if (enabled) { action(cx); cx.notify(); } })).child(text);
    const types = jira && meta.jira?.project === ticket.project ? TYPES.filter((name) => meta.jira.types?.includes(name)) : [];

    return v_flex().id("cc-create").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().p(20).gap(10).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(16).font_semibold().child(`Create a ticket for ${c.name}`))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .when(!this.targets.length, (el) => el.child(div().text_color(t.muted).child("Linear and Jira are off or have no token: add one in settings to create tickets there.")))
      .when(this.targets.length > 0, (el) => el
        .child(h_flex().gap(8).items_center().flex_wrap()
          .children(this.targets.map((name) => chip(`to-${name}`, SOURCE[name], this.provider === name, () => { this.provider = name; })))
          .when(!jira, (el) => el.child(label("Team")).child(field(this.team, 90))
            .children((meta.linear?.teams ?? []).slice(0, 6).map((team) => chip(`team-${team.key}`, team.key, ticket.team === team.key, () => this.team.set_value(team.key)))))
          .when(jira, (el) => el.child(label("Project")).child(field(this.project, 80)).child(label("Type")).child(field(this.type, 110))
            .children(types.map((name) => chip(`type-${name}`, name, ticket.type === name, () => this.type.set_value(name))))))
        .child(h_flex().child(field(this.heading)))
        .child(div().h(270).px(10).py(8).rounded(8).border_1().border_color(t.input).bg(t.background).child(Textarea.new(this.body).size_full().text_size(12.5)))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(11.5).text_color(this.error ? t.blocked : t.dim).child(
            this.sent ? "Creating…" : this.drafting ? "Drafting from the agent's transcript…" : this.error
              || `It is assigned to you, and ${c.name} is linked to it. Nothing is sent until you press Create.`))
          .child(button("cc-redraft", "Draft again", false, (cx) => { this.heading.set_value(""); this.body.set_value(""); this.draft(cx); }, !this.drafting && !this.sent))
          .child(button("cc-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
          .child(button("cc-create-go", `Create in ${SOURCE[this.provider] ?? "…"}`, true, () => this.send(), ready))));
  }

  // What the popup offers, narrowed by what is typed. For an agent: its branch's task again, no task, or any issue
  // or PR; `value` is what the label is set to. For a task: the parent its own provider gives it first, then no
  // parent, or any other task that is nobody's child; `value` is the parent's key.
  choices() {
    const tasks = this.allTasks(), of = props().parent;
    const matches = (x) => !this.query || `${x.item ? `${label(x.item)} ${x.item.identifier}` : ""} ${x.title}`.toLowerCase().includes(this.query);
    const found = tasks.filter((x) => (of ? x.key !== of.key && !x.parent : x.item) && matches(x))
      .map((x) => ({ value: of ? x.key : x.item.identifier, key: x.item ? label(x.item) : "", title: x.title, epic: isEpic(x.item) }));
    // The parent the task has now, the tracker's or one set here, stays first even while the list is narrowed: it is
    // the one to come back to.
    const pinKey = of?.tracked || of?.current;
    const tracker = pinKey && tasks.find((x) => x.key === pinKey);
    const pinned = tracker
      ? [{ value: tracker.key, key: tracker.item ? label(tracker.item) : "", title: tracker.title, epic: isEpic(tracker.item), from: SOURCE[tracker.item?.provider] ?? "" }]
      : [];
    const rest = found.filter((c) => !pinned.some((p) => p.value === c.value));
    if (this.query) return [...pinned, ...rest];
    return [
      ...pinned,
      ...(of ? [{ value: "", title: "No parent" }] : [{ value: "", title: "By its branch (automatic)" }, { value: "none", title: "No task: on its own" }]),
      ...rest,
    ];
  }

  // A label is set before the popup goes: closing it stops what this copy has under way.
  choose(cx, choice) {
    if (!choice || this.busy) return;
    if (props().parent) {
      const tasks = this.allTasks(), key = props().parent.key, live = new Set(tasks.map((x) => x.key));
      const task = tasks.find((x) => x.key === key), child = task?.item, parent = tasks.find((x) => x.key === choice.value)?.item;
      const was = task?.parent?.key ?? "", to = choice.value || "";
      setParent(key, choice.value, live);
      // The stage its family stands in goes with the task once the list shows it under its new parent: see `recalibrate`.
      if (task) setShared(REPARENT, nextReparent(shared(REPARENT), { key, was, to, stage: task.stage, at: Date.now() }));
      // Two issues of one tracker: cc-sync sets it there as well, where the sidebar reads it back from. Jira takes
      // a parent only one level up, so anything else stays here. "No parent" clears the one the tracker has.
      const there = child && (child.provider === "linear" || child.provider === "jira")
        && (choice.value ? parent?.provider === child.provider && (child.provider !== "jira" || (parent.level ?? 0) === (child.level ?? 0) + 1) : Boolean(child.parent));
      if (there) setShared("cc.parent.jobs", [...(shared("cc.parent.jobs") ?? []),
        { id: `${Date.now()}`, provider: child.provider, child: child.identifier, parent: choice.value ? parent.identifier : null }]);
      // A change the list already shows, for a task no tracker holds, moves the stages right away; one the tracker
      // holds does so once it reads it back, which the panel's timer waits for.
      this.recalibrate(this.allTasks());
      return closeOverlay(props().overlay);
    }
    this.busy = true;
    cx.notify();
    spawn(cx, async () => {
      await hc(["label", props().link.address, `${LINK}=${choice.value}`]).catch(() => null);
      closeOverlay(props().overlay);
    });
  }

  // The popup that links an agent to a task, gives a task a parent, or picks the notes a terminal carries on with:
  // type to search, ↑ ↓ and Enter or a click to choose.
  picker(t) {
    const notes = props().notes, of = props().parent, { name } = of ?? props().link ?? {};
    // A terminal with no notes of its own yet picks one of its space's, as a file or as a document, by the settings.
    const documents = pickDocs(notes);
    const choices = notes ? this.offers() : this.choices();
    this.at = Math.max(0, Math.min(this.at, choices.length - 1));
    return v_flex().id("cc-link").size_full().p(8).gap(6).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if ((e.key === "down" || e.key === "up") && choices.length) {
          this.at = (this.at + (e.key === "down" ? 1 : choices.length - 1)) % choices.length;
          this.scroll.scroll_to_item(this.at);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(div().px(2).text_size(11.5).text_color(t.dim).truncate().child(this.busy ? (notes ? "Opening the notes…" : "Linking…")
        : notes ? `Notes for ${documents ? docLabel(notes.n.doc) : notes.n.file}` : of ? `Parent of ${of.title}` : `Link ${name} to`))
      .when(Boolean(of), (el) => el.child(div().px(2).text_size(11).text_color(t.dim).child("Set in Linear or Jira too when both are issues there and it allows it.")))
      .when(Boolean(notes), (el) => el.child(div().px(2).text_size(11).text_color(t.dim)
        .child(documents ? "Carry on with a document of this space's: it takes this terminal's name." : "Carry on with a file of this space's: it takes this terminal's name.")))
      .child(Input.new(this.search).flex_none().h(30).px(9).rounded(7).border_1().border_color(t.accent).bg(t.background).text_size(12.5))
      .child(v_flex().id("cc-link-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(choices.map((c, n) => (notes ? this.noteRow(t, c, n) : this.taskRow(t, c, n))))
        .when(!choices.length, (el) => el.child(div().p(8).text_color(t.dim).child(notes ? (documents ? "No document matches." : "No file matches.") : "No task matches."))));
  }

  // A row of the picker: a task's key, title, its epic and where a parent came from, ticked while it is the one the
  // task has.
  taskRow(t, c, n) {
    const of = props().parent, current = of?.current ?? props().link?.current;
    const linked = of ? current === c.value : (current ?? "") === c.value.toLowerCase() || (Boolean(c.key) && current === c.key.toLowerCase());
    return h_flex().id(`link-${n}`).h(30).px(8).gap(8).rounded(7).items_center().flex_none().cursor_pointer()
      .when(n === this.at, (el) => el.bg(t.selected)).when(n !== this.at, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click(click((_e, cx) => this.choose(cx, c)))
      .when(Boolean(c.key), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child(c.key)))
      .child(div().flex_1().min_w(0).truncate().when(!c.key, (el) => el.text_color(t.muted)).child(c.title))
      .when(Boolean(c.epic), (el) => el.child(epicTag(t)))
      .when(Boolean(c.from), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`from ${c.from}`)))
      .when(linked, (el) => el.child(svg(ICON("check")).size(13).flex_none().text_color(t.muted)));
  }

  // A row of the notes picker: a file or document of this space to carry on with and when it was written, or a new
  // one for this terminal, which is what is left when the space has no other.
  noteRow(t, c, n) {
    return h_flex().id(`link-${n}`).h(30).px(8).gap(8).rounded(7).items_center().flex_none().cursor_pointer()
      .when(n === this.at, (el) => el.bg(t.selected)).when(n !== this.at, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click(click((_e, cx) => this.takeNotes(cx, c)))
      .child(div().flex_1().min_w(0).truncate().when(Boolean(c.fresh), (el) => el.text_color(t.muted)).child(c.fresh ? (c.doc ? "Start a new document" : "Start a new file") : c.label))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(c.fresh ? c.label : c.at ? ago(c.at) : ""));
  }

  // What the notes picker offers, narrowed by what is typed: the space's other notes, the one written last first, and a
  // new one for this terminal, which is there whichever of them is typed.
  offers() {
    const { n, files } = props().notes;
    const doc = pickDocs(props().notes);
    const rows = files.map((f) => (doc
      ? { fresh: false, id: f.id, title: f.title, label: f.title, at: Date.parse(f.updatedAt ?? "") || 0 }
      : { fresh: false, file: f.file, title: f.file, label: f.file, at: f.mtime }));
    return [{ fresh: true, doc, id: null, title: doc ? n.doc.title : n.file, label: doc ? n.doc.title : n.file, at: 0 },
      ...rows.filter((r) => !this.query || String(r.label).toLowerCase().includes(this.query))];
  }

  // A task's right-click menu: its star, Start and Open in the browser for an issue, or for an agent on no task linking
  // it to one and making it a ticket; a parent to set; the stages it can be moved to, the current one ticked, and "Use
  // its own stage" for a task a stage of yours stands in.
  // menu: { key, stage, starred, movable, chosen, item, agents, agent, create, parent }.
  menu(t) {
    const m = props().menu, stages = manual(), overlay = props().overlay;
    // The action first: closing the popup stops what this copy has under way. One that opens another overlay closes
    // this popup first instead: an overlay closed after the next one opened takes the keyboard with it, and the new
    // one's field would wait for a click.
    const row = (id, mark, name, action, { ticked = false, opens = false } = {}) => h_flex().id(`menu-${id}`).h(30).px(9).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
      .hover((st) => st.bg(t.selected)).on_click(click(() => { if (opens) closeOverlay(overlay); action(); if (!opens) closeOverlay(overlay); }))
      .child(div().w(14).flex_none().flex().justify_center().child(mark)).child(div().flex_1().child(name))
      .when(ticked, (el) => el.child(svg(ICON("check")).size(13).flex_none().text_color(t.muted)));
    const actions = [
      row("star", svg(STAR(m.starred)).size(13).text_color(m.starred ? t.accent : t.muted),
        m.starred ? "Unstar" : "Star", () => setStar(m.key, !m.starred)),
      ...(m.item ? [
        row("start", svg(ICON("plus")).size(13).text_color(t.muted), m.agents ? "Start another…" : "Start work…",
          () => openOverlay({ mod: "cc-start", kind: "dialog", width: 600, props: { item: m.item } }), { opens: true }),
      ] : m.agent ? [
        row("link", svg(ICON("git-branch")).size(13).text_color(t.muted), "Link to a task…", () => linkTo(m.agent), { opens: true }),
        row("create", svg(ICON("square-pen")).size(13).text_color(t.muted), "Create a ticket…", () => createTicket(m.create), { opens: true }),
      ] : []),
    ];
    if (m.parent) actions.push(row("parent", svg(ICON("layers")).size(13).text_color(t.muted), m.parent.current ? "Change parent…" : "Set parent…", () => parentOf(m.parent), { opens: true }));
    // Opening it in the browser comes after what acts on the task.
    if (m.item) actions.push(row("browse", svg("mods/cc-tasks/open.svg").size(13).text_color(t.muted), `Open in ${SOURCE[m.item.provider]}`, () => browse(m.item.url)));
    // A stage of yours, ticked where the task stands; then its own stage again, the choice taken off, for a task one
    // holds. Both go to every app this one syncs with.
    const moves = !m.movable ? [] : [
      ...stages.map(({ id, name }) =>
        row(`move-${id}`, div().size(8).rounded(4).bg(t[stageColor(stages, id)] ?? t.dim), name, () => setStage(m.key, id), { ticked: id === m.stage })),
      ...(m.chosen ? [row("move-auto", svg(ICON("chevron-left")).size(13).text_color(t.muted), "Use its own stage", () => setStage(m.key, NO_STAGE))] : []),
    ];
    return v_flex().w_full().p(5).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .children(actions).when(actions.length > 0 && moves.length > 0, (el) => el.child(div().h(1).mx(4).my(4).flex_none().bg(t.border))).children(moves);
  }

  // Sits where sheet-tabs' own Files and Changes buttons end, and looks like them. Where Herdr draws the window's
  // buttons itself (Windows, Linux), install.mjs gives the tab row a sheet-tabs without them and props
  // { captions: true } here, so they come after Tasks, drawn as sheet-tabs draws them.
  button(t) {
    const column = findNode(layout(), "tasks"), on = Boolean(column) && !column.hidden;
    const inbox = inboxButtonDot(shared("cc.inbox"), on);
    const w = appWindow(), windows = w?.platform === "windows";
    const stop = (_e, cx) => cx.stop_propagation();
    const caption = (id, icon, label, command) => div().id(id).size(windows ? 28 : 22).flex_none().flex().items_center().justify_center()
      .rounded(windows ? 6 : 11).when(!windows, (el) => el.bg(t.raised)).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(label).on_mouse_down("left", stop).on_click(click(() => run(command)))
      .child(svg(`mods/tabs/win-${icon}.svg`).size(windows ? 16 : 14));
    return h_flex().size_full().items_end().justify_end().pr(12)
      .child(h_flex().h(35).items_center()
        .child(h_flex().id("cc-tasks-toggle").h(28).px(9).gap(6).flex_none().items_center().rounded(7).text_size(12.5)
          .when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
          .when(Boolean(inbox), (el) => el.tooltip(`Inbox: ${inbox.total} pending\n${inbox.tip}`))
          .on_mouse_down("left", stop).on_click(click((_e, cx) => cycleTasks(cx)))
          .child(svg("mods/cc-tasks/tasks.svg").size(14)).child("Tasks")
          .when(Boolean(inbox), (el) => el.child(div().size(8).flex_none().rounded(4).bg(t.blocked))))
        .when(Boolean(props()?.captions && w?.buttons), (el) => el.child(h_flex().ml(16).gap(8).flex_none()
          .child(caption("cc-minimize", "min", "Minimize", "window.minimize"))
          .child(caption("cc-maximize", w.maximized ? "restore" : "max", w.maximized ? "Restore" : "Maximize", "window.maximize"))
          .child(caption("cc-close-window", "close", "Close window", "window.close")))));
  }

  render(cx) {
    const t = theme();
    if (this.role === "inbox") return this.inboxHeader(t);
    if (this.role === "button") return this.button(t);
    if (this.role === "menu") return this.menu(t);
    if (this.role === "pick") return this.picker(t);
    if (this.role === "create") return this.creator(t);
    if (this.role === "standup") return this.standupView(t);
    const settings = shared("cc.settings") ?? {};
    // The button and the key change the view here too, without a command to this copy.
    const view = viewNow();
    if (view !== this.view) { this.view = view; this.openFilter = null; if (view === "list") this.reveal = true; }
    const stages = manualStages(settings.stages);
    const stageName = (id) => stageList(stages).find(([s]) => s === id)?.[1] ?? id;
    const sources = ["linear", "jira", "github"].map((name) => ({ name, ...(settings[name] ?? {}), ...(shared(`cc.${name}`) ?? {}) }));
    const filters = loadFilters();
    const tasks = this.allTasks();
    // The active task is the one of the pane you are in. Moving to another pane makes the list scroll to its task,
    // and the details page show it instead of the one you clicked.
    const at = focused(), where = `${at?.tab}|${at?.terminal}`;
    const active = tasks.find((x) => x.agents.some((a) => a.address === at?.terminal)) ?? tasks.find((x) => x.agents.some((a) => a.tab === at?.tab)) ?? null;
    if (where !== this.where) { this.where = where; this.picked = null; this.reveal = true; }
    const open = (this.picked && tasks.find((x) => x.key === this.picked)) || active;
    const starting = new Set((shared("cc.start.jobs") ?? []).map((j) => `${j.item.provider}:${j.item.identifier}`));
    const stop = (_e, cx) => cx.stop_propagation();
    const focus = (a) => { run("space.select", { id: a.space }); run("tab.select", { id: a.tab }); run("pane.focus", { terminal: a.address }); };
    // An agent row is a request to see that terminal, which the zoom is hiding: leave the zoom first.
    const go = (a, cx) => { if (isZoomed(layout())) toggleZoom(cx); focus(a); };

    const icon = (id, path, tip, action) => div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_mouse_down("left", stop)
      .on_click(click((_e, cx) => { cx.stop_propagation(); action(cx); cx.notify(); })).child(svg(path).size(14));
    // An issue's label as its tracker has it: a dot in its colour (Jira's have none) and its name.
    const tag = (l, n) => h_flex().id(`tag-${n}-${l.name}`).flex_none().max_w(110).h(16).px(5).gap(4).items_center().rounded(8).border_1().border_color(t.border).text_size(10.5).text_color(t.muted)
      .child(div().size(6).flex_none().rounded(3).bg(l.color ?? t.dim)).child(div().min_w(0).truncate().child(l.name));
    // The other computer an agent runs on, by this Herdr's name for it; never cut short, unlike the text beside it.
    const host = (name, n) => h_flex().id(`host-${n}-${name}`).flex_none().gap(3).items_center().text_color(t.muted)
      .tooltip(`Runs on ${name}`).child(svg(ICON("server")).size(10).flex_none()).child(name);
    const badge = (text) => div().flex_none().px(5).rounded(4).border_1().border_color(t.border).text_size(10.5).text_color(t.dim).child(String(text));
    const dot = (tone) => div().size(8).flex_none().rounded(4).bg(t[tone] ?? t.dim);
    // The most urgent thing about a task's agents, as its mark: a spinner while one works, else a dot in the colour
    // of what needs you, else of its stage. A child's is its own (To do without agents, In review with idle ones),
    // whatever stage its parent has taken it to.
    // A parent's is its whole family's: its own agents and its children's.
    const state = (task) => URGENT.find((status) => (task.family ?? task.agents).some((a) => !a.offline && a.status === status)) ?? null;
    const tone = (task) => state(task) ?? stageColor(stages, task.own ?? task.stage);
    // The mark is the star too: a starred task shows a star in place of its dot, so the slot says both what it is and
    // that it leads its stage. The spinner still wins while an agent works: that the agent runs is the news, and a star
    // would hide it. The star keeps the colour the dot would have (the stage's, or what needs you or finished), and is
    // drawn a little larger than the dot: its points leave gaps a disc fills, and at the dot's size it reads smaller.
    // Hovering shows the star instead: an outline while unstarred, filled while starred.
    const mark = (task) => this.markHover === task.key ? svg(STAR(Boolean(task.starred))).size(12).flex_none().text_color(t[tone(task)])
      : state(task) === "working" ? svg(ICON("spinner")).size(10).flex_none().text_color(t.working).spin(900)
        : task.starred ? svg(STAR(true)).size(12).flex_none().text_color(t[tone(task)]) : dot(tone(task));
    // Clicking the mark stars or unstars the task. It is no target for the row's click: starring must not open the
    // details.
    const markBox = (task, w = 12, h = 20) => div().id(`mark-${task.key}`).w(w).h(h).flex_none().flex().items_center().justify_center().rounded(3)
      .cursor_pointer().tooltip(task.starred ? "Unstar" : "Star").hover((s) => s.bg(t.hover))
      .on_hover((over, cx) => { if (over) this.markHover = task.key; else if (this.markHover === task.key) this.markHover = null; cx.notify(); })
      .on_mouse_down("left", stop).on_click(click((_e, cx) => { cx.stop_propagation(); setStar(task.key, !task.starred); cx.notify(); }))
      .child(mark(task));
    // A task's key (ENG-412, docs#57), which opens the issue or PR in the browser.
    const key = (item, tone) => div().id(`key-${item.provider}-${item.identifier}`).flex_none().text_size(11).text_color(t[tone]).cursor_pointer()
      .hover((s) => s.text_color(t.accent)).tooltip(`Open in ${SOURCE[item.provider]}`).on_mouse_down("left", stop)
      .on_click(click((_e, cx) => { cx.stop_propagation(); browse(item.url); })).child(label(item));
    const prBits = (pr) => [PR_STATE[pr.state], pr.state === "open" || pr.state === "draft" ? PR_CI[pr.ci] : null, pr.state === "open" ? PR_REVIEW[pr.review] : null].filter(Boolean);
    // What the checkout's git says, where a branch is named: `!` for uncommitted files, ↑ ahead, ↓ behind.
    const gitState = (g, id) => h_flex().id(id).flex_none().gap(4).text_size(11).tooltip(g ? gitTip(g) : null)
      .children(gitBits(g).map(([text, tone]) => div().text_color(t[tone]).child(text)));

    const tab = (view, name, count) => {
      const on = this.view === view;
      return h_flex().id(`view-${view}`).h(26).px(11).gap(6).flex_none().items_center().rounded(13).border_1().cursor_pointer()
        .border_color(on ? t.selected : t.border).when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.text_color(t.foreground)).on_click(click((_e, cx) => { this.show(view); cx.notify(); }))
        .child(div().font_medium().child(name)).when(count !== undefined, (el) => el.child(div().text_color(t.dim).child(String(count))));
    };
    const running = sources.some((s) => s.running), last = Math.max(0, ...sources.map((s) => s.at ?? 0));
    const zoomed = isZoomed(layout());
    const header = h_flex().h(40).flex_none().pl(8).pr(6).gap(4).items_center().border_b(1).border_color(t.border)
      .child(tab("list", "Tasks", tasks.length)).child(tab("details", "Details"))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child(running ? "checking…" : last ? ago(last) : ""))
      .child(icon("cc-refresh", "mods/cc-tasks/refresh.svg", "Check Linear, Jira and GitHub now", () => run("cc-sync.refresh")))
      .child(icon("cc-zoom", zoomed ? "mods/cc-tasks/unzoom.svg" : "mods/cc-tasks/zoom.svg",
        zoomed ? "Show the terminals again" : "Zoom tasks over the terminals", (cx) => toggleZoom(cx)))
      .child(icon("cc-settings", ICON("settings"), "Settings (command-center.json)", () => run("cc-sync.settings")));
    const notices = [
      settings.error && `command-center.json has an error: ${settings.error}`,
      // cc-sync tries a failed read again each minute: it is worth a line only once the list is getting old.
      ...sources.filter((s) => s.enabled && s.error && Date.now() - (s.at ?? 0) > 2 * (s.everyMin ?? 15) * 60_000).map((s) => `${SOURCE[s.name]}: ${s.error}`),
      ...sources.filter((s) => s.enabled && s.ready === false && !settings.demo).map((s) =>
        `${SOURCE[s.name]}: add ${s.name === "linear" ? "linear.apiKey" : "jira.site, email and apiToken"} in settings, or set enabled to false`),
    ].filter(Boolean);
    const inbox = shared("cc.inbox");
    const footer = () => {
      const { total, partial, tip } = inboxSummary(inbox);
      return h_flex().flex_none().h(24).px(8).items_center().border_t(1).border_color(t.border).text_size(10.5).text_color(t.muted)
        .child(h_flex().id("cc-inbox").h(20).px(8).gap(6).rounded(5).items_center().cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(`Open hc-inbox-tui\n${tip}`)
          .on_mouse_down("left", stop).on_click(click((_e, cx) => this.openInbox(cx)))
          .child(dot(total ? "blocked" : "dim")).child("Inbox")
          .child(div().font_semibold().text_color(total ? t.foreground : t.muted).child(total === null ? "—" : `${total} pending`)))
        .when(partial && total !== null, (el) => el.child(div().text_color(t.dim).child("Partial")));
    };
    const root = (...children) => v_flex().id("cc-tasks").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(12.5)
      .child(header).children(notices.map((text) => div().flex_none().px(14).py(4).text_size(11.5).text_color(t.blocked).child(text))).children(children)
      .when(Boolean(inbox?.length), (el) => el.child(footer()));

    if (this.view === "details") return root(open ? this.details(cx, t, open, tasks, { icon, badge, dot, mark, markBox, key, tag, host, prBits, gitState, browse, go, stop, starting, at })
      : div().flex_1().min_h(0).p(20).text_color(t.dim).child("Click a task in the list, or go to a pane with an agent, to see it here."));

    // The filters narrow the list: the source, the priority, the machine its agents run on and how deep their
    // shown agents may be. The groups narrow together, and with none set everything shows.
    const sourceOptions = [["", "Any source", tasks.length], ...FILTERS.filter(([id]) => settings[id]?.enabled !== false)
      .map(([id, name]) => [id, name, tasks.filter((x) => sourceOf(x) === id).length])];
    const priorityOptions = [["", "Any priority", tasks.length], ["high", "High+", tasks.filter(highPriority).length],
      ["starred", "Starred", tasks.filter((x) => x.starred).length]];
    // A source the settings turned off, or a priority nothing has, is no filter: its option is not on offer either.
    const offered = (options, values) => values.filter((value) => value && options.some(([id]) => id === value));
    filters.source = offered(sourceOptions, filters.source);
    filters.priority = offered(priorityOptions, filters.priority);
    filters.machine = filters.machine.filter(Boolean);
    const filtered = hasFilters(filters);
    // The machines tasks run on, this computer as "this"; the ones filtered stay on offer while no task is on them.
    const hostNames = [...new Set([...filters.machine, ...tasks.flatMap((x) => x.agents.map((a) => a.machine ?? "this"))])]
      .sort((a, b) => (a === "this" ? -1 : b === "this" ? 1 : a.localeCompare(b)));
    const machineOptions = [["", "Any machine", tasks.length], ...hostNames
      .map((name) => [name, name === "this" ? "This computer" : name, tasks.filter((x) => onMachine(x, name)).length])];
    const match = (x) => keptAtDepth(x, filters.depth)
      && (!filters.source.length || filters.source.includes(sourceOf(x)))
      && (!filters.priority.length || filters.priority.some((p) => (p === "high" ? highPriority(x) : Boolean(x.starred))))
      && (!filters.machine.length || filters.machine.some((name) => onMachine(x, name)))
      && (!this.query || `${x.item ? label(x.item) : ""} ${x.item?.identifier ?? ""} ${x.title}`.toLowerCase().includes(this.query));
    // A family shows together: a parent with the children that match, a child with the parent that does.
    const shown = tasks.filter((x) => match(x) || (x.parent && match(x.parent)) || x.children.some(match));
    // One menu holds them all, in a group per filter: a checkbox per option with its count, the first row of a group
    // clearing it, and a heading and a line between the groups. A press on an option ticks it or takes it off and
    // leaves the menu open, so the ones that go together are taken in one go. The button is filled while it narrows
    // the list, and says how many options it takes.
    const groups = [
      { id: "source", name: "Source", options: sourceOptions },
      { id: "priority", name: "Priority", options: priorityOptions },
      { id: "machine", name: "Machine", options: machineOptions },
      { id: "depth", name: "Agent depth", options: DEPTHS, single: true },
    ];
    const picked = (g) => g.single
      ? (filters[g.id] === DEFAULT_DEPTH ? [] : g.options.filter(([value]) => value === filters[g.id]))
      : g.options.filter(([value]) => value && filters[g.id].includes(value));
    const choices = groups.map((g) => ({ ...g, picked: picked(g) }));
    const taken = choices.reduce((n, g) => n + g.picked.length, 0);
    const box = (g) => ([value, one, count]) => {
      const id = g.id;
      const ticked = g.single
        ? (value === DEFAULT_DEPTH ? filters[id] === DEFAULT_DEPTH : filters[id] === value)
        : value ? filters[id].includes(value) : !filters[id].length;
      return h_flex().id(`filter-${id}-${value || "all"}`).h(30).px(9).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
        .hover((s) => s.bg(t.selected))
        .on_click(click((_e, cx) => {
          if (g.single) saveFilters({ ...filters, [id]: value });
          else {
            const next = !value ? [] : ticked ? filters[id].filter((v) => v !== value) : [...filters[id], value];
            saveFilters({ ...filters, [id]: next });
          }
          cx.notify();
        }))
        .child(div().w(14).flex_none().flex().justify_center().when(ticked, (el) => el.child(svg(ICON("check")).size(13).flex_none().text_color(t.muted))))
        .child(div().flex_1().min_w(0).truncate().child(one))
        .when(count != null, (el) => el.child(div().text_color(t.dim).child(String(count))));
    };
    const head = h_flex().id("filter-menu").flex_none().h(24).pl(8).pr(6).gap(4).items_center().rounded(12).border_1().text_size(12).cursor_pointer()
      .border_color(filtered ? t.selected : t.border).when(filtered, (el) => el.bg(t.selected))
      .text_color(filtered ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
      .tooltip(taken ? choices.filter((g) => g.picked.length).map((g) => `${g.name}: ${g.picked.map(([, one]) => one).join(", ")}`).join(" · ") : "Filter the list")
      .child("Filter").when(taken > 0, (el) => el.child(div().text_color(t.dim).child(String(taken))))
      .child(svg(ICON("chevron-down")).size(10).flex_none().text_color(t.dim));
    const filterMenu = Popover.new("filter-menu").flex_none().anchor("top_left").open(this.openFilter === "filters")
      .on_open_change((open, cx) => { this.openFilter = open ? "filters" : this.openFilter === "filters" ? null : this.openFilter; cx.notify(); })
      .trigger(head)
      .content(v_flex().id("filter-options").w(220).max_h(400).overflow_y_scroll().p(5).bg(t.popover).rounded(7).border_1()
        .border_color(t.border).text_color(t.foreground).text_size(12.5).children(choices.flatMap((g, i) => [
          i > 0 && div().h(1).mx(4).my(4).flex_none().bg(t.border),
          div().px(9).pt(6).pb(2).text_size(10.5).text_color(t.dim).child(g.name),
          ...g.options.map(box(g)),
        ]).filter(Boolean)));
    // Clear takes off both what narrows the list: the filters shared state holds and the search box's text.
    const clearable = anythingToClear(filters, this.search.value());
    const clear = h_flex().id("filter-clear").flex_none().h(24).px(8).gap(4).items_center().rounded(12).text_size(12).text_color(t.dim)
      .tooltip("Clear the filters and the search")
      .when(clearable, (el) => el.text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(click((_e, cx) => {
          saveFilters({ ...NO_FILTERS });
          this.search.set_value("");
          this.query = "";
          cx.notify();
        })))
      .child(svg(ICON("x")).size(11).flex_none()).child("Clear");

    // Two lines: what it is, then who is on it and how its PR stands, with its key at the end.
    // last: for a child, whether it is the last of its parent's shown here, where the guide line ends.
    const row = (task, last) => {
      // A folded parent stands in for its children: it is marked when the active task is one of them.
      const kids = task.children.length, folded = this.closedParents.has(task.key);
      const fold = (_e, cx) => {
        cx.stop_propagation();
        if (folded) this.closedParents.delete(task.key); else this.closedParents.add(task.key);
        localStorage.setItem("closedParents", JSON.stringify([...this.closedParents]));
        cx.notify();
      };
      const guide = () => div().absolute().left(30).w(1).bg(t.border);
      const { item, prs } = task, on = active === task || (folded && task.children.includes(active)), status = state(task), pri = PRIORITY[item?.priority], when = due(item);
      const agents = shownAgents(task, filters.depth), gone = shownClosed(task, filters.depth);
      const first = agents[0];
      // The app icon leads the row: the one of an agent that runs, else of one that worked here and is closed.
      const spot = first ?? gone[0];
      const tags = labelsOf(item);
      // A parent with no agent shows the stage its children put it in, not its own tracker state.
      const family = task.children.length ? stageName(task.stage) : "";
      const who = agents.length > 1 ? `${agents.length} agents · ${first.spaceName}`
        : first ? [first.label !== task.title && first.label, first.spaceName].filter(Boolean).join(" · ")
        : gone.length ? `${gone.length} closed · ${gone[0].spaceName ?? gone[0].label}`
        : item.provider === "review" ? `Review asked by ${item.author}` : [family || item.state, item.project || item.repo].filter(Boolean).join(" · ");
      // A right click opens what the task has: its star, Start and Open in the browser for an issue, linking and a new
      // ticket for an agent on no task, a parent to set, the stages for one that can be moved by hand.
      const menu = () => {
        const movable = Boolean(task.movable), agent = item ? null : first;
        const chosen = Boolean(task.chosen);
        // A task with children of its own can't be given a parent: two levels at most.
        const parent = kids ? null : { key: task.key, title: task.title, current: task.parent?.key ?? "",
          tracked: task.parentTracked ? task.parent.key : "" };
        const above = 1 + (item || agent ? 2 : 0) + (parent ? 1 : 0), below = movable ? manual().length + (chosen ? 1 : 0) : 0;
        const rows = above + below;
        if (rows) openOverlay({ mod: "cc-tasks", kind: "popup", width: 190, height: rows * 30 + 10 + (above && below ? 9 : 0),
          props: { menu: { key: task.key, stage: task.stage, starred: Boolean(task.starred), movable, chosen, item, agents: task.agents.length, parent,
            agent: agent && { address: agent.address, label: agent.label, link: agent.link }, create: agent && createFor(task) } } });
      };
      // Its agent's app icon leads the row, or its ticket provider's while no agent is on it; a child's stands a step
      // further in, at the end of a line that comes down from its parent's and turns to it. A closed agent's is grey.
      const lead = spot ? pic(spot, 14, first ? t.foreground : t.dim)
        : item && PROVIDER_ICON[item.provider]
          ? svg(`mods/cc-tasks/${PROVIDER_ICON[item.provider]}.svg`).size(13).flex_none().text_color(t.muted) : null;
      return v_flex().id(`task-${task.key}`).relative().flex_none().mx(8).pl(task.parent ? 39 : 21).pr(8).py(6).gap(2).rounded(8).cursor_pointer()
        .when(kids > 0 && !folded && task.children.some((child) => shown.includes(child)), (el) => el.child(guide().top(27).bottom(0)))
        .when(Boolean(task.parent), (el) => el
          .child(last ? guide().top(0).h(10) : guide().top(0).bottom(0))
          .child(div().absolute().left(30).top(9).w(10).h(8).border_l(1).border_b(1).rounded_bl(6).border_color(t.border)))
        .on_mouse_down("right", click((_e, cx) => { cx.stop_propagation(); menu(); }))
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(click((_e, cx) => {
          this.picked = task.key;
          this.show("details");
          // Its first agent's pane comes forward, unless you are already in a pane of one of its agents.
          if (agents.length && !agents.some((a) => a.address === at?.terminal)) focus(agents[0]);
          cx.notify();
        }))
        .child(h_flex().h(22).gap(4).items_center()
          // The app its agent runs, leading the row in a slot of its own as the builtin Agents panel leads an agent's;
          // with no agent, the mark of the tracker the ticket is from. A task with neither, or an app with no icon,
          // keeps the slot empty so titles line up.
          .child(div().w(18).h(22).flex_none().flex().items_center().justify_center().children([lead].filter(Boolean)))
          .child(div().id(`title-${task.key}`).flex_1().min_w(0).truncate().text_size(13).font_medium().tooltip(task.title).child(task.title))
          .when(isEpic(item), (el) => el.child(epicTag(t)))
          // How many children it has, with a chevron that says whether they are shown.
          .when(kids > 0, (el) => el.child(h_flex().id(`fold-${task.key}`).flex_none().h(20).px(5).gap(3).items_center().rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
            .hover((st) => st.bg(t.raised).text_color(t.foreground)).tooltip(folded ? "Show its subtasks" : "Hide its subtasks").on_mouse_down("left", stop).on_click(click(fold))
            .child(String(kids)).child(svg(ICON(folded ? "chevron-right" : "chevron-down")).size(10))))
          .when(starting.has(task.key), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("starting…")))
          // Where it stands for you, at the end of the line as the builtin panel puts it: a dot, a spinner while it
          // works (even while starred), or else the star while it is starred. A click there stars or unstars the task;
          // the count's chevron is what folds a parent's children.
          .child(markBox(task)))
        .child(h_flex().pl(22).gap(8).items_center().text_size(11.5).text_color(t.dim)
          .children(hostsOf(agents).map((name) => host(name, task.key)))
          .child(div().id(`who-${task.key}`).flex_1().min_w(0).truncate().tooltip(agents.map((a) => a.machine ? `${a.label} (on ${a.machine})` : a.label).join(", ") || who).child(who))
          .when(status === "blocked" || status === "done", (el) => el.child(div().flex_none().text_color(t[status]).child(AGENT[status])))
          .when(task.stage === "offline", (el) => el.child(div().flex_none().child(`${task.agents[0].machine} is offline`)))
          .when(Boolean(pri), (el) => el.child(div().flex_none().text_color(t[pri[1]]).child(pri[0])))
          .when(Boolean(when), (el) => el.child(div().flex_none().text_color(t[when.tone]).child(when.label)))
          .when(Boolean(item), (el) => el.child(key(item, "dim"))))
        .when(tags.length > 0, (el) => el.child(h_flex().pl(22).gap(5).flex_wrap().children(tags.map((l) => tag(l, task.key)))))
        // Where the work stands in git and GitHub: the branch its first agent is on and what its checkout says
        // (uncommitted files, commits ahead of and behind its upstream), then its PRs at the end of the line. A closed
        // agent's branch is there without how its checkout stands: nobody read it since.
        .when(Boolean(spot?.branch) || prs.length > 0, (el) => el.child(h_flex().pl(22).gap(8).items_center().text_size(11.5).text_color(t.dim)
          .when(Boolean(spot?.branch), (el) => el.child(h_flex().id(`branch-${task.key}`).flex_none().max_w(190).gap(5).items_center().tooltip(spot.branch)
            .child(svg(ICON("git-branch")).size(10).flex_none().text_color(t.dim)).child(div().min_w(0).truncate().child(spot.branch))))
          .when(gitBits(first?.git).length > 0, (el) => el.child(gitState(first.git, `git-${task.key}`)))
          .child(div().flex_1())
          // One PR with its state and checks; several with a mark each (checks while open, else the state).
          .children(prs.slice(0, 2).map((pr) => h_flex().id(`prn-${task.key}-${pr.number}`).flex_none().gap(4).tooltip(pr.title).child(`#${pr.number}`)
            .children((prs.length === 1 ? prBits(pr).slice(0, 2) : prBits(pr).slice(pr.state === "open" || pr.state === "draft" ? 1 : 0, 2).slice(0, 1))
              .map(([text, tone]) => div().text_color(t[tone]).child(text.replace("checks ", ""))))))
          .when(prs.length > 2, (el) => el.child(div().flex_none().child(`+${prs.length - 2}`)))));
    };

    // The active task's stage is opened if it was folded, so the list can show it.
    if (this.reveal && active && this.folded[active.stage]) { this.folded[active.stage] = false; localStorage.setItem("folded", JSON.stringify(this.folded)); }
    const rows = [];
    stageList(stages).forEach(([id, name], n) => {
      const list = shown.filter((x) => x.stage === id), folded = Boolean(this.folded[id]);
      // How many of its tasks have an agent of their own waiting for you (a parent is not counted for its children).
      const waiting = list.filter((x) => x.agents.some((a) => a.status === "blocked")).length;
      // Offline is there only while something is.
      if (id === "offline" && !list.length) return;
      rows.push({ el: h_flex().id(`stage-${id}`).flex_none().h(32).mx(8).mt(n > 0 ? 6 : 8).mb(2).px(8).gap(7).items_center().rounded(8).text_size(12.5).cursor_pointer().bg(t.raised)
        .on_click(click((_e, cx) => { this.folded[id] = !folded; localStorage.setItem("folded", JSON.stringify(this.folded)); cx.notify(); }))
        .child(svg(ICON(folded ? "chevron-right" : "chevron-down")).size(11).flex_none().text_color(t.dim))
        .child(dot(stageColor(stages, id))).child(div().font_medium().child(name)).child(div().text_color(t.dim).child(String(list.length)))
        .when(waiting > 0, (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(`${waiting} need${waiting === 1 ? "s" : ""} you`))) });
      if (!folded) list.forEach((task, i) => {
        if (task.parent && this.closedParents.has(task.parent.key)) return;
        rows.push({ task, el: row(task, list[i + 1]?.parent !== task.parent) });
      });
    });
    if (this.reveal && active) {
      const index = rows.findIndex((r) => r.task === active || (r.task && this.closedParents.has(r.task.key) && r.task.children.includes(active)));
      if (index >= 0) this.scroll.scroll_to_item(index);
      this.reveal = false;
    }

    return root(
      v_flex().flex_none().px(10).pt(10).pb(8).border_b(1).border_color(t.border)
        .child(h_flex().gap(5).items_center()
          .child(Input.new(this.search).flex_1().min_w(0).h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.raised).text_size(12.5))
          .child(filterMenu).child(clear)),
      v_flex().id("cc-tasks-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).pb(10).children(rows.map((r) => r.el)));
  }

  // One task: what it is and where it stands, then foldable sections for its agents, your notes, the summary of the
  // agent's work, the issue's description and its properties.
  details(cx, t, task, tasks, ui) {
    const { item, prs, notes: n } = task;
    const cwd = focusedCwd();
    const files = n ? this.load(cx, n) : null, s = n ? this.summaryOf(cx, n) : null, busy = n && this.running[filesId(n)],
      said = n ? noticeShown(this.message[filesId(n)], Date.now()) : null;
    // Notes kept in Linear documents: Open notes opens the document there, and the notes are the document's own text.
    const docs = Boolean(n?.doc) && docOn();
    const making = busy === "create", uploading = busy === "docupload", moving = busy === "docmove";
    // Whether there is notes to send into Linear: a document's notes with the file they came from still beside them,
    // which is the Notes section's Upload, and whether Upload is offered at all — once a read has found that Linear has
    // no document for the notes, and only then: a document that exists is written in Linear, and the file is its cache.
    const upBody = docs && files?.local && !files?.legacy && !files?.unknown && !files?.foreign
      ? uploadBody(files.local.text, { title: files.local.title }) : "";
    // What the section shows is the notes with their Resources list taken out of them, so whether there is anything left
    // to show is known only here, after that read: an empty body is the hint, not a cache.
    const res = resourcesIn(item?.description ?? "", files?.notes ?? "");
    // A ticket's notes still under the document its item's project named: said where they are, and moved only by the
    // click that asks for it (files.js's notesElsewhere). A Jira ticket with no project's name to look under and no
    // document either says that too, before Open in Linear or Upload makes a second, empty one (notesUnfound).
    const elsewhere = docs ? notesElsewhere(n, files?.docParent) : null;
    const unfound = notesUnfound(n, { documents: docs, missing: files?.missing ?? null });
    const sec = notesSection({ documents: docs, body: upBody, shown: Boolean(files?.notes && res.text.trim()),
      checked: Boolean(files?.checked), missing: files?.missing ?? null, elsewhere, unfound,
      gone: Boolean(files?.gone), legacy: Boolean(files?.legacy), unknown: Boolean(files?.unknown), foreign: Boolean(files?.foreign) });
    // The row under Properties that names the notes, and whether its click makes the document (Linear has none yet).
    // A file the panel refuses to open as this task's (an old naming rule's file for another task) is no reference to
    // copy either. Where a file waits to be sent, Upload is what makes the document: the row does not offer an empty one.
    const row = n ? notesRow(n, cwd, { documents: docs, missing: Boolean(files?.missing), url: files?.url ?? null,
      foreign: Boolean(files?.legacy), upload: sec.upload, checked: Boolean(files?.checked) }) : null;
    // A file's notes row is not a prompt to copy until the disk read has said whether the file is this task's at all.
    const unchecked = !docs && Boolean(n?.github) && Boolean(files?.reading);
    // A summary is kept beside the repo's notes, so a task with no repo has none to keep: its documents are still there.
    const canSum = Boolean(n?.root);
    // A notice names the command that left it, and is shown at the row or under the section that command is in: the
    // notes' row is where the prompt is copied from and where the document is made, so both are reported there, and an
    // Upload's or a Move's words are said in the Notes section it was clicked from.
    const noteSaid = said?.command === "notes" ? said : null;
    const upSaid = said?.command === "upload" ? said : null;
    const moveSaid = said?.command === "move" ? said : null;
    const rowSaid = said && (said.command === "prompt" || said.command === "create") ? said : null;
    const sumSaid = said && !noteSaid && !upSaid && !moveSaid && !rowSaid ? said : null;
    const readable = (a) => !a.offline && ["claude-code", "claude", "pi"].includes(a.app);
    const out = this.leftOut[task.key] ?? [];
    const depth = loadFilters().depth, agents = shownAgents(task, depth), gone = shownClosed(task, depth);
    const reads = agents.filter((a) => readable(a) && !out.includes(a.address));
    const toggleRead = (a) => {
      const next = out.includes(a.address) ? out.filter((x) => x !== a.address) : [...out, a.address];
      const keys = new Set(tasks.map((x) => x.key));
      this.leftOut = Object.fromEntries(Object.entries({ ...this.leftOut, [task.key]: next }).filter(([k, v]) => keys.has(k) && v.length));
      localStorage.setItem("leftOut", JSON.stringify(this.leftOut));
    };
    const pri = PRIORITY[item?.priority], when = due(item), stages = manual(), stage = stageList(stages).find(([id]) => id === task.stage);

    // A small text button at the end of a section's heading.
    const action = (id, text, run) => div().id(`${id}-${task.key}`).flex_none().text_size(11.5)
      .when(Boolean(run), (el) => el.text_color(t.muted).cursor_pointer().hover((st) => st.text_color(t.foreground)).on_mouse_down("left", ui.stop)
        .on_click(click((_e, cx) => { cx.stop_propagation(); run(cx); })))
      .when(!run, (el) => el.text_color(t.dim).opacity(0.6)).child(text);
    // flush: the body's rows reach the edges and bring their own padding.
    const section = (id, name, count, actions, body, flush = false) => {
      const closed = Boolean(this.closed[id]);
      return v_flex().flex_none().border_t(1).border_color(t.border)
        .child(h_flex().id(`section-${id}`).px(12).pt(9).pb(6).gap(7).items_center().cursor_pointer()
          .on_click(click((_e, cx) => { this.closed[id] = !closed; localStorage.setItem("closed", JSON.stringify(this.closed)); cx.notify(); }))
          .child(svg(ICON(closed ? "chevron-right" : "chevron-down")).size(11).flex_none().text_color(t.dim))
          .child(div().text_size(12).font_medium().text_color(t.muted).child(name))
          .when(count !== null, (el) => el.child(ui.badge(count)))
          .child(div().flex_1()).children(actions))
        .when(!closed, (el) => el.child(v_flex().px(flush ? 0 : 12).pb(10).gap(flush ? 0 : 4).children(body)));
    };
    const hint = (text) => div().text_size(11.5).text_color(t.dim).child(text);
    // Markdown, not lines of text: notes and an issue's description have headings, lists, code and links. The view
    // scrolls with the details page, not on its own.
    const markdown = (id, text, color = t.foreground) => TextView.markdown(id, text)
      .text_size(12).text_color(color).w_full().selectable(true).scrollable(false);
    const sub = (text) => div().pt(4).text_size(10.5).font_medium().text_color(t.dim).child(text);
    // Name left, value right. A row whose value opens a page says so in `accent`; one that acts here keeps the value's
    // own colour and takes the hover of the rows that act without browsing, and its whole row takes the click — its
    // name and the gap beside it are part of what you point at. What the click said of itself is a line of its own under
    // the value it copied, aligned with it, so the row's value stays where it was and the confirmation is under the row
    // it belongs to.
    const property = (name, value, href, action, confirm = null, tip = "Copy the prompt") => v_flex().gap(2)
      .child(h_flex().gap(10).text_size(12)
        .when(Boolean(action), (el) => el.cursor_pointer().tooltip(tip).hover((s) => s.opacity(0.75))
          .on_click(click((_e, cx) => { cx.stop_propagation(); action(cx); })))
        .child(div().flex_none().text_color(t.dim).child(name))
        .child(div().flex_1().min_w(0).truncate().text_right()
          .when(Boolean(href), (el) => el.text_color(t.accent).cursor_pointer().tooltip(href).hover((s) => s.opacity(0.75))
            .on_click(click((_e, cx) => { cx.stop_propagation(); ui.browse(href); })))
          .child(value)))
      .when(Boolean(confirm), (el) => el.child(h_flex().child(div().flex_1())
        .child(div().text_size(11.5).text_color(confirm.error ? t.blocked : t.done).child(confirm.text))));

    // With one agent, linking it to a task is offered in the heading; with several, by a right click on one.
    const start = [
      ...(agents.length === 1 ? [action("link", "Link to task…", () => linkTo(agents[0]))] : []),
      ...(!item && agents.length ? [action("create", "Create ticket…", () => createTicket(createFor(task)))] : []),
      ...(!item ? [] : [ui.starting.has(task.key) ? action("starting", "starting…", null)
        : action("start", task.agents.length ? "Start another" : "Start work", () => openOverlay({ mod: "cc-start", kind: "dialog", width: 600, props: { item } }))]),
    ];
    // With several agents, the one of the pane you are in (else of the tab you are in) is marked as the list marks
    // the active task.
    const mine = agents.length > 1 && (agents.find((a) => a.address === ui.at?.terminal) ?? agents.find((a) => a.tab === ui.at?.tab));
    // Two lines: the agent and how it is doing, then its space, its branch and what its checkout says.
    const agentRows = agents.map((a) => v_flex().id(`ag-${task.key}-${a.address}`).flex_none().mx(8).px(4).py(4).gap(2).rounded(7).cursor_pointer()
      .when(a === mine, (el) => el.bg(t.selected)).when(a !== mine, (el) => el.hover((st) => st.bg(t.hover)))
      .on_click(click((_e, cx) => ui.go(a, cx))).on_mouse_down("right", click((_e, cx) => { cx.stop_propagation(); linkTo(a); }))
      .tooltip([a.label, placeOf(a), a.branch, a.link && `linked to ${a.link} by hand`].filter(Boolean).join(" · "))
      .child(h_flex().gap(8).items_center()
        .child(div().w(14).flex_none().flex().items_center().justify_center().children([pic(a, 14, t.foreground)].filter(Boolean)))
        .child(div().flex_1().min_w(0).truncate().child(a.label))
        .when(Boolean(a.pr), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.muted).child(`#${a.pr.number}`)))
        // How it is doing, as the builtin Agents panel shows it: a dot or a spinner, no word for it beside.
        .child(div().w(10).flex_none().flex().items_center().justify_center().child(a.offline ? ui.dot("unknown")
          : a.status === "working" ? svg(ICON("spinner")).size(10).text_color(t.working).spin(900) : ui.dot(a.status === "idle" ? "dim" : a.status))))
      .child(h_flex().pl(22).gap(8).items_center().text_size(11.5).text_color(t.dim)
        .when(Boolean(a.machine), (el) => el.child(ui.host(a.machine, `${task.key}-${a.address}`)))
        .child(div().flex_none().max_w(190).truncate()
          .when(typeof a.branch === "string" && Boolean(a.branch), (el) => el.tooltip(a.branch))
          .child([a.spaceName, a.branch].filter(Boolean).join(" · ")))
        .when(gitBits(a.git).length > 0, (el) => el.child(ui.gitState(a.git, `git-${task.key}-${a.address}`)))
        .child(div().flex_1())
        // Its terminal's address as hc takes it from this computer (t42, or d9l/t42 on another one); a click copies it.
        .child(div().id(`addr-${task.key}-${a.address}`).flex_none().px(4).rounded(4).text_size(11).cursor_pointer()
          .text_color(this.copied === a.address ? t.done : t.dim).hover((st) => st.bg(t.raised).text_color(t.foreground))
          .tooltip(`Copy ${a.address}`).on_mouse_down("left", ui.stop)
          .on_click(click((_e, cx) => {
            cx.stop_propagation();
            cx.write_to_clipboard(a.address);
            this.copied = a.address;
            cx.notify();
            spawn(cx, async (cx) => { await cx.sleep(1500); if (this.copied === a.address) { this.copied = null; cx.notify(); } });
          }))
          .child(this.copied === a.address ? "copied" : a.address))));
    // A closed agent stays where it worked: greyed, with what it was, a click starting it again in its folder.
    const closedRow = (a) => v_flex().id(`ag-${task.key}-${a.address}`).flex_none().mx(8).px(4).py(4).gap(2).rounded(7).cursor_pointer().opacity(0.55)
      .hover((st) => st.opacity(1).bg(t.hover))
      .on_click(click((_e, cx) => { cx.stop_propagation(); this.resume(cx, a); }))
      .on_mouse_down("right", click((_e, cx) => { cx.stop_propagation(); this.forget(a); cx.notify(); }))
      .tooltip([a.label, placeOf(a), a.branch, a.link && `linked to ${a.link} by hand`, "closed: click to resume it, right-click to forget it"].filter(Boolean).join(" · "))
      .child(h_flex().gap(8).items_center()
        .child(div().w(14).flex_none().flex().items_center().justify_center().children([pic(a, 14, t.dim)].filter(Boolean)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(a.label))
        .child(div().flex_none().text_size(11.5).text_color(this.resuming.has(a.address) ? t.dim : t.muted)
          .child(this.resuming.has(a.address) ? "resuming…" : "Resume"))
        .child(div().w(10).flex_none().flex().items_center().justify_center().child(ui.dot("unknown"))))
      .child(h_flex().pl(22).gap(8).items_center().text_size(11.5).text_color(t.dim)
        .when(Boolean(a.machine), (el) => el.child(ui.host(a.machine, `${task.key}-${a.address}`)))
        .child(div().flex_none().max_w(190).truncate()
          .when(typeof a.branch === "string" && Boolean(a.branch), (el) => el.tooltip(a.branch))
          .child([a.spaceName, a.branch].filter(Boolean).join(" · ")))
        .child(div().flex_1())
        .child(div().flex_none().child("closed")));
    const rows = [...agentRows, ...gone.map(closedRow)];
    // What the description links to, each once, and the items of the notes' marked list that point somewhere new: their
    // rows carry the site's icon. An item is its own row, read as it reads in the notes, with each link in it clickable on
    // its own — the row itself opens nothing, so nothing opens that was not pointed at. The marked block leaves the notes
    // for this section, so it is read once, here. A row wraps rather than cut — a long item or URL takes the lines it needs
    // and the row grows with it — so the mark and the icon keep to the first line, the same two pixels down into that line's
    // box.
    // Every row leads with the icon's column and its text after it, the column held empty where a row shows nothing in it,
    // so a description link, a plain item and a check box item all start their text at one x. One thing fills the column: a
    // check box's mark, or the site's icon of the link the row names — never both, so a check item that links shows its box
    // or tick and no icon.
    // The column, in a box of the icon's own size and drop, which a box, a tick and a site icon share a centre line by. A row
    // with nothing to read holds a line's height, so two marks a padding apart do not run into each other.
    const lead = (el, row) => {
      const part = rowLead(row);
      const blank = Array.isArray(row.segments) && !row.segments.length;
      return el.child(div().flex_none().when(blank, (e) => e.min_h(RESOURCE_LINE))
        .child(div().w(RESOURCE_COLUMN).h(RESOURCE_COLUMN).flex_none().flex().items_center().justify_center()
          .mt(RESOURCE_DROP).text_color(t.muted)
          .when(Boolean(part), (e) => e.child(part.mark ?? svg(`mods/cc-tasks/${part.icon}.svg`).size(RESOURCE_COLUMN)))));
    };
    const linkRows = res.links.map((l, n) => {
      const bare = l.text === l.url, title = bare ? this.titles[l.url] : "";
      if (bare) this.title(cx, l.url);
      return lead(h_flex().id(`link-${task.key}-${n}`).flex_none().mx(8).px(RESOURCE_PAD).py(RESOURCE_PAD).gap(8).items_start().rounded(7).cursor_pointer()
        .tooltip(l.url).hover((st) => st.bg(t.hover))
        .on_click(click((_e, cx) => { cx.stop_propagation(); ui.browse(l.url); })), l)
        .child(div().flex_1().min_w(0).text_size(12).child(title || l.text));
    });
    // A link in a row opens on a click of its own, which a body of Markdown gives no way to tell it to do, so the row is
    // made of its runs and links: its text in the page's own colour, each link in `accent`, browsing its URL on a click
    // that stops there. A segment shrinks rather than overflows when it is longer than the row, and the row wraps it.
    const itemRows = res.items.map((it, n) => lead(
      h_flex().id(`item-${task.key}-${n}`).flex_none().mx(8).px(RESOURCE_PAD).py(RESOURCE_PAD).gap(8).items_start().rounded(7), it)
      .child(h_flex().flex_1().min_w(0).flex_wrap().text_size(12).children(it.segments.map((seg) => div().min_w(0)
        .when(Boolean(seg.url), (el) => el.text_color(t.accent).cursor_pointer().tooltip(seg.url).hover((st) => st.opacity(0.75))
          .on_click(click((_e, cx) => { cx.stop_propagation(); ui.browse(seg.url); })))
        .child(seg.text)))));
    const resourceRows = [...linkRows, ...itemRows];
    const properties = [
      item?.state && ["State", item.state], item?.project && ["Project", item.project], item?.cycle && ["Cycle", item.cycle],
      ...(item?.custom ?? []).map((c) => [c.name, c.value, c.url || null]),
      item?.repo && ["Repo", item.repo], item?.author && ["Author", item.author],
      // The notes: the document's own address, or — while Linear has no document for them — the action that makes one.
      // A file's notes are the line the prompt spells, from this terminal's folder while it is inside it.
      n && ["Notes", making ? "Creating in Linear…" : row.value, null,
        row.makes ? (busy ? null : (cx) => this.createNotes(cx, n)) : row.foreign || unchecked ? null : (cx) => this.copyPrompt(n, cx),
        rowSaid, row.makes ? "Create the notes document in Linear" : "Copy the prompt"],
    ].filter(Boolean);

    return v_flex().id("cc-task-details").flex_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().flex_none().px(12).pt(12).pb(12).gap(8)
        .child(h_flex().gap(8).items_start()
          .child(ui.markBox(task, 14, 18))
          .child(div().flex_1().min_w(0).text_size(14).font_semibold().child(task.title))
          .when(isEpic(item), (el) => el.child(epicTag(t)))
          .when(Boolean(item), (el) => el.child(ui.icon("cc-open-issue", "mods/cc-tasks/open.svg", `Open in ${SOURCE[item.provider]}`, () => ui.browse(item.url)))))
        .when(Boolean(item), (el) => el.child(h_flex().pl(18).gap(8).items_center().text_size(11.5).text_color(t.dim)
          .child(ui.key(item, "accent")).child([item.provider === "review" ? "Review requested" : SOURCE[item.provider], item.project].filter(Boolean).join(" · "))))
        .when(labelsOf(item).length > 0, (el) => el.child(h_flex().pl(18).gap(5).flex_wrap().children(labelsOf(item).map((l) => ui.tag(l, "details")))))
        // Its parent, which it stands with; a task with children of its own can't have one.
        .when(!task.children.length, (el) => el.child(h_flex().pl(18).gap(8).items_center().text_size(11.5).text_color(t.dim)
          .when(Boolean(task.parent), (el) => el.child("Part of").child(h_flex().id(`parent-${task.key}`).flex_1().min_w(0).gap(6).cursor_pointer()
            .tooltip([task.parent.item && label(task.parent.item), task.parent.title, !task.parentTracked && "(set here, not in the tracker)"].filter(Boolean).join(" "))
            .hover((st) => st.opacity(0.75)).on_click(click((_e, cx) => { this.picked = task.parent.key; cx.notify(); }))
            .when(Boolean(task.parent?.item), (el) => el.child(div().flex_none().text_color(t.accent).child(label(task.parent.item))))
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(task.parent?.title ?? ""))))
          .when(!task.parent, (el) => el.child(div().flex_1()))
          .child(action("parent", task.parent ? "Change parent…" : "Set parent…", () => parentOf({ key: task.key, title: task.title, current: task.parent?.key ?? "",
            tracked: task.parentTracked ? task.parent.key : "" })))))
        .child(v_flex().px(10).py(8).gap(7).rounded(8).bg(t.raised).text_size(12)
          .child(h_flex().gap(8).items_center()
            .child(ui.dot(stageColor(stages, task.stage))).child(div().font_medium().child(stage?.[1] ?? task.stage))
            .when(Boolean(task.needsYou), (el) => el.child(div().text_color(t.blocked).child("needs you")))
            .when(Boolean(pri), (el) => el.child(div().text_color(t[pri[1]]).child(pri[0])))
            .when(Boolean(when), (el) => el.child(div().text_color(t[when.tone]).child(when.label))))
          .children(prs.map((pr) => h_flex().id(`pr-${task.key}-${pr.number}`).gap(7).items_center().cursor_pointer().hover((st) => st.opacity(0.75)).on_click(click(() => ui.browse(pr.url)))
            .tooltip(`#${pr.number} ${pr.title}`)
            .child(svg(ICON("git-compare")).size(11).flex_none().text_color(t.dim)).child(div().flex_none().text_color(t.muted).child(`PR #${pr.number}`))
            .children(ui.prBits(pr).map(([text, tone]) => div().flex_none().text_color(t[tone]).child(text)))
            .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(item?.provider === "review" ? `by ${pr.author}` : pr.title))))
          // The branch its first agent is on, and how it stands: uncommitted files, what its upstream has or it does.
          .when(Boolean(task.agents[0]?.branch), (el) => el.child(h_flex().gap(7).items_center()
            .child(svg(ICON("git-branch")).size(11).flex_none().text_color(t.dim))
            .child(div().flex_none().max_w(200).truncate().text_color(t.muted).child(task.agents[0].branch))
            .when(gitBits(task.agents[0].git).length > 0, (el) => el.child(ui.gitState(task.agents[0].git, `git-${task.key}`)))))
          .when(Boolean(task.parent), (el) => el.child(div().text_color(t.dim).child("It stands where its parent does.")))
          .when(Boolean(task.movable), (el) => el.child(h_flex().gap(6).flex_wrap().items_center().text_color(t.dim).child("Move to")
            .children([
              ...stages.map(({ id, name }) => {
                const on = task.stage === id;
                return div().id(`mv-${task.key}-${id}`).px(7).py(2).rounded(5).border_1().border_color(on ? t.accent : t.border).text_color(on ? t.accent : t.muted)
                  .cursor_pointer().hover((st) => st.bg(t.hover)).on_click(click((_e, cx) => { setStage(task.key, id, new Set(tasks.map((x) => x.key))); cx.notify(); })).child(name);
              }),
              // Its own stage again: the choice taken off, in every app this one syncs with.
              ...(task.chosen ? [div().id(`mv-${task.key}-auto`).px(7).py(2).rounded(5).border_1().border_color(t.border).text_color(t.muted)
                .cursor_pointer().hover((st) => st.bg(t.hover)).on_click(click((_e, cx) => { setStage(task.key, NO_STAGE, new Set(tasks.map((x) => x.key))); cx.notify(); }))
                .child("Use its own stage")] : []),
            ])))))
      .when(task.children.length > 0, (el) => el.child(section("subtasks", "Subtasks", task.children.length, [],
        task.children.map((child) => h_flex().id(`sub-${child.key}`).flex_none().mx(8).px(4).py(4).gap(8).items_center().rounded(7).cursor_pointer().tooltip(child.title)
          .hover((st) => st.bg(t.hover)).on_click(click((_e, cx) => { this.picked = child.key; cx.notify(); }))
          .child(div().w(10).flex_none().flex().justify_center().child(ui.mark(child)))
          .child(div().flex_1().min_w(0).truncate().child(child.title))
          .when(child.agents.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${child.agents.length} agent${child.agents.length === 1 ? "" : "s"}`)))
          .when(Boolean(child.item), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(label(child.item))))), true)))
      .child(section("agents", "Agents", rows.length, start, rows.length ? rows : [div().px(12).child(hint(task.agents.length || (task.closed ?? []).length
        ? "All its agents are hidden by the agent depth filter." : "No agent is on this yet."))], true))
      .child(section("notes", "Notes", null,
        n ? [...(sec.open ? [action("notes", docs ? "Open in Linear" : "Open notes", (cx) => this.openNotes(cx, n))] : []),
          // The ticket's document, moved from the project document the rule this change replaces named to the one its
          // key's prefix names: offered where a read found it there, and only the click moves it.
          ...(sec.move ? [action("move", moving ? "Moving…" : `Move under ${elsewhere.to}`, busy ? null : (cx) => this.move(cx, n))] : []),
          // The local file's notes, sent into the document on the click: nothing is sent before it, and there is nothing
          // to send while no file holds more than its title. Offered while Linear has no document for the notes: once one
          // exists, the file is its cache and Linear is where they are written (files.js's notesSection).
          ...(sec.upload ? [action("upload", uploading ? "Uploading…" : "Upload", busy ? null : (cx) => this.upload(cx, n))] : [])] : [],
        [
          // What the Upload said: what went into Linear, or what stopped it.
          ...(upSaid ? [div().text_size(11.5).text_color(upSaid.error ? t.blocked : t.done).child(upSaid.text)] : []),
          // What the Move said: the document as it is now, or why it is where it was.
          ...(moveSaid ? [div().text_size(11.5).text_color(moveSaid.error ? t.blocked : t.done).child(moveSaid.text)] : []),
          // The notes without the list Resources took from them. A file or document holding nothing but that list renders
          // no body — the hint is for notes with nothing in them at all, so it is decided before the list is cut.
          !n ? hint("Notes and a summary come with an agent in a git repo, on this computer or one that can be reached.")
            : files?.notes && res.text.trim() ? markdown(`cc-notes-${task.key}`, res.text)
            : files?.error ? null
            : hint(docs ? (files?.reading ? "Reading the document…" : "Nothing yet. Open in Linear to write the document.") : "Nothing yet. Open notes to write yours."),
          // A document that can't be read says why, beside the notes it last had; one that left Linear says so, and
          // which action makes another; a file whose notes are its document's cache says so, since Upload is not offered
          // for it.
          ...(files?.error ? [div().text_size(11.5).text_color(t.blocked).child(files.error)] : []),
          // What is known of the notes and the document, decided once (files.js's notesSection): the document gone, or
          // the file being its cache.
          ...(sec.notice ? [sec.notice.tone === "dim" ? hint(sec.notice.text)
            : div().text_size(11.5).text_color(t.working).child(sec.notice.text)] : []),
          // The document read, but its cache file could not be written: the notes are still here, and the cache says so.
          ...(files?.cacheError ? [div().text_size(11.5).text_color(t.working).child(`The notes could not be cached in ${n?.file}: ${files.cacheError}`)] : []),
          // A file at this path an older naming rule may have made for another task: left where it is, and not used.
          ...(files?.legacy ? [div().text_size(11.5).text_color(t.working).child("The file at this path was made for another task by the naming rule this change replaces. It is left as it is, and nothing of it is shown or uploaded.")] : []),
          ...(files?.unknown ? [div().text_size(11.5).text_color(t.working).child("An unmarked file here cannot be told from another task's file from before this change: it is not shown or uploaded.")] : []),
          ...(noteSaid ? [div().text_size(11.5).text_color(noteSaid.error ? t.blocked : t.muted).child(noteSaid.text)] : []),
        ].filter(Boolean)))
      .child(section("summary", s ? `Summary · ${ago(s.updatedAt)}` : "Summary", null,
        n ? [action("sum", busy === "summarize" ? "Summarizing…" : "Summarize", busy || !reads.length || !canSum ? null
          : (cx) => this.script(cx, n, "summarize", { notes: { root: n.root, key: n.key, file: n.file, terminal: n.terminal, legacy: n.legacy,
            github: n.github, on: n.machine,
            // Notes kept in a Linear document are read when the summary is written, not taken from what the panel shows.
            ...(docs ? { doc: n.doc } : {}) },
            title: task.title, branch: n.agent.branch, ai: shared("cc.settings")?.ai?.summary, present: agents.map((a) => a.address),
            agents: reads.map((a) => ({ key: a.address, label: a.label, agent: a.app, cwd: a.cwd, terminal: terminalId(a), on: a.machine, branch: a.branch })) }, 480_000)),
          ...(s ? [action("clear", "Clear", busy ? null : (cx) => this.script(cx, n, "clear", clearArgs(n)))] : [])] : [],
        [
          // With several agents, which transcripts Summarize reads: all it can, until you leave some out.
          ...(n && agents.length > 1 ? [h_flex().pb(4).gap(5).flex_wrap().items_center().text_size(11.5)
            .child(div().flex_none().text_color(t.dim).child("Reads"))
            .children(agents.map((a) => {
              const can = readable(a), on = reads.includes(a);
              return div().id(`reads-${task.key}-${a.address}`).flex_none().max_w(170).truncate().px(7).py(1).rounded(5).border_1()
                .border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim)
                .tooltip(!can ? (a.offline ? `${a.machine} is offline` : `${a.program ?? a.app ?? "This agent"}'s transcript can't be read: Claude Code and pi only`)
                  : `${on ? "Leave out" : "Read"} ${a.label} (${placeOf(a)}, ${a.address})`)
                .when(can, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click(click((_e, cx) => { toggleRead(a); cx.notify(); })))
                .when(!can, (el) => el.opacity(0.6))
                .child(a.label);
            }))] : []),
          ...(sumSaid ? [div().text_size(11.5).text_color(sumSaid.error ? t.blocked : t.dim).child(sumSaid.text)] : []),
          ...(!s ? (sumSaid ? [] : [hint(!n ? "No agent to summarize."
            : !canSum ? "A summary is kept beside the repo's notes: this agent is in no git repo."
            : reads.length ? `Summarize reads ${agents.length > 1 ? "the chosen agents' transcripts" : "the agent's transcript"}: goal, plan, decisions, what's not done.`
            : agents.some(readable) ? "Choose an agent to read." : "Summarize reads Claude Code and pi transcripts only.")]) : [
            ...(s.agents?.length > 1 ? [div().text_size(11).text_color(t.dim).child(`From ${s.agents.map((x) => x.label).join(", ")}`)] : []),
            sub("GOAL"), div().text_size(12).child(s.goal),
            ...(s.steps?.length ? [sub("PLAN"), ...s.steps.map((st) => h_flex().gap(7).items_start().text_size(12)
              .child(div().w(12).flex_none().text_color(t[STEP[st.state]?.[1] ?? "dim"]).child(STEP[st.state]?.[0] ?? "○"))
              .child(div().flex_1().min_w(0).text_color(st.state === "done" ? t.muted : t.foreground).child(st.text)))] : []),
            ...(s.decisions?.length ? [sub("DECISIONS AND ASSUMPTIONS"), ...s.decisions.map((d) => h_flex().gap(7).items_start().text_size(12)
              .child(div().flex_none().mt(1).px(4).rounded(4).bg(t.raised).text_size(9.5).font_semibold().text_color(t[KIND[d.kind]?.[1] ?? "muted"]).child(KIND[d.kind]?.[0] ?? d.kind))
              .child(div().flex_1().min_w(0).child(d.text)))] : []),
            ...(s.notDone?.length ? [sub("NOT DONE OR RISKY"), ...s.notDone.map((r) => h_flex().gap(7).text_size(12)
              .child(div().flex_none().text_color(t.working).child("!")).child(div().flex_1().min_w(0).child(r)))] : []),
          ]),
        ]))
      .when(Boolean(item?.description), (el) => el.child(section("description", "Description", null, [],
        [markdown(`cc-description-${task.key}`, item.description.trim(), t.muted),
          ...(item.description.length >= 600 ? [div().text_size(11).text_color(t.dim).child("…")] : [])])))
      // The id stays `links`: it is the key this section's fold state is stored under.
      .when(resourceRows.length > 0, (el) => el.child(section("links", "Resources", resourceRows.length, [], resourceRows, true)))
      .when(properties.length > 0, (el) => el.child(section("properties", "Properties", null, [], properties.map(([name, value, href, action, confirm, tip]) => property(name, value, href, action, confirm, tip)))));
  }
}
