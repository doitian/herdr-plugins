// What a shell prompt shows of a checkout — its branch, the files it has changed, how far it is from its upstream —
// as the script that reads it and the parse of its answer. No Herdr imports: git.js runs the script, and
// test/git.test.mjs parses answers under Node.

// One fact per line, each tagged, so an empty value (no branch when HEAD is detached, no upstream) keeps its place.
// `git symbolic-ref` names the branch of an unborn one too, where `rev-parse` would echo its argument instead.
// --no-optional-locks: plain `git status` refreshes the index and holds index.lock, which would fail the git commands
// the agents in that checkout run meanwhile.
export const GIT_STATE_SCRIPT = [
  "git rev-parse --git-dir >/dev/null 2>&1 || exit 3",
  "printf 'branch %s\\n' \"$(git symbolic-ref --short -q HEAD || true)\"",
  "printf 'upstream %s\\n' \"$(git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}' 2>/dev/null || true)\"",
  "printf 'level %s\\n' \"$(git rev-list --left-right --count '@{upstream}...HEAD' 2>/dev/null || echo '- -')\"",
  "printf 'changed %s\\n' \"$(git --no-optional-locks status --porcelain 2>/dev/null | wc -l | tr -d ' ')\"",
].join("\n");

// The script's answer as { branch, upstream, ahead, behind, changed }; null when it doesn't carry one (a folder that
// isn't a checkout, or output from another version). ahead and behind are null without an upstream.
export function parseGitState(stdout) {
  const fact = {};
  for (const line of String(stdout ?? "").split("\n")) {
    const at = line.indexOf(" ");
    if (at > 0) fact[line.slice(0, at)] = line.slice(at + 1).trim();
  }
  if (fact.changed === undefined) return null;
  const [behind, ahead] = /^(\d+)\s+(\d+)$/.test(fact.level ?? "") ? fact.level.split(/\s+/).map(Number) : [null, null];
  return { branch: fact.branch || null, upstream: fact.upstream || null, behind, ahead, changed: Number(fact.changed) || 0 };
}