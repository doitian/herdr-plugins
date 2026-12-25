// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { notesOf, buildTasks, goneAgents, onBranch, sourceOf, highPriority, onMachine, hasFilters, anythingToClear, shownAgents, shownClosed, keptAtDepth, nextStage, nextStar, nextParents, carryStage, resetStage, nextReparent, settleReparents, settleStages, placeOf, hostsOf, manualStages, stageList, DEFAULT_STAGES, DEFAULT_HOLD_HOURS, NO_STAGE, unlabelled, DEFAULT_IGNORE_LABELS } from "../mods/cc-tasks/tasks.js";
import { DEFAULTS } from "../mods/cc-sync/settings.js";
import { notesCacheId, notesLookupOwns } from "../mods/cc-tasks/files.js";

const linear = (identifier, more = {}) => ({ provider: "linear", identifier, title: identifier, stateType: "unstarted", state: "Todo", branchName: "", ...more });
const prOf = (branch, state, repo = "acme/api") => ({ number: 1, title: "pr", url: "", repo, branch, state, ci: "pass", review: null });

// One space with a tab and an agent per entry: [status, branch].
function live(...agents) {
  const tabs = agents.map((_, i) => ({ id: `tab${i}`, name: `tab ${i}`, named: true }));
  return {
    spaces: [{ id: "s", name: "api", machine: null, tabs }],
    panes: agents.map(([, branch], i) => ({ pane: `p${i}`, tab: `tab${i}`, cwd: `/code/${i}`, branch })),
    agents: agents.map(([status], i) => ({ address: `t${i}`, pane: `p${i}`, space: "s", tab: `tab${i}`, status, title: `agent ${i}` })),
  };
}
const repos = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`/code/${i}`, { root: `/code/${i}`, main: "/code/api", slugs: ["me/api", "acme/api"] }]));
const stages = (tasks) => Object.fromEntries(tasks.map((t) => [t.key, t.stage]));

test("High priority is Urgent and High tickets, not agents or lower priorities", () => {
  const of = (item) => highPriority({ item });
  assert.deepEqual([1, 2, 3, 4, 0].map((priority) => of(linear("A-1", { priority }))), [true, true, false, false, false]);
  assert.equal(of(null), false);
  assert.equal(highPriority({ item: null, agents: [] }), false);
});

test("an issue key matches a branch as a whole word", () => {
  assert.ok(onBranch(linear("SC-12"), "sc-12-fix-login"));
  assert.ok(onBranch(linear("SC-12"), "ian/SC-12"));
  assert.ok(!onBranch(linear("SC-12"), "sc-123-other"));
  assert.ok(onBranch(linear("SC-12", { branchName: "ian/fix-login" }), "ian/fix-login"));
});

test("GitHub issues and reviews match only in their repo", () => {
  const issue = { provider: "github", identifier: "acme/api#57", number: 57, repo: "acme/api" };
  assert.ok(onBranch(issue, "57-broken-links", "acme/api"));
  assert.ok(onBranch(issue, "ian/gh-57-links", "Acme/API"));
  assert.ok(!onBranch(issue, "57-broken-links", "acme/web"));
  assert.ok(!onBranch(issue, "570-other", "acme/api"));
  const review = { provider: "review", identifier: "acme/api#9", number: 9, repo: "acme/api", branch: "feature" };
  assert.ok(onBranch(review, "feature", "acme/api"));
  assert.ok(!onBranch(review, "feature", null));
});

test("a task without agents is To do, unless its PR is merged; one its tracker finished is not listed", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2", { stateType: "started", state: "In Progress" }), linear("A-4"),
    linear("A-7", { stateType: "completed", state: "Done" }), linear("A-8", { stateType: "canceled", state: "Won't do" })] },
    github: { prs: [prOf("a-4-x", "merged")], issues: [{ provider: "github", identifier: "acme/api#7", number: 7, repo: "acme/api", title: "i" }],
      reviews: [{ provider: "review", identifier: "acme/api#8", number: 8, repo: "acme/api", title: "r", branch: "b", pr: prOf("b", "open") }] } };
  const tasks = buildTasks(data, live());
  assert.deepEqual(stages(tasks), { "linear:A-1": "todo", "linear:A-2": "todo", "linear:A-4": "review", "github:acme/api#7": "todo", "review:acme/api#8": "todo" });
  assert.equal(tasks.find((t) => t.key === "linear:A-4").pr.state, "merged");
  // Every one of them can be moved by hand from where it stands, To do included: that is how an epic in Ready gets
  // back, and how it is put somewhere else again.
  assert.deepEqual(tasks.filter((t) => t.movable).map((t) => t.key), tasks.map((t) => t.key));
});

test("agents join their issue; the rest are tasks of their own", () => {
  const tasks = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(3) }, live(["working", "a-1-x"], ["idle", "a-1-x"], ["idle", "main"]));
  assert.equal(tasks.length, 2);
  const issue = tasks.find((t) => t.key === "linear:A-1"), own = tasks.find((t) => t.key === "tab:tab2");
  assert.equal(issue.agents.length, 2);
  assert.equal(issue.stage, "progress");
  assert.ok(!issue.movable);
  assert.equal(own.title, "tab 2");
  assert.deepEqual([own.stage, own.movable], ["review", true]);
  assert.equal(own.notes.file, "api-t2.md");
  assert.deepEqual([own.notes.key, own.notes.prefix, own.notes.legacy], ["t2", "api-", "api.md"]);
  assert.equal(issue.notes.key, "A-1");
  assert.equal(issue.notes.file, "A-1.md");
});

test("an agent with no task keeps its notes in its own file, named by its terminal and not its tab's name", () => {
  const [own] = buildTasks({ repos: repos(1) }, live(["idle", "main"]));
  // Two tabs named the same in two spaces keep their own files: only the terminal tells them apart.
  const far = live(["idle", "main"]);
  far.spaces.push({ id: "r", name: "box", machine: "d7l", tabs: [{ id: "rt", name: "tab 0", named: true }] });
  far.panes.push({ pane: "rp", tab: "rt", cwd: "/srv/api", branch: "main" });
  far.agents = [{ address: "d7l/t9", pane: "rp", space: "r", tab: "rt", status: "idle", title: "far" }];
  const [there] = buildTasks({ repos: { "d7l:/srv/api": { root: "/srv/api", main: "/srv/api", slugs: ["acme/api"] } } }, far);
  assert.deepEqual([own.notes.file, own.notes.key, own.notes.heading], ["api-t0.md", "t0", "api · t0"]);
  // A terminal on another computer is named no differently there: the machine is no part of its file.
  assert.deepEqual([there.notes.file, there.notes.key, there.notes.heading], ["box-t9.md", "t9", "box · t9"]);
  assert.deepEqual([there.notes.terminal, there.notes.prefix, there.notes.legacy], ["t9", "box-", "box.md"]);
});

// The settings' machine names are what buildTasks hands a non-task agent's document: the title carries them, and the
// file beside it does not.
test("the settings' machine names reach the document title buildTasks gives a non-task agent", () => {
  const notes = { machine: "d7l", machines: { d7r: "d7l" } };
  const [own] = buildTasks({ repos: repos(1), documents: true, notes }, live(["idle", "main"]));
  assert.deepEqual(own.notes.doc, { parent: "api", title: "d7l/t0" });
  assert.equal(own.notes.file, "api-t0.md");
  const far = live(["idle", "main"]);
  far.spaces.push({ id: "r", name: "box", machine: "d7r", tabs: [{ id: "rt", name: "tab 0", named: true }] });
  far.panes = [{ pane: "rp", tab: "rt", cwd: "/srv/api", branch: "main" }];
  far.agents = [{ address: "d7r/t9", pane: "rp", space: "r", tab: "rt", status: "idle", title: "far" }];
  const [there] = buildTasks({ repos: { "d7r:/srv/api": { root: "/srv/api", main: "/srv/api", slugs: ["acme/api"] } }, documents: true, notes }, far);
  assert.deepEqual([there.notes.doc.title, there.notes.file], ["d7l/t9", "box-t9.md"]);
});

// Where the notes go when the settings keep them in Linear documents: the organization the task belongs to and the
// notes' own document under it, or, for a Linear issue, the document titled notes in the issue itself.
test("a task's notes name the Linear document they are kept in, by organization", () => {
  const agent = { address: "t1", space: "s", spaceName: "api", pane: "p", tab: "tab", status: "idle", repo: { root: "/code/0" } };
  const notes = { machine: "d7l", machines: { d7r: "d7l" } };
  const doc = (item, extra = {}) => notesOf([{ ...agent, ...extra }], item, [], { notes }).doc;
  assert.deepEqual(doc(linear("SOL-43")), { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" });
  // A Jira ticket's document is under its key's prefix, whatever its item's project is called: the project is only the
  // document the rule this change replaces put it under, and where these notes are looked for too.
  assert.deepEqual(doc({ provider: "jira", identifier: "SOL-12", title: "t", project: "Solopreneur" }), { parent: "SOL", title: "SOL-12", alt: "Solopreneur", notesId: "jira:SOL-12" });
  assert.deepEqual(doc({ provider: "github", identifier: "nervosnetwork/fiber#931", number: 931, repo: "nervosnetwork/fiber", title: "i" }),
    { parent: "nervosnetwork", title: "nervosnetwork/fiber#931", notesId: "github:nervosnetwork/fiber#931" });
  // An agent on no task: its space's document, and its own document under it named by its machine and terminal.
  assert.deepEqual(notesOf([agent], null, [], { notes }).doc, { parent: "api", title: "d7l/t1" });
  // Another machine's terminal takes the canonical name the settings give it, under the same space's document.
  assert.deepEqual(notesOf([{ ...agent, machine: "d7r" }], null, [], { notes }).doc, { parent: "api", title: "d7l/t1" });
  assert.deepEqual(notesOf([{ ...agent, machine: "d7r" }], null, [], { notes: { machine: "d7l" } }).doc, { parent: "api", title: "d7r/t1" });
  // Its file is the machine's own checkout's, where the terminal id is unique: the name it goes by stays there.
  assert.equal(notesOf([{ ...agent, machine: "d7r" }], null, [], { notes }).file, "api-t1.md");
  // An issue its branch names, with no item to say which tracker it is in: its key's prefix is the team or project.
  assert.deepEqual(notesOf([{ ...agent, branch: "sol-7-x" }], null, ["sol"]).doc, { parent: "SOL", title: "SOL-7", notesId: "key:SOL-7" });
});

// A GitHub issue's or review's notes file carries the owner as well as the repository, so `alice/api#1` and
// `bob/api#1` — different tasks — no longer keep one file. The key, which the summary and the document follow, still
// names the repository alone. Two names that a dash still lets collide are a known, accepted limit.
test("a GitHub issue's or review's notes file carries its owner", () => {
  const agent = { address: "t1", space: "s", spaceName: "api", pane: "p", tab: "tab", status: "idle", repo: { root: "/code/0" } };
  const of = (identifier, repo, provider = "github") =>
    notesOf([agent], { provider, identifier, repo, number: Number(identifier.split("#")[1]), title: "t" }, []);
  assert.deepEqual([of("alice/api#1", "alice/api").key, of("alice/api#1", "alice/api").file], ["api-1", "alice-api-1.md"]);
  assert.deepEqual([of("bob/api#1", "bob/api").key, of("bob/api#1", "bob/api").file], ["api-1", "bob-api-1.md"]);
  assert.equal(of("alice/api#9", "alice/api", "review").file, "alice-api-9.md");
  // The accepted limit: the owner and a repository with a dash can still make one name.
  assert.equal(of("alice/foo-bar#1", "alice/foo-bar").file, "alice-foo-bar-1.md");
  assert.equal(of("alice-foo/bar#1", "alice-foo/bar").file, "alice-foo-bar-1.md");
  // The Linear document title is the identifier, and the key is the repository's: neither changes with the owner prefix.
  assert.deepEqual([of("alice/api#1", "alice/api").doc, of("alice/api#1", "alice/api").heading],
    [{ parent: "alice", title: "alice/api#1", notesId: "github:alice/api#1" }, "alice/api#1: t"]);
  // The identifier its generated title line names is kept, so a file another task made under the old name can be told.
  assert.equal(of("alice/api#1", "alice/api").github, "alice/api#1");
  assert.equal(notesOf([agent], linear("SOL-43"), []).github, undefined);
  // A Linear or Jira issue's file, and a terminal's, are named as they were.
  assert.equal(notesOf([agent], linear("SOL-43"), []).file, "SOL-43.md");
  assert.equal(notesOf([agent], null, []).file, "api-t1.md");
});

// Notes kept in Linear documents need no git repo — an agent outside one has notes, where its file had none — and no
// document needs a file: `root` is where a file or a summary would go, and null when there is nowhere.
test("an agent in no git repo has document notes, and file notes only in one", () => {
  const agent = { address: "t1", space: "s", spaceName: "api", tab: "tab", status: "idle", repo: null, branch: "main" };
  const notes = { machine: "d7l" };
  const item = { provider: "linear", identifier: "SOL-43", title: "t", labels: [] };
  assert.equal(notesOf([agent], item, []), null);
  assert.deepEqual(notesOf([agent], item, [], { documents: true, notes }).doc, { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" });
  const own = notesOf([agent], null, [], { documents: true, notes });
  assert.deepEqual([own.root, own.doc, own.key], [null, { parent: "api", title: "d7l/t1" }, "t1"]);
  // A listed issue keeps its notes with no agent on it at all: the document is the issue's. One of an agent's own
  // needs the agent, and the machine name it goes by.
  assert.equal(notesOf([], item, []), null);
  const idle = notesOf([], item, [], { documents: true, notes });
  assert.deepEqual([idle.root, idle.agent, idle.doc, idle.file], [null, null, { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" }, "SOL-43.md"]);
  assert.equal(notesOf([], null, [], { documents: true, notes }), null);
  // Without notes.machine an agent on no task has a document to say what is missing about, and no title to make one.
  const unnamed = notesOf([agent], null, [], { documents: true });
  assert.deepEqual([unnamed.doc.parent, unnamed.doc.problem != null], ["api", true]);
});

// A branch naming a ticket whose own item went from the list still reads the document it had while it was listed, as
// long as another listed task says its key's prefix is Linear's: the notes keep one identity across that, as the file
// did. A prefix two trackers both use says nothing, and the notes stay under the prefix's own document.
test("a branch naming a Linear ticket no longer listed keeps the issue's document", () => {
  const of = (issues, branch) => buildTasks({ linear: { issues }, repos: repos(1), documents: true }, live(["idle", branch]))
    .find((t) => t.notes)?.notes.doc;
  assert.deepEqual(of([linear("SOL-43")], "sol-43-x"), { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" });
  assert.deepEqual(of([linear("SOL-1")], "sol-43-x"), { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" });
  // A prefix two trackers both use says nothing of which one the key is, so the identity names the key alone.
  assert.deepEqual(of([linear("SOL-1"), { provider: "jira", identifier: "SOL-2", project: "Solopreneur" }], "sol-43-x"),
    { parent: "SOL", title: "SOL-43", alt: "Solopreneur", notesId: "key:SOL-43" });
});

// A space's name is a slug in the file, and the terminal is kept as it is: none of what the two spell is ambiguous.
test("a space named with a hyphen keeps its terminal apart from another space's", () => {
  const l = live(["idle", "main"]);
  l.spaces[0].name = "API server";
  const [task] = buildTasks({ repos: repos(1) }, l);
  assert.deepEqual([task.notes.file, task.notes.prefix, task.notes.heading], ["api-server-t0.md", "api-server-", "API server · t0"]);
});

test("the most pressing agent decides: one that needs you, then one working, then In review", () => {
  const of = (...agents) => { const [t] = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(agents.length) }, live(...agents.map((status) => [status, "a-1-x"]))); return [t.stage, Boolean(t.needsYou)]; };
  assert.deepEqual(["blocked", "working", "idle", "done"].map((status) => of(status)), [["progress", true], ["progress", false], ["review", false], ["review", false]]);
  assert.deepEqual(of("working", "blocked", "idle"), ["progress", true]);
  assert.deepEqual(of("idle", "working"), ["progress", false]);
});

test("tasks that need you come first In progress", () => {
  const data = { linear: { issues: [linear("A-1", { priority: 1 }), linear("A-2", { priority: 4 })] }, repos: repos(3) };
  const tasks = buildTasks(data, live(["working", "a-1-x"], ["blocked", "a-2-x"], ["working", "main"]));
  assert.deepEqual(tasks.filter((t) => t.stage === "progress").map((t) => t.key), ["linear:A-2", "linear:A-1", "tab:tab2"]);
});

test("a starred task leads its stage", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2")] }, repos: repos(2), starred: ["linear:A-2"] };
  const keys = (l) => buildTasks(data, l).map((t) => [t.key, t.starred]);
  assert.deepEqual(keys(live()), [["linear:A-2", true], ["linear:A-1", false]]);
  assert.deepEqual(keys(live(["idle", "a-1-x"], ["idle", "a-2-x"])), [["linear:A-2", true], ["linear:A-1", false]]);
  // Ahead of the task that needs you too: the star is the first thing a stage goes by.
  assert.deepEqual(keys(live(["blocked", "a-1-x"], ["idle", "a-2-x"])).map(([key]) => key), ["linear:A-2", "linear:A-1"]);
});

test("To do puts the tasks due today or overdue first, then by priority", () => {
  const data = { now: new Date(2026, 0, 15).getTime(), linear: { issues: [
    linear("A-1", { priority: 1 }),
    linear("A-2", { priority: 4, dueDate: "2026-01-10" }),
    linear("A-3", { priority: 3, dueDate: "2026-01-15" }),
    linear("A-4", { priority: 2, dueDate: "2026-02-20" }),
    linear("A-5", { priority: 2, dueDate: "2026-01-12" }),
  ] } };
  // Overdue and due today by priority, then the rest by priority, the sooner due date first among equals.
  assert.deepEqual(buildTasks(data, live()).map((t) => t.key), ["linear:A-5", "linear:A-3", "linear:A-2", "linear:A-1", "linear:A-4"]);
});

test("the other stages put the tasks that need you first, then those whose agents moved most recently", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3")] }, repos: repos(3) };
  const l = live(["idle", "a-1-x"], ["done", "a-2-x"], ["blocked", "a-3-x"]);
  [500, 100, 400].forEach((since, i) => { l.agents[i].since = since; });
  assert.deepEqual(buildTasks(data, l).map((t) => t.key), ["linear:A-3", "linear:A-1", "linear:A-2"]);
});

test("a starred child sorts first among its siblings, never out of its family", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3")] },
    parents: { "linear:A-2": "linear:A-1", "linear:A-3": "linear:A-1" }, starred: ["linear:A-3"] };
  assert.deepEqual(buildTasks(data, live()).map((t) => [t.key, Boolean(t.parent)]),
    [["linear:A-1", false], ["linear:A-3", true], ["linear:A-2", true]]);
});

test("each stage is ordered on its own, on the rule of that stage", () => {
  const now = new Date(2026, 0, 15).getTime();
  const data = { now, starred: ["linear:A-4"], repos: repos(2),
    linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3"), linear("A-4")] },
    chosen: { "linear:A-3": { stage: "ready", at: now - 1000 }, "linear:A-4": { stage: "ready", at: now - 1000 } } };
  const l = live(["idle", "a-1-x"], ["idle", "a-2-x"]);
  [20, 10].forEach((since, i) => { l.agents[i].since = since; });
  const tasks = buildTasks(data, l);
  const of = (id) => tasks.filter((t) => t.stage === id).map((t) => t.key);
  // In review goes by the agents' latest state change, Ready by the star.
  assert.deepEqual(of("review"), ["linear:A-1", "linear:A-2"]);
  assert.deepEqual(of("ready"), ["linear:A-4", "linear:A-3"]);
});

test("a parent standing where its children put it is ordered by that stage's rule", () => {
  const data = { now: 1_000_000, linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3", { priority: 1 })] }, repos: repos(2),
    parents: { "linear:A-2": "linear:A-1" }, chosen: { "linear:A-1": { stage: "ready", at: 999_000 }, "linear:A-3": { stage: "ready", at: 999_000 } } };
  const l = live(["idle", "a-2-x"]);
  l.agents[0].since = 50;
  // The family's activity, not the parent's own (it has no agent), puts it before the more urgent A-3.
  assert.deepEqual(buildTasks(data, l).map((t) => [t.key, t.stage]),
    [["linear:A-1", "ready"], ["linear:A-2", "ready"], ["linear:A-3", "ready"]]);
});

test("a star is stored as the keys of the tasks you starred, sorted, and kept while a task isn't listed", () => {
  assert.deepEqual(nextStar(undefined, "jira:SC-2", true), ["jira:SC-2"]);
  assert.deepEqual(nextStar(["jira:SC-2"], "linear:A-1", true), ["jira:SC-2", "linear:A-1"]);
  assert.deepEqual(nextStar(["jira:SC-2", "linear:A-1"], "jira:SC-2", false), ["linear:A-1"]);
  assert.deepEqual(nextStar(["linear:A-1", "jira:SC-2"], "linear:A-1", true), ["jira:SC-2", "linear:A-1"]);
  assert.deepEqual(nextStar(null, "tab:t1", true), ["tab:t1"]);
});

test("Ready and Shipped are set by hand, and end when an agent works again", () => {
  const now = 1_000_000_000;
  const data = (chosen) => ({ now, linear: { issues: [linear("A-1")] }, repos: repos(1), github: { prs: [prOf("a-1-x", "merged")] }, chosen: { "linear:A-1": chosen } });
  // The agent's state last changed at `since`.
  const of = (chosen, status, since) => {
    const l = status ? live([status, "a-1-x"]) : live();
    if (status) l.agents[0].since = since;
    const [task] = buildTasks(data(chosen), l);
    return [task.stage, Boolean(task.movable)];
  };
  assert.deepEqual(of(undefined, "idle", 100), ["review", true]);
  assert.deepEqual(of({ stage: "ready", at: 200 }, "idle", 100), ["ready", true]);
  assert.deepEqual(of({ stage: "ready", at: 200 }, "working", 300), ["progress", false]);
  assert.deepEqual(of({ stage: "ready", at: 200 }, "idle", 400), ["review", true]); // it worked and stopped: review it again
  assert.deepEqual(of({ stage: "shipped", at: 200 }, "blocked", 400), ["progress", false]); // needs you: In progress
  assert.deepEqual(of({ stage: "shipped", at: 200 }, "done", 400), ["review", true]);
  assert.deepEqual(of({ stage: "shipped", at: 200 }, "done", 150), ["shipped", true]);
  // Its agent is gone: the choice holds for the window only, and this one was made long ago.
  assert.deepEqual(of({ stage: "shipped", at: 200 }), ["review", true]); // a merged PR: the first stage
  assert.deepEqual(of("ready", "idle", 400), ["ready", true]); // stored before stages had a time
  assert.deepEqual(of(undefined), ["review", true]); // a merged PR keeps it in the manual stages without an agent
  assert.deepEqual(of({ stage: "review", at: 200 }), ["review", true]);
});

test("a stage you put a task in holds a task with no agents for a window, then it stands where it would without one", () => {
  const HOUR = 3_600_000, now = 1_000_000_000;
  // of: how long ago the stage was chosen, then settings, and the agents on the task (none).
  const of = (ago, more = {}) => {
    const [task] = buildTasks({ now, linear: { issues: [linear("A-1")] }, repos: repos(1),
      chosen: { "linear:A-1": { stage: "ready", at: now - ago } }, ...more }, live());
    return [task.stage, task.movable, task.chosen];
  };
  assert.deepEqual(of(23 * HOUR), ["ready", true, true]);
  assert.deepEqual(of(25 * HOUR), ["todo", true, false]);
  // The window is settings' holdHours, in hours, and a value that isn't a number of hours is the default.
  assert.deepEqual(of(25 * HOUR, { holdHours: 48 }), ["ready", true, true]);
  assert.deepEqual(of(23 * HOUR, { holdHours: 0 }), ["todo", true, false]);
  assert.deepEqual(of(23 * HOUR, { holdHours: "soon" }), ["ready", true, true]);
  // A bare stage, stored before choices had a time, is older than any window.
  const [bare] = buildTasks({ now, linear: { issues: [linear("A-1")] }, repos: repos(1), chosen: { "linear:A-1": "ready" } }, live());
  assert.deepEqual([bare.stage, bare.chosen], ["todo", false]);
});

test("a choice of the first manual stage holds a task with no agents for the window too", () => {
  const HOUR = 3_600_000, now = 1_000_000_000;
  // of: how long ago the first stage was chosen, then the agents on the task (none).
  const of = (ago, more = {}) => {
    const [task] = buildTasks({ now, linear: { issues: [linear("A-1")] }, repos: repos(1),
      chosen: { "linear:A-1": { stage: "review", at: now - ago } }, ...more }, live());
    return [task.stage, task.movable, task.chosen];
  };
  // In review is where you put it, with its own stage to go back to once the window is out: To do, with no PR.
  assert.deepEqual(of(HOUR), ["review", true, true]);
  assert.deepEqual(of(23 * HOUR), ["review", true, true]);
  assert.deepEqual(of(25 * HOUR), ["todo", true, false]);
  // Whichever stage comes first: a stage of your own holds the same way.
  const stages = [{ id: "triage", name: "Triage" }, { id: "ready", name: "Ready" }];
  const [triage] = buildTasks({ now, linear: { issues: [linear("A-1")] }, repos: repos(1), stages,
    chosen: { "linear:A-1": { stage: "triage", at: now - HOUR } } }, live());
  assert.deepEqual([triage.stage, triage.chosen], ["triage", true]);
  // A merged PR would be there without a choice, and inside the window the choice is still yours to take off.
  const [done] = buildTasks({ now, linear: { issues: [linear("A-1")] }, repos: repos(1), github: { prs: [prOf("a-1-x", "merged")] },
    chosen: { "linear:A-1": { stage: "review", at: now - 23 * HOUR } } }, live());
  assert.deepEqual([done.stage, done.chosen], ["review", true]);
  // With a live agent the window plays no part: a first-stage choice is no choice of its own, so the task stands there
  // as any task with an idle agent does, however old the entry is, and a working agent takes it back to In progress.
  const idle = live(["idle", "a-1-x"]);
  idle.agents[0].since = now - 1000;
  const old = { now, linear: { issues: [linear("A-1")] }, repos: repos(1), stages,
    chosen: { "linear:A-1": { stage: "triage", at: now - 25 * HOUR } } };
  assert.deepEqual(buildTasks(old, idle).map((t) => [t.stage, t.chosen]), [["triage", true]]);
  assert.deepEqual(buildTasks(old, live(["working", "a-1-x"])).map((t) => [t.stage, t.movable]), [["progress", false]]);
});

test("a task whose agents have all closed keeps the window too, and a live agent still holds its stage", () => {
  const HOUR = 3_600_000, now = 1_000_000_000;
  const data = (ago, more = {}) => ({ now, linear: { issues: [linear("A-1")] }, repos: repos(1),
    chosen: { "linear:A-1": { stage: "shipped", at: now - ago } }, ...more });
  const stage = (ago, l, more = {}) => buildTasks(data(ago, more), l)[0].stage;
  // Its agent's tab is closed: the task has no agents now, and the window is all it has.
  const gone = { ...live(), closed: [closedAgent("t9", "a-1-x")] };
  assert.equal(stage(23 * HOUR, gone), "shipped");
  assert.equal(stage(25 * HOUR, gone), "todo");
  // A live agent that has not worked since holds it, however old the choice is; once it works, review.
  const before = live(["idle", "a-1-x"]);
  before.agents[0].since = now - 30 * HOUR;
  assert.equal(stage(25 * HOUR, before), "shipped");
  const worked = live(["idle", "a-1-x"]);
  worked.agents[0].since = now - HOUR;
  assert.equal(stage(25 * HOUR, worked), "review");
  // A merged PR puts it in the first stage, with its window run out as much as without a choice at all.
  const merged = { github: { prs: [prOf("a-1-x", "merged")] } };
  assert.equal(stage(25 * HOUR, gone, merged), "review");
  assert.equal(stage(25 * HOUR, live(), merged), "review");
  // The stage it runs out to is the one it stands in, not the one you chose, so there is nothing left to take off.
  assert.equal(buildTasks(data(25 * HOUR, merged), live())[0].chosen, false);
  // A parent's own choice holds while its children's agents have not worked since: they are the family's agents.
  const issues = [linear("A-1"), linear("A-2")];
  const [parent] = buildTasks({ now, linear: { issues }, repos: repos(1), parents: { "linear:A-2": "linear:A-1" },
    chosen: { "linear:A-1": { stage: "shipped", at: now - 25 * HOUR } } }, live(["idle", "a-2-x"]));
  assert.deepEqual([parent.stage, parent.chosen], ["shipped", true]);
});

test("Use its own stage puts a task back where it would stand without a choice", () => {
  const now = 1_000_000_000, own = { stage: NO_STAGE, at: now };
  const of = (more = {}, l = live()) => buildTasks({ now, linear: { issues: [linear("A-1")] }, repos: repos(1), ...more }, l)
    .map((t) => [t.stage, t.movable, t.chosen]);
  // No agent and no merged PR: To do, where a task with no choice is, and movable from there like any other.
  assert.deepEqual(of({ chosen: { "linear:A-1": own } }), [["todo", true, false]]);
  // A merged PR: the first manual stage.
  assert.deepEqual(of({ chosen: { "linear:A-1": own }, github: { prs: [prOf("a-1-x", "merged")] } }), [["review", true, false]]);
  // A live agent, idle: In review, and still movable by hand, as any task there.
  const idle = live(["idle", "a-1-x"]);
  idle.agents[0].since = now - 1000;
  assert.deepEqual(of({ chosen: { "linear:A-1": own } }, idle), [["review", true, false]]);
  // A stage of yours that holds still says so, and so does one for a task with no agent in its window.
  assert.deepEqual(of({ chosen: { "linear:A-1": { stage: "ready", at: now - 1000 } } }), [["ready", true, true]]);
  // A stage the settings no longer have puts the task in the first, and there is nothing of yours to take off.
  assert.deepEqual(of({ stages: [{ id: "triage", name: "Triage" }], chosen: { "linear:A-1": { stage: "ready", at: now } } }),
    [["triage", true, false]]);
  // A parent with children stands where they put it, with nothing of its own to clear.
  const tasks = buildTasks({ now, linear: { issues: [linear("A-1"), linear("A-2")] }, repos: repos(1),
    parents: { "linear:A-2": "linear:A-1" }, chosen: { "linear:A-1": own } }, live(["idle", "a-2-x"]));
  assert.deepEqual(tasks.map((t) => [t.key.slice(7), t.stage, t.chosen]), [["A-1", "review", false], ["A-2", "review", false]]);
});

test("a merged PR keeps an agentless task in the manual stages", () => {
  const data = (prs) => ({ linear: { issues: [linear("A-1")] }, repos: repos(1), github: { prs } });
  const of = (prs) => { const [task] = buildTasks(data(prs), live()); return [task.stage, task.movable]; };
  assert.deepEqual(of([]), ["todo", true]);
  assert.deepEqual(of([prOf("a-1-x", "closed")]), ["todo", true]);
  assert.deepEqual(of([prOf("a-1-x", "merged")]), ["review", true]);
});

test("a task in To do can be moved by hand, and the stage it is put in holds like any other choice", () => {
  const now = 1_000_000_000, HOUR = 3_600_000;
  const data = (chosen) => ({ now, linear: { issues: [linear("A-1")] }, repos: repos(1), chosen });
  const of = (chosen, l = live()) => {
    const [task] = buildTasks(data(chosen), l);
    return [task.stage, task.movable, task.chosen];
  };
  // To do, with no agent and no choice, and the stages on offer from there.
  assert.deepEqual(of(undefined), ["todo", true, false]);
  // A choice whose window ran out leaves it in To do, still movable, with nothing of yours left to take off.
  const lapsed = { "linear:A-1": { stage: "ready", at: now - 25 * HOUR } };
  assert.deepEqual(of(lapsed), ["todo", true, false]);
  // Moving it writes a choice like any other, and stageOf honours it: the stage, and the row that takes it off.
  const moved = nextStage(lapsed, "linear:A-1", "ready", null, now);
  assert.deepEqual(moved, { "linear:A-1": { stage: "ready", at: now } });
  assert.deepEqual(of(moved), ["ready", true, true]);
  // A live agent working still releases it, and one whose work came after the choice brings it back to be reviewed.
  assert.deepEqual(of(moved, live(["working", "a-1-x"])), ["progress", false, false]);
  const idle = live(["idle", "a-1-x"]);
  idle.agents[0].since = now - 1000;
  assert.deepEqual(of(nextStage(lapsed, "linear:A-1", "ready", null, now - 10_000), idle), ["review", true, false]);
});

test("a finished issue hides the agents on its branch too", () => {
  const tasks = buildTasks({ jira: { issues: [{ ...linear("SC-9", { stateType: "completed" }), provider: "jira" }] }, repos: repos(2) }, live(["idle", "sc-9-x"], ["idle", "main"]));
  assert.deepEqual(tasks.map((t) => t.key), ["tab:tab1"]);
});

test("a review with an agent keeps its PR and gets notes of its own", () => {
  const review = { provider: "review", identifier: "acme/api#8", number: 8, repo: "acme/api", title: "r", branch: "b", pr: prOf("b", "open") };
  const [task] = buildTasks({ github: { reviews: [review] }, repos: repos(1) }, live(["idle", "b"]));
  assert.deepEqual([task.agents.length, task.stage, task.pr.number, task.notes.key], [1, "review", 1, "api-8"]);
});

test("an agent is called by its tab's name, or by its own title in a tab nobody named", () => {
  const l = live(["idle", "main"], ["idle", "main"]);
  l.spaces[0].tabs[1] = { id: "tab1", name: "2", named: false };
  l.agents[1].title = "✳ Fix the login redirect";
  const tasks = buildTasks({ repos: repos(2) }, l);
  assert.deepEqual(tasks.map((t) => [t.title, t.agents[0].label]), [["tab 0", "tab 0"], ["Fix the login redirect", "Fix the login redirect"]]);
});

test("an agent carries what cc-sync last read of its checkout's git", () => {
  const data = { linear: { issues: [linear("A-1")] }, repos: repos(2),
    git: { "/code/0": { branch: "a-1-x", upstream: "origin/a-1-x", ahead: 2, behind: 1, changed: 3 } } };
  const tasks = buildTasks(data, live(["idle", "a-1-x"], ["idle", "a-1-x"]));
  assert.deepEqual(tasks.find((t) => t.key === "linear:A-1").agents.map((a) => a.git?.changed ?? null), [3, null]);
});

test("a branch named after an issue that is no longer listed keeps that issue's notes file", () => {
  const [gone, other] = buildTasks({ linear: { issues: [linear("A-9")] }, repos: repos(2) }, live(["idle", "ian/a-7-old-work"], ["idle", "ba-7-unrelated"]))
    .filter((t) => !t.item);
  assert.deepEqual([gone.notes.key, gone.notes.file, gone.notes.prefix], ["A-7", "A-7.md", undefined]);
  assert.equal(other.notes.file, "api-t1.md");
});

test("a PR is found in any of the checkout's remotes, by branch", () => {
  const [task] = buildTasks({ repos: repos(1), github: { prs: [prOf("fix", "open", "other/api"), { ...prOf("fix", "merged"), number: 2 }] } }, live(["idle", "fix"]));
  assert.equal(task.pr.number, 2);
});

test("filters: an issue by its tracker, a review and an agent with a PR by GitHub, an agent with neither as no task", () => {
  const review = { provider: "review", identifier: "acme/api#8", number: 8, repo: "acme/api", title: "r", branch: "b", pr: prOf("b", "open") };
  const tasks = buildTasks({ linear: { issues: [linear("A-1")] }, jira: { issues: [{ ...linear("SC-2"), provider: "jira" }] },
    github: { reviews: [review], prs: [prOf("fix", "open")] }, repos: repos(2) }, live(["idle", "fix"], ["idle", "main"]));
  assert.deepEqual(Object.fromEntries(tasks.map((t) => [t.key, sourceOf(t)])),
    { "linear:A-1": "linear", "jira:SC-2": "jira", "review:acme/api#8": "github", "tab:tab0": "github", "tab:tab1": "none" });
});

test("a machine filter takes the tasks whose agents run there, this computer as this", () => {
  const remote = () => { const l = live(["idle", "a-1-x"]);
    l.spaces.push({ id: "r", name: "box", machine: "d7l", tabs: [{ id: "rt", name: "far", named: true }] });
    l.panes.push({ pane: "rp", tab: "rt", cwd: "/code/1", branch: "a-2-x" });
    l.agents.push({ address: "d7l/t1", pane: "rp", space: "r", tab: "rt", status: "idle", title: "far" }); return l; };
  const data = { linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3")] }, repos: repos(2) };
  const tasks = buildTasks(data, remote());
  const of = (machine) => tasks.filter((x) => onMachine(x, machine)).map((x) => x.key);
  assert.deepEqual([of("this"), of("d7l"), of("gone")], [["linear:A-1"], ["linear:A-2"], []]);
});

test("filters count as set while any group has an option in it, so Clear has something to take off", () => {
  const none = { source: [], priority: [], machine: [] };
  assert.equal(hasFilters(none), false);
  assert.equal(hasFilters({ ...none, source: ["linear"] }), true);
  assert.equal(hasFilters({ ...none, priority: ["high"] }), true);
  assert.equal(hasFilters({ ...none, machine: ["this"] }), true);
  assert.equal(hasFilters({ ...none, depth: "all" }), false);
  assert.equal(hasFilters({ ...none, depth: "roots" }), true);
});

test("agent depth hides child and grandchild agents from display, keeping the tasks and their stages", () => {
  const l = live(["idle", "a-1-x"], ["idle", "main"], ["idle", "main"], ["idle", "main"], ["idle", "a-1-x"]);
  // t2 is t1's child in the same tab, t3 is t2's child in its own tab, t4 is t1's child on issue A-1's branch.
  l.panes[2].tab = "tab1";
  l.agents[2].tab = "tab1";
  l.parents = { t2: "t1", t3: "t2", t4: "t1" };
  const data = { linear: { issues: [linear("A-1")] }, repos: repos(5) };
  const tasks = buildTasks(data, l);
  const byKey = Object.fromEntries(tasks.map((t) => [t.key, t]));
  assert.deepEqual(tasks.map((t) => t.key), ["linear:A-1", "tab:tab1", "tab:tab3"]);
  assert.deepEqual(tasks.map((t) => t.agents.map((a) => a.depth)), [[0, 1], [0, 1], [2]]);
  const shows = (depth) => Object.fromEntries(tasks.map((t) => [t.key, shownAgents(t, depth).map((a) => a.address)]));
  assert.deepEqual(shows("roots"), { "linear:A-1": ["t0"], "tab:tab1": ["t1"], "tab:tab3": [] });
  assert.deepEqual(shows("2"), { "linear:A-1": ["t0", "t4"], "tab:tab1": ["t1", "t2"], "tab:tab3": [] });
  assert.deepEqual(shows("all"), { "linear:A-1": ["t0", "t4"], "tab:tab1": ["t1", "t2"], "tab:tab3": ["t3"] });
  assert.deepEqual(tasks.map((t) => [t.key, keptAtDepth(t, "roots"), keptAtDepth(t, "2")]),
    [["linear:A-1", true, true], ["tab:tab1", true, true], ["tab:tab3", false, false]]);
  // A tracker task whose only agent is hidden keeps its stage and its task.
  const lk = live(["working", "a-2-x"]);
  lk.parents = { t0: "parent" };
  const [child] = buildTasks({ linear: { issues: [linear("A-2")] }, repos: repos(1) }, lk);
  assert.deepEqual([child.stage, child.agents.map((a) => a.depth), shownAgents(child, "roots"), keptAtDepth(child, "roots")],
    ["progress", [1], [], true]);
});

test("Clear has something to take off with a filter or a search, and nothing with neither", () => {
  const none = { source: [], priority: [], machine: [] }, some = { ...none, machine: ["this"] };
  assert.deepEqual([[none, ""], [none, "sc-1"], [some, ""], [some, "sc-1"]].map(([f, s]) => anythingToClear(f, s)),
    [false, true, true, true]);
});

test("an ignored key hides its task, by short or full key, whatever the case", () => {
  const issue = (number) => ({ provider: "github", identifier: `nervosnetwork/fiber#${number}`, number, repo: "nervosnetwork/fiber", title: "i" });
  const data = { linear: { issues: [linear("A-1"), linear("A-2")] }, github: { issues: [issue(931), issue(932), issue(933)] }, ignore: ["fiber#931", "NervosNetwork/Fiber#932", "a-1"] };
  assert.deepEqual(buildTasks(data, live()).map((t) => t.key), ["linear:A-2", "github:nervosnetwork/fiber#933"]);
});

test("a task has every PR of its agents' branches, and others named after it unless closed", () => {
  const pr = (number, branch, state) => ({ ...prOf(branch, state), number, url: `u${number}` });
  const data = { jira: { issues: [{ ...linear("SC-9"), provider: "jira" }] }, repos: repos(2),
    github: { prs: [pr(1, "sc-9-remaining", "open"), pr(2, "SC-9-SC-10-integration", "draft"), pr(3, "sc-9-old", "closed"), pr(4, "sc-9-earlier", "merged"), pr(5, "other", "open")] } };
  const [task] = buildTasks(data, live(["idle", "SC-9-SC-10-integration"], ["idle", "sc-9-remaining"]));
  assert.deepEqual(task.prs.map((p) => p.number), [1, 2, 4]);
  assert.deepEqual(task.agents.map((a) => a.pr.number), [2, 1]);
  assert.equal(task.pr.number, 1);
  // An agent's own branch counts even when its PR was closed.
  const [closed] = buildTasks(data, live(["idle", "sc-9-old"]));
  assert.deepEqual(closed.prs.map((p) => p.number), [1, 2, 4, 3]);
});

test("an agent linked by hand belongs to that task whatever its branch, and with none to no task", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2")] }, repos: repos(3) };
  const tasks = (links) => Object.fromEntries(buildTasks(data, { ...live(["idle", "a-1-x"], ["idle", "main"], ["idle", "a-2-x"]), links }).map((t) => [t.key, t.agents.map((a) => a.address)]));
  assert.deepEqual(tasks({}), { "linear:A-1": ["t0"], "linear:A-2": ["t2"], "tab:tab1": ["t1"] });
  assert.deepEqual(tasks({ t1: "A-1", t2: "a-1" }), { "linear:A-1": ["t0", "t1", "t2"], "linear:A-2": [] });
  assert.deepEqual(tasks({ t0: "none" }), { "linear:A-1": [], "linear:A-2": ["t2"], "tab:tab0": ["t0"], "tab:tab1": ["t1"] });
  // A key that names no task leaves the agent where its branch puts it.
  assert.deepEqual(tasks({ t0: "A-99" }), { "linear:A-1": ["t0"], "linear:A-2": ["t2"], "tab:tab1": ["t1"] });
});

test("a parent stands where the agents of its family put it, and its children stand with it", () => {
  const data = (parents, chosen) => ({ linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3"), linear("A-4")] }, repos: repos(3), parents, chosen });
  const of = (parents, agents, chosen) => buildTasks(data(parents, chosen), live(...agents)).map((t) => [t.key.slice(7), t.stage, t.parent?.key.slice(7) ?? null]);
  const family = { "linear:A-2": "linear:A-1", "linear:A-3": "linear:A-1" };
  // Nobody on any of them: all to do, children right after their parent.
  assert.deepEqual(of(family, []), [["A-1", "todo", null], ["A-2", "todo", "A-1"], ["A-3", "todo", "A-1"], ["A-4", "todo", null]]);
  // A child's agent works: the parent is in progress and its other child with it.
  assert.deepEqual(of(family, [["working", "a-3-x"]]), [["A-1", "progress", null], ["A-2", "progress", "A-1"], ["A-3", "progress", "A-1"], ["A-4", "todo", null]]);
  // The parent's Ready holds for the family; a child's own doesn't count.
  assert.deepEqual(of(family, [["idle", "a-2-x"]], { "linear:A-1": { stage: "ready", at: 200 }, "linear:A-2": { stage: "shipped", at: 200 } }).slice(0, 2),
    [["A-1", "ready", null], ["A-2", "ready", "A-1"]]);
  const tasks = buildTasks(data(family), live(["blocked", "a-2-x"], ["idle", "a-1-x"]));
  assert.deepEqual([tasks[0].key, tasks[0].needsYou, tasks[0].movable, tasks[1].movable], ["linear:A-1", true, false, false]);
  // A child keeps its own standing for its mark: by its own agents, whatever its parent's stage.
  const shipped = buildTasks(data(family, { "linear:A-1": { stage: "shipped", at: 200 } }), live(["idle", "a-2-x"]));
  // One whose agents have stopped goes by its parent's In review, Ready or Shipped; one without agents is still to do.
  assert.deepEqual(shipped.slice(0, 3).map((t) => [t.stage, t.own]), [["shipped", undefined], ["shipped", "shipped"], ["shipped", "todo"]]);
  const busy = buildTasks(data(family), live(["idle", "a-2-x"], ["working", "a-3-x"]));
  assert.deepEqual(busy.slice(0, 3).map((t) => [t.stage, t.own]), [["progress", undefined], ["progress", "review"], ["progress", "progress"]]);
});

test("two levels at most: a parent is nobody's child, and a parent that is gone frees its children", () => {
  const data = (parents) => ({ linear: { issues: [linear("A-1"), linear("A-2"), linear("A-3")] }, parents });
  const of = (parents) => Object.fromEntries(buildTasks(data(parents), live()).map((t) => [t.key.slice(7), t.parent?.key.slice(7) ?? null]));
  assert.deepEqual(of({ "linear:A-2": "linear:A-1", "linear:A-1": "linear:A-3" }), { "A-1": null, "A-2": "A-1", "A-3": null });
  assert.deepEqual(of({ "linear:A-2": "linear:A-2", "linear:A-3": "linear:A-9" }), { "A-1": null, "A-2": null, "A-3": null });
});

test("a task whose agents are all on an offline machine is Offline; one with an agent here is not", () => {
  const remote = (...agents) => { const l = live(...agents); l.spaces.push({ id: "r", name: "box", machine: "d7l", tabs: [{ id: "rt", name: "far", named: true }] });
    l.panes.push({ pane: "rp", tab: "rt", cwd: "/srv/api", branch: "a-1-x" }); l.agents.push({ address: "d7l/t1", pane: "rp", space: "r", tab: "rt", status: "working", title: "far" }); return l; };
  const data = { linear: { issues: [linear("A-1")] }, repos: { ...repos(1), "d7l:/srv/api": { root: "/srv/api", main: "/srv/api", slugs: ["acme/api"] } } };
  const of = (l, offline) => { const [task] = buildTasks(data, { ...l, offline }); return [task.stage, task.agents.map((a) => a.offline)]; };
  assert.deepEqual(of(remote(), ["d7l"]), ["offline", [true]]);
  assert.deepEqual(of(remote(), []), ["progress", [false]]); // back online: its own state again
  assert.deepEqual(of(remote(["idle", "a-1-x"]), ["d7l"]), ["review", [false, true]]);
  assert.deepEqual(buildTasks({ ...data, chosen: { "linear:A-1": { stage: "shipped", at: 200 } } }, { ...remote(), offline: ["d7l"] })[0].stage, "shipped");
});

test("notes go with an agent here first, else with one on a machine that can be reached", () => {
  const remote = (...agents) => { const l = live(...agents); l.spaces.push({ id: "r", name: "box", machine: "d7l", tabs: [{ id: "rt", name: "far", named: true }] });
    l.panes.push({ pane: "rp", tab: "rt", cwd: "/srv/api", branch: "a-1-x" }); l.agents.push({ address: "d7l/t1", pane: "rp", space: "r", tab: "rt", status: "working", title: "far" }); return l; };
  const data = { linear: { issues: [linear("A-1")] }, repos: { ...repos(1), "d7l:/srv/api": { root: "/srv/api", main: "/srv/api", slugs: ["acme/api"] } } };
  const of = (l, offline = []) => { const { notes } = buildTasks(data, { ...l, offline })[0]; return notes && [notes.root, notes.machine, notes.agent.address]; };
  assert.deepEqual(of(remote()), ["/srv/api", "d7l", "d7l/t1"]);
  assert.deepEqual(of(remote(["idle", "a-1-x"])), ["/code/0", null, "t0"]);
  assert.equal(of(remote(), ["d7l"]), null);
});

test("a parent the tracker gives comes before one chosen here, when that parent is listed", () => {
  const issues = [linear("A-1"), linear("A-2", { parent: "A-1" }), linear("A-3", { parent: "A-9" }), linear("A-4")];
  const of = (parents) => Object.fromEntries(buildTasks({ linear: { issues }, parents }, live()).map((t) => [t.key.slice(7), [t.parent?.key.slice(7) ?? null, Boolean(t.parentTracked)]]));
  assert.deepEqual(of({}), { "A-1": [null, false], "A-2": ["A-1", true], "A-3": [null, false], "A-4": [null, false] });
  // Chosen here: A-2 under A-4 loses to the tracker's A-1; A-3, whose tracker parent isn't listed, takes it.
  assert.deepEqual(of({ "linear:A-2": "linear:A-4", "linear:A-3": "linear:A-4" }), { "A-1": [null, false], "A-2": ["A-1", true], "A-4": [null, false], "A-3": ["A-4", false] });
});

test("a Jira epic is the parent of its Story and of the Story's Sub-task", () => {
  const jira = (identifier, level, parent) => ({ ...linear(identifier, { parent }), provider: "jira", level });
  const issues = [jira("SC-1", 1), jira("SC-2", 0, "SC-1"), jira("SC-3", -1, "SC-1")];
  const of = (parents) => Object.fromEntries(buildTasks({ jira: { issues }, parents, repos: repos(2) }, live())
    .map((t) => [t.item.identifier, t.parent?.item.identifier ?? null]));
  const want = { "SC-1": null, "SC-2": "SC-1", "SC-3": "SC-1" };
  assert.deepEqual(of(undefined), want);
  // A parent chosen here doesn't take a ticket out from under its epic.
  assert.deepEqual(of({ "jira:SC-3": "jira:SC-2" }), want);
});

test("a Jira Story with a child of its own stays out from under its epic: two levels at most", () => {
  const jira = (identifier, level, parent) => ({ ...linear(identifier, { parent }), provider: "jira", level });
  const data = { jira: { issues: [jira("SC-1", 1), jira("SC-2", 0, "SC-1")] }, linear: { issues: [linear("A-1")] },
    parents: { "linear:A-1": "jira:SC-2" }, repos: repos(2) };
  const of = Object.fromEntries(buildTasks(data, live()).map((t) => [t.key, t.parent?.key ?? null]));
  // SC-2 stays out of SC-1 to hold A-1, so SC-1 has no children left and is not listed.
  assert.deepEqual(of, { "jira:SC-2": null, "linear:A-1": "jira:SC-2" });
});

test("a parent with no agent of its own follows its children's stages", () => {
  const issues = [linear("A-1"), linear("A-2"), linear("A-3")];
  const parents = { "linear:A-2": "linear:A-1", "linear:A-3": "linear:A-1" };
  const of = (prs) => Object.fromEntries(buildTasks({ linear: { issues }, repos: repos(3), parents, github: { prs } }, live())
    .map((t) => [t.item.identifier, [t.stage, t.movable]]));
  assert.deepEqual(of([]), { "A-1": ["todo", true], "A-2": ["todo", false], "A-3": ["todo", false] });
  // A child's merged PR puts it In review; its parent, with no agent, follows and the other child stands there too.
  assert.deepEqual(of([prOf("a-2-x", "merged")]), { "A-1": ["review", true], "A-2": ["review", false], "A-3": ["review", false] });
});

test("an epic with no children is not listed, unless an agent is on it", () => {
  const epic = (identifier, level = 1, parent) => ({ ...linear(identifier, { parent }), provider: "jira", level });
  const of = (issues, agents = []) => buildTasks({ jira: { issues }, repos: repos(2) }, live(...agents)).map((t) => t.key);
  assert.deepEqual(of([epic("SC-1")]), []);
  assert.deepEqual(of([epic("SC-1")], [["idle", "sc-1-x"]]), ["jira:SC-1"]);
  // A ticket that is not an epic stays, with or without children.
  assert.deepEqual(of([epic("SC-1", 0)]), ["jira:SC-1"]);
  assert.deepEqual(of([epic("SC-1"), epic("SC-2", 0, "SC-1")]), ["jira:SC-1", "jira:SC-2"]);
});

test("In review is stored as a stage of its own, and tasks that are gone drop out", () => {
  const prev = { "linear:A-1": { stage: "ready", at: 100 }, "linear:A-2": "shipped", "tab:gone": { stage: "ready", at: 50 } };
  assert.deepEqual(nextStage(prev, "linear:A-1", "review", new Set(["linear:A-1", "linear:A-2"]), 500),
    { "linear:A-1": { stage: "review", at: 500 }, "linear:A-2": { stage: "shipped", at: 500 } });
  assert.deepEqual(nextStage(undefined, "linear:A-1", "ready", null, 500), { "linear:A-1": { stage: "ready", at: 500 } });
  // A choice cleared by hand is kept too, as "auto": it has to beat an older stage another host still has.
  assert.deepEqual(nextStage({ "linear:A-1": { stage: "ready", at: 100 } }, "linear:A-1", NO_STAGE, null, 500),
    { "linear:A-1": { stage: NO_STAGE, at: 500 } });
  const [task] = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(1), chosen: nextStage(prev, "linear:A-1", "review", null, 500) }, live(["idle", "a-1-x"]));
  assert.deepEqual([task.stage, task.movable], ["review", true]);
});

test("a stage past the first goes with the task to a new parent that has none of its own", () => {
  const manual = ["review", "ready", "shipped"], live = new Set(["linear:A-1", "linear:A-2", "linear:A-3"]);
  const prev = { "linear:A-1": { stage: "ready", at: 10 }, "linear:A-2": { stage: "shipped", at: 5 } };
  const of = (more = {}, from = prev) => carryStage(from, { key: "linear:A-2", to: "linear:A-3", stage: "ready", others: 0, manual, live, at: 20, ...more });
  // The work stood in Ready under A-1; under A-3, which has no child of its own, it stands there still.
  assert.deepEqual(of(), { "linear:A-1": { stage: "ready", at: 10 }, "linear:A-2": { stage: "shipped", at: 5 }, "linear:A-3": { stage: "ready", at: 20 } });
  // Left on its own, the task keeps it, unless its own entry is a choice made since.
  assert.deepEqual(of({ to: "" }), { "linear:A-1": { stage: "ready", at: 10 }, "linear:A-2": { stage: "ready", at: 20 } });
  const since = { "linear:A-2": { stage: "shipped", at: 30 } };
  assert.equal(of({ to: "" }, since), since);
  // A new parent with children of its own, or with a choice of its own, keeps it: the task stands where they do.
  assert.equal(of({ others: 2 }), prev);
  const kept = { "linear:A-2": { stage: "shipped", at: 5 }, "linear:A-3": { stage: "shipped", at: 5 } };
  assert.equal(of({}, kept), kept);
  const newer = { "linear:A-3": { stage: "shipped", at: 30 } };
  assert.equal(of({}, newer), newer);
  // The first stage, and one the settings no longer have, is where a task is without a choice, so the move wins.
  for (const stage of ["review", "qa"])
    assert.deepEqual(of({}, { "linear:A-3": { stage, at: 5 } }), { "linear:A-3": { stage: "ready", at: 20 } });
  // Nothing past the first to carry.
  assert.equal(of({ stage: "review" }), prev);
  assert.equal(of({ stage: "todo" }), prev);
});

test("a parent whose last child leaves drops its choice, unless it has work of its own", () => {
  const manual = ["review", "ready", "shipped"], prev = { "linear:A-1": { stage: "ready", at: 10 } };
  const of = (more = {}, from = prev) => resetStage(from, { was: "linear:A-1", siblings: 0, agents: 0, manual, at: 20, ...more });
  // Nothing of that family is left in it: no choice at all, which is where a task without one stands — not In review,
  // where nobody put it. The entry keeps its own time, so it beats an older stage another host still has.
  assert.deepEqual(of(), { "linear:A-1": { stage: NO_STAGE, at: 20 } });
  // A child it keeps, an agent of its own, and a choice made after the move all say something of its own.
  assert.equal(of({ siblings: 1 }), prev);
  assert.equal(of({ agents: 1 }), prev);
  assert.equal(of({ at: 5 }), prev);
  // One it is already without a choice in, one the settings no longer have, and one already taken off.
  const first = { "linear:A-1": { stage: "review", at: 10 } };
  assert.equal(of({}, first), first);
  const cleared = { "linear:A-1": { stage: NO_STAGE, at: 10 } };
  assert.equal(of({}, cleared), cleared);
  assert.deepEqual(of({}, { "linear:A-1": { stage: "qa", at: 10 } }), { "linear:A-1": { stage: NO_STAGE, at: 20 } });
  // A parent the list no longer has must not come back with the choice it lost: it is reset all the same, and the rest
  // of the stages are left as they are.
  assert.deepEqual(of({}, { "linear:A-1": { stage: "ready", at: 10 }, "tab:t1": { stage: "ready", at: 10 } }),
    { "linear:A-1": { stage: NO_STAGE, at: 20 }, "tab:t1": { stage: "ready", at: 10 } });
  // A task that had no parent has no parent to reset, and nothing is kept under an empty key.
  assert.deepEqual(resetStage({ "linear:A-1": { stage: "ready", at: 10 } }, { was: "", siblings: 0, agents: 0, manual, at: 20 }),
    { "linear:A-1": { stage: "ready", at: 10 } });
});

test("settling the list moves both parents' stages, children arriving together into an empty one", () => {
  const issues = [linear("A-1"), linear("A-2"), linear("A-3"), linear("A-4")], ids = manualStages(undefined).map((s) => s.id);
  const chosen = { "linear:A-1": { stage: "ready", at: 100 } }, parents = { "linear:A-2": "linear:A-4", "linear:A-3": "linear:A-4" };
  const pending = { "linear:A-2": { was: "linear:A-1", to: "linear:A-4", stage: "ready", at: 200 },
    "linear:A-3": { was: "linear:A-1", to: "linear:A-4", stage: "ready", at: 200 } };
  // Still under A-1 in the list: nothing to settle, and nothing of it is touched.
  const before = buildTasks({ now: 1_000, linear: { issues }, repos: repos(3), chosen, parents: { "linear:A-2": "linear:A-1", "linear:A-3": "linear:A-1" } }, live());
  assert.deepEqual(settleStages(chosen, pending, before, ids, 300), { stage: chosen, pending, changed: false });
  // A-2 and A-3 both left the Ready family for A-4, and neither was A-4's own: Ready goes with them, and A-1, with
  // nothing left and no agent, drops its choice — which reads as no choice at all, not as "In review".
  const tasks = buildTasks({ now: 1_000, linear: { issues }, repos: repos(3), parents, chosen }, live());
  assert.deepEqual(tasks.map((t) => [t.item.identifier, t.stage]), [["A-1", "ready"], ["A-4", "todo"], ["A-2", "todo"], ["A-3", "todo"]]);
  const settled = settleStages(chosen, pending, tasks, ids, 300);
  assert.deepEqual(settled, { stage: { "linear:A-1": { stage: NO_STAGE, at: 200 }, "linear:A-4": { stage: "ready", at: 200 } }, pending: {}, changed: true });
  // So it stands where a task without a choice does: To do at once, with no agent and no PR, and moved by hand from
  // there (`movable`), and no "Use its own stage" row, since no stage of yours is holding it.
  const [left] = buildTasks({ now: 1_000, linear: { issues }, repos: repos(3), parents, chosen: settled.stage }, live())
    .filter((t) => t.key === "linear:A-1");
  assert.deepEqual([left.stage, left.movable, left.chosen], ["todo", true, false]);
  // With a merged PR it is in the first stage as any task without a choice, and nothing to take off there either.
  const [merged] = buildTasks({ now: 1_000, linear: { issues }, repos: repos(3), parents, github: { prs: [prOf("a-1-x", "merged")] },
    chosen: settled.stage }, live());
  assert.deepEqual([merged.stage, merged.chosen], ["review", false]);
  // No stage set at all yet: the carry makes the first.
  assert.deepEqual(settleStages(undefined, pending, tasks, ids, 300).stage, { "linear:A-4": { stage: "ready", at: 200 } });
});

test("a parent the list no longer has drops its choice too, so it doesn't come back with it", () => {
  const issues = [linear("A-1"), linear("A-2"), linear("A-3")], ids = manualStages(undefined).map((s) => s.id);
  const chosen = { "linear:A-1": { stage: "ready", at: 100 } }, parents = { "linear:A-2": "linear:A-3" };
  const pending = { "linear:A-2": { was: "linear:A-1", to: "linear:A-3", stage: "ready", at: 200 } };
  // A-1 is ignored, so it is not listed; A-2 is A-3's now.
  const tasks = buildTasks({ linear: { issues }, repos: repos(2), parents, chosen, ignore: ["A-1"] }, live());
  assert.ok(!tasks.some((t) => t.key === "linear:A-1"));
  assert.deepEqual(settleStages(chosen, pending, tasks, ids, 300).stage,
    { "linear:A-1": { stage: NO_STAGE, at: 200 }, "linear:A-3": { stage: "ready", at: 200 } });
});

test("a parent choice counts once the list shows it, and one the tracker never confirms goes", () => {
  const listed = (parent) => [{ key: "linear:A-2", parent: parent ? { key: parent } : null }];
  const pending = {
    "linear:A-2": { was: "linear:A-1", to: "linear:A-3", stage: "ready", at: 100 },
    "linear:A-4": { was: "", to: "linear:A-5", stage: "ready", at: 100 },
  };
  // Still under A-1: the choice is not real yet, and it is no reason to drop it either.
  assert.deepEqual(settleReparents(pending, listed("linear:A-1"), 200), { shown: [], drop: [] });
  // Listed under A-3: it holds, while A-4, not listed, waits.
  assert.deepEqual(settleReparents(pending, listed("linear:A-3"), 200),
    { shown: [{ key: "linear:A-2", was: "linear:A-1", to: "linear:A-3", stage: "ready", at: 100 }], drop: [] });
  // Five minutes on, one the list never showed, as a parent a tracker refused leaves it, is dropped.
  assert.deepEqual(settleReparents(pending, listed("linear:A-1"), 100 + 5 * 60_000), { shown: [], drop: ["linear:A-2", "linear:A-4"] });
  // One the list does show is taken however late: the choice's own time is what keeps a later stage, not the clock.
  assert.deepEqual(settleReparents(pending, listed("linear:A-3"), 100 + 6 * 60_000),
    { shown: [{ key: "linear:A-2", was: "linear:A-1", to: "linear:A-3", stage: "ready", at: 100 }], drop: ["linear:A-4"] });
  // "No parent" is a parent choice too.
  assert.equal(settleReparents({ "linear:A-2": { was: "linear:A-1", to: "", stage: "ready", at: 100 } }, listed(null), 200).shown.length, 1);
  // A task its tracker still holds under A-1 is not where it was given, whatever cc.parents says: the list decides.
  const held = buildTasks({ linear: { issues: [linear("A-1"), linear("A-2", { parent: "A-1" }), linear("A-3")] },
    parents: { "linear:A-2": "linear:A-3" }, parentsAt: { "linear:A-2": 100 } }, live());
  assert.deepEqual(settleReparents(pending, held, 200), { shown: [], drop: [] });
});

test("a parent choice replaces the one that waited, and going back to where it was drops it", () => {
  const waiting = { "linear:A-2": { was: "linear:A-1", to: "linear:A-3", stage: "ready", at: 100 } };
  assert.deepEqual(nextReparent(waiting, { key: "linear:A-2", was: "linear:A-3", to: "linear:A-1", stage: "ready", at: 200 }),
    { "linear:A-2": { was: "linear:A-3", to: "linear:A-1", stage: "ready", at: 200 } });
  // Back where it was, or nowhere: nothing of the pick is left to settle.
  assert.deepEqual(nextReparent(waiting, { key: "linear:A-2", was: "linear:A-3", to: "linear:A-3", stage: "ready", at: 200 }), {});
  assert.deepEqual(nextReparent(waiting, { key: "linear:A-2", was: "", to: "", stage: "todo", at: 200 }), {});
  // Another task's choice is none of its business.
  assert.deepEqual(nextReparent(waiting, { key: "linear:A-4", was: "", to: "linear:A-1", stage: "todo", at: 200 }),
    { ...waiting, "linear:A-4": { was: "", to: "linear:A-1", stage: "todo", at: 200 } });
});

test("No parent is stored as an empty parent with its time; other choices keep theirs", () => {
  const listed = new Set(["linear:A-1", "linear:A-2", "linear:A-3", "linear:A-4"]);
  const prev = { "linear:A-2": "linear:A-1", "linear:A-3": "linear:A-1", "linear:A-4": "", "linear:A-9": "linear:A-1", "linear:A-5": "linear:A-8" };
  const { parents, parentsAt } = nextParents(prev, { "linear:A-3": 40, "linear:A-4": 30, "linear:A-9": 20 }, "linear:A-2", "", listed, 500);
  // A-9 is gone, and so is A-5's parent; A-4's No parent stays while A-4 is listed.
  assert.deepEqual(parents, { "linear:A-3": "linear:A-1", "linear:A-4": "", "linear:A-2": "" });
  assert.deepEqual(parentsAt, { "linear:A-3": 40, "linear:A-4": 30, "linear:A-2": 500 });
  assert.deepEqual(nextParents(undefined, undefined, "linear:A-2", "linear:A-1", null, 7), { parents: { "linear:A-2": "linear:A-1" }, parentsAt: { "linear:A-2": 7 } });
  // An empty parent gives a task none; the tracker's still comes first.
  const issues = [linear("A-1"), linear("A-2"), linear("A-3", { parent: "A-1" })];
  const of = (p) => Object.fromEntries(buildTasks({ linear: { issues }, parents: p }, live()).map((t) => [t.key.slice(7), t.parent?.key.slice(7) ?? null]));
  assert.deepEqual(of({ "linear:A-2": "", "linear:A-3": "" }), { "A-1": null, "A-3": "A-1", "A-2": null });
});

test("an agent on another computer says which, one here doesn't", () => {
  assert.equal(placeOf({ spaceName: "api", machine: null }), "api");
  assert.equal(placeOf({ spaceName: "api", machine: "d9l" }), "api on d9l");
  assert.deepEqual(hostsOf([{ machine: "d9l" }, { machine: null }, { machine: "d7l" }, { machine: "d9l" }]), ["d9l", "d7l"]);
});

test("an agent carries its program's icon, a glyph tinted or a picture", () => {
  const l = live(["idle", "main"], ["idle", "main"]);
  l.agents[0].program = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false };
  l.agents[1].program = { key: "pi", name: "Pi", icon: "icons/pi.svg", tint: true };
  const [first, second] = buildTasks({ repos: repos(2) }, l);
  assert.deepEqual([first.agents[0].icon, first.agents[0].tint], ["icons/claude.svg", false]);
  assert.deepEqual([second.agents[0].icon, second.agents[0].tint], ["icons/pi.svg", true]);
});

test("the stages you can move a task to are settings' own, in their order", () => {
  const stages = [{ id: "review", name: "In review" }, { id: "testing", name: "Testing", color: "ansi4" }];
  const of = (chosen, status = "idle", since = 100) => {
    const l = live([status, "a-1-x"]);
    l.agents[0].since = since;
    const [task] = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(1), chosen: { "linear:A-1": chosen }, stages }, l);
    return [task.stage, task.movable];
  };
  assert.deepEqual(of(undefined), ["review", true]);
  assert.deepEqual(of({ stage: "testing", at: 200 }), ["testing", true]);
  assert.deepEqual(of({ stage: "testing", at: 200 }, "working", 300), ["progress", false]);
  assert.deepEqual(of({ stage: "testing", at: 200 }, "idle", 300), ["review", true]);
  // The first of the list is where a task is without a choice, whatever it is called.
  const first = [{ id: "triage", name: "Triage" }, { id: "testing", name: "Testing" }];
  const [task] = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(1), stages: first }, live(["idle", "a-1-x"]));
  assert.deepEqual([task.stage, task.movable], ["triage", true]);
  assert.deepEqual(stageList(manualStages(first)).map(([id]) => id), ["progress", "triage", "testing", "offline", "todo"]);
});

test("a stage settings no longer have takes its tasks to the first one; a renamed one keeps them", () => {
  const stages = [{ id: "review", name: "Reviewing" }, { id: "qa", name: "QA" }];
  // of: the chosen stage, then its agent's state, when that agent last changed, and the machine it is on.
  const of = (chosen, status = "idle", since = 100, machine = null) => {
    const l = status ? live([status, "a-1-x"]) : live();
    if (status) l.agents[0].since = since;
    if (machine) l.spaces[0].machine = machine;
    const [task] = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(1), chosen: { "linear:A-1": chosen }, stages },
      { ...l, offline: machine ? [machine] : [] });
    return [task.stage, task.movable];
  };
  assert.deepEqual(of({ stage: "qa", at: 200 }), ["qa", true]); // its id is still there
  assert.deepEqual(of({ stage: "ready", at: 200 }), ["review", true]); // Ready is gone: the first one, as one you put it in
  assert.deepEqual(of({ stage: "shipped", at: 200 }, "idle", 100), ["review", true]);
  assert.deepEqual(of("ready", "idle", 100), ["review", true]); // stored before stages had a time
  // Also without an agent, and with all of them on a machine that can't be reached.
  assert.deepEqual(of({ stage: "ready", at: 200 }, null), ["review", true]);
  assert.deepEqual(of({ stage: "ready", at: 200 }, "idle", 100, "d9l"), ["review", true]);
});

test("a child whose agents stopped stands in its parent's stage, whatever the manual stages are", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2")] }, repos: repos(3), parents: { "linear:A-2": "linear:A-1" },
    chosen: { "linear:A-1": { stage: "qa", at: 200 } }, stages: [{ id: "triage", name: "Triage" }, { id: "qa", name: "QA" }] };
  const tasks = buildTasks(data, live(["idle", "a-1-x"], ["idle", "a-2-x"]));
  assert.deepEqual(tasks.slice(0, 2).map((t) => [t.stage, t.own]), [["qa", undefined], ["qa", "qa"]]);
});

test("settings' stages get an id from their name, keep the first of a repeated id, and never leave a task without a stage", () => {
  assert.deepEqual(manualStages([{ name: "Code review" }, { id: "Done", name: "Done" }, { name: "Code review" }, {}]),
    [{ id: "code-review", name: "Code review", color: "dim" }, { id: "done", name: "Done", color: "dim" }]);
  // In progress, Offline and To do are not a task's to choose, and neither is the id a cleared choice writes.
  assert.deepEqual(manualStages([{ name: "Offline" }, { id: "todo", name: "Later" }, { name: "Auto" }, { name: "QA" }]).map((s) => s.id), ["qa"]);
  // An id is a slug of at most 32 characters, as state.js keeps one.
  assert.equal(manualStages([{ name: `${"Work in progress ".repeat(4)}done` }])[0].id.length, 32);
  for (const nothing of [undefined, null, [], "x", [{ name: "" }]])
    assert.deepEqual(manualStages(nothing), DEFAULT_STAGES);
});

test("the stages a new settings file gets are cc-tasks' own defaults", () => {
  assert.deepEqual(DEFAULTS.stages, DEFAULT_STAGES);
  assert.equal(DEFAULTS.holdHours, DEFAULT_HOLD_HOURS);
  assert.deepEqual(DEFAULTS.ignoreLabels, DEFAULT_IGNORE_LABELS);
});

test("an agent whose terminal has an ignored label is left out, whatever the label's value", () => {
  const agents = [{ address: "t1" }, { address: "t2" }, { address: "d7r/t3" }, { address: "t4" }];
  const terms = [{ address: "t1", labels: { "hc-bot": "" } }, { address: "t2", labels: { "cc.task": "SC-1" } },
    { address: "d7r/t3", labels: { "hc-bot": "reviewer" } }, { address: "t4" }];
  const shown = (labels) => unlabelled(agents, terms, labels).map((a) => a.address);
  assert.deepEqual(shown(undefined), ["t2", "t4"]);
  assert.deepEqual(shown("hc-bot"), ["t2", "t4"]);
  assert.deepEqual(shown([]), ["t1", "t2", "d7r/t3", "t4"]);
  assert.deepEqual(shown(["cc.task"]), ["t1", "d7r/t3", "t4"]);
});

// An agent Herdr no longer runs, as the sidebar last saw it.
const closedAgent = (address, branch, more = {}) => ({ address, app: "claude-code", program: "Claude Code", programKey: "claude",
  icon: "icons/claude.svg", tint: false, space: "s", spaceName: "api", tab: "tab0", tabName: "tab 0", machine: null,
  label: "agent", cwd: "/code/0", branch, repo: { root: "/code/0", main: "/code/0", slugs: ["acme/api"] }, link: null, at: 1, ...more });

test("exact space exclusions hide live and closed agents without hiding their tracker tasks", () => {
  const ignoreSpaces = ["gr-gradual-platform", "hc-bots"];
  const data = { linear: { issues: [linear("A-1")] }, repos: repos(4), ignoreSpaces };
  const l = live(["blocked", "a-1-live"], ["idle", "main"], ["idle", "main"], ["idle", "main"]);
  l.spaces = ["gr-gradual-platform", "hc-bots", "hc-bots", "hc-bots-dev"].map((name, i) => ({
    id: i === 2 ? "remote/s2" : `s${i}`, name, machine: i === 2 ? "remote" : null, tabs: [l.spaces[0].tabs[i]],
  }));
  l.agents.forEach((a, i) => { a.space = l.spaces[i].id; });
  l.agents[2].address = "remote/t2";
  l.closed = [
    closedAgent("old-renamed", "a-1-old", { space: "s0" }),
    closedAgent("old-missing", "a-1-old", { space: "gone", spaceName: "hc-bots" }),
    closedAgent("old-visible", "a-1-old", { space: "s3", spaceName: "hc-bots" }),
  ];

  const tasks = buildTasks(data, l);
  const issue = tasks.find((task) => task.key === "linear:A-1");
  assert.equal(issue.stage, "todo");
  assert.deepEqual(issue.agents, []);
  assert.deepEqual(issue.closed.map((a) => a.address), ["old-visible"]);
  assert.deepEqual(tasks.flatMap((task) => task.agents.map((a) => a.address)), ["t3"]);
  assert.deepEqual(buildTasks({ ...data, ignoreSpaces: [] }, l).flatMap((task) => task.agents.map((a) => a.address)).sort(),
    ["remote/t2", "t0", "t1", "t3"]);
});

test("a closed agent stays on its task, greyed, and decides nothing of it", () => {
  const data = { linear: { issues: [linear("A-1")] }, repos: repos(1) };
  const gone = closedAgent("t9", "a-1-x");
  const [task] = buildTasks(data, { ...live(), closed: [gone] });
  // It is no live agent: the task is To do, where its live agents (none) leave it, and it is moved by hand from there.
  assert.deepEqual([task.stage, task.movable, task.agents.length], ["todo", true, 0]);
  assert.deepEqual(task.closed.map((a) => [a.address, a.closed, a.branch]), [["t9", true, "a-1-x"]]);
  // With a live agent beside it, it comes after, and the live one still decides.
  const [busy] = buildTasks(data, { ...live(["idle", "a-1-x"]), closed: [gone] });
  assert.deepEqual([busy.stage, busy.agents.map((a) => a.address), busy.closed.map((a) => a.address)], ["review", ["t0"], ["t9"]]);
});

test("branch matching stays consistent across many closed agents, live agents, and PRs", () => {
  const issue = { provider: "github", identifier: "acme/api#57", number: 57, repo: "acme/api", title: "Issue" };
  const data = { linear: { issues: [linear("A-1", { branchName: "Me/Custom" }), linear("A-10")] }, repos: repos(2),
    github: { issues: [issue], prs: [prOf("a-1-fix", "open"), prOf("me/57-fix", "open"), prOf("57-other", "open", "acme/web")] } };
  const history = Array.from({ length: 250 }, (_, i) => closedAgent(`old${i}`, `retired-${i}`));
  const closed = [...history, closedAgent("custom", "me/custom"), closedAgent("linear", "a-1-previous"),
    closedAgent("longer", "a-10-previous"), closedAgent("github", "gh-57-old", { repo: { slugs: ["Acme/API"] } }),
    closedAgent("other-repo", "gh-57-old", { repo: { slugs: ["acme/web"] } })];
  const tasks = buildTasks(data, { ...live(["idle", "a-1-now"], ["idle", "57-now"]), closed });
  assert.deepEqual(Object.fromEntries(tasks.map((task) => [task.key, {
    live: task.agents.map((a) => a.address), closed: task.closed.map((a) => a.address), prs: task.prs.map((pr) => pr.branch),
  }])), {
    "linear:A-1": { live: ["t0"], closed: ["custom", "linear"], prs: ["a-1-fix"] },
    "linear:A-10": { live: [], closed: ["longer"], prs: [] },
    "github:acme/api#57": { live: ["t1"], closed: ["github"], prs: ["me/57-fix"] },
  });
});

test("a closed agent joins by its link by hand, and stays beside a live agent of the same program in the same folder", () => {
  const data = { linear: { issues: [linear("A-1"), linear("A-2")] }, repos: repos(2) };
  const linked = closedAgent("t8", "none-of-ours", { link: "a-2" });
  let tasks = buildTasks(data, { ...live(), closed: [linked] });
  assert.deepEqual(tasks.map((t) => [t.key, (t.closed ?? []).map((a) => a.address)]), [["linear:A-1", []], ["linear:A-2", ["t8"]]]);
  // Two agents of one program in one folder are two agents: the one that closed is no successor of the one that runs.
  const was = live(["idle", "a-1-x"]);
  was.agents[0].app = "claude-code";
  tasks = buildTasks(data, { ...was, closed: [closedAgent("t9", "a-1-x", { app: "claude-code", cwd: "/code/0" })] });
  assert.deepEqual(tasks.find((t) => t.key === "linear:A-1")?.closed?.map((a) => a.address), ["t9"]);
});

test("a closed agent joins the tab's task while a live agent holds it, and its task keeps its notes", () => {
  const l = live(["idle", "main"]);
  const sibling = closedAgent("t9", "main", { tab: "tab0", label: "helper" });
  const [own] = buildTasks({ repos: repos(1) }, { ...l, closed: [sibling] });
  assert.deepEqual([own.key, own.closed.map((a) => a.address), own.stage], ["tab:tab0", ["t9"], "review"]);
  // Its folder is where the notes are when no live agent has one: the task keeps Notes.
  const [issue] = buildTasks({ linear: { issues: [linear("A-1")] }, repos: repos(1) }, { ...live(), closed: [closedAgent("t9", "a-1-x")] });
  assert.deepEqual([issue.notes.key, issue.notes.root, issue.notes.agent.address], ["A-1", "/code/0", "t9"]);
});

test("a closed agent is no live agent in its family either", () => {
  const issues = [linear("A-1"), linear("A-2")];
  const data = { linear: { issues }, repos: repos(1), parents: { "linear:A-2": "linear:A-1" } };
  const closed = [closedAgent("t9", "a-2-x", { tab: "tab2" })];
  const tasks = buildTasks(data, { ...live(), closed });
  assert.deepEqual(tasks.map((t) => [t.key, t.stage]), [["linear:A-1", "todo"], ["linear:A-2", "todo"]]);
  // An epic with only a closed agent on it is still listed: it is where that agent worked.
  const epic = { ...linear("SC-1"), provider: "jira", level: 1 };
  assert.deepEqual(buildTasks({ jira: { issues: [epic] } }, { ...live(), closed: [closedAgent("t9", "sc-1-x")] }).map((t) => t.key), ["jira:SC-1"]);
});

test("goneAgents answers what Herdr no longer runs, keeps the ones out of sight, and drops an old record", () => {
  const now = 1_000_000_000_000, day = 86_400_000;
  const seen = {
    t1: closedAgent("t1", "a-1-x", { at: now - day }),
    t2: closedAgent("t2", "a-1-x", { at: now - day, machine: "d9l", space: "r" }),
    t3: closedAgent("t3", "a-1-x", { at: now - 40 * day }),
    t4: closedAgent("t4", "a-1-x", { at: now - day }),
  };
  const liveOnes = [{ address: "t4" }];
  const { closed, kept } = goneAgents(seen, liveOnes, ["d9l"], now, 30 * day);
  // t1 is gone, t2 is on a machine that can't be reached (out of sight, not gone), t3 is a month old, t4 runs now.
  assert.deepEqual(closed.map((a) => [a.address, a.closed]), [["t1", true]]);
  // The store keeps what is shown and what is out of sight; a record a month old is dropped from both.
  assert.deepEqual(Object.keys(kept).sort(), ["t1", "t2"]);
  assert.deepEqual(goneAgents({}, [], [], now, 30 * day), { closed: [], kept: {} });
});

test("a record whose resumed terminal runs is that agent's work, not a second one", () => {
  const now = 1_000_000_000_000, day = 86_400_000;
  const seen = {
    t1: closedAgent("t1", "a-1-x", { at: now - day, resumedAs: "t9" }),
    t2: closedAgent("t2", "a-1-x", { at: now - day, resumedAs: "t8" }),
  };
  const { closed, kept } = goneAgents(seen, [{ address: "t9" }], [], now, 30 * day);
  // t1's resume runs: the record is neither shown nor kept. t2's terminal never reported, so it stays to try again.
  assert.deepEqual(closed.map((a) => a.address), ["t2"]);
  assert.deepEqual(Object.keys(kept), ["t2"]);
});

// A ticket whose item leaves the fetched list can lose its provider when another tracker also uses the key's prefix:
// the identity is then the key alone, and it still matches the mark the listed view wrote — the same ticket's notes —
// while two trackers both known remain two notes.
test("a ticket keeps its notes identity when its item leaves the list", () => {
  const item = (identifier, more = {}) => ({ provider: "jira", identifier, title: identifier, project: "SC", stateType: "started", state: "In Progress", branchName: "", ...more });
  const listed = buildTasks({ jira: { issues: [item("SC-9")] }, repos: repos(1), documents: true }, live(["idle", "sc-9-task"]))
    .find((t) => t.notes?.file === "SC-9.md").notes;
  // The item is gone; Jira's SC-1 and Linear's SC-2 still name the prefix, so which tracker the key is in is not known.
  const tasks = buildTasks({ jira: { issues: [item("SC-1")] },
    linear: { issues: [{ provider: "linear", identifier: "SC-2", title: "SC-2", stateType: "started", state: "In Progress" }] },
    repos: repos(1), documents: true }, live(["idle", "sc-9-task"]));
  const unlisted = tasks.find((t) => t.notes?.file === "SC-9.md").notes;
  assert.deepEqual([listed.doc.notesId, unlisted.doc.notesId], ["jira:SC-9", "key:SC-9"]);
  const listedId = notesCacheId(listed, true, "SOL"), unlistedId = notesCacheId(unlisted, true, "SOL");
  assert.notEqual(listedId, unlistedId);
  // Each view accepts the mark the other wrote: the same ticket's notes across the transition.
  assert.ok(notesLookupOwns(listedId, unlisted, true, "SOL"));
  assert.ok(notesLookupOwns(unlistedId, listed, true, "SOL"));
  // Two trackers both known are two notes.
  const linearNine = { ...unlisted, doc: { ...unlisted.doc, notesId: "linear:SC-9" } };
  assert.ok(!notesLookupOwns(listedId, linearNine, true, "SOL"));
});
