// Open folder: a folder picker for the machine the focused terminal is on. The current folder is shown before a text
// box; typing narrows the subfolders, Enter on an empty box opens the current folder, Enter on a chosen subfolder
// descends into it, and Backspace on an empty box goes to its parent. Opening a folder focuses the space already open
// there, else makes a new space with a shell in it, on that same machine.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, run, exec, home, appHome, readTextFile, theme, props, closeOverlay, notify, writeTextFile, checking } from "herdr";
import { DEFAULT_START, LIST_JS, LIST_SH, backspaceAction, displayPath, enterAction, joinFolder, matchFolders, openFolderAction, parseNodeList, parsePsList, parseShList, powershellListCommand, startFromText, startPath, targetMachine } from "./folders.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-folders", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const DIRS_JS = 'const p=require("path"),o=require("os"),h=o.homedir();process.stdout.write(h+"\\n"+(process.env.HERDR_APP_HOME||p.join(h,".config","herdr-app")))';
const DIRS_SH = 'printf "%s\\n%s" "$HOME" "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"';
const DIRS_PS = "[Console]::Write($HOME + \"`n\" + $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config/herdr-app' }))";
const BACKSPACE_ACTION = "cc-folders_backspace";

// The home and app folder of `machine` (this computer's for null), or null when it didn't answer.
async function hostDirs(machine) {
  if (!machine) return { home: home(), appHome: appHome() };
  const ask = async (program, args) => {
    const r = await exec(program, args, { on: machine, timeout: 20_000 }).catch(() => null);
    return r?.code === 0 ? r.stdout : "";
  };
  const lines = (text) => String(text ?? "").trim().split(/\r?\n/);
  const node = lines(await ask("node", ["-e", DIRS_JS]));
  if (node.length >= 2 && node[0] && node[1]) return { home: node[0].trim(), appHome: node[1].trim() };
  const sh = lines(await ask("sh", ["-c", DIRS_SH]));
  if (sh.length >= 2 && sh[0] && sh[1]) return { home: sh[0].trim(), appHome: sh[1].trim() };
  const ps = lines(await ask("powershell.exe", ["-NoProfile", "-Command", DIRS_PS]));
  if (ps.length >= 2 && ps[0] && ps[1]) return { home: ps[0].trim(), appHome: ps[1].trim() };
  return null;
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
// reporting an empty one.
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
  throw new Error(why.split("\n")[0]);
}

export default class Folders extends View {
  init(_props, cx) {
    this.machine = targetMachine(spaces(), focused());
    this.home = this.machine ? "" : home();
    this.folder = "";
    this.spelling = "";
    this.query = "";
    this.children = [];
    this.at = 0;
    this.seq = 0;
    this.loading = true;
    this.error = "";
    this.backspaceAt = 0;
    this.scroll = ScrollHandle.new();
    this.inputFocused = true;
    this.input = InputState.new({ placeholder: "Type part of a subfolder name" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.closed = false;
    this.input.focus();
    if (!checking()) {
      try {
        cx.bind_keys([
          { keystroke: "backspace", action: BACKSPACE_ACTION, context: "cc-folders-empty && Input" },
          { keystroke: "backspace", action: BACKSPACE_ACTION, context: "cc-folders-empty && input-state" },
          { keystroke: "backspace", action: BACKSPACE_ACTION, context: "cc-folders-empty" },
        ]);
      } catch { /* the root key handler still covers an empty box */ }
      cx.timer.after(100, () => { if (!this.closed) this.input.focus(); });
      spawn(cx, async (cx) => { await this.start(cx); });
    }
  }

  close() {
    this.closed = true;
    closeOverlay(props().overlay);
  }

  display() {
    const path = this.folder ? displayPath(this.folder, this.home) : "\u2026";
    return this.machine ? `${this.machine}: ${path}` : path;
  }

  matches() {
    return matchFolders(this.children, this.query);
  }

  async start(cx) {
    const info = await hostDirs(this.machine);
    if (!info) {
      this.loading = false;
      this.error = `${this.machine} didn't answer`;
      cx.notify();
      return;
    }
    this.home = info.home;
    const value = await startOn(this.machine, info);
    this.folder = startPath(value, info.home);
    this.spelling = this.folder;
    await this.load(cx);
  }

  async load(cx) {
    const seq = ++this.seq;
    const folder = this.folder;
    this.children = [];
    this.at = 0;
    this.loading = true;
    this.error = "";
    cx.notify();
    try {
      const result = await listDirs(this.machine, folder);
      if (seq !== this.seq) return;
      this.folder = result.path;
      this.spelling = folder;
      this.children = result.names;
    } catch (error) {
      if (seq !== this.seq) return;
      this.folder = folder;
      this.spelling = folder;
      this.children = [];
      this.error = String(error?.message ?? error).split("\n")[0].slice(0, 200);
    }
    this.loading = false;
    this.input.focus();
    cx.notify();
  }

  goTo(folder, cx) {
    if (!folder) return;
    this.folder = folder;
    this.spelling = folder;
    this.query = "";
    this.at = 0;
    this.input.set_value("");
    this.scroll.scroll_to_item(0);
    cx.notify();
    spawn(cx, async (cx) => { await this.load(cx); });
  }

  descend(name, cx) {
    if (!name) return;
    this.goTo(joinFolder(this.spelling || this.folder, name), cx);
  }

  openFolder(folder) {
    if (!folder || this.loading || this.error) return;
    const targets = [folder, this.spelling].filter((path, at, all) => path && all.indexOf(path) === at);
    const [command, args] = openFolderAction(spaces(), panes(), targets, this.machine);
    this.close();
    run(command, args);
  }

  submit(cx) {
    this.query = this.input.value();
    const action = enterAction({ folder: this.folder, query: this.query, matches: this.matches(), at: this.at, loading: this.loading, error: this.error });
    if (!action) return;
    if (action.kind === "open") return this.openFolder(action.folder);
    this.descend(action.name, cx);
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
    this.query = next;
    this.at = 0;
    cx.notify();
  }

  onBackspace(cx) {
    this.backspaceAt = Date.now();
    const action = backspaceAction({ folder: this.folder, query: this.input.value() });
    if (!action) return;
    if (action.kind === "parent") this.goTo(action.folder, cx);
    else if (action.kind === "native") this.forwardBackspace(cx);
  }

  moveSelection(by) {
    if (!this.query) return;
    const matches = this.matches();
    if (!matches.length) return;
    this.at = (this.at + by + matches.length) % matches.length;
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
      .on_click(click((_e, cx) => this.descend(name, cx)))
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(name));
  }

  render() {
    const t = theme();
    const matches = this.matches();
    const searching = Boolean(this.query);
    this.at = Math.min(this.at, Math.max(0, matches.length - 1));
    if (matches.length) this.scroll.scroll_to_item(searching ? this.at : 0);

    return v_flex()
      .id("cc-folders")
      .track_focus(this.handle)
      .key_context(this.query ? "cc-folders" : "cc-folders-empty")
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
        .when(Boolean(this.machine), (el) => el.child(div().mr(8).px(6).py(2).rounded(5).text_size(11).text_color(t.dim).child(this.machine)))
        .child(div().id("cc-folders-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(click(() => this.close())).child("Esc")))
      .child(h_flex().gap(10).items_center()
        .child(div().min_w(0).max_w(300).flex_none().truncate().text_size(13).font_semibold().text_color(t.foreground)
          .tooltip(this.folder || this.display()).child(this.display()))
        .child(h_flex().h(36).flex_1().min_w(0).px(10).gap(8).items_center().rounded(9).border_1()
          .border_color(this.inputFocused ? t.accent : t.input).bg(t.background).cursor_pointer()
          .on_click(click(() => this.input.focus()))
          .child(svg("mods/workspace-chrome/folder.svg").size(15).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(12.8).text_color(t.foreground))))
      .when(Boolean(this.error), (el) => el.child(div().px(10).text_size(12).text_color(t.blocked).child(this.error)))
      .when(this.loading && !this.error, (el) => el.child(div().px(10).text_size(12).text_color(t.dim).child("Looking for folders\u2026")))
      .when(searching && !this.loading && !this.error && !matches.length, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child(`No subfolder matches \u201c${this.query}\u201d`)))
      .when(!searching && !this.loading && !this.error && matches.length === 0, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child("No subfolders here")))
      .when(matches.length > 0, (el) => el.child(v_flex().id("cc-folders-list").max_h(320).min_h(0).flex_none()
        .overflow_y_scrollbar().track_scroll(this.scroll)
        .children(matches.map((name, i) => this.row(name, searching && i === this.at, t, i)))))
      .child(div().pt(2).text_size(11).text_color(t.dim)
        .child(searching ? "\u21b5 go into the selected folder \u00b7 \u2191\u2193 choose \u00b7 esc close" : "\u21b5 open this folder \u00b7 type to look inside \u00b7 \u232b parent"));
  }
}
