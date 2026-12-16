// What the details page's Resources section shows: the links a Markdown text points at, each one's URL, the text it is
// shown with and the site it belongs to, and the items of a notes' last list, each with the first link it names. Inline
// links, autolinks and bare URLs count; inline code, code fences and images do not. The site picks the row's icon, and
// one a row has no icon for is null.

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

// `capped`: the text may be a description cut at a fixed length, so a bare URL that runs to its very end was cut too
// and is not a link at all. An inline link, whose closing parenthesis had to be there, is whole.
function read(markdown, capped) {
  const found = [];
  const lines = markdown.split("\n");
  let fence = null;
  lines.forEach((line, n) => {
    const marks = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (marks && marks[1][0] === fence[0] && marks[1].length >= fence.length) fence = null;
      return;
    }
    if (marks) { fence = marks[1]; return; }
    if (/^( {4,}|\t)/.test(line)) return;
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

// A list line: its indentation, its marker and the text behind it. A bullet's three marks and a numbered item's `.`
// or `)` alike, whichever kind sits beside which in one run.
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
// The check box a task item opens with, `[ ]`, `[x]` or `[X]`, and the space after it.
const CHECK = /^\[([ xX])\][ \t]?/;
// A code fence, as `read` takes it: up to three spaces in, three or more backticks or tildes.
const FENCE_MARK = /^ {0,3}(`{3,}|~{3,})/;
// A thematic break starts with a list's own mark (`- - -`, `* * *`) and is none.
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

// Columns of indentation, a tab reaching the next stop of four.
function indentOf(space) {
  let width = 0;
  for (const ch of space) width = ch === "\t" ? width + 4 - (width % 4) : width + 1;
  return width;
}

// The last list of a notes text, and that text without it. A list is a run of list lines at one indentation with their
// deeper lines — another list under an item, an indented continuation, the blank lines between items here and there. A
// line inside a code fence is code, never a list.
export function lastList(notes) {
  const text = String(notes ?? "");
  const lines = text.split("\n");
  const code = [];
  let fence = null;
  for (const line of lines) {
    const marks = line.match(FENCE_MARK);
    if (!fence) {
      if (marks) fence = marks[1];
    } else if (marks && marks[1][0] === fence[0] && marks[1].length >= fence.length) fence = null;
    code.push(Boolean(marks) || Boolean(fence));
  }
  const itemAt = (n) => {
    if (code[n] || RULE.test(lines[n])) return null;
    const hit = lines[n].match(ITEM);
    return hit ? { indent: indentOf(hit[1]), text: hit[3] ?? "" } : null;
  };
  const indentAt = (n) => indentOf(lines[n].match(/^[ \t]*/)[0]);
  // Whether a line belongs to a run of lists at this indentation: an item here or deeper, or a deeper line of one.
  const holds = (n, indent) => {
    const item = itemAt(n);
    if (item) return item.indent >= indent;
    return Boolean(lines[n].trim()) && indentAt(n) > indent;
  };

  let run = null;
  for (let i = 0; i < lines.length; i++) {
    const item = itemAt(i);
    if (!item) continue;
    let last = i;
    for (let j = i + 1; j < lines.length; ) {
      if (!lines[j].trim()) {
        // Blank lines stay in the run only while it carries on after them.
        let k = j;
        while (k < lines.length && !lines[k].trim()) k++;
        if (k === lines.length || !holds(k, item.indent)) break;
        j = k;
        continue;
      }
      if (!holds(j, item.indent)) break;
      last = j++;
    }
    run = { start: i, end: last + 1, indent: item.indent };
    i = last;
  }

  if (!run) return { items: [], text };
  const items = [];
  let current = null;
  for (let n = run.start; n < run.end; n++) {
    const item = itemAt(n);
    if (item && item.indent === run.indent) {
      current = [item.text];
      items.push(current);
    } else if (current && !code[n]) {
      // A deeper line is the item's own: another item's marker comes off, as the item's does.
      const deeper = item ? item.text : lines[n].trim();
      if (deeper) current.push(deeper);
    }
  }
  // The cut takes the blank line that set the list off, so what stood above it keeps no hole.
  const cut = run.start > 0 && !lines[run.start - 1].trim() ? run.start - 1 : run.start;
  return {
    items: items.map((parts) => {
      let label = parts.join(" ").trim();
      const check = label.match(CHECK);
      if (check) label = label.slice(check[0].length);
      const link = linksIn(label)[0];
      return { text: label, checked: Boolean(check) && check[1] !== " ", link: link ? { url: link.url, site: link.site } : null };
    }),
    text: [...lines.slice(0, cut), ...lines.slice(run.end)].join("\n"),
  };
}

// The Resources rows of a task: every link its description names, then every item of its notes' last list that points
// somewhere new, in that order. A description cc-sync keeps is cut at 600 characters, so a bare URL that runs to its end
// may be half of one. `text` is the notes without their last list, which is shown here rather than in the notes.
export function resourcesIn(description, notes) {
  const desc = String(description ?? "");
  const list = lastList(notes);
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
