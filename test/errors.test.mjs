// node --test test/
// A click that throws and a spawned task that rejects were reported nowhere: no toast, no `herdr-app status` line, so
// the click looked like it did nothing and the task died without a trace. errors.js catches both, shows Herdr's
// notification and writes the message and the stack under the app home; this tests that, the limits that keep a loop
// from flooding the window or the file, and that every mod's copy is the same file — a mod may not import another's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PREVIEW, QUIET_MS, SITE_MS, guarded, logFile } from "../mods/cc-tasks/errors.js";

const MODS = ["cc-tasks", "cc-sync", "cc-start", "cc-new-menu", "cc-picker"];
const MOD = "cc-tasks";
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

test("each mod makes one guard for its own log, and cc-sync's jobs take it", () => {
  for (const mod of MODS) {
    const main = readFileSync(new URL(`../mods/${mod}/main.js`, import.meta.url), "utf8");
    assert.match(main, /import \{ guarded \} from "\.\/errors\.js"/, `mods/${mod}/main.js imports the guard`);
    assert.match(main, new RegExp(`=\\s*guarded\\(\\{ mod: "${mod}"`), `mods/${mod}/main.js names its log for ${mod}`);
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
const logAt = (dir, mod = MOD) => join(dir, logFile(mod));
const logOf = (dir, mod = MOD) => readFileSync(logAt(dir, mod), "utf8");

function errors({ clock = { now: 0 }, ...more } = {}) {
  const notes = [];
  const guard = guarded({
    mod: MOD,
    notify: (note) => { notes.push(note); return "toast-1"; },
    appHome: () => more.dir,
    readText: more.readText ?? readText,
    writeText: more.writeText ?? writeText,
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
    await settled();
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, "Command Center: a click failed");
    assert.match(notes[0].body, /star is gone/);
    assert.match(notes[0].body, /— recorded in .*cc-errors-cc-tasks\.log/);
    assert.equal(notes[0].level, "error");
    const log = logOf(h.dir);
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
    assert.equal(await readText(logAt(h.dir)), null);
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

test("a spawned task that rejects keeps rejecting as it did, and is shown and written too", async () => {
  const h = home();
  try {
    const { spawn, notes, settled } = errors({ dir: h.dir });
    const mine = {};
    const cx = { spawn: (body) => body(mine) };
    // Herdr's own report of the rejection is left as it was; what this adds is the toast and the file.
    await assert.rejects(spawn(cx, async (task) => { assert.equal(task, mine); throw thrower("the sync died", "tick (main.js:78:9)"); }), /the sync died/);
    await settled();
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, "Command Center: a background task failed");
    assert.match(notes[0].body, /the sync died/);
    assert.match(logOf(h.dir), /task at tick \(main\.js:78:9\): the sync died/);
  } finally { h.done(); }
});

test("a spawned task that resolves is left exactly as it was, and says nothing", async () => {
  const h = home();
  try {
    const { spawn, notes, settled } = errors({ dir: h.dir });
    const cx = { spawn: (body) => body({}) };
    assert.equal(await spawn(cx, async () => 3), 3);
    await settled();
    assert.deepEqual(notes, []);
    assert.equal(await readText(logAt(h.dir)), null);
  } finally { h.done(); }
});

test("the same failure from the same place is written once a minute, a different one at once", async () => {
  const h = home();
  try {
    const { click, notes, clock, settled } = errors({ dir: h.dir });
    const boom = () => { throw thrower("boom", "here (main.js:10:1)"); };
    for (let i = 0; i < 5; i++) click(boom)({}, {});
    await settled();
    assert.equal(notes.length, 1);
    click(() => { throw thrower("boom elsewhere", "there (main.js:20:1)"); })({}, {});
    await settled();
    assert.equal(notes.length, 2);
    clock.now += QUIET_MS - 1;
    click(boom)({}, {});
    await settled();
    assert.equal(notes.length, 2);
    clock.now += 1;
    click(boom)({}, {});
    await settled();
    assert.equal(notes.length, 3);
    const log = logOf(h.dir);
    assert.equal(log.match(/click at here /g).length, 2);
    assert.equal(log.match(/click at there /g).length, 1);
  } finally { h.done(); }
});

test("one place says a failure once a minute whatever its message, so a loop changing its text cannot flood the window", async () => {
  const h = home();
  try {
    const { click, notes, clock, settled } = errors({ dir: h.dir });
    for (let i = 0; i < 30; i++) click(() => { throw thrower(`ticket ${i} failed`, "loop (main.js:9:1)"); })({}, {});
    await settled();
    assert.equal(notes.length, 1, "thirty failures from one place say one thing");
    click(() => { throw thrower("another place", "other (main.js:3:1)"); })({}, {});
    await settled();
    assert.equal(notes.length, 2);
    clock.now += SITE_MS;
    click(() => { throw thrower("ticket 99 failed", "loop (main.js:9:1)"); })({}, {});
    await settled();
    assert.equal(notes.length, 3);
    // Every distinct failure is still written: the window is what the limit protects, the file is where they are read.
    assert.equal(logOf(h.dir).match(/click at loop \(main\.js:9:1\):/g).length, 31);
  } finally { h.done(); }
});

test("two failures at the same moment each get their line", async () => {
  const h = home();
  try {
    const { click, settled } = errors({ dir: h.dir });
    click(() => { throw thrower("first", "one (main.js:1:1)"); })({}, {});
    click(() => { throw thrower("second", "two (main.js:2:1)"); })({}, {});
    await settled();
    const log = logOf(h.dir);
    assert.match(log, /first/);
    assert.match(log, /second/);
  } finally { h.done(); }
});

test("separate guards writing one destination all land, as a reload's two builds would", async () => {
  const h = home();
  try {
    const guards = Array.from({ length: 5 }, (_, i) => {
      const guard = errors({ dir: h.dir });
      guard.click(() => { throw thrower(`report ${i}`, `step ${i} (main.js:${i}:1)`); })({}, {});
      return guard;
    });
    for (const guard of guards) await guard.settled();
    const log = logOf(h.dir);
    for (let i = 0; i < 5; i++) assert.match(log, new RegExp(`report ${i}\\b`), `report ${i} is in the log`);
    for (const guard of guards) assert.equal(guard.notes.length, 1);
  } finally { h.done(); }
});

test("each mod has a log of its own, so five at once don't contend for one file", async () => {
  const h = home();
  try {
    const guards = ["cc-tasks", "cc-sync", "cc-start", "cc-new-menu", "cc-picker"].map((mod) => {
      const notes = [];
      const guard = guarded({
        mod,
        notify: (note) => { notes.push(note); return "toast-1"; },
        appHome: () => h.dir,
        readText,
        writeText,
        now: () => 0,
      });
      guard.click(() => { throw thrower(`${mod} failed`, "main.js:1:1"); })({}, {});
      return { mod, notes, settled: guard.settled };
    });
    for (const guard of guards) await guard.settled();
    for (const { mod, notes } of guards) {
      assert.equal(notes.length, 1);
      assert.match(notes[0].body, new RegExp(`cc-errors-${mod}\\.log`));
      const log = logOf(h.dir, mod);
      assert.match(log, new RegExp(`${mod} failed`));
      for (const other of MODS.filter((m) => m !== mod)) assert.doesNotMatch(log, new RegExp(`${other} failed`));
    }
  } finally { h.done(); }
});

test("a thrown value that cannot be printed, or whose message and stack throw, is still reported", async () => {
  const h = home();
  try {
    const { click, spawn, notes, settled } = errors({ dir: h.dir });
    const unprintable = Object.create(null);
    assert.doesNotThrow(() => click(() => { throw unprintable; })({}, {}));
    const cx = { spawn: (body) => body({}) };
    await assert.rejects(spawn(cx, async () => { throw unprintable; }), (error) => error === unprintable);
    const hostile = Object.defineProperties({}, {
      message: { get() { throw new Error("no message"); } },
      stack: { get() { throw new Error("no stack"); } },
    });
    assert.doesNotThrow(() => click(() => { throw hostile; })({}, {}));
    await settled();
    // One place, one notification: the spawn's unprintable is the click's again, and the hostile object is the same place.
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /an error that cannot be printed/);
    const log = logOf(h.dir);
    assert.match(log, /an error that cannot be printed/);
    assert.match(log, /\[object Object\]/);
  } finally { h.done(); }
});

test("the log keeps the whole message it recorded, and herdr's frames-only stack doesn't take it away", async () => {
  const h = home();
  try {
    const said = `ticket ENG-1 was not created because the project is gone: ${"detail ".repeat(100)}`.trim();
    const frames = Array.from({ length: 200 }, (_, i) => `    at frame${i} (main.js:${i}:1)`).join("\n");
    const { click, notes, settled } = errors({ dir: h.dir, keep: 1200 });
    click(() => { throw { message: said, stack: frames }; })({}, {});
    await settled();
    const log = logOf(h.dir);
    assert.ok(log.length <= 1200, `the log is ${log.length} bytes`);
    assert.ok(log.includes(said), "the recorded message is whole, not the toast's preview");
    assert.equal(notes[0].body.slice(0, PREVIEW), said.slice(0, PREVIEW));
    assert.ok(!notes[0].body.includes(said.slice(PREVIEW)), "the toast keeps to its preview");
  } finally { h.done(); }
});

test("a stack too large for the room loses its tail, not the newest entry's header", async () => {
  const h = home();
  try {
    const { click, settled } = errors({ dir: h.dir, keep: 600 });
    click(() => { throw thrower("the old failure", "old (main.js:1:1)"); })({}, {});
    await settled();
    const huge = { message: "the new failure", stack: "    at frame (main.js:2:1)\n".repeat(200) };
    click(() => { throw huge; })({}, {});
    await settled();
    const log = logOf(h.dir);
    assert.ok(log.length <= 600, `the log is ${log.length} bytes`);
    assert.match(log, /: the new failure/);
    assert.doesNotMatch(log, /the old failure/);
  } finally { h.done(); }
});

test("the log keeps its last stretch, not everything a failure ever said", async () => {
  const h = home();
  try {
    const { click, settled } = errors({ dir: h.dir, keep: 400 });
    for (let i = 0; i < 12; i++) click(() => { throw thrower(`failure ${i}`, `step ${i} (main.js:${i}:1)`); })({}, {});
    await settled();
    const log = logOf(h.dir);
    assert.ok(log.length <= 400, `the log is ${log.length} bytes`);
    assert.match(log, /failure 11/);
    assert.doesNotMatch(log, /failure 0\b/);
  } finally { h.done(); }
});

test("a log that cannot be written is said not to be, and the click still goes on", async () => {
  const h = home();
  try {
    const { click, notes, settled } = errors({ dir: h.dir, writeText: async () => { throw new Error("read-only"); } });
    assert.equal(click(() => { throw thrower("nobody can write me", "x (main.js:1:1)"); })({}, {}), undefined);
    await settled();
    assert.equal(notes.length, 1);
    assert.match(notes[0].body, /— could not be recorded in .*cc-errors-cc-tasks\.log/);
    assert.doesNotMatch(notes[0].body, /— recorded in /);
  } finally { h.done(); }
});

test("a notification that cannot be shown does not lose the record", async () => {
  const h = home();
  try {
    const { click, settled } = (() => {
      const guard = guarded({
        mod: MOD,
        notify: () => { throw new Error("no window"); },
        appHome: () => h.dir,
        readText,
        writeText,
        now: () => 0,
      });
      return guard;
    })();
    assert.equal(click(() => { throw thrower("nobody can show me", "x (main.js:1:1)"); })({}, {}), undefined);
    await settled();
    assert.match(logOf(h.dir), /nobody can show me/);
  } finally { h.done(); }
});
