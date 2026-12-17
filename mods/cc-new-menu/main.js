// The new-tab menu: the apps in apps.js by their letter, the agents installed on the space's host by number, then a
// new space or worktree. Opens as an overlay when keys.json runs `mod.open:cc-new-menu` (install.mjs binds cmd-shift-t,
// or alt-shift-t off macOS). Apps start so quitting one closes its tab instead of leaving a shell behind: `exec` on a
// Unix host, PowerShell's Invoke-Expression then exit on a Windows one. A new worktree's space runs settings' worktree
// setup in its first tab, which Herdr's own New worktree has no way to do.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, spaces, panes, knownAgents, run, exec, openOverlay, closeOverlay, props, shared, setShared, window as appWindow, settings } from "herdr";
import { APPS, menuAction, launchArgv } from "./apps.js";
import { PLANNOTATOR, PROGRAM, plannotatorArgv, presenceArgv, terminalAt } from "./plannotator.js";
import { setupArgv } from "./setup.js";

// The last programs each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "cc-new-menu.known";
// Whether each remote machine's launcher shell is Windows' PowerShell, asked once with uname -s; a machine that
// doesn't answer is taken as Unix, like Herdr's own remote checks.
const OS = "cc-new-menu.os";
// Whether each machine has plannotator-tui, so its entries show at once while the check runs again.
const AVAILABLE = "cc-new-menu.plannotator";

// The repo's main checkout, which a linked worktree's setup copies from; null outside git.
async function mainOf(folder) {
  const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder }).catch(() => null);
  const common = r?.code === 0 ? r.stdout.trim() : "";
  return common ? (common.endsWith("/.git") ? common.slice(0, -5) : common) : null;
}

export default class NewMenu extends View {
  init(_props, cx) {
    const machine = spaces().find((s) => s.active)?.machine;
    const where = machine ?? "";
    this.known = shared(KNOWN)?.[where] ?? [];
    this.plannotator = shared(AVAILABLE)?.[where] === true;
    // The terminal the menu was opened from, which each plannotator entry's --terminal names. Read now, at the
    // opening: the command runs in a new tab, whose own terminal is not the one being read.
    this.terminal = terminalAt(panes());
    // This computer's shell is PowerShell on Windows outside WSL; a remote one is asked below.
    this.windows = machine ? shared(OS)?.[machine] === true : appWindow()?.platform === "windows" && !settings().wsl;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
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
      // The list is up by now; the plannotator entries follow their own check, as an app's first one does.
      const [probe, args] = presenceArgv(PROGRAM, this.windows);
      this.plannotator = (await exec(probe, args, { on: machine, timeout: 10_000 }).catch(() => null))?.code === 0;
      setShared(AVAILABLE, { ...shared(AVAILABLE), [where]: this.plannotator });
      cx.notify();
    });
  }

  row(id, glyph, name, hint, action) {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .hover((s) => s.bg(t.selected)).on_click((_e, cx) => action(cx))
      .child(glyph).child(div().flex_1().child(name)).child(div().text_size(11).text_color(t.dim).child(hint));
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const installed = this.known.filter((a) => a.installed);
    const apps = installed.filter((a) => APPS[a.key]).sort((a, b) => APPS[a.key].letter.localeCompare(APPS[b.key].letter));
    const agents = installed.filter((a) => !APPS[a.key]);
    const glyph = (a) => !a.icon ? div().w(14) : a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
    const start = (argv) => {
      closeOverlay(props().overlay);
      run("tab.new", { space: space?.id, argv: launchArgv(argv, this.windows) });
    };
    const terminal = () => { closeOverlay(props().overlay); run("tab.new", { space: space?.id }); };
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
      cx.spawn(async (cx) => {
        const main = await mainOf(folder);
        open(main ? setupArgv(main, setup, this.windows) : undefined);
      });
    };
    const heading = (text) => div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child(text);
    // As the menu opened: the terminal it was opened from, and whether that space's host has the program. Without
    // either, the entries stay away rather than run the command blind, which would point at the tab's own terminal.
    const plannotator = Boolean(this.plannotator && this.terminal);

    return v_flex().id("cc-new-menu").size_full().min_h(0).bg(t.popover).p(5).text_size(12.8)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const action = menuAction(e.key, apps, agents.length);
        if (!action) return;
        if (action.app !== undefined) return start(apps[action.app].run);
        if (action.agent !== undefined) return start(agents[action.agent].run);
        if (action.plannotator) {
          const argv = plannotator && plannotatorArgv(action.plannotator, this.terminal);
          if (argv) start(argv);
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
      .when(agents.length > 0, (el) => el
        .child(heading("START AN AGENT"))
        .children(agents.map((a, i) => this.row(a.key, glyph(a), a.name, i < 9 ? String(i + 1) : "", () => start(a.run)))))
      .when(plannotator, (el) => el
        .child(heading("PLANNOTATOR"))
        .children(PLANNOTATOR.map((p) => this.row(`plannotator-${p.action}`, div().w(14), p.name, p.letter,
          () => start(plannotatorArgv(p.action, this.terminal))))))
      .when(this.failed || this.known.length === 0, (el) => el.child(div().px(9).py(6).text_color(t.dim)
        .child(this.failed ? "Could not check installed programs" : "Checking installed programs\u2026")))
      .child(div().flex_1())
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", "n", () => { closeOverlay(props().overlay); run("space.new"); }))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree\u2026", "w", (cx) => worktree("new", cx)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", "o", (cx) => worktree("open", cx)));
  }
}