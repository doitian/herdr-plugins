// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { findNode, isZoomed, zoomTree, restoreTree } from "../mods/cc-tasks/zoom.js";

const tree = () => ({
  id: "root", type: "row", children: [
    { id: "sidebar", type: "column" },
    { id: "sheet", type: "row", children: [
      { id: "main", type: "block" },
      { id: "tasks", type: "column", size: { px: 420 }, min: 300, max: 900, padding: [1, 0] },
    ] },
  ],
});

test("findNode walks the layout", () => {
  assert.equal(findNode(tree(), "tasks")?.min, 300);
  assert.equal(findNode(tree(), "nope"), null);
});

test("zoom hides the terminal block and gives the column the sheet", () => {
  const t = tree();
  assert.equal(isZoomed(t), false);
  const saved = zoomTree(t);
  assert.deepEqual(saved, { size: { px: 420 }, min: 300, max: 900 });
  assert.equal(isZoomed(t), true);
  assert.deepEqual(findNode(t, "main"), { id: "main", type: "block", hidden: true });
  const tasks = findNode(t, "tasks");
  assert.deepEqual([tasks.size, tasks.min, "max" in tasks, tasks.hidden, tasks.padding], [{ weight: 1 }, 0, false, false, [1, 0]]);
  assert.equal(findNode(t, "sidebar").hidden, undefined);
});

test("leaving the zoom puts the column's own size back and shows the terminals", () => {
  const t = tree(), saved = zoomTree(t);
  restoreTree(t, saved);
  const tasks = findNode(t, "tasks");
  assert.equal(isZoomed(t), false);
  assert.deepEqual([tasks.size, tasks.min, tasks.max, tasks.hidden], [{ px: 420 }, 300, 900, false]);
  assert.equal(findNode(t, "main").hidden, false);
});

test("without a saved size the zoom still shows the terminals and a default column", () => {
  const t = tree();
  zoomTree(t);
  restoreTree(t, null);
  const tasks = findNode(t, "tasks");
  assert.equal(isZoomed(t), false);
  assert.deepEqual([tasks.size, tasks.min, "max" in tasks], [{ px: 380 }, 280, false]);
});

test("a layout without the blocks is left alone", () => {
  const t = { id: "root", type: "row", children: [] };
  assert.equal(zoomTree(t), null);
  assert.equal(isZoomed(t), false);
  restoreTree(t, null);
  assert.deepEqual(t, { id: "root", type: "row", children: [] });
});