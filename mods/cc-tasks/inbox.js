export const inboxName = (machine) => machine ?? "This computer";

// Keep a drained inbox open: the person may still be reading it. Cycle from its position, skipping
// it and every other empty inbox. A click at zero can still open a working inbox.
export function inboxTargets(rows, current, step = 1) {
  const first = current === undefined;
  let index = first ? -1 : rows.findIndex((row) => row.machine === current);
  if (index < 0 && step < 0) index = 0;
  const targets = [];
  for (let i = 0; i < rows.length; i++) {
    index = (index + step + rows.length) % rows.length;
    const row = rows[index];
    if (row.count > 0 && row.machine !== current) targets.push(row);
  }
  return first && !targets.length ? rows.filter((row) => row.count !== null) : targets;
}

export function inboxSummary(rows) {
  let total = 0, known = false, partial = false;
  const lines = [];
  for (const { machine, count, stale } of rows) {
    if (count !== null) { total += count; known = true; }
    if (stale || count === null) partial = true;
    const label = count === null ? (stale ? "unavailable" : "checking…") : `${count} pending${stale ? " (last known)" : ""}`;
    lines.push(`${inboxName(machine)}: ${label}`);
  }
  return { total: known ? total : null, partial, tip: lines.join("\n") };
}

export function inboxButtonDot(rows, sidebarShown) {
  if (sidebarShown || !rows?.length) return null;
  const summary = inboxSummary(rows);
  return summary.total > 0 ? summary : null;
}

// Only try machines with work when there is work. A host may have the CLI but not the TUI.
export async function startInbox(hc, targets) {
  const failed = [];
  for (const { machine } of targets) {
    const args = ["run", "--json", "--bg", "--rm", "--no-parent", "--label", "cc.inbox=peek"];
    if (machine) args.push("--on", machine);
    const result = await hc([...args, "--", "hc-inbox-tui"]).catch((error) => ({ stderr: String(error) }));
    if (result.code === 0) {
      const { address } = JSON.parse(result.stdout);
      if (address) return { machine, terminal: address, failed };
    }
    failed.push(`${inboxName(machine)}: ${result.stderr?.trim().split("\n")[0] || "could not start hc-inbox-tui"}`);
  }
  return { failed };
}

// Whether a core terminal is one plannotator-tui started for a review: a review runs its own
// `hc pane --held`, so the program is in the argv whatever the terminal is named.
export function runsReview(terminal) {
  return (terminal?.argv ?? []).some((w) => /(^|[\\/])plannotator-tui(\.exe)?$/.test(w));
}

// Where the inbox dialog's keyboard focus goes. `state` remembers the review terminal the
// inbox handed focus to; while it still runs, focus elsewhere is the person's to place. Once
// it is gone, focus returns to the inbox terminal, twice at most while Herdr settles.
export const INBOX_FOCUS_TRIES = 2;
export function inboxFocus(state, at, reviewAt, reviewLive, inbox) {
  const current = state ?? { review: null, tries: 0 };
  if (at === inbox) return { state: { review: null, tries: 0 }, focus: false };
  if (reviewAt) return { state: { review: reviewAt, tries: 0 }, focus: false };
  if (current.review) {
    if (reviewLive) return { state: current, focus: false };
    return { state: { review: null, tries: 1 }, focus: true };
  }
  if (current.tries > 0 && current.tries < INBOX_FOCUS_TRIES) {
    return { state: { review: null, tries: current.tries + 1 }, focus: true };
  }
  if (current.tries >= INBOX_FOCUS_TRIES) return { state: { review: null, tries: 0 }, focus: false };
  return { state: current, focus: false };
}
