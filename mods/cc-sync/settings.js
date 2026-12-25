// Command Center settings: ~/.config/herdr-app/command-center.json, edited by hand (the Tasks header's gear opens it).
// cc-sync reads it again each minute and publishes it, without the tokens, as shared "cc.settings".
// install.mjs imports DEFAULTS to write a new file, and settleSettings to bring an existing one up to date.

import * as fs from "fs/promises";

export const JIRA_JQL = "assignee = currentUser() AND sprint in openSprints() ORDER BY rank ASC";

export const DEFAULTS = {
  repoRoots: null, // folders Start lists repos from, here and on each machine (its own file's when it has one); null: the parent folders of the repos open in Herdr
  ignore: [], // tasks to leave out, by key as the sidebar shows it: "SC-1234", "fiber#931"
  // Agents to leave out: one whose terminal has any of these labels, whatever its value (hc label <terminal> hc-bot=triage).
  // cc-tasks has this as its default until this file is read.
  ignoreLabels: ["hc-bot"],
  ignoreSpaces: [], // agents to leave out of Tasks, by exact space name, on any machine
  // Where the folder picker (cmd-shift-g, alt-shift-g off macOS) starts on the machine the focused terminal is on; ~
  // and $HOME mean that machine's home. A relative path is taken from that home.
  folders: { start: "$HOME/codebase" },
  // The stages you can move a task to by hand, in the order they follow, each { id, name, color }: the first is where a
  // task goes when its work comes back to be reviewed, and the others hold until one of its agents works again. `id` is
  // what shared state keeps, so edit the name and keep the id to rename a stage, and take a stage out to move its tasks
  // to the first. `color` is a theme colour: accent, working, done, blocked, dim, muted, foreground, or ansi0-ansi15.
  // cc-tasks has the same three as its defaults until this file is read.
  stages: [
    { id: "review", name: "In review", color: "accent" },
    { id: "ready", name: "Ready", color: "ansi2" },
    { id: "shipped", name: "Shipped", color: "ansi5" },
  ],
  // `editor` is the command and arguments for Open notes and for this file; the file goes last. `documents` keeps the
  // notes in Linear instead of the files in <repo>/.agents/tasks/ (see Notes and summary): `team` is the key of the
  // Linear team whose documents hold the notes of everything that is not a Linear issue — Jira and GitHub tasks, and
  // agents on no task — one document per organization with the notes as children under it, an issue's own notes being
  // the document titled "notes" in the issue. An agent on no task names its document after its machine and terminal
  // (`d7l/t42`): `machine` is this computer's name in that title, which you set since no hostname is guessed, and
  // `machines` renames another machine as `hc machine ls` gives it into its canonical name — `{ "d7r": "d7l" }` puts
  // d7r's terminals under d7l's titles too. A machine the map leaves out keeps its hc name.
  notes: { editor: "nvim", documents: { enabled: false, team: "" }, machine: "", machines: {} },
  // How long, in hours, a stage picked by hand holds a task with no agent left (its agents all closed, or it never had
  // one): after that the task stands where it would without the choice — To do, or the first stage when its PR is
  // merged. 0 holds it not at all. A task with a live agent on it keeps its stage until one of them works.
  holdHours: 24,
  // The models Start offers for an agent, by the agent's name as the dialog shows it ("Claude Code", "pi") or its
  // key in Herdr's programs table ("claude"); any other model can still be typed there.
  models: { claude: ["fable", "opus", "sonnet", "haiku"] },
  // Which agent writes each thing, with which model and effort: a task's summary, a new ticket's title and
  // description, an agent's first message, and the branch name Start's field suggests. agent: "claude", "pi" or
  // "opencode"; model and effort as that agent names them ("" for its own default). `prompt` has no agent at first:
  // the issue is then sent as it is.
  ai: {
    summary: { agent: "claude", model: "haiku", effort: "" },
    ticket: { agent: "claude", model: "haiku", effort: "" },
    prompt: { agent: "", model: "", effort: "" },
    // The branch name written from the task's title while Start's dialog is open: a fast one, since it is one short line
    // and Start shows the derived name until it arrives.
    branch: { agent: "claude", model: "haiku", effort: "" },
    // Each task's part of Tasks: standup, from its transcripts and commits in the window: one run per task.
    standup: { agent: "claude", model: "haiku", effort: "" },
  },
  // Where "Create ticket" starts from: a Linear team's key, a Jira project's key and issue type. "" asks each time.
  create: { linear: { team: "" }, jira: { project: "", type: "Task" } },
  // How Start writes a ticket's key in a branch name (the title after it is always lower case): lower case unless a
  // rule for the key's prefix says otherwise — "SC": { "lowercase": false } (or "SC": false) keeps SC-1120 as the
  // tracker writes it, in a branch made from the key and in Linear's own branch name. A prefix matches in any case.
  branch: { lowercase: true, overrides: {} },
  // Run with sh in each new worktree; $ROOT_WORKTREE_PATH is the repo's main checkout. "" turns it off.
  worktree: { setup: 'git-wta --setup "$ROOT_WORKTREE_PATH" .' },
  // everyMin is the longest wait: a minute after a read that brought something new, doubling while nothing changes.
  github: { enabled: true, everyMin: 8, reviews: "direct" }, // reviews: "direct" (asked of you) or "all" (your teams too)
  linear: { enabled: true, everyMin: 15, apiKey: "" },
  // Jira custom fields to show in a task's Properties, by their Jira name; a URL value opens on click.
  jira: { enabled: true, everyMin: 15, site: "", email: "", apiToken: "", jql: JIRA_JQL, customFields: ["PRD", "Tech Design"] },
  // Tasks: standup. hours: the window it opens on. Activity is the times you and your agents wrote in transcripts:
  // two less than gapMinutes apart are one span, each running padMinutes past its last; roundMinutes rounds the time
  // it offers to log up. comment: a worklog's comment is the ticket's "done" lines (false: no comment). include and
  // exclude choose the tasks it covers: rules { source, team, labels, repo }, each field optional — source linear, jira,
  // github or none (work on no ticket); team the start of the key (a Linear team, a Jira project); labels any one of
  // them; repo a GitHub repo. An include rule narrows only the source it names (all sources without one): only SOL
  // issues labelled "work" from Linear is [{ "source": "linear", "team": "SOL", "labels": ["work"] }]. A task any
  // exclude rule names is left out: [{ "source": "linear", "team": "LOG" }].
  standup: { hours: 24, gapMinutes: 15, padMinutes: 5, roundMinutes: 15, comment: true, include: [], exclude: [] },
  // The stages chosen by hand and Set parent kept the same in every Herdr app this one is connected to (`hc machine
  // ls`) or that is connected to it: a minute after a round that brought something new, doubling while nothing changes
  // up to everyMin, and when the Tasks header's refresh is clicked. On unless enabled is false.
  sync: { enabled: true, everyMin: 15 },
  demo: false, // sample data and no fetching, for scripts/preview.mjs
};

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

// Defaults under whatever the file sets, one level deep, so a new setting appears without editing the file. `models`
// is taken whole: a list you wrote for an agent is the list, not an addition to the default one.
export function withDefaults(s) {
  const out = {};
  for (const [k, v] of Object.entries(DEFAULTS)) {
    out[k] = isObject(v) && k !== "models" ? { ...v, ...(isObject(s?.[k]) ? s[k] : {}) } : s?.[k] !== undefined ? s[k] : v;
  }
  return out;
}

// The maps whose keys are yours, not the code's: the models you offer an agent, the branch rule for a ticket prefix,
// and the canonical names of machines. They are options, but nothing inside them is added or taken away.
const OWN_MAPS = new Set(["models", "branch.overrides", "notes.machines"]);

// The settings file as this version's options say it should be: every option the defaults have and the file doesn't, at
// every level, with the default value, and nothing the defaults' shape lacks. What the file sets is never changed, and
// a list is a value: `stages`, `ignore`, `ignoreLabels`, `ignoreSpaces` and `jira.customFields` are taken whole.
export function settleSettings(current) {
  const added = [], removed = [];
  return { settings: settle(current, DEFAULTS, "", added, removed), added, removed };
}

function settle(current, defaults, at, added, removed) {
  const out = {};
  for (const [key, value] of Object.entries(isObject(current) ? current : {})) {
    const path = at ? `${at}.${key}` : key;
    if (!Object.hasOwn(defaults, key)) { removed.push(path); continue; }
    // An object where the file has something else, or the other way round, is a value it set too.
    out[key] = OWN_MAPS.has(path) || !isObject(value) || !isObject(defaults[key])
      ? value
      : settle(value, defaults[key], path, added, removed);
  }
  for (const [key, value] of Object.entries(defaults)) {
    if (Object.hasOwn(out, key)) continue;
    const path = at ? `${at}.${key}` : key;
    out[key] = JSON.parse(JSON.stringify(value));
    added.push(path);
  }
  return out;
}

// The settings the other mods read, as shared "cc.settings": what the file holds that they act on, and each source's
// readiness beside its own settings (`sources`: { name: { ready } }). The tokens and keys stay out, and so does
// everything only cc-sync uses.
export function publishedSettings(s, { file = "", error = null, sources = {} } = {}) {
  return { file, error, demo: Boolean(s.demo), notes: s.notes, worktree: s.worktree, folders: s.folders,
    ignore: s.ignore, ignoreLabels: s.ignoreLabels, ignoreSpaces: s.ignoreSpaces, models: s.models,
    create: s.create, ai: s.ai, stages: s.stages, holdHours: s.holdHours, branch: s.branch, standup: s.standup,
    ...Object.fromEntries(Object.entries(sources).map(([name, src]) => [name, { enabled: s[name]?.enabled !== false, ready: Boolean(src.ready(s)), everyMin: s[name]?.everyMin }])) };
}

export async function loadSettings(path) {
  let text;
  try { text = await fs.readFile(path, "utf8"); } catch { return { settings: withDefaults({}), error: null }; }
  try { return { settings: withDefaults(JSON.parse(text)), error: null }; }
  catch (e) { return { settings: null, error: String(e?.message ?? e) }; }
}
