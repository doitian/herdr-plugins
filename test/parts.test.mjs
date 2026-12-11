// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { addPr, addTicket, dropPr, dropTicket, hasPr, hasTicket } from "../mods/cc-start/parts.js";

const PR = 'When done, open a PR titled "SOL-8: …" and stop.';
const NOTES = "Keep notes on your plan, decisions and assumptions as you go.";
const head = "Work on Linear issue SOL-8: https://linear.app/solopreneur/issue/SOL-8/switch";
const block = "<issue identifier=\"SOL-8\">\n<title>Switch</title>\n<description>\nSteps.\n</description>\n</issue>";
const intro = "The issue is below, copied from Linear when this started.";
const ticket = `${intro}\n\n${block}`;
const tail = `${NOTES} ${PR}`;
const mine = [head, NOTES, ticket].join("\n\n");
const answer = [head, tail, ticket].join("\n\n");
const bare = [head, tail].join("\n\n");
const paras = (text) => text.split("\n\n");

test("the PR sentence is found by its first words, so a filled-in title is still one", () => {
  const filled = answer.replace("SOL-8: …", "SOL-8: switch plans");
  assert.ok(hasPr(filled));
  assert.equal(addPr(filled, PR), filled);
  assert.equal(dropPr(filled), mine);
  assert.equal(dropPr(answer), mine);
});

test("a PR sentence inside the ticket is not the message's, so the checkbox and the click leave it alone", () => {
  const text = [head, NOTES, `${intro}\n\n${block.replace("Steps.", "Steps.\nWhen done, open a PR against staging.")}`].join("\n\n");
  assert.equal(hasPr(text), false);
  assert.equal(dropPr(text), text);
  assert.ok(addPr(text, PR).includes("Steps.\nWhen done, open a PR against staging."));
});

test("an agent's prose is not the instructions either: its note ends them", () => {
  const note = "This was written from the issue in Linear when this started.";
  const text = [head, NOTES, `${note}\n\nThe issue says: when done, open a PR against develop.`].join("\n\n");
  assert.equal(hasPr(text), false);
  assert.equal(dropPr(text), text);
});

test("the PR sentence goes back above the ticket, and last without one", () => {
  assert.deepEqual(paras(addPr(mine, PR)), [head, NOTES, PR, intro, block]);
  assert.deepEqual(paras(addPr([head, NOTES].join("\n\n"), PR)), [head, NOTES, PR]);
  assert.equal(addPr("", PR), PR);
});

test("the ticket is found by its tags, and goes back last", () => {
  assert.equal(addTicket(bare, ticket), `${bare}\n\n${ticket}`);
  assert.equal(dropTicket(addTicket(bare, ticket), ticket), bare);
  assert.equal(dropTicket(answer, ticket), bare);
  assert.equal(dropTicket(answer.replace("</issue>", "<repo name=\"acme/api\"/>\n</issue>"), ticket), bare);
});

test("tags at the top of the box come out, and a block with blank lines in it as one", () => {
  assert.equal(dropTicket(block, ticket), "");
  const spread = [head, tail, `${intro}\n\n<issue identifier="SOL-8">\n<description>\nOne.\n\nTwo.\n</description>\n</issue>`].join("\n\n");
  assert.equal(dropTicket(spread, ticket), bare);
});

test("text you wrote where the tags were, or under them, is never deleted", () => {
  const summary = [head, tail, `${intro}\n\nMy own summary.`, "Also: run tests."].join("\n\n");
  assert.equal(hasTicket(summary), false);
  assert.equal(dropTicket(summary, ticket), summary);
  assert.equal(addTicket(summary, ticket), `${summary}\n\n${block}`);
  assert.equal(dropTicket(`${answer}\nFocus on the API.`, ticket), `${bare}\n\nFocus on the API.`);
});

test("text you added after the PR sentence, or to the line above the tags, stays", () => {
  const more = `${answer.replace(`and stop.`, `and stop. Also run the e2e suite first.`)}`;
  assert.equal(dropPr(more), [head, `${NOTES} Also run the e2e suite first.`, ticket].join("\n\n"));
  const edited = answer.replace(intro, `${intro} IMPORTANT: only touch the backend.`);
  assert.equal(dropTicket(edited, ticket), `${[head, tail].join("\n\n")}\n\n${intro} IMPORTANT: only touch the backend.`);
});

test("a </issue> in the issue's own text does not end the block early", () => {
  const text = [head, tail, `${intro}\n\n<issue identifier="SOL-8">\n<description>\nNever write </issue> in a comment.\n</description>\n</issue>`].join("\n\n");
  assert.equal(dropTicket(text, ticket), bare);
  const cut = [head, tail, `${intro}\n\n<issue identifier="SOL-8">\n<description>\nNever write </issue> in a comment.\n</description>`].join("\n\n");
  assert.equal(dropTicket(cut, ticket), cut);
});

test("an example's </issue> line, inside the description, does not end the tags early", () => {
  const example = [head, tail, `${intro}\n\n<issue identifier="SOL-8">\n<description>\nPut it in a block:\n</issue>\n<comments>Only that.</comments>\n</description>\n<team name="Eng"/>\n</issue>`].join("\n\n");
  assert.equal(dropTicket(example, ticket), bare);
});

test("a whole example of the tags inside the description is payload, not the end", () => {
  const example = [
    '<issue identifier="SOL-8">',
    "<title>Switch</title>",
    "<description>",
    "Keep that shape.",
    '<issue identifier="X">',
    "<description>",
    "Body.",
    "</description>",
    "</issue>",
    "</description>",
    '<team name="Eng"/>',
    "</issue>",
  ].join("\n");
  const text = [head, "Keep notes. My own words.", `${intro}\n\n${example}`].join("\n\n");
  assert.equal(dropTicket(text, ticket), [head, "Keep notes. My own words."].join("\n\n"));
  // An example that is not balanced never closes the block: the box is left alone.
  const unbalanced = [head, tail, `${intro}\n\n${example.replace("</description>\n</issue>", "</issue>")}`].join("\n\n");
  assert.equal(dropTicket(unbalanced, ticket), unbalanced);
});

test("blank lines you wrote are left as they are: only the seam is normalised", () => {
  const sample = [head, "Sample output:\n\n\nExpected 3 lines.", tail, ticket].join("\n\n");
  assert.equal(dropTicket(sample, ticket), [head, "Sample output:\n\n\nExpected 3 lines.", tail].join("\n\n"));
  const own = `${answer}\n\n\nAnd a note.`;
  assert.equal(dropTicket(own, ticket), `${bare}\n\nAnd a note.`);
  assert.equal(dropPr([head, "One.\n\n\nTwo.", tail, ticket].join("\n\n")), [head, "One.\n\n\nTwo.", NOTES, ticket].join("\n\n"));
  assert.equal(dropPr([head, NOTES, "Sample:\n\n\nmore", PR, ticket].join("\n\n")), [head, NOTES, "Sample:\n\n\nmore", ticket].join("\n\n"));
});

test("a PR sentence edited so that it no longer ends as message.js writes it is left alone", () => {
  const edited = answer.replace(PR, 'When done, open a PR titled "SOL-8: fix" and wait for CI. Then ping me.');
  assert.equal(dropPr(edited), edited);
});

test("the ticket out takes your edits inside the tags with them, and nothing below", () => {
  const noted = answer.replace("<title>", "MY NOTE: skip the second comment.\n<title>");
  assert.equal(dropTicket(noted, ticket), bare);
});

test("tags without their closing line are left alone", () => {
  const broken = answer.replace("\n</issue>", "");
  assert.equal(dropTicket(broken, ticket), broken);
});

test("the tags go back last, under the line that introduces them, and nothing is added twice", () => {
  const kept = [head, tail, `${intro}\n\nMy own words.`].join("\n\n");
  assert.equal(addTicket(kept, ticket), `${kept}\n\n${block}`);
  assert.equal(addTicket(answer, ticket), answer);
  assert.equal(addPr(answer, PR), answer);
  assert.equal(addPr(answer, ""), answer);
  assert.equal(dropTicket(answer, ticket), bare);
});