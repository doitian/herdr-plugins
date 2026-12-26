// Cmd+P, fuzzy. Herdr's own Go to… in the same popup, with a search box that finds a tab by any part of what it is —
// its name, its folder, its branch, its space or machine, its agents — instead of one exact substring, and picks the
// best match first. It lists and does what Herdr's picker lists and does: a row per tab under the space it is in,
// spaces that need you first, then finished ones, then the rest, quiet ones folded under "earlier", new tab and new
// space here or on a connected machine, ↑ ↓ (and, as in vim, ctrl+j and ctrl+k) and Enter, a single digit selects the
// tab with that number, ctrl+d asks to close the terminal, ctrl+p and ctrl+n step through the searches, Esc
// leaves. install.mjs binds the picker's key to it (⌘P, Ctrl+Shift+K on Windows and Linux) and keeps Herdr's own picker
// on a fallback (⌘⌥P, Alt+Shift+P there).
//
// The rows and the matching are rows.js and fuzzy.js, the searches it remembers history.js; this file draws them.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Button, Checkbox, InputState, Input } from "gpui-base";
import { agents, spaces, terminals, panes, run, exec, hc, settings, theme, props, openOverlay, closeOverlay, shared, setShared, notify, appHome, readTextFile, writeTextFile } from "herdr";
import { MARKER, ROW, aboveOf, arrange, boxOf, buildRows, clampScroll, keepSelection, moveSelection, rowColumns, scrollToSelection, selectionAlongWheel, selectionStep, selectedPlace, spaceUrgency, strip, tabNumber, visibleWindow } from "./rows.js";
import { entries, record, step, KEY as HISTORY } from "./history.js";
import { guarded } from "./errors.js";
import { CLEANUP_LABELS, cleanupOptions, closeAndClean, stepCleanupOption } from "./close-terminal.js";

// The width the list has in the popup `mod.json` describes (640), less the picker's own padding (18 a side): what the
// columns are worked out from until the first frame has been laid out.
// A click that throws or a spawned task that rejects is shown and written down (errors.js).
const { click, spawn } = guarded({ mod: "cc-picker", notify, appHome, readText: readTextFile, writeText: writeTextFile });

const LIST_WIDTH = 640 - 36;

const CLOSE_CONTEXT = "cc-picker-confirm";
const CLOSE_SUBMIT = "cc-picker_close_submit";
const CLEANUP_NEXT = "cc-picker_cleanup_next";
const CLEANUP_PREV = "cc-picker_cleanup_prev";

// Herdr's picker colours a space's avatar from the theme's mark colours; the same four lines keep both switchers
// agreeing on which space has which, since the value lives in shared "space.colors".
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const PROJECT_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
function spaceColors() {
  const ids = new Set(spaces().map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
  for (const p of spaces()) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PROJECT_COLORS.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}
function spaceColor(t, p) {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c : (MARK[c] ?? t[c]);
}

// The whole leading emoji is the space's avatar (the same rule as Herdr's picker, so a name leads with what it leads
// with there). Newer pictographs such as 🖥 may be drawn as emoji without VS16.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

export default class Picker extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    const closeTerminal = props()?.closeTerminal;
    if (closeTerminal) {
      this.initConfirmation(closeTerminal, cx);
      return;
    }
    this.urgency = spaceUrgency({ spaces: spaces(), agents: agents() });
    this.query = "";
    this.showEarlier = false;
    this.machines = [];
    this.at = null;
    this.scroll = 0;
    // The list opens at its top, where the spaces that need you are, even when the selected tab is further down. It
    // follows the selection from the first key that moves it or changes the list.
    this.following = false;
    // The last ten searches, and where ctrl+p and ctrl+n are in them: `histAt` null means nothing recalled, and
    // `histDraft` is what the box held before the first step.
    this.history = entries(localStorage.getItem(HISTORY));
    this.histAt = null;
    this.histDraft = null;
    this.input = InputState.new({ placeholder: "Go to a tab: any part of its name, folder, branch, PR or agent" });
    // The popup's own width is 640 (mod.json); its columns are worked out from this list's width once it has been laid
    // out, and from that measured width afterwards, so a narrower overlay gets fewer columns rather than a squeezed name.
    this.listWidth = LIST_WIDTH;
    this.input.on("change", (_e, cx) => {
      const value = this.input.value();
      // Typing starts the list over at its best match, or at the tab whose number was typed. A value this file wrote
      // itself — a recalled query — is already
      // `this.query`, so the row the recall chose (and the scroll it kept) stands; the box's `set_value` emits no
      // `change` at all, and this is what keeps it so if it ever does.
      const typed = value !== this.query;
      this.query = value;
      if (typed) {
        const { rows, numbered } = this.rows();
        this.at = Math.max(0, rows.filter((r) => r.kind !== "head").indexOf(numbered[tabNumber(value) - 1]));
        this.scroll = 0;
        this.following = true;
      }
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.at, cx));
    this.input.focus();
    this.focusInput = cx.timer.after(600, () => this.input.focus());
    // The machines to offer "new space on …" for, as Herdr's picker asks hc for them.
    spawn(cx, async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => m.state === "connected" && !m.temporary).map((m) => m.name);
      } catch {}
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  askToClose(row) {
    if (!row?.terminal) return;
    const pane = panes().find((p) => p.terminal === row.terminal && p.tab === row.tab.id);
    if (!pane) return;
    const target = { pane: pane.pane, tab: pane.tab, terminal: pane.terminal, cwd: pane.cwd, machine: row.space.machine };
    this.focusInput.cancel();
    openOverlay({ mod: "cc-picker", kind: "dialog", modal: true, width: 540, props: {
      closeTerminal: { target, name: row.tab.name, picker: props().overlay },
    } });
  }

  initConfirmation({ target, name, picker }, cx) {
    const confirmation = this.confirmation = { target, name, picker, options: null, selected: [], at: -1, closing: false, problem: null };
    cx.bind_keys([
      { keystroke: "enter", action: CLOSE_SUBMIT, context: CLOSE_CONTEXT },
      { keystroke: "tab", action: CLEANUP_NEXT, context: CLOSE_CONTEXT },
      { keystroke: "shift-tab", action: CLEANUP_PREV, context: CLOSE_CONTEXT },
    ]);
    this.handle.focus();
    spawn(cx, async (cx) => {
      try {
        confirmation.options = await cleanupOptions(exec, target);
      } catch {
        confirmation.options = [];
        confirmation.problem = "Could not look up Git cleanup options.";
      }
      confirmation.at = stepCleanupOption(confirmation.options, -1, 1);
      cx.notify();
    });
  }

  confirmClose(cx) {
    const confirmation = this.confirmation;
    if (confirmation.closing) return;
    confirmation.closing = true;
    const { target, selected, picker } = confirmation;
    const dialog = props().overlay;
    cx.notify();
    // Keep the modal alive while awaiting closure and cleanup; its script tasks die with the overlay.
    spawn(cx, async (cx) => {
      let failures;
      try {
        failures = await closeAndClean(target, selected, {
          closePane: (pane) => {
            const inTab = panes().filter((p) => p.tab === target.tab);
            if (!inTab.some((p) => p.pane === pane && p.terminal === target.terminal)) return;
            // Closing a tab's only pane goes through Herdr's tab confirmation. The user already confirmed here.
            if (inTab.length === 1) run("tab.close", { id: target.tab, confirmed: true });
            else run("pane.close", { pane });
          },
          isClosed: ({ pane, terminal }) => !panes().some((p) => p.pane === pane && p.terminal === terminal)
            && !terminals().some((t) => t.address === terminal && t.state === "live"),
          sleep: (ms) => cx.sleep(ms),
          exec,
        });
      } catch (error) {
        notify({ title: "Could not close terminal", body: error.message, level: "error" });
        closeOverlay(dialog);
        return;
      }
      closeOverlay(dialog);
      closeOverlay(picker);
      if (failures.length) notify({ title: "Terminal closed, but Git cleanup failed", body: failures.join("\n"), level: "error" });
    });
  }

  renderConfirmation(t) {
    const confirmation = this.confirmation;
    const { target, name, options, selected, at, closing, problem } = confirmation;
    const move = (by, cx) => {
      if (confirmation.closing) return;
      confirmation.at = stepCleanupOption(options, confirmation.at, by);
      cx.notify();
    };
    const select = (i, checked, cx) => {
      if (confirmation.closing || !options?.[i]) return;
      confirmation.at = i;
      selected[i] = checked ? options[i] : null;
      cx.notify();
    };
    return v_flex().id("cc-picker-confirm").track_focus(this.handle).key_context(CLOSE_CONTEXT)
      .w_full().p(18).gap(10).bg(t.popover).text_size(13)
      .on_action(CLOSE_SUBMIT, (_e, cx) => { cx.stop_propagation(); this.confirmClose(cx); })
      .on_action(CLEANUP_NEXT, (_e, cx) => { cx.stop_propagation(); move(1, cx); })
      .on_action(CLEANUP_PREV, (_e, cx) => { cx.stop_propagation(); move(-1, cx); })
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.alt || e.modifiers.platform || e.modifiers.shift) return;
        if (!["escape", "up", "down", "space", "1", "2", "3"].includes(e.key)) return;
        cx.stop_propagation();
        if (confirmation.closing) return;
        if (e.key === "up" || e.key === "down") move(e.key === "up" ? -1 : 1, cx);
        else if (!e.is_held) {
          if (e.key === "escape") this.close();
          else {
            const i = e.key === "space" ? confirmation.at : Number(e.key) - 1;
            select(i, !selected[i], cx);
          }
        }
      })
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Close terminal?"))
      .child(div().truncate().text_color(t.dim).child(`${name} · ${target.terminal}`))
      .child(div().text_color(t.muted).child(closing ? "Closing terminal and applying selected cleanup…" :
        problem ?? (options ? "Optional cleanup after closing" : "Checking Git cleanup options…")))
      .children(CLEANUP_LABELS.map((label, i) => {
        const option = options?.[i];
        const checked = Boolean(selected[i]);
        return Checkbox.new(`cc-picker-cleanup-${i}`).checked(checked).disabled(closing || !option).tab_stop(false)
          .w_full().px(6).py(3).rounded(5).text_color(option ? t.foreground : t.dim)
          .when(!closing && i === at, (el) => el.bg(t.selected))
          .when(!closing && Boolean(option), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
          .on_change(click((value, cx) => { this.handle.focus(); select(i, value, cx); }))
          .child(h_flex().gap(8).items_center()
            .child(div().size(15).flex_none().rounded(3).border_1().border_color(checked ? t.accent : t.border)
              .text_center().text_size(11).text_color(t.accent).child(checked ? "✓" : ""))
            .child(div().flex_none().child(label))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim)
              .when(Boolean(option), (el) => el.tooltip(option.target)).child(option?.target ?? ""))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(option ? String(i + 1) : "")));
      }))
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(11).text_color(t.dim)
          .child(options?.some(Boolean) ? "↑↓ / Tab move · Space toggle" : ""))
        .child(Button.new("cc-picker-close-cancel").disabled(closing).tab_stop(false).px(10).py(5).rounded(5)
          .text_color(t.muted).hover((s) => s.bg(t.hover))
          .on_click(click(() => { if (!confirmation.closing) this.close(); })).child("Cancel"))
        .child(Button.new("cc-picker-close-confirm").disabled(closing).tab_stop(false).px(10).py(5).rounded(5)
          .border_1().border_color(t.blocked).text_color(t.blocked).hover((s) => s.bg(t.hover))
          .on_click(click((_e, cx) => this.confirmClose(cx))).child("Close terminal ↵")));
  }

  copyTerminal(terminal, cx) {
    cx.write_to_clipboard(terminal);
    this.copied = terminal;
    this.clearCopy?.cancel();
    this.clearCopy = cx.timer.after(1500, (cx) => {
      this.copied = null;
      this.clearCopy = null;
      cx.notify();
    });
    cx.notify();
  }

  // The rows to draw, and how many tabs among them the query keeps.
  rows() {
    const base = buildRows(
      { spaces: spaces(), terminals: terminals(), agents: agents(), panes: panes() },
      { machines: this.machines, github: shared("cc.github"), repos: shared("cc.repos")?.byCwd, urgency: this.urgency },
    );
    return arrange(base, { query: this.query, showEarlier: this.showEarlier });
  }

  pickable() {
    return this.rows().rows.filter((r) => r.kind !== "head");
  }

  // The query a row was chosen by has run: it goes to the front of the searches remembered. Unfolding `earlier` runs
  // nothing, and neither does leaving with Esc, so neither is kept. A tab's number is no search: it is another tab's next
  // time.
  remember() {
    const next = tabNumber(this.query) ? this.history : record(this.history, this.query);
    if (next !== this.history) {
      this.history = next;
      localStorage.setItem(HISTORY, JSON.stringify(next));
    }
    this.histAt = null;
    this.histDraft = null;
  }

  // ctrl+p and ctrl+n: the box shows a remembered query, and the list is redrawn now, not on Enter. Only the query moves:
  // the selected row stays selected while the recalled list still has it, and the scroll stays where it was, redrawn only
  // as far as the new rows need — a row the list no longer has leaves the first one, the best match, as typing does. So
  // neither key ever moves the selection, which is ↑ ↓'s (and ctrl+j ctrl+k's) alone. Nothing changes when there is
  // nowhere to go: no history, or the oldest entry going back.
  recall(by, cx) {
    const next = step({ history: this.history, at: this.histAt, draft: this.histDraft, query: this.query }, by);
    if (!next) return false;
    this.histAt = next.at;
    this.histDraft = next.draft;
    if (next.value !== this.query) {
      const selected = this.pickable()[this.at];
      this.query = next.value;
      this.input.set_value(next.value);
      this.at = keepSelection(this.pickable(), selected?.id);
      this.following = true;
      cx.notify();
    }
    return true;
  }

  go(at, cx) {
    const pickable = this.pickable();
    const r = pickable[at];
    if (!r) return;
    if (r.kind === "earlier") {
      this.showEarlier = !this.showEarlier;
      this.following = true;
      this.at = Math.max(0, this.pickable().findIndex((x) => x.kind === "earlier"));
      this.input.focus();
      cx.notify();
      return;
    }
    this.remember();
    this.close();
    if (r.kind === "ctx") run("tab.select", { id: r.tab.id });
    else if (r.kind === "new") run("tab.new");
    else if (r.kind === "space") run("space.new", { machine: r.machine ?? "" });
  }

  // The tab's status in the leading column: the spinner while an agent works, a filled circle when the tab needs you or
  // is finished, a hollow one while it is idle, and nothing at all when the tab has no status. A mark that says nothing
  // (the dot this column used to draw) reads as a stray character; an empty column keeps every row's text at the same x.
  glyph(t, status) {
    const box = h_flex().w(MARKER).flex_none().items_center().justify_center();
    if (!status) return box;
    if (status === "working") return box.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
    const color = t[status] ?? t.dim;
    return box.child(div().size(8).rounded_full()
      .when(status === "idle", (d) => d.border_1().border_color(color))
      .when(status !== "idle", (d) => d.bg(color)));
  }

  // One row, in the columns `cols` gives: the marker, the name, the status, the space/path and who is in the tab. Every
  // column but the marker has a width of its own and truncates, so no cell can paint over the one beside it, and the
  // name is never squeezed by a neighbour's text. The lead of a group is drawn in the same columns as its rows, so a
  // space's name sits over the names of the tabs under it.
  row(r, on, t, pickable, cols, number) {
    const gap = ROW.gap;
    if (r.kind === "head") {
      return h_flex().mx(ROW.margin).px(ROW.pad).h(boxOf(r)).pt(10).pb(3).items_center().text_size(11).font_semibold().text_color(t.dim)
        .child(div().w(MARKER + gap).flex_none()
          .child(h_flex().size(18).rounded(5).bg(spaceColor(t, r.space)).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(r.space.name))))
        .child(h_flex().min_w(0).flex_1().gap(6).items_center()
          .child(div().min_w(0).truncate().child(r.space.name))
          .when(Boolean(r.space.machine), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(`on ${r.space.machine}`))));
    }
    if (r.kind === "earlier") {
      return h_flex().id("cc-picker-earlier").mx(ROW.margin).px(ROW.pad).mt(aboveOf(r)).h(boxOf(r)).gap(gap).items_center()
        .border_t(1).border_color(t.border).text_size(12).text_color(t.dim).cursor_pointer()
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(click((_e, cx) => this.go(pickable.indexOf(r), cx)))
        .child(div().w(MARKER).flex_none().child(this.showEarlier ? "▾" : "▸"))
        .child(div().min_w(0).truncate().child(`earlier: ${r.count} quiet space${r.count > 1 ? "s" : ""}`));
    }
    if (r.kind === "new" || r.kind === "space") {
      return h_flex().id(`cc-picker-${r.id}`).mx(ROW.margin).when(aboveOf(r) > 0, (el) => el.mt(aboveOf(r))).px(ROW.pad).h(boxOf(r)).items_center().rounded(7).gap(gap)
        .text_color(t.muted).cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click(click((_e, cx) => this.go(pickable.indexOf(r), cx)))
        .child(div().w(MARKER).flex_none().child("+"))
        .child(div().min_w(0).truncate().child(r.label));
    }
    const color = r.tab.status === "blocked" ? t.blocked : r.tab.status === "done" ? t.done : null;
    const badge = r.tab.status === "blocked" ? "needs you" : r.tab.status === "done" ? "finished" : "";
    return h_flex().id(`cc-picker-${r.tab.id}`).mx(ROW.margin).px(ROW.pad).h(boxOf(r)).rounded(7).gap(gap).items_center().cursor_pointer().relative()
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(click((_e, cx) => this.go(pickable.indexOf(r), cx)))
      // In the row's left padding, so the columns keep their widths.
      .when(number > 0, (el) => el.child(div().absolute().left(2).text_size(10).text_color(t.dim).child(String(number))))
      .child(this.glyph(t, r.tab.status))
      .child(div().w(cols.name).flex_none().min_w(0).truncate().text_color(t.foreground).when(r.here, (d) => d.font_semibold()).child(r.tab.name))
      .child(div().w(cols.status).flex_none().min_w(0).truncate().text_size(11).when(Boolean(color), (d) => d.text_color(color)).child(badge))
      // The space/path column: the space, then what the row matched, each in a cell of its own so a long space name
      // cannot eat the match (and the match cannot hide in a truncated space name). The "›" and its text are both
      // inside the match cell's width, so the column is exactly `cols.where` wide however long either one is.
      .when(cols.whereSpace > 0, (el) => el.child(h_flex().w(cols.where).flex_none().gap(ROW.whereGap).items_center()
        .child(div().w(cols.whereSpace).flex_none().min_w(0).truncate().text_size(11).text_color(t.dim).child(r.where?.space ?? ""))
        .when(cols.whereMachine > 0, (d) => d.child(div().w(cols.whereMachine).flex_none().min_w(0).truncate().text_size(10).text_color(t.dim)
          .when(Boolean(r.where?.machine), (c) => c.tooltip(`on ${r.where.machine}`))
          .child(r.where?.machine ?? "")))
        .when(Boolean(cols.whereMatch) && Boolean(r.where?.match), (d) => d
          .child(h_flex().w(cols.whereMatch).flex_none().gap(ROW.whereGap).items_center()
            .child(div().w(cols.whereSep).flex_none().text_size(11).text_color(t.dim).child("›"))
            .child(div().w(cols.whereText).flex_none().min_w(0).truncate().text_size(11).text_color(t.dim).child(r.where.match))))))
      .when(cols.who > 0, (el) => el.child(h_flex().w(cols.who).flex_none().gap(4).items_center()
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child(r.who))
        .when(r.team > 0, (d) => d.child(div().flex_none().text_size(11).text_color(t.dim).child(`+${r.team}`)))));
  }

  render() {
    const t = theme();
    if (this.confirmation) return this.renderConfirmation(t);
    const { rows, matched, hasMachine, numbered } = this.rows();
    const pickable = rows.filter((r) => r.kind !== "head");
    // Opens on where you are, and on the best match once something is typed.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.here));
    this.at = Math.min(this.at, Math.max(0, pickable.length - 1));
    const sel = pickable[this.at];
    const place = selectedPlace(sel);
    // One continuous strip under the search box: rows at a fixed height, at most 320 px of them, scrolled only as far
    // as it takes to keep the selected row in view, so ↑ and ↓ can't run the selection off the list. Its height never
    // depends on the rows it holds, so a filtered list comes back into the same window.
    const height = 320;
    const { tops, total } = strip(rows);
    this.scroll = this.following
      ? scrollToSelection({ rows, tops, total, selectable: pickable, at: this.at, scroll: this.scroll, height })
      : clampScroll(this.scroll, total, height);
    // Only the rows in view are drawn: the list is a window over the strip.
    const { first, last, lead } = visibleWindow({ rows, tops, total, scroll: this.scroll, height });
    const drawn = rows.slice(first, last);
    // While a query is in, every tab row was ranked, so the space/path column has something to say on each of them; the
    // grouped list says the space on its lead row instead. `rowColumns` turns the list's width into the widths.
    const searching = rows.some((r) => r.kind === "ctx" && r.where !== undefined);
    const cols = rowColumns(this.listWidth, { searching, remote: hasMachine });

    return v_flex()
      .id("cc-picker")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (e.modifiers.control && !e.modifiers.shift && !e.modifiers.alt && !e.modifiers.platform) {
          if (k === "y" && place?.terminal) {
            cx.stop_propagation();
            return this.copyTerminal(place.terminal, cx);
          }
          if (k === "d") {
            cx.stop_propagation();
            if (!e.is_held && place?.terminal) this.askToClose(sel);
            return;
          }
        }
        // Herdr binds neither key, and the box's own keys don't either, so both are the history's while the picker is
        // open — and they only ever move the query: ↑ ↓, ctrl+j and ctrl+k are the selection's.
        if (e.modifiers.control && !e.modifiers.shift && !e.modifiers.alt && (k === "p" || k === "n")) {
          this.recall(k === "p" ? -1 : 1, cx);
          cx.stop_propagation();
          return;
        }
        if (!pickable.length) return;
        // ↑ ↓ and ctrl+j ctrl+k are one step of one function, so the arrows and the vim keys cannot disagree: same ends
        // (both wrap), same list (the folded `earlier` row and the new tab/new space rows included), and the render keeps
        // the row they land on in the window exactly as the wheel does. Nothing else answers to the two letter keys in
        // Herdr or in the box this Herdr ships, so they are the picker's while it is open; Enter is still the box's.
        const by = selectionStep(e);
        if (!by) return;
        this.at = moveSelection({ at: this.at, length: pickable.length, by });
        this.following = true;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…"))
        .child(div().id("cc-picker-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(click(() => this.close())).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .when(Boolean(this.query.trim()) && !matched, (el) => el.child(div().px(10).text_size(12).text_color(t.dim)
        .child(`No tab matches “${this.query.trim()}”`)))
      // The selected terminal's place, full and independent of the scrolling list: the space's heading can be out of
      // the window, and a machine cell in a ranked row can truncate two machines of a shared prefix alike.
      .when(Boolean(place), (el) => el.child(h_flex().id("cc-picker-place").flex_none().h(18).px(10).gap(6).items_center().text_size(11)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(place.space))
        // Remote terminal IDs already include the machine. A mod-only tab still needs its machine label.
        .when(!place.terminal && Boolean(place.machine), (d) => d.child(div().flex_none().text_color(t.dim).child(`on ${place.machine}`)))
        .when(Boolean(place.terminal), (d) => d.child(div().id("cc-picker-copy-id").flex_none().px(4).rounded(4)
          .cursor_pointer().text_color(this.copied === place.terminal ? t.done : t.foreground).hover((s) => s.bg(t.hover))
          .tooltip(`Copy ${place.terminal} (Ctrl+Y)`).on_click(click((_e, cx) => this.copyTerminal(place.terminal, cx)))
          .child(place.terminal)))))
      .child(
        v_flex()
          .id("cc-picker-list")
          .h(Math.min(height, total))
          .min_h(0)
          .flex_none()
          .mb(6)
          .when(total > height, (el) => el.overflow_hidden().on_scroll_wheel((e, cx) => {
            this.scroll = clampScroll(this.scroll - e.delta.y, total, height);
            // The selection comes with it, or the next render would scroll straight back to where it was.
            if (this.following) this.at = selectionAlongWheel({ rows, tops, selectable: pickable, at: this.at, scroll: this.scroll, height });
            cx.notify();
          }))
          // The row columns are worked out from this width: window px, so the zoom is taken out first.
          .on_size_change((size, cx) => {
            const width = size.width / (Number(settings()?.zoom) || 1);
            if (width > 0 && width !== this.listWidth) {
              this.listWidth = width;
              cx.notify();
            }
          })
          .when(lead > 0, (el) => el.child(div().h(lead).flex_none()))
          .children(drawn.map((r) => this.row(r, r === sel, t, pickable, cols, numbered.indexOf(r) + 1))),
      );
  }
}
