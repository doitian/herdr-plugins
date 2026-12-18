// Nothing in the tests ever loaded a mod: they import the modules a mod's code is built from, so a mod file that doesn't
// parse, or one the app can't load, shipped green — and "the Tasks pane is gone" could only be guessed at from here.
// Every file in the tree is parsed; where Herdr is installed, each mod is also loaded by the app itself, which is the
// only thing that runs it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const mods = readdirSync(join(root, "mods"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name.startsWith("cc-")).map((entry) => entry.name);

const hasHerdr = (() => {
  try { execFileSync("herdr-app", ["--version"], { stdio: "pipe" }); return true; } catch { return false; }
})();

// The parse of the repository's own sources, the layouts' JSON included, is what every machine has:
// `scripts/check-syntax.mjs` is the one place that knows how, and it is given the sources rather than the whole checkout,
// so a scratch folder another test made inside it is never walked. A module that is only imported from a mod is in it
// too.
test("every source file in the tree parses", () => {
  const sources = ["install.mjs", "mods", "layouts", "scripts", "test"].map((path) => join(root, path));
  const said = execFileSync(process.execPath, [join(root, "scripts", "check-syntax.mjs"), ...sources], { encoding: "utf8", stdio: "pipe" });
  assert.match(said, /^\d+ files parse$/m);
});

// `herdr-app check` loads a mod once in the app's own engine, reads its initial description and eager elements, and says
// what a load gets wrong — the same check the installer runs. It is headless and keeps to an empty app home, so a
// machine without Herdr skips this rather than failing.
test("Herdr loads every mod", { skip: hasHerdr ? false : "herdr-app is not installed" }, () => {
  const home = mkdtempSync(join(tmpdir(), "cc-load-"));
  const failed = [];
  for (const name of mods) {
    try {
      execFileSync("herdr-app", ["check", join(root, "mods", name)], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home }, stdio: "pipe" });
    } catch (e) {
      failed.push(`${name}: ${String(e.stderr || e.stdout || e.message).trim().split("\n")[0]}`);
    }
  }
  assert.deepEqual(failed, []);
});
