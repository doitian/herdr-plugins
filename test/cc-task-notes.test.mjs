// node --test test/
// `cc-task.mjs notes` makes an agent's notes file where the file is, and a terminal that has none of its own yet is
// offered the files its space keeps instead of being given one: the file it picks takes this terminal's name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../mods/cc-tasks/cc-task.mjs", import.meta.url));
const ask = (command, arg) => JSON.parse(execFileSync(process.execPath, [SCRIPT, command, JSON.stringify(arg)], { encoding: "utf8" }).trim().split("\n").pop());
const notes = (arg) => ask("notes", arg);
const inRepo = (fn) => {
  const root = mkdtempSync(join(tmpdir(), "cc notes "));
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};
// An agent without a task: its space's files are beside its own, and it may carry on with one of them. Terminal ids are
// a "t" and a base-36 counter, so they have letters in them as often as not.
const SPACE = { file: "api-t42.md", heading: "api · t42", terminal: "t42", prefix: "api-", legacy: "api.md", pick: true, omit: [] };
const put = (root, files) => {
  const dir = join(root, ".agents", "tasks");
  mkdirSync(dir, { recursive: true });
  for (const [name, text, at] of files) {
    writeFileSync(join(dir, name), text);
    if (at) utimesSync(join(dir, name), at, at);
  }
  return dir;
};
const read = (root, name) => readFileSync(join(root, ".agents", "tasks", name), "utf8");
const there = (root, name) => existsSync(join(root, ".agents", "tasks", name));

test("a new notes file for an agent without a task is the terminal's own, titled with its space and terminal", () => {
  inRepo((root) => {
    assert.deepEqual(notes({ root, ...SPACE, on: null }), { file: join(root, ".agents", "tasks", "api-t42.md") });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\n");
    // A terminal id with letters in it is no different, and the file just made is one it could have carried on with.
    assert.deepEqual(notes({ root, ...SPACE, file: "api-t1b1.md", terminal: "t1b1", heading: "api · t1b1", pick: false, on: null }),
      { file: join(root, ".agents", "tasks", "api-t1b1.md") });
    assert.equal(read(root, "api-t1b1.md"), "# api · t1b1\n\n");
  });
});

// An issue's notes are one file, as they always were, and a file left empty is given its title as it always was.
test("a task's notes are one file, with its key and nothing asked", () => {
  inRepo((root) => {
    assert.deepEqual(notes({ root, file: "A-1.md", heading: "A-1: Fix the thing", on: null }),
      { file: join(root, ".agents", "tasks", "A-1.md") });
    assert.equal(read(root, "A-1.md"), "# A-1: Fix the thing\n\n");
    writeFileSync(join(root, ".agents", "tasks", "A-2.md"), "");
    notes({ root, file: "A-2.md", heading: "A-2: Another thing", on: null });
    assert.equal(read(root, "A-2.md"), "# A-2: Another thing\n\n");
  });
});

// Nothing is written until the picker has answered, so there is no empty file for a pick to be moved over. Another
// space's file only starts the same, and an issue's is nobody's to pick.
test("a terminal with no notes of its own is offered its space's, the one written last first", () => {
  inRepo((root) => {
    const old = new Date("2026-01-01T00:00:00Z"), later = new Date("2026-02-01T00:00:00Z");
    put(root, [["api-t7.md", "# api · t7\n\nfirst\n", old], ["api-t19x.md", "# api · t19x\n\nsecond\n", later],
      ["api-server-t3.md", "# api server · t3\n\nother space\n"], ["A-1.md", "# A-1: Fix the thing\n"], ["api.md", "# api\n\n## t7\n\nold\n"]]);
    const made = notes({ root, ...SPACE, on: null });
    assert.deepEqual(made.offers.map((o) => o.file), ["api-t19x.md", "api-t7.md"]);
    assert.equal(made.offers[0].mtime, statSync(join(root, ".agents", "tasks", "api-t19x.md")).mtimeMs);
    assert.ok(!there(root, "api-t42.md"));
  });
});

// A folder named like a note file is nothing to offer, and nothing to move.
test("a folder in the notes folder is not offered, and a pick of one writes a new file", () => {
  inRepo((root) => {
    const dir = put(root, [["api-t7.md", "# api · t7\n\nfirst\n"]]);
    mkdirSync(join(dir, "api-t99.md"));
    assert.deepEqual(notes({ root, ...SPACE, on: null }).offers.map((o) => o.file), ["api-t7.md"]);
    assert.deepEqual(notes({ root, ...SPACE, pick: false, from: "api-t99.md", on: null }), { file: join(root, ".agents", "tasks", "api-t42.md") });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\n");
    assert.ok(statSync(join(dir, "api-t99.md")).isDirectory());
  });
});

// A file another agent still works in is not one to take the notes of.
test("a file in use is not offered, and a file of the terminal's own name is not offered to itself", () => {
  inRepo((root) => {
    put(root, [["api-t7.md", "# api · t7\n\nfirst\n"], ["api-t41.md", "# api · t41\n\nsecond\n"]]);
    const made = notes({ root, ...SPACE, omit: ["api-t41.md"], on: null });
    assert.deepEqual(made.offers.map((o) => o.file), ["api-t7.md"]);
    // The file it was given by a pick is its own: nothing is asked the second time.
    notes({ root, ...SPACE, pick: false, from: "api-t7.md", on: null });
    assert.deepEqual(notes({ root, ...SPACE, on: null }), { file: join(root, ".agents", "tasks", "api-t42.md") });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\nfirst\n");
  });
});

test("a file picked is moved to the terminal's name, and takes its title", () => {
  inRepo((root) => {
    put(root, [["api-t1b1.md", "# api · t1b1\n\nwhat I found out\n"]]);
    assert.deepEqual(notes({ root, ...SPACE, file: "api-t19x.md", terminal: "t19x", heading: "api · t19x", pick: false, from: "api-t1b1.md", on: null }),
      { file: join(root, ".agents", "tasks", "api-t19x.md") });
    assert.equal(read(root, "api-t19x.md"), "# api · t19x\n\nwhat I found out\n");
    assert.ok(!there(root, "api-t1b1.md"));
    // A file written without a title keeps its text, under this terminal's title.
    put(root, [["api-t8.md", "no title here\n"]]);
    notes({ root, ...SPACE, pick: false, from: "api-t8.md", on: null });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\nno title here\n");
  });
});

// A file written meanwhile is this terminal's notes already: the pick is left where it is rather than written over.
test("a pick never replaces a file that is there already", () => {
  inRepo((root) => {
    put(root, [["api-t41.md", "# api · t41\n\nold\n"], ["api-t42.md", "# api · t42\n\nnew\n"]]);
    notes({ root, ...SPACE, pick: false, from: "api-t41.md", on: null });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\nnew\n");
    assert.equal(read(root, "api-t41.md"), "# api · t41\n\nold\n");
  });
});

// Another view publishing a pick has the file's name before its notes are in it: a terminal's file is never filled in
// by anyone else, so what that view publishes stays, and the file it picked is still there for it to remove.
test("a terminal's file is never written into, and a pick of one is left alone", () => {
  inRepo((root) => {
    const dir = put(root, [["api-t41.md", "# api · t41\n\nold\n"], ["api-t42.md", ""]]);
    notes({ root, ...SPACE, pick: false, from: "api-t41.md", on: null });
    assert.equal(read(root, "api-t42.md"), "");
    assert.equal(read(root, "api-t41.md"), "# api · t41\n\nold\n");
    assert.deepEqual(readdirSync(dir).sort(), ["api-t41.md", "api-t42.md"]);
  });
});

// Notes are published whole: nothing half-written is left at the name, and the file written aside to do it is gone.
test("a notes file is published whole, with nothing left beside it", () => {
  inRepo((root) => {
    const dir = put(root, []);
    notes({ root, ...SPACE, pick: false, on: null });
    assert.deepEqual(readdirSync(dir).sort(), ["api-t42.md"]);
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\n");
    put(root, [["api-t7.md", "# api · t7\n\nfirst\n"]]);
    rmSync(join(dir, "api-t42.md"));
    notes({ root, ...SPACE, pick: false, from: "api-t7.md", on: null });
    assert.deepEqual(readdirSync(dir).sort(), ["api-t42.md"]);
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\nfirst\n");
  });
});

// A file being written beside the notes is that writer's own, named at random so no two writers share it: one left
// here by somebody else is neither written into nor removed.
test("a file left beside the notes by another writer is left exactly as it is", () => {
  inRepo((root) => {
    const other = `.api-t42.md.${process.pid}.tmp`;
    const dir = put(root, [[other, "another host's half-written notes\n"]]);
    notes({ root, ...SPACE, on: null });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\n");
    assert.equal(read(root, other), "another host's half-written notes\n");
    assert.deepEqual(readdirSync(dir).sort(), ["api-t42.md", other].sort());
  });
});

// What the picker showed may be gone by the time it is answered, and a name it never showed is nobody's to move: the
// terminal gets a file of its own instead.
test("a pick that is not a note file of the space, or is gone, writes a new file", () => {
  inRepo((root) => {
    put(root, [["api-t7.md", "# api · t7\n\nfirst\n"], ["api-server-t3.md", "# api server · t3\n\nother\n"], ["A-1.md", "# A-1: one\n"]]);
    for (const from of ["../api-t7.md", "api-server-t3.md", "A-1.md", "api-t40.md"]) {
      rmSync(join(root, ".agents", "tasks", "api-t42.md"), { force: true });
      assert.deepEqual(notes({ root, ...SPACE, pick: false, from, on: null }), { file: join(root, ".agents", "tasks", "api-t42.md") });
      assert.equal(read(root, "api-t42.md"), "# api · t42\n\n");
    }
    assert.equal(read(root, "api-t7.md"), "# api · t7\n\nfirst\n");
  });
});

// The space's file kept the terminals' notes under "## <terminal>" before each had a file of its own: this terminal's
// own section comes into its new file, and the file stays for the terminals it still names. They are its notes, so no
// other file is offered first.
test("the notes a space's file kept for a terminal are carried into the terminal's own file, and nothing is asked", () => {
  inRepo((root) => {
    const before = "# api\n\n## t1b1\n\nanother agent's\n\n## t42\n\nmine\n\nmore of it\n";
    put(root, [["api.md", before], ["api-t7.md", "# api · t7\n\nfirst\n"]]);
    assert.deepEqual(notes({ root, ...SPACE, on: null }), { file: join(root, ".agents", "tasks", "api-t42.md") });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\nmine\n\nmore of it\n");
    assert.equal(read(root, "api.md"), before);
    // A terminal id with letters in it is a section like any other, and one of its own is copied the same way.
    notes({ root, ...SPACE, file: "api-t1b1.md", terminal: "t1b1", heading: "api · t1b1", pick: false, on: null });
    assert.equal(read(root, "api-t1b1.md"), "# api · t1b1\n\nanother agent's\n");
  });
});

// The notes of a section are its own until the next terminal's heading: a heading of theirs is part of them, and lines
// that end the other way are read the same.
test("a terminal's section ends at the next terminal's, not at any heading", () => {
  inRepo((root) => {
    const dir = put(root, [["api.md", "# api\r\n\r\n## t42\r\n\r\n## Decisions\r\n\r\none\r\n\r\n## t1b1\r\n\r\nnot mine\r\n"]]);
    notes({ root, ...SPACE, on: null });
    assert.equal(read(root, "api-t42.md"), "# api · t42\n\n## Decisions\n\none\n");
    // And what a summary is written over is those notes until the file of the terminal's own is there.
    assert.equal(ask("context", { root, key: "t1b1", file: "api-t1b1.md", terminal: "t1b1", legacy: "api.md" }).notes, "not mine");
    assert.equal(ask("context", { root, key: "t42", file: "api-t42.md", terminal: "t42", legacy: "api.md" }).notes, "# api · t42\n\n## Decisions\n\none\n");
    assert.equal(ask("context", { root, key: "t7", file: "api-t7.md", terminal: "t7", legacy: "api.md" }).notes, "");
    assert.ok(!existsSync(join(dir, "api-t7.md")));
  });
});

// A section of another terminal is not this one's, and a file of this terminal's own is left as it is.
test("a section of another terminal is not this one's, and a file of this terminal's is never rewritten", () => {
  inRepo((root) => {
    put(root, [["api.md", "# api\r\n\r\n## t4\r\n\r\nnot mine\r\n"], ["api-t42.md", "# mine, written by hand\n\nbody\n"]]);
    assert.deepEqual(notes({ root, ...SPACE, on: null }), { file: join(root, ".agents", "tasks", "api-t42.md") });
    assert.equal(read(root, "api-t42.md"), "# mine, written by hand\n\nbody\n");
    assert.equal(read(root, "api.md"), "# api\r\n\r\n## t4\r\n\r\nnot mine\r\n");
  });
});

test("notes adds /.agents/tasks/ to git info/exclude once", () => {
  inRepo((root) => {
    execFileSync("git", ["init", "-q"], { cwd: root });
    notes({ root, file: "A-1.md", heading: "A-1: Fix the thing", on: null });
    notes({ root, file: "A-2.md", heading: "A-2: Another thing", on: null });
    const lines = readFileSync(join(root, ".git", "info", "exclude"), "utf8").split("\n");
    assert.deepEqual(lines.filter((l) => l === "/.agents/tasks/"), ["/.agents/tasks/"]);
    assert.ok(!lines.includes(".agents/tasks/"));
  });
});
