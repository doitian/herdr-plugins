// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { score, startsWord, words } from "../mods/cc-picker/fuzzy.js";
import { HEIGHT, MARKER, ROW, aboveOf, arrange, boxOf, buildRows, clampScroll, heightOf, keepSelection, moveSelection, newRows, rowColumns, scrollToSelection, selectionAlongWheel, selectionStep, selectedPlace, spaceUrgency, strip, tabNumber, visibleWindow } from "../mods/cc-picker/rows.js";

const tab = (id, name, more = {}) => ({
  id, index: 1, name, named: true, active: false, status: null, panes: 1, zoomed: false, settled: false,
  settled_at: null, changed_at: null, working_since: null, ...more,
});
const space = (id, name, tabs, more = {}) => ({
  id, index: 1, name, named: true, folder: "", machine: null, branch: null, active: false, status: null, tabs, ...more,
});
const pane = (paneTab, more = {}) => ({
  pane: `p-${paneTab}`, terminal: `t-${paneTab}`, tab: paneTab, title: null, name: null, cwd: null, branch: null,
  status: null, app: null, program: { key: "shell", name: "zsh" }, focused: false, zoomed: false, movable: true,
  program_background: null, ...more,
});
const agent = (address, tabId, name, more = {}) => ({
  address, pane: `p-${tabId}`, space: "s1", space_name: "", tab: tabId, tab_index: 1, tab_name: "", status: "idle",
  since: null, app: null, program: { key: "claude", name }, title: "", pane_name: null, seq: 0, pinned: false,
  focused: false, ...more,
});

// Herdr as the picker reads it: a working space on this computer, a blocked one on a machine, and a quiet one.
function world() {
  return {
    spaces: [
      space("s1", "herdr-plugins", [tab("t1", "fuzzy-picker"), tab("t2", "docs", { status: "done" })],
        { folder: "/Users/ian/codebase/herdr-plugins", active: true }),
      space("s2", "platform", [tab("t3", "3")], { machine: "d7l", status: "blocked", branch: "sc-15226-backoffice" }),
      space("s3", "quiet", [tab("t4", "4")]),
    ],
    agents: [agent("t1", "t1", "Claude Code"), agent("d7l/t3", "t3", "pi", { space: "s2" })],
    panes: [
      pane("t1", { title: "sc-15226 backoffice mcp", name: "review", cwd: "/Users/ian/.herdr/worktrees/platform/sc-15226-backoffice", branch: "sc-15226-backoffice" }),
      pane("t3", { cwd: "/home/ian/codebase/gradual-platform", branch: "main", program: { key: "pi", name: "pi" } }),
      pane("t4", { cwd: "/home/ian/notes" }),
    ],
    terminals: [
      { address: "t1", parent: null, state: "live" },
      { address: "t1a", parent: "t1", state: "live" },
      { address: "t1b", parent: "t1a", state: "live" },
      { address: "t3", parent: null, state: "live" },
      { address: "t0", parent: null, state: "dead" },
    ],
  };
}
const machines = ["d7l"];

test("a query is found by its characters in order, and nothing else", () => {
  assert.equal(score("", "anything"), 0);
  assert.equal(score("x", ""), null);
  assert.equal(score("toolong", "sh"), null);
  assert.equal(score("bfc", "backoffice-feature-flag"), score("bfc", "backoffice-feature-flag"));
  assert.ok(score("bfc", "backoffice-feature-flag") > 0);
  assert.equal(score("cbf", "backoffice-feature-flag"), null);
  assert.equal(score("zzz", "backoffice-feature-flag"), null);
});

test("characters are matched as whole Unicode code points", () => {
  assert.equal(score("🚀", "😁🪀"), null);
  assert.ok(score("🚀", "launch🚀") > 0);
  assert.ok(score("😁🪀", "😁🪀") > 0);
  assert.equal(score("🪀😁", "😁🪀"), null);
});

test("case is converted over the whole string, so final sigma matches", () => {
  assert.ok(score("ΟΣ", "ΟΣ") > score("ΟΣ", "ΟΣ-more"));
  assert.ok(score("ος", "ΟΣ") > 0);
  assert.equal(score("ΟΣ", "οσ-other"), null);
});

test("case is not part of it, in the query or in the tab", () => {
  assert.equal(score("SC-15", "sc-15226-backoffice"), score("sc-15", "SC-15226-backoffice"));
  assert.ok(score("Bofc", "backoffice") > 0);
});

test("a word's start scores above the middle of one, and a tight match above a scattered one", () => {
  assert.ok(score("ps", "pane split") > score("ps", "apps"));
  assert.ok(score("pick", "picker") > score("pick", "p-i-c-k"));
  assert.ok(score("ab", "abxx") > score("ab", "xxab"));
  assert.ok(startsWord("pane split", 5));
  assert.ok(startsWord("backOffice", 4));
  assert.ok(!startsWord("apps", 2));
  assert.ok(startsWord("mods/cc-picker", 5));
});

test("a match spread over the whole text is still found, below a tighter one", () => {
  const scattered = score("abc", "a-123456789-b-123456789-c");
  assert.ok(scattered !== null && scattered > 0);
  assert.ok(scattered < score("abc", "abc"));
});

test("text that is the query, or starts with it, comes first", () => {
  assert.ok(score("go", "go") > score("go", "go-to"));
  assert.ok(score("go", "go-to") > score("go", "ago"));
});

test("the query is read as words, each of which has to be found", () => {
  assert.deepEqual(words("  Docs   Fuzzy "), ["docs", "fuzzy"]);
  assert.deepEqual(words(""), []);
});

test("without a query it is Herdr's own list: a space's rows under its name, quiet ones folded, then new work", () => {
  const { rows, matched } = arrange(buildRows(world(), { machines }), {});
  assert.deepEqual(rows.map((r) => r.kind), ["head", "ctx", "earlier", "new", "space", "space"]);
  assert.equal(rows[0].space.id, "s2");
  assert.equal(rows[1].tab.id, "t3");
  assert.equal(rows[2].count, 2);
  assert.deepEqual(rows.slice(3).map((r) => r.label), ["new tab", "new space", "new space on d7l"]);
  // The one tab that is drawn above the fold: the quiet space's row is the "earlier" row until it is out.
  assert.equal(matched, 1);
  assert.deepEqual(rows.map((r) => HEIGHT[r.kind] > 0), rows.map(() => true));
});

test("a quiet space is listed once they are out, and the row that unfolds them stays", () => {
  const { rows } = arrange(buildRows(world(), { machines }), { showEarlier: true });
  assert.deepEqual(rows.map((r) => r.id), [
    "head:s2", "ctx:t3", "earlier",
    "head:s1", "ctx:t1", "ctx:t2",
    "head:s3", "ctx:t4",
    "new", "space", "space:d7l",
  ]);
  assert.equal(rows.find((r) => r.kind === "earlier").count, 2);
});

test("a space that needs you is listed before one that works", () => {
  const data = world();
  data.spaces[0].status = "working";
  const { rows } = arrange(buildRows(data, { machines }));
  assert.equal(rows[0].kind, "head");
  assert.equal(rows[0].space.status, "blocked");
  const heads = rows.filter((r) => r.kind === "head").map((r) => r.space.id);
  assert.deepEqual(heads, ["s2", "s1"]);
});

const headIds = (rows) => rows.filter((r) => r.kind === "head").map((r) => r.space.id);

test("spaces that need you come first, then finished ones, then the rest", () => {
  const spaces = [
    space("idle", "idle", [tab("a", "a")], { status: "idle" }),
    space("mixed", "mixed", [tab("b", "b", { status: "working" })], { status: "working" }),
    space("working", "working", [tab("c", "c")], { status: "working" }),
    space("done", "done", [tab("d", "d")], { status: "done" }),
    space("blocked", "blocked", [tab("e", "e")], { status: "blocked" }),
  ];
  const agents = [
    agent("t1", "b", "pi", { space: "mixed", status: "working" }),
    agent("t2", "b", "pi", { space: "mixed", status: "done" }),
  ];
  assert.deepEqual(headIds(arrange(buildRows({ spaces, agents })).rows), ["blocked", "mixed", "done", "idle", "working"]);

  const urgency = spaceUrgency({ spaces, agents });
  spaces[0].status = "done";
  assert.deepEqual(headIds(arrange(buildRows({ spaces, agents }, { urgency })).rows), ["blocked", "mixed", "done", "idle", "working"],
    "the order taken when the picker opened stands");
});

test("the tab you are in is listed even when its space is quiet, after the busy spaces", () => {
  const data = world();
  data.spaces[0].tabs[0].active = true;
  const { rows } = arrange(buildRows(data, { machines }));
  assert.deepEqual(headIds(rows), ["s2", "s1"]);
  assert.ok(rows.some((r) => r.here));
  assert.equal(rows.find((r) => r.kind === "earlier").count, 1);
});

test("a single digit keeps the list whole and picks the tab with that number", () => {
  const spaces = [space("s", "s", Array.from({ length: 12 }, (_, i) => tab(`n${i + 1}`, `n${i + 1}`)), { status: "idle" })];
  const base = buildRows({ spaces }, { machines });
  const whole = arrange(base);
  assert.deepEqual(whole.numbered.map((r) => r.tab.id), ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9"]);
  assert.deepEqual(arrange(base, { query: "3" }), whole);
  assert.equal(tabNumber("3"), 3);
  for (const query of ["", "0", "12", "3a", "1 2"]) assert.equal(tabNumber(query), 0, query);
  assert.deepEqual(arrange(base, { query: "12" }).numbered, [], "search results have no numbers");
});

test("a digit no tab has is searched for", () => {
  const spaces = [space("s", "s", [tab("a", "issue-7"), tab("b", "docs")], { status: "idle" })];
  const { rows, numbered } = arrange(buildRows({ spaces }), { query: "7" });
  assert.deepEqual(rows.filter((r) => r.kind === "ctx").map((r) => r.tab.id), ["a"]);
  assert.deepEqual(numbered, []);
});

test("a row is found by its name, its space, its machine, its agents, its folder, its branch and its panes", () => {
  const { rows } = arrange(buildRows(world(), { machines }), { showEarlier: true });
  const fields = (id) => rows.find((r) => r.id === id).fields.map((f) => f.text);
  const first = fields("ctx:t1");
  for (const text of ["fuzzy-picker", "herdr-plugins", "Claude Code", "sc-15226-backoffice", "/Users/ian/.herdr/worktrees/platform/sc-15226-backoffice", "review", "sc-15226 backoffice mcp"]) {
    assert.ok(first.includes(text), `${text} in ${first}`);
  }
  assert.ok(fields("ctx:t3").includes("d7l"));
});

test("a tab says who is in it and how many work under them", () => {
  const { rows } = arrange(buildRows(world(), { machines }), { showEarlier: true });
  const row = rows.find((r) => r.id === "ctx:t1");
  assert.equal(row.who, "Claude Code");
  assert.equal(row.team, 2);
  assert.equal(row.here, false);
  assert.equal(rows.find((r) => r.id === "ctx:t2").team, 0);
});

test("typing narrows to the tabs that match, best first, with the space they are in said beside them", () => {
  const base = buildRows(world(), { machines });
  const { rows, matched } = arrange(base, { query: "backoffice" });
  assert.equal(matched, 1);
  assert.equal(rows[0].id, "ctx:t1");
  assert.equal(rows[0].why, "sc-15226-backoffice");
  assert.ok(rows.every((r) => r.kind !== "head"), "no space headings while searching");
});

test("what matched is said on the row that matched it, and nothing is said when it was the tab's own name", () => {
  const base = buildRows(world(), { machines });
  // Found by its name: the row says its space instead, which is how two tabs called "1" are told apart.
  assert.equal(arrange(base, { query: "fuzzy" }).rows[0].why, null);
  assert.equal(arrange(base, { query: "fuzzy" }).rows[0].space.name, "herdr-plugins");
  assert.equal(arrange(base, { query: "worktrees" }).rows[0].why, "platform/sc-15226-backoffice");
  assert.equal(arrange(base, { query: "claude" }).rows[0].why, "Claude Code");
  assert.equal(arrange(base, { query: "d7l" }).rows[0].why, "d7l");
});

test("a tab's own name beats the same word in someone's folder", () => {
  const data = world();
  data.panes.push(pane("t2", { cwd: "/Users/ian/codebase/docs-site" }));
  const { rows } = arrange(buildRows(data, { machines }), { query: "docs" });
  assert.equal(rows[0].id, "ctx:t2");
  assert.equal(rows[0].why, null);
  assert.equal(rows[0].space.name, "herdr-plugins");
});

test("every word has to be found, in whichever field holds it", () => {
  const base = buildRows(world(), { machines });
  // "docs" is the tab's name, "claude" its neighbour's agent: one row holds both words.
  assert.equal(arrange(base, { query: "fuzzy claude" }).rows[0].id, "ctx:t1");
  assert.equal(arrange(base, { query: "docs herdr-plugins" }).rows[0].id, "ctx:t2");
  assert.equal(arrange(base, { query: "docs nvim" }).matched, 0);
});

test("new work is listed whatever is typed, and found by its words too", () => {
  const base = buildRows(world(), { machines });
  const none = arrange(base, { query: "zzz" });
  assert.equal(none.matched, 0);
  assert.deepEqual(none.rows.map((r) => r.id), ["new", "space", "space:d7l"]);
  const typed = arrange(base, { query: "space" });
  const ids = typed.rows.map((r) => r.id);
  assert.ok(ids.indexOf("space") < ids.indexOf("new") && ids.indexOf("space:d7l") < ids.indexOf("new"), "the rows for new work come first: " + ids);
  assert.equal(new Set(ids).size, ids.length, "no row twice");
  const machine = arrange(base, { query: "d7l" }).rows.map((r) => r.id);
  assert.deepEqual(machine.slice(0, 2).sort(), ["ctx:t3", "space:d7l"], "the tab on that machine and a new space there");
  assert.ok(machine.indexOf("space:d7l") < machine.indexOf("space"), "both before the rows that did not match");
});

test("rows that match as well as each other keep Herdr's order", () => {
  const { rows } = arrange(buildRows(world(), { machines }), { query: "herdr-plugins" });
  const ids = rows.map((r) => r.id).filter((id) => id.startsWith("ctx:"));
  assert.deepEqual(ids, ["ctx:t1", "ctx:t2"]);
});

// ↑ ↓ and the vim keys ctrl+j ctrl+k are one step: the same direction from the same function, so one cannot move the
// selection where the other would not.
const key = (name, modifiers = {}) => ({ key: name, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...modifiers } });
const ctrl = { control: true };

test("ctrl+j steps down and ctrl+k up, exactly where ↓ and ↑ step", () => {
  assert.equal(selectionStep(key("down")), 1);
  assert.equal(selectionStep(key("j", ctrl)), 1);
  assert.equal(selectionStep(key("up")), -1);
  assert.equal(selectionStep(key("k", ctrl)), -1);
  // The arrows keep their old rule: a modifier held alongside does not stop them.
  assert.equal(selectionStep(key("down", { control: true, alt: true })), 1);
  assert.equal(selectionStep(key("up", { shift: true })), -1);
});

test("a plain j or k is typed into the box, and other chords are nobody's step", () => {
  assert.equal(selectionStep(key("j")), 0);
  assert.equal(selectionStep(key("k")), 0);
  // ctrl+j and ctrl+k are the picker's only as the bare chord, as ctrl+p and ctrl+n are the history's.
  assert.equal(selectionStep(key("j", { control: true, shift: true })), 0);
  assert.equal(selectionStep(key("k", { control: true, alt: true })), 0);
  assert.equal(selectionStep(key("j", { control: true, platform: true })), 0);
  assert.equal(selectionStep(key("k", { platform: true })), 0);
  assert.equal(selectionStep(key("escape")), 0);
  assert.equal(selectionStep(key("p", ctrl)), 0, "the history's keys are not steps");
  assert.equal(selectionStep(key("d", ctrl)), 0, "nor is close the tab's");
  assert.equal(selectionStep({}), 0);
});

test("a step wraps at both ends, as the arrows always have", () => {
  assert.equal(moveSelection({ at: 0, length: 3, by: 1 }), 1);
  assert.equal(moveSelection({ at: 2, length: 3, by: 1 }), 0, "down from the last row is the first");
  assert.equal(moveSelection({ at: 0, length: 3, by: -1 }), 2, "up from the first row is the last");
  assert.equal(moveSelection({ at: 1, length: 3, by: -1 }), 0);
  // A list of one row stays on it, and a list of none has nowhere to go.
  assert.equal(moveSelection({ at: 0, length: 1, by: 1 }), 0);
  assert.equal(moveSelection({ at: 0, length: 1, by: -1 }), 0);
  assert.equal(moveSelection({ at: 0, length: 0, by: 1 }), 0);
  assert.equal(moveSelection({ at: 4, length: 0, by: -1 }), 0);
  assert.equal(moveSelection({}), 0);
});

// The folded `earlier` row and the new tab/new space rows are steps of the same list as the tabs, whichever key took them:
// walking the whole list with ctrl+j or ctrl+k visits exactly the rows ↓ and ↑ visit, in the same order.
test("ctrl+j and ctrl+k walk the tab rows, earlier and the rows for new work, as the arrows do", () => {
  const { rows } = arrange(buildRows(world(), { machines }), {});
  const pickable = rows.filter((r) => r.kind !== "head");
  const kinds = pickable.map((r) => r.kind);
  assert.ok(kinds.includes("earlier"), "the quiet space is folded under earlier: " + kinds);
  assert.deepEqual(kinds.slice(-3), ["new", "space", "space"], "new work is at the end of the list");
  const walk = (name) => {
    const seen = [];
    let at = 0;
    for (let i = 0; i < pickable.length; i++) {
      at = moveSelection({ at, length: pickable.length, by: selectionStep(key(name, ctrl)) });
      seen.push(pickable[at].id);
    }
    // The last step is back on the first row, since the list is exactly one lap long.
    assert.equal(at, 0, `${name} came back round to the first row`);
    return seen;
  };
  assert.deepEqual(walk("j"), walk("down"));
  assert.deepEqual(walk("k"), walk("up"));
  const ids = walk("j");
  for (const id of ["earlier", "new", "space", "space:d7l"]) assert.ok(ids.includes(id), `ctrl+j reaches ${id}`);
});

// A recalled search moves the query, not the selection: the row that was selected stays selected while the new list
// still has it, wherever it now ranks, and the first row is only for a row the query has filtered out.
test("a recalled query keeps the selected row when the list still has it", () => {
  const base = buildRows(world(), { machines });
  const before = arrange(base, { showEarlier: true }).rows.filter((r) => r.kind !== "head");
  // The docs tab, selected while nothing is typed, is not first once a query ranks the two tabs of its space.
  assert.equal(before[keepSelection(before, "ctx:t2")].id, "ctx:t2");
  const after = arrange(base, { query: "herdr-plugins" }).rows.filter((r) => r.kind !== "head");
  assert.equal(after[0].id, "ctx:t1", "the best match is another row");
  assert.equal(after[keepSelection(after, "ctx:t2")].id, "ctx:t2");
  assert.ok(keepSelection(after, "ctx:t2") > 0, "kept where it ranks, not moved to the first row");
  // A row the query drops leaves the first row, the best match, as typing does.
  assert.equal(after.every((row) => row.id !== "ctx:t3"), true);
  assert.equal(keepSelection(after, "ctx:t3"), 0);
  // No row at all, or a list with nothing in it.
  assert.equal(keepSelection(after, undefined), 0);
  assert.equal(keepSelection([], "ctx:t2"), 0);
});

test("the rows for new work name the machines they were given", () => {
  assert.deepEqual(newRows().map((r) => r.label), ["new tab", "new space"]);
  assert.deepEqual(newRows(["d7l", "vps"]).map((r) => r.label), ["new tab", "new space", "new space on d7l", "new space on vps"]);
  assert.equal(newRows(["d7l"])[2].machine, "d7l");
  assert.equal(newRows()[1].machine, null);
});

// A list taller than the window: one space with twenty tabs, then the rows for new work.
function many() {
  const tabs = Array.from({ length: 20 }, (_, i) => tab(`t${i}`, String(i + 1)));
  const { rows } = arrange(buildRows({ spaces: [space("s1", "big", tabs, { status: "idle" })] }), {});
  return { rows, selectable: rows.filter((r) => r.kind !== "head") };
}
const TOP = HEIGHT.head; // the space's heading, above its first tab

test("the strip knows where every row starts, and the rows a window holds", () => {
  const { rows } = many();
  const { tops, total } = strip(rows);
  assert.equal(tops[0], 0);
  assert.equal(tops[1], TOP);
  assert.equal(tops[2], TOP + 32);
  assert.equal(total, TOP + 20 * 32 + HEIGHT.new + HEIGHT.space);
  const window = visibleWindow({ rows, tops, total, scroll: 0, height: 320 });
  assert.equal(window.first, 0);
  assert.equal(window.lead, 0);
  assert.ok(tops[window.last - 1] < 320 && tops[window.last] >= 320, "the window ends at the first row below it");
  // Scrolled into the middle, nothing is hidden above the first row that is drawn.
  assert.equal(visibleWindow({ rows, tops, total, scroll: 100, height: 320 }).lead, 0);
  assert.equal(clampScroll(-20, total, 320), 0);
  assert.equal(clampScroll(9999, total, 320), total - 320);
});

test("the selection is kept in the window, moving the list as little as it takes", () => {
  const { rows, selectable } = many();
  const { tops, total } = strip(rows);
  const height = 320;
  const at = selectable.length - 1;
  const down = scrollToSelection({ rows, tops, total, selectable, at, scroll: 0, height });
  assert.ok(down > 0);
  assert.equal(down, tops[rows.indexOf(selectable[at])] + 32 - height);
  // Back to the first tab, the heading above it goes out of the window, since that is all it takes to show the tab.
  assert.equal(scrollToSelection({ rows, tops, total, selectable, at: 0, scroll: down, height }), TOP);
  // A list that fits needs no scrolling at all.
  assert.equal(scrollToSelection({ rows: rows.slice(0, 3), tops: tops.slice(0, 3), total: 95, selectable: selectable.slice(0, 1), at: 0, scroll: 0, height: 320 }), 0);
});

test("the wheel moves the list and takes the selection with it, so the next render keeps the wheel's offset", () => {
  const { rows, selectable } = many();
  const { tops, total } = strip(rows);
  const height = 320;
  const start = (at) => tops[rows.indexOf(selectable[at])];
  const inView = (at, scroll) => start(at) >= scroll && start(at) + (HEIGHT[selectable[at].kind] ?? 32) <= scroll + height;
  let at = 0, scroll = 0;
  // Five notches towards the end: the selection must come along every time, not stay where the render would drag it back.
  for (let i = 0; i < 5; i++) {
    scroll = clampScroll(scroll + 100, total, height);
    at = selectionAlongWheel({ rows, tops, selectable, at, scroll, height });
    assert.ok(at > 0, `notch ${i}: the selection came along`);
    assert.ok(inView(at, scroll), `notch ${i}: row ${at} is in the window`);
    assert.equal(scrollToSelection({ rows, tops, total, selectable, at, scroll, height }), scroll, `notch ${i}: the next render keeps the offset`);
  }
  assert.ok(scroll > 100, "the list kept moving past the first notch");
  // And back up from the end, to the very top.
  at = selectable.length - 1;
  scroll = clampScroll(total, total, height);
  while (scroll > 0) {
    scroll = clampScroll(scroll - 100, total, height);
    at = selectionAlongWheel({ rows, tops, selectable, at, scroll, height });
    assert.ok(inView(at, scroll), `row ${at} is in the window at ${scroll}`);
    assert.equal(scrollToSelection({ rows, tops, total, selectable, at, scroll, height }), scroll);
  }
  // The top of the list: the selection is wherever in the first window the wheel left it, and the list stops there.
  assert.equal(scroll, 0);
  assert.ok(inView(at, 0));
});

// The popup mod.json describes, and the width of the list inside its 18 px padding.
const POPUP = 640, LIST = POPUP - 36;

test("a row's box and the room above it add up to the height the strip gives it", () => {
  for (const kind of Object.keys(HEIGHT)) {
    const row = { kind };
    assert.equal(heightOf(row), HEIGHT[kind]);
    assert.equal(boxOf(row) + aboveOf(row), HEIGHT[kind], `${kind}: the box and the room above it are its height`);
  }
  // The row kinds whose room above is a gap, and the ones drawn edge to edge.
  assert.equal(aboveOf({ kind: "earlier" }), 6);
  assert.equal(aboveOf({ kind: "new" }), 4);
  assert.equal(aboveOf({ kind: "ctx" }), 0);
});

test("every column of a row is at one x, and the name takes what the others leave", () => {
  const cols = rowColumns(LIST, { searching: true });
  const inner = LIST - 2 * (ROW.pad + ROW.margin);
  const total = cols.marker + cols.name + cols.status + cols.where + cols.who + 4 * ROW.gap;
  assert.equal(total, inner, "the columns and their gaps are the row's own width");
  assert.equal(cols.marker, MARKER);
  assert.ok(cols.name >= ROW.name, `the name has ${cols.name} px`);
  // The name is the only flexible column: the others are the widths ROW gives, whichever row is drawn.
  assert.equal(cols.status, ROW.status);
  assert.equal(cols.who, ROW.who);
  // The space/path column is a space cell and a match cell, each with its own bound, so the space can never eat the
  // match however long the space's name is — and the match cell holds the "›" as well as its text, so what is drawn
  // cannot be wider than the column the model budgets.
  assert.equal(cols.whereSpace, ROW.whereSpace);
  assert.equal(cols.whereMatch, ROW.whereMatch);
  assert.equal(cols.where, ROW.whereSpace + ROW.whereGap + ROW.whereMatch);
  assert.equal(cols.whereSep, ROW.whereSep);
  assert.equal(cols.whereSep + ROW.whereGap + cols.whereText, cols.whereMatch, "the match cell is its glyph and its text");
  assert.ok(cols.whereText > 0);
  // The grouped list has no space/path column, and its name gets the room.
  const grouped = rowColumns(LIST, { searching: false });
  assert.equal(grouped.where, 0);
  assert.equal(grouped.whereSpace, 0);
  assert.equal(grouped.whereMachine, 0);
  assert.equal(grouped.name, cols.name + cols.where + ROW.gap);
  assert.equal(grouped.marker + grouped.name + grouped.status + grouped.who + 3 * ROW.gap, inner);
  // With a remote space in the list the column gains a machine cell of its own, and the space and who cells give it
  // the room, so the name still gets the same width.
  const remote = rowColumns(LIST, { searching: true, remote: true });
  assert.equal(remote.whereMachine, 56);
  assert.equal(remote.whereSpace, 60);
  assert.equal(remote.where, remote.whereSpace + ROW.whereGap + remote.whereMachine + ROW.whereGap + remote.whereMatch);
  assert.equal(remote.name, cols.name, "the name has the width it had without the machine cell");
  assert.ok(remote.name >= ROW.name);
  assert.equal(remote.marker + remote.name + remote.status + remote.where + remote.who + 4 * ROW.gap, inner);
});

test("a narrow popup gives up whole cells rather than squeezing the name", () => {
  const at = (popup) => rowColumns(popup - 36, { searching: true });
  const inner = (popup) => popup - 36 - 2 * (ROW.pad + ROW.margin);
  // The widths `README.md` states, so the drawing and the documentation cannot drift apart: the match goes first,
  // then who is in the tab, and the space — what tells a row in one space from a row in another — last.
  assert.equal(at(604).whereMatch, ROW.whereMatch);
  assert.equal(at(603).whereMatch, 0);
  assert.equal(at(536).who, ROW.who);
  assert.equal(at(535).who, 0);
  assert.equal(at(414).whereSpace, ROW.whereSpace);
  assert.equal(at(413).whereSpace, 0);
  // The space survives a width where who does not: a narrow popup still tells two spaces apart.
  assert.ok(at(500).whereSpace > 0 && at(500).who === 0);
  // A dropped match cell takes its "›" and its text with it, and leaves the budget where it was.
  assert.equal(at(603).whereSep, 0);
  assert.equal(at(603).whereText, 0);
  assert.equal(at(603).where, ROW.whereSpace);
  // Each step keeps the name at its minimum while there is a cell left to give, and the columns are the row's width.
  for (const popup of [640, 604, 603, 536, 535, 438, 414, 413, 316]) {
    const c = at(popup);
    const gaps = 2 + (c.whereSpace ? 1 : 0) + (c.who ? 1 : 0);
    assert.equal(c.marker + c.name + c.status + c.where + c.who + ROW.gap * gaps, inner(popup), `the columns are the row at ${popup}`);
    assert.ok(c.name >= ROW.name, `the name has ${c.name} px at ${popup}`);
  }
  // Nothing ever has a negative width, however narrow the popup is.
  for (const popup of [0, 80, 200, 300, 315]) {
    const c = at(popup);
    assert.ok(Object.values(c).every((w) => w >= 0), `no negative column at ${popup}: ${JSON.stringify(c)}`);
  }
  // A remote list gives up its cells in the same order, keeping the space and machine together last and never
  // squeezing the name below its minimum.
  const remote = (popup) => rowColumns(popup - 36, { searching: true, remote: true });
  assert.equal(remote(604).whereMatch, ROW.whereMatch);
  assert.equal(remote(603).whereMatch, 0);
  assert.equal(remote(536).who > 0, true);
  assert.equal(remote(535).who, 0);
  assert.equal(remote(446).whereSpace > 0 && remote(446).whereMachine > 0, true);
  assert.equal(remote(445).whereSpace, 0);
  assert.equal(remote(445).whereMachine, 0);
  assert.equal(remote(445).where, 0);
  for (const popup of [640, 604, 603, 536, 535, 446, 445, 414, 413, 316]) {
    const c = remote(popup);
    const gaps = 2 + (c.whereSpace ? 1 : 0) + (c.who ? 1 : 0);
    assert.equal(c.marker + c.name + c.status + c.where + c.who + ROW.gap * gaps, inner(popup), `the remote columns are the row at ${popup}`);
    assert.ok(c.name >= ROW.name, `the remote name has ${c.name} px at ${popup}`);
  }
  for (const popup of [0, 80, 200, 300, 315]) {
    const c = remote(popup);
    assert.ok(Object.values(c).every((w) => w >= 0), `no negative remote column at ${popup}: ${JSON.stringify(c)}`);
  }
});

test("the space/path column says where a row is, or what it was found by when that is not on the row", () => {
  const base = buildRows(world(), { machines });
  // Found by its own name: the space it is in, and no match to show.
  assert.deepEqual(arrange(base, { query: "fuzzy" }).rows[0].where, { space: "herdr-plugins", machine: null, match: null });
  // Found by a folder or a branch: that in the match cell, since no other column of the row shows it.
  assert.deepEqual(arrange(base, { query: "backoffice" }).rows[0].where, { space: "herdr-plugins", machine: null, match: "sc-15226-backoffice" });
  assert.deepEqual(arrange(base, { query: "worktrees" }).rows[0].where, { space: "herdr-plugins", machine: null, match: "platform/sc-15226-backoffice" });
  // A path that begins with its space's own name says only the part that adds something.
  const nested = world();
  nested.spaces.push(space("s4", "quiet", [tab("t5", "5")]));
  nested.panes.push(pane("t5", { cwd: "/Users/ian/codebase/quiet/notes" }));
  assert.deepEqual(arrange(buildRows(nested, { machines }), { query: "codebase/quiet" }).rows[0].where, { space: "quiet", machine: null, match: "notes" });
  // A path whose remainder is the tab's own name says the space alone: the name column already shows it.
  nested.spaces[3].tabs.push(tab("t6", "notes"));
  nested.panes.push(pane("t6", { cwd: "/Users/ian/codebase/quiet/notes" }));
  const byPath = arrange(buildRows(nested, { machines }), { query: "codebase/quiet" }).rows;
  assert.deepEqual(byPath.find((r) => r.tab?.id === "t6").where, { space: "quiet", machine: null, match: null });
  // Found by an agent: the space, since the who column already names the agent.
  const claude = arrange(base, { query: "claude" }).rows[0];
  assert.equal(claude.who, "Claude Code");
  assert.deepEqual(claude.where, { space: "herdr-plugins", machine: null, match: null });
  // Found by a machine: the machine, which is on no other column.
  assert.deepEqual(arrange(base, { query: "d7l" }).rows[0].where, { space: "platform", machine: "d7l", match: null });
  // The grouped list has no such column: the space is on the heading above the row.
  assert.ok(arrange(base, {}).rows.filter((r) => r.kind === "ctx").every((r) => r.where === undefined));
});

test("two tabs named the same in different spaces are told apart by the space/path column", () => {
  // A tab called "1" on branch `main` in each of two spaces: the branch is the match on both, and ranked results have
  // no group headings, so the space has to be on the row.
  const both = ["frontend", "backend"].map((name, i) => space(`s${i}`, name, [tab(`t${i}`, "1")]));
  const panes = both.map((w) => pane(w.tabs[0].id, { cwd: `/Users/ian/codebase/${w.name}`, branch: "main" }));
  const { rows } = arrange(buildRows({ spaces: both, panes }, {}), { query: "main" });
  const drawn = rows.filter((r) => r.kind === "ctx");
  assert.deepEqual(drawn.map((r) => r.where), [{ space: "frontend", machine: null, match: "main" }, { space: "backend", machine: null, match: "main" }]);
  assert.equal(new Set(drawn.map((r) => r.where.space)).size, drawn.length, "no two rows read the same");
  assert.deepEqual(drawn.map((r) => r.tab.name), ["1", "1"]);
  // Found by its own name, the space is the whole column, and that alone tells the two apart too.
  const named = arrange(buildRows({ spaces: both, panes }, {}), { query: "1" }).rows.filter((r) => r.kind === "ctx");
  assert.deepEqual(named.map((r) => r.where), [{ space: "frontend", machine: null, match: null }, { space: "backend", machine: null, match: null }]);
});

test("a row on another machine says which machine on every query, not only when the query matched it", () => {
  const base = buildRows(world(), { machines });
  // Found by its tab name, branch or agent, the row still names the machine it is on; a local row has none.
  assert.deepEqual(arrange(base, { query: "3" }).rows.find((r) => r.id === "ctx:t3").where, { space: "platform", machine: "d7l", match: null });
  assert.deepEqual(arrange(base, { query: "main" }).rows.find((r) => r.id === "ctx:t3").where, { space: "platform", machine: "d7l", match: "main" });
  assert.deepEqual(arrange(base, { query: "fuzzy" }).rows.find((r) => r.id === "ctx:t1").where, { space: "herdr-plugins", machine: null, match: null });
  // The grouped list carries the machine on the space's heading instead, and the picker knows the list has one. The
  // default list, with quiet spaces still folded, already shows the busy remote space's machine on its heading.
  const grouped = arrange(base, {});
  assert.equal(grouped.hasMachine, true);
  assert.equal(grouped.rows.find((r) => r.id === "head:s2").space.machine, "d7l");
  assert.equal(grouped.rows.find((r) => r.id === "ctx:t3").space.machine, "d7l");
  const expanded = arrange(base, { showEarlier: true });
  assert.equal(expanded.rows.find((r) => r.id === "head:s1").space.machine, null);
  assert.equal(arrange(buildRows({ spaces: [space("s1", "local", [tab("t1", "one")])] }, {}), { query: "one" }).hasMachine, false);
});

test("two spaces with the same name on different machines are told apart by the machine each row names", () => {
  // Machine names that share a prefix still differ in the model, not only short ids like d7l, and the selected-place
  // line carries each full name rather than a cell's truncated text.
  const machineNames = ["ians-mbp-1", "ians-mbp-2"];
  const same = machineNames.map((machine, i) => space(`s${i}`, "platform", [tab(`t${i}`, "3")], { machine }));
  const { rows, hasMachine } = arrange(buildRows({ spaces: same }, {}), { query: "3" });
  assert.equal(hasMachine, true);
  const drawn = rows.filter((r) => r.kind === "ctx");
  assert.deepEqual(drawn.map((r) => r.where.space), ["platform", "platform"]);
  assert.deepEqual(drawn.map((r) => r.where.machine), machineNames);
  assert.equal(new Set(drawn.map((r) => r.where.machine)).size, drawn.length, "no two rows name the same machine");
  assert.deepEqual(drawn.map(selectedPlace), machineNames.map((machine) => ({ space: "platform", machine, terminal: null })));
  // The grouped list keeps the machine on each space's heading.
  const grouped = arrange(buildRows({ spaces: same }, {}), { showEarlier: true }).rows.filter((r) => r.kind === "head");
  assert.deepEqual(grouped.map((r) => r.space.machine), machineNames);
});

test("a query that finds only local tabs keeps the local column layout despite remote tabs elsewhere", () => {
  const base = buildRows(world(), { machines });
  const local = arrange(base, { query: "fuzzy" });
  assert.equal(local.matched, 1);
  assert.equal(local.hasMachine, false, "the remote tab was filtered out, so its machine cell is not reserved");
  // At 420 px the local layout still keeps the space cell, which tells two local spaces apart.
  const cols = rowColumns(420 - 36, { searching: true, remote: local.hasMachine });
  assert.equal(cols.whereMachine, 0);
  assert.equal(cols.whereSpace, ROW.whereSpace);
  assert.ok(cols.whereSpace > 0);
  // Finding the remote tab does put the machine cell in the layout.
  assert.equal(arrange(base, { query: "3" }).hasMachine, true);
});

test("the selected ID follows the tab's focused terminal, skipping mod panes and falling back to the first terminal", () => {
  const data = world();
  data.panes = [
    pane("t1", { terminal: null }),
    pane("t1", { pane: "p2", terminal: "t42" }),
    pane("t1", { pane: "p3", terminal: "t57", focused: true }),
    pane("t1", { pane: "p4", terminal: "t68" }),
    pane("t2", { terminal: null }),
  ];
  const selected = (query) => selectedPlace(arrange(buildRows(data), { query }).rows[0]);
  assert.equal(selected("fuzzy").terminal, "t57");
  data.panes[2].focused = false;
  assert.equal(selected("fuzzy").terminal, "t42");
  assert.deepEqual(selected("docs"), { space: "herdr-plugins", machine: null, terminal: null });
});

test("the selected terminal's place stays shown after its space heading scrolls out of the grouped window", () => {
  const tabs = Array.from({ length: 14 }, (_, i) => tab(`t${i}`, String(i + 1)));
  const panes = [pane("t10", { terminal: "ians-mbp-1/t42" })];
  const { rows } = arrange(buildRows({ spaces: [space("s1", "platform", tabs, { machine: "ians-mbp-1", status: "blocked" })], panes }), {});
  const pickable = rows.filter((r) => r.kind !== "head");
  const { tops, total } = strip(rows);
  const height = 320;
  const at = 10;
  const scroll = scrollToSelection({ rows, tops, total, selectable: pickable, at, scroll: 0, height });
  const { first, last } = visibleWindow({ rows, tops, total, scroll, height });
  const drawn = rows.slice(first, last);
  assert.ok(drawn.every((r) => r.id !== "head:s1"), "the space's heading is outside the window");
  assert.ok(tops[0] < scroll);
  const sel = pickable[at];
  assert.equal(sel.kind, "ctx");
  assert.ok(drawn.includes(sel), "the selected tab itself is still drawn");
  assert.deepEqual(selectedPlace(sel), { space: "platform", machine: "ians-mbp-1", terminal: "ians-mbp-1/t42" });
  assert.equal(selectedPlace(pickable.find((r) => r.kind === "new")), null);
  assert.equal(selectedPlace(undefined), null);
});

test("a tab is found by its PR number, with or without # or PR, and shows #N as what matched", () => {
  const data = world();
  const repos = {
    "/Users/ian/.herdr/worktrees/platform/sc-15226-backoffice": { slugs: ["acme/platform"] },
    "d7l:/home/ian/codebase/gradual-platform": { slugs: ["acme/gradual-platform"] },
  };
  const github = {
    prs: [
      { number: 4973, repo: "acme/platform", branch: "sc-15226-backoffice", state: "open", url: "https://github.com/acme/platform/pull/4973" },
      { number: 812, repo: "acme/gradual-platform", branch: "main", state: "open", url: "https://github.com/acme/gradual-platform/pull/812" },
    ],
  };
  const base = buildRows(data, { machines, github, repos });
  for (const query of ["4973", "#4973", "pr 4973", "pr #4973", "pr4973", "pr#4973"]) {
    const { rows, matched } = arrange(base, { query });
    assert.equal(matched, 1, query);
    assert.equal(rows[0].id, "ctx:t1", query);
    assert.equal(rows[0].why, "#4973", query);
    assert.deepEqual(rows[0].where, { space: "herdr-plugins", machine: null, match: "#4973" }, query);
  }
  const remote = arrange(base, { query: "#812" });
  assert.equal(remote.matched, 1);
  assert.equal(remote.rows[0].id, "ctx:t3");
  assert.deepEqual(remote.rows[0].where, { space: "platform", machine: "d7l", match: "#812" });
});

test("an exact PR number beats a longer PR number sharing its prefix, and prefers open PRs, reviews and matching repos", () => {
  const data = {
    spaces: [
      space("s1", "app", [tab("t1", "first"), tab("t2", "second"), tab("t3", "review-tab"), tab("t4", "other-repo")]),
    ],
    agents: [],
    panes: [
      pane("t1", { cwd: "/repo/a", branch: "feat-a" }),
      pane("t2", { cwd: "/repo/b", branch: "feat-b" }),
      pane("t3", { cwd: "/repo/c", branch: "their-branch" }),
      pane("t4", { cwd: "/repo/other", branch: "feat-a" }),
    ],
    terminals: [],
  };
  const repos = {
    "/repo/a": { slugs: ["acme/app"] },
    "/repo/b": { slugs: ["acme/app"] },
    "/repo/c": { slugs: ["acme/app"] },
    "/repo/other": { slugs: ["acme/different"] },
  };
  const github = {
    prs: [
      { number: 4970, repo: "acme/app", branch: "feat-a", state: "closed", url: "https://github.com/acme/app/pull/4970" },
      { number: 4973, repo: "acme/app", branch: "feat-a", state: "open", url: "https://github.com/acme/app/pull/4973" },
      { number: 497, repo: "acme/app", branch: "feat-b", state: "open", url: "https://github.com/acme/app/pull/497" },
    ],
    reviews: [
      { pr: { number: 901, repo: "acme/app", branch: "their-branch", state: "open", url: "https://github.com/acme/app/pull/901" } },
    ],
  };
  const base = buildRows(data, { github, repos });
  assert.deepEqual(arrange(base, { query: "497" }).rows.filter((r) => r.kind === "ctx").map((r) => r.id), ["ctx:t2", "ctx:t1"]);
  assert.deepEqual(arrange(base, { query: "#497" }).rows.filter((r) => r.kind === "ctx").map((r) => r.id), ["ctx:t2", "ctx:t1"]);
  assert.equal(arrange(base, { query: "#4970" }).matched, 0, "open PR on the same branch supersedes closed PR");
  assert.equal(arrange(base, { query: "901" }).rows[0].id, "ctx:t3", "review PRs are matched too");
  assert.equal(arrange(base, { query: "#4973" }).matched, 1, "another repo with the same branch does not match");
});
