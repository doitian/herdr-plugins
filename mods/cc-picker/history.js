// What the search box remembers: the last ten queries that ran, newest first, and where ctrl+p and ctrl+n stand in
// them. Kept apart from the drawing so the tests can step through it without a window.
//
// A query is kept when it ran — Enter, or a click, chose a row — and not when the picker was left with Esc, so one
// typed and abandoned on the way out takes no slot. The same search in another case is the same search (matching
// ignores case), moved to the front in the spelling just typed rather than given a second slot, and an eleventh entry
// drops the oldest one.
//
// Stepping is a shell's: ctrl+p from the box as it is shows the newest and then one older each time, stopping at the
// oldest rather than wrapping; ctrl+n walks the same list back and, past the newest, puts back what was in the box
// before the first ctrl+p. Typing into a recalled query does not record it and does not move you off the entry, and
// stepping away loses the edit: the entry is unchanged.

export const LIMIT = 10;
// The localStorage key: this mod's own store file, so the name needs no prefix.
export const KEY = "history";

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// What `localStorage` kept, as a history: strings only, no blanks, and no more than ten of them. Anything it can't
// read is no history, so a store written by a later version — or by something else entirely — costs the box nothing.
export function entries(stored) {
  let list = null;
  try { list = JSON.parse(stored ?? "null"); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((each) => typeof each === "string" && each.trim()).slice(0, LIMIT);
}

// The history with `query` just run: at the front, in the spelling it was typed, and taken from wherever it was. The
// same array comes back when there is nothing to change, so the caller writes nothing.
export function record(list, query) {
  const typed = String(query ?? "").trim();
  if (!typed) return list;
  if (list[0] === typed) return list;
  return [typed, ...list.filter((each) => !same(each, typed))].slice(0, LIMIT);
}

// Where ctrl+p (`by` -1) or ctrl+n (1) goes from `at`, in a history newest first: the value to put in the box, the
// place to step from next, and `draft`, what the box held before the first step of a run — null when nothing is
// recalled. Null when there is nowhere to go: no history, the oldest entry going back, nothing recalled going forward.
export function step({ history, at = null, draft = null, query = "" }, by) {
  if (!history.length) return null;
  if (by < 0) {
    if (at === null) return { at: 0, draft: query, value: history[0] };
    if (at >= history.length - 1) return null;
    return { at: at + 1, draft, value: history[at + 1] };
  }
  if (at === null) return null;
  if (at <= 0) return { at: null, draft: null, value: draft ?? "" };
  return { at: at - 1, draft, value: history[at - 1] };
}
