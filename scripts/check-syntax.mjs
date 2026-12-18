// Parses every JavaScript and JSON file in the tree, or the paths given (a folder is walked, a file is checked), which
// is how the tests run it: on the sources alone, so a scratch folder another test made in the checkout is not in the
// way of the walk.

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const skipped = new Set([".git", "node_modules"]);
const targets = process.argv.length > 2 ? process.argv.slice(2).map((path) => resolve(path)) : [root];

function* files(path) {
  if (lstatSync(path).isDirectory()) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (skipped.has(entry.name)) continue;
      yield* files(join(path, entry.name));
    }
  } else if (/\.m?js$|\.json$/.test(path)) yield path;
}

const failures = [];
let checked = 0;
for (const target of targets) for (const path of files(target)) {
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
