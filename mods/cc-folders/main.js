// Open folder: a folder picker for the machine the focused terminal is on. The current folder is shown before a text
// box; typing narrows the subfolders, Enter on an empty box opens the current folder, Enter on a chosen subfolder
// descends into it, and Backspace on an empty box goes to its parent. Opening a folder focuses the space already open
// there, else makes a new space with a shell in it, on that same machine.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, run, exec, home, appHome, readTextFile, theme, props, closeOverlay, notify, writeTextFile, checking } from "herdr";
import { DEFAULT_START, LIST_JS, LIST_SH, displayPath, expandStart, joinFolder, matchFolders, openFolderAction, parentFolder, powershellListCommand, samePath, startFromText, targetMachine } from "./folders.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-folders", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const DIRS_JS = 'const p=require("path"),o=require("os"),h=o.homedir();process.stdout.write(h+"\\n"+(process.env.HERDR_APP_HOME||p.join(h,".config","herdr-app")))';
const DIRS_SH = 'printf "%s\\n%s" "$HOME" "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"';
const DIRS_PS = "[Console]::Write($HOME + \"`n\" + $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config/herdr-app' }))";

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

// Immediate subdirectories of `folder` on `machine`, as names. Node is asked first, so paths and names with spaces or
// newlines survive on every OS; sh and PowerShell are the fallbacks for a machine without Node.
async function listDirs(machine, folder) {
  const on = machine ?? null;
  const node = await exec("node", ["-e", LIST_JS, folder], { on, timeout: 20_000 }).catch((error) => ({ error, code: 1, stdout: "", stderr: "" }));
  if (!node.error && node.code === 0) {
    try {
      const names = JSON.parse(node.stdout || "[]");
      if (Array.isArray(names)) return names.filter((name) => typeof name === "string" && name);
    } catch { /* try the shell fallbacks */ }
  }
  const sh = await exec("sh", ["-c", LIST_SH, "sh", folder], { on, timeout: 20_000 }).catch(() => null);
  if (sh?.code === 0) return sh.stdout.split("\0").filter(Boolean);
  const ps = await exec("powershell.exe", ["-NoProfile", "-Command", powershellListCommand(folder)], { on, timeout: 20_000 }).catch(() => null);
  if (ps?.code === 0) return ps.stdout.split(/\r?\n/).filter(Boolean);
  const why = String(node.error?.message ?? node.stderr ?? sh?.stderr ?? ps?.stderr ?? "Couldn't read this folder").trim().split("\n")[0];
  throw new Error(why || "Couldn't read this folder");
}

export default class Folders extends View {
  init(_props, cx) {
    this.machine = targetMachine(spaces(), focused());
    this.home = this.machine ? "" : home();
    this.folder = "";
    this.query = "";
    this.children = [];
    this.at = 0;
    this.seq = 0;
    this.loading = true;
    this.error = "";
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.closed = false;
    this.handle.focus();
    if (!checking()) {
      cx.timer.after(100, () => { if (!this.closed) this.handle.focus(); });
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
    this.folder = expandStart(value, info.home);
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
      const names = await listDirs(this.machine, folder);
      if (seq !== this.seq) return;
      this.children = names;
    } catch (error) {
      if (seq !== this.seq) return;
      this.children = [];
      this.error = String(error?.message ?? error).split("\n")[0].slice(0, 200);
    }
    this.loading = false;
    this.handle.focus();
    cx.notify();
  }

  goTo(folder, cx) {
    if (!folder) return;
    this.folder = folder;
    this.query = "";
    this.at = 0;
    this.scroll.scroll_to_item(0);
    cx.notify();
    spawn(cx, async (cx) => { await this.load(cx); });
  }

  descend(name, cx) {
    if (!name) return;
    this.goTo(joinFolder(this.folder, name), cx);
  }

  up(cx) {
    if (!this.folder) return;
    const parent = parentFolder(this.folder);
    if (!parent || samePath(parent, this.folder)) return;
    this.goTo(parent, cx);
  }

  openCurrent() {
    if (!this.folder || this.loading || this.error) return;
    const [command, args] = openFolderAction(spaces(), panes(), this.folder, this.machine);
    this.close();
    run(command, args);
  }

  submit(cx) {
    if (!this.query.trim()) return this.openCurrent();
    const matches = this.matches();
    if (!matches.length) return;
    this.descend(matches[Math.min(this.at, matches.length - 1)], cx);
  }

  type(text, cx) {
    if (!text) return;
    this.query += text;
    this.at = 0;
    cx.stop_propagation();
    cx.notify();
  }

  backspace(cx) {
    if (!this.query) this.up(cx);
    else {
      this.query = Array.from(this.query).slice(0, -1).join("");
      this.at = 0;
    }
    cx.stop_propagation();
    cx.notify();
  }

  key(e, cx) {
    const k = e.key;
    if (k === "escape") { this.close(); cx.stop_propagation(); return; }
    if (k === "backspace") return this.backspace(cx);
    if (k === "enter") { this.submit(cx); cx.stop_propagation(); return; }
    if (k === "up" || k === "down") {
      const matches = this.matches();
      if (this.query.trim() && matches.length) this.at = (this.at + (k === "down" ? 1 : matches.length - 1)) % matches.length;
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) {
      if ((e.modifiers.platform || e.modifiers.control) && !e.modifiers.alt && k === "v") {
        const text = (cx.read_from_clipboard() ?? "").trim();
        if (text) this.type(text, cx);
      }
      return;
    }
    if (k === "space" && !e.key_char) return this.type(" ", cx);
    const ch = e.key_char;
    if (typeof ch === "string" && ch && !/[\u0000-\u001f\u007f]/.test(ch)) return this.type(ch, cx);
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
    const searching = Boolean(this.query.trim());
    this.at = Math.min(this.at, Math.max(0, matches.length - 1));
    if (matches.length) this.scroll.scroll_to_item(searching ? this.at : 0);
    const box = h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1()
      .border_color(this.handle.is_focused?.() ? t.accent : t.input).bg(t.background).cursor_pointer()
      .on_click(click(() => this.handle.focus()));
    const text = this.query
      ? h_flex().items_center().child(div().text_color(t.foreground).child(this.query)).child(div().w(1).h(16).ml(1).bg(t.foreground))
      : div().text_color(t.dim).child(this.loading ? "Looking for folders\u2026" : "Type part of a subfolder name");

    return v_flex()
      .id("cc-folders")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Open folder"))
        .when(Boolean(this.machine), (el) => el.child(div().mr(8).px(6).py(2).rounded(5).text_size(11).text_color(t.dim).child(this.machine)))
        .child(div().id("cc-folders-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(click(() => this.close())).child("Esc")))
      .child(h_flex().gap(10).items_center()
        .child(div().min_w(0).max_w(300).flex_none().truncate().text_size(13).font_semibold().text_color(t.foreground)
          .tooltip(this.folder || this.display()).child(this.display()))
        .child(box.flex_1().min_w(0).child(svg("mods/workspace-chrome/folder.svg").size(15).flex_none().text_color(t.dim)).child(text)))
      .when(Boolean(this.error), (el) => el.child(div().px(10).text_size(12).text_color(t.blocked).child(this.error)))
      .when(searching && !this.loading && !this.error && !matches.length, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child(`No subfolder matches \u201c${this.query.trim()}\u201d`)))
      .when(!searching && !this.loading && !this.error && matches.length === 0, (el) => el
        .child(div().px(10).text_size(12).text_color(t.dim).child("No subfolders here")))
      .when(matches.length > 0, (el) => el.child(v_flex().id("cc-folders-list").max_h(320).min_h(0).flex_none()
        .overflow_y_scrollbar().track_scroll(this.scroll)
        .children(matches.map((name, i) => this.row(name, searching && i === this.at, t, i)))))
      .child(div().pt(2).text_size(11).text_color(t.dim)
        .child(this.query.trim() ? "\u21b5 go into the selected folder \u00b7 \u2191\u2193 choose \u00b7 esc close" : "\u21b5 open this folder \u00b7 type to look inside \u00b7 \u232b parent"));
  }
}
