// What the picker lists and how the search box narrows it, apart from the drawing: one row per tab, grouped under the
// space it is in while nothing is typed (spaces that need you first, then finished ones, then the other busy ones, with
// quiet ones folded under "earlier"), and a single ranked list once something is. The last rows make new work. `spaces()`, `panes()`, `agents()`
// and `terminals()` are passed in, so this runs outside Herdr in the tests.

import { score, words } from "./fuzzy.js";

// Row heights, as Herdr's own picker draws them.
//
// A row is drawn at exactly its height, so the strip's tops and what is on screen are the same numbers; the room an
// `earlier` or `new` row keeps above itself is part of its height, rather than a margin the strip would not count.
export const HEIGHT = { head: 31, earlier: 35, new: 36, ctx: 32, space: 32 };
const ABOVE = { earlier: 6, new: 4 };
export const heightOf = (row) => HEIGHT[row.kind] ?? 32;
// The height a row's own box is drawn at, and the gap it keeps above that box.
export const boxOf = (row) => heightOf(row) - (ABOVE[row.kind] ?? 0);
export const aboveOf = (row) => ABOVE[row.kind] ?? 0;

// How wide a row's columns are, in the popup's own pixels. The leading marker is the tab's status; the columns after it
// are fixed, so every row's columns start at one x, and the name takes what they leave. None of them is sized by its
// own text, which is what used to let a long space name paint over the row beside it.
export const MARKER = 12;
export const ROW = { pad: 10, margin: 4, gap: 10, name: 160, status: 60, whereSpace: 88, whereGap: 4, whereMatch: 64, whereSep: 9, who: 112 };
// The cell that says which machine a remote space is on, when the list holds one. It takes the room it needs from the
// two columns beside it — 28 px from the space, 32 from who is in the tab — so the name and every breakpoint keep the
// width they had at the same popup size.
const MACHINE = { cell: 56, fromSpace: 28, fromWho: 32 };

// The width of each column in a list `width` wide, and 0 for the cells a narrow popup leaves out: the name is the row's
// own content, so cells go rather than squeezing it under `ROW.name`. The space/path column has the space, the machine
// when the list has remote spaces, and what the row matched. In that order they give way — the match first, then who
// is in the tab, last the space and machine, which are what tell a row on one machine in one space from another's;
// below that the name alone is left. `where` is the whole column, all its cells and the gaps between them; the match
// cell holds the "›" and its text, so `whereText` is what is left of it for the text and the column's budget cannot be
// overrun by the glyph.
export function rowColumns(width, { searching = false, remote = false } = {}) {
  const inner = Math.max(0, width - 2 * (ROW.pad + ROW.margin));
  const machine = searching && remote;
  let whereSpace = searching ? ROW.whereSpace - (machine ? MACHINE.fromSpace : 0) : 0;
  let whereMachine = machine ? MACHINE.cell : 0;
  let whereMatch = searching ? ROW.whereMatch : 0;
  let who = ROW.who - (machine ? MACHINE.fromWho : 0);
  const where = () => (whereSpace ? whereSpace + (whereMachine ? ROW.whereGap + whereMachine : 0) + (whereMatch ? ROW.whereGap + whereMatch : 0) : 0);
  const name = () => inner - MARKER - ROW.status - where() - who - ROW.gap * (2 + (whereSpace ? 1 : 0) + (who ? 1 : 0));
  if (name() < ROW.name) whereMatch = 0;
  if (name() < ROW.name) who = 0;
  if (name() < ROW.name) whereSpace = 0;
  if (!whereSpace) whereMachine = 0;
  const whereText = whereMatch ? Math.max(0, whereMatch - ROW.whereSep - ROW.whereGap) : 0;
  return { marker: MARKER, name: Math.max(0, name()), status: ROW.status, where: where(), whereSpace, whereMachine, whereMatch, whereSep: whereMatch ? ROW.whereSep : 0, whereText, who };
}

// The list is one strip of fixed-height rows under a window: where each row starts and how long the strip is.
export function strip(rows) {
  const tops = [];
  let total = 0;
  for (const row of rows) { tops.push(total); total += heightOf(row); }
  return { tops, total };
}

export const clampScroll = (scroll, total, height) => Math.max(0, Math.min(scroll, Math.max(0, total - height)));

// The scroll offset that keeps the selected row in the window, moving as little as it takes.
export function scrollToSelection({ rows, tops, total, selectable, at, scroll, height }) {
  const row = selectable[at];
  const index = row ? rows.indexOf(row) : -1;
  if (index < 0) return clampScroll(scroll, total, height);
  let next = clampScroll(scroll, total, height);
  if (tops[index] < next) next = tops[index];
  if (tops[index] + heightOf(row) > next + height) next = tops[index] + heightOf(row) - height;
  return clampScroll(next, total, height);
}

// The wheel moves the list, and the selection follows it into the window, so the next frame doesn't scroll back to the
// row the wheel left behind.
export function selectionAlongWheel({ rows, tops, selectable, at, scroll, height }) {
  const starts = selectable.map((row) => tops[rows.indexOf(row)]);
  let next = Math.min(at, selectable.length - 1);
  while (next < selectable.length - 1 && starts[next] < scroll) next++;
  while (next > 0 && starts[next] + heightOf(selectable[next]) > scroll + height) next--;
  return Math.max(0, next);
}

// Which way a key moves the selection: ↓ and, as in vim, ctrl+j down (1), ↑ and ctrl+k up (-1), and 0 for anything else.
// The arrows and the letter keys are one function, so the two cannot drift apart; ctrl is the letter keys' alone, since a
// plain j or k is typed into the box. The arrows keep their old rule, that other modifiers don't matter to them.
export function selectionStep({ key, modifiers = {} } = {}) {
  if (key === "down") return 1;
  if (key === "up") return -1;
  if (!modifiers.control || modifiers.shift || modifiers.alt || modifiers.platform) return 0;
  if (key === "j") return 1;
  if (key === "k") return -1;
  return 0;
}

// The number a query is when it is one digit and nothing else, and 0 for any other query. The first nine tabs of the
// grouped list are numbered; a heading, the `earlier` fold and the rows for new work are not.
export const tabNumber = (query) => (/^[1-9]$/.test(query.trim()) ? Number(query) : 0);

// The row one step away, wrapping at both ends as Herdr's own picker wraps: down from the last row is the first, up from
// the first is the last. Every selectable row is in the one list — the tabs, the folded `earlier` row and the rows for new
// work — so a step reaches each of them, and the render's scrollToSelection keeps whichever it lands on in the window.
export function moveSelection({ at = 0, length = 0, by = 0 }) {
  if (length <= 0) return 0;
  return (((at + by) % length) + length) % length;
}

// Where the selection stands once the list is made again for another query — a recalled search, which moves the query
// and not the selection: the same row, found by its id, while the new list still has it, and the first row, the best
// match, only when it doesn't (the row was filtered out, or it was a heading or the `earlier` fold).
export function keepSelection(selectable, id) {
  const at = selectable.findIndex((row) => row.id === id);
  return at < 0 ? 0 : at;
}

// The rows a window at `scroll` holds — `first` is drawn and `last` is one past the end, as `slice` takes them — and how
// much of the strip is hidden above them.
export function visibleWindow({ rows, tops, total, scroll, height }) {
  let first = 0;
  while (first < rows.length && tops[first] + heightOf(rows[first]) <= scroll) first++;
  let last = first;
  while (last < rows.length && tops[last] < scroll + height) last++;
  return { first, last, lead: Math.max(0, (tops[first] ?? total) - scroll) };
}

// How much each field a row is found by counts. The tab's own name is what a match is about; where the work is (its
// folder, its branch, its PR) and who runs in it say which checkout it is, so they count for less.
const WEIGHT = { name: 1, agent: 0.75, space: 0.7, pr: 0.65, branch: 0.6, folder: 0.55, pane: 0.5, machine: 0.4 };

// As cc-sync keys "cc.repos".byCwd: a remote space's folders are another machine's.
const repoKey = (cwd, machine) => (machine ? `${machine}:${cwd}` : cwd);
const inRepo = (wanted, slugs) => Boolean(wanted) && [].concat(slugs ?? []).some((slug) => slug && slug.toLowerCase() === wanted.toLowerCase());

// Open or draft PRs first, so a branch that has had both a closed and an open PR resolves to the live one.
function pullRequests(github) {
  const all = [...(github?.prs ?? []), ...(github?.reviews ?? []).map((r) => r?.pr)].filter((p) => p?.number && p.branch);
  const seen = new Set();
  const unique = all.filter((p) => {
    const key = p.url || `${p.repo ?? ""}#${p.number}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => Number(b.state === "open" || b.state === "draft") - Number(a.state === "open" || a.state === "draft"));
}

// A folder or a branch as a row says it: the last two parts of a path are enough to place it, the rest is the same on
// every row.
function shortPath(path) {
  const parts = String(path).split(/[\\/]+/).filter(Boolean);
  return parts.slice(-2).join("/");
}

// Where each space goes among the busy ones: 0 when an agent in it needs you, 1 when one has finished, 2 otherwise. Every
// agent is looked at, since a space's own status is only its most urgent one and may say "working" over a finished agent.
export function spaceUrgency({ spaces = [], agents = [] } = {}) {
  return new Map(spaces.map((space) => {
    const statuses = [space.status, ...space.tabs.map((tab) => tab.status), ...agents.filter((a) => a.space === space.id).map((a) => a.status)];
    return [space.id, statuses.includes("blocked") ? 0 : statuses.includes("done") ? 1 : 2];
  }));
}

// `urgency` is passed in by the picker, which takes it once as it opens: an agent finishing while the list is up must not
// move the selection to another tab or renumber the tabs.
export function buildRows({ spaces = [], terminals = [], agents = [], panes = [] } = {}, { machines = [], github = null, repos = null, urgency = spaceUrgency({ spaces, agents }) } = {}) {
  const live = terminals.filter((t) => t.state === "live");
  const prs = pullRequests(github);
  const panesOf = new Map();
  for (const pane of panes) {
    const at = panesOf.get(pane.tab) ?? { names: [], titles: [], folders: [], branches: [], checkouts: [] };
    // A split tab has one row. Prefer its focused terminal, otherwise the first terminal (skip mod panes).
    if (pane.terminal && (pane.focused || !at.terminal)) at.terminal = pane.terminal;
    if (pane.name) at.names.push(pane.name);
    if (pane.title) at.titles.push(pane.title);
    if (pane.cwd) at.folders.push(pane.cwd);
    if (pane.branch) at.branches.push(pane.branch);
    if (pane.cwd && pane.branch) at.checkouts.push({ cwd: pane.cwd, branch: pane.branch });
    panesOf.set(pane.tab, at);
  }
  // Live terminals below a tab's agents, so "3" says three agents work under the one it lists.
  const teamOf = (addresses) => {
    let count = 0;
    const walk = (address) => live.filter((x) => x.parent === address).forEach((child) => { count++; walk(child.address); });
    addresses.forEach(walk);
    return count;
  };
  const ctx = [];
  for (const space of spaces) {
    for (const tab of space.tabs) {
      const mine = agents.filter((a) => a.tab === tab.id);
      const who = mine.map((a) => a.program?.name ?? "agent").join(" · ");
      const at = panesOf.get(tab.id) ?? { names: [], titles: [], folders: [], branches: [], checkouts: [] };
      const prNumbers = prs.length && repos
        ? distinct(at.checkouts.map(({ cwd, branch }) => {
          const repo = repos[repoKey(cwd, space.machine)];
          return repo ? prs.find((p) => p.branch === branch && inRepo(p.repo, repo.slugs))?.number : null;
        }))
        : [];
      const fields = [
        { text: tab.name, weight: WEIGHT.name },
        { text: space.name, weight: WEIGHT.space, label: space.name },
        ...(space.machine ? [{ text: space.machine, weight: WEIGHT.machine, label: space.machine }] : []),
        ...(who ? [{ text: who, weight: WEIGHT.agent, label: who }] : []),
        ...prNumbers.flatMap((n) => [
          { text: String(n), weight: WEIGHT.pr, label: `#${n}` },
          { text: `#${n}`, weight: WEIGHT.pr, label: `#${n}` },
          { text: `PR #${n}`, weight: WEIGHT.pr, label: `#${n}` },
        ]),
        ...distinct(at.branches).map((branch) => ({ text: branch, weight: WEIGHT.branch, label: branch })),
        ...distinct(at.folders).map((folder) => ({ text: folder, weight: WEIGHT.folder, label: shortPath(folder) })),
        ...distinct(at.names).map((name) => ({ text: name, weight: WEIGHT.pane, label: name })),
        ...distinct(at.titles).map((title) => ({ text: title, weight: WEIGHT.pane, label: title })),
      ].filter((field) => field.text);
      ctx.push({
        kind: "ctx",
        id: `ctx:${tab.id}`,
        space, tab, mine, who,
        terminal: at.terminal ?? null,
        team: teamOf(mine.map((a) => a.address)),
        here: space.active && tab.active,
        fields,
      });
    }
  }
  const groups = spaces.map((space) => ({ space, rows: ctx.filter((row) => row.space === space) })).filter((g) => g.rows.length);
  // The space you are in is never folded, so the picker can open on its tab; a quiet one goes after the busy ones.
  const isHere = (g) => g.rows.some((row) => row.here);
  const rankOf = (g) => (g.space.status ? urgency.get(g.space.id) ?? 2 : 3);
  const busy = groups.filter((g) => g.space.status || isHere(g)).sort((a, b) => rankOf(a) - rankOf(b));
  const quiet = groups.filter((g) => !g.space.status && !isHere(g));
  return { ctx, busy, quiet, news: newRows(machines) };
}

function distinct(values) {
  return [...new Set(values.filter(Boolean))];
}

// The last rows: new work. They are listed whatever is typed, as Herdr's picker lists them, and found by their words
// too, so "new" or a machine's name reaches them.
export function newRows(machines = []) {
  const fields = (text) => [{ text, weight: WEIGHT.name }];
  return [
    { kind: "new", id: "new", label: "new tab", fields: fields("new tab") },
    { kind: "space", id: "space", machine: null, label: "new space", fields: fields("new space") },
    ...machines.map((machine) => ({
      kind: "space", id: `space:${machine}`, machine,
      label: `new space on ${machine}`,
      fields: [...fields("new space"), { text: machine, weight: WEIGHT.machine }],
    })),
  ];
}

// The rows to draw, with the rows a query keeps, best first. Without a query this is each busy
// space under its name, most urgent first, the quiet ones folded under "earlier" unless they are out, then the rows for new work.
// A tab's number leaves that list whole, for the picker to select the tab in; a digit no tab has is a query like any other.
export function arrange({ ctx, busy, quiet, news }, { query = "", showEarlier = false } = {}) {
  const typed = words(query);
  const hasMachine = (rows) => rows.some((row) => row.kind === "ctx" && Boolean(row.space.machine));
  const number = tabNumber(query);
  if (!typed.length || number) {
    const rows = [];
    const add = (group) => { rows.push({ kind: "head", id: `head:${group.space.id}`, space: group.space }); rows.push(...group.rows); };
    busy.forEach(add);
    if (quiet.length) {
      rows.push({ kind: "earlier", id: "earlier", count: quiet.length });
      if (showEarlier) quiet.forEach(add);
    }
    rows.push(...news);
    const tabs = rows.filter((row) => row.kind === "ctx");
    if (number <= tabs.length) return { rows, matched: tabs.length, hasMachine: hasMachine(rows), numbered: tabs.slice(0, 9) };
  }
  const ranked = rank([...ctx, ...news], typed);
  // A tab found by something its title doesn't show says what that was, and every tab found by its own name says which
  // space it is in: two tabs called "1" are told apart by that alone. Both go in the one space/path column.
  const rows = ranked.map((hit) => {
    if (hit.row.kind !== "ctx") return hit.row;
    const why = whyOf(hit.field, hit.row.space);
    return { ...hit.row, why, where: whereOf(hit.row, why) };
  });
  const shown = new Set(rows.map((row) => row.id));
  rows.push(...news.filter((row) => !shown.has(row.id)));
  return { rows, matched: ranked.filter((hit) => hit.row.kind === "ctx").length, hasMachine: hasMachine(rows), numbered: [] };
}

// Where the selected terminal is, for the fixed line above the list: its space, and the machine when it is on another
// computer, unshortened by any row's cell width. New work and the earlier fold have no place yet.
export function selectedPlace(row) {
  if (!row || row.kind !== "ctx") return null;
  return { space: row.space.name, machine: row.space.machine ?? null, terminal: row.terminal };
}

// What a row was found by when that is not its own name — the branch, the folder, the machine, the agent — so a match on
// something the title doesn't show is not a mystery. Its space is on the row already, so that one is not said twice.
function whyOf(field, space) {
  const label = field?.label ?? null;
  return label === space.name ? null : label;
}

// The space/path column: the space the row is in, the machine when it is on another computer, and — when the match was
// on something the row does not otherwise show — what it matched. A folder or a branch is on no other column, while an
// agent's name is already in the who column and the machine is in its own cell. The space is a cell of its own, so two
// tabs called "1" that both matched the branch `main` in two spaces read differently ("frontend › main", "backend ›
// main"), and a path that begins with its own space's name is shortened to the part that says something ("sc-14758-…"
// under "gradual-platform").
function whereOf(row, why) {
  const space = row.space.name;
  const machine = row.space.machine ?? null;
  if (!why || why === row.who || why === machine) return { space, machine, match: null };
  const match = String(why).startsWith(`${space}/`) ? String(why).slice(space.length + 1) : why;
  // What is left of a path may be the tab's own name — a worktree under its space's folder, say — and then the name
  // column already shows it: the column says the space alone rather than the same string twice.
  return { space, machine, match: match === row.tab.name ? null : match };
}

// Rows whose every typed word is found somewhere in them, best first; a tie keeps the order they came in, which is
// Herdr's own, so the list only moves when the query says something about it.
function rank(rows, typed) {
  const cache = new Map();
  const seen = (word, text) => {
    const key = `${word}\u0000${text}`;
    if (!cache.has(key)) cache.set(key, score(word, text));
    return cache.get(key);
  };
  const hits = [];
  rows.forEach((row, at) => {
    let total = 0, strongest = null;
    for (const word of typed) {
      let best = null;
      for (const field of row.fields) {
        const scored = seen(word, field.text);
        if (scored === null) continue;
        const weighted = scored * (field.weight ?? 1);
        if (!best || weighted > best.score) best = { score: weighted, field };
      }
      if (!best) return;
      total += best.score;
      if (!strongest || best.score > strongest.score) strongest = best;
    }
    hits.push({ row, at, total, field: strongest?.field ?? null });
  });
  return hits.sort((a, b) => b.total - a.total || a.at - b.at);
}
