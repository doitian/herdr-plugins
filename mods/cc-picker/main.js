// Cmd+P, fuzzy. Herdr's own Go to… in the same popup, with a search box that finds a tab by any part of what it is —
// its name, its folder, its branch, its space or machine, its agents — instead of one exact substring, and picks the
// best match first. It lists and does what Herdr's picker lists and does: a row per tab under the space it is in, busy
// spaces first, quiet ones folded under "earlier", new tab and new space here or on a connected machine, ↑ ↓ (and, as in
// vim, ctrl+j and ctrl+k) and Enter, ctrl+d closes the tab, ctrl+p and ctrl+n step through the last ten searches, Esc
// leaves. install.mjs binds cmd-p to it and keeps Herdr's own picker on cmd-alt-p.
//
// The rows and the matching are rows.js and fuzzy.js, the searches it remembers history.js; this file draws them.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, terminals, panes, run, hc, theme, props, closeOverlay, shared, setShared } from "herdr";
import { buildRows, arrange, clampScroll, keepSelection, moveSelection, scrollToSelection, selectionAlongWheel, selectionStep, strip, visibleWindow } from "./rows.js";
import { entries, record, step, KEY as HISTORY } from "./history.js";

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
    this.query = "";
    this.showEarlier = false;
    this.machines = [];
    this.at = null;
    this.scroll = 0;
    // The last ten searches, and where ctrl+p and ctrl+n are in them: `histAt` null means nothing recalled, and
    // `histDraft` is what the box held before the first step.
    this.history = entries(localStorage.getItem(HISTORY));
    this.histAt = null;
    this.histDraft = null;
    this.input = InputState.new({ placeholder: "Go to a tab: any part of its name, folder, branch or agent" });
    this.input.on("change", (_e, cx) => {
      const value = this.input.value();
      // Typing starts the list over at its best match. A value this file wrote itself — a recalled query — is already
      // `this.query`, so the row the recall chose (and the scroll it kept) stands; the box's `set_value` emits no
      // `change` at all, and this is what keeps it so if it ever does.
      const typed = value !== this.query;
      this.query = value;
      if (typed) {
        this.at = 0;
        this.scroll = 0;
      }
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.at, cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
    // The machines to offer "new space on …" for, as Herdr's picker asks hc for them.
    cx.spawn(async (cx) => {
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

  // The rows to draw, and how many tabs among them the query keeps.
  rows() {
    const base = buildRows({ spaces: spaces(), terminals: terminals(), agents: agents(), panes: panes() }, { machines: this.machines });
    return arrange(base, { query: this.query, showEarlier: this.showEarlier });
  }

  pickable() {
    return this.rows().rows.filter((r) => r.kind !== "head");
  }

  // The query a row was chosen by has run: it goes to the front of the searches remembered. Unfolding `earlier` runs
  // nothing, and neither does leaving with Esc, so neither is kept.
  remember() {
    const next = record(this.history, this.query);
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

  glyph(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    return div().w(12).flex_none().text_color(t[status] ?? t.dim).child(status === "idle" ? "○" : status ? "●" : "·");
  }

  row(r, on, t, pickable) {
    if (r.kind === "head") {
      return h_flex().px(10).pt(10).pb(3).gap(8).items_center().text_size(11).font_semibold().text_color(t.dim)
        .child(h_flex().size(18).rounded(5).bg(spaceColor(t, r.space)).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(r.space.name)))
        .child(r.space.name);
    }
    if (r.kind === "earlier") {
      return h_flex().id("cc-picker-earlier").mt(6).px(10).py(6).border_t(1).border_color(t.border).text_size(12).text_color(t.dim).cursor_pointer()
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.go(pickable.indexOf(r), cx))
        .child(`earlier: ${r.count} quiet space${r.count > 1 ? "s" : ""} ${this.showEarlier ? "▴" : "▾"}`);
    }
    if (r.kind === "new" || r.kind === "space") {
      return h_flex().id(`cc-picker-${r.id}`).mx(4).when(r.kind === "new", (el) => el.mt(4)).px(10).h(32).items_center().rounded(7).gap(8)
        .text_color(t.muted).cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.go(pickable.indexOf(r), cx))
        .child(div().w(12).child("+"))
        .child(r.label);
    }
    // A row found by a query says which space it is in, since the space's own row is not above it; one found by
    // something the title doesn't show says what that was.
    const searching = r.why !== undefined;
    return h_flex().id(`cc-picker-${r.tab.id}`).mx(4).px(10).h(32).rounded(7).gap(10).items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.go(pickable.indexOf(r), cx))
      .child(this.glyph(t, r.tab.status))
      .child(h_flex().flex_1().min_w(0).items_center().gap(8)
        .when(searching, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(r.space.name)))
        .child(div().truncate().text_color(t.foreground).when(r.here, (d) => d.font_semibold()).child(r.tab.name)))
      .when(r.tab.status === "blocked", (el) => el.child(div().text_size(11).text_color(t.blocked).child("needs you")))
      .when(r.tab.status === "done", (el) => el.child(div().text_size(11).text_color(t.done).child("finished")))
      .when(r.why, (el) => el.child(div().max_w(200).truncate().text_size(11).text_color(t.dim).child(r.why)))
      .child(div().text_size(11).text_color(t.dim).child(r.who + (r.team ? `  +${r.team}` : "")));
  }

  render() {
    const t = theme();
    const { rows, matched } = this.rows();
    const pickable = rows.filter((r) => r.kind !== "head");
    // Opens on where you are, and on the best match once something is typed.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.here));
    this.at = Math.min(this.at, Math.max(0, pickable.length - 1));
    const sel = pickable[this.at];
    // One continuous strip under the search box: rows at a fixed height, at most 320 px of them, scrolled only as far
    // as it takes to keep the selected row in view, so ↑ and ↓ can't run the selection off the list. Its height never
    // depends on the rows it holds, so a filtered list comes back into the same window.
    const height = 320;
    const { tops, total } = strip(rows);
    this.scroll = scrollToSelection({ rows, tops, total, selectable: pickable, at: this.at, scroll: this.scroll, height });
    // Only the rows in view are drawn: the list is a window over the strip.
    const { first, last, lead } = visibleWindow({ rows, tops, total, scroll: this.scroll, height });
    const drawn = rows.slice(first, last);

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
        if (by) this.at = moveSelection({ at: this.at, length: pickable.length, by });
        else if (k === "d" && e.modifiers.control) {
          if (sel?.kind === "ctx") {
            this.close();
            run("tab.close", { id: sel.tab.id });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…"))
        .child(div().id("cc-picker-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.close()).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .when(Boolean(this.query.trim()) && !matched, (el) => el.child(div().px(10).text_size(12).text_color(t.dim)
        .child(`No tab matches “${this.query.trim()}”`)))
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
            this.at = selectionAlongWheel({ rows, tops, selectable: pickable, at: this.at, scroll: this.scroll, height });
            cx.notify();
          }))
          .when(lead > 0, (el) => el.child(div().h(lead).flex_none()))
          .children(drawn.map((r) => this.row(r, r === sel, t, pickable))),
      );
  }
}
