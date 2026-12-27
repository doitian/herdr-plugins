// Open folder: a folder picker for the machine the focused terminal is on. The current folder is shown before a text
// box; typing narrows the subfolders, Enter descends into a match, Ctrl+Enter opens it, and Backspace on an empty box
// goes to its parent. Opening a folder focuses the space already there or makes a new shell space on that machine.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, VirtualListScrollHandle, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, run, exec, hc, home, appHome, readTextFile, theme, props, closeOverlay, notify, writeTextFile, checking, machines, shared, setShared, window as appWindow, settings as appSettings } from "herdr";
import { DEFAULT_START, FOLDER_READ_FAILED, LIST_JS, LIST_SH, displayPath, groupMachines, isWindowsPath, joinFolder, openFolderAction, parseNodeList, parsePsList, parseShList, powershellListCommand, readDirsInProcess, startFromText, targetMachine, unreachableAnswers, windowsFromUname } from "./folders.js";
import { Picker } from "./picker.js";
import { guarded } from "./errors.js";
import * as fs from "fs/promises";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-folders", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const DIRS_JS = 'const p=require("path"),o=require("os"),h=o.homedir();process.stdout.write(JSON.stringify({home:h,appHome:process.env.HERDR_APP_HOME||p.join(h,".config","herdr-app"),platform:process.platform}))';
const DIRS_SH = 'printf "%s\\n%s\\n%s" "$HOME" "${HERDR_APP_HOME:-$HOME/.config/herdr-app}" "$(uname -s 2>/dev/null)"';
const DIRS_PS = "[Console]::Write($HOME + \"`n\" + $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config/herdr-app' }))";
const BACKSPACE_ACTION = "cc-folders_backspace";
const OPEN_ACTION = "cc-folders_open";
const BOOKMARK_ACTION = "cc-folders_bookmark";
const LIST_ID = "cc-folders-list";
const ROW_HEIGHT = 32;
const VISIBLE_ROWS = 10;

const bookmarkKey = (machine) => `cc.folders.bookmarks:${machine ?? ""}`;
const readBookmarks = (machine) => shared(bookmarkKey(machine)) ?? [];
const saveBookmarks = (machine, paths) => setShared(bookmarkKey(machine), paths);

// The home and app folder of `machine` (this computer's for null) and whether it runs Windows, or null when it
// didn't answer.
async function hostDirs(machine) {
  if (!machine) {
    const platform = appWindow()?.platform, localHome = home();
    const windows = platform ? platform === "windows" && !appSettings()?.wsl : isWindowsPath(localHome);
    return { home: localHome, appHome: appHome(), windows };
  }
  const ask = async (program, args) => {
    const r = await exec(program, args, { on: machine, timeout: 20_000 }).catch(() => null);
    return r?.code === 0 ? r.stdout : "";
  };
  const lines = (text) => String(text ?? "").trim().split(/\r?\n/);
  let info = null;
  try {
    const parsed = JSON.parse(String(await ask("node", ["-e", DIRS_JS])).trim());
    if (parsed && typeof parsed.home === "string" && parsed.home && typeof parsed.appHome === "string" && parsed.appHome) {
      info = { home: parsed.home, appHome: parsed.appHome, windows: parsed.platform === "win32" };
    }
  } catch { /* fall back to sh and PowerShell */ }
  if (info) return info;
  const sh = lines(await ask("sh", ["-c", DIRS_SH]));
  if (sh.length >= 2 && sh[0] && sh[1]) {
    return { home: sh[0].trim(), appHome: sh[1].trim(), windows: windowsFromUname(sh[2]) };
  }
  const ps = lines(await ask("powershell.exe", ["-NoProfile", "-Command", DIRS_PS]));
  if (ps.length >= 2 && ps[0] && ps[1]) return { home: ps[0].trim(), appHome: ps[1].trim(), windows: true };
  return null;
}

// Machines herdr-core reports from `hc machine ls`, including ones Herdr has no layout for yet, refreshed on demand.
let coreMachines = [];
async function refreshCoreMachines() {
  try {
    const result = await hc(["machine", "ls", "--json"]);
    if (result?.code === 0) {
      const list = JSON.parse(result.stdout).machines;
      if (Array.isArray(list)) coreMachines = list;
    }
  } catch { /* keep the last known list */ }
  return coreMachines;
}

function machineGroups() {
  return groupMachines(machines(), coreMachines);
}

// Switching machines starts from this computer's folders.start (by default the target's ~/codebase), not the target's
// own command-center.json.
async function switchStartOn() {
  try {
    const own = startFromText(await readTextFile(joinFolder(appHome(), "command-center.json")));
    if (own !== null) return own;
  } catch { /* fall back to the default */ }
  return DEFAULT_START;
}

// The folder picker's start setting from this computer's file, or from `machine`'s own command-center.json when it
// has one; the default `$HOME/codebase` stands when neither can be read.
async function startOn(machine, info) {
  if (machine) {
    try {
      const own = startFromText(await readTextFile(joinFolder(info.appHome, "command-center.json"), { on: machine }));
      if (own !== null) return own;
    } catch { /* fall back to this computer's setting */ }
  }
  try {
    const path = machine ? joinFolder(appHome(), "command-center.json") : joinFolder(info.appHome, "command-center.json");
    const own = startFromText(await readTextFile(path));
    if (own !== null) return own;
  } catch { /* fall back to the default */ }
  return DEFAULT_START;
}

// Prefer the last backend that answered on this machine. A real filesystem error isn't a reason to try other shells.
const folderBackends = [
  ["node", (folder, mode) => ["-e", LIST_JS, folder, mode], parseNodeList],
  ["sh", (folder, mode) => ["-c", LIST_SH, "sh", folder, mode], parseShList],
  ["powershell.exe", (folder, mode) => ["-NoProfile", "-Command", powershellListCommand(folder, mode === "resolve")], parsePsList],
];
const preferredBackend = new Map();

async function listDirs(machine, folder, resolveOnly = false) {
  const on = machine ?? null;
  if (on === null) {
    const fast = await readDirsInProcess(fs.readdir, folder, resolveOnly);
    if (fast) return fast;
  }
  const preferred = preferredBackend.get(on);
  const order = preferred ? [preferred, ...folderBackends.filter((backend) => backend !== preferred)] : folderBackends;
  const answers = [];
  const mode = resolveOnly ? "resolve" : "list";
  for (const backend of order) {
    const [program, args, parse] = backend;
    const answer = await exec(program, args(folder, mode), { on, timeout: 20_000 }).catch((error) => ({ error }));
    if (!answer.error && answer.code === 0) {
      const result = parse(answer.stdout);
      if (result) {
        preferredBackend.set(on, backend);
        return result;
      }
    }
    if (!answer.error && answer.code === FOLDER_READ_FAILED) {
      preferredBackend.set(on, backend);
      throw new Error(String(answer.stderr || "Couldn't read this folder").trim().split("\n")[0]);
    }
    answers.push(answer);
  }
  const why = answers.flatMap((answer) => [answer.error?.message, answer.stderr])
    .map((line) => String(line ?? "").trim()).find(Boolean) || "Couldn't read this folder";
  const error = new Error(why.split("\n")[0]);
  error.unreachable = unreachableAnswers(answers);
  throw error;
}

export default class Folders extends View {
  init(_props, cx) {
    this.backspaceAt = 0;
    this.openAt = 0;
    this.scroll = VirtualListScrollHandle.new();
    this.inputFocused = true;
    this.input = InputState.new({ placeholder: "Search folders, e.g. foo/bar" });
    this.picker = new Picker({
      machine: targetMachine(spaces(), focused()),
      home: home(),
      hostDirs,
      startOn,
      switchStartOn,
      listDirs,
      pause: (ms) => cx.sleep(ms),
      readBookmarks,
      saveBookmarks,
      machineGroups: () => machineGroups(),
      refreshMachines: refreshCoreMachines,
      notify: (note) => notify(note),
      open: async (folder, machine, spelling, current) => {
        const action = await openFolderAction(spaces(), panes(), hc, folder, machine, spelling, current);
        if (!action || !current()) return;
        this.close();
        run(...action);
      },
      focus: () => this.input.focus(),
      scrollTop: (index = 0) => this.scroll.scroll_to_item(index, index ? "center" : "top"),
      setInput: (value) => this.input.set_value(value),
      changed: () => cx.notify(),
    });
    this.input.on("change", (_e, cx) => {
      this.track(cx, this.picker.change(this.input.value()));
    });
    // Off macOS the input reports Ctrl+Enter as a submit of its own, with `secondary` set, beside the key binding
    // and the key handler. Taken as a plain Enter it would go into the chosen folder and cancel the open.
    this.input.on("submit", (e, cx) => {
      if (e?.secondary) this.openOnce(cx);
      else if (Date.now() - this.openAt >= 100) this.track(cx, this.picker.submit(this.input.value()));
    });
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.input.focus();
    if (!checking()) {
      try {
        cx.bind_keys([
          { keystroke: "backspace", action: BACKSPACE_ACTION, context: "cc-folders-empty && Input" },
          { keystroke: "backspace", action: BACKSPACE_ACTION, context: "cc-folders-empty && input-state" },
          { keystroke: "backspace", action: BACKSPACE_ACTION, context: "cc-folders-empty" },
          ...[["ctrl-enter", OPEN_ACTION], ["ctrl-b", BOOKMARK_ACTION]].flatMap(([keystroke, action]) =>
            ["(cc-folders || cc-folders-empty) && Input", "(cc-folders || cc-folders-empty) && input-state", "cc-folders || cc-folders-empty"]
              .map((context) => ({ keystroke, action, context }))),
        ]);
      } catch { /* the root key handler still covers these shortcuts */ }
      cx.timer.after(100, () => { if (!this.picker.closed) this.input.focus(); });
      spawn(cx, async () => { await refreshCoreMachines(); });
      spawn(cx, async () => { await this.picker.start(); });
    }
  }

  track(cx, task) {
    if (!task) return;
    spawn(cx, async () => { await task; });
  }

  close() {
    this.picker.close();
    closeOverlay(props().overlay);
  }

  display() {
    const p = this.picker;
    if (p.switching) return `${p.switching}: \u2026`;
    const path = p.folder ? displayPath(p.folder, p.home) : "\u2026";
    return p.machine ? `${p.machine}: ${path}` : path;
  }

  forwardBackspace(cx) {
    const win = typeof window !== "undefined" ? window : globalThis.window;
    if (win && typeof win.dispatch_action === "function") {
      win.dispatch_action("input::Backspace");
      return;
    }
    const value = this.input.value();
    const range = this.input.selected_range();
    const start = Math.max(0, Math.min(range.start, range.end, value.length));
    const end = Math.max(0, Math.min(Math.max(range.start, range.end), value.length));
    let next, cursor;
    if (start !== end) {
      next = value.slice(0, start) + value.slice(end);
      cursor = start;
    } else if (start > 0) {
      const last = Array.from(value.slice(0, start)).at(-1) ?? "";
      cursor = start - last.length;
      next = value.slice(0, cursor) + value.slice(start);
    } else return;
    this.input.set_value(next);
    this.input.set_selected_range({ start: cursor, end: cursor });
    this.track(cx, this.picker.change(next));
  }

  onBackspace(cx) {
    this.backspaceAt = Date.now();
    const action = this.picker.backspace(this.input.value());
    if (!action) return;
    if (action.kind === "parent") this.track(cx, action.task);
    else if (action.kind === "native") this.forwardBackspace(cx);
  }

  openOnce(cx) {
    if (Date.now() - this.openAt < 100) return;
    this.openAt = Date.now();
    this.track(cx, this.picker.submit(this.input.value(), true));
  }

  openSelection(cx) {
    cx.stop_propagation();
    this.openOnce(cx);
  }

  toggleBookmark(cx) {
    cx.stop_propagation();
    this.track(cx, this.picker.toggleBookmark());
  }

  key(e, cx) {
    const k = e.key;
    if (k === "escape") { this.close(); cx.stop_propagation(); return; }
    if (e.keystroke === "ctrl-enter") { this.openSelection(cx); return; }
    if (e.keystroke === "ctrl-b") { this.toggleBookmark(cx); return; }
    if (k === "up" || k === "down") {
      this.picker.moveSelection(k === "down" ? 1 : -1);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (k === "backspace" && !this.input.value()) {
      if (Date.now() - this.backspaceAt < 100) return;
      this.onBackspace(cx);
      cx.stop_propagation();
    }
  }

  row(name, on, t, bookmark) {
    return h_flex().w_full().h(ROW_HEIGHT).px(10).gap(8).items_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(name))
      .when(Boolean(bookmark), (el) => el.child(div().flex_none().text_color(t.accent).child("\u2605")));
  }

  render() {
    const t = theme();
    const p = this.picker;
    const matches = p.matches();
    const selected = p.query || p.moved ? p.at : -1;
    const folder = p.folder;
    const base = p.matchBase;
    const searching = Boolean(p.query);
    const busy = p.loading || p.searching;
    const shownMachine = p.switching || p.machine;
    const bookmarkTarget = p.bookmarkTarget();
    const marked = bookmarkTarget && p.bookmarkFor(bookmarkTarget);
    const bookmarkLabel = `${marked ? "Remove bookmark" : "Bookmark folder"} (Ctrl+B)`;
    const hint = p.switching ? `Switching to ${p.switching}\u2026 \u00b7 esc close`
      : searching || p.moved ? "\u21b5 go into folder \u00b7 Ctrl+\u21b5 open \u00b7 \u2191\u2193 choose \u00b7 esc close"
      : "\u21b5 open this folder \u00b7 \u2191\u2193 choose \u00b7 type to look inside \u00b7 \u232b parent";

    return v_flex()
      .id("cc-folders")
      .track_focus(this.handle)
      .key_context(p.query ? "cc-folders" : "cc-folders-empty")
      .on_action(BACKSPACE_ACTION, (_e, cx) => this.onBackspace(cx))
      .on_action(OPEN_ACTION, (_e, cx) => this.openSelection(cx))
      .on_action(BOOKMARK_ACTION, click((_e, cx) => this.toggleBookmark(cx)))
      .on_key_down((e, cx) => this.key(e, cx))
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Open folder"))
        .when(Boolean(shownMachine), (el) => el.child(div().mr(8).px(6).py(2).rounded(5).text_size(11).text_color(t.dim).child(shownMachine)))
        .when(Boolean(bookmarkTarget), (el) => el.child(div().id("cc-folders-bookmark").px(6).py(2).rounded(5).text_size(15)
          .text_color(marked ? t.accent : t.dim).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(bookmarkLabel).accessibility_label(bookmarkLabel)
          .on_click(click((_e, cx) => this.toggleBookmark(cx))).child(marked ? "\u2605" : "\u2606")))
        .child(div().id("cc-folders-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(click(() => this.close())).child("Esc")))
      .child(h_flex().gap(10).items_center()
        .child(div().min_w(0).max_w(300).flex_none().truncate().text_size(13).font_semibold().text_color(t.foreground)
          .tooltip(p.switching ? this.display() : p.folder || this.display()).child(this.display()))
        .child(h_flex().h(36).flex_1().min_w(0).px(10).gap(8).items_center().rounded(9).border_1()
          .border_color(this.inputFocused ? t.accent : t.input).bg(t.background).cursor_pointer()
          .on_click(click(() => this.input.focus()))
          .child(svg("mods/workspace-chrome/folder.svg").size(15).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(12.8).text_color(t.foreground))))
      .when(Boolean(p.switching), (el) => el.child(div().px(10).text_size(12).text_color(t.dim).child(`Switching to ${p.switching}\u2026`)))
      .when(!p.switching && Boolean(p.error), (el) => el.child(div().px(10).text_size(12).text_color(t.blocked).child(p.error)))
      .when(!p.switching && p.opening, (el) => el.child(div().px(10).text_size(12).text_color(t.dim).child("Opening\u2026")))
      .when(!p.switching && !p.opening && busy, (el) => el.child(div().px(10).text_size(12).text_color(t.dim).child("Looking for folders\u2026")))
      .when(!p.switching && searching && !busy && !p.error && !matches.length, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child(`No subfolder matches \u201c${p.query}\u201d`)))
      .when(!p.switching && !searching && !busy && !p.error && matches.length === 0, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child("No subfolders here")))
      .when(!p.switching && matches.length > 0, (el) => el.child(v_flex().relative().h(Math.min(VISIBLE_ROWS, matches.length) * ROW_HEIGHT).flex_none()
        .child(v_virtual_list(LIST_ID, matches.length, ROW_HEIGHT, (i) => matches[i], ({ start, end }) => {
          const rows = [];
          for (let i = start; i < end; i++) {
            const name = matches[i];
            const path = p.targetPath(name, base || folder);
            const label = name === path ? displayPath(path, p.home) : name;
            rows.push(this.row(label, i === selected, t, p.bookmarkFor(path)));
          }
          return rows;
        }).h_full().w_full().track_scroll(this.scroll)
          .on_item_click(click((name, cx) => {
            if (folder === p.folder && base === p.matchBase && p.matches().includes(name)) this.track(cx, p.descend(name));
          })))
        .child(Scrollbar.vertical(LIST_ID).absolute().inset_0())))
      .child(div().pt(2).text_size(11).text_color(t.dim).child(hint));
  }
}
