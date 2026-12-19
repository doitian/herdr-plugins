// The new-tab menu: the apps in apps.js by their letter, the agents installed on the space's host by number, then a
// new space or worktree. Opens as an overlay when keys.json runs `mod.open:cc-new-menu` (install.mjs binds cmd-shift-t,
// or alt-shift-t off macOS). Apps start so quitting one closes its tab instead of leaving a shell behind: `exec` on a
// Unix host, PowerShell's Invoke-Expression then exit on a Windows one. A new worktree's space runs settings' worktree
// setup in its first tab, which Herdr's own New worktree has no way to do.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, spaces, panes, terminals, knownAgents, run, exec, openOverlay, closeOverlay, props, shared, setShared, focused, window as appWindow, settings, notify, appHome, readTextFile, writeTextFile, checking } from "herdr";
import { APPS, menuRows, menuAction, launchArgv } from "./apps.js";
import { ICON, PLANNOTATOR, UNSET, plannotatorLaunch, onHost, terminalAt, reviewAddress, tabHolding } from "./plannotator.js";
import { setupArgv } from "./setup.js";
import { guarded } from "./errors.js";

// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-new-menu", notify, appHome, readText: readTextFile, writeText: writeTextFile });

// The last programs each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "cc-new-menu.known";
// Whether each remote machine's launcher shell is Windows' PowerShell, asked once with uname -s; a machine that
// doesn't answer is taken as Unix, like Herdr's own remote checks.
const OS = "cc-new-menu.os";
// Whether each machine had hc-bot the last time the menu asked, so its row and key work at once while it checks again.
const BOTS = "cc-new-menu.bots";

// The repo's main checkout, which a linked worktree's setup copies from; null outside git.
async function mainOf(folder) {
  const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder }).catch(() => null);
  const common = r?.code === 0 ? r.stdout.trim() : "";
  return common ? (common.endsWith("/.git") ? common.slice(0, -5) : common) : null;
}

// `find` asked again every 100 ms until it answers, or `ms` have gone by: hc's list of terminals and Herdr's of panes
// are each a moment behind what the other side of the machine has made.
async function until(cx, find, ms) {
  for (let waited = 0; ; waited += 100) {
    const found = find();
    if (found || waited >= ms) return found ?? null;
    await cx.sleep(100);
  }
}

export default class NewMenu extends View {
  init(_props, cx) {
    const machine = spaces().find((s) => s.active)?.machine;
    const where = machine ?? "";
    this.known = shared(KNOWN)?.[where] ?? [];
    // The terminal the menu was opened from, which each plannotator entry's --terminal names: read now, at the
    // opening and before the menu takes the keyboard, since the command runs in a new tab whose own terminal is
    // another one. Named as the machine that tab starts on knows it.
    this.terminal = onHost(terminalAt(focused()), machine);
    // Whether hc-bot is installed on the space's host: its bot picker row is offered only where there is something
    // to list. The last answer is shown at once while a fresh check runs beside the agents check.
    const knownBots = shared(BOTS)?.[where];
    this.hasBots = knownBots === true;
    this.botsKnown = knownBots !== undefined;
    this.botsChecking = !checking();
    this.botsPending = false;
    // This computer's shell is PowerShell on Windows outside WSL; a remote one is asked below.
    this.windows = machine ? shared(OS)?.[machine] === true : appWindow()?.platform === "windows" && !settings().wsl;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const overlay = props()?.overlay;
    if (!checking()) spawn(cx, async (cx) => {
      const ok = await exec("hc-bot", ["--version"], { on: machine ?? null, timeout: 10_000 }).then((r) => r.code === 0, () => false);
      this.hasBots = ok;
      this.botsKnown = true;
      this.botsChecking = false;
      setShared(BOTS, { ...shared(BOTS), [where]: ok });
      cx.notify();
      if (ok && this.botsPending) { this.botsPending = false; this.openBots(overlay); }
    });
    spawn(cx, async (cx) => {
      try {
        this.known = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.known });
      } catch { this.failed = true; }
      if (machine && shared(OS)?.[machine] === undefined) {
        const r = await exec("uname", ["-s"], { on: machine, timeout: 10_000 }).catch(() => null);
        this.windows = r?.code === 0 && !/^(Linux|Darwin|FreeBSD|OpenBSD|NetBSD|DragonFly|SunOS|AIX)/.test(r.stdout.trim());
        setShared(OS, { ...shared(OS), [machine]: this.windows });
      }
      cx.notify();
    });
  }

  openBots(overlay = props()?.overlay) {
    closeOverlay(overlay);
    run("mod.open", { name: "cc-bots" });
  }

  row(id, glyph, name, hint, action) {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .hover((s) => s.bg(t.selected)).on_click(click((_e, cx) => action(cx)))
      .child(glyph).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const { apps, agents } = menuRows(this.known);
    const glyph = (a) => !a.icon ? div().w(14) : a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
    const start = (argv, unset) => {
      closeOverlay(props().overlay);
      run("tab.new", { space: space?.id, argv: launchArgv(argv, this.windows, unset) });
    };
    const terminal = () => { closeOverlay(props().overlay); run("tab.new", { space: space?.id }); };
    // A review of a terminal on another machine runs on that machine, and cannot be put on screen from there: the
    // herdr-app it asks with `terminal.peek` is the one on that machine, which has no window, so it refuses and the
    // review stays a terminal nobody has a pane for. Herdr shows a terminal its core labels herdr.space, as a tab of
    // that space, so the launcher labels the review with the space the menu was opened from as it returns, and here
    // the menu waits for that tab and brings it forward: a tab of its own, the room a code review needs, in the space
    // the person was in. The launcher's tab is the one it is on this computer, shown while the program starts so a
    // program that fails says why where people can read it; the label is the launcher's, on that machine, so a window
    // that stops waiting — the menu closed with Escape, a machine slower than the wait — leaves the review in a tab of
    // the space all the same, where before it was left nowhere.
    const review = (argv, label, cx) => {
      const overlay = props().overlay, name = label.name;
      run("tab.new", { space: space.id, argv: launchArgv(argv, this.windows, UNSET, label) });
      spawn(cx, async (cx) => {
        const shown = await until(cx, () => {
          const address = reviewAddress(terminals(), space.machine, name), tab = address && tabHolding(panes(), address);
          return tab ? { address, tab } : null;
        }, 2500);
        closeOverlay(overlay);
        // Only the tab this space holds, and only while the person is still in it: a review of that terminal already
        // open in another space stays where they left it rather than pulling them across.
        const here = spaces().find((s) => s.id === space.id);
        if (shown && here?.active && here.tabs.some((t) => t.id === shown.tab)) {
          run("tab.select", { id: shown.tab });
          run("pane.focus", { terminal: shown.address });
        }
      });
    };
    // What a plannotator entry does, whether it was picked by its letter or clicked: one way in, so the rows cannot
    // come to differ by how they were reached. Answering null is nothing to point at.
    const launch = (action, cx) => {
      const plan = plannotatorLaunch(action, this.terminal, space?.machine, space?.id);
      if (!plan) return;
      if (plan.label) return review(plan.argv, plan.label, cx);
      return start(plan.argv, UNSET);
    };
    // Herdr's worktree dialog makes the checkout and opens its space; a new one's first tab then sets it up, as
    // settings say and as Start's jobs do. This computer only: another machine runs its own shell from its own
    // settings, which this menu doesn't read. The checkout is read first, so the menu lingers a moment before the
    // dialog instead of opening on a guess.
    const worktree = (action, cx) => {
      const folder = panes().find((p) => p.focused)?.cwd, overlay = props().overlay;
      const setup = String(shared("cc.settings")?.worktree?.setup ?? "").trim();
      const open = (argv) => {
        closeOverlay(overlay);
        openOverlay({ mod: "worktree", kind: "dialog", width: action === "new" ? 460 : 560, height: action === "new" ? 280 : 480,
          props: { space: space?.id, folder, action, ...(argv ? { argv } : {}) } });
      };
      if (action !== "new" || space?.machine || !setup || !folder) return open();
      spawn(cx, async (cx) => {
        const main = await mainOf(folder);
        open(main ? setupArgv(main, setup, this.windows) : undefined);
      });
    };
    const heading = (text) => div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child(text);

    return v_flex().id("cc-new-menu").size_full().min_h(0).bg(t.popover).p(5).text_size(12.8)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const action = menuAction(e.key, apps, agents.length);
        if (!action) return;
        if (action.app !== undefined) return start(apps[action.app].run);
        if (action.agent !== undefined) return start(agents[action.agent].run);
        if (action.plannotator) return launch(action.plannotator, cx);
        if (action.bots) {
          if (this.hasBots) return this.openBots();
          if (this.botsChecking) this.botsPending = true;
          return;
        }
        if (action.worktree) return worktree(action.worktree, cx);
        if (action.space) { closeOverlay(props().overlay); return run("space.new"); }
        return terminal();
      })
      .child(this.row("terminal", svg("icons/shell.svg").size(14), "Terminal", "\u21b5", terminal))
      .when(apps.length > 0, (el) => el
        .child(heading("APPS"))
        .children(apps.map((a) => this.row(a.key, glyph(a), a.name, APPS[a.key].letter, () => start(a.run)))))
      .when(this.hasBots, (el) => el
        .child(heading("BOTS"))
        .child(this.row("bots", svg("icons/agent.svg").size(14).text_color(t.foreground), "Bots", "b", () => this.openBots())))
      .when(agents.length > 0, (el) => el
        .child(heading("START AN AGENT"))
        .children(agents.map((a, i) => this.row(a.key, glyph(a), a.name, i < 9 ? String(i + 1) : "", () => start(a.run)))))
      // No terminal at the opening is nothing to point at: a command run without --terminal would fall back to the
      // id of the tab it starts in.
      .when(Boolean(this.terminal), (el) => el
        .child(heading("PLANNOTATOR"))
        .children(PLANNOTATOR.map((p) => this.row(`plannotator-${p.action}`, svg(ICON).size(14).text_color(t.foreground),
          p.name, p.letter, (cx) => launch(p.action, cx)))))
      .when(this.failed || this.known.length === 0, (el) => el.child(div().px(9).py(6).text_color(t.dim)
        .child(this.failed ? "Could not check installed programs" : "Checking installed programs\u2026")))
      .child(div().flex_1())
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", "n", () => { closeOverlay(props().overlay); run("space.new"); }))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree\u2026", "w", (cx) => worktree("new", cx)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", "o", (cx) => worktree("open", cx)));
  }
}