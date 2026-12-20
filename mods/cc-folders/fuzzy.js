// Scoring for the picker's search box: a query's characters have to come in order, anywhere in the text, and the
// score says how plainly they do.
//
// Every matched character counts, so a longer query scores more; a character that starts a word — after a space, `-`,
// `_`, `/`, `.`, `:`, `#`, `(`, `[`, `{`, `,`, `;`, `@`, `+`, `=` or `\`, at a capital after a lowercase or digit, or at
// the start — counts more than one in the middle of a word; a character right after the one before it counts more than
// one with a gap; each skipped character costs, up to three of them (a further skip costs no more, so a scattered match
// is still found, just ranked below a tighter one); and a match that starts late in the text costs a little. Text that
// starts with the query, or is exactly it, gets a bonus on top.
//
// Only the order matters, compared without case: "bfc" finds "backoffice-feature-flag", and "SC-15" finds it too.

const MATCH = 16;
const BOUNDARY = 12;
const CONSECUTIVE = 8;
const GAP = 3;
const GAP_STEPS = 3;
const LEAD = 2;
const LEAD_CAP = 12;
const PREFIX = 15;
const EXACT = 25;
const SEPARATORS = " -_/.:#([{,;@+=\\";

// Whether the character at `at` starts a word in `chars`. Case is read from the text as written, so a camel hump
// counts, while the comparison itself ignores case.
function startsWordAt(chars, at) {
  if (at === 0) return true;
  const before = chars[at - 1], here = chars[at];
  if (SEPARATORS.includes(before)) return true;
  return /[a-z0-9]/.test(before) && /[A-Z]/.test(here);
}

// Whether the code point at `at` starts a word in `text`. Case is read from the text as written, so a camel hump
// counts, while the comparison itself ignores case.
export function startsWord(text, at) {
  return startsWordAt(Array.from(text ?? ""), at);
}

// The text lowercased as a whole, split into code points, and for each lowered code point the index of the original
// code point it came from, so word starts are still read from the text as written. Whole-string lowercasing is what
// makes final sigma and other contextual case mappings match; per-character lowering would turn `ΟΣ` into `οσ`.
function lowerUnits(text) {
  const source = Array.from(text);
  const lowerText = text.toLowerCase();
  const have = Array.from(lowerText);
  const atOf = new Array(have.length);
  const pieces = source.map((ch) => Array.from(ch.toLowerCase()));
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  if (total === have.length) {
    let j = 0;
    for (let at = 0; at < pieces.length; at++) {
      for (let k = 0; k < pieces[at].length; k++) atOf[j++] = at;
    }
  } else {
    // A contextual mapping changed how many code points a character expands to: walk prefixes to keep the positions.
    let prefix = "", j = 0;
    for (let at = 0; at < source.length; at++) {
      prefix += source[at];
      const count = Array.from(prefix.toLowerCase()).length;
      while (j < count && j < atOf.length) atOf[j++] = at;
    }
    while (j < atOf.length) atOf[j++] = Math.max(0, source.length - 1);
  }
  return { source, lowerText, have, atOf };
}

// How well `pattern` matches `text`: a positive number, higher for a plainer match, or null when the pattern's
// characters are not all there in that order. An empty pattern matches anything with 0. Characters are whole Unicode
// code points, never halves of a surrogate pair.
export function score(pattern, text) {
  if (!pattern) return 0;
  if (!text) return null;
  const wantText = pattern.toLowerCase();
  const want = Array.from(wantText);
  const { source, lowerText, have, atOf } = lowerUnits(text);
  const n = have.length, m = want.length;
  if (m > n) return null;
  // row[j]: the best score with the last character of `want` matched so far landing at `have[j]`.
  let row = new Array(n).fill(-Infinity);
  for (let i = 0; i < m; i++) {
    const next = new Array(n).fill(-Infinity);
    // The best score of an earlier character far enough back that its gap has stopped costing more.
    let far = -Infinity;
    for (let j = i; j < n; j++) {
      const dropped = j - GAP_STEPS - 1;
      if (dropped >= 0 && row[dropped] > far) far = row[dropped];
      if (have[j] !== want[i]) continue;
      const here = MATCH + (startsWordAt(source, atOf[j]) ? BOUNDARY : 0);
      if (i === 0) {
        next[j] = here - Math.min(j * LEAD, LEAD_CAP);
        continue;
      }
      let best = far === -Infinity ? -Infinity : far - GAP * GAP_STEPS;
      for (let skipped = 0; skipped < GAP_STEPS && j - skipped - 1 >= 0; skipped++) {
        const was = row[j - skipped - 1];
        if (was === -Infinity) continue;
        const scored = was + (skipped === 0 ? CONSECUTIVE : -GAP * skipped);
        if (scored > best) best = scored;
      }
      if (best > -Infinity) next[j] = best + here;
    }
    row = next;
  }
  let best = -Infinity;
  for (let j = 0; j < n; j++) if (row[j] > best) best = row[j];
  if (best === -Infinity) return null;
  if (lowerText === wantText) return best + EXACT;
  if (lowerText.startsWith(wantText)) return best + PREFIX;
  return best;
}

// The query's words: whatever is typed is read as separate words that each have to be found, in any field.
export function words(query) {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}
