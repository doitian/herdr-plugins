// The branch Start makes for a task: a review keeps the PR's branch, a Linear issue the branch name Linear gave it, and
// every other task gets <key>-<title>. The key is in lower case unless settings' `branch` says otherwise, per ticket
// prefix: `{ "lowercase": true, "overrides": { "SC": { "lowercase": false } } }` keeps SC-1120 as it is. Start's dialog
// shows the name in a field, which can be edited, and a fast agent's answer can replace it while it is still untouched.
// What a branch name may be, and how an answer becomes one, is in branch-answer.js, which cc-sync has too.

import { agentBranch, branchProblem, keyAsWritten, keyLowercase, ownBranch } from "./branch-answer.js";

export { branchProblem, keyLowercase, ownBranch };

// The words a branch reads the same without: "Fix the login redirect for an admin" is fix-login-redirect-for-admin.
// Only the articles and the conjunctions, which carry nothing: a preposition can be what a name means (crash-on-save).
const FILLER = new Set(["a", "an", "the", "and", "or"]);

// A title as a branch carries it: its words in lower case, without the little ones, one dash between them, and cut at a
// word boundary to 48 characters — inside a word only when that word is longer than that alone. A title of nothing but
// little words keeps them ("The" → the), so a branch never ends up as its key and a dash.
function titleSlug(title, limit = 48) {
  const words = String(title ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((w) => !FILLER.has(w)), use = kept.length ? kept : words;
  let out = "";
  for (const word of use) {
    const next = out ? `${out}-${word}` : word;
    if (next.length > limit) {
      if (!out) out = word.slice(0, limit);
      break;
    }
    out = next;
  }
  return out;
}

// `<key>-<title>`: the issue's key, then its title as a branch carries it (see titleSlug); a title that makes no slug
// leaves the key alone. Only the key ever keeps its own case, and only when settings say so: a title's capitals
// ("Fix API OAuth") would make a branch nobody types, and a repo's rule for branch names names the key.
export function branchName(item, lowercase = true) {
  if (item.provider === "review") return item.branch;
  // Linear's own branch name is Linear's, but a key kept as written is written here.
  if (item.branchName) return lowercase ? item.branchName : keyAsWritten(item.branchName, item.identifier);
  const key = String(item.provider === "github" ? item.number : item.identifier), slug = titleSlug(item.title);
  return slug ? `${lowercase ? key.toLowerCase() : key}-${slug}` : lowercase ? key.toLowerCase() : key;
}

// The name a field in Start's dialog holds: one you typed (runs of spaces become dashes, which a branch can't carry),
// unless the field is empty or still holds the name it was given — then the item and settings name the branch.
export function typedName(typed, draft) {
  const mine = String(typed ?? "").trim();
  return mine && mine !== String(draft ?? "").trim() ? mine.replace(/\s+/g, "-") : "";
}

// Whether the branch field has been changed from the name it was given, an emptied field included: what is in it is the
// person's then, so an agent's answer is nobody's — even if the field happens to hold the given name again by the time
// the answer arrives.
export function branchEdited(field, draft) {
  return String(field ?? "").trim() !== String(draft ?? "").trim();
}

// What the branch field takes from an answer cc-sync published for its ask: the answer's name as a branch
// (agentBranch), only while the dialog still waits for that ask (`ask`, { id, at, until, item }), on step 1 of that same
// item, before the ask's deadline, and while the field still holds the name it was given — a name typed in it, an
// emptied field, an ask the dialog went on without and a late answer all leave the name the item and settings make, and
// "" is the field as it is. A name the item carries itself (ownBranch) is never replaced either: no agent is asked for
// one, and an answer for it is nobody's.
export function branchAnswer({ answer, ask, item, field, draft, step, lowercase = true }) {
  if (step !== 1 || ownBranch(item) || !ask?.id || answer?.id !== ask.id) return "";
  if (ask.until && Date.now() > ask.until) return "";
  if (!item || item.provider !== ask.item?.provider || item.identifier !== ask.item?.identifier) return "";
  if (branchEdited(field, draft)) return "";
  return agentBranch(answer.name, item, lowercase);
}
