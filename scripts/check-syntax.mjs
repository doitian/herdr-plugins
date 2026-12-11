// Parses every JavaScript and JSON file in the tree: the tests import a few modules, this catches the rest.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const skipped = new Set([".git", "node_modules"]);

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skipped.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (/\.m?js$|\.json$/.test(entry.name)) yield path;
  }
}

const failures = [];
let checked = 0;
for (const path of files(root)) {
  checked++;
  try {
    if (path.endsWith(".json")) JSON.parse(readFileSync(path, "utf8"));
    else execFileSync(process.execPath, ["--check", path], { stdio: "pipe" });
  } catch (error) {
    const reason = String(error.stderr ?? error.message).trim().split("\n")[0];
    failures.push(`${relative(root, path)}: ${reason}`);
  }
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`${checked} files parse`);