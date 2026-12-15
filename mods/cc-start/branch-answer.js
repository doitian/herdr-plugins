// What a branch name is, whatever makes it: the rules git keeps, the case a ticket's key goes in, and the name a fast
// agent writes from a task's title. Start's dialog and cc-sync both need them — one to show the field, one to run the
// agent — and a mod may not import another's file, so this file is in each of the two and a test keeps them alike.

// A branch name with its ticket key in the tracker's own spelling: `ian/sc-1120-fix` is `ian/SC-1120-fix`.
export function keyAsWritten(branch, identifier) {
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

// The key a branch carries for an item: a Linear or Jira issue's identifier, or a GitHub issue's number, in the case
// settings give it.
export function branchKey(item, lowercase = true) {
  const key = String(item?.provider === "github" ? item?.number : item?.identifier ?? "");
  return lowercase ? key.toLowerCase() : key;
}

// Whether the branch name is the item's own rather than one Start derives from its key and title: a review's branch is
// the PR's, and a Linear issue carries the branch name its team settings wrote. A team's branch template is the owner's
// own rule — the prefix in `ian/sol-8-switch` is there on purpose — so no agent writes over it: only a name Start would
// derive is one an agent may write.
export function ownBranch(item) {
  return item?.provider === "review" || Boolean(item?.branchName);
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

// A branch name from what a fast agent answered for a task: the answer's first line as one name, with the label and the
// quotes an answer wraps it in gone, every run of anything a branch can't hold as one dash, the words in lower case, and
// the key in the case settings give it. It is cut at a dash to `limit` characters, and it is "" when a branch can't be
// that name: the task's key is what the branch and the task list know the work by, so an answer without it at its start
// is no name here, and a name git doesn't take is none either. "" leaves the name the item and settings make.
export function agentBranch(answer, item, lowercase = true, limit = 48) {
  const line = String(answer ?? "").split("\n").map((s) => s.trim()).find(Boolean) ?? "";
  const said = line.replace(/^(?:branch(?:\s*name)?\s*[:=-]\s*)/i, "").replace(/^[`'"*_]+|[`'"*_,;.]+$/g, "").trim();
  const key = branchKey(item, false), lower = key.toLowerCase();
  // The answer carries the task's key at its start, or it is no name for this task.
  const keyed = (name) => !lower || name === lower || name.startsWith(`${lower}-`) || name.startsWith(`${lower}/`);
  let name = said.toLowerCase().replace(/[^a-z0-9/_.-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-/._]+|[-/._]+$/g, "");
  if (!name || !keyed(name)) return "";
  // A branch reads short: the cut falls on a dash where it can. The key has a dash of its own, so a cut inside it is a
  // cut with no name left — asked about again rather than cut down to the key's first word.
  if (name.length > limit) {
    const at = name.lastIndexOf("-", limit - 1);
    name = (at > 0 ? name.slice(0, at) : name.slice(0, limit)).replace(/[-/._]+$/, "");
    if (!keyed(name)) return "";
  }
  name = lowercase ? name : keyAsWritten(name, key);
  return branchProblem(name) ? "" : name;
}
