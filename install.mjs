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
import { bindPicker, pickerKey, unbindPicker } from "./mods/cc-picker/keys.js";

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
// The picker mod's key is written last, once the mod is installed and its check passed. What that install took — the key
// it bound, and a fallback Herdr's picker was moved to — is recorded here, so an uninstall, or an update that fails,
// gives back only what this installer actually took.
const KEYS_STATE = join(app, "command-center-keys.json");
const PICKER_MOD = "cc-picker";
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
// The mods this repository installs, including the tab-row copy the install may make.
const MINE = new Set([...mods, TABS_COPY]);
const SWITCH_KEY = process.platform === "darwin" ? "cmd-shift-l" : "ctrl-shift-l";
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
  writeFileSync(file, JSON.stringify(keys, null, 2) + "\n");
}

// The picker mod's key: ⌘P on macOS, Ctrl+Shift+K on Windows and Linux. It takes Herdr's own Go to… key on macOS, so it
// is written only after cc-picker is installed by this installer and its check passed — a mod that didn't load must not
// hold a working shortcut. keys.js decides the rest; what it took is recorded in KEYS_STATE, and only that is ever
// given back.
function editPickerKey(add) {
  const file = join(app, "keys.json");
  if (!add && !existsSync(file)) return false;
  const keys = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  let state = {};
  try { state = JSON.parse(readFileSync(KEYS_STATE, "utf8")); } catch {}
  const owned = { key: state.key ?? null, picker: state.picker ?? null };
  // With nothing recorded there is nothing of ours to take back: a shortcut to a mod this installer didn't install may
  // be the person's own, and is left alone however it looks.
  if (!add && !owned.key && !owned.picker) return false;
  const result = add ? bindPicker(keys, { platform: process.platform, ...owned }) : unbindPicker(keys, owned);
  for (const line of result.said) console.log(`  keys: ${line}`);
  if (keys.global && !Object.keys(keys.global).length) delete keys.global;
  writeFileSync(file, JSON.stringify(keys, null, 2) + "\n");
  const { taken, fallback } = result;
  if (add && (taken || fallback)) writeFileSync(KEYS_STATE, JSON.stringify({ ...(taken ? { key: taken } : {}), ...(fallback ? { picker: fallback } : {}) }, null, 2) + "\n");
  else rmSync(KEYS_STATE, { force: true });
  return result.said.length > 0;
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

// Herdr watches mods/ while it runs, and a block whose mod is gone is a broken layout: an app that *starts* on one drops
// the whole window to `main` with an empty `errors` list. So a mod is never taken out of `mods/`: its files are published
// into the folder it already has — each one whole, beside itself and renamed over — and the folder is never absent, not
// even for the length of one rename. The entry file goes last, so a killed install leaves the main.js the app has beside
// the files it imports (a mod that is a mix of two versions at worst breaks a feature and is reported; a missing one
// costs the pane). Files the new version no longer has go after that, and a `.cc-tmp-<pid>` file is no mod file Herdr
// reads, so nothing of a half-finished write is ever loaded.
function filesUnder(dir, base = dir) {
  const found = new Map();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) for (const [relative, file] of filesUnder(path, base)) found.set(relative, file);
    else found.set(path.slice(base.length + 1), path);
  }
  return found;
}

function publishMod(from, target, { edits = {}, marker }) {
  const source = filesUnder(from);
  for (const relative of Object.keys(edits)) source.set(relative, null);
  for (const relative of [...source.keys()].sort((a, b) => Number(a === "main.js") - Number(b === "main.js"))) {
    const bytes = edits[relative] === undefined ? readFileSync(source.get(relative)) : Buffer.from(edits[relative]);
    const destination = join(target, relative);
    if (existsSync(destination) && readFileSync(destination).equals(bytes)) continue;
    mkdirSync(dirname(destination), { recursive: true });
    const staged = join(dirname(destination), `.${basename(destination)}.cc-tmp-${process.pid}`);
    try { writeFileSync(staged, bytes); renameSync(staged, destination); }
    catch (e) { rmSync(staged, { force: true }); throw e; }
  }
  // What this version no longer ships, and the folders that held it: after the entry file, which may not import them.
  const emptied = new Set();
  for (const relative of filesUnder(target).keys()) {
    if (source.has(relative) || relative === MARKER || relative.endsWith(`.cc-tmp-${process.pid}`)) continue;
    rmSync(join(target, relative), { force: true });
    emptied.add(dirname(relative));
  }
  for (const dir of [...emptied].sort((a, b) => b.length - a.length)) {
    if (dir === ".") continue;
    try { rmSync(join(target, dir)); } catch { /* still holds something */ }
  }
  if (!existsSync(join(target, MARKER)) || readFileSync(join(target, MARKER), "utf8") !== marker) writeFileSync(join(target, MARKER), marker);
}

// Herdr's sheet-tabs, from this app's own copy, with the window's buttons left to the Tasks button. Done on every
// install, so it follows the Herdr it was made from; null when sheet-tabs no longer reads the window where it did.
function copySheetTabs() {
  const from = join(app, "mods", "sheet-tabs"), target = join(app, "mods", TABS_COPY);
  const anchor = "w = window();";
  const main = existsSync(join(from, "main.js")) ? readFileSync(join(from, "main.js"), "utf8") : "";
  if (main.split(anchor).length !== 2) return null;
  mkdirSync(target, { recursive: true });
  publishMod(from, target, { edits: { "main.js": main.replace(anchor, "w = window() && { ...window(), buttons: false };") },
    marker: "Made from Herdr's sheet-tabs by herdr-plugins' install.mjs; replaced on every install.\n" });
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
  // Written in place, as a layout file may be a link to one kept somewhere else: a rename would replace the link with a
  // plain file and leave the file it pointed at stale. A read of a half-written one is a layout error the app reports,
  // and it keeps the last good layout.
  writeFileSync(join(app, "layouts", `${LAYOUT}.json`), JSON.stringify(layout, null, 2) + "\n");
}

checkLetters();

// Herdr's own `check` loads a mod and can say nothing of the window. `--check` asks it for every mod this repository
// installs and adds the one thing it cannot: whether the shown layout draws it, and what puts it back if not. Nothing is
// written, and nothing is installed. Herdr's binary is untouched; this is the repo-side answer to a check that has no
// window in it.
if (args.has("--check")) {
  let failed = false;
  for (const m of mods) {
    const folder = join(app, "mods", m);
    if (!existsSync(folder)) { failed = true; console.log(`  ${m}: not installed at ${folder}; node install.mjs puts it there`); continue; }
    try { herdr("check", folder); console.log(`  ${m}: ok`); }
    catch (e) { failed = true; console.log(`  ${m}: FAILED\n${(e.stderr || e.stdout || e.message).trim()}`); }
  }
  if (existsSync(join(app, "layouts", `${LAYOUT}.json`))) windowNote();
  else console.log(`  window: the ${LAYOUT} layout isn't installed; node install.mjs puts it and its mods there`);
  process.exit(failed ? 1 : 0);
}

if (args.has("--uninstall")) {
  for (const f of [`${LAYOUT}.json`, `${LAYOUT}.svg`]) rmSync(join(app, "layouts", f), { force: true });
  for (const m of [...mods, TABS_COPY]) if (existsSync(join(app, "mods", m, MARKER))) rmSync(join(app, "mods", m), { recursive: true });
  // Only a theme file we copied, still byte-for-byte ours: yours, and any you edited, stay.
  for (const t of themes) {
    const target = join(THEMES, t);
    if (existsSync(target) && readFileSync(target, "utf8") === readFileSync(join(here, "themes", t), "utf8")) rmSync(target, { force: true });
  }
  editPickerKey(false);
  editKeys(false);
  fixCursor(false);
  editPrograms(false);
  console.log(`Removed. Kept your settings (${SETTINGS}) and data (${join(app, "data")}); delete them by hand if you like.`);
  process.exit(0);
}

mkdirSync(join(app, "layouts"), { recursive: true });
mkdirSync(join(app, "mods"), { recursive: true });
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

const appMods = join(app, "mods");
const installed = new Set();
for (const m of mods) {
  const target = join(app, "mods", m);
  if (existsSync(target) && !existsSync(join(target, MARKER))) {
    console.log(`  ${m}: a folder of that name exists and isn't ours; skipped`);
    failed = true;
    continue;
  }
  mkdirSync(target, { recursive: true });
  publishMod(join(here, "mods", m), target, { marker: "Installed from herdr-plugins; replaced on every install.\n" });
  installed.add(m);
}
// The tab row's copy is published before the layout names it, and a mod this version no longer ships is removed only
// after the layout written here stops naming it: at no point does the installed layout want a mod that isn't there.
const tabs = CAPTIONS && !(existsSync(join(appMods, TABS_COPY)) && !existsSync(join(appMods, TABS_COPY, MARKER))) ? copySheetTabs() : null;
if (CAPTIONS && !tabs) console.log("  sheet-tabs: couldn't make a copy without the window's buttons, so Tasks comes after them");
writeLayout(tabs);
for (const m of existsSync(appMods) ? readdirSync(appMods) : []) {
  const target = join(appMods, m);
  if (m.startsWith("cc-") && !mods.includes(m) && m !== TABS_COPY && existsSync(join(target, MARKER))) {
    rmSync(target, { recursive: true, force: true });
    console.log(`  ${m}: removed (no longer shipped)`);
  }
}
if (!tabs && existsSync(join(appMods, TABS_COPY, MARKER))) rmSync(join(appMods, TABS_COPY), { recursive: true, force: true });
editKeys(true);
editPrograms(true);

const checked = new Set();
for (const m of tabs ? [...mods, tabs] : mods) {
  try {
    herdr("check", join(app, "mods", m));
    checked.add(m);
    console.log(`  ${m}: ok`);
  } catch (e) {
    failed = true;
    console.log(`  ${m}: FAILED\n${(e.stderr || e.stdout || e.message).trim()}`);
  }
}
// ⌘P is Herdr's own picker's key, and a mod that isn't here or doesn't load must not have it — not on a first install,
// and not after an update that replaced a copy which did load. Where an earlier install had the key, it goes back.
if (installed.has(PICKER_MOD) && checked.has(PICKER_MOD)) editPickerKey(true);
else if (mods.includes(PICKER_MOD)) {
  const undone = editPickerKey(false);
  console.log(`  keys: ${installed.has(PICKER_MOD) ? `${PICKER_MOD} didn't check` : `${PICKER_MOD} wasn't installed`}, so ${undone ? "its key goes back" : `${pickerKey(process.platform)} is left as it is`}`);
}

// Herdr shows one layout at a time and remembers it, so an install can be complete with no pane on screen. The window's
// own answer says which layout is shown and which mods failed to load; the layout file says which blocks show which
// mods, and that layout's saved clicks say which of them a click hid. A clone of the layout (`layout.clone`) has the
// same blocks under another name and the app switches to it, so the *name* is not the answer: a mod the shown layout
// draws is on screen whatever the layout is called. Without a running window, or an answer that isn't `status`'s shape,
// there is nothing to say; a failed install says nothing either, since it is not the one --switch would have used.

// The blocks of a layout that show one of `mine`, and whether each is drawn: a block is hidden when a click hid it or one
// of the nodes it sits in (`nodes` is that layout's saved clicks, and `hiddenBy` the id that did it). cc-tasks' tab-row
// button and its Tasks column are one mod, so a hidden column with the button still there is a pane that is gone.
function blocksOf(layout, mine, nodes = {}) {
  const seen = [];
  const walk = (node, hiddenBy) => {
    const hidden = hiddenBy ?? (nodes[node?.id]?.hidden === true ? String(node?.id ?? "") : null);
    const mod = node?.content?.mod;
    if (typeof mod === "string" && mine.has(mod)) seen.push({ id: String(node?.id ?? ""), mod, button: Boolean(node?.content?.props?.button), hiddenBy: hidden });
    for (const child of node?.children ?? []) walk(child, hidden);
  };
  walk(layout, null);
  return seen;
}

function layoutNamed(name, clicks = false) {
  const file = clicks ? join(app, "layouts", ".state", `${name}.json`) : join(app, "layouts", `${name}.json`);
  try { const read = JSON.parse(readFileSync(file, "utf8")); return clicks ? read?.nodes ?? {} : read; } catch { return clicks ? {} : null; }
}

function windowNote() {
  let status;
  try { status = JSON.parse(herdr("status")); } catch { return; }
  const shown = status?.layout, errors = status?.errors;
  if (typeof shown !== "string" || !(errors === undefined || Array.isArray(errors))) return;
  const ours = layoutNamed(LAYOUT), there = shown === LAYOUT ? ours : layoutNamed(shown);
  if (!ours || !there) return;
  // The mods this install puts on screen, as the installed layout puts them there.
  const home = [...new Set(blocksOf(ours, MINE).map((b) => b.mod))];
  if (!home.length) return;
  const blocks = blocksOf(there, MINE, layoutNamed(shown, true));
  for (const mod of home) {
    const own = blocks.filter((b) => b.mod === mod), panes = own.filter((b) => !b.button), drawn = panes.length ? panes : own;
    if (drawn.some((b) => !b.hiddenBy)) continue;
    if (!own.length)
      console.log(`  window: ${mod}: installed but not on screen — the window is on the ${shown} layout, which has no block for it; ${SWITCH_KEY} switches to ${LAYOUT}, or install with --switch`);
    else {
      const [block] = drawn;
      console.log(`  window: ${mod}: installed but not on screen — the ${block.hiddenBy} block is hidden in the ${shown} layout; herdr-app do layout.show '{"id":"${block.hiddenBy}"}' shows it`);
    }
  }
  for (const error of errors ?? []) {
    const [line] = String(error).split("\n");
    if (line.startsWith("mod cc-")) console.log(`  window: ${line.slice(4)}`);
  }
}

if (args.has("--switch") && !failed) herdr("do", "layout.switch", JSON.stringify({ name: LAYOUT }));
if (!failed) windowNote();
process.exit(failed ? 1 : 0);
