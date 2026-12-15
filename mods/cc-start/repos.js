// The repo Start acts on, out of the list its filter shows: the one picked in the dialog while the filter keeps it, else
// the task's suggestion while that is shown, else the first shown. A filter that leaves nothing leaves no repo, so Next
// has nowhere to go and Start has nothing to start in. The dialog keeps the pick apart from this, so clearing the filter
// brings the pick back.

export function effectiveRepo(shown, pick, suggested) {
  const list = shown ?? [];
  const kept = (root) => (root == null ? null : list.find((r) => r.root === root) ?? null);
  return kept(pick) ?? kept(suggested?.root) ?? list[0] ?? null;
}

// The repo a destination names, out of the list as it is now: both the machine and the root have to match, so the
// same path on another computer is another repo, and nothing found means the list no longer has it.
export function repoAt(repos, destination) {
  if (destination?.root == null) return null;
  const machine = destination.machine ?? "";
  return (repos ?? []).find((r) => (r.machine ?? "") === machine && r.root === destination.root) ?? null;
}

// The repo a confirmed destination names, on the machine it was confirmed on. `hosts` is the machines the dialog still
// offers ("" for this computer), so the lookup does not ride on the live step-1 host filter — a machine that becomes
// ready in between leaves a destination confirmed elsewhere alone — and a confirmed machine that has gone away (its
// layout no longer ready) leaves no destination rather than the same path on another computer.
export function destinationRepo(repos, hosts, destination) {
  return (hosts ?? []).includes(destination?.machine ?? "") ? repoAt(repos, destination) : null;
}
