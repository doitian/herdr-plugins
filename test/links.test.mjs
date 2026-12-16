// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { linksIn, resourcesIn, rowLead, siteOf } from "../mods/cc-tasks/links.js";

const url = (text) => `https://${text}`;

test("a link's site is its host and its subdomains, never a host that merely ends with it", () => {
  assert.equal(siteOf(url("github.com/o/r")), "github");
  assert.equal(siteOf(url("gist.github.com/x")), "github");
  assert.equal(siteOf(url("acme.slack.com/archives/C1")), "slack");
  assert.equal(siteOf(url("linear.app/acme/issue/SC-12")), "linear");
  assert.equal(siteOf(url("acme.atlassian.net/browse/SC-12")), "jira");
  assert.equal(siteOf(url("acme.jira.com/browse/SC-12")), "jira");
  assert.equal(siteOf(url("www.notion.so/acme/x")), "notion");
  assert.equal(siteOf(url("acme.notion.site/x")), "notion");
  assert.equal(siteOf(url("www.figma.com/file/a")), "figma");
  assert.equal(siteOf(url("claude.ai/chat/a")), "claude");
  assert.equal(siteOf(url("github.com.evil.com/o/r")), null);
  assert.equal(siteOf(url("notgithub.com/o/r")), null);
  assert.equal(siteOf(url("example.com/x")), null);
  assert.equal(siteOf("mailto:a@github.com"), null);
  assert.equal(siteOf(""), null);
});

test("links keep the order they appear in, with their text", () => {
  const links = linksIn([
    "See [PR #19](https://github.com/o/r/pull/19) and [SC-12](https://acme.atlassian.net/browse/SC-12).",
    "[**Bold** `code`](https://www.notion.so/x) then <https://figma.com/file/a>.",
  ].join("\n"));
  assert.deepEqual(links, [
    { url: "https://github.com/o/r/pull/19", text: "PR #19", site: "github" },
    { url: "https://acme.atlassian.net/browse/SC-12", text: "SC-12", site: "jira" },
    { url: "https://www.notion.so/x", text: "Bold code", site: "notion" },
    { url: "https://figma.com/file/a", text: "https://figma.com/file/a", site: "figma" },
  ]);
});

test("bare URLs and titles count; a title is not part of the URL", () => {
  assert.deepEqual(linksIn('A [name](https://linear.app/acme/issue/SC-12 "the issue") and https://claude.ai/chat/a.'),
    [
      { url: "https://linear.app/acme/issue/SC-12", text: "name", site: "linear" },
      { url: "https://claude.ai/chat/a", text: "https://claude.ai/chat/a", site: "claude" },
    ]);
});

test("one URL is one link, and a name wins over the bare URL", () => {
  const links = linksIn(
    "[#4973](https://github.com/o/r/pull/4973)",
    "https://github.com/o/r/pull/4973 and [again](https://github.com/o/r/pull/4973)",
  );
  assert.deepEqual(links, [{ url: "https://github.com/o/r/pull/4973", text: "#4973", site: "github" }]);
});

test("inline code, code fences and images are not links", () => {
  const links = linksIn([
    "`https://github.com/code/x` and ![pic](https://github.com/o/r/pic.png)",
    "```",
    "https://github.com/fenced/x",
    "```",
    "    https://github.com/indented/x",
    "and [a real one](https://slack.com/archives/C1).",
  ].join("\n"));
  assert.deepEqual(links, [{ url: "https://slack.com/archives/C1", text: "a real one", site: "slack" }]);
});

test("only a web page is a link: a path, an anchor and another scheme are not", () => {
  assert.deepEqual(linksIn("[notes](./x.md) [anchor](#top) [mail](mailto:a@b.com) [js](javascript:alert(1)) [ok](https://github.com/o/r)"),
    [{ url: "https://github.com/o/r", text: "ok", site: "github" }]);
});

test("in a description cut at 600 characters, a bare URL that runs to the end was cut too", () => {
  assert.deepEqual(linksIn({ text: "See https://github.com/o/r/pu", capped: true }), []);
  assert.deepEqual(linksIn({ text: "See https://github.com/o/r/pu" }),
    [{ url: "https://github.com/o/r/pu", text: "https://github.com/o/r/pu", site: "github" }]);
  // A closing parenthesis proves an inline link whole; a bare URL at the end has nothing to prove it.
  assert.deepEqual(linksIn({ text: "[PR](https://github.com/o/r/pull/1)", capped: true }),
    [{ url: "https://github.com/o/r/pull/1", text: "PR", site: "github" }]);
  assert.deepEqual(linksIn({ text: "See https://example.com/x.", capped: true }), []);
});

test("a bare URL leaves the sentence's bracket and Markdown dressing out, keeping its own parentheses", () => {
  const one = (text) => linksIn(text).map((l) => l.url);
  assert.deepEqual(one("(see https://github.com/o/r/pull/1) here"), ["https://github.com/o/r/pull/1"]);
  assert.deepEqual(one("**https://example.com/a** here"), ["https://example.com/a"]);
  assert.deepEqual(one("see https://example.com/a). here"), ["https://example.com/a"]);
  assert.deepEqual(one("https://en.wikipedia.org/wiki/Foo_(bar) here"), ["https://en.wikipedia.org/wiki/Foo_(bar)"]);
  assert.deepEqual(one("[![badge](https://img.example/b.png)](https://example.com/x)"), ["https://example.com/x"]);
});

test("a bare URL with or without what follows it is still one link", () => {
  const links = linksIn("[PR](https://example.com/1) and (https://example.com/1)");
  assert.deepEqual(links, [{ url: "https://example.com/1", text: "PR", site: null }]);
});

test("text without links has none", () => {
  assert.deepEqual(linksIn(), []);
  assert.deepEqual(linksIn(""), []);
  assert.deepEqual(linksIn(null, "plain notes"), []);
});
// The notes as they are, with the marker the Resources reads put in front of the list it marks.
const marked = (...lines) => ["<!-- resources -->", ...lines].join("\n");
// What a row shows: its runs of text with each link's label in place, and each link with where it goes.
const says = (item) => item.segments.map((s) => s.text).join("");
const opens = (item) => item.segments.filter((s) => s.url).map((s) => [s.text, s.url]);

test("the list under the notes' marker is the one taken whole, whatever kinds of item it holds", () => {
  const notes = [
    "## t42",
    "",
    "First:",
    "",
    "- one https://example.com/1",
    "- two",
    "",
    "<!-- resources -->",
    "",
    "- [x] three https://example.com/3",
    "* [ ] four",
    "1) five",
    "",
    "Last:",
    "",
    "- six",
  ].join("\n");
  const { items, text } = resourcesIn("", notes);
  assert.deepEqual(items.map(says), ["three https://example.com/3", "four", "five"]);
  assert.deepEqual(items.map((i) => i.checked), [true, false, null]);
  assert.equal(text, ["## t42", "", "First:", "", "- one https://example.com/1", "- two", "", "Last:", "", "- six"].join("\n"));
});

test("a row's reading is its item without the marker or the check box, and its check box keeps its state", () => {
  const one = (line) => resourcesIn("", marked(line)).items[0];
  const at = (line) => says(one(line));
  const state = (line) => one(line).checked;
  assert.equal(at("- plain"), "plain");
  assert.equal(at("* plain"), "plain");
  assert.equal(at("+ plain"), "plain");
  assert.equal(at("1. first"), "first");
  assert.equal(at("1) first"), "first");
  // An item that is no check box carries no state at all, which is not the same as one still to get.
  assert.deepEqual([at("- plain"), state("- plain")], ["plain", null]);
  assert.deepEqual([at("1. first"), state("1. first")], ["first", null]);
  assert.deepEqual([at("- [ ] open"), state("- [ ] open")], ["open", false]);
  assert.deepEqual([at("* [ ] open"), state("* [ ] open")], ["open", false]);
  assert.deepEqual([at("- [x] done"), state("- [x] done")], ["done", true]);
  assert.deepEqual([at("- [X] done"), state("- [X] done")], ["done", true]);
  assert.deepEqual([at("* [x] done"), state("* [x] done")], ["done", true]);
  assert.deepEqual([at("1. [x] done"), state("1. [x] done")], ["done", true]);
});

test("plain, unticked and ticked items in one list each keep their own state", () => {
  const { items } = resourcesIn("", marked("- spec", "- [ ] stub the API", "- [x] read the PRD", "* [X] sign off"));
  assert.deepEqual(items.map(says), ["spec", "stub the API", "read the PRD", "sign off"]);
  assert.deepEqual(items.map((i) => i.checked), [null, false, true, true]);
});

test("a row reads as its item reads: emphasis off, inline code without backticks, an image and a code block gone", () => {
  const one = (line) => resourcesIn("", marked(line)).items[0];
  assert.equal(says(one("- **Design doc** and _x_ and ~~y~~ here")), "Design doc and x and y here");
  assert.equal(says(one("- `api.md` under notes")), "api.md under notes");
  // What inline code holds is not Markdown: its markers stay as they are.
  assert.equal(says(one("- `**raw**`")), "**raw**");
  // An underscore inside a word is no emphasis, as Markdown reads none there, and neither is a mark with room around
  // it: a path, a name and a count keep what they are written with.
  assert.equal(says(one("- my_notes.md and snake_case_name")), "my_notes.md and snake_case_name");
  assert.equal(says(one("- ~/notes/todo.md and _private and 2 * 3")), "~/notes/todo.md and _private and 2 * 3");
  // Emphasis may wrap a link, its marks landing either side of it.
  assert.equal(says(one("- **see [PRD](https://example.com/prd) spec**")), "see PRD spec");
  // An image is dropped where it stands, and a line of nothing but an image leaves nothing to read.
  assert.equal(says(one("- ![shot](https://example.com/a.png) only")), "only");
  assert.deepEqual(opens(one("- ![shot](https://example.com/a.png) only")), []);
  assert.deepEqual(one("- ![shot](https://example.com/a.png)").segments, []);
  assert.equal(one("- ![shot](https://example.com/a.png)").link, null);
});

test("a list under an item reads as its lines do, with no marker of its own", () => {
  const item = resourcesIn("", marked("- parent [p](https://example.com/p)", "  - child [c](https://example.com/c)")).items[0];
  assert.equal(says(item), "parent p child c");
  assert.deepEqual(opens(item), [["p", "https://example.com/p"], ["c", "https://example.com/c"]]);
});

test("an item's links are the ones its source names, in the same order", () => {
  const line = "- [PRD](https://example.com/prd \"the prd\"), <https://example.com/a> then https://example.com/b.";
  const item = resourcesIn("", marked(line)).items[0];
  assert.deepEqual(opens(item).map(([, url]) => url), linksIn(line).map((l) => l.url));
});

test("every link in a row is its own, in the order it reads, bare URLs and autolinks alike", () => {
  const item = resourcesIn("", marked("- [PRD](https://example.com/prd), <https://example.com/a> then https://example.com/b end")).items[0];
  assert.equal(says(item), "PRD, https://example.com/a then https://example.com/b end");
  assert.deepEqual(opens(item), [
    ["PRD", "https://example.com/prd"],
    ["https://example.com/a", "https://example.com/a"],
    ["https://example.com/b", "https://example.com/b"],
  ]);
  assert.deepEqual(item.link, { url: "https://example.com/prd", site: null });
  // A link no browser can open reads as its label, with nothing to click.
  const local = resourcesIn("", marked("- see [notes](./x.md) and [ok](https://github.com/o/r)")).items[0];
  assert.equal(says(local), "see notes and ok");
  assert.deepEqual(opens(local), [["ok", "https://github.com/o/r"]]);
  assert.deepEqual(local.link, { url: "https://github.com/o/r", site: "github" });
});

test("a bare URL keeps the sentence's punctuation outside it, and links with nothing between them stay apart", () => {
  const item = resourcesIn("", marked("- see https://x.com. and more")).items[0];
  assert.equal(says(item), "see https://x.com. and more");
  assert.deepEqual(opens(item), [["https://x.com", "https://x.com"]]);
  const bracketed = resourcesIn("", marked("- See (https://example.org/a), then https://example.org/b.")).items[0];
  assert.equal(says(bracketed), "See (https://example.org/a), then https://example.org/b.");
  assert.deepEqual(opens(bracketed), [["https://example.org/a", "https://example.org/a"], ["https://example.org/b", "https://example.org/b"]]);
  const pair = resourcesIn("", marked("- [a](https://example.com/a)[b](https://example.com/b)")).items[0];
  assert.equal(says(pair), "ab");
  assert.deepEqual(opens(pair), [["a", "https://example.com/a"], ["b", "https://example.com/b"]]);
});

test("a URL in angle brackets is whole as it stands, its trailing underscore included", () => {
  const item = resourcesIn("", marked("- [PRD](https://example.org/prd) and <https://example.org/a_>")).items[0];
  assert.equal(says(item), "PRD and https://example.org/a_");
  assert.deepEqual(opens(item), [["PRD", "https://example.org/prd"], ["https://example.org/a_", "https://example.org/a_"]]);
});

test("a link's label reads as it does: its inline code without backticks", () => {
  const item = resourcesIn("", marked("- [**Bold** `code`](https://example.org/1)")).items[0];
  assert.equal(says(item), "Bold code");
  assert.deepEqual(opens(item), [["Bold code", "https://example.org/1"]]);
});

test("a label starting with a ! is a link's own, while a badge is the link it wraps", () => {
  const bang = resourcesIn("", marked("- [!Important](https://example.org)")).items[0];
  assert.equal(says(bang), "!Important");
  assert.deepEqual(opens(bang), [["!Important", "https://example.org"]]);
  assert.equal(says(resourcesIn("", marked("- [!](https://example.org)")).items[0]), "!");
  // A link named by an image alone is read as one, the image taking no part.
  const badge = resourcesIn("", marked("- [![badge](https://img.example/b.png)](https://example.com/x)")).items[0];
  assert.equal(says(badge), "https://example.com/x");
  assert.deepEqual(opens(badge), [["https://example.com/x", "https://example.com/x"]]);
});

test("a link no browser can open reads as its label, inline code and literal marks as they are", () => {
  const item = resourcesIn("", marked("- See [`api.md`](./api.md) and [PRD](https://example.org)")).items[0];
  assert.equal(says(item), "See api.md and PRD");
  assert.deepEqual(opens(item), [["PRD", "https://example.org"]]);
  // What a label's own code holds is no Markdown of the item's.
  assert.equal(says(resourcesIn("", marked("- see [`a**b`](./x.md)")).items[0]), "see a**b");
});

test("a list nested under an item reads and opens however deep it goes", () => {
  const res = resourcesIn("", marked("- Parent", "    - Child", "        - [Docs](https://example.org/docs)"));
  assert.equal(says(res.items[0]), "Parent Child Docs");
  assert.deepEqual(opens(res.items[0]), [["Docs", "https://example.org/docs"]]);
  assert.deepEqual(res.items[0].link, { url: "https://example.org/docs", site: null });
  assert.equal(res.text, "");
});

test("a paragraph back at the item's own column ends the list under it, so a block past it is code", () => {
  const res = resourcesIn("", marked("- Parent", "  - Child", "", "  Back in parent", "", "      - [example](https://example.org/code)"));
  assert.equal(says(res.items[0]), "Parent Child Back in parent");
  assert.equal(res.items[0].link, null);
  assert.deepEqual(res.items[0].segments, [{ text: "Parent Child Back in parent" }]);
  assert.equal(res.text, "");
});

test("a child item's continuation reads at the child's column, not the parent's", () => {
  const res = resourcesIn("", marked("- Parent", "    - Child", "      [Docs](https://example.org/docs)"));
  assert.equal(says(res.items[0]), "Parent Child Docs");
  assert.deepEqual(opens(res.items[0]), [["Docs", "https://example.org/docs"]]);
  assert.equal(res.items[0].link?.url, "https://example.org/docs");
  assert.equal(res.text, "");
});

test("emphasis is read over the item whole, so it may wrap a link, and a mark with no pair stays", () => {
  const across = resourcesIn("", marked("- See **the [PRD](https://example.org) now** please")).items[0];
  assert.equal(says(across), "See the PRD now please");
  assert.deepEqual(opens(across), [["PRD", "https://example.org"]]);
  assert.equal(says(resourcesIn("", marked("- _config.yml")).items[0]), "_config.yml");
});

test("a list line indented to a code block of its item is code, though a child list's line is its text", () => {
  const code = resourcesIn("", marked("- item", "", "      - [example](https://example.org/code)")).items[0];
  assert.deepEqual(code.segments, [{ text: "item" }]);
  assert.equal(code.link, null);
  const child = resourcesIn("", marked("- item", "  - [example](https://example.org/code)")).items[0];
  assert.equal(says(child), "item example");
  assert.deepEqual(opens(child), [["example", "https://example.org/code"]]);
  assert.deepEqual(child.link, { url: "https://example.org/code", site: null });
});

test("a multi-line item joins into one reading, a run of whitespace being one space", () => {
  const item = resourcesIn("", marked("- first   line", "  still the same", "", "  and [two](https://example.com/2)  here")).items[0];
  assert.equal(says(item), "first line still the same and two here");
  assert.deepEqual(opens(item), [["two", "https://example.com/2"]]);
});

test("an unticked item keeps its box beside the text it reads from behind the check box", () => {
  const item = resourcesIn("", marked("- [ ] not yet [PR](https://example.com/1)")).items[0];
  assert.equal(item.checked, false);
  assert.equal(says(item), "not yet PR");
  assert.deepEqual(opens(item), [["PR", "https://example.com/1"]]);
});

test("a checked item keeps its ✓ beside the text it reads from behind the check box", () => {
  const item = resourcesIn("", marked("- [x] shipped [PR](https://example.com/1)")).items[0];
  assert.equal(item.checked, true);
  assert.equal(says(item), "shipped PR");
  assert.deepEqual(opens(item), [["PR", "https://example.com/1"]]);
});

test("every Resources row leads with the one column, and a check box's mark fills it in place of the icon", () => {
  const { links, items } = resourcesIn("[PR](https://github.com/o/r/pull/1)", marked(
    "- plain https://example.com/1",
    "- [ ] open",
    "- [x] done [PR](https://github.com/o/r/pull/2)",
    "- no link at all",
  ));
  assert.deepEqual([...links, ...items].map(rowLead), [
    // A description link, its site's icon in the column.
    [{ icon: "github" }],
    // An item's icon is the one of the link it names first, `link` for a site with none of its own.
    [{ icon: "link" }],
    // A mark fills the column where the item names no link, and the row leads with nothing where it ticks none: the
    // column is held empty either way, so it moves no text.
    [{ mark: "☐" }],
    // A check item that also links draws its mark in the column and the icon after it, in that order.
    [{ mark: "✓" }, { icon: "github" }],
    [],
  ]);
});

test("a box or a tick fills the column and leaves the icon after it where the item links", () => {
  const one = (line) => rowLead(resourcesIn("", marked(line)).items[0]);
  const plain = one("- see [PR](https://github.com/o/r/pull/1)");
  const open = one("- [ ] see [PR](https://github.com/o/r/pull/1)");
  const ticked = one("- [x] see [PR](https://github.com/o/r/pull/1)");
  assert.deepEqual([plain, open, ticked], [[{ icon: "github" }], [{ mark: "☐" }, { icon: "github" }], [{ mark: "✓" }, { icon: "github" }]]);
  // An item with no link has no icon to follow its mark, so its mark is the row's whole column.
  assert.deepEqual([one("- [ ] see nothing"), one("- [x] see nothing")], [[{ mark: "☐" }], [{ mark: "✓" }]]);
});

test("an item that reads as nothing keeps its check box, and its row a line to hold it", () => {
  const one = (line) => resourcesIn("", marked(line)).items[0];
  const shot = one("- [x] ![shot](https://example.com/a.png)");
  // An image alone is no reading and no link: the row is its check box and nothing else, which is the row whose line it
  // still has to have.
  assert.deepEqual([shot.segments, shot.link], [[], null]);
  assert.deepEqual(rowLead(shot), [{ mark: "✓" }]);
  assert.deepEqual(rowLead(one("- [ ]")), [{ mark: "☐" }]);
  assert.deepEqual(rowLead(one("- ![shot](https://example.com/a.png)")), []);
});

test("an item's first link is the one its icon shows, and an item without one has none", () => {
  const { items } = resourcesIn("", marked("- just text", "- see [two](https://example.com/2) and https://example.com/3"));
  assert.equal(items[0].link, null);
  assert.deepEqual(items[1].link, { url: "https://example.com/2", site: null });
  assert.equal(says(items[1]), "see two and https://example.com/3");
  assert.deepEqual(opens(items[1]), [["two", "https://example.com/2"], ["https://example.com/3", "https://example.com/3"]]);
});

test("an indented continuation is its item's, and the list's", () => {
  const { items, text } = resourcesIn("", marked("- a https://example.com/a", "  still a", "", "  and more", "- b", ""));
  assert.deepEqual(items.map(says), ["a https://example.com/a still a and more", "b"]);
  assert.equal(text, "");
});

test("a list line inside a code fence is code: neither taken nor cut", () => {
  const notes = marked("- real https://example.com/r", "- also real", "", "```", "- fenced https://example.com/f", "```");
  const { items, text } = resourcesIn("", notes);
  assert.deepEqual(items.map(says), ["real https://example.com/r", "also real"]);
  assert.equal(text, "\n```\n- fenced https://example.com/f\n```");
});

test("a marker inside a code fence is code too, so it marks nothing", () => {
  const notes = "```md\n<!-- resources -->\n```\n\n- kept\n";
  assert.deepEqual(resourcesIn("", notes), { links: [], items: [], text: notes });
});

test("a code block that opens before the item's text column stands apart and stays in the notes", () => {
  const notes = marked("- real", "", " ~~~md", " - code", " ~~~");
  const { items, text } = resourcesIn("", notes);
  assert.deepEqual(items.map(says), ["real"]);
  assert.equal(text, "\n ~~~md\n - code\n ~~~");
  // A break that follows the list belongs to no item either, one space in or none.
  assert.deepEqual(resourcesIn("", marked("- item", " * * *")).items.map(says), ["item"]);
});

test("each item's own marker width decides where a block under it belongs", () => {
  // `1. ` puts the text column at three, so a two-space block is one of its own; the peer that opens the list is no
  // measure of it.
  const mixed = marked("- first", "1. second", "", "  ~~~md", "  - code", "  ~~~");
  assert.deepEqual(resourcesIn("", mixed).items.map(says), ["first", "second"]);
  assert.equal(resourcesIn("", mixed).text, "\n  ~~~md\n  - code\n  ~~~");
  // The other way round, a two-column item holds the same block, and the item after it too.
  const other = marked("1. first", "- second", "  ~~~md", "  - example", "  ~~~", "- last");
  assert.deepEqual(resourcesIn("", other).items.map(says), ["first", "second", "last"]);
  assert.equal(resourcesIn("", other).text, "");
});

test("a break inside a fenced block is code: the block is cut whole or not at all", () => {
  const { items, text } = resourcesIn("", marked("- first", "  ~~~md", "  ---", "  ~~~"));
  assert.deepEqual(items.map(says), ["first"]);
  assert.equal(text, "");
});

test("an unclosed code fence keeps the notes as they are, since its marker is code", () => {
  const notes = "```\n<!-- resources -->\n- fenced https://example.com/f\n- more";
  assert.deepEqual(resourcesIn("", notes), { links: [], items: [], text: notes });
});

test("the cut takes the marker line, the list, and the blank line above the marker", () => {
  const notes = "## t42\n\nWork so far.\n\n<!-- resources -->\n\n- [x] shipped https://github.com/o/r/pull/1\n   with a note\n- open https://example.com/open\n";
  assert.equal(resourcesIn("", notes).text, "## t42\n\nWork so far.\n");
  // No blank line above the marker: the marker and the list alone go, and the line ends outside them stay as they were.
  assert.equal(resourcesIn("", "Body\n<!-- resources -->\n- one\n- two").text, "Body\n");
  // Notes that are nothing but the block are left with nothing.
  assert.equal(resourcesIn("", "<!-- resources -->\n- one\n- two\n").text, "");
  // What follows the list keeps the blank line that set it off.
  assert.equal(resourcesIn("", "A\n\n<!-- resources -->\n- one\n\nB\n").text, "A\n\nB\n");
});

test("notes with CRLF endings are read, and the endings outside the cut keep their \\r", () => {
  const notes = "Body\r\n\r\n<!-- resources -->\r\n- a\r\n- b";
  const { items, text } = resourcesIn("", notes);
  assert.deepEqual(items.map(says), ["a", "b"]);
  assert.equal(text, "Body\r\n");
  // Mixed endings: what the cut leaves alone is left byte for byte.
  assert.equal(resourcesIn("", "Body\n\n<!-- resources -->\n- a\r\n- b").text, "Body\n");
});

test("a link's label that looks like a check box is no check box", () => {
  const one = resourcesIn("", marked("- [X](https://example.org/a_)")).items[0];
  assert.equal(one.checked, null);
  assert.equal(says(one), "X");
  assert.deepEqual(one.link, { url: "https://example.org/a_", site: null });
});

test("an indented code block inside an item gives it neither text nor a link", () => {
  const notes = marked("- item", "", "      https://example.com/code", "- b");
  const { items, text } = resourcesIn("", notes);
  assert.equal(items[0].link, null);
  assert.deepEqual(items.map(says), ["item", "b"]);
  assert.deepEqual(items[0].segments, [{ text: "item" }]);
  assert.equal(text, "");
  // The same URL indented into the item's text, one column up, is a link.
  assert.deepEqual(resourcesIn("", marked("- item", "  https://example.com/x")).items[0].link, { url: "https://example.com/x", site: null });
  // Each item's own text column counts, not the one the list opened with.
  assert.equal(resourcesIn("", marked("1. one", "- two", "", "      https://example.com/code", "- b")).items[1].link, null);
  // A tab reaches the next stop of four from the marker's end, so `-\ttwo` holds its text column at four.
  assert.equal(resourcesIn("", marked("-\ttwo", "", "        https://example.com/code")).items[0].link, null);
  assert.deepEqual(resourcesIn("", marked("-\ttwo", "", "    https://example.com/x")).items[0].link,
    { url: "https://example.com/x", site: null });
});

test("notes without a marker keep every list they have, and Resources takes none of them", () => {
  const notes = "## t42\n\nSome text.\n\n- one https://example.com/1\n- two\n\n> a quote\n";
  assert.deepEqual(resourcesIn("", notes), { links: [], items: [], text: notes });
  assert.deepEqual(resourcesIn("", ""), { links: [], items: [], text: "" });
  assert.deepEqual(resourcesIn(""), { links: [], items: [], text: "" });
});

test("the marker is an HTML comment: its casing and its inner spacing do not matter", () => {
  for (const mark of ["<!--resources-->", "<!--   RESOURCES   -->", "<!-- Resources -->", "  <!-- resources -->  ", "\t<!--\tresources\t-->"]) {
    const res = resourcesIn("", `${mark}\n\n- one https://example.com/1\n- two\n`);
    assert.deepEqual(res.items.map(says), ["one https://example.com/1", "two"], mark);
    assert.equal(res.text, "", mark);
  }
});

test("a marker with no list under it takes nothing, and no later list either", () => {
  const notes = "<!-- resources -->\n\nSome text.\n\n- not this one\n";
  assert.deepEqual(resourcesIn("", notes), { links: [], items: [], text: notes });
  // A break starts with a list's mark and is no list.
  assert.deepEqual(resourcesIn("", "<!-- resources -->\n- - -\n").items, []);
  // A marker with nothing behind it at all is the same.
  assert.deepEqual(resourcesIn("", "Some text.\n<!-- resources -->"), { links: [], items: [], text: "Some text.\n<!-- resources -->" });
});

test("the first marker is the one that counts", () => {
  const notes = ["<!-- resources -->", "- first", "", "<!-- resources -->", "- second"].join("\n");
  const { items, text } = resourcesIn("", notes);
  assert.deepEqual(items.map(says), ["first"]);
  assert.equal(text, "\n<!-- resources -->\n- second");
  // The block after it ends the first list even when its marker is indented, rather than reading as a line of the item
  // above it.
  const indented = ["<!-- resources -->", "- first", "", " <!-- resources -->", "- second"].join("\n");
  assert.deepEqual(resourcesIn("", indented).items.map(says), ["first"]);
  assert.equal(resourcesIn("", indented).text, "\n <!-- resources -->\n- second");
});

test("the cut keeps the blank line that is the only break between what follows the list and what came before", () => {
  // Without it Markdown reads the paragraph and the rule as one block, a heading.
  assert.equal(resourcesIn("", "Summary\n\n<!-- resources -->\n- one\n---\nNext").text, "Summary\n\n---\nNext");
  // A blank line behind the list is break enough, so the one above the marker still goes.
  assert.equal(resourcesIn("", "Summary\n\n<!-- resources -->\n- one\n\n---\nNext").text, "Summary\n\n---\nNext");
});

test("an item whose link the description already has is no second row, and still leaves the notes", () => {
  const res = resourcesIn("Work on [#1](https://github.com/o/r/pull/1) and https://example.com/2.",
    "<!-- resources -->\n- [#1](https://github.com/o/r/pull/1)\n- [two](https://example.com/2)\n- [three](https://example.com/3)\n");
  assert.deepEqual(res.links.map((l) => l.url), ["https://github.com/o/r/pull/1", "https://example.com/2"]);
  assert.deepEqual(res.items.map((i) => i.link.url), ["https://example.com/3"]);
  assert.equal(res.text, "");
});

test("a description cut at 600 characters drops its last bare URL, while the notes' marked list still counts", () => {
  const desc = `Work ${"a".repeat(575)} https://github.com/o/r/pu`.slice(0, 600);
  assert.equal(desc.length, 600);
  const res = resourcesIn(desc, "<!-- resources -->\n- https://github.com/o/r/pull/9\n");
  assert.deepEqual(res.links, []);
  assert.deepEqual(res.items.map((i) => i.link.url), ["https://github.com/o/r/pull/9"]);
});
