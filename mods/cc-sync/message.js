// The first message Start sends, in Linear's own prompt format: what to work on and where to read it, what to do at the
// end, then the issue in tags — last, so that the ticket is the message's final paragraph. Start's dialog shows this as
// it is and you edit it there, so it is plain text with no imports (test/ loads it). No branch: the job has already made
// one by the time the agent starts.
//
//   Work on Linear issue SOL-8: https://linear.app/…/issue/SOL-8/…
//
//   Keep notes on your plan, decisions and assumptions as you go. When done, open a PR titled "SOL-8: …" and stop.
//
//   The issue is below, copied from Linear when this started: read it at its URL for …
//
//   <issue identifier="SOL-8">
//   <title>…</title>
//   <description>…</description>
//   <comments>…</comments>
//   <team name="…"/>
//   </issue>
//
// The first paragraph names the issue on its own, so it can be kept while the rest is replaced with your own words. A
// message an agent settings' ai.prompt wrote has its prose there instead of the tags, and no checkbox drops it.

const SOURCE = { linear: "Linear", jira: "Jira", github: "GitHub" };
// What an issue sits in, as the tag Linear's format gives it: a Linear team, a Jira project, a GitHub repo.
const CONTAINER = { linear: (item) => ["team", item.team], jira: (item) => ["project", item.project], github: (item) => ["repo", item.repo] };
const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const comment = (c) => `${c.author?.name || "Someone"}, ${String(c.createdAt ?? "").slice(0, 10)}:\n${String(c.body ?? "").trim()}`;
const COPIED = "read it at its URL for its images, attachments and anything added since";
const writtenIntro = (source) => `This was written from the issue in ${source} when this started. Read the issue at its URL for its images, attachments and anything added since.`;

// An issue's comments oldest first, as both the tags and an agent writing the message from them show it.
export const commentsText = (comments) => (comments ?? []).map(comment).join("\n\n");

// What the message asks for at the end: notes as it goes, then the PR that is the delivery. Start's checkbox toggles the
// PR one, so it is a sentence of its own.
export const NOTES = "Keep notes on your plan, decisions and assumptions as you go.";
export const prSentence = (item) => `When done, open a PR ${item.provider === "github" ? `that closes #${item.number}` : `titled "${item.identifier}: …"`} and stop.`;

// The ticket in Linear's tags, each part of it only when the item has it.
function issueTags(item, { title, description, comments }) {
  const container = CONTAINER[item.provider]?.(item);
  return [
    `<issue identifier="${item.identifier}">`,
    ...(title ? [`<title>${title}</title>`] : []),
    ...(description ? ["<description>", description, "</description>"] : []),
    ...(comments ? ["<comments>", comments, "</comments>"] : []),
    ...(container?.[1] ? [`<${container[0]} name="${oneLine(container[1])}"/>`] : []),
    "</issue>",
  ].join("\n");
}

// The ticket's own paragraphs: the line on where it was read from, then the issue in tags. Start's checkbox adds or
// drops them in the box, so they are text of their own — "" when a read that failed left nothing of the issue to attach.
export function ticketText(item, full) {
  const source = SOURCE[item.provider] ?? "the tracker";
  if (!full) {
    const title = oneLine(item.title), start = String(item.description ?? "").trim();
    const held = [title && "its title", start && "the start of its description"].filter(Boolean);
    return held.length ? [`All that is copied below is ${held.join(" and ")}.`,
      issueTags(item, { title, description: start && `${start}…` })].join("\n\n") : "";
  }
  return [`The issue is below, copied from ${source} when this started: ${COPIED}.${full.partial ? " Some comments may be missing from it." : ""}`,
    issueTags(item, { title: oneLine(item.title), description: String(full.description ?? "").trim(), comments: commentsText(full.comments) })].join("\n\n");
}

// `full` is the issue read when Start opens ({description, comments, partial}), null when that read failed; `written`
// is the message an agent settings' ai.prompt wrote from it, which replaces the issue in tags with its own prose.
// `pr` and `ticket` are Start's two checkboxes: false leaves the PR sentence, or the ticket in tags, out.
export function composeMessage(item, full, written = "", { pr = true, ticket = true } = {}) {
  const source = SOURCE[item.provider] ?? "the tracker";
  return [
    `Work on ${source} issue ${item.identifier}: ${item.url}`,
    !full && `The full issue couldn't be loaded from ${source} when this started. Read it at its URL first (description, comments, attachments); if you can't, stop and say so.`,
    // What to do at the end comes before the ticket, so that the ticket is the message's last part.
    pr ? `${NOTES} ${prSentence(item)}` : NOTES,
    written ? `${writtenIntro(source)}\n\n${written.trim()}` : ticket && ticketText(item, full),
  ].filter(Boolean).join("\n\n");
}