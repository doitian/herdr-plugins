// What the details panel says after an action it took there: "Copied the prompt." at the row that copied, "Summary
// cleared." under the summary. A confirmation belongs to the row or section the action was in, and to its moment: it
// stands CONFIRM_MS after the action and then goes, where a failure stands until the next action on that task says
// something else. A notice carries the action's `text`, the `command` it came from, an `error` flag, and `at`, when it
// was said; the panel keeps one per task, so a second action's notice replaces the first's.
export const CONFIRM_MS = 2_000;

// The notice still to show at `now`, or null once a confirmation's moment has passed. A failure has no such moment.
export const noticeShown = (notice, now) => {
  if (!notice) return null;
  if (notice.error) return notice;
  return now - notice.at < CONFIRM_MS ? notice : null;
};
