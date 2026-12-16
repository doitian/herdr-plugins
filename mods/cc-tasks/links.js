// The links a Markdown text points at, for the details page's Links section: each one's URL, the text it is shown with
// and the site it belongs to. Inline links, autolinks and bare URLs count; inline code, code fences and images do not.
// The site picks the row's icon, and one a row has no icon for is null.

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
