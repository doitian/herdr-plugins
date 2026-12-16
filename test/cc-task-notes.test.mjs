// node --test test/
// `cc-task.mjs notes` makes the notes file and the tab's section where the file is, and says where that section is: the
// mod hands the line to the editor, so an agent without a task opens its notes at its own section.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../mods/cc-tasks/cc-task.mjs", import.meta.url));
const notes = (arg) => JSON.parse(execFileSync(process.execPath, [SCRIPT, "notes", JSON.stringify(arg)], { encoding: "utf8" }).trim().split("\n").pop());
const inRepo = (fn) => {
  const root = mkdtempSync(join(tmpdir(), "cc notes "));
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

test("a new notes file for an agent without a task says which line its section is on", () => {
  inRepo((root) => {
    assert.deepEqual(notes({ root, file: "api.md", section: "t42", heading: "api", on: null }),
      { file: join(root, ".agents", "tasks", "api.md"), line: 3 });
    assert.equal(readFileSync(join(root, ".agents", "tasks", "api.md"), "utf8"), "# api\n\n## t42\n\n");
  });
});

test("a task's notes have no section, and no line", () => {
  inRepo((root) => {
    assert.deepEqual(notes({ root, file: "A-1.md", section: null, heading: "A-1: Fix the thing", on: null }),
      { file: join(root, ".agents", "tasks", "A-1.md"), line: null });
  });
});

test("a section is found where it is in a file that has others, and repeated headings keep the first", () => {
  inRepo((root) => {
    const file = join(root, ".agents", "tasks", "api.md");
    mkdirSync(join(root, ".agents", "tasks"), { recursive: true });
    writeFileSync(file, "# api\n\n## t7\n\nnotes\n\n## t42\n\nmore\n\n## t42\n\nagain\n");
    assert.deepEqual(notes({ root, file: "api.md", section: "t42", heading: "api", on: null }), { file, line: 7 });
  });
});

// A file carried between machines may have CRLF lines beside LF ones: a heading is the same line either way, and the
// first of two is the one the editor opens.
test("a heading on a CRLF line is found, and nothing is rewritten", () => {
  inRepo((root) => {
    const file = join(root, ".agents", "tasks", "api.md");
    const text = "# api\r\n\r\n## t42\r\n\r\nfirst\r\n\n## t42\n\nsecond\n";
    mkdirSync(join(root, ".agents", "tasks"), { recursive: true });
    writeFileSync(file, text);
    assert.deepEqual(notes({ root, file: "api.md", section: "t42", heading: "api", on: null }), { file, line: 3 });
    assert.equal(readFileSync(file, "utf8"), text);
  });
});

// A heading's section is the whole line: "## t4" is not "## t42".
test("a section added to an existing file is where it was appended", () => {
  inRepo((root) => {
    const file = join(root, ".agents", "tasks", "api.md");
    mkdirSync(join(root, ".agents", "tasks"), { recursive: true });
    writeFileSync(file, "# api\n\n## t4\n\nnotes");
    assert.deepEqual(notes({ root, file: "api.md", section: "t42", heading: "api", on: null }), { file, line: 7 });
    assert.equal(readFileSync(file, "utf8"), "# api\n\n## t4\n\nnotes\n\n## t42\n\n");
  });
});
