#!/usr/bin/env node
// Opens Command Center in its own Herdr window filled with scripts/preview/demo.json, saves .preview/preview.png (the
// task list) and .preview/details.png (a task's details), then closes the window and deletes everything it made.
// The screenshots stay out of git: README shows them from the assets of the `preview` release, which --upload
// replaces.
//
// The window has its own app home, HOME and herdr-core, so it never sees or changes your spaces, logins, caches
// or agents. Settings "demo": true stops all fetching: no gh, no Claude runs. Modeled on Bettr's scripts/preview.py.
//   node scripts/preview.mjs           make both screenshots
//   node scripts/preview.mjs --keep    leave the window open (Ctrl-C to clean up)
//   node scripts/preview.mjs --upload  then upload both to the `preview` release with gh

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "../mods/cc-sync/settings.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEMO = JSON.parse(readFileSync(join(ROOT, "scripts/preview/demo.json"), "utf8"));
const FAKE_AGENT = join(ROOT, "scripts/preview/fake-agent.mjs");
const OUT = join(ROOT, ".preview");
const RELEASE = { repo: "doitian/herdr-plugins", tag: "preview" };
const keep = process.argv.includes("--keep"), upload = process.argv.includes("--upload");
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const tool = (name) => realpathSync(execFileSync("/usr/bin/which", [name], { encoding: "utf8" }).trim());

const herdrApp = tool("herdr-app"), hc = tool("hc");
// A short folder: macOS limits a socket path to about 100 characters.
const base = realpathSync(mkdtempSync("/tmp/cc-"));
// The app home sits in the fake HOME, where it normally lives: Herdr lets mods read files only inside HOME.
const home = join(base, "home"), app = join(home, ".config/herdr-app");
// A clean environment: a fake HOME (no logins, ssh hosts or shell config of yours) and this window's app home.
const env = { PATH: `${home}/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, SHELL: "/bin/zsh",
  TERM: "xterm-256color", LANG: "en_US.UTF-8", HERDR_APP_HOME: app };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
const herdr = (command, args = {}) => JSON.parse(run(herdrApp, ["do", command, JSON.stringify(args)]) || "{}");
const write = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2)); };
const git = (cwd, ...args) => run("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "init.defaultBranch=main", ...args], { cwd });

let window = null;

function prepare() {
  mkdirSync(app, { recursive: true });
  execFileSync(process.execPath, [join(ROOT, "install.mjs")], { env: { ...process.env, HERDR_APP_HOME: app }, stdio: "ignore" });
  write(join(app, "command-center.json"), { ...DEFAULTS, ...DEMO.settings });
  write(join(app, "command-center-demo.json"), { shared: DEMO.shared });
  const version = run(herdrApp, ["--version"]).trim().split(/\s+/).pop();
  write(join(app, "settings.json"), { core: hc, telemetry: false, sounds: { enabled: false }, appearance: "light" });
  write(join(app, "window.json"), { state: "windowed", bounds: [40, 40, DEMO.window.width, DEMO.window.height] });
  write(join(app, "shared.json"), { layout: "command-center", "frame.welcomed": "finished" });
  write(join(app, "update-notes.json"), { last_run: version, presented: [version] });
  write(join(home, ".zshrc"), "PROMPT='%~ %# '\n");
  mkdirSync(join(home, ".local/bin"), { recursive: true });
  for (const name of ["herdr-core", "hc"]) symlinkSync(hc, join(home, ".local/bin", name));
}

// One git repo per space on its branch, with a GitHub remote so its PR is found; a tab on another branch gets a
// worktree beside it, and a tab with `git` gets uncommitted files or commits to stand apart from its upstream.
// Returns each tab's folder.
function repos() {
  const folders = {};
  for (const space of DEMO.spaces) {
    const dir = join(home, "code", space.name);
    mkdirSync(dir, { recursive: true });
    write(join(dir, "README.md"), `# ${space.name}\n`);
    git(dir, "init", "-q");
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "Initial commit");
    git(dir, "remote", "add", "origin", `git@github.com:acme/${space.name}.git`);
    if (space.branch !== "main") git(dir, "checkout", "-qb", space.branch);
    for (const [key, s] of Object.entries(DEMO.summaries[space.name] ?? {})) {
      const { updatedAgo, notes, ...summary } = s;
      write(join(dir, ".agents/tasks/.summary", `${key}.json`), { ...summary, updatedAt: Date.now() - updatedAgo * 1000 });
      write(join(dir, ".agents/tasks", `${key}.md`), `# ${key}: ${s.title}\n\n${(notes ?? []).map((n) => `- ${n}\n`).join("")}`);
    }
    for (const tab of space.tabs) {
      const wt = tab.branch ? join(home, "code", `${space.name}-${tab.branch}`) : dir;
      if (tab.branch) git(dir, "worktree", "add", "-q", "-b", tab.branch, wt);
      folders[`${space.name}/${tab.name}`] = wt;
      if (tab.git) stand(wt, tab.branch ?? space.branch, tab.git);
    }
  }
  return folders;
}

// A checkout a prompt would mark: an upstream it is `behind` commits it hasn't got, `ahead` commits of its own, and
// `changed` files it hasn't committed.
function stand(dir, branch, { changed = 0, ahead = 0, behind = 0 }) {
  if (branch !== "main") {
    if (behind) {
      git(dir, "checkout", "-q", "-b", "upstream-work");
      for (let i = 1; i <= behind; i++) git(dir, "commit", "-q", "--allow-empty", "-m", `Upstream ${i}`);
    }
    git(dir, "update-ref", `refs/remotes/origin/${branch}`, "HEAD");
    if (behind) {
      git(dir, "checkout", "-q", branch);
      git(dir, "branch", "-q", "-D", "upstream-work");
    }
    git(dir, "branch", `--set-upstream-to=origin/${branch}`);
  }
  for (let i = 1; i <= ahead; i++) git(dir, "commit", "-q", "--allow-empty", "-m", `Work ${i}`);
  for (let i = 1; i <= changed; i++) write(join(dir, "src", `note-${i}.md`), `- one more thing, ${i}\n`);
}

function start() {
  const log = openSync(join(base, "app.log"), "a");
  window = spawn(herdrApp, [], { env, stdio: ["ignore", log, log], detached: true });
  for (let i = 0; i < 60; i++) {
    try { run(herdrApp, ["status"]); return; } catch { sleep(500); }
  }
  throw new Error(`the preview window did not start; see ${join(base, "app.log")}`);
}

// Herdr's toasts (an agent finished) would cover the panels: in this window, close each one at once.
function muteToasts() {
  write(join(app, "mods/toast/main.js"), 'import { View, div } from "gpui-kit";\nimport { closeOverlay, props } from "herdr";\n\n'
    + "export default class Toast extends View {\n  init() { closeOverlay(props()?.overlay); }\n  render() { return div(); }\n}\n");
}

function fill(folders) {
  let focus = null;
  for (const space of DEMO.spaces) {
    let spaceId = null;
    for (const tab of space.tabs) {
      const folder = folders[`${space.name}/${tab.name}`];
      const p = tab.panes[0];
      const argv = p.argv ?? [process.execPath, FAKE_AGENT, join(ROOT, "scripts/preview/screens", p.screen), p.app, p.status, p.title ?? ""];
      const made = spaceId === null
        ? herdr("space.new", { name: space.name, folder, tab: tab.name, argv })
        : herdr("tab.new", { name: tab.name, space: spaceId, folder, argv });
      spaceId ??= made.space;
      if (p.focus) focus = made.terminal;
    }
  }
  return focus;
}

function shot(file) {
  mkdirSync(dirname(file), { recursive: true });
  run(herdrApp, ["shot", file]);
  execFileSync("/usr/bin/sips", ["-Z", String(DEMO.window.width), file, "--out", file], { stdio: "ignore" });
  console.log(`saved ${file.replace(`${ROOT}/`, "")}`);
}

function stop() {
  try { run(herdrApp, ["do", "app.quit"]); } catch { /* already gone */ }
  sleep(1500);
  try { process.kill(-window.pid); } catch { /* already gone */ }
  try { run(hc, ["server", "stop"]); } catch { /* not running */ }
  rmSync(base, { recursive: true, force: true });
}

// Release assets keep their URL when replaced, so README needs no change after a new screenshot.
function publish() {
  const gh = (...args) => execFileSync("gh", [...args, "-R", RELEASE.repo], { stdio: ["ignore", "pipe", "inherit"] });
  try { gh("release", "view", RELEASE.tag); } catch {
    gh("release", "create", RELEASE.tag, "--prerelease", "--title", "Screenshots", "--notes", "README's screenshots, made by `node scripts/preview.mjs --upload`.");
  }
  gh("release", "upload", RELEASE.tag, join(OUT, "preview.png"), join(OUT, "details.png"), "--clobber");
  console.log(`uploaded to https://github.com/${RELEASE.repo}/releases/tag/${RELEASE.tag}`);
}

process.on("SIGINT", () => { stop(); process.exit(130); });
try {
  prepare();
  const folders = repos();
  start();
  muteToasts();
  const focus = fill(folders);
  if (focus) herdr("pane.focus", { terminal: focus });
  sleep(5000); // cc-sync loads the demo data and finds each terminal's repo
  shot(join(OUT, "preview.png"));
  // The details view is asked for more than once: a render can come before Herdr has a focused pane or cc-sync has
  // found the repos, and it shows a task only from the render after that; its notes and summary are read from there.
  for (let i = 0; i < 4; i++) { herdr("cc-tasks.details"); sleep(1500); }
  sleep(2000);
  shot(join(OUT, "details.png"));
  if (upload) publish();
  if (keep) { console.log("The window stays open; press Ctrl-C to close it and clean up."); setInterval(() => {}, 1 << 30); }
  else stop();
} catch (e) {
  console.error(String(e?.stderr || e?.message || e));
  stop();
  process.exit(1);
}
