// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastList, linksIn, resourcesIn, siteOf } from "../mods/cc-tasks/links.js";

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

test("the notes' last list is the one taken whole, whatever kinds of item it holds", () => {
  const notes = [
    "## t42",
    "",
    "First:",
    "",
    "- one https://example.com/1",
    "- two",
    "",
    "Last:",
    "",
    "- [x] three https://example.com/3",
    "* [ ] four",
    "1) five",
  ].join("\n");
  const { items, text } = lastList(notes);
  assert.deepEqual(items.map((i) => i.text), ["three https://example.com/3", "four", "five"]);
  assert.deepEqual(items.map((i) => i.checked), [true, false, false]);
  assert.equal(text, ["## t42", "", "First:", "", "- one https://example.com/1", "- two", "", "Last:"].join("\n") + "\n");
});

test("a row's text is its item without the marker or the check box, and a checked one keeps saying so", () => {
  const one = (line) => lastList(line).items[0];
  assert.equal(one("- plain").text, "plain");
  assert.equal(one("* plain").text, "plain");
  assert.equal(one("+ plain").text, "plain");
  assert.equal(one("1. first").text, "first");
  assert.equal(one("1) first").text, "first");
  assert.deepEqual([one("- [ ] open").text, one("- [ ] open").checked], ["open", false]);
  assert.deepEqual([one("- [x] done").text, one("- [x] done").checked], ["done", true]);
  assert.deepEqual([one("- [X] done").text, one("- [X] done").checked], ["done", true]);
  assert.deepEqual([one("* [x] done").text, one("* [x] done").checked], ["done", true]);
  assert.deepEqual([one("1. [x] done").text, one("1. [x] done").checked], ["done", true]);
});

test("an item's first link is the one it opens, and an item without one has none", () => {
  const { items } = lastList("- just text\n- see [two](https://example.com/2) and https://example.com/3\n");
  assert.equal(items[0].link, null);
  assert.deepEqual(items[1].link, { url: "https://example.com/2", site: null });
  assert.equal(items[1].text, "see [two](https://example.com/2) and https://example.com/3");
});

test("an indented continuation is its item's, and the list's", () => {
  const { items, text } = lastList("- a https://example.com/a\n  still a\n\n  and more\n- b\n");
  assert.deepEqual(items.map((i) => i.text), ["a https://example.com/a still a and more", "b"]);
  assert.equal(text, "");
});

test("a list line inside a code fence is code: neither taken nor cut", () => {
  const notes = "```\n- fenced https://example.com/f\n```\n\n- real https://example.com/r\n- also real";
  const { items, text } = lastList(notes);
  assert.deepEqual(items.map((i) => i.text), ["real https://example.com/r", "also real"]);
  assert.equal(text, "```\n- fenced https://example.com/f\n```\n");
});

test("a code block that opens before the item's text column stands apart and stays in the notes", () => {
  const notes = "- real\n\n ~~~md\n - code\n ~~~";
  const { items, text } = lastList(notes);
  assert.deepEqual(items.map((i) => i.text), ["real"]);
  assert.equal(text, "\n ~~~md\n - code\n ~~~");
  // A break that follows the list belongs to no item either, one space in or none.
  assert.deepEqual(lastList("- item\n * * *"), { items: [{ text: "item", checked: false, link: null }], text: " * * *" });
});

test("each item's own marker width decides where a block under it belongs", () => {
  // `1. ` puts the text column at three, so a two-space block is one of its own; the peer that opens the run is no
  // measure of it.
  const mixed = "- first\n1. second\n\n  ~~~md\n  - code\n  ~~~";
  assert.deepEqual(lastList(mixed).items.map((i) => i.text), ["first", "second"]);
  assert.equal(lastList(mixed).text, "\n  ~~~md\n  - code\n  ~~~");
  // After a blank the last peer's column still decides.
  const late = "1. first\n- second\n\n  ~~~md\n  - code\n  ~~~";
  assert.deepEqual(lastList(late).items.map((i) => i.text), ["first", "second"]);
  assert.equal(lastList(late).text, "");
  // The other way round, a two-column item holds the same block, and the item after it too.
  const other = "1. first\n- second\n  ~~~md\n  - example\n  ~~~\n- last";
  assert.deepEqual(lastList(other).items.map((i) => i.text), ["first", "second", "last"]);
  assert.equal(lastList(other).text, "");
});

test("a fence closes only on marks alone, so `~~~js` inside a tilde block is its content", () => {
  const notes = "~~~md\n~~~js\n- code\n~~~";
  assert.deepEqual(lastList(notes), { items: [], text: notes });
});

test("a break inside a fenced block is code: the block is cut whole or not at all", () => {
  const notes = "- first\n  ~~~md\n  ---\n  ~~~";
  const { items, text } = lastList(notes);
  assert.deepEqual(items.map((i) => i.text), ["first"]);
  assert.equal(text, "");
});

test("an unclosed code fence keeps the list lines under it as code", () => {
  const notes = "```\n- fenced https://example.com/f\n- more";
  assert.deepEqual(lastList(notes), { items: [], text: notes });
});

test("a thematic break is no list, though it starts with a list's mark", () => {
  const notes = "- one\n- two\n* * *";
  assert.deepEqual(lastList(notes).items.map((i) => i.text), ["one", "two"]);
  assert.equal(lastList(notes).text, "* * *");
  assert.deepEqual(lastList("text\n\n- - -"), { items: [], text: "text\n\n- - -" });
  assert.deepEqual(lastList("text\n\n* * *"), { items: [], text: "text\n\n* * *" });
});

test("the cut takes the list and the one blank line above it, and nothing else", () => {
  const notes = "## t42\n\nWork so far.\n\n- [x] shipped https://github.com/o/r/pull/1\n   with a note\n- open https://example.com/open\n";
  assert.equal(lastList(notes).text, "## t42\n\nWork so far.\n");
  // No blank line above: the list alone goes, and the line ends outside it stay as they were.
  assert.equal(lastList("text\n- one\n- two").text, "text\n");
  // Notes that are nothing but their list are left with nothing.
  assert.equal(lastList("- one\n- two\n").text, "");
});

test("a blank line sets a peer item apart: only the later list moves", () => {
  const notes = "- earlier\n\n- later";
  assert.deepEqual(lastList(notes).items.map((i) => i.text), ["later"]);
  assert.equal(lastList(notes).text, "- earlier\n");
});

test("notes with CRLF endings are read, and the endings outside the cut keep their \\r", () => {
  const notes = "Body\r\n\r\n- a\r\n- b";
  const { items, text } = lastList(notes);
  assert.deepEqual(items.map((i) => i.text), ["a", "b"]);
  assert.equal(text, "Body\r\n");
  // Mixed endings: what the cut leaves alone is left byte for byte.
  assert.equal(lastList("Body\n\n- a\r\n- b").text, "Body\n");
});

test("a link's label that looks like a check box is no check box", () => {
  const one = lastList("- [X](https://example.org/a_)").items[0];
  assert.equal(one.checked, false);
  assert.equal(one.text, "[X](https://example.org/a_)");
  assert.deepEqual(one.link, { url: "https://example.org/a_", site: null });
});

test("an indented code block inside an item gives it no link, though the item still takes it along", () => {
  const notes = "- item\n\n      https://example.com/code\n- b";
  const { items, text } = lastList(notes);
  assert.equal(items[0].link, null);
  assert.deepEqual(items.map((i) => i.text), ["item https://example.com/code", "b"]);
  assert.equal(text, "");
  // The same URL indented into the item's text, one column up, is a link.
  assert.deepEqual(lastList("- item\n  https://example.com/x").items[0].link, { url: "https://example.com/x", site: null });
  // Each item's own text column counts, not the one the run opened with.
  assert.equal(lastList("1. one\n- two\n\n      https://example.com/code\n- b").items[1].link, null);
  // A tab reaches the next stop of four from the marker's end, so `-\ttwo` holds its text column at four.
  assert.equal(lastList("-\ttwo\n\n        https://example.com/code").items[0].link, null);
  assert.deepEqual(lastList("-\ttwo\n\n    https://example.com/x").items[0].link, { url: "https://example.com/x", site: null });
});

test("notes without a list are left as they are", () => {
  const notes = "## t42\n\nSome text.\n\n> a quote\n";
  assert.deepEqual(lastList(notes), { items: [], text: notes });
  assert.deepEqual(lastList(""), { items: [], text: "" });
  assert.deepEqual(lastList(), { items: [], text: "" });
});

test("an item whose link the description already has is no second row, and still leaves the notes", () => {
  const res = resourcesIn("Work on [#1](https://github.com/o/r/pull/1) and https://example.com/2.",
    "- [#1](https://github.com/o/r/pull/1)\n- [two](https://example.com/2)\n- [three](https://example.com/3)\n");
  assert.deepEqual(res.links.map((l) => l.url), ["https://github.com/o/r/pull/1", "https://example.com/2"]);
  assert.deepEqual(res.items.map((i) => i.link.url), ["https://example.com/3"]);
  assert.equal(res.text, "");
});

test("a description cut at 600 characters drops its last bare URL, while the notes' list still counts", () => {
  const desc = `Work ${"a".repeat(575)} https://github.com/o/r/pu`.slice(0, 600);
  assert.equal(desc.length, 600);
  const res = resourcesIn(desc, "- https://github.com/o/r/pull/9\n");
  assert.deepEqual(res.links, []);
  assert.deepEqual(res.items.map((i) => i.link.url), ["https://github.com/o/r/pull/9"]);
});
