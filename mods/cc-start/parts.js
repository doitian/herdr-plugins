// The parts of the message Start's box holds, added or dropped by the two checkboxes under it: the box is the message,
// so a click on a text you wrote changes that text. A box that still holds cc-sync's answer swaps the answer's texts
// instead, in main.js. A part is found by the words it starts with rather than as a whole, since you edit it (the PR's
// title, say) without detaching it: anything else you wrote around it stays, and the tags go as a whole, edits inside
// them with them, since that is the ticket. No imports, so test/ loads it.

// The PR sentence, as you may have filled its title in, and the words it ends with in the message.
const PR_START = "When done, open a PR", PR_END = "and stop.";
// The first line of the ticket: the one that introduces it, or its tags. The prose an agent settings' ai.prompt wrote
// has its own note in place of both, which is where the message's own instructions end.
const TICKET_LINE = /^(?:The issue is below|All that is copied below|This was written from the issue|<issue )/;
const isTags = (line) => /^<issue /.test(line.trimStart());

const linesOf = (text) => text.trimEnd().split("\n");
const startOfTicket = (lines) => lines.findIndex((line) => TICKET_LINE.test(line.trimStart()));
const blank = (line) => line.trim() === "";
// Two stretches of lines joined where a part came out: the blank lines at the seam are left as one, and every other
// line, in and around the part, is as it was — blank lines you wrote in a sample stay.
const seam = (before, after) => {
  const a = [...before], b = [...after];
  while (a.length > 1 && blank(a.at(-1)) && blank(a.at(-2))) a.pop();
  while (b.length > 1 && blank(b[0]) && blank(b[1])) b.shift();
  if (a.length && b.length && blank(a.at(-1)) && blank(b[0])) b.shift();
  return [...a, ...b];
};
// Where the tags end: the </issue> that closes the outer <issue>. The lines are counted rather than named, since the
// issue's own text may hold a whole example of the format (<issue>, <description>, …, </description>, </issue>): its
// tags go one level in and out, and only a </issue> back at the top closes the block. An unbalanced example never gets
// there, so the box is left alone instead of being cut somewhere wrong.
const OPEN = /^(?:<issue |<description>$|<comments>$)/;
const CLOSE = /^(?:<\/description>|<\/comments>)$/;
const closesAt = (lines, tags) => {
  let depth = 1; // the block's own <issue> is open
  for (let n = tags + 1; n < lines.length; n++) {
    const line = lines[n].trim();
    if (OPEN.test(line)) depth++;
    else if (CLOSE.test(line)) depth = Math.max(1, depth - 1);
    else if (line === "</issue>") { depth--; if (depth === 0) return n; }
  }
  return -1;
};
// The line above the tags: theirs when it is the one the message came with, blank lines between the two aside.
const introOf = (lines, tags, ticket) => {
  const said = (ticket ?? "").split("\n")[0].trimEnd();
  if (!said) return tags;
  let at = tags;
  while (at > 0 && blank(lines[at - 1])) at--;
  return at > 0 && lines[at - 1].trimEnd() === said ? at - 1 : tags;
};

export const hasTicket = (text) => linesOf(text).some(isTags);

// Whether the message's own instructions ask for a PR: only above the ticket, since the issue itself may well say
// "When done, open a PR …".
export const hasPr = (text) => {
  const lines = linesOf(text), end = startOfTicket(lines);
  return (end < 0 ? lines : lines.slice(0, end)).some((line) => line.includes(PR_START));
};

// The PR sentence in: a line of its own above the ticket, else at the end.
export function addPr(text, part) {
  const said = text.trimEnd();
  if (!part || hasPr(said)) return said;
  const lines = said.split("\n"), at = startOfTicket(lines);
  if (at < 0) return said ? `${said}\n\n${part}` : part;
  const above = lines.slice(0, at);
  while (above.length && above.at(-1).trim() === "") above.pop();
  return [...above, ...(above.length ? [""] : []), part, "", ...lines.slice(at)].join("\n");
}

// The PR sentence out, from its first words to the end of the sentence: what you added after it on the line stays, and
// a sentence you edited so that it no longer ends that way is left alone. A line of its own goes with it; blank lines
// elsewhere are not touched.
export function dropPr(text) {
  const lines = linesOf(text), end = startOfTicket(lines);
  const at = lines.findIndex((line, n) => n < (end < 0 ? lines.length : end) && line.includes(PR_START));
  if (at < 0) return text.trimEnd();
  const line = lines[at], start = line.indexOf(PR_START), stop = line.indexOf(PR_END, start);
  if (stop < 0) return text.trimEnd();
  const head = line.slice(0, start).trimEnd(), rest = line.slice(stop + PR_END.length);
  if (head) return [...lines.slice(0, at), `${head}${rest}`.trimEnd(), ...lines.slice(at + 1)].join("\n").trimEnd();
  const kept = rest.trimStart(), after = kept ? [kept.trimEnd(), ...lines.slice(at + 1)] : lines.slice(at + 1);
  return seam(lines.slice(0, at), after).join("\n").trimEnd();
}

// The ticket in, last: its line on where it was read from, then the tags. The tags go under that line when you kept it
// and deleted them.
export function addTicket(text, part) {
  const said = text.trimEnd();
  if (!part || hasTicket(said)) return said;
  const lines = said.split("\n"), at = startOfTicket(lines), tags = part.split("\n"), first = tags.findIndex((line) => line.includes("<issue "));
  if (at >= 0 && first >= 0) return `${said}\n\n${tags.slice(first).join("\n")}`;
  return said ? `${said}\n\n${part}` : part;
}

// The ticket out: its tags, from the <issue> line to the one that closes it, with the line that introduces them when
// that line is the one the message came with. Lines you edited above the tags, text below them, and tags without their
// closing line are left alone.
export function dropTicket(text, ticket) {
  const said = text.trimEnd(), lines = said.split("\n"), tags = lines.findIndex(isTags);
  if (tags < 0) return said;
  const closes = closesAt(lines, tags);
  if (closes < 0) return said;
  return seam(lines.slice(0, introOf(lines, tags, ticket)), lines.slice(closes + 1)).join("\n").trimEnd();
}