// The tasks column over the terminals, and back: layout tree edits only, so test/zoom.test.mjs can run them under
// Node. main hides and the column takes the sheet; its size and limits are what to put back.

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = findNode(child, id); if (found) return found; }
  return null;
}

export function isZoomed(tree) {
  const main = findNode(tree, "main"), tasks = findNode(tree, "tasks");
  return Boolean(main?.hidden && tasks?.size?.weight === 1);
}

// Returns what to restore, or null when the layout has no terminal block or tasks column.
export function zoomTree(tree) {
  const main = findNode(tree, "main"), tasks = findNode(tree, "tasks");
  if (!main || !tasks) return null;
  const saved = { size: tasks.size ?? { px: 380 }, min: tasks.min ?? 280, max: tasks.max };
  main.hidden = true;
  tasks.hidden = false;
  tasks.size = { weight: 1 };
  tasks.min = 0;
  delete tasks.max;
  return saved;
}

// main shows again whatever it was before: the point of leaving the zoom is to see the terminals.
export function restoreTree(tree, saved) {
  const main = findNode(tree, "main"), tasks = findNode(tree, "tasks");
  if (!main || !tasks) return;
  main.hidden = false;
  tasks.size = saved?.size ?? { px: 380 };
  tasks.min = saved?.min ?? 280;
  if (saved?.max === undefined) delete tasks.max; else tasks.max = saved.max;
}