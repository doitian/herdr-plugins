#!/usr/bin/env node
// Copies the Command Center layout, its cc-* mods and its themes into the Herdr app's folder.
//   node install.mjs              install or update, then check each mod
//   node install.mjs --switch     also switch the window to the layout
//   node install.mjs --uninstall  remove the layout, the mods, the themes, the keys and the program entries

import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, settleSettings } from "./mods/cc-sync/settings.js";
import { APPS, checkLetters } from "./mods/cc-new-menu/apps.js";

const here = dirname(fileURLToPath(import.meta.url));
const app = process.env.HERDR_APP_HOME || join(homedir(), ".config", "herdr-app");
const LAYOUT = "command-center";
const MARKER = ".cc-managed";
const SETTINGS = join(app, "command-center.json");
const SETTINGS_BEFORE = `${SETTINGS}.before-command-center`;
const THEMES = join(app, "themes");
const PROGRAMS_STATE = join(app, "command-center-programs.json");
const KEY_SECTION = `layout:${LAYOUT}`;
// cmd is the Windows key on Windows, and Linux desktops keep most Super keys for themselves, so there the menu is on
// Alt+Shift+T, like Herdr's own Alt+1-9; Ctrl+Shift+T is Herdr's new tab. The toggle is Ctrl+Alt+T, AltGr+T on
// Windows; macOS toggles on Cmd+Alt+T and, as an extra, Cmd+Ctrl+T.
const MAC_KEYS = { tasks: ["cmd-alt-t", "cmd-ctrl-t"], menu: "cmd-shift-t" };
const PC_KEYS = { tasks: ["ctrl-alt-t"], menu: "alt-shift-t" };
const KEY = process.platform === "darwin" ? MAC_KEYS : PC_KEYS;
const OTHER_KEY = KEY === MAC_KEYS ? PC_KEYS : MAC_KEYS;
const bindings = (keys) => ({
  [KEY_SECTION]: Object.fromEntries(keys.tasks.map((key) => [key, "cc-tasks.toggle"])),
  global: { [keys.menu]: "mod.open:cc-new-menu" },
});
const KEYS = bindings(KEY), OTHER_KEYS = bindings(OTHER_KEY);
// The picker mod opens on ⌘P, which is Herdr's own Go to… key on macOS. On Windows ⌘ means the Windows key, and Win+P is
// the system's projection switcher; Ctrl+P is every shell's history. So there it is Ctrl+Shift+K, and Herdr's picker is
// left on whatever key it has. Where ⌘P is taken from Herdr's picker, the picker moves to ⌘⌥P first, so replacing the
// switcher never leaves you without one; a ⌘P bound to anything else is yours, stays, and the install says so.
const PICKER = "mod.open:cc-picker";
const HERDR_PICKER = "mod.open:picker";
const PICKER_KEY = process.platform === "darwin" ? "cmd-p" : "ctrl-shift-k";
const PICKER_ELSEWHERE = "cmd-alt-p";
// Windows and Linux first had the toggle on Alt+Shift+T and the menu on Alt+T.
const OLD_PC_KEYS = [
  [KEY_SECTION, "alt-shift-t", "cc-tasks.toggle"],
  ["global", "alt-t", "mod.open:cc-new-menu"],
];
// Where Herdr draws the window's buttons in the tab bar (not macOS), the tab row gets a copy of sheet-tabs without them
// and the Tasks button draws them after itself.
const CAPTIONS = process.platform !== "darwin";
const TABS_COPY = "cc-sheet-tabs";
const CAPTION_WIDTH = 16 + 3 * (process.platform === "win32" ? 28 : 22) + 2 * 8;
const args = new Set(process.argv.slice(2));

const mods = readdirSync(join(here, "mods")).filter((m) => m.startsWith("cc-"));
const themes = readdirSync(join(here, "themes")).filter((f) => f.endsWith(".json"));
const herdr = (...a) => execFileSync("herdr-app", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function editKeys(add) {
  const file = join(app, "keys.json");
  const keys = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  // Earlier versions used the app's toggle, which can't leave the zoom before hiding the column.
  const section = keys[KEY_SECTION];
  if (add && section?.["cmd-alt-t"] === "layout.toggle:tasks") section["cmd-alt-t"] = "cc-tasks.toggle";
  // Earlier versions bound their panels' keys globally, to a tab bar mod that is gone.
  for (const [key, action] of Object.entries(keys.global ?? {})) if (typeof action === "string" && action.startsWith("cc-tabs.")) delete keys.global[key];
  // The menu takes the toggle's Alt+Shift+T, so the earlier keys go before the new ones are bound.
  for (const [where, key, action] of OLD_PC_KEYS) {
    const bound = where === "global" ? keys.global : keys[where];
    if (bound?.[key] === action) delete bound[key];
  }
  // The other platform's keys, from an install that predates them: they do nothing here.
  for (const [section, wanted] of Object.entries(OTHER_KEYS)) bindKeys(keys, section, wanted, false);
  for (const [section, wanted] of Object.entries(KEYS)) bindKeys(keys, section, wanted, add);
  editPickerKey(keys, add);
  writeFileSync(file, JSON.stringify(keys, null, 2) + "\n");
}

// On macOS Herdr's picker moves to another key first, so it has one whatever ⌘P turns out to be, and then ⌘P is the
// picker mod's if it was Herdr's picker's or nobody's. Elsewhere Ctrl+Shift+K is the picker mod's and Herdr's picker is
// not touched. A key the other platform's install left behind is put back, and `--uninstall` undoes this one.
function editPickerKey(keys, add) {
  const global = (keys.global ??= {});
  const mac = process.platform === "darwin";
  if (add && mac) {
    if (global[PICKER_ELSEWHERE] === PICKER || global[PICKER_ELSEWHERE] === HERDR_PICKER) global[PICKER_ELSEWHERE] = HERDR_PICKER;
    else if (global[PICKER_ELSEWHERE]) console.log(`  key ${PICKER_ELSEWHERE} is already bound to ${global[PICKER_ELSEWHERE]}; left it, so Herdr's picker has only ${PICKER_KEY}`);
    else global[PICKER_ELSEWHERE] = HERDR_PICKER;
    if (!global[PICKER_KEY] || global[PICKER_KEY] === HERDR_PICKER) {
      global[PICKER_KEY] = PICKER;
      console.log(`  ${PICKER_KEY} opens cc-picker, Herdr's picker is on ${PICKER_ELSEWHERE}`);
    } else if (global[PICKER_KEY] !== PICKER) console.log(`  key ${PICKER_KEY} is already bound to ${global[PICKER_KEY]}; left it, so cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`);
  }
  if (add && !mac) {
    if (!global[PICKER_KEY] || global[PICKER_KEY] === PICKER) {
      global[PICKER_KEY] = PICKER;
      console.log(`  ${PICKER_KEY} opens cc-picker`);
    } else console.log(`  key ${PICKER_KEY} is already bound to ${global[PICKER_KEY]}; left it, so cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`);
  }
  // The keys the other platform's install writes do nothing here, so they go — one of ours, or one Herdr's picker was
  // moved to — while an install says nothing about the key this platform's Herdr's picker has.
  if (PICKER_KEY !== "cmd-p" && global["cmd-p"] === PICKER) global["cmd-p"] = HERDR_PICKER;
  if (PICKER_KEY !== "ctrl-shift-k" && global["ctrl-shift-k"] === PICKER) delete global["ctrl-shift-k"];
  if (PICKER_KEY !== "cmd-p" && global[PICKER_ELSEWHERE] === HERDR_PICKER) delete global[PICKER_ELSEWHERE];
  if (!add && global[PICKER_KEY] === PICKER) {
    if (mac) global[PICKER_KEY] = HERDR_PICKER;
    else delete global[PICKER_KEY];
  }
  if (!add && global[PICKER_ELSEWHERE] === HERDR_PICKER) delete global[PICKER_ELSEWHERE];
  if (!Object.keys(global).length) delete keys.global;
}

function bindKeys(keys, section, wanted, add) {
  const bound = section === "global" ? (keys.global ??= {}) : (keys[section] ??= {});
  for (const [key, action] of Object.entries(wanted)) {
    if (add) {
      if (bound[key] && bound[key] !== action) console.log(`  key ${key} is already bound to ${bound[key]}; left it, so ${action} has no key`);
      else bound[key] = action;
    } else if (bound[key] === action) delete bound[key];
  }
  if (!Object.keys(bound).length) delete keys[section];
}

// The layout is Herdr's own with a column added, so it starts with the choices made for Herdr's (Settings > Look).
function copyLookChoices() {
  const file = join(app, "settings.json");
  if (!existsSync(file)) return;
  const settings = JSON.parse(readFileSync(file, "utf8"));
  if (!settings.layouts?.main || settings.layouts[LAYOUT]) return;
  settings.layouts[LAYOUT] = { ...settings.layouts.main };
  writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
}

// The install edits the file the app reads. A link at the path itself is the owner's own arrangement (a dotfiles repo,
// say), so it is reported and never written through; the folder it is in may well be a link, which is fine.
const isLink = (file) => {
  try { return lstatSync(file).isSymbolicLink(); } catch { return false; }
};

// Two names for one directory entry: the settings file and its would-be copy, as a hard link or a case-only alias on a
// case-insensitive volume makes them.
const sameEntry = (one, other) => {
  try { const a = statSync(one), b = statSync(other); return a.dev === b.dev && a.ino === b.ino; } catch { return false; }
};

// A write that fails — a full disk, say — must not leave half a settings file, or tokens in a backup at the mode it
// used to have. So it goes to a new private file beside it, and only a complete one is renamed over the file; a failure
// takes the temporary with it.
function writePrivate(file, text) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    rmSync(temp, { force: true });
    writeFileSync(temp, text, { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
  } catch (e) {
    rmSync(temp, { force: true });
    throw e;
  }
}

// The settings file follows this version's options: one it gained is added with its default, and one it no longer has
// is taken out, so a new option appears without editing the file. It holds API tokens, so only you can read it, and a
// file that has to lose an option is kept beside it first. A file that doesn't parse is left alone, rather than losing
// its tokens. False when it couldn't be written, which fails the install.
function settleFile() {
  if (isLink(SETTINGS)) { console.log(`  settings: ${SETTINGS} is a link; left it as it is`); return false; }
  if (!existsSync(SETTINGS)) {
    try { writePrivate(SETTINGS, JSON.stringify(DEFAULTS, null, 2) + "\n"); console.log(`  wrote default settings to ${SETTINGS}`); return true; }
    catch (e) { console.log(`  settings: couldn't write ${SETTINGS} (${e?.code ?? "error"})`); return false; }
  }
  const before = readFileSync(SETTINGS, "utf8");
  let current;
  // The exception isn't printed: Node can quote the file's text around the error, tokens included.
  try { current = JSON.parse(before); } catch { console.log(`  settings: ${SETTINGS} doesn't parse; left it as it is`); return true; }
  if (!current || typeof current !== "object" || Array.isArray(current)) { console.log(`  settings: ${SETTINGS} isn't a settings object; left it as it is`); return true; }
  const { settings, added, removed } = settleSettings(current);
  // cc-sync watches this folder, so a file that is already current is not written, nor its timestamp touched.
  if (!added.length && !removed.length) return true;
  // The copy is ours to write, so a link there is refused rather than followed or replaced, and so is a name that is the
  // settings file itself: either would lose what the copy is for.
  if (removed.length) {
    if (isLink(SETTINGS_BEFORE)) { console.log(`  settings: ${SETTINGS_BEFORE} is a link; left both as they are`); return false; }
    if (sameEntry(SETTINGS, SETTINGS_BEFORE)) { console.log(`  settings: ${SETTINGS_BEFORE} is the same file as ${SETTINGS}; left both as they are`); return false; }
  }
  const writes = removed.length
    ? [[SETTINGS_BEFORE, before], [SETTINGS, JSON.stringify(settings, null, 2) + "\n"]]
    : [[SETTINGS, JSON.stringify(settings, null, 2) + "\n"]];
  for (const [file, text] of writes) {
    try { writePrivate(file, text); }
    catch (e) { console.log(`  settings: couldn't write ${file} (${e?.code ?? "error"}); left it as it is`); return false; }
  }
  const said = [];
  if (added.length) said.push(`added ${added.join(", ")}`);
  if (removed.length) said.push(`removed ${removed.join(", ")}`);
  console.log(`  settings: ${said.join("; ")}${removed.length ? `; the file before kept as ${basename(SETTINGS_BEFORE)}` : ""}`);
  return true;
}

// Herdr starts Cursor as `agent`. The grok-build cask installs that name too, as another name for Grok, and then
// Cursor shows as installed and starts Grok. Where `agent` is Grok, Cursor is pointed at its own `cursor-agent` in
// programs.json, so it counts as installed only when it is. An entry you wrote for Cursor yourself is left alone, as
// is a programs.json that doesn't parse; --uninstall takes the entry out again.
const CURSOR_RUN = ["cursor-agent"];
function fixCursor(add) {
  const file = join(app, "programs.json");
  let table = {};
  try { if (existsSync(file)) table = JSON.parse(readFileSync(file, "utf8")); } catch { return; }
  const run = table.programs?.cursor?.run;
  if (add) {
    const real = (name) => {
      try {
        const found = process.platform === "win32"
          ? execFileSync("where.exe", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n")[0].trim()
          : execFileSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).trim();
        return realpathSync(found);
      } catch { return null; }
    };
    if (run || !real("agent") || real("agent") !== real("grok")) return;
    table.programs = { ...table.programs, cursor: { ...table.programs?.cursor, run: CURSOR_RUN } };
    console.log("  programs.json: Cursor runs cursor-agent, since `agent` here is Grok");
  } else {
    if (JSON.stringify(run) !== JSON.stringify(CURSOR_RUN)) return;
    delete table.programs.cursor.run;
    if (!Object.keys(table.programs.cursor).length) delete table.programs.cursor;
    if (!Object.keys(table.programs).length) delete table.programs;
    if (!Object.keys(table).length) return rmSync(file, { force: true });
  }
  writeFileSync(file, JSON.stringify(table, null, 2) + "\n");
}

// Herdr's new-tab menu and this layout's own list every programs.json entry with a `run`. The apps in apps.js all
// get one: knownAgents() asks each host's own shell (PowerShell on Windows, the login shell on Unix), so a menu
// offers only what the space's host has installed, a remote space's apps included. What we wrote is kept in
// PROGRAMS_STATE: a later install can update it, and --uninstall take it back, while an entry you wrote yourself is
// never touched.
function editPrograms(add) {
  const file = join(app, "programs.json");
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  let table;
  try { table = before === null ? {} : JSON.parse(before); } catch { return; }
  let state = { apps: [], programs: {} };
  try { state = { apps: [], programs: {}, ...JSON.parse(readFileSync(PROGRAMS_STATE, "utf8")) }; } catch {}
  const wrote = state.programs ?? {}, programs = { ...table.programs }, kept = { ...wrote };
  // What an earlier version wrote for an app we no longer list goes too.
  for (const key of new Set([...Object.keys(APPS), ...Object.keys(wrote)])) {
    const app = APPS[key], current = programs[key], ours = key in wrote && same(current, wrote[key]);
    if (add && app) {
      if (current && !ours) { delete kept[key]; continue; }
      const entry = programEntry(app);
      if (!same(current, entry)) { programs[key] = entry; console.log(`  programs.json: ${entry.name ?? key}, in the new tab menu`); }
      kept[key] = entry;
    } else if (ours) {
      delete programs[key];
      delete kept[key];
      if (add) console.log(`  programs.json: ${key} removed, no longer an app`);
    } else {
      delete kept[key];
    }
  }
  table.programs = programs;
  if (!Object.keys(programs).length) delete table.programs;
  const text = Object.keys(table).length ? JSON.stringify(table, null, 2) + "\n" : null;
  if (text === null) { if (before !== null) rmSync(file, { force: true }); }
  else if (text !== before) writeFileSync(file, text);
  // cc-start reads `apps` to keep what starts work on a task off its agent list; `programs` is what we may remove.
  if (add) writeFileSync(PROGRAMS_STATE, JSON.stringify({ apps: Object.keys(APPS), programs: kept }, null, 2) + "\n");
  else rmSync(PROGRAMS_STATE, { force: true });
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const programEntry = (app) => Object.assign({}, ...["name", "icon", "tint", "tile", "color"].filter((k) => app[k] !== undefined).map((k) => ({ [k]: app[k] })), { run: app.run });

const findNode = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((found, c) => found ?? findNode(c, id), null);

// Herdr's sheet-tabs, from this app's own copy, with the window's buttons left to the Tasks button. Done on every
// install, so it follows the Herdr it was made from; null when sheet-tabs no longer reads the window where it did.
function copySheetTabs() {
  const from = join(app, "mods", "sheet-tabs"), target = join(app, "mods", TABS_COPY);
  const anchor = "w = window();";
  const main = existsSync(join(from, "main.js")) ? readFileSync(join(from, "main.js"), "utf8") : "";
  if (main.split(anchor).length !== 2) return null;
  rmSync(target, { recursive: true, force: true });
  cpSync(from, target, { recursive: true });
  writeFileSync(join(target, "main.js"), main.replace(anchor, "w = window() && { ...window(), buttons: false };"));
  writeFileSync(join(target, MARKER), "Made from Herdr's sheet-tabs by herdr-plugins' install.mjs; replaced on every install.\n");
  return TABS_COPY;
}

function writeLayout(tabs) {
  const layout = JSON.parse(readFileSync(join(here, "layouts", `${LAYOUT}.json`), "utf8"));
  const bar = findNode(layout, "tabs"), button = findNode(layout, "tasks-button");
  if (tabs && bar?.content?.mod === "sheet-tabs" && button?.content) {
    bar.content.mod = tabs;
    button.content.props = { ...button.content.props, captions: true };
    button.size = { px: button.size.px + CAPTION_WIDTH };
  }
  writeFileSync(join(app, "layouts", `${LAYOUT}.json`), JSON.stringify(layout, null, 2) + "\n");
}

checkLetters();

if (args.has("--uninstall")) {
  for (const f of [`${LAYOUT}.json`, `${LAYOUT}.svg`]) rmSync(join(app, "layouts", f), { force: true });
  for (const m of [...mods, TABS_COPY]) if (existsSync(join(app, "mods", m, MARKER))) rmSync(join(app, "mods", m), { recursive: true });
  // Only a theme file we copied, still byte-for-byte ours: yours, and any you edited, stay.
  for (const t of themes) {
    const target = join(THEMES, t);
    if (existsSync(target) && readFileSync(target, "utf8") === readFileSync(join(here, "themes", t), "utf8")) rmSync(target, { force: true });
  }
  editKeys(false);
  fixCursor(false);
  editPrograms(false);
  console.log(`Removed. Kept your settings (${SETTINGS}) and data (${join(app, "data")}); delete them by hand if you like.`);
  process.exit(0);
}

mkdirSync(join(app, "layouts"), { recursive: true });
cpSync(join(here, "layouts", `${LAYOUT}.svg`), join(app, "layouts", `${LAYOUT}.svg`));
mkdirSync(THEMES, { recursive: true });
for (const t of themes) {
  const target = join(THEMES, t), mine = readFileSync(join(here, "themes", t), "utf8");
  if (existsSync(target) && readFileSync(target, "utf8") !== mine) {
    copyFileSync(target, `${target}.before-command-center`);
    console.log(`  theme ${t}: replaced; yours kept as ${t}.before-command-center`);
  }
  cpSync(join(here, "themes", t), target);
}
console.log(`  ${themes.length} theme${themes.length === 1 ? "" : "s"}: ${themes.join(", ")}`);

let failed = !settleFile();
copyLookChoices();
fixCursor(true);

// A mod we used to ship stays behind after an update; its marker says it's ours to remove.
const appMods = join(app, "mods");
for (const m of existsSync(appMods) ? readdirSync(appMods) : []) {
  const target = join(appMods, m);
  if (m.startsWith("cc-") && !mods.includes(m) && m !== TABS_COPY && existsSync(join(target, MARKER))) {
    rmSync(target, { recursive: true, force: true });
    console.log(`  ${m}: removed (no longer shipped)`);
  }
}
for (const m of mods) {
  const target = join(app, "mods", m);
  if (existsSync(target) && !existsSync(join(target, MARKER))) {
    console.log(`  ${m}: a folder of that name exists and isn't ours; skipped`);
    failed = true;
    continue;
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(join(here, "mods", m), target, { recursive: true });
  writeFileSync(join(target, MARKER), "Installed from herdr-plugins; replaced on every install.\n");
}
const tabs = CAPTIONS && !(existsSync(join(appMods, TABS_COPY)) && !existsSync(join(appMods, TABS_COPY, MARKER))) ? copySheetTabs() : null;
if (CAPTIONS && !tabs) console.log("  sheet-tabs: couldn't make a copy without the window's buttons, so Tasks comes after them");
if (!tabs && existsSync(join(appMods, TABS_COPY, MARKER))) rmSync(join(appMods, TABS_COPY), { recursive: true, force: true });
writeLayout(tabs);
editKeys(true);
editPrograms(true);

for (const m of tabs ? [...mods, tabs] : mods) {
  try {
    herdr("check", join(app, "mods", m));
    console.log(`  ${m}: ok`);
  } catch (e) {
    failed = true;
    console.log(`  ${m}: FAILED\n${(e.stderr || e.stdout || e.message).trim()}`);
  }
}

if (args.has("--switch") && !failed) herdr("do", "layout.switch", JSON.stringify({ name: LAYOUT }));
process.exit(failed ? 1 : 0);
