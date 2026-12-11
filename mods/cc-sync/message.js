// The first message Start sends, in Linear's own prompt format: what to work on and where to read it, the branch to
// use, then the issue in tags, then what to do at the end. Start's dialog shows this as it is and you edit it there,
// so it is plain text with no imports (test/ loads it).
//
//   Work on Linear issue SOL-8: https://linear.app/…/issue/SOL-8/…
//
//   Suggested branch name: doitian/sol-8-…
//
//   <issue identifier="SOL-8">
//   <title>…</title>
//   <description>…</description>
//   <comments>…</comments>
//   <team name="…"/>
//   </issue>
//
// The first paragraph names the issue on its own, so it can be kept while the rest is replaced with your own words.

const SOURCE = { linear: "Linear", jira: "Jira", github: "GitHub" };
// What an issue sits in, as the tag Linear's format gives it: a Linear team, a Jira project, a GitHub repo.
const CONTAINER = { linear: (item) => ["team", item.team], jira: (item) => ["project", item.project], github: (item) => ["repo", item.repo] };
const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const comment = (c) => `${c.author?.name || "Someone"}, ${String(c.createdAt ?? "").slice(0, 10)}:\n${String(c.body ?? "").trim()}`;

// An issue's comments oldest first, as both the tags and an agent writing the message from them show it.
export const commentsText = (comments) => (comments ?? []).map(comment).join("\n\n");

// What the message asks for at the end: notes as it goes, then the PR that is the delivery. Start's dialog toggles the
// PR one, so it is a sentence of its own.
export const NOTES = "Keep notes on your plan, decisions and assumptions as you go.";
export const prSentence = (item) => `When done, open a PR ${item.provider === "github" ? `that closes #${item.number}` : `titled "${item.identifier}: …"`} and stop.`;

// `full` is the issue read when Start opens ({description, comments, partial}), null when that read failed; `written`
// is the message an agent settings' ai.prompt wrote from it, which replaces the issue in tags with its own prose.
export function composeMessage(item, branch, full, written = "") {
  const source = SOURCE[item.provider] ?? "the tracker";
  const head = `Work on ${source} issue ${item.identifier}: ${item.url}`;
  const branchLine = branch ? `Suggested branch name: ${branch}` : "";
  const tail = `${NOTES} ${prSentence(item)}`;
  if (!full) {
    const start = (item.description ?? "").trim(), title = oneLine(item.title);
    return [head, branchLine, `The full issue couldn't be loaded from ${source} when this started${title ? `: "${title}"` : ""}. Read it at its URL first (description, comments, attachments); if you can't, stop and say so.`,
      start && `All that is copied here is the start of its description:\n\n${start}…`, tail].filter(Boolean).join("\n\n");
  }
  if (written) {
    return [head, branchLine, written.trim(),
      `This was written from the issue in ${source} when this started. Read the issue at its URL for its images, attachments and anything added since.`,
      tail].filter(Boolean).join("\n\n");
  }
  const comments = commentsText(full.comments);
  const container = CONTAINER[item.provider]?.(item);
  return [head, branchLine, [
    `<issue identifier="${item.identifier}">`,
    `<title>${oneLine(item.title)}</title>`,
    "<description>", String(full.description ?? "").trim(), "</description>",
    ...(comments ? ["<comments>", comments, "</comments>"] : []),
    ...(container?.[1] ? [`<${container[0]} name="${oneLine(container[1])}"/>`] : []),
    "</issue>",
  ].join("\n"), full.partial && "Some comments may be missing here.",
  `Copied from ${source} when this started: read the issue at its URL for its images, attachments and anything added since.`,
  tail].filter(Boolean).join("\n\n");
}