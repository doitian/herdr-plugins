// node --test test/
// A click that throws and a spawned task that rejects were reported nowhere: no toast, no `herdr-app status` line, so
// the click looked like it did nothing and the task died without a trace. errors.js catches both, shows Herdr's
// notification and writes the message and the stack under the app home; this tests that, and that every mod's copy is
// the same file — a mod may not import another's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOG, QUIET_MS, guarded } from "../mods/cc-tasks/errors.js";

const MODS = ["cc-tasks", "cc-sync", "cc-start", "cc-new-menu", "cc-picker"];
const sources = (mod) => readdirSync(new URL(`../mods/${mod}/`, import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".js") && entry.name !== "errors.js")
  .map((entry) => ({ name: `${mod}/${entry.name}`, text: readFileSync(new URL(`../mods/${mod}/${entry.name}`, import.meta.url), "utf8") }));

test("every mod has the same errors.js", () => {
  const read = (mod) => readFileSync(new URL(`../mods/${mod}/errors.js`, import.meta.url), "utf8");
  for (const mod of MODS.slice(1)) assert.equal(read(mod), read(MODS[0]), `mods/${mod}/errors.js`);
});

test("every click and every spawned task in the mods goes through errors.js", () => {
  const failures = [];
  for (const mod of MODS) {
    for (const { name, text } of sources(mod)) {
      // A handler that isn't the wrapper's is a throw nobody sees; so is a spawn.
      for (const m of text.matchAll(/\.on_click\((?!click\()/g)) failures.push(`${name}: on_click at ${text.slice(0, m.index).split("\n").length}`);
      for (const m of text.matchAll(/(?<![.\w])cx\.spawn\(/g)) failures.push(`${name}: cx.spawn at ${text.slice(0, m.index).split("\n").length}`);
      // A right click fails as silently: the shared stop helpers cannot throw, every other handler is wrapped.
      for (const m of text.matchAll(/\.on_mouse_down\([^\n]*/g)) {
        if (!/click\(|,\s*(ui\.)?stop\)/.test(m[0])) failures.push(`${name}: on_mouse_down at ${text.slice(0, m.index).split("\n").length}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test("each mod makes one guard, and cc-sync's jobs take it", () => {
  for (const mod of MODS) {
    const main = readFileSync(new URL(`../mods/${mod}/main.js`, import.meta.url), "utf8");
    assert.match(main, /import \{ guarded \} from "\.\/errors\.js"/, `mods/${mod}/main.js imports the guard`);
    assert.match(main, /=\s*guarded\(\{/, `mods/${mod}/main.js makes the guard`);
  }
  const sync = readFileSync(new URL("../mods/cc-sync/main.js", import.meta.url), "utf8");
  for (const job of ["StartJobs", "CreateJobs", "WorklogJobs"]) assert.match(sync, new RegExp(`new ${job}\\(spawn\\)`), job);
  assert.match(sync, /new StateSync\(\{ get: shared, set: setShared \}, spawn\)/);
});

// Herdr's readTextFile and writeTextFile: the write happens only if the file still holds what was read, and two
// writes at once are taken one after the other, as Herdr's are.
const readText = async (path) => readFile(path, "utf8").then((text) => text, () => null);
let writing = Promise.resolve();
const writeText = (path, text, expected) => {
  const attempt = writing.then(async () => {
    if (await readText(path) !== expected) throw new Error("the file changed");
    await writeFile(path, text);
    return null;
  });
  writing = attempt.catch(() => null);
  return attempt;
};

function home() {
  const dir = mkdtempSync(join(tmpdir(), "cc-errors-"));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
// The report is written in the background; the toast is not, so a test waits for the file the report made.

function errors({ clock = { now: 0 }, ...more } = {}) {
  const notes = [];
  const guard = guarded({
    notify: (note) => { notes.push(note); return "toast-1"; },
    appHome: () => more.dir,
    read: more.read ?? readText,
    write: more.write ?? writeText,
    now: () => clock.now,
    ...more,
  });
  return { ...guard, notes, clock };
}

const thrower = (message, at) => Object.assign(new Error(message), { stack: `Error: ${message}\n    at ${at}` });

test("a click that throws is caught, shown, and written with its stack", async () => {
  const h = home();
  try {
    const { click, notes, settled } = errors({ dir: h.dir });
    const handler = click(() => { throw thrower("star is gone", "detail (main.js:1601:44)"); });
    assert.equal(handler({}, {}), undefined);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, "Command Center: a click failed");
    assert.match(notes[0].body, /star is gone/);
    assert.match(notes[0].body, /recorded in .*cc-errors\.log/);
    assert.equal(notes[0].level, "error");
    await settled();
    const log = readFileSync(join(h.dir, LOG), "utf8");
    assert.match(log, /click at detail \(main\.js:1601:44\): star is gone/);
    assert.match(log, /Error: star is gone\n    at detail \(main\.js:1601:44\)/);
  } finally { h.done(); }
});

test("a click that works does what it did, and says nothing", async () => {
  const h = home();
  try {
    const { click, notes, settled } = errors({ dir: h.dir });
    const handler = click(function (event, cx) { this.calledWith = event.id; cx.stopped = event.id; return 7; });
    const owner = {}, cx = {};
    assert.equal(handler.call(owner, { id: "row-3" }, cx, "more"), 7);
    assert.equal(owner.calledWith, "row-3");
    assert.equal(cx.stopped, "row-3");
    assert.deepEqual(notes, []);
    await settled();
    assert.equal(await readText(join(h.dir, LOG)), null);
  } finally { h.done(); }
});

test("a click whose promise rejects is caught too", async () => {
  const h = home();
  try {
    const { click, notes, settled } = errors({ dir: h.dir });
    const handler = click(async () => { throw thrower("the notes did not open", "takeNotes (main.js:1466:30)"); });
    assert.equal(await handler({}, {}), undefined);
    await settled();
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /the notes did not open/);
  } finally { h.done(); }
});

test("a spawned task that rejects is caught, shown and written", async () => {
  const h = home();
  try {
    const { spawn, notes, settled } = errors({ dir: h.dir });
    const mine = {};
    const cx = { spawn: (body) => body(mine) };
    // It goes on to Herdr's own report of the rejection, as it did before: what this adds is the toast and the file.
    await assert.rejects(spawn(cx, async (task) => { assert.equal(task, mine); throw thrower("the sync died", "tick (main.js:78:9)"); }), /the sync died/);
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, "Command Center: a background task failed");
    assert.match(notes[0].body, /the sync died/);
    await settled();
    assert.match(readFileSync(join(h.dir, LOG), "utf8"), /task at tick \(main\.js:78:9\): the sync died/);
  } finally { h.done(); }
});

test("a spawned task that resolves is left exactly as it was, and says nothing", async () => {
  const h = home();
  try {
    const { spawn, notes, settled } = errors({ dir: h.dir });
    const cx = { spawn: (body) => body({}) };
    assert.equal(await spawn(cx, async () => 3), 3);
    assert.deepEqual(notes, []);
    await settled();
    assert.equal(await readText(join(h.dir, LOG)), null);
  } finally { h.done(); }
});

test("the same failure from the same place is shown and written once a minute, a different one at once", async () => {
  const h = home();
  try {
    const { click, notes, clock, settled } = errors({ dir: h.dir });
    const boom = () => { throw thrower("boom", "here (main.js:10:1)"); };
    for (let i = 0; i < 5; i++) click(boom)({}, {});
    assert.equal(notes.length, 1);
    click(() => { throw thrower("boom elsewhere", "there (main.js:20:1)"); })({}, {});
    assert.equal(notes.length, 2);
    clock.now += QUIET_MS - 1;
    click(boom)({}, {});
    assert.equal(notes.length, 2);
    clock.now += 1;
    click(boom)({}, {});
    assert.equal(notes.length, 3);
    await settled();
    const log = readFileSync(join(h.dir, LOG), "utf8");
    assert.equal(log.match(/click at here /g).length, 2);
    assert.equal(log.match(/click at there /g).length, 1);
  } finally { h.done(); }
});

test("two failures at the same moment each get their line", async () => {
  const h = home();
  try {
    const { click, settled } = errors({ dir: h.dir });
    click(() => { throw thrower("first", "one (main.js:1:1)"); })({}, {});
    click(() => { throw thrower("second", "two (main.js:2:1)"); })({}, {});
    await settled();
    const log = readFileSync(join(h.dir, LOG), "utf8");
    assert.match(log, /first/);
    assert.match(log, /second/);
  } finally { h.done(); }
});

test("a failure from the same place in the next build of the mod is the same failure", async () => {
  const h = home();
  try {
    const { click, notes, settled } = errors({ dir: h.dir });
    const boom = (build) => () => { throw thrower("boom", `<anonymous> (/home/.config/herdr-app/mods/cc-tasks/main.js?v=${build}:10:5)`); };
    click(boom(1))({}, {});
    click(boom(2))({}, {});
    assert.equal(notes.length, 1);
    await settled();
    assert.match(readFileSync(join(h.dir, LOG), "utf8"), /click at <anonymous> \(cc-tasks\/main\.js:10:5\): boom/);
  } finally { h.done(); }
});

test("the log keeps its last stretch, not everything a failure ever said", async () => {
  const h = home();
  try {
    const { click, settled } = errors({ dir: h.dir, keep: 400 });
    for (let i = 0; i < 12; i++) click(() => { throw thrower(`failure ${i}`, `step ${i} (main.js:${i}:1)`); })({}, {});
    await settled();
    const log = readFileSync(join(h.dir, LOG), "utf8");
    assert.ok(log.length <= 400, `the log is ${log.length} bytes`);
    assert.match(log, /failure 11/);
    assert.doesNotMatch(log, /failure 0\b/);
  } finally { h.done(); }
});

test("a report that cannot be shown or written is still not a failure of the click", async () => {
  const h = home();
  try {
    const { click, settled } = guarded({
      notify: () => { throw new Error("no window"); },
      appHome: () => h.dir,
      read: readText,
      write: async () => { throw new Error("read-only"); },
      now: () => 0,
    });
    assert.equal(click(() => { throw thrower("nobody can hear me", "x (main.js:1:1)"); })({}, {}), undefined);
    await settled();
  } finally { h.done(); }
});
