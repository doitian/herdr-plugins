// The bot picker: every hc-bot bot on this computer and on each connected machine in one list. Enter or a click
// focuses the bot's tab, starting the bot first when it isn't running. Remote machines' lists are cached for a minute
// (bots.js) so opening the picker doesn't run `hc-bot list` over there every time; this computer's list is asked each
// time. The overlay has a command palette entry in mod.json and is opened from cc-new-menu's `b`.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { panes, terminals, machines, exec, run, theme, props, closeOverlay, notify, appHome, readTextFile, writeTextFile, checking } from "herdr";
import { parseBots, combineBots, visibleBots, stateOf, machineLabel, parseCache, dueHosts, cachePut, markRunning,
  terminalForBot, tabForTerminal, startedAddress } from "./bots.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-bots", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const CACHE = "cache";
const HOSTS = () => [null, ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name)];
const hostKey = (machine) => machine ?? "";
const readCache = () => parseCache(localStorage.getItem(CACHE));
const writeCache = (cache) => localStorage.setItem(CACHE, JSON.stringify(cache));

const said = (error) => String(error?.message ?? error ?? "").trim().split("\n")[0].slice(0, 200);

// Whether `machine` finds hc-bot: false says it isn't installed, null that no probe could be run (the machine is
// unreachable). exec rejects for a missing program, a timeout and an unreachable machine alike, so this is what tells
// a machine without hc-bot from one whose list failed. sh answers on Unix, where.exe on Windows.
async function hasBotOn(machine) {
  const probe = async (program, args) => {
    try {
      return (await exec(program, args, { on: machine ?? null, timeout: 10_000 })).code === 0;
    } catch {
      return null;
    }
  };
  const unix = await probe("sh", ["-c", "command -v hc-bot >/dev/null 2>&1"]);
  if (unix !== null) return unix;
  return probe("where.exe", ["hc-bot"]);
}

// `hc-bot list --json` on one machine. A machine where hc-bot isn't installed contributes no bots; a machine whose
// list couldn't be read says why and keeps the rows it last gave.
async function listOn(machine) {
  let result;
  try {
    result = await exec("hc-bot", ["list", "--json"], { on: machine ?? null, timeout: 20_000 });
  } catch (error) {
    if (await hasBotOn(machine) === false) return { missing: true };
    return { error: said(error) || "couldn't run hc-bot" };
  }
  if (result.code !== 0) {
    const why = (result.stderr || result.stdout || `hc-bot list failed (exit ${result.code})`).trim().split("\n")[0];
    return { error: why.slice(0, 200) || "hc-bot list failed" };
  }
  try {
    return { bots: parseBots(machine, JSON.parse(result.stdout || "[]")) };
  } catch (error) {
    return { error: said(error) || "hc-bot list printed something that isn't JSON" };
  }
}

function selectionStep({ key, modifiers = {} } = {}) {
  if (key === "down") return 1;
  if (key === "up") return -1;
  if (!modifiers.control || modifiers.shift || modifiers.alt || modifiers.platform) return 0;
  if (key === "j") return 1;
  if (key === "k") return -1;
  return 0;
}

export default class Bots extends View {
  init(_props, cx) {
    this.query = "";
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    // Remote answers are shown at once while a stale one is fetched again; this computer's is always fetched.
    this.cache = readCache();
    this.lists = new Map();
    for (const machine of HOSTS()) {
      const entry = this.cache[hostKey(machine)];
      if (entry && Array.isArray(entry.bots)) this.lists.set(hostKey(machine), { bots: entry.bots, error: null });
    }
    this.loaded = false;
    // The bot the picker is starting or waiting to focus. The overlay stays open while a spawned task runs, since
    // closing the copy would cancel it before it could focus the tab.
    this.busy = null;
    this.input = InputState.new({ placeholder: "Go to a bot: any part of its name, machine, state, command or error" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => { if (!this.busy) this.go(this.rows()[this.at], cx); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (checking()) { this.loaded = true; return; }
    spawn(cx, async (cx) => { await this.refresh(cx); cx.notify(); });
  }

  close() {
    this.busy = null;
    closeOverlay(props().overlay);
  }

  finish(target) {
    this.close();
    this.focus(target);
  }

  rows() {
    const hosts = HOSTS();
    const lists = hosts.map((machine) => ({ machine, bots: this.lists.get(hostKey(machine))?.bots ?? [] }));
    return visibleBots(combineBots(lists), this.query);
  }

  // Keep the selected bot selected when a refreshed list adds, removes or reorders rows around it.
  reanchor(id) {
    if (!id) return;
    const at = this.rows().findIndex((bot) => bot.id === id);
    if (at >= 0) this.at = at;
  }

  async refresh(cx) {
    const hosts = HOSTS(), keys = new Set(hosts.map(hostKey));
    for (const key of [...this.lists.keys()]) if (!keys.has(key)) this.lists.delete(key);
    await Promise.all(dueHosts(hosts, this.cache, Date.now()).map(async (machine) => {
      const key = hostKey(machine), answer = await listOn(machine);
      const selected = this.rows()[this.at]?.id ?? null;
      if (answer.missing) {
        this.lists.set(key, { bots: [], error: null });
        this.cache = cachePut(this.cache, machine, [], Date.now());
        writeCache(this.cache);
      } else if (answer.error) {
        // Keep the last list this machine gave, and say what went wrong under the rows.
        this.lists.set(key, { bots: this.lists.get(key)?.bots ?? [], error: answer.error });
      } else {
        this.lists.set(key, { bots: answer.bots, error: null });
        this.cache = cachePut(this.cache, machine, answer.bots, Date.now());
        writeCache(this.cache);
      }
      this.reanchor(selected);
      cx.notify();
    }));
    this.loaded = true;
    cx.notify();
  }

  focus(target) {
    run("tab.select", { id: target.tab });
    run("pane.focus", { pane: target.pane });
  }

  async waitTab(cx, address, ms = 10_000) {
    for (let waited = 0; ; waited += 100) {
      const target = tabForTerminal(panes(), address);
      if (target || waited >= ms) return target;
      await cx.sleep(100);
    }
  }

  rememberStarted(machine, name, address) {
    this.cache = markRunning(this.cache, machine, name, address);
    writeCache(this.cache);
    const key = hostKey(machine), list = this.lists.get(key);
    if (!list) return;
    this.lists.set(key, { ...list, bots: list.bots.map((bot) => (bot.name === name ? { ...bot, address: address ?? bot.address } : bot)) });
  }

  go(bot, cx) {
    if (!bot || this.busy) return;
    if (bot.address) {
      const target = tabForTerminal(panes(), bot.address);
      if (target) return this.finish(target);
    }
    if (bot.error) {
      this.close();
      notify({ title: `${bot.name} can't start`, body: bot.error.slice(0, 200), level: "error", timeout: 20_000 });
      return;
    }
    // A cached address whose tab is gone may be a bot stopped since, or one running outside Herdr; `hc-bot start`
    // leaves a running bot where it is, shows one without a tab, and starts a stopped one.
    this.busy = bot.address ? `Opening ${bot.name}…` : `Starting ${bot.name}…`;
    cx.notify();
    spawn(cx, async (cx) => {
      try {
        const result = await exec("hc-bot", ["start", bot.name, "--json"], { on: bot.machine ?? null, timeout: 60_000 })
          .catch((error) => ({ error }));
        if (result.error) {
          this.close();
          return notify({ title: `${bot.name} didn't start`, body: said(result.error).slice(0, 200), level: "error", timeout: 20_000 });
        }
        if (result.code !== 0) {
          this.close();
          const why = (result.stderr || result.stdout || `hc-bot start failed (exit ${result.code})`).trim().split("\n")[0];
          return notify({ title: `${bot.name} didn't start`, body: why.slice(0, 200), level: "error", timeout: 20_000 });
        }
        const address = startedAddress(bot.machine, result.stdout) ?? terminalForBot(terminals(), bot.machine, bot.name)?.address ?? null;
        if (!address) {
          this.close();
          return notify({ title: `${bot.name} didn't start`, body: "hc-bot start gave no terminal address", level: "error", timeout: 20_000 });
        }
        this.rememberStarted(bot.machine, bot.name, address);
        const target = await this.waitTab(cx, address);
        if (!target) {
          this.close();
          return notify({ title: `Couldn't find ${bot.name}'s tab`, body: address, level: "error", timeout: 20_000 });
        }
        this.finish(target);
      } catch (e) { this.close(); throw e; }
    });
  }

  row(bot, on, t) {
    const state = stateOf(bot);
    const tone = state === "config error" || state === "unknown" || state === "blocked" ? t.blocked
      : state === "done" ? t.done : state === "working" ? t.working : bot.address ? t.accent : t.dim;
    return h_flex().id(`cc-bot-${hostKey(bot.machine) || "local"}-${bot.name}`).flex_none().h(32).px(10).gap(10).items_center().rounded(7).cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(click((_e, cx) => { if (!this.busy) this.go(bot, cx); }))
      .child(svg("icons/agent.svg").size(14).flex_none().text_color(bot.address ? t.foreground : t.dim))
      .child(div().w(190).flex_none().min_w(0).truncate().text_color(t.foreground).child(bot.name))
      .child(div().w(74).flex_none().min_w(0).truncate().text_size(11).text_color(tone).child(state))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child(machineLabel(bot.machine)));
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const hosts = HOSTS();
    const errors = hosts.map((machine) => [machine, this.lists.get(hostKey(machine))?.error]).filter(([, error]) => Boolean(error));
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    if (rows.length) this.scroll.scroll_to_item(this.at);
    const word = this.query.trim();

    return v_flex().id("cc-bots").track_focus(this.handle).w_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (this.busy || !rows.length) return;
        const by = selectionStep(e);
        if (!by) return;
        this.at = (((this.at + by) % rows.length) + rows.length) % rows.length;
        this.scroll.scroll_to_item(this.at);
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Bots"))
        .child(div().id("cc-bots-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(click(() => this.close())).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .when(Boolean(word) && !rows.length && this.loaded, (el) => el.child(div().px(10).text_size(12).text_color(t.dim)
        .child(`No bot matches “${word}”`)))
      .when(!this.loaded && !rows.length, (el) => el.child(div().px(10).py(6).text_size(12).text_color(t.dim).child("Looking for bots…")))
      .when(this.loaded && !word && !rows.length, (el) => el.child(div().px(10).py(6).text_size(12).text_color(t.dim)
        .child("No bots on this computer or the connected machines.")))
      .when(rows.length > 0, (el) => el
        .child(v_flex().id("cc-bots-list").max_h(320).min_h(0).flex_none().overflow_y_scrollbar().track_scroll(this.scroll)
          .children(rows.map((bot, i) => this.row(bot, i === this.at, t)))))
      .when(Boolean(this.busy), (el) => el.child(div().px(10).text_size(11.5).text_color(t.dim).child(this.busy)))
      .when(errors.length > 0, (el) => el
        .child(v_flex().gap(2).children(errors.map(([machine, error]) => div().px(10).min_w(0).truncate().text_size(11).text_color(t.blocked)
          .child(`${machineLabel(machine)}: ${error}`)))));
  }
}
