// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { linksIn, siteOf } from "../mods/cc-tasks/links.js";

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
