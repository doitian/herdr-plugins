// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeMessage, prSentence, ticketText, NOTES } from "../mods/cc-sync/message.js";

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
const head = "Work on Linear issue SOL-8: https://linear.app/solopreneur/issue/SOL-8/switch-from-aliyun-bailian";
const tail = "Keep notes on your plan, decisions and assumptions as you go. When done, open a PR titled \"SOL-8: …\" and stop.";
const below = "The issue is below, copied from Linear when this started: read it at its URL for its images, attachments and anything added since.";
const tags = () => [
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
].join("\n");

test("the first paragraph names the issue at its URL, so it can go on its own, and the branch is the job's", () => {
  const said = paragraphs(composeMessage(sol, read()));
  assert.equal(said[0], head);
  assert.ok(!composeMessage(sol, read()).includes("Suggested branch name"));
  assert.equal(said.at(-1).split("\n")[0], "<issue identifier=\"SOL-8\">");
});

test("what to do at the end comes before the issue, and the issue in tags is the last paragraph", () => {
  assert.deepEqual(paragraphs(composeMessage(sol, read())).slice(1), [tail, below, tags()]);
});

test("an issue without comments has no comments tag", () => {
  assert.ok(!composeMessage(sol, read({ comments: [] })).includes("<comments>"));
});

test("the PR sentence is the delivery, a sentence of its own after the notes one", () => {
  assert.equal(prSentence(sol), 'When done, open a PR titled "SOL-8: …" and stop.');
  assert.equal(prSentence({ ...sol, provider: "github", number: 57, repo: "acme/api" }), "When done, open a PR that closes #57 and stop.");
  assert.equal(paragraphs(composeMessage(sol, read()))[1], `${NOTES} ${prSentence(sol)}`);
  assert.equal(paragraphs(composeMessage(sol, null))[2], `${NOTES} ${prSentence(sol)}`);
});

test("a message with the PR unticked asks for no PR, whatever the read made", () => {
  const bare = (full, written) => composeMessage(sol, full, written, { pr: false });
  for (const [full, written] of [[read(), ""], [null, ""], [read(), "Fix the expiry switch."]]) {
    const said = bare(full, written);
    assert.ok(!said.includes("open a PR"));
    assert.ok(paragraphs(said).includes(NOTES));
  }
  assert.equal(bare(read()), composeMessage(sol, read()).replace(` ${prSentence(sol)}`, ""));
});

test("a message with the ticket unticked is where the issue is and what to do, with no tags", () => {
  assert.deepEqual(paragraphs(composeMessage(sol, read(), "", { ticket: false })), [head, tail]);
  const failed = paragraphs(composeMessage(sol, null, "", { ticket: false }));
  assert.deepEqual(failed.slice(0, 2), [head, "The full issue couldn't be loaded from Linear when this started. Read it at its URL first (description, comments, attachments); if you can't, stop and say so."]);
  assert.equal(failed.at(-1), tail);
});

test("a Jira ticket names its project, a GitHub issue its repo, and the title stays on one line", () => {
  const jira = composeMessage({ ...sol, provider: "jira", identifier: "SC-12", title: "Two\nlines", project: "Solo" }, read());
  assert.ok(jira.startsWith("Work on Jira issue SC-12: "));
  assert.ok(jira.includes("<title>Two lines</title>"));
  assert.ok(jira.includes("<project name=\"Solo\"/>"));
  const issue = composeMessage({ ...sol, provider: "github", number: 57, repo: "acme/api" }, read());
  assert.ok(issue.includes("<repo name=\"acme/api\"/>"));
  assert.ok(issue.endsWith("</issue>"));
});

test("comments that were cut short say so, above the issue", () => {
  const said = paragraphs(composeMessage(sol, read({ partial: true })));
  assert.equal(said[2], `${below} Some comments may be missing from it.`);
  assert.ok(said[3].startsWith("<issue "));
});

test("an issue that couldn't be read says what to do, and its tags still hold what the list had of it", () => {
  const said = paragraphs(composeMessage(sol, null));
  assert.equal(said[0], head);
  assert.equal(said[1], "The full issue couldn't be loaded from Linear when this started. Read it at its URL first (description, comments, attachments); if you can't, stop and say so.");
  assert.equal(said[2], tail);
  assert.equal(said[3], "All that is copied below is its title and the start of its description.");
  assert.deepEqual(said[4].split("\n"), [
    "<issue identifier=\"SOL-8\">",
    "<title>Switch from Aliyun Bailian 节省计划 to OpenCode Go</title>",
    "<description>",
    "start of it…",
    "</description>",
    "<team name=\"Solopreneur\"/>",
    "</issue>",
  ]);
});

test("a read that failed with no description holds its title only", () => {
  const said = paragraphs(composeMessage({ ...sol, description: "" }, null));
  assert.equal(said[3], "All that is copied below is its title.");
  assert.ok(!said[4].includes("<description>"));
});

test("a read that failed with nothing of the issue ends with what to do", () => {
  const said = paragraphs(composeMessage({ ...sol, title: "", description: "" }, null));
  assert.equal(said.at(-1), tail);
  assert.ok(!said.join("\n\n").includes("<issue"));
});

test("a message an agent wrote from the issue replaces the tags with its own words", () => {
  const said = paragraphs(composeMessage(sol, read(), "Fix the expiry switch."));
  assert.ok(said[2].startsWith("This was written from the issue in Linear when this started."));
  assert.equal(said.at(-1), "Fix the expiry switch.");
  assert.ok(!said.join("\n\n").includes("<issue"));
});

test("an agent's own prose is the message, so no checkbox drops it", () => {
  assert.equal(ticketText(sol, read()), `${below}\n\n${tags()}`);
  const failed = ticketText(sol, null);
  assert.ok(failed.startsWith("All that is copied below is its title and the start of its description.\n\n<issue "));
  assert.ok(failed.includes("<description>\nstart of it…\n</description>"));
  assert.equal(composeMessage(sol, read()).endsWith(ticketText(sol, read())), true);
  const written = paragraphs(composeMessage(sol, read(), "Fix the expiry switch.", { ticket: false }));
  assert.deepEqual(written, [head, tail, "This was written from the issue in Linear when this started. Read the issue at its URL for its images, attachments and anything added since.", "Fix the expiry switch."]);
});