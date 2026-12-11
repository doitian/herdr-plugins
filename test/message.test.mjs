// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeMessage, prSentence, NOTES } from "../mods/cc-sync/message.js";

const sol = {
  provider: "linear", identifier: "SOL-8", title: "Switch from Aliyun Bailian 节省计划 to OpenCode Go",
  url: "https://linear.app/solopreneur/issue/SOL-8/switch-from-aliyun-bailian", team: "Solopreneur",
  description: "start of it",
};
const read = (more = {}) => ({
  description: "When the 节省计划 expires, switch to OpenCode Go.",
  comments: [{ body: "Sol-8 it is.", createdAt: "2026-12-01T10:00:00.000Z", author: { name: "Doitian" } }],
  partial: false, ...more,
});
const paragraphs = (message) => message.split("\n\n");
const tail = "Keep notes on your plan, decisions and assumptions as you go. When done, open a PR titled \"SOL-8: …\" and stop.";

test("the first paragraph names the issue at its URL, so it can go on its own", () => {
  const said = paragraphs(composeMessage(sol, "doitian/sol-8-switch", read()));
  assert.equal(said[0], "Work on Linear issue SOL-8: https://linear.app/solopreneur/issue/SOL-8/switch-from-aliyun-bailian");
  assert.equal(said[1], "Suggested branch name: doitian/sol-8-switch");
});

test("the issue goes in tags: title, description, comments, team", () => {
  assert.deepEqual(paragraphs(composeMessage(sol, "b", read())).slice(2), [[
    "<issue identifier=\"SOL-8\">",
    "<title>Switch from Aliyun Bailian 节省计划 to OpenCode Go</title>",
    "<description>",
    "When the 节省计划 expires, switch to OpenCode Go.",
    "</description>",
    "<comments>",
    "Doitian, 2026-12-01:",
    "Sol-8 it is.",
    "</comments>",
    "<team name=\"Solopreneur\"/>",
    "</issue>",
  ].join("\n"),
  "Copied from Linear when this started: read the issue at its URL for its images, attachments and anything added since.",
  tail]);
});

test("a tab in the repo has no suggested branch, and an issue without comments has no comments tag", () => {
  const said = composeMessage(sol, "", read({ comments: [] }));
  assert.ok(!said.includes("Suggested branch name"));
  assert.ok(!said.includes("<comments>"));
});

test("the PR sentence is the delivery, a sentence of its own after the notes one", () => {
  assert.equal(prSentence(sol), 'When done, open a PR titled "SOL-8: …" and stop.');
  assert.equal(prSentence({ ...sol, provider: "github", number: 57, repo: "acme/api" }), "When done, open a PR that closes #57 and stop.");
  assert.equal(composeMessage(sol, "b", read()).split("\n\n").at(-1), `${NOTES} ${prSentence(sol)}`);
  assert.equal(composeMessage(sol, "b", null).split("\n\n").at(-1), `${NOTES} ${prSentence(sol)}`);
});

test("a Jira ticket names its project, a GitHub issue its repo, and the title stays on one line", () => {
  const jira = composeMessage({ ...sol, provider: "jira", identifier: "SC-12", title: "Two\nlines", project: "Solo" }, "", read());
  assert.ok(jira.startsWith("Work on Jira issue SC-12: "));
  assert.ok(jira.includes("<title>Two lines</title>"));
  assert.ok(jira.includes("<project name=\"Solo\"/>"));
  const issue = composeMessage({ ...sol, provider: "github", number: 57, repo: "acme/api" }, "", read());
  assert.ok(issue.includes("<repo name=\"acme/api\"/>"));
  assert.ok(issue.endsWith("open a PR that closes #57 and stop."));
});

test("comments that were cut short say so", () => {
  assert.ok(composeMessage(sol, "b", read({ partial: true })).includes("Some comments may be missing here."));
});

test("an issue that couldn't be read starts with its title and what the list had of it", () => {
  const said = paragraphs(composeMessage(sol, "b", null));
  assert.equal(said[0], "Work on Linear issue SOL-8: https://linear.app/solopreneur/issue/SOL-8/switch-from-aliyun-bailian");
  assert.equal(said[2], `The full issue couldn't be loaded from Linear when this started: "Switch from Aliyun Bailian 节省计划 to OpenCode Go". Read it at its URL first (description, comments, attachments); if you can't, stop and say so.`);
  assert.ok(said.slice(3).join("\n\n").includes("All that is copied here is the start of its description:\n\nstart of it…"));
  assert.equal(said.at(-1), tail);
});

test("a message an agent wrote from the issue replaces the tags with its own words", () => {
  const said = paragraphs(composeMessage(sol, "b", read(), "Fix the expiry switch."));
  assert.equal(said[2], "Fix the expiry switch.");
  assert.ok(said[3].startsWith("This was written from the issue in Linear when this started."));
  assert.ok(!said.join("\n\n").includes("<issue"));
});