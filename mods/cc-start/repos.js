// The repo Start acts on, out of the list its filter shows: the one picked in the dialog while the filter keeps it, else
// the task's suggestion while that is shown, else the first shown. A filter that leaves nothing leaves no repo, so Next
// has nowhere to go and Start has nothing to start in. The dialog keeps the pick apart from this, so clearing the filter
// brings the pick back.

export function effectiveRepo(shown, pick, suggested) {
  const list = shown ?? [];
  const kept = (root) => (root == null ? null : list.find((r) => r.root === root) ?? null);
  return kept(pick) ?? kept(suggested?.root) ?? list[0] ?? null;
}

// The repo a destination names, out of the list as it is now. Next stores the repo it highlighted — its machine and
// root — and step 2 and Start look that up rather than taking the fallback again, so a scan that publishes repos in
// between cannot move where the work starts. Both the machine and the root have to match: the same path on another
// computer is another repo. Nothing found means the list no longer has it: the dialog then sends you back rather than
// starting somewhere else, so the rule lives here to be tested on its own (test/repos.test.mjs).

export function repoAt(repos, destination) {
  if (destination?.root == null) return null;
  const machine = destination.machine ?? "";
  return (repos ?? []).find((r) => (r.machine ?? "") === machine && r.root === destination.root) ?? null;
}
