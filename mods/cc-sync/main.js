// The layout's background worker, in the 8 px strip under the terminals (always shown, so always running; it draws
// nothing). It is the only fetcher: Linear, Jira and GitHub go to shared "cc.linear", "cc.jira" and "cc.github",
// the repos behind the open terminals to "cc.repos". It also runs Start's jobs, sets up new worktrees and, with
// settings' `sync`, keeps Ready, Shipped and Set parent the same on every host.

import { View, div } from "gpui-kit";
import { spaces, panes, terminals, theme, run, exec, shared, setShared, appHome, notify, nextCommand, checking, watchFolder, machines } from "herdr";
import * as fs from "fs/promises";
import { openIssues, moveToStarted as linearMove } from "./linear.js";
import { sprintIssues, moveToStarted as jiraMove } from "./jira.js";
import { github } from "./github.js";
import { DEFAULTS, withDefaults, loadSettings } from "./settings.js";
import { repoOf, remotesOf, gitState } from "./git.js";
import { WorktreeSetup } from "./setup.js";
import { StartJobs } from "./start.js";
import { CreateJobs } from "./create.js";
import { StateSync } from "./sync.js";
import { backoff } from "./backoff.js";
import { hostInfo, hostSettings } from "./hosts.js";

const SOURCES = {
  linear: { ready: (s) => Boolean(s.linear.apiKey), read: async (s) => ({ issues: await openIssues(s.linear.apiKey) }) },
  jira: { ready: (s) => Boolean(s.jira.site && s.jira.email && s.jira.apiToken), read: async (s, _branches, linked) => ({ issues: await sprintIssues(s.jira, linked) }) },
  github: { ready: () => true, read: (s, branches) => github(s.github.reviews, branches) },
};
const DEFAULT_BRANCHES = new Set(["main", "master", "develop", "trunk"]);
// Every wait below counts from when the run before it finished, so a slow one is never started again on top of itself.
// The settings file, read again this long after the last read (and at once when it is saved).
const SETTINGS_EVERY = 60_000;
// The repos Start lists, scanned again this long after the last scan.
const RESCAN = 10 * 60_000;
// A checkout's changes are the point of showing them: read them again this often, not with the sources.
const GIT_EVERY = 15_000;
// A source that has a new branch or link to ask about is read again this long after; so is one whose read failed.
const SOON = 60_000;
// These are read SOON after a read that brought something new, then twice as long after each one in a row that
// failed or brought nothing new, up to their everyMin.
const ADAPTIVE = new Set(["github"]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// As cc-tasks keys a pane's folder: a remote space's folders are another machine's.
const repoKey = (cwd, machine) => (machine ? `${machine}:${cwd}` : cwd);

export default class Sync extends View {
  init(_props, cx) {
    this.settings = withDefaults({});
    this.settingsPath = `${appHome()}/command-center.json`;
    this.loaded = false;
    this.busy = {};
    this.doneAt = {};
    this.quiet = {};
    this.folders = new Map();
    this.refreshed = shared("cc.refresh") ?? 0;
    this.scanAsked = shared("cc.repos.scan") ?? 0;
    this.setup = new WorktreeSetup();
    this.jobs = new StartJobs();
    this.creating = new CreateJobs();
    this.stateSync = new StateSync({ get: shared, set: setShared });
    if (checking()) return;
    // Settings first, then the rest: before they load, every source would look unconfigured.
    cx.spawn(async (cx) => {
      await this.readSettings();
      this.loaded = true;
      if (this.settings.demo) await this.loadDemo();
      for (;;) {
        // One that fails mustn't end the loop: the next is a minute away all the same.
        await this.tick().catch(() => null);
        await cx.sleep(SETTINGS_EVERY);
        await this.readSettings();
      }
    });
    // The settings file is edited by hand: a save applies at once, not at the next tick.
    cx.spawn(async (cx) => {
      for (;;) {
        const changed = await watchFolder(appHome()).catch(() => null);
        if (!changed) { await cx.sleep(30_000); continue; }
        if (this.loaded && changed.some((path) => path === appHome() || path.endsWith("/command-center.json"))) { await this.readSettings(); cx.notify(); }
      }
    });
    // What is due, looked at every 2 s; each job keeps its own time and runs one at a time.
    cx.timer.every(2000, (cx) => {
      if (!this.loaded) return;
      if (!this.settings.demo) this.fetchDue(cx);
      this.jobs.check(cx, this);
      if (!this.settings.demo) this.creating.check(cx, this);
      if (!this.settings.demo) this.setup.check(cx, (this.settings.worktree.setup ?? "").trim());
      if (!this.settings.demo) this.stateSync.check(cx, this.settings.sync);
      this.refreshGit(cx);
    });
    // The palette's entries, and the Tasks header's buttons.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "refresh") this.refresh(cx);
        if (c === "settings") this.openSettings();
        cx.notify();
      }
    });
  }

  // The file is edited by hand, so it is read again when it changes and a minute after the last read; one that
  // doesn't parse keeps the last good settings.
  // Tokens stay out of shared state (and so out of shared.json): other mods see only whether a source is ready.
  async readSettings() {
    const { settings, error } = await loadSettings(this.settingsPath);
    if (settings) this.settings = settings;
    const s = this.settings;
    const next = { file: this.settingsPath, error, demo: Boolean(s.demo), notes: s.notes, worktree: s.worktree, ignore: s.ignore, models: s.models, create: s.create, ai: s.ai,
      ...Object.fromEntries(Object.entries(SOURCES).map(([name, src]) => [name, { enabled: s[name].enabled !== false, ready: Boolean(src.ready(s)), everyMin: s[name].everyMin }])) };
    if (!same(next, shared("cc.settings"))) setShared("cc.settings", next);
  }

  openSettings() {
    const editor = (this.settings.notes?.editor ?? "").trim().split(/\s+/).filter(Boolean);
    run("terminal.open", { argv: ["exec", ...(editor.length ? editor : ["nvim"]), this.settingsPath], place: "tab", name: "Command Center settings" });
  }

  // Demo mode (settings "demo": true, used by scripts/preview.mjs): no fetching; the shared state comes from
  // command-center-demo.json beside the settings, with times given as seconds ago and due dates as days from today.
  async loadDemo() {
    let demo = {};
    try { demo = JSON.parse(await fs.readFile(`${appHome()}/command-center-demo.json`, "utf8")); } catch { return; }
    const now = Date.now();
    const day = (n) => {
      const d = new Date();
      d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const dated = (v) => (Array.isArray(v) ? v.map(dated) : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k,
        k === "at" && typeof x === "number" ? now - x * 1000 : k === "dueDate" && typeof x === "number" ? day(x) : dated(x)]))
      : v);
    for (const [key, value] of Object.entries(dated(demo.shared ?? {}))) setShared(key, value);
  }

  async tick() {
    if (Date.now() - (this.scannedAt ?? 0) >= RESCAN) await this.scanRepos(true);
  }

  // A source is read its everyMin after its last read finished. One whose read failed is tried again a minute after
  // that, not an interval after; so is GitHub once a terminal is on a branch it hasn't been asked about, and Jira once
  // an agent is linked to a key it hasn't read. GitHub instead waits 1, 2, 4, then every 8 minutes (its everyMin)
  // while its reads fail or bring nothing new, and 1 minute again after one that does. After a restart, the last read
  // is the one shared state remembers.
  fetchDue(cx) {
    const now = Date.now();
    for (const name of Object.keys(SOURCES)) {
      const cfg = this.settings[name], state = shared(`cc.${name}`) ?? {};
      // A source turned off, or without its token, shows nothing rather than its last list.
      if (cfg.enabled === false || !SOURCES[name].ready(this.settings)) { if (Object.keys(state).length) setShared(`cc.${name}`, {}); continue; }
      if (this.busy[name]) continue;
      const asking = (name === "github" && JSON.stringify(this.branches()) !== this.askedBranches)
        || (name === "jira" && JSON.stringify(this.linked()) !== this.askedLinked);
      const every = (Number(cfg.everyMin) > 0 ? Number(cfg.everyMin) : DEFAULTS[name].everyMin) * 60_000;
      const wait = asking ? Math.min(SOON, every) : ADAPTIVE.has(name) ? backoff(this.quiet[name] ?? 0, SOON, every)
        : state.error ? Math.min(SOON, every) : every;
      const last = this.doneAt[name] ?? (state.error ? state.failedAt : state.at) ?? 0;
      if (now - last >= wait) this.fetch(cx, name);
    }
  }

  // The Tasks header's refresh: every source, and stages and parents with the other Herdr apps, now.
  refresh(cx) {
    if (this.settings.demo) return;
    for (const name of Object.keys(SOURCES)) if (this.settings[name].enabled !== false && SOURCES[name].ready(this.settings)) this.fetch(cx, name);
    this.stateSync.now(cx, this.settings.sync);
  }

  fetch(cx, name) {
    if (this.busy[name]) return;
    this.busy[name] = true;
    cx.spawn(async (cx) => {
      const key = `cc.${name}`, prev = shared(key) ?? {}, branches = this.branches(), linked = this.linked();
      setShared(key, { ...prev, running: true });
      // A failed read keeps the last good list: tasks stay linked to their agents meanwhile.
      try {
        const data = await SOURCES[name].read(this.settings, branches, linked);
        const news = Object.keys(data).some((k) => !same(data[k], prev[k]));
        setShared(key, { ...data, at: Date.now(), running: false, error: null });
        if (name === "github") this.askedBranches = JSON.stringify(branches);
        if (name === "jira") this.askedLinked = JSON.stringify(linked);
        this.quiet[name] = news ? 0 : (this.quiet[name] ?? 0) + 1;
      }
      catch (e) {
        this.quiet[name] = (this.quiet[name] ?? 0) + 1;
        setShared(key, { ...prev, running: false, error: String(e?.message ?? e).slice(0, 160), failedAt: Date.now() });
      }
      this.doneAt[name] = Date.now();
      this.busy[name] = false;
      cx.notify();
    });
  }

  // The Jira keys agents are linked to by hand (their terminals' `cc.task` label): read with the sprint, in it or not.
  linked() {
    return [...new Set(terminals().map((x) => String(x.labels?.["cc.task"] ?? "").trim().toUpperCase()).filter((key) => /^[A-Z][A-Z0-9_]*-\d+$/.test(key)))].sort();
  }

  // Every feature branch checked out in a terminal, once per GitHub repo its PR could be in.
  branches() {
    const out = new Map();
    for (const s of spaces()) {
      const tabs = new Set(s.tabs.map((t) => t.id));
      for (const p of panes()) {
        if (!p.terminal || !p.cwd || !p.branch || DEFAULT_BRANCHES.has(p.branch) || !tabs.has(p.tab)) continue;
        for (const repo of this.folders.get(repoKey(p.cwd, s.machine))?.slugs ?? []) out.set(`${repo}|${p.branch}`, { repo, branch: p.branch });
      }
    }
    return [...out.values()].sort((a, b) => `${a.repo}|${a.branch}`.localeCompare(`${b.repo}|${b.branch}`)).slice(0, 40);
  }

  // Start asks for this once its job has opened the space.
  moveIssue(cx, item) {
    cx.spawn(async (cx) => {
      try {
        const state = item.provider === "jira" ? await jiraMove(this.settings.jira, item.identifier) : await linearMove(this.settings.linear.apiKey, item.identifier);
        notify({ title: `${item.identifier} moved to ${state || "In Progress"}`, level: "success" });
      } catch (e) {
        notify({ title: `Couldn't move ${item.identifier}`, body: String(e?.message ?? e).slice(0, 160), level: "warning" });
      }
      this.fetch(cx, item.provider);
    });
  }

  // The repo behind every terminal's folder (its checkout, main checkout and GitHub name), which links agents to
  // GitHub issues and PRs. A folder is asked about once; one on a machine that didn't answer, again every few minutes.
  syncRepos(cx) {
    const wanted = new Map();
    for (const s of spaces()) {
      const tabs = new Set(s.tabs.map((t) => t.id));
      for (const p of panes()) if (p.terminal && p.cwd && tabs.has(p.tab)) wanted.set(repoKey(p.cwd, s.machine), { cwd: p.cwd, on: s.machine });
    }
    const asking = [...wanted].filter(([key]) => {
      const known = this.folders.get(key);
      return known === undefined || (known?.failedAt && Date.now() - known.failedAt > 5 * 60_000);
    });
    // This computer's first: a machine that doesn't answer takes its time to say so.
    asking.sort(([, a], [, b]) => Number(Boolean(a.on)) - Number(Boolean(b.on)));
    for (const [key] of asking) this.folders.set(key, null);
    const byCwd = () => Object.fromEntries([...wanted.keys()].map((key) => [key, this.folders.get(key)]).filter(([, repo]) => repo?.root));
    const stale = () => !same(byCwd(), shared("cc.repos")?.byCwd ?? {});
    const publish = () => { if (stale()) setShared("cc.repos", { ...(shared("cc.repos") ?? {}), byCwd: byCwd() }); };
    // Nothing to ask: only a closed terminal's folder to drop.
    if (!asking.length) { if (stale()) cx.spawn(async () => publish()); return; }
    cx.spawn(async () => {
      for (const [key, { cwd, on }] of asking) {
        this.folders.set(key, await repoOf(cwd, on).catch(() => ({ failedAt: Date.now() })));
        publish();
      }
      await this.scanRepos(false);
    });
  }

  // The git state of the checkouts the open terminals are in, as shared "cc.git" keyed like "cc.repos".byCwd: what a
  // shell prompt would show (uncommitted files, commits ahead of and behind the upstream). A checkout is read once
  // however many panes are in it, in parallel so one slow machine holds no other back, and only the panes still open
  // are kept.
  refreshGit(cx) {
    if (!this.loaded || this.gitBusy || Date.now() - (this.gitAt ?? 0) < GIT_EVERY) return;
    const checkouts = new Map();
    for (const s of spaces()) {
      const tabs = new Set(s.tabs.map((t) => t.id));
      for (const p of panes()) {
        const key = p.terminal && p.cwd && tabs.has(p.tab) ? repoKey(p.cwd, s.machine) : null;
        const repo = key && this.folders.get(key);
        if (!repo?.root) continue;
        const at = `${s.machine ?? ""}:${repo.root}`;
        if (!checkouts.has(at)) checkouts.set(at, { root: repo.root, on: s.machine, keys: [] });
        checkouts.get(at).keys.push(key);
      }
    }
    if (!checkouts.size) return;
    this.gitAt = Date.now();
    this.gitBusy = true;
    const prev = shared("cc.git") ?? {};
    cx.spawn(async () => {
      const found = {};
      try {
        await Promise.all([...checkouts.values()].map(async ({ root, on, keys }) => {
          const state = await gitState(root, on);
          // A read that failed keeps what was last known of that checkout rather than blinking it out.
          for (const key of keys) if (state ?? prev[key]) found[key] = state ?? prev[key];
        }));
      } finally { this.gitAt = Date.now(); this.gitBusy = false; }
      // Sorted, so that reads finishing in another order publish the same thing and the sidebar isn't redrawn for it.
      const next = Object.fromEntries(Object.keys(found).sort().map((key) => [key, found[key]]));
      if (!same(next, prev)) setShared("cc.git", next);
    });
  }

  // Every repo Start can pick, on this computer and on each machine Herdr reaches: main checkouts up to three levels
  // under settings' repoRoots (a remote's own file's, else this one's; `~` is the home of the machine asked). -type d:
  // a worktree's .git is a file, so only main checkouts are listed. Unforced, it only looks when those folders changed.
  async scanRepos(force) {
    const prev = shared("cc.repos") ?? {}, hosts = {};
    const remotes = machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name);
    // A machine's settings, or what went wrong reading them: a Start job there refuses rather than run this
    // computer's setup, and the dialog says so.
    const configs = new Map(await Promise.all(remotes.map(async (m) => [m, await hostSettings(m).then((settings) => ({ settings }), (e) => ({ error: String(e?.message ?? e) }))])));
    const roots = {};
    for (const machine of [null, ...remotes]) {
      const own = machine ? configs.get(machine)?.settings ?? null : this.settings;
      const open = [...this.folders].filter(([key, repo]) => repo?.main && (machine ? key.startsWith(`${machine}:`) : !key.includes(":"))).map(([, repo]) => repo.main);
      const openRoots = [...new Set(open.map((main) => main.replace(/\/[^/]+$/, "")))].sort();
      // A remote without a settings file of its own lists what this computer's settings name: the same folders, with
      // ~ meaning that machine's home.
      roots[machine ?? ""] = (own ?? this.settings).repoRoots ?? openRoots;
      if (machine) hosts[machine] = configs.get(machine)?.error ? { error: configs.get(machine).error } : { setup: String((own ?? this.settings).worktree.setup ?? "").trim() };
    }
    if (!same(hosts, shared("cc.hosts") ?? {})) setShared("cc.hosts", hosts);
    if (!force && same(roots, prev.roots)) return;
    // Set before as well as after, so the tick doesn't start a second scan while this one runs.
    this.scannedAt = Date.now();
    const list = [];
    const script = 'find "$@" -maxdepth 3 -name .git -type d -not -path "*/node_modules/*" 2>/dev/null | while read -r g; do d=${g%/.git}; printf "%s\\t%s\\n" "$d" "$(git -C "$d" remote -v 2>/dev/null | tr "\\n" " ")"; done';
    await Promise.all([null, ...remotes].map(async (machine) => {
      const info = await hostInfo(machine);
      if (!info) return;
      const dirs = (roots[machine ?? ""] ?? []).map((d) => d.replace(/^~(?=\/|$)/, info.home));
      if (!dirs.length) return;
      const r = await exec("sh", ["-c", script, "sh", ...dirs], { on: machine, timeout: 30_000 }).catch(() => null);
      for (const line of (r?.stdout ?? "").split("\n").filter(Boolean)) {
        const [root, ...found] = line.split("\t");
        list.push({ root, name: root.split("/").pop(), slugs: remotesOf(found.join(" ")).map((x) => x.slug), machine });
      }
    }));
    list.sort((a, b) => a.name.localeCompare(b.name) || String(a.machine).localeCompare(String(b.machine)));
    this.scannedAt = Date.now();
    if (!same([roots, list], [prev.roots, prev.list])) setShared("cc.repos", { ...(shared("cc.repos") ?? {}), roots, list });
  }

  render(cx) {
    if (this.loaded && !checking()) {
      this.syncRepos(cx);
      const asked = shared("cc.refresh") ?? 0, scan = shared("cc.repos.scan") ?? 0;
      if (asked > this.refreshed) { this.refreshed = asked; this.refresh(cx); }
      if (scan > this.scanAsked) { this.scanAsked = scan; cx.spawn(() => this.scanRepos(true)); }
    }
    return div().size_full().bg(theme().chrome);
  }
}
