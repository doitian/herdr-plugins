// Open folder: a folder picker for the machine the focused terminal is on. The current folder is shown before a text
// box; typing narrows the subfolders, Enter on an empty box opens the current folder, Enter on a chosen subfolder
// descends into it, and Backspace on an empty box goes to its parent. Opening a folder focuses the space already open
// there, else makes a new space with a shell in it, on that same machine.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, run, exec, hc, home, appHome, readTextFile, theme, props, closeOverlay, notify, writeTextFile, checking, machines, window as appWindow, settings as appSettings } from "herdr";
import { DEFAULT_START, LIST_JS, LIST_SH, displayPath, groupMachines, isWindowsPath, joinFolder, openFolderAction, parseNodeList, parsePsList, parseShList, powershellListCommand, startFromText, targetMachine, unreachableAnswers, windowsFromUname } from "./folders.js";
import { Picker } from "./picker.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-folders", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const DIRS_JS = 'const p=require("path"),o=require("os"),h=o.homedir();process.stdout.write(JSON.stringify({home:h,appHome:process.env.HERDR_APP_HOME||p.join(h,".config","herdr-app"),platform:process.platform}))';
const DIRS_SH = 'printf "%s\\n%s\\n%s" "$HOME" "${HERDR_APP_HOME:-$HOME/.config/herdr-app}" "$(uname -s 2>/dev/null)"';
const DIRS_PS = "[Console]::Write($HOME + \"`n\" + $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config/herdr-app' }))";
const BACKSPACE_ACTION = "cc-folders_backspace";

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

// The resolved folder and its immediate subdirectories on `machine`. Node is asked first, so paths and names with
// spaces or newlines survive on every OS and a symlinked path resolves on the target filesystem; sh and PowerShell are
// the fallbacks for a machine without Node. A fallback that cannot resolve/read the folder exits non-zero rather than
// reporting an empty one; only when no backend could start is the failure marked unreachable.
async function listDirs(machine, folder) {
  const on = machine ?? null;
  const failed = (error) => ({ error, code: 1, stdout: "", stderr: String(error?.message ?? error ?? "") });
  const node = await exec("node", ["-e", LIST_JS, folder], { on, timeout: 20_000 }).catch(failed);
  if (!node.error && node.code === 0) {
    const result = parseNodeList(node.stdout);
    if (result) return result;
  }
  const sh = await exec("sh", ["-c", LIST_SH, "sh", folder], { on, timeout: 20_000 }).catch(failed);
  if (!sh.error && sh.code === 0) {
    const result = parseShList(sh.stdout);
    if (result) return result;
  }
  const ps = await exec("powershell.exe", ["-NoProfile", "-Command", powershellListCommand(folder)], { on, timeout: 20_000 }).catch(failed);
  if (!ps.error && ps.code === 0) {
    const result = parsePsList(ps.stdout);
    if (result) return result;
  }
  const why = [node.error?.message, node.stderr, sh.error?.message, sh.stderr, ps.error?.message, ps.stderr, "Couldn't read this folder"]
    .map((line) => String(line ?? "").trim()).find(Boolean);
  const error = new Error(why.split("\n")[0]);
  error.unreachable = unreachableAnswers([node, sh, ps]);
  throw error;
}

export default class Folders extends View {
  init(_props, cx) {
    this.backspaceAt = 0;
    this.scroll = ScrollHandle.new();
    this.inputFocused = true;
    this.input = InputState.new({ placeholder: "Type any part of a subfolder's name" });
    this.picker = new Picker({
      machine: targetMachine(spaces(), focused()),
      home: home(),
      hostDirs,
      startOn,
      switchStartOn,
      listDirs,
      machineGroups: () => machineGroups(),
      refreshMachines: refreshCoreMachines,
      notify: (note) => notify(note),
      open: (folder, machine, spelling) => {
        const [command, args] = openFolderAction(spaces(), panes(), folder, machine, spelling);
        this.close();
        run(command, args);
      },
      focus: () => this.input.focus(),
      scrollTop: () => this.scroll.scroll_to_item(0),
      setInput: (value) => this.input.set_value(value),
      changed: () => cx.notify(),
    });
    this.input.on("change", (_e, cx) => {
      this.track(cx, this.picker.change(this.input.value()));
    });
    this.input.on("submit", (_e, cx) => {
      this.track(cx, this.picker.submit(this.input.value()));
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
        ]);
      } catch { /* the root key handler still covers an empty box */ }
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

  forwardBackspace() {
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
    this.picker.setQuery(next);
  }

  onBackspace(cx) {
    this.backspaceAt = Date.now();
    const action = this.picker.backspace(this.input.value());
    if (!action) return;
    if (action.kind === "parent") this.track(cx, action.task);
    else if (action.kind === "native") this.forwardBackspace();
  }

  moveSelection(by) {
    this.picker.moveSelection(by);
  }

  key(e, cx) {
    const k = e.key;
    if (k === "escape") { this.close(); cx.stop_propagation(); return; }
    if (k === "up" || k === "down") {
      this.moveSelection(k === "down" ? 1 : -1);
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

  row(name, on, t, index) {
    return h_flex().id(`cc-folder-${index}`).flex_none().h(32).px(10).gap(8).items_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(click((_e, cx) => this.track(cx, this.picker.descend(name))))
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(name));
  }

  render() {
    const t = theme();
    const p = this.picker;
    const matches = p.matches();
    const searching = Boolean(p.query);
    p.at = Math.min(p.at, Math.max(0, matches.length - 1));
    if (!p.switching && matches.length) this.scroll.scroll_to_item(searching ? p.at : 0);
    const shownMachine = p.switching || p.machine;
    const hint = p.switching ? `Switching to ${p.switching}\u2026 \u00b7 esc close`
      : searching ? "\u21b5 go into the selected folder \u00b7 \u2191\u2193 choose \u00b7 esc close"
      : "\u21b5 open this folder \u00b7 type to look inside \u00b7 \u232b parent";

    return v_flex()
      .id("cc-folders")
      .track_focus(this.handle)
      .key_context(p.query ? "cc-folders" : "cc-folders-empty")
      .on_action(BACKSPACE_ACTION, (_e, cx) => this.onBackspace(cx))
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
      .when(!p.switching && p.loading && !p.error, (el) => el.child(div().px(10).text_size(12).text_color(t.dim).child("Looking for folders\u2026")))
      .when(!p.switching && searching && !p.loading && !p.error && !matches.length, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child(`No subfolder matches \u201c${p.query}\u201d`)))
      .when(!p.switching && !searching && !p.loading && !p.error && matches.length === 0, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child("No subfolders here")))
      .when(!p.switching && matches.length > 0, (el) => el.child(v_flex().id("cc-folders-list").max_h(320).min_h(0).flex_none()
        .overflow_y_scrollbar().track_scroll(this.scroll)
        .children(matches.map((name, i) => this.row(name, searching && i === p.at, t, i)))))
      .child(div().pt(2).text_size(11).text_color(t.dim).child(hint));
  }
}
