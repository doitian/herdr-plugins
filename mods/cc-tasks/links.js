// What the details page's Resources section shows: the links a Markdown text points at, each one's URL, the text it is
// shown with and the site it belongs to, and the items of the notes' marked list, each with the first link it names and
// read as it reads — its runs of text and its links in the order they come, so a row can open each link on its own.
// Inline links, autolinks and bare URLs count; inline code, code fences and images do not. The site picks the row's
// icon, and one a row has no icon for is null.

// The sites a link can name by its host, the bare domain and its subdomains alike.
const SITES = [
  { site: "github", hosts: ["github.com"] },
  { site: "slack", hosts: ["slack.com"] },
  { site: "linear", hosts: ["linear.app"] },
  { site: "jira", hosts: ["atlassian.net", "jira.com"] },
  { site: "notion", hosts: ["notion.so", "notion.site", "notion.com"] },
  { site: "figma", hosts: ["figma.com"] },
  { site: "claude", hosts: ["claude.ai", "claude.com"] },
];

function hostOf(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

// The site's name when its icon is one to show, else null: github.com and gist.github.com are GitHub, and
// github.com.example is not.
export function siteOf(url) {
  const host = hostOf(url);
  if (!host) return null;
  return SITES.find((s) => s.hosts.some((h) => host === h || host.endsWith(`.${h}`)))?.site ?? null;
}

// Inline code, an image, an inline link, an autolink and a bare URL, in the order they must be read. A link's text and
// destinations are groups 1 to 3, the URLs of the last two groups 4 and 5.
const INLINE = new RegExp(
  [
    "`+[^`\\n]*`+",
    "!\\[[^\\]\\n]*\\]\\([^)\\n]*\\)",
    "\\[(?!\\!\\[)([^\\]\\n]*)\\]\\(\\s*(?:<([^>\\n]*)>|((?:[^\\s()]|\\([^()\\s]*\\))+))(?:\\s+(?:\"[^\"\\n]*\"|'[^'\\n]*'|\\([^)\\n]*\\)))?\\s*\\)",
    "<(https?:\\/\\/[^>\\s]+)>",
    "(?<![\\w\"'=])(https?:\\/\\/[^\\s<>\\[\\]\"']+)",
  ].join("|"),
  "g",
);

// A link's text without the Markdown that dresses it; the text is what it is when that leaves nothing.
const plain = (text) => text.replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();
// A URL as text ends at the sentence's punctuation, its Markdown dressing and any closing bracket without an opener.
function unpunct(url) {
  let text = url.replace(/[.,;:!?*_~]+$/, "");
  while (text.endsWith(")") && (text.match(/\)/g) ?? []).length > (text.match(/\(/g) ?? []).length) {
    text = text.slice(0, -1).replace(/[.,;:!?*_~]+$/, "");
  }
  return text;
}

// Only a web page can be opened; a relative path, an anchor, mailto: and the like are not links to show.
const web = (url) => /^https?:\/\//i.test(url);

// A line without the \r of a CRLF ending: Markdown takes the pair for one line end, so the \r is no part of the text.
const noCR = (line) => line.replace(/\r$/, "");
// A code fence: up to three spaces in, three or more backticks or tildes, and the info string an opening one carries.
const FENCE_MARK = /^ {0,3}(`{3,}|~{3,})(.*)$/;

// The lines each text's fences hold, and the line each block opens on. A fence closes only on a run of its own mark, at
// least as long, with nothing but spaces behind it: `~~~js` inside a tilde block is that block's content.
function fences(lines) {
  const code = [];
  const opens = [];
  let fence = null;
  let at = -1;
  for (let n = 0; n < lines.length; n++) {
    const marks = lines[n].match(FENCE_MARK);
    if (!fence) {
      code.push(Boolean(marks));
      opens.push(marks ? n : -1);
      if (marks) {
        fence = marks[1];
        at = n;
      }
      continue;
    }
    code.push(true);
    opens.push(at);
    if (marks && marks[1][0] === fence[0] && marks[1].length >= fence.length && !marks[2].trim()) fence = null;
  }
  return { code, opens };
}

// `capped`: the text may be a description cut at a fixed length, so a bare URL that runs to its very end was cut too
// and is not a link at all. An inline link, whose closing parenthesis had to be there, is whole.
function read(markdown, capped) {
  const found = [];
  const lines = markdown.split("\n").map(noCR);
  const { code } = fences(lines);
  lines.forEach((line, n) => {
    if (code[n] || /^( {4,}|\t)/.test(line)) return;
    const inline = new RegExp(INLINE.source, "g");
    for (let hit; (hit = inline.exec(line)); ) {
      const [, text, angled, dest, autolink, bare] = hit;
      if (text !== undefined) {
        const url = (angled ?? dest).trim();
        if (web(url)) found.push({ url, text: plain(text) || url, site: siteOf(url) });
      } else {
        const url = unpunct(autolink ?? bare ?? "");
        const cut = capped && bare !== undefined && n === lines.length - 1 && inline.lastIndex === line.length;
        if (web(url) && !cut) found.push({ url, text: url, site: siteOf(url) });
      }
    }
  });
  return found;
}

// The Markdown that dresses a run of text off: emphasis around a run. An underscore inside a word is no emphasis, as
// Markdown reads none there, so a file's own name keeps it; neither is a star or a tilde with room around it.
const undressed = (s) => s
  .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "$1")
  .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
  .replace(/(?<![\w])__(?=\S)([^_]*?\S)__(?![\w])/g, "$1")
  .replace(/\*(?=\S)([^*]*?\S)\*/g, "$1")
  .replace(/(?<![\w])_(?=\S)([^_]*?\S)_(?![\w])/g, "$1");

// Stands in for a part of an item that is no plain text, so the Markdown of a run is read over the item whole: emphasis
// may wrap a link, its marks ending up either side of it.
const PART = "\u0000";

// A link whose whole label is an image (`[![badge](pic)](page)`): read as the link it is, the image being no part of
// the reading. It is read behind `INLINE`, so its two destinations are groups 6 and 7.
const BADGE = /\[!\[[^\]\n]*\]\([^)\n]*\)\]\(\s*(?:<([^>\n]*)>|((?:[^\s()]|\([^()\s]*\))+))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/;

// A link's label as it reads: its emphasis marks off, its inline code as what it holds. A label is one string, so its
// code stands aside while the marks are read and goes back in after.
const labelOf = (label) => {
  const held = [];
  const masked = String(label).replace(/`+([^`\n]*)`+/g, (_, code) => { held.push(code); return PART; });
  return undressed(masked).split(PART).map((run, n) => (n ? held[n - 1] ?? "" : "") + run).join("").replace(/\s+/g, " ").trim();
};

// An item's text as it reads: the runs of plain text with the Markdown that dresses them off, and each link where it
// sits, with the URL it opens. Inline code keeps what it holds, an image is no part of the reading, a link that no
// browser can open reads as its label, and a code block takes no part at all. A line joins the one above with a space,
// and a run of whitespace is one space, as a paragraph's are.
function segments(lines) {
  const { code } = fences(lines);
  const pieces = [];
  let run = "";
  const text = (s) => { run += s; };
  const part = (piece) => {
    // A run stands either side of every part, empty where the text has nothing there, so a part is always the odd one
    // in the list and the runs are read in order beside them.
    pieces.push({ kind: "text", text: run });
    run = "";
    pieces.push(piece);
  };
  lines.forEach((line, n) => {
    if (code[n] || /^( {4,}|\t)/.test(line)) return;
    // A line joins the one above with a space, and the first opens with none.
    if (pieces.length || run) text(" ");
    const inline = new RegExp(`${INLINE.source}|${BADGE.source}`, "g");
    let at = 0;
    for (let hit; (hit = inline.exec(line)); ) {
      const [whole, label, angled, dest, autolink, bare, badgeAngled, badgeDest] = hit;
      text(line.slice(at, hit.index));
      at = inline.lastIndex;
      // Inline code holds what it holds: its backticks go, the Markdown in it stays as it was written.
      if (whole.startsWith("`")) { part({ kind: "code", text: whole.replace(/^`+|`+$/g, "") }); continue; }
      // An image is dropped whole, as `linksIn` drops it.
      if (whole.startsWith("!")) { part({ kind: "image" }); continue; }
      // A badge link is one link, with no label of its own; what it opens is its reading. Its two destinations are
      // what tells it from a link whose label merely starts with a `!`.
      if (badgeAngled !== undefined || badgeDest !== undefined) {
        const url = (badgeAngled ?? badgeDest).trim();
        if (web(url)) part({ kind: "link", text: "", url });
        continue;
      }
      if (label !== undefined) {
        const url = (angled ?? dest).trim();
        if (web(url)) part({ kind: "link", text: label, url });
        // A link no browser can open is its label alone, read here and kept out of the run's emphasis, since what its
        // own Markdown holds — inline code, a literal `**` — is already read.
        else part({ kind: "literal", text: labelOf(label) });
        continue;
      }
      // A URL in angle brackets is whole as it stands; a bare one ends at the sentence's punctuation, which stays in
      // the reading.
      const url = autolink ?? unpunct(bare ?? "");
      if (!web(url)) continue;
      part({ kind: "link", text: "", url });
      if (bare !== undefined) text(bare.slice(url.length));
    }
    text(line.slice(at));
  });
  pieces.push({ kind: "text", text: run });

  const whole = pieces.map((p) => (p.kind === "text" ? p.text : PART)).join("");
  const runs = undressed(whole).split(PART);
  const out = [];
  let plain = "";
  let taken = 0;
  // A space already at the edge of a run is the one a chunk's own edge would add: the two are one.
  const append = (s) => {
    plain += /^\s/.test(s) && plain.endsWith(" ") ? s.replace(/^\s+/, "") : s;
  };
  for (const piece of pieces) {
    if (piece.kind === "text") { append(runs[taken++].replace(/\s+/g, " ")); continue; }
    if (piece.kind === "image") continue;
    if (piece.kind === "code" || piece.kind === "literal") { append(piece.text.replace(/\s+/g, " ")); continue; }
    if (plain) out.push({ text: plain });
    plain = "";
    out.push({ text: labelOf(piece.text) || piece.url, url: piece.url });
  }
  if (plain) out.push({ text: plain });
  // The ends lose the space no neighbour takes; between two links, the one that separates them stays.
  if (out.length) {
    out[0].text = out[0].text.replace(/^ /, "");
    out[out.length - 1].text = out[out.length - 1].text.replace(/ $/, "");
  }
  return out.filter((s) => s.text);
}

// The links of the given Markdown texts, each once, in the order they first appear. A link named once and shown as its
// URL another time is the named one. A text is a string, or `{ text, capped }` when it may have been cut short.
export function linksIn(...texts) {
  const links = new Map();
  for (const source of texts) {
    const text = typeof source === "string" ? source : source?.text;
    for (const link of read(String(text ?? ""), Boolean(source?.capped))) {
      const had = links.get(link.url);
      if (!had || (had.text === had.url && link.text !== link.url)) links.set(link.url, link);
    }
  }
  return [...links.values()];
}

// A list line: its indentation, its marker, the space behind it and its text. A bullet's three marks and a numbered
// item's `.` or `)` alike, whichever kind sits beside which in one run.
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;
// The check box a task item opens with, `[ ]`, `[x]` or `[X]`, and the space behind it: a `[X](url)` is a link's label.
const CHECK = /^\[([ xX])\](?:[ \t]+|$)/;
// A thematic break starts with a list's own mark (`- - -`, `* * *`) and is a block of its own.
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
// The marker that asks for the list under it to be the Resources: an HTML comment, since one that takes nothing stays
// in the notes and should read as nothing there.
const MARK = /^\s*<!--\s*resources\s*-->\s*$/i;

// Columns a run of spaces and tabs takes, a tab reaching the next stop of four from where it stands.
function widthOf(space, from = 0) {
  let at = from;
  for (const ch of space) at = ch === "\t" ? at + 4 - (at % 4) : at + 1;
  return at - from;
}

// A line with up to this many columns of its indentation off, so an item's own lines read as they would outside the list.
function dedent(line, columns) {
  let at = 0;
  let width = 0;
  while (at < line.length && width < columns && (line[at] === " " || line[at] === "\t")) {
    width += line[at] === "\t" ? 4 - (width % 4) : 1;
    at += 1;
  }
  return line.slice(at);
}

// The list a notes text marks for the Resources, and that text without the marker line or the list. A list is a run of
// list lines at one indentation with the lines indented into them — another list under an item, a continuation, a code
// block that opens inside the item, the blank lines before a deeper line. A line inside a code fence is code, never a
// list. Only a marker takes a list: notes that mark nothing keep their lists, since a list of theirs is not something
// to guess at, and a marker with no list under it takes none rather than reading on to a later one.
function markedList(notes) {
  const text = String(notes ?? "");
  const lines = text.split("\n");
  const rows = lines.map(noCR);
  const { code, opens } = fences(rows);
  // Where each line starts in the text, so the cut can take lines and their ends and leave the endings of the rest.
  const starts = [];
  let at = 0;
  for (const line of lines) {
    starts.push(at);
    at += line.length + 1;
  }
  const itemAt = (n) => {
    if (code[n] || RULE.test(rows[n])) return null;
    const hit = rows[n].match(ITEM);
    if (!hit) return null;
    const [, space, mark, gap, words] = hit;
    const indent = widthOf(space);
    // A tab in the gap reaches the next stop from the marker's own end, not from the line's.
    return { indent, column: indent + mark.length + widthOf(gap, indent + mark.length), text: words };
  };
  const indentAt = (n) => widthOf(rows[n].match(/^[ \t]*/)[0]);
  // A line a list at this indentation holds: its own next item, a line indented into it, or a code block that opens at
  // or past the item's text — one opening before that column stands apart. A fenced line is code first of all, so a
  // break inside a block is that block's. A marker is no item's line whatever its indentation, since it opens the
  // notes' next block and would otherwise be read as text of the item above it.
  const held = (n, indent, column) => {
    if (code[n]) return indentAt(opens[n]) >= column;
    if (MARK.test(rows[n])) return false;
    if (RULE.test(rows[n])) return false;
    const item = itemAt(n);
    if (item) return item.indent >= indent;
    return Boolean(rows[n].trim()) && indentAt(n) > indent;
  };

  // A marker inside a code fence is code, as a list line there is.
  const markAt = rows.findIndex((row, n) => !code[n] && MARK.test(row));
  if (markAt < 0) return { items: [], text };
  // The blank lines between the marker and its list are the block's own; any other line there says the marker asks for
  // a list it does not have, and nothing is taken.
  let first = markAt + 1;
  while (first < rows.length && !rows[first].trim()) first++;
  const open = first < rows.length ? itemAt(first) : null;
  if (!open) return { items: [], text };

  // Each item sets the text column the lines under it are held by, so items of different marker widths in one list keep
  // their own.
  let column = open.column;
  let last = first;
  for (let j = first + 1; j < lines.length; ) {
    if (!rows[j].trim()) {
      // A blank holds the list only when a deeper line follows it: an item behind a blank is another list.
      let k = j;
      while (k < lines.length && !rows[k].trim()) k++;
      const next = k < lines.length ? itemAt(k) : null;
      const deeper = next ? next.indent > open.indent : k < lines.length && held(k, open.indent, column);
      if (!deeper) break;
      j = k;
      continue;
    }
    const here = itemAt(j);
    if (here && here.indent === open.indent) column = here.column;
    if (!held(j, open.indent, column)) break;
    last = j++;
  }

  const items = [];
  let current = null;
  // The text columns of the list items a line stands in, the innermost last: a line belongs to the deepest item it is
  // indented to, and one indented less than an item of them leaves it, so a paragraph back at the item's own column ends
  // the list under it. What a line is, and how far it is dedented, is read from the column it stands in.
  const columns = [];
  for (let n = first; n <= last; n++) {
    const item = itemAt(n);
    if (item && item.indent === open.indent) {
      current = { column: item.column, source: [item.text] };
      items.push(current);
      columns.length = 0;
      columns.push(item.column);
      continue;
    }
    if (!current) continue;
    if (!rows[n].trim()) { current.source.push(""); continue; }
    const indent = indentAt(n);
    while (columns.length > 1 && columns[columns.length - 1] > indent) columns.pop();
    const column = columns[columns.length - 1];
    // A line four columns past the item it stands in is code, whatever it starts with: its marker, if it has one, is no
    // list line. Any other line indented into the item is its text, and a list line under it opens a list of its own,
    // whose text comes without the marker as the item's own line does.
    if (code[n] || indent >= column + 4) { current.source.push(dedent(rows[n], column)); continue; }
    if (item) { columns.push(item.column); current.source.push(item.text); continue; }
    current.source.push(dedent(rows[n], column));
  }
  // The blank line above the marker goes with the block, so what stood around it keeps no hole. Not when the line
  // behind the list is no blank, though: that one is then the only break left between the two blocks, and Markdown
  // would read them as one — a paragraph over a rule becoming a heading, say.
  const above = markAt > 0 && !rows[markAt - 1].trim() ? markAt - 1 : markAt;
  const follower = last + 1 < lines.length ? rows[last + 1] : "";
  const cut = above < markAt && follower.trim() ? markAt : above;
  const end = last + 1 < lines.length ? starts[last + 1] : text.length;
  return {
    items: items.map(({ source }) => {
      const check = source[0].match(CHECK);
      const lines = check ? [source[0].slice(check[0].length), ...source.slice(1)] : source;
      const runs = segments(lines);
      const first = runs.find((s) => s.url);
      return {
        segments: runs,
        // A check box's state, or null for an item that is no check box: an item still to get is a box to show, so
        // "not ticked" and "no box" cannot be one value.
        checked: check ? check[1] !== " " : null,
        link: first ? { url: first.url, site: siteOf(first.url) } : null,
      };
    }),
    text: text.slice(0, starts[cut]) + text.slice(end),
  };
}

// The two marks an item's check box shows, one still to get and one ticked.
const GLYPH = { open: "☐", ticked: "✓" };

// What opens a Resources row, a link's or an item's alike, in the order the row draws it: a check box's mark fills the one
// column the row's text stands after, and the site of the icon that follows it — the first link the item names, `link` for
// a site with none of its own — comes next, so a check item that also links draws its box or tick and then the icon. An
// item that neither ticks nor links leads with nothing, its column held empty, and a link's row always leads with its
// icon.
export function rowLead(row) {
  // An item carries the runs it reads from; a link's row has only its own text and the site it goes to.
  const item = Array.isArray(row?.segments);
  const mark = item && typeof row.checked === "boolean" ? (row.checked ? GLYPH.ticked : GLYPH.open) : null;
  const icon = item ? (row.link ? row.link.site ?? "link" : null) : row?.site ?? "link";
  return [...(mark ? [{ mark }] : []), ...(icon ? [{ icon }] : [])];
}

// The Resources rows of a task: every link its description names, then every item of the notes' marked list that points
// somewhere new, in that order. A description cc-sync keeps is cut at 600 characters, so a bare URL that runs to its end
// may be half of one. `text` is the notes without the marker's block, which is shown here rather than in the notes.
export function resourcesIn(description, notes) {
  const desc = String(description ?? "");
  const list = markedList(notes);
  const links = linksIn({ text: desc, capped: desc.length >= 600 });
  const seen = new Set(links.map((l) => l.url));
  const items = [];
  for (const item of list.items) {
    if (item.link) {
      if (seen.has(item.link.url)) continue;
      seen.add(item.link.url);
    }
    items.push(item);
  }
  return { links, items, text: list.text };
}
