// One list of tasks from everything cc-sync fetched and every agent Herdr runs, each in a stage. An agent Herdr no
// longer runs stays on its task, in `task.closed`, and decides nothing of it. No Herdr imports: the sidebar passes the
// live data in, and test/tasks.test.mjs runs this under Node.

import { docOf } from "./docs.js";

// The workflow: start a task with an agent (To do → In progress), review what it did, mark it ready, get its PR merged
// and out. A task its tracker calls done is not listed. To do is shown last, under the work that is under way; before
// it, Offline: tasks whose agents are all on a machine that can't be reached now.
//
// Where a task can be put by hand are settings' `stages`: [{ id, name, color }], in the order they follow. The first is
// where a task is without a choice (In review: its agents have stopped, or it came back after one worked) and the
// others hold while an agent on it has not worked since, and for settings' `holdHours` on a task with no agent left.
// `id` is what shared "cc.stage" and the synced files keep, so a stage renamed with its id keeps its tasks; one whose id
// is gone from the settings puts them in the first. These three are the defaults, and what a Herdr app uses while its
// settings load (a mod can't import another's, so cc-sync/settings.js carries them too, for the file it writes).
export const DEFAULT_STAGES = [
  { id: "review", name: "In review", color: "accent" },
  { id: "ready", name: "Ready", color: "ansi2" },
  { id: "shipped", name: "Shipped", color: "ansi5" },
];
const FIXED_STAGES = [["progress", "In progress"], ["offline", "Offline"], ["todo", "To do"]];
// The id "Use its own stage" writes: the choice taken off a task by hand, kept in shared state and the synced files as
// any other stage so a later clearing beats a stage another host chose earlier. stageOf reads it as no choice at all.
export const NO_STAGE = "auto";
const RESERVED = new Set([...FIXED_STAGES.map(([id]) => id), NO_STAGE]);

// Settings' stages as stages: an id (from the name when it has none), a name, and a theme colour. Nothing usable is the
// default three, since a task needs somewhere to come back to. An id is a slug of at most 32 characters, as state.js
// keeps one.
export function manualStages(stages) {
  const out = [];
  for (const s of Array.isArray(stages) ? stages : []) {
    const name = String(s?.name ?? s?.id ?? "").trim();
    const id = String(s?.id ?? name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/g, "");
    // In progress, Offline, To do and the cleared choice are not a task's to choose, and a second stage with an id
    // would be ambiguous.
    if (!name || !id || RESERVED.has(id) || out.some((o) => o.id === id)) continue;
    out.push({ id, name, color: String(s?.color ?? "").trim() || "dim" });
  }
  return out.length ? out : DEFAULT_STAGES;
}

// The stages the list shows, in order: In progress, the manual ones, Offline and To do.
export const stageList = (stages) => [FIXED_STAGES[0], ...stages.map(({ id, name }) => [id, name]), FIXED_STAGES[1], FIXED_STAGES[2]];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "space";
// An agent's terminal title without its leading status glyph.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").trim();
// Whether a GitHub repo ("owner/name") is one of a checkout's: any of its remotes, since a fork's issues and PRs
// live in its upstream.
const inRepo = (wanted, slugs) => Boolean(wanted) && [].concat(slugs ?? []).some((slug) => slug && slug.toLowerCase() === wanted.toLowerCase());

// As cc-sync keys "cc.repos".byCwd: a remote space's folders are another machine's.
export const repoKey = (cwd, machine) => (machine ? `${machine}:${cwd}` : cwd);

// Whether a branch is work on the item. Linear and Jira: the issue's own branch name, or its key as a whole word
// (sc-12 is not in sc-123-fix). GitHub issues: the number leading the branch (12-fix, gh-12-fix, me/12-fix) in that
// repo. Reviews: the PR's head branch in that repo.
function branchMatcher(item) {
  if (item.provider === "review") return (branch, _lower, slugs) => branch === item.branch && inRepo(item.repo, slugs);
  if (item.provider === "github") {
    const pattern = new RegExp(`(^|/)(gh-|issue-)?${item.number}(-|$)`);
    return (_branch, lower, slugs) => pattern.test(lower) && inRepo(item.repo, slugs);
  }
  const exact = (item.branchName ?? "").toLowerCase(), key = item.identifier.toLowerCase();
  const pattern = new RegExp(`(^|[^a-z0-9])${esc(key)}($|[^0-9])`);
  return (_branch, lower) => lower === exact || (lower.includes(key) && pattern.test(lower));
}

export function onBranch(item, branch, slugs) {
  return Boolean(branch) && branchMatcher(item)(branch, branch.toLowerCase(), slugs);
}

// What the filters go by. An agent that is its own task counts as GitHub's once its branch has a PR; "none" is an
// agent with neither an issue nor a PR.
export const FILTERS = [["linear", "Linear"], ["jira", "Jira"], ["github", "GitHub"], ["none", "No task"]];
export const DEPTHS = [["all", "All"], ["roots", "Roots"], ["2", "2 Levels"]];
export const DEFAULT_DEPTH = "all";
export const depthLimit = (depth) => (depth === "roots" ? 0 : depth === "2" ? 1 : Infinity);
export const agentDepth = (a) => (Number.isInteger(a?.depth) ? a.depth : 0);
// The agents and closed agents a depth filter leaves shown; a task with a tracker item is kept even when all its agents
// are hidden, while an agent's own task goes once it has no agent left to show.
export const shownAgents = (task, depth = DEFAULT_DEPTH) => depth && depth !== DEFAULT_DEPTH
  ? (task.agents ?? []).filter((a) => agentDepth(a) <= depthLimit(depth)) : (task.agents ?? []);
export const shownClosed = (task, depth = DEFAULT_DEPTH) => depth && depth !== DEFAULT_DEPTH
  ? (task.closed ?? []).filter((a) => agentDepth(a) <= depthLimit(depth)) : (task.closed ?? []);
export const keptAtDepth = (task, depth = DEFAULT_DEPTH) => sourceOf(task) !== "none"
  || shownAgents(task, depth).length > 0 || shownClosed(task, depth).length > 0;
export const sourceOf = (task) => task.item ? (task.item.provider === "review" ? "github" : task.item.provider) : task.pr ? "github" : "none";
// The High+ priority: Urgent and High as the trackers number them, on an issue (not an agent's own task).
export const highPriority = (task) => Boolean(task.item && task.item.priority > 0 && task.item.priority <= 2);
// Whether a task runs on a machine: its name as Herdr gives it, or "this" for this computer. A closed agent says
// nothing of it now.
export const onMachine = (task, machine) => task.agents.some((a) => (a.machine ?? "this") === machine);
// Whether the list's filters narrow it: any of the groups set.
export const hasFilters = (filters) => Boolean(filters?.source?.length || filters?.priority?.length || filters?.machine?.length
  || (filters?.depth && filters.depth !== DEFAULT_DEPTH));
// Whether the filter line has anything for its Clear to take off: a filter set, or text in the search box beside it.
export const anythingToClear = (filters, search) => hasFilters(filters) || Boolean(search);

// A task's key as the sidebar shows it: ENG-412 as it is, a GitHub issue or PR as repo#12.
// Where an agent runs: its space, and the machine it is on when that isn't this computer, by the name this Herdr
// gives it (`hc machine ls`), so the same agent reads differently from another computer.
export const placeOf = (a) => (a.machine ? `${a.spaceName} on ${a.machine}` : a.spaceName);
// The other computers a task's agents run on, in their order.
export const hostsOf = (agents) => [...new Set(agents.map((a) => a.machine).filter(Boolean))];
export const label = (item) => (item.repo ? `${item.repo.split("/").pop()}#${item.number}` : item.identifier);

const PR_ORDER = ["open", "draft", "merged", "closed"];
// Whether a key as someone types it names the item: short (fiber#931) or with the owner, in any case.
const named = (item, key) => label(item).toLowerCase() === key || item.identifier.toLowerCase() === key;
const finished = (item) => item?.stateType === "completed" || item?.stateType === "canceled";
// A task whose PR is merged has nothing left to wait for: it stays in the manual stages, even without an agent.
const merged = (task) => task.pr?.state === "merged";

// The window a stage chosen by hand holds a task with no agent, from settings' `holdHours`: 0 holds it not at all, and
// anything that isn't a number of hours is the default. Milliseconds, as the times it is compared with are.
export const DEFAULT_HOLD_HOURS = 24;
export const holdWindow = (hours) => 3_600_000 * (typeof hours === "number" && Number.isFinite(hours) && hours >= 0 ? hours : DEFAULT_HOLD_HOURS);

// The agents the sidebar shows, from settings' `ignoreLabels`: none whose terminal has one of those labels, whatever
// its value (`hc label $HC_TERMINAL_ID hc-bot=triage`). Anything that isn't a list is the default; [] leaves nobody out.
export const DEFAULT_IGNORE_LABELS = ["hc-bot"];
export function unlabelled(agents, terminals, labels) {
  const names = (Array.isArray(labels) ? labels : DEFAULT_IGNORE_LABELS).map(String);
  if (!names.length) return agents;
  const out = new Set(terminals.filter((t) => t?.labels && names.some((n) => Object.hasOwn(t.labels, n))).map((t) => t.address));
  return out.size ? agents.filter((a) => !out.has(a.address)) : agents;
}

// The agents' states come first, the most pressing one winning (an agent on an offline machine has none): an agent that needs you makes the task In progress
// and marked `needsYou`, which lists it ahead of the rest there; else a working agent makes it In progress.
// Otherwise any manual stage you put it in but the first holds, until an agent works again: what it did then is to
// review, so the task comes back to the first one. A task with no agent left keeps the stage you put it in, the first
// one included, for the window only, and then stands where it would without a choice; `NO_STAGE`, which is "Use its
// own stage", is that without one.
// Otherwise the first with an agent (idle, or finished), or the first when its PR is merged even without an agent; To
// do otherwise. A task in To do is movable by hand like one in a stage of yours: a stage you pick there is the same
// choice, under the same rules, so it holds for its window and lapses when one of its agents works.
// manual: the manual stages' ids, in order. chosen: { stage, at }; an agent whose state changed after `at` has worked
// since. A bare stage (how it was first stored) has no time and holds, but is older than any window. A stage the
// settings no longer have is the first one, and the task is movable there as in any stage you put it in: a task whose
// stage was taken away comes back to it, with or without agents. `chosen` in the answer is the stage a choice of yours
// put it in being the one it stands in, so there is one to take off with "Use its own stage".
function stageOf(agents, chosen, manual, { merged = false, now = Date.now(), holdMs = holdWindow() } = {}) {
  const [stored, since] = typeof chosen === "string" ? [chosen, Infinity] : [chosen?.stage, chosen?.at ?? 0];
  const picked = stored === NO_STAGE ? undefined : stored;
  const at = (stage, movable = false, needsYou = false) => ({ stage, movable, needsYou, chosen: Boolean(picked) && picked === stage });
  // An agent on a machine that is offline says nothing now: what Herdr last heard of it doesn't count.
  const here = agents.filter((a) => !a.offline);
  if (here.some((a) => a.status === "blocked")) return at("progress", false, true);
  if (here.some((a) => a.status === "working")) return at("progress");
  if (picked && !manual.includes(picked)) return at(manual[0], true);
  const stage = picked ?? manual[0];
  // A live agent that has not worked since holds the stage where you put it, the first one aside; with no agent left
  // the choice holds for the window, the first stage included, and a task with no choice at all has no window.
  const held = agents.length
    ? manual.indexOf(stage) > 0 && agents.every((a) => (a.since ?? 0) <= since)
    : Boolean(picked) && Number.isFinite(since) && now - since < holdMs;
  if (held) return at(stage, true);
  if (merged) return at(manual[0], true);
  if (agents.length && !here.length) return at("offline");
  return here.length ? at(manual[0], true) : at("todo", true);
}

// Where a task's notes and summary live, in the repo of its first agent in one, one on this computer before one on a
// machine that can be reached (`machine` then names it): <repo>/.agents/tasks/<ISSUE>.md for an issue or PR — a GitHub
// one's file is <owner>-<repo>-<number>.md, so two owners' same-named repositories keep their notes apart — else
// <space>-<terminal>.md, named by the terminal's own id ("t42"), not the machine it runs on, which a Herdr window
// there would name differently: `hc` never hands an id to a second terminal, so a tab renamed, or a tab closed and
// another opened in its place, can neither take its notes nor lend them. null without such an agent. A closed agent's
// folder counts too: the notes are the task's, and its worktree may still be there. A branch named after an issue that
// is no longer listed (finished, or out of the sprint) keeps that issue's file: `teams` are the known key prefixes
// ("eng", "sc"). `prefix` is what the files of one space share: an agent without a task may carry on with another
// one of them, and `legacy` is the file that space's terminals shared before each had its own. `doc` is where the same
// notes go when settings keep them in Linear documents instead of these files (docs.js); `documents` is whether they
// do, `sources` which tracker a ticket's key prefix belongs to and `projects` the Jira project it names, for a ticket
// a branch names whose own item is no longer listed. Notes kept in documents need no repo — an agent outside one has them — where files do, and `root` is
// where a file or the summary goes. `notes` is the settings' `notes`: the machine names a terminal's document title is
// made of (docs.js's nameOfMachine).
// A ticket's or issue's document carries its own `notesId` — the source-qualified identifier the work item has
// (`jira:SC-15490`, `github:alice/api#1`) — because the document's place is not its identity: a Jira ticket's document
// can still be under the project document the rule this change replaces named, while new notes are made under its key's
// prefix, and two agents' tasks can be built from either. The mark a read leaves beside the file is keyed by that
// identifier, so `alice/foo-bar#1` and
// `alice-foo/bar#1`, whose files the accepted collision makes one, are still two notes. An agent's own notes have no
// such identifier: they are the file's.
export function notesOf(agents, item, teams, { documents = false, sources = {}, projects = {}, notes = {} } = {}) {
  const lead = agents.find((a) => !a.machine && a.repo?.root) ?? agents.find((a) => !a.offline && a.repo?.root)
    ?? (documents ? agents.find((a) => !a.offline) ?? agents[0] : null);
  // A listed issue keeps its notes in a Linear document with no agent on it at all: an issue's document is the issue's,
  // and needs neither a repo nor a transcript to be read and opened.
  const base = lead ? { root: lead.repo?.root ?? null, agent: lead, machine: lead.machine }
    : documents && item ? { root: null, agent: null, machine: null }
    : null;
  if (!base) return null;
  if (item?.provider === "linear" || item?.provider === "jira")
    return { ...base, key: item.identifier, file: `${item.identifier}.md`, heading: `${item.identifier}: ${item.title}`,
      doc: { ...docOf({ item }), notesId: `${item.provider}:${item.identifier}` } };
  if (item) {
    // A GitHub issue's or review's file carries its owner: `alice/api#1` and `bob/api#1` are two tasks, and
    // `<repo>-<number>.md` gave them one file. A name the owner and a dash in the repository can still make the same
    // (`alice/foo-bar#1` and `alice-foo/bar#1`) is a known limit, not a thing another rule is built for.
    const owner = item.repo.split("/")[0], key = `${slug(item.repo.split("/").pop())}-${item.number}`;
    // `github` is the identifier its generated file's title line names, which tells a file the naming rule this change
    // replaces made for another task from one of this task's own, at a path the two rules can share.
    return { ...base, key, file: `${slug(owner)}-${key}.md`, heading: `${item.identifier}: ${item.title}`,
      github: item.identifier, doc: { ...docOf({ item, key }), notesId: `${item.provider === "review" ? "github" : item.provider}:${item.identifier}` } };
  }
  const m = teams.length ? (lead.branch ?? "").toLowerCase().match(new RegExp(`(?:^|[^a-z0-9])(${teams.join("|")})-(\\d+)`)) : null;
  if (m) {
    // A ticket's document is made under its key's prefix; the project a Jira one names is only the document the rule this
    // change replaces put it under, where one made then is still found. `docOf` keeps both, and the key alone is the
    // identity, so a task keeps its notes when the item leaves or rejoins the list.
    const id = `${m[1].toUpperCase()}-${m[2]}`, provider = sources[m[1].toUpperCase()] ?? null;
    const project = provider === "linear" ? null : projects[m[1].toUpperCase()] ?? null;
    return { ...base, key: id, file: `${id}.md`, heading: id, doc: { ...docOf({ key: id, provider, project }), notesId: `${provider ?? "key"}:${id}` } };
  }
  const terminal = String(lead.address).split("/").pop(), space = slug(lead.spaceName);
  return { ...base, key: slug(terminal), file: `${space}-${terminal}.md`, heading: `${lead.spaceName} · ${terminal}`,
    terminal, prefix: `${space}-`, legacy: `${space}.md`, doc: docOf({ space: lead.spaceName, terminal, machine: lead.machine, notes }) };
}

const needsYou = (agents) => agents.some((a) => !a.offline && a.status === "blocked");
// When a task's agents last changed state, and none if they haven't: a stage lists the work that just moved first.
const activity = (agents) => Math.max(0, ...agents.map((a) => (!a.offline && Number.isFinite(a.since) ? a.since : 0)));
// A due date as the number its day sorts by (20260115), and 0 without one.
const dayOf = (item) => Number(String(item?.dueDate ?? "").slice(0, 10).replace(/-/g, "")) || 0;
const today = (now) => { const d = new Date(now); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const NO_DAY = 99999999;
// Where a task comes in its stage. Starred tasks lead, and one that needs you before the work that merely moved
// recently. To do puts the tasks due today or overdue before the rest, then by priority; the other stages put the ones
// whose agents moved most recently first. Then by priority, and by the sooner due date.
function rank(task, day, agents = task.agents) {
  const star = task.starred ? 0 : 1, due = dayOf(task.item), priority = task.item?.priority || (task.item ? 5 : 6);
  if (task.stage === "todo") return [star, due && due <= day ? 0 : 1, priority, due || NO_DAY];
  return [star, needsYou(agents) ? 0 : 1, -activity(agents), priority, due || NO_DAY];
}
// A stage's key has four slots in To do, five elsewhere; only the order within a stage is read, the list grouping the
// tasks by stage, so a slot the other key lacks counts as none.
const byRank = (a, b) => a.rank.reduce((r, x, i) => r || x - (b.rank[i] ?? 0), 0);

// data: { linear, jira, github, repos, git, chosen, starred, stages, ignore, ignoreSpaces, parents } from shared state (and `now`, which
// the tests set to keep To do's due dates still), with settings' `documents` (the notes kept in Linear documents), `notes`
// (the machine names their terminal documents carry) and `holdHours`; live: { agents, panes, spaces, links, closed } from
// Herdr, where `offline` names the machines that can't be reached now. links: { <agent's address>: <task key> }, from the terminals' `cc.task` label: that agent belongs to that
// task whatever its branch, or with "none" to no task but its own. closed: the agents Herdr no longer runs, as the sidebar last
// saw them ({ address, app, program, programKey, icon, tint, space, spaceName, tab, tabName, machine, label, cwd, branch, repo, link }).
// git: { <repo key>: { branch, upstream, ahead, behind, changed } } as cc-sync reads it, keyed like repos. stages: settings'
// manual stages, as manualStages returns them. holdHours: how long a stage chosen by hand holds a task with no agent.
export function buildTasks(data, live) {
  const gh = data.github ?? {};
  const parentOf = new Map(Object.entries(live.parents ?? {}));
  for (const a of live.agents ?? []) if (a.parent && !parentOf.has(a.address)) parentOf.set(a.address, a.parent);
  const terminalDepth = (address) => {
    let n = 0, seen = new Set([address]), parent = parentOf.get(address);
    while (parent && !seen.has(parent)) { seen.add(parent); n++; parent = parentOf.get(parent); }
    return n;
  };
  const depthOf = (a) => (Number.isInteger(a?.depth) ? a.depth : terminalDepth(a.address));
  // A task put in a stage the settings no longer have is in the first one.
  const manual = manualStages(data.stages).map((s) => s.id);
  // The tasks you starred, which lead their stage.
  const stars = new Set(Array.isArray(data.starred) ? data.starred : []);
  const now = data.now ?? Date.now();
  const day = today(now);
  const holdMs = holdWindow(data.holdHours);
  // Where every task stands: one clock and one window for them all.
  const stand = (agents, chosen, isMerged) => stageOf(agents, chosen, manual, { merged: isMerged, now, holdMs });
  // Settings' ignore list names tasks by key, short (fiber#931) or with the owner (nervosnetwork/fiber#931).
  const ignore = (Array.isArray(data.ignore) ? data.ignore : []).map((key) => String(key).trim().toLowerCase());
  const ignored = (item) => Boolean(item) && ignore.some((key) => named(item, key));
  // Anything without a provider and key is not ours: shared state can still hold what an older version saved.
  const items = [...(data.linear?.issues ?? []), ...(data.jira?.issues ?? []), ...(gh.issues ?? []), ...(gh.reviews ?? [])]
    .filter((item) => item?.provider && item.identifier);
  // An open PR before a merged one, when a branch has had both.
  const prs = [...(gh.prs ?? [])].sort((a, b) => Number(b.state === "open" || b.state === "draft") - Number(a.state === "open" || a.state === "draft"));
  const teams = [...new Set(items.filter((i) => i.provider === "linear" || i.provider === "jira").map((i) => esc(i.identifier.split("-")[0].toLowerCase())))];
  // Which tracker each ticket key's prefix belongs to, from the listed tasks: a prefix two trackers both use is
  // nobody's, and a branch naming a ticket whose own item went is still placed by its prefix's tracker.
  const sources = {}, projects = {};
  for (const i of items) {
    if (i.provider !== "linear" && i.provider !== "jira") continue;
    const prefix = String(i.identifier).split("-")[0].toUpperCase();
    sources[prefix] = prefix in sources && sources[prefix] !== i.provider ? null : i.provider;
    // A Jira project names the documents of its tickets while their items are listed, and is the only record of that
    // for a ticket a branch names once the item is not. Two Jira items with one prefix naming different projects say
    // nothing, as two trackers with one prefix do for `sources`.
    if (i.provider === "jira" && i.project) projects[prefix] = prefix in projects && projects[prefix] !== i.project ? null : i.project;
  }
  const documents = Boolean(data.documents);
  const notes = data.notes ?? {};
  const tasks = items.map((item) => ({ key: `${item.provider}:${item.identifier}`, item, title: item.title, agents: [] }));
  // A month of closed agents can make thousands of comparisons in one render.
  const matchers = items.map(branchMatcher);
  const byBranch = (branch, slugs) => {
    if (!branch) return null;
    const lower = branch.toLowerCase();
    return tasks.find((_, i) => matchers[i](branch, lower, slugs));
  };
  const own = new Map();
  const spacesById = new Map();
  for (const space of live.spaces) spacesById.set(space.id, space);
  const ignoredSpaces = Array.isArray(data.ignoreSpaces) && data.ignoreSpaces.length ? new Set(data.ignoreSpaces) : null;

  for (const a of live.agents) {
    const space = spacesById.get(a.space);
    if (!space || ignoredSpaces?.has(space.name)) continue;
    const tab = space.tabs.find((t) => t.id === a.tab);
    if (!tab) continue;
    const pane = live.panes.find((p) => p.pane === a.pane);
    const repo = pane?.cwd ? data.repos?.[repoKey(pane.cwd, space.machine)] ?? null : null;
    // What cc-sync last read of its checkout: uncommitted files, and how far its branch is from its upstream.
    const git = pane?.cwd ? data.git?.[repoKey(pane.cwd, space.machine)] ?? null : null;
    const depthNow = depthOf(a);
    const agent = { address: a.address, depth: depthNow, status: a.status, since: a.since ?? null, app: a.app ?? a.program?.key, program: a.program?.name,
      programKey: a.program?.key ?? a.app ?? null, icon: a.program?.icon ?? null, tint: a.program?.tint ?? true,
      space: space.id, spaceName: space.name, tab: tab.id, tabName: tab.name, machine: space.machine ?? null,
      offline: Boolean(space.machine) && (live.offline ?? []).includes(space.machine),
      // What tells it apart in a list: the tab's name, or for a tab nobody named, what the agent calls its work.
      label: tab.named ? tab.name : clean(a.title) || a.program?.name || tab.name,
      cwd: pane?.cwd ?? null, branch: pane?.branch ?? null, repo, git, link: String(live.links?.[a.address] ?? "").trim().toLowerCase() || null };
    // Linked by hand first, else by its branch. An agent on no issue's branch is a task of its own, one per tab: an
    // agent and its helpers in panes beside it.
    let task = (agent.link && tasks.find((t) => named(t.item, agent.link)))
      || (agent.link === "none" ? null : byBranch(agent.branch, repo?.slugs));
    if (!task) {
      task = own.get(tab.id);
      if (!task) own.set(tab.id, task = { key: `tab:${tab.id}`, item: null, title: agent.label, agents: [] });
    }
    task.agents.push(agent);
  }

  // The agents Herdr no longer runs stay on their task: it is where their work was, and where a click starts them
  // again. They join it as the live ones do, by hand or by branch, or the tab's own task while a live agent holds it.
  // They decide nothing of the task: its stage, its rank and its notes' lead are its live agents'. One that a live
  // agent's own tab also holds is still shown: two agents in one folder are two agents.
  for (const closed of live.closed ?? []) {
    if (ignoredSpaces?.has(spacesById.get(closed.space)?.name ?? closed.spaceName)) continue;
    const task = (closed.link && tasks.find((t) => named(t.item, closed.link)))
      || (closed.link === "none" ? null : byBranch(closed.branch, closed.repo?.slugs))
      || (closed.tab ? own.get(closed.tab) : null);
    if (task) (task.closed ??= []).push({ ...closed, closed: true, depth: depthOf(closed) });
  }

  const all = [...tasks, ...own.values()].map((task, i) => {
    const { item, agents } = task;
    // Its PRs: each agent's branch's, and for an issue any other whose branch is named after it, unless that one
    // was closed without merging. A review is its own PR. `pr` is the first, for where one stands for the task.
    for (const a of agents) a.pr = a.branch ? prs.find((p) => p.branch === a.branch && inRepo(p.repo, a.repo?.slugs)) ?? null : null;
    const found = item?.provider === "review" ? [item.pr]
      : [...agents.map((a) => a.pr).filter(Boolean), ...(item ? prs.filter((p) => p.state !== "closed" && p.branch && matchers[i](p.branch, p.branch.toLowerCase(), p.repo)) : [])];
    task.prs = found.filter((p, n) => found.findIndex((q) => q.url === p.url) === n)
      .sort((a, b) => PR_ORDER.indexOf(a.state) - PR_ORDER.indexOf(b.state) || b.number - a.number);
    task.pr = task.prs[0] ?? null;
    Object.assign(task, stand(agents, data.chosen?.[task.key], merged(task)),
      { starred: stars.has(task.key), notes: notesOf([...agents, ...(task.closed ?? [])], item, teams, { documents, sources, projects, notes }), parent: null, children: [] });
    task.rank = rank(task, day);
    return task;
  // A finished issue goes, and the agents on its branch with it; so does one you ignore.
  }).filter((task) => !finished(task.item) && !ignored(task.item)).sort(byRank);

  // A task's parent is the one its tracker gives it (Linear's parent issue; Jira's epic, which a Sub-task takes from
  // its Story), when that one is listed too; else the one chosen here, data.parents:
  // { <child's key>: <parent's key> }. Two levels at most: a task that is someone's parent is nobody's child. A parent stands where the agents of the whole family put it (its own and its children's), with its own
  // stage chosen by hand; its children stand with it, right after it in the list, each still marked by its own agents.
  const byKey = new Map(all.map((task) => [task.key, task]));
  const chosen = { ...(data.parents ?? {}) }, tracked = new Set();
  for (const task of all) {
    const parent = task.item?.parent && byKey.get(`${task.item.provider}:${task.item.parent}`);
    if (parent) { chosen[task.key] = parent.key; tracked.add(task.key); }
  }
  const pairs = Object.entries(chosen).filter(([child, parent]) => child !== parent && byKey.has(child) && byKey.has(parent));
  const parents = new Set(pairs.map(([, parent]) => parent));
  for (const [childKey, parentKey] of pairs) {
    if (parents.has(childKey)) continue;
    const child = byKey.get(childKey), parent = byKey.get(parentKey);
    child.parent = parent;
    // Whether the tracker says so, or only this sidebar.
    child.parentTracked = tracked.has(childKey);
    parent.children.push(child);
  }
  for (const parent of all) {
    if (!parent.children.length) continue;
    const family = [...parent.agents, ...parent.children.flatMap((child) => child.agents)];
    // Where a child stands on its own, for its mark: its agents, or its merged PR when it has none.
    const own = new Map(parent.children.map((child) => [child, stand(child.agents, undefined, merged(child)).stage]));
    const base = stand(family, data.chosen?.[parent.key], merged(parent));
    let stage = base.stage, movable = base.movable;
    // Without an agent of its own, a parent is as far along as its children: the earliest manual stage any of them
    // stands in, once none of their agents is working.
    if (!parent.agents.length && stage === "todo") {
      const found = [...own.values()].filter((s) => manual.includes(s)).map((s) => manual.indexOf(s));
      if (found.length) { stage = manual[Math.min(...found)]; movable = true; }
    }
    Object.assign(parent, { ...base, stage, movable, family });
    parent.rank = rank(parent, day, family);
    // `own` is what a child's mark shows: where its own agents alone would put it (To do, In progress, Offline),
    // except that one whose agents have all stopped stands in whatever manual stage its parent does.
    for (const child of parent.children) {
      const mine = own.get(child);
      Object.assign(child, { own: mine === manual[0] && manual.includes(stage) ? stage : mine, stage, movable: false });
      child.rank = rank(child, day);
    }
    // A child's star leads its siblings; it can't leave its family.
    parent.children.sort(byRank);
  }
  // An epic with no children left (their parents were changed) is no task of its own: it goes, unless an agent is
  // still on it, closed or not.
  const emptyEpic = (task) => task.item?.provider === "jira" && task.item.level === 1 && !task.children.length && !task.agents.length && !task.closed?.length;
  return all.filter((task) => !task.parent && !emptyEpic(task)).sort(byRank).flatMap((task) => [task, ...task.children]);
}

// The agents Herdr no longer runs, from what was last seen of them (`seen`: { <address>: what it was, `at`, when it
// was last live, and `resumedAs`, the terminal a resume made of it }) and the live ones. A machine that can't be
// reached says nothing of its agents: they are out of sight, not gone, and are kept as they were. A record is dropped
// once it is older than `keep` (a month), and one whose resumed terminal runs is its agent now. Answers `closed`
// ({ ...what it was, address, closed: true }) and `kept`, the records to save.
export function goneAgents(seen, live, offline = [], now = Date.now(), keep = 30 * 86400_000) {
  const addresses = new Set(live.map((a) => a.address));
  const closed = [], kept = {};
  for (const [address, record] of Object.entries(seen ?? {})) {
    // A live agent is remembered from what it is now, not from what it was.
    if (addresses.has(address)) continue;
    // A resume that runs is this agent's work: a slow start, or a window reloaded while it waited, makes no second one.
    if (record.resumedAs && addresses.has(record.resumedAs)) continue;
    if (record.machine && offline.includes(record.machine)) { kept[address] = record; continue; }
    if (now - (record.at ?? 0) > keep) continue;
    kept[address] = record;
    closed.push({ ...record, address, closed: true });
  }
  return { closed, kept };
}

// Shared "cc.starred" (the keys of the tasks you starred, sorted) once `key` is starred or not. A key stays while its
// task isn't listed (a filter hides it, or one fetched again comes back): the star is yours, not the list's.
export function nextStar(prev, key, on) {
  const keys = new Set(Array.isArray(prev) ? prev : []);
  if (on) keys.add(key); else keys.delete(key);
  return [...keys].sort();
}

// Shared "cc.stage" once `key` is put in `stage` at `at`. The first manual stage is kept as a stage too, not as no
// entry: with settings' `sync` it has to beat an older later stage another host still has, and `NO_STAGE` is kept the
// same way, being the choice a task's own stage was given back. With `live` (the keys of the
// tasks there are), those of tasks that are gone (a closed tab, a finished issue) drop out. A bare stage gets a time,
// from which an agent's work ends it.
export function nextStage(prev, key, stage, live, at) {
  const next = Object.fromEntries(Object.entries(prev ?? {}).filter(([k]) => k !== key && (!live || live.has(k)))
    .map(([k, v]) => [k, typeof v === "string" ? { stage: v, at } : v]));
  next[key] = { stage, at };
  return next;
}

// A stage entry as { stage, at }. A bare stage (how it was first stored) has no time, so it is the oldest choice.
const entryOf = (prev, key) => { const v = prev?.[key]; return typeof v === "string" ? { stage: v, at: 0 } : { stage: v?.stage, at: v?.at ?? 0 }; };

// Shared "cc.stage" once `key`, which stood in `stage` when it was given its parent at `at`, moves under `to` ("" for
// none). A family's stage is its work's, so a stage past the first goes with the task: to a new parent that has no
// children of its own (`others`) and no choice of its own, or to the task itself when it is left on its own and has no
// choice of its own made since. Nothing changes when there is nothing past the first to carry; `prev` comes back as it
// is.
export function carryStage(prev, { key, to, stage, others, manual, live, at }) {
  const target = to || key, mine = entryOf(prev, target);
  if (!manual.includes(stage) || stage === manual[0]) return prev;
  // A choice of a parent's own is a stage past the first: the first one, and one the settings no longer have, is none.
  const picked = Boolean(mine.stage) && mine.stage !== manual[0] && manual.includes(mine.stage);
  if (to ? others || picked : mine.at > at) return prev;
  return nextStage(prev, target, stage, live, at);
}

// Shared "cc.stage" once the parent `was` loses its last child at `at`: `siblings` are the children it keeps, `agents`
// what runs on it (closed ones too). A choice of its own becomes `NO_STAGE`: it has nothing left of the family that
// choice was about, so the task stands where it stands without a choice (To do, or the first stage when its PR is
// merged), not in a stage nobody put it in. `NO_STAGE` is an entry like any other, with `at` its own, so it beats an
// older stage another host still has. A choice made after `at` is the newer choice, and one on a task with work of its
// own may be about that work, so both stay. The list is no help here: a parent it dropped, as an epic with no children
// is, must not come back with the choice it lost, so no entry is pruned.
export function resetStage(prev, { was, siblings, agents, manual, at }) {
  const left = entryOf(prev, was);
  if (!left.stage || left.stage === manual[0] || left.stage === NO_STAGE || siblings || agents || left.at > at) return prev;
  return nextStage(prev, was, NO_STAGE, null, at);
}

// Shared "cc.reparent" once `key` is given `parent` after standing under `was` (task keys) in `stage`, at `at`: a
// choice for the list to settle, or none for one that changes nothing or goes back to where it was, which drops what
// another pick left waiting.
export function nextReparent(prev, { key, was, to, stage, at }) {
  const next = { ...(prev ?? {}) };
  delete next[key];
  if (was !== to) next[key] = { was, to, stage, at };
  return next;
}

// `pending` ({ <key>: { was, to, stage, at } }, the parent choices the list has yet to show) against the tasks as it
// has them now: the ones it shows under their new parent, with the stage the task stood in, and the keys to drop, those
// it still doesn't show and that were chosen longer ago than `keep` (5 minutes, for a tracker that turned the change
// down). One it shows is taken however late it is: the stage helpers keep a newer choice anyway.
export function settleReparents(pending, tasks, now = Date.now(), keep = 5 * 60_000) {
  const shown = [], drop = [];
  for (const [key, p] of Object.entries(pending ?? {})) {
    if (tasks.some((task) => task.key === key && (task.parent?.key ?? "") === p.to)) shown.push({ key, ...p });
    else if (!Number.isFinite(p?.at) || now - p.at >= keep) drop.push(key);
  }
  return { shown, drop };
}

// Shared "cc.stage" and "cc.reparent" once the list settles the parent choices it now shows: `chosen` and `pending`
// ({ <key>: { was, to, stage, at } }), the tasks as it has them, and the manual stages' ids. The ones it shows move both
// parents' stages (see carryStage and resetStage); the others wait, and `keep` (5 minutes) drops the ones a tracker
// never made real. Answers the two next values and whether either changed.
export function settleStages(chosen, pending, tasks, manual, now = Date.now(), keep = 5 * 60_000) {
  const { shown, drop } = settleReparents(pending, tasks, now, keep);
  if (!shown.length && !drop.length) return { stage: chosen, pending, changed: false };
  const live = new Set(tasks.map((x) => x.key)), arriving = {};
  // A parent this settles is kept through the carries, even one the list no longer has, so the reset still finds it.
  const kept = new Set([...live, ...shown.map((x) => x.was)]);
  for (const { to } of shown) if (to) arriving[to] = (arriving[to] ?? 0) + 1;
  let stage = chosen;
  for (const { key, to, stage: stood, at } of shown) {
    // A child arriving now is not one the new parent had of its own.
    const into = tasks.find((x) => x.key === to);
    stage = carryStage(stage, { key, to, stage: stood, at, live: kept, manual, others: into ? Math.max(0, into.children.length - (arriving[to] ?? 0)) : 0 });
  }
  // The parents left behind are done last: what resetStage writes for one the list no longer has is not pruned then.
  for (const { was, at } of shown) {
    const left = tasks.find((x) => x.key === was);
    stage = resetStage(stage, { was, at, manual, siblings: left?.children.length ?? 0, agents: left ? left.agents.length + (left.closed?.length ?? 0) : 0 });
  }
  const rest = { ...pending };
  for (const key of [...shown.map((x) => x.key), ...drop]) delete rest[key];
  return { stage, pending: rest, changed: true };
}

// Shared "cc.parents" ({ <child's key>: <parent's key> }) and "cc.parentsAt" (when each was chosen) once `key` is
// given `parent`. "No parent" is kept as "", which names no task, for the same reason as In review above. With
// `live`, the entries of tasks that are gone drop out; the others keep their times.
export function nextParents(prev, prevAt, key, parent, live, at) {
  const parents = Object.fromEntries(Object.entries(prev ?? {})
    .filter(([child, p]) => child !== key && (!live || (live.has(child) && (p === "" || live.has(p))))));
  parents[key] = parent || "";
  return { parents, parentsAt: Object.fromEntries(Object.keys(parents).map((k) => [k, k === key ? at : prevAt?.[k] ?? 0])) };
}
