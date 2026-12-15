// The repo Start acts on, out of the list its filter shows: the one picked in the dialog while the filter keeps it, else
// the task's suggestion while that is shown, else the first shown. A filter that leaves nothing leaves no repo, so Next
// has nowhere to go and Start has nothing to start in. The dialog keeps the pick apart from this, so clearing the filter
// brings the pick back; the rule lives here so it can be tested on its own (test/repos.test.mjs).

export function effectiveRepo(shown, pick, suggested) {
  const list = shown ?? [];
  const kept = (root) => (root == null ? null : list.find((r) => r.root === root) ?? null);
  return kept(pick) ?? kept(suggested?.root) ?? list[0] ?? null;
}
