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
// The line above the tags: theirs when it is the one the message came with, blank lines between the two aside.
const introOf = (lines, tags, ticket) => {
  const said = (ticket ?? "").split("\n")[0].trimEnd();
  if (!said) return tags;
  let at = tags;
  while (at > 0 && lines[at - 1].trim() === "") at--;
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
// a sentence you edited so that it no longer ends that way is left alone.
export function dropPr(text) {
  const lines = linesOf(text), end = startOfTicket(lines);
  const at = lines.findIndex((line, n) => n < (end < 0 ? lines.length : end) && line.includes(PR_START));
  if (at < 0) return text.trimEnd();
  const line = lines[at], start = line.indexOf(PR_START), stop = line.indexOf(PR_END, start);
  if (stop < 0) return text.trimEnd();
  const head = line.slice(0, start).trimEnd(), rest = line.slice(stop + PR_END.length);
  const kept = head ? `${head}${rest}` : rest.trimStart();
  return [...lines.slice(0, at), ...(kept.trim() ? [kept.trimEnd()] : []), ...lines.slice(at + 1)].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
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

// The ticket out: its tags, from the <issue> line to the </issue> one, with the line that introduces them when that line
// is the one the message came with. Lines you edited above the tags, text below them, and tags without their closing
// line are left alone.
export function dropTicket(text, ticket) {
  const said = text.trimEnd(), lines = said.split("\n"), tags = lines.findIndex(isTags);
  if (tags < 0) return said;
  const closes = lines.findIndex((line, n) => n >= tags && line.trim() === "</issue>");
  if (closes < 0) return said;
  return [...lines.slice(0, introOf(lines, tags, ticket)), ...lines.slice(closes + 1)].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}