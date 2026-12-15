// The branch Start makes for a task: a review keeps the PR's branch, a Linear issue the branch name Linear gave it, and
// every other task gets <key>-<title>. The key is in lower case unless settings' `branch` says otherwise, per ticket
// prefix: `{ "lowercase": true, "overrides": { "SC": { "lowercase": false } } }` keeps SC-1120 as it is. Start's dialog
// shows the name in a field, which can be edited.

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

// A branch name with its ticket key in the tracker's own spelling: `ian/sc-1120-fix` is `ian/SC-1120-fix`.
function keyAsWritten(branch, identifier) {
  const key = String(identifier ?? ""), found = key ? String(branch ?? "").toLowerCase().indexOf(key.toLowerCase()) : -1;
  return found < 0 ? branch : `${branch.slice(0, found)}${key}${branch.slice(found + key.length)}`;
}

// Whether a ticket's key comes out in lower case: settings' `branch.lowercase`, unless the key's prefix ("SC" of
// "SC-1120") has a rule of its own — `{ "lowercase": false }`, or `false` for short. A rule is matched in any case, so
// a file may write "sc", and only a key shaped like a ticket's (`SC-1120`) is asked about: nothing else has a prefix.
export function keyLowercase(identifier, branch) {
  const key = String(identifier ?? ""), prefix = key.split("-")[0].toLowerCase();
  const override = /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(key)
    ? Object.entries(branch?.overrides ?? {}).find(([name]) => String(name).toLowerCase() === prefix)?.[1]
    : undefined;
  return (typeof override === "boolean" ? override : override?.lowercase ?? branch?.lowercase) !== false;
}

// The name a field in Start's dialog holds: one you typed (runs of spaces become dashes, which a branch can't carry),
// unless the field is empty or still holds the name it was given — then the item and settings name the branch.
export function typedName(typed, draft) {
  const mine = String(typed ?? "").trim();
  return mine && mine !== String(draft ?? "").trim() ? mine.replace(/\s+/g, "-") : "";
}

// What keeps a name from being a branch: git's own rules, the ones a typo reaches. A branch name goes to git as one
// argument, on this computer and on another one (`exec` takes argv, not a shell line), so only git's rules are here.
// "" when the name can be one.
export function branchProblem(name) {
  if (!name) return "A branch needs a name.";
  if (/[\s\x00-\x1f\x7f~^:?*[\\]/.test(name)) return "A branch name has no spaces, control characters, ~ ^ : ? * [ or \\.";
  if (name.startsWith("-") || name.startsWith("/")) return "A branch name doesn't start with - or /.";
  if (name.includes("..") || name.includes("@{") || name.includes("//")) return "A branch name has no .., @{ or //.";
  if (name.endsWith("/") || name.endsWith(".")) return "A branch name doesn't end with / or .";
  if (name === "@" || name === "HEAD") return `${name} is not a branch name git takes.`;
  if (name.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock"))) return "A branch name has no part starting with . or ending with .lock.";
  return "";
}
