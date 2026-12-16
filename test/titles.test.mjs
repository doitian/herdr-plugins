// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { titleOf } from "../mods/cc-tasks/titles.mjs";

test("a page's title is its <title>, entities decoded and whitespace as a row has it", () => {
  assert.equal(titleOf("<html><head><title>Hello &amp; goodbye</title></head></html>"), "Hello & goodbye");
  assert.equal(titleOf("<title>\n  A   long\n  title \n</title>"), "A long title");
  assert.equal(titleOf('<title lang="en">Quoted &#39;and&#x27; &quot;</title>'), "Quoted 'and' \"");
  assert.equal(titleOf("<TITLE>Uppercase</TITLE>"), "Uppercase");
});

test("a page without a title has none", () => {
  assert.equal(titleOf("<html><body>no head</body></html>"), "");
  assert.equal(titleOf("<title></title>"), "");
  assert.equal(titleOf(""), "");
  assert.equal(titleOf(null), "");
});
