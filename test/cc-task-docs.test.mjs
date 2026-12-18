// node --test
// cc-task.mjs's notes with settings that keep them in Linear documents: the file it makes otherwise, the error when the
// team the documents live in is not set, and the documents themselves — through a Linear that `--import` stands in for,
// so that nothing here reaches the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { unmarkedKind } from "../mods/cc-tasks/files.js";

const SCRIPT = fileURLToPath(new URL("../mods/cc-tasks/cc-task.mjs", import.meta.url));
const FAKE = pathToFileURL(fileURLToPath(new URL("./fake-linear.mjs", import.meta.url))).href;
const TEAM = { teams: [{ id: "t1", key: "SOL", name: "Solopreneur" }], issues: ["SOL-43"], documents: [] };
const SETTINGS = { linear: { apiKey: "key" }, notes: { editor: "nvim" } };
const LIN_DOCS = { ...SETTINGS, notes: { ...SETTINGS.notes, documents: { enabled: true, team: "SOL" } } };

// An app home with a settings file and a Linear with the state the test gives it, and the `notes` a panel asks for: one
// file, or the document the settings keep them in. `ask` runs cc-task.mjs with that Linear standing in for the API;
// `askAsync` runs one whose answer the test waits for itself, so that it can act while the request is in flight.
function withApp(settings, state, fn, extraEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cc-docs-")), clean = () => rmSync(dir, { recursive: true, force: true });
  let result;
  try {
    mkdirSync(join(dir, "app"));
    writeFileSync(join(dir, "app", "command-center.json"), JSON.stringify(settings));
    writeFileSync(join(dir, "linear.json"), JSON.stringify(state));
    const env = { ...process.env, HERDR_APP_HOME: join(dir, "app"), FAKE_LINEAR: join(dir, "linear.json"), ...extraEnv };
    const answer = (out) => ({ code: 0, out: JSON.parse(out.trim().split("\n").pop()) });
    const ask = (command, arg) => {
      try {
        const out = execFileSync(process.execPath, ["--import", FAKE, SCRIPT, command, JSON.stringify(arg)],
          { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
        return answer(out);
      } catch (e) { return { code: e.status, said: `${e.stderr ?? ""}${e.stdout ?? ""}`.trim() }; }
    };
    const askAsync = (command, arg) => new Promise((resolve) => {
      const child = spawn(process.execPath, ["--import", FAKE, SCRIPT, command, JSON.stringify(arg)], { env, stdio: ["ignore", "pipe", "pipe"] });
      let out = "", err = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { err += d; });
      child.on("error", (e) => resolve({ code: -1, said: String(e?.message ?? e) }));
      child.on("close", (code) => resolve(code === 0 ? answer(out) : { code, said: `${err}${out}`.trim() }));
    });
    const root = join(dir, "repo"), file = { root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const doc = { doc: { parent: "Solopreneur", title: "SOL-12" }, pick: false, omit: [] };
    result = fn({ ask, askAsync, root, file, doc, dir, linear: () => JSON.parse(readFileSync(join(dir, "linear.json"), "utf8")),
      setLinear: (state) => writeFileSync(join(dir, "linear.json"), JSON.stringify(state)) });
  } catch (e) { clean(); throw e; }
  return result && typeof result.then === "function" ? result.finally(clean) : (clean(), result);
}

// A command sent to another machine runs this file's source through `node --input-type=module -` in a folder that has no
// mod in it: every module cc-task.mjs itself imports statically has to be there, so the Linear documents module is
// loaded only where documents are used. This is that loader, with file notes selected.
test("a command forwarded to another machine runs from its own source, with no mod folder beside it", () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-forward-"));
  try {
    const root = join(dir, "repo");
    mkdirSync(join(root, ".agents", "tasks"), { recursive: true });
    writeFileSync(join(root, ".agents", "tasks", "A-1.md"), "# A-1: one\n\nthe notes\n");
    const source = readFileSync(SCRIPT, "utf8");
    const ask = (command, arg) => spawnSync(process.execPath, ["--input-type=module", "-", command, JSON.stringify(arg)],
      { input: source, cwd: dir, encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: join(dir, "app") } });
    // The data commands Summarize and Standup run on the machine the repo is on, and `notes` and `clear` as it takes
    // them with `on: null`: all of them are this source on stdin, and none may need the mod's folder.
    const read = ask("context", { root, key: "A-1", file: "A-1.md" });
    assert.equal(read.status, 0, read.stderr);
    assert.equal(JSON.parse(read.stdout.trim().split("\n").pop()).notes, "# A-1: one\n\nthe notes\n");
    const notes = ask("notes", { root, file: "A-2.md", heading: "A-2: two", on: null });
    assert.equal(notes.status, 0, notes.stderr);
    assert.equal(JSON.parse(notes.stdout.trim().split("\n").pop()).file, join(root, ".agents", "tasks", "A-2.md"));
    const cleared = ask("clear", { root, key: "A-1", on: null });
    assert.equal(cleared.status, 0, cleared.stderr);
    // A document's cache is read and written where the file is, the same way: the file and its mark, on that machine.
    const mark = { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "the notes\n", text: "# A-1: one\n\nthe notes\n" };
    const wrote = ask("docwrite", { root, file: "A-1.md", text: mark.text, cache: mark });
    assert.equal(wrote.status, 0, wrote.stderr);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "A-1.md"), "utf8"), mark.text);
    const cached = ask("docfile", { root, file: "A-1.md" });
    assert.equal(cached.status, 0, cached.stderr);
    assert.deepEqual(JSON.parse(cached.stdout.trim().split("\n").pop()), { text: mark.text, cache: mark, kept: "" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Nothing is asked of Linear while the notes are files: the file is made, as it always was.
test("notes are files, and Linear is not asked, until the settings keep them in documents", () => {
  withApp(SETTINGS, TEAM, ({ ask, root, file, doc, linear }) => {
    assert.deepEqual(ask("notes", file), { code: 0, out: { file: join(root, ".agents", "tasks", "SOL-12.md") } });
    assert.ok(existsSync(join(root, ".agents", "tasks", "SOL-12.md")));
    // A document named while the notes are files says which setting decides it, rather than making a file of it.
    const named = ask("notes", doc);
    assert.equal(named.code, 1);
    assert.match(named.said, /notes\.documents is off/);
    assert.deepEqual(linear().documents, []);
  });
});

// On, and without the team the documents of Jira and GitHub tasks live in: an error where the notes are, saying which
// setting is missing, rather than notes made nowhere.
test("documents on without a team says so, and makes nothing", () => {
  withApp({ ...SETTINGS, notes: { documents: { enabled: true } } }, TEAM, ({ ask, doc, linear }) => {
    const said = ask("notes", doc);
    assert.equal(said.code, 1);
    assert.match(said.said, /notes\.documents\.team names no team/);
    assert.deepEqual(linear().documents, []);
  });
});

test("a Jira ticket's notes are a document under its key's prefix, made as its parent is", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, linear }) => {
    // A ticket whose item names a Jira project: the document is under the key's prefix all the same, and the project's
    // document is nowhere made.
    const doc = { doc: { parent: "SC", title: "SC-12", notesId: "jira:SC-12", alt: "Solopreneur" }, pick: false, omit: [] };
    // A document is no machine's file: one asked for with a machine named is still made from here, not sent there.
    const made = ask("notes", { ...doc, on: "d9l" });
    assert.equal(made.code, 0);
    assert.equal(made.out.doc.title, "SC-12");
    assert.match(made.out.doc.url, /^https:\/\/linear\.app\//);
    const docs = linear().documents;
    assert.deepEqual(docs.map((d) => d.title), ["SC", "SC-12"]);
    assert.equal(docs[1].parentId, docs[0].id);
    // The same task again is the same document, not a second one.
    assert.equal(ask("notes", doc).out.doc.id, made.out.doc.id);
    assert.equal(linear().documents.length, 2);
  });
});

test("an agent with no notes of its own is offered its space's documents, and takes the one it picks", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "api", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "t7", content: "earlier\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "t19", content: "other\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:03.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, linear }) => {
    const space = { doc: { parent: "api", title: "t42" }, pick: true, omit: ["t19"] };
    assert.deepEqual(ask("notes", space).out, { offers: [{ id: "d2", title: "t7", updatedAt: "2026-01-01T00:00:02.000Z" }] });
    // Nothing was made while it was being asked.
    assert.deepEqual(linear().documents.map((d) => d.title), ["api", "t7", "t19"]);
    const taken = ask("notes", { ...space, from: "d2" });
    assert.equal(taken.out.doc.title, "t42");
    assert.deepEqual(linear().documents.map((d) => d.title), ["api", "t42", "t19"]);
    // The pick is the notes from then on: what the panel reads next is that document, with its address — the answer
    // the picker's completion leaves for the row is no different from one the row made itself.
    const read = ask("docread", { doc: { parent: "api", title: "t42" } }).out;
    assert.deepEqual([read.doc.title, read.doc.url, read.text], ["t42", taken.out.doc.url, "earlier\n"]);
  });
});

// "Start a new document" in a picker answers the offers it was shown with no document named and no further offers: this
// terminal's own document is made even while other documents of its space are still there to carry on with, and none of
// them is taken.
test("a picker's fresh choice makes this terminal's own document, the space's others untouched", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "api", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "t7", content: "earlier\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, linear }) => {
    const space = { doc: { parent: "api", title: "t42" } };
    // The offers the picker showed came first; the answer names no document of them.
    assert.deepEqual(ask("notes", { ...space, pick: true, omit: [] }).out.offers.map((o) => o.title), ["t7"]);
    const made = ask("notes", { ...space, pick: false, omit: [] });
    assert.equal(made.code, 0);
    assert.equal(made.out.doc.title, "t42");
    assert.deepEqual(linear().documents.map((d) => d.title), ["api", "t7", "t42"]);
    // And the panel reads it as the notes from then on.
    assert.equal(ask("docread", space).out.doc.title, "t42");
  });
});

// A create names the team it was asked for. One asked for in another team than the configured one — a team changed while
// its picker was open — is refused before anything is made, rather than making the document there and keeping its
// address under the team the row is about.
test("a create asked for in another team than the configured one is refused, and makes nothing", () => {
  const state = { ...TEAM, teams: [{ id: "t1", key: "SOL", name: "Solopreneur" }, { id: "t2", key: "ENG", name: "Engineering" }] };
  withApp(LIN_DOCS, state, ({ ask, doc, linear }) => {
    const said = ask("notes", { ...doc, team: "ENG" });
    assert.equal(said.code, 1);
    assert.match(said.said, /asked for in the team "ENG", and notes\.documents\.team names "SOL"/);
    assert.deepEqual(linear().documents, []);
    // The team it was asked in makes it, as it always did.
    assert.equal(ask("notes", { ...doc, team: "SOL" }).code, 0);
    assert.deepEqual(linear().documents.map((d) => d.title), ["Solopreneur", "SOL-12"]);
  });
});

// The Notes row while a task has no document: docread says so and makes nothing, the row's `notes` makes the one the
// settings' hierarchy puts it in, and the row reads that document from then on. Asking again — a second click, or Open
// in Linear — finds the document it made rather than making a second one.
test("a task with no document yet is read as none, and the row's notes makes the one document", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, doc, linear }) => {
    assert.deepEqual(ask("docread", doc).out, { doc: null, text: null, missing: true, foreign: false, legacy: false, unknown: false, wrote: false, cacheError: null });
    assert.deepEqual(linear().documents, []);
    const made = ask("notes", doc);
    assert.equal(made.code, 0);
    assert.equal(made.out.doc.title, "SOL-12");
    // The document is where the hierarchy puts it: the organization's document, made for it, holds it.
    const docs = linear().documents;
    assert.deepEqual(docs.map((d) => d.title), ["Solopreneur", "SOL-12"]);
    assert.equal(docs[1].parentId, docs[0].id);
    // Once there is one, reading finds it and names its address.
    const read = ask("docread", doc).out;
    assert.deepEqual([read.doc.title, read.doc.url], ["SOL-12", made.out.doc.url]);
    assert.equal(ask("notes", doc).out.doc.id, made.out.doc.id);
    assert.equal(linear().documents.length, 2);
  });
});

test("docread shows the notes the task's document holds, and makes nothing", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "# the notes\n\nwhat I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, linear }) => {
    const read = ask("docread", { doc: { parent: "Solopreneur", title: "SOL-12" } });
    assert.equal(read.code, 0);
    assert.deepEqual([read.out.text, read.out.doc.title], ["# the notes\n\nwhat I wrote\n", "SOL-12"]);
    // A task whose organization's document was never made has no notes, and nothing is made to read nothing.
    assert.deepEqual(ask("docread", { doc: { parent: "Tickets", title: "SOL-12" } }).out,
      { doc: null, text: null, missing: true, foreign: false, legacy: false, unknown: false, wrote: false, cacheError: null });
    assert.equal(linear().documents.length, 2);
  });
});

// The notes a document holds are cached where a file-backed task keeps them: the read writes the file at the task's own
// notes path, a read with Linear unchanged leaves it alone, and a document that changed is written over it. The section
// shows that file, which is what makes its first paint come from disk. The mark beside it names the notes; it holds no
// copy of them, since the file is a cache and Linear is what it holds.
test("a document's notes are cached in the notes file, and refreshed from it when Linear changes", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const id = "SOL:notes:linear:SOL-12";
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md"), mark = join(root, ".agents", "tasks", ".doc", "SOL-12.md.json");
    const first = ask("docread", args);
    assert.equal(first.code, 0);
    const cached = "# SOL-12: Revoke sessions\n\nwhat I wrote\n";
    assert.deepEqual([first.out.text, first.out.wrote, first.out.missing], [cached, true, false]);
    assert.equal(readFileSync(file, "utf8"), cached);
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { lookup: id });
    // Linear unchanged: the file is the notes as they are, and is not written again.
    const again = ask("docread", args);
    assert.deepEqual([again.out.text, again.out.wrote], [cached, false]);
    // Linear changed: the document's notes are written over the file the last read put there.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
    const refreshed = ask("docread", args);
    assert.deepEqual([refreshed.out.text, refreshed.out.wrote], ["# SOL-12: Revoke sessions\n\nwhat I wrote\n\nfrom Linear\n", true]);
    assert.equal(readFileSync(file, "utf8"), refreshed.out.text);
    // The document deleted in Linear: the cache file is all that is left of the notes, and it stays as it is.
    const docs2 = linear().documents;
    setLinear({ ...linear(), documents: [docs2[0], { ...docs2[1], trashed: true }] });
    const gone = ask("docread", args);
    assert.deepEqual([gone.out.doc, gone.out.missing, gone.out.wrote, gone.out.text], [null, true, false, refreshed.out.text]);
    assert.equal(readFileSync(file, "utf8"), refreshed.out.text);
  });
});

// The file is a cache, so a local edit not yet in Linear is silently overwritten by the next read — the trade the user
// accepted for dropping the conflict machinery. The whole document is written over the file, including its earlier
// notes; there is no state in which the file and the document are reconciled.
test("a local edit is overwritten by the next read", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:notes:linear:SOL-12", root, file: "SOL-12.md",
      heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md");
    ask("docread", args);
    writeFileSync(file, "# SOL-12: Revoke sessions\n\nwhat I wrote\n\nmine too\n");
    // Linear unchanged: the document is still what the file must hold, and the edit is overwritten.
    const read = ask("docread", args);
    assert.deepEqual([read.out.text, read.out.wrote], ["# SOL-12: Revoke sessions\n\nwhat I wrote\n", true]);
    assert.equal(readFileSync(file, "utf8"), read.out.text);
    // A document that changed under the edit: still the document, never the file.
    writeFileSync(file, "# SOL-12: Revoke sessions\n\nwhat I wrote\n\nmine too\n");
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
    const both = ask("docread", args);
    assert.deepEqual([both.out.text, both.out.wrote], ["# SOL-12: Revoke sessions\n\nwhat I wrote\n\nfrom Linear\n", true]);
    assert.equal(readFileSync(file, "utf8"), both.out.text);
  });
});

// A notes file that was there before Linear kept them, or a document that Linear no longer has: with a document the
// document is written over the file; with none, the file is the notes, and Upload makes a document holding them.
test("a file kept before Linear did is written from the document, and a document that went leaves it", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "from Linear\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const id = "SOL:notes:linear:SOL-12";
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md");
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nmine\n");
    const read = ask("docread", args);
    assert.deepEqual([read.out.text, read.out.wrote], ["# SOL-12: Revoke sessions\n\nfrom Linear\n", true]);
    assert.equal(readFileSync(file, "utf8"), read.out.text);
    // Linear's document goes: the file it was cached in is all that is left of the notes, and stays.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], trashed: true }] });
    const gone = ask("docread", args);
    assert.deepEqual([gone.out.doc, gone.out.missing, gone.out.text], [null, true, read.out.text]);
    // Upload then makes the document with those notes, where the hierarchy puts it.
    const up = ask("docupload", { ...args, team: "SOL" });
    assert.deepEqual([up.out.added, up.out.doc.title], [true, "SOL-12"]);
    assert.equal(linear().documents.at(-1).content, "from Linear\n");
  });
});

// The document is read first and the file after it, so a save made while Linear is answering is covered by what the
// read writes after it: the save is silently overwritten, as a cache is.
test("an edit saved while Linear is answering is overwritten by the read", async () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  await withApp(LIN_DOCS, state, async ({ ask, askAsync, root, dir, linear, setLinear }) => {
    const id = "SOL:notes:linear:SOL-12";
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    ask("docread", args);
    const file = join(root, ".agents", "tasks", "SOL-12.md"), gate = join(dir, "gate");
    const docs = linear().documents;
    setLinear({ ...linear(), gate, documents: [docs[0], { ...docs[1], content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
    writeFileSync(gate, "");
    const pending = askAsync("docread", args);
    for (let i = 0; i < 500 && !existsSync(`${gate}.waiting`); i++) await new Promise((r) => setTimeout(r, 10));
    writeFileSync(file, "# SOL-12: Revoke sessions\n\nwhat I wrote\n\nmine\n");
    rmSync(gate, { force: true });
    const read = await pending;
    assert.deepEqual([read.out.text, read.out.wrote], ["# SOL-12: Revoke sessions\n\nwhat I wrote\n\nfrom Linear\n", true]);
    assert.equal(readFileSync(file, "utf8"), read.out.text);
  });
});

// Two tasks whose notes files share a name have different documents, and the mark says which notes it was made for: a
// read of the other notes leaves the file and its mark alone, and shows its own document without the file — so a file
// from one note is never written from another's document.
test("a mark for other notes is left alone, and its task's notes are read without a file", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "bob", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "api#1", content: "bob's notes\n", team: "SOL", parentId: "d3", createdAt: "2026-01-01T00:00:04.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root }) => {
    const file = join(root, ".agents", "tasks", "api-1.md"), mark = join(root, ".agents", "tasks", ".doc", "api-1.md.json");
    const read = (parent, id) => ask("docread", { doc: { parent, title: "api#1" }, id, root, file: "api-1.md", heading: "api#1", on: null });
    assert.equal(read("alice", "SOL:document:alice/api#1").out.text, "# api#1\n\nalice's notes\n");
    const aliceFile = readFileSync(file, "utf8"), aliceMark = readFileSync(mark, "utf8");
    // Bob's document is what he sees, and Alice's cache is left exactly as it was.
    const bob = read("bob", "SOL:document:bob/api#1");
    assert.deepEqual([bob.out.text, bob.out.wrote], ["# api#1\n\nbob's notes\n", false]);
    assert.equal(readFileSync(file, "utf8"), aliceFile);
    assert.equal(readFileSync(mark, "utf8"), aliceMark);
    // Alice's own read is still hers.
    assert.equal(read("alice", "SOL:document:alice/api#1").out.text, aliceFile);
  });
});

// A mark of other notes is neither shown to this task nor written over — nor uploaded into its document: the notes belong
// to the task whose mark it is, and its own document is what is written from then on.
test("a foreign mark is not shown, written over or uploaded", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "bob", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "api#1", content: "bob's notes\n", team: "SOL", parentId: "d3", createdAt: "2026-01-01T00:00:04.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const file = join(root, ".agents", "tasks", "api-1.md");
    const args = (parent, id) => ({ doc: { parent, title: "api#1" }, id, root, file: "api-1.md", heading: "api#1", on: null });
    ask("docread", args("alice", "SOL:document:alice/api#1"));
    // Alice writes in her cache, and Bob's read finds it: shown is Bob's document, untouched is Alice's file.
    const mine = "# api#1\n\nalice's notes\n\nmine\n";
    writeFileSync(file, mine);
    const bob = ask("docread", args("bob", "SOL:document:bob/api#1"));
    assert.deepEqual([bob.out.text, bob.out.foreign, bob.out.wrote], ["# api#1\n\nbob's notes\n", true, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
    // Bob's Upload sends nothing of Alice's notes into his document.
    assert.deepEqual(ask("docupload", { ...args("bob", "SOL:document:bob/api#1") }).out, { doc: null, added: false, why: "foreign" });
    assert.equal(linear().documents[3].content, "bob's notes\n");
    // Alice's own Upload still sends hers, and writes the file from what the document holds.
    assert.equal(ask("docupload", args("alice", "SOL:document:alice/api#1")).out.added, true);
  });
});

// A terminal whose notes are still a section of its space's old file: with no document the draft is the notes, shown as
// they are; with a document the document wins and the terminal's file is written from it, the draft left where it is.
test("a draft in the space's old file is shown, and the document wins once there is one", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "api", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "t42", content: "", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "t8", content: "their notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:03.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root }) => {
    wrote(root, "api.md", "# api\n\n## t42\n\nmy draft\n\n## t8\n\nanother draft\n\n## t9\n\nno document's notes\n");
    const read = (title) => ask("docread", { doc: { parent: "api", title }, id: `SOL:notes:key:${title}`,
      root, file: `api-${title}.md`, heading: `api · ${title}`, terminal: title, legacy: "api.md", on: null });
    // No document for t9: the space's old file holds the notes, and no file of its own is made.
    const draft = read("t9");
    assert.deepEqual([draft.out.text, draft.out.missing, draft.out.wrote], ["# api · t9\n\nno document's notes\n", true, false]);
    assert.ok(!existsSync(join(root, ".agents", "tasks", "api-t9.md")));
    assert.equal(ask("docfile", { root, file: "api-t9.md", terminal: "t9", legacy: "api.md" }).out.kept.trim(), "no document's notes");
    // A document, empty or not, is what the file is written from: the draft is not shown any more.
    const empty = read("t42");
    assert.deepEqual([empty.out.text, empty.out.wrote], ["# api · t42\n\n", true]);
    const some = read("t8");
    assert.deepEqual([some.out.text, some.out.wrote], ["# api · t8\n\ntheir notes\n", true]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "api-t8.md"), "utf8"), some.out.text);
  });
});

// A cache that cannot be written is not a read that failed: the document's notes are still shown, and the cache's own
// trouble is said apart from Linear's.
test("an unwritable cache still returns the document's notes", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root }) => {
    // A file where the notes folder goes: the cache cannot be read or written, and Linear can.
    mkdirSync(join(root, ".agents"), { recursive: true });
    writeFileSync(join(root, ".agents", "tasks"), "not a folder\n");
    const read = ask("docread", { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:notes:linear:SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null });
    assert.equal(read.code, 0);
    assert.equal(read.out.text, "# SOL-12: Revoke sessions\n\nthe notes\n");
    assert.ok(read.out.cacheError);
    // Without the notes' file, the document reads as it always did.
    assert.equal(ask("docread", { doc: { parent: "Solopreneur", title: "SOL-12" } }).out.text, "the notes\n");
  });
});

// An upload writes the file from the document it went into, as its cache, whether it appended the notes or found them
// already there; a cache that cannot be written leaves the upload done, and says nothing of it, since the next read
// writes it again.
test("an upload writes the file as the document's cache", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const id = "SOL:notes:linear:SOL-12";
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    const up = ask("docupload", args).out;
    assert.equal(up.added, true);
    const file = join(root, ".agents", "tasks", "SOL-12.md"), mark = join(root, ".agents", "tasks", ".doc", "SOL-12.md.json");
    assert.equal(readFileSync(file, "utf8"), "# SOL-12: Revoke sessions\n\nfrom the file\n");
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { lookup: id });
    // A cache folder that cannot be made: the document is written, and the answer says only what Linear got.
    const docDir = join(root, ".agents", "tasks", ".doc");
    rmSync(docDir, { recursive: true, force: true });
    writeFileSync(docDir, "not a folder\n");
    const again = ask("docupload", args).out;
    assert.deepEqual([again.added, again.why], [false, "already"]);
  });
});

// A document that is there already is all a panel that has not read — or whose read failed — may ask Open in Linear for:
// asked that way, a document is found and opened, and none is made, so no empty one can appear under notes not yet sent.
test("a document is not made for a panel that only knows what it has not read", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, doc, linear }) => {
    const found = ask("notes", { ...doc, existing: true });
    assert.deepEqual([found.out.doc.id, found.out.doc.title], ["d2", "SOL-12"]);
    assert.equal(linear().documents.length, 2);
  });
  withApp(LIN_DOCS, TEAM, ({ ask, doc, linear }) => {
    assert.deepEqual(ask("notes", { ...doc, existing: true }).out, { missing: true });
    assert.deepEqual(linear().documents, []);
  });
});

// Upload is offered on a read that found no document, and the document can be made in Linear before the click lands:
// docupload looks it up again, right before writing, so the notes go into the one Linear has rather than making a second,
// and notes it already ends with are not appended a second time.
test("an upload appends to a document that appeared since the read, and never makes a second one", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, doc, linear, setLinear }) => {
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    const args = { doc: doc.doc, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const read = ask("docread", args).out;
    assert.equal(read.missing, true);
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [...docs, { id: "d9", title: "SOL-12", content: "theirs\n", team: "SOL",
      parentId: "d1", createdAt: "2026-01-01T00:00:09.000Z" }] });
    const up = ask("docupload", args).out;
    assert.deepEqual([up.added, up.doc.id], [true, "d9"]);
    const children = () => linear().documents.filter((d) => d.title === "SOL-12");
    assert.equal(children().length, 1);
    assert.equal(children()[0].content, "theirs\n\nfrom the file\n");
    // The same again: the document ends with the file's notes, so nothing is appended to it twice.
    const again = ask("docupload", args).out;
    assert.deepEqual([again.added, again.why, again.doc.id], [false, "already", "d9"]);
    assert.equal(children().length, 1);
    assert.equal(children()[0].content, "theirs\n\nfrom the file\n");
  });
});

// No document is made empty under notes this task already holds, whichever action asked for it: the command reads the
// notes where they are — its file, or the section a space's old file keeps for the terminal — and answers that there is
// no document, with the words for it, so the panel reads again and Upload makes one with those notes. Read now, not from
// what the panel last saw, so a file written after its read counts too.
test("no document is made empty over notes this task has not sent", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, doc, linear }) => {
    const args = { ...doc, id: "SOL:document:Solopreneur/SOL-12", github: "", root, file: "SOL-12.md",
      heading: "SOL-12: Revoke sessions", terminal: null, legacy: null, on: null };
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    const refused = ask("notes", args);
    assert.equal(refused.code, 0);
    assert.deepEqual(refused.out, { missing: true,
      text: "These notes are in a file here and have not been sent to Linear: Upload makes the document with them." });
    assert.deepEqual(linear().documents, []);
    // Asked only for a document that is there already: the same no, without the words of a create.
    assert.deepEqual(ask("notes", { ...args, existing: true }).out, { missing: true });
    assert.deepEqual(linear().documents, []);
    // A file that holds nothing to send is no reason to refuse: the document is made where the hierarchy puts it.
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\n");
    const made = ask("notes", args);
    assert.equal(made.out.doc.title, "SOL-12");
    assert.equal(linear().documents.length, 2);
    // A document that is there is found and opened, whatever the notes here hold.
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nsome notes\n");
    assert.equal(ask("notes", { ...args, existing: true }).out.doc.title, "SOL-12");
    assert.equal(linear().documents.length, 2);
  });
  // A draft still in the space's old file is no different from a file of the terminal's own.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    wrote(root, "api.md", "# api\n\n## t42\n\nmy draft\n");
    const refused = ask("notes", { doc: { parent: "api", title: "t42" }, pick: false, omit: [], root, file: "api-t42.md",
      heading: "api · t42", terminal: "t42", legacy: "api.md", on: null });
    assert.equal(refused.out.missing, true);
    assert.match(refused.out.text, /Upload makes the document/);
    assert.deepEqual(linear().documents, []);
  });
});

// A file at the notes' path that is not this task's is no draft of its to wait for: a document is made for this task
// with it left exactly as it is, as docread and docupload leave it. That is an old naming rule's file whose title line
// names another task, one whose mark names other notes, and one that says neither — while a file the user has kept as
// this task's own is its draft, and no document is made empty over it.
test("no document is refused for a file that is another task's", () => {
  // An old rule's file for bob, at the owner-qualified path alice's task reads: it is bob's, and alice's document is made.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const text = "# bob/alice-api#1: Bob's thing\n\nbob's draft\n", file = join(root, ".agents", "tasks", "alice-api-1.md");
    wrote(root, "alice-api-1.md", text);
    const made = ask("notes", { doc: { parent: "alice", title: "api#1" }, id: "SOL:document:alice/api#1", github: "alice/api#1",
      root, file: "alice-api-1.md", heading: "api#1", terminal: null, legacy: null, on: null });
    assert.equal(made.code, 0);
    assert.equal(made.out.doc.title, "api#1");
    assert.equal(readFileSync(file, "utf8"), text);
    assert.equal(linear().documents.length, 2);
  });
  // A mark that names other notes, and an unmarked file whose title line names no task that can be told: neither is this
  // task's draft, and the document is made.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const id = "SOL:document:Solopreneur/SOL-12", file = join(root, ".agents", "tasks", "SOL-12.md"),
      mark = join(root, ".agents", "tasks", ".doc", "SOL-12.md.json"), text = "# SOL-12: Revoke sessions\n\ntheirs\n";
    wrote(root, "SOL-12.md", text);
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(mark, JSON.stringify({ id: "d7", updatedAt: "2026-01-01T00:00:02.000Z", content: "theirs", text,
      lookup: "SOL:document:Solopreneur/SOL-13" }));
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, github: "", root, file: "SOL-12.md",
      heading: "SOL-12: Revoke sessions", terminal: null, legacy: null, on: null };
    assert.equal(ask("notes", args).out.doc.title, "SOL-12");
    assert.equal(readFileSync(file, "utf8"), text);
    assert.equal(JSON.parse(readFileSync(mark, "utf8")).lookup, "SOL:document:Solopreneur/SOL-13");
  });
  withApp(LIN_DOCS, TEAM, ({ ask, root }) => {
    const text = "my private notes\n";
    wrote(root, "alice-api-2.md", text);
    const made = ask("notes", { doc: { parent: "alice", title: "api#2" }, id: "SOL:document:alice/api#2", github: "alice/api#2",
      root, file: "alice-api-2.md", heading: "api#2", terminal: null, legacy: null, on: null });
    assert.equal(made.out.doc.title, "api#2");
    assert.equal(readFileSync(join(root, ".agents", "tasks", "alice-api-2.md"), "utf8"), text);
  });
  // Kept as this task's own — a claim for it — the same file is its draft: no document is made empty over it.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const id = "SOL:document:Solopreneur/SOL-12", text = "# SOL-12: Revoke sessions\n\nmine\n",
      mark = join(root, ".agents", "tasks", ".doc", "SOL-12.md.json");
    wrote(root, "SOL-12.md", text);
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(mark, JSON.stringify({ lookup: id, claim: true }));
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, github: "", root, file: "SOL-12.md",
      heading: "SOL-12: Revoke sessions", terminal: null, legacy: null, on: null };
    const refused = ask("notes", args);
    assert.equal(refused.out.missing, true);
    assert.match(refused.out.text, /Upload makes the document/);
    assert.deepEqual(linear().documents, []);
  });
});

// The notes' machine has no business in opening a document that is there: that is looked for first, and only a create
// reads the notes. A machine that cannot be reached makes no document — notes that were never seen must not be left
// outside one made for them — and says why.
test("a document that is there is opened without the notes' machine", { skip: process.platform === "win32" ? "a failing hc stub" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-away-")), hc = join(dir, "hc");
  try {
    writeFileSync(hc, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const state = { ...TEAM, documents: [
      { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
      { id: "d2", title: "SOL-12", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    ] };
    withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
      const place = { root, file: "SOL-12.md", id: "SOL:document:Solopreneur/SOL-12", github: "", terminal: null, legacy: null, on: "away" };
      const opened = ask("notes", { doc: { parent: "Solopreneur", title: "SOL-12" }, ...place, existing: true });
      assert.equal(opened.code, 0);
      assert.deepEqual([opened.out.doc.title, opened.out.doc.url], ["SOL-12", "https://linear.app/test/document/sol-12-d2"]);
      // Nothing is there, and the notes cannot be read: nothing is made either.
      const refused = ask("notes", { doc: { parent: "Solopreneur", title: "SOL-13" }, ...place });
      assert.notEqual(refused.code, 0);
      assert.match(refused.said, /The notes could not be read, so no document was made/);
      assert.equal(linear().documents.length, 2);
    }, { HC_BIN: hc });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// A notes folder or file that cannot be read is no notes folder with nothing in it: the create makes nothing and says so,
// and once it can be read again the notes are the draft they were — refused as a draft, not made into an empty document
// with them left outside. The section a space's old file keeps for the terminal is read the same strict way.
test("no document is made when the notes here cannot be read",
  { skip: process.platform === "win32" ? "file modes" : false }, () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const notes = join(root, ".agents", "tasks");
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12", github: "",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", terminal: null, legacy: null, on: null };
    chmodSync(notes, 0o000);
    try {
      const refused = ask("notes", args);
      assert.notEqual(refused.code, 0);
      assert.match(refused.said, /The notes could not be read, so no document was made/);
      assert.deepEqual(linear().documents, []);
    } finally { chmodSync(notes, 0o755); }
    // Readable again: the draft is what it was, and no document is made empty over it.
    const held = ask("notes", args);
    assert.equal(held.out.missing, true);
    assert.match(held.out.text, /Upload makes the document/);
    assert.deepEqual(linear().documents, []);
  });
  // The old space file, holding the terminal's section, is read strictly too.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const notes = join(root, ".agents", "tasks");
    wrote(root, "api.md", "# api\n\n## t42\n\nmy draft\n");
    const args = { doc: { parent: "api", title: "t42" }, id: "SOL:document:api/t42", github: "", root, file: "api-t42.md",
      heading: "api · t42", terminal: "t42", legacy: "api.md", on: null };
    chmodSync(notes, 0o000);
    try {
      const refused = ask("notes", args);
      assert.notEqual(refused.code, 0);
      assert.match(refused.said, /The notes could not be read, so no document was made/);
      assert.deepEqual(linear().documents, []);
    } finally { chmodSync(notes, 0o755); }
    assert.equal(ask("notes", args).out.missing, true);
    assert.deepEqual(linear().documents, []);
  });
});

// A summary reads the notes of the file for this task, and an old naming rule's file for another task at the same
// path is no notes of this task's: it contributes nothing, and the summary points at no file.
test("a summary reads no notes from another task's old-rule file", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root }) => {
    wrote(root, "alice-api-1.md", "# bob/alice-api#1: Bob's thing\n\nbob's draft\n");
    wrote(root, "bob-alice-api-1.md", "# bob/alice-api#1: t\n\nbob's notes\n");
    const alice = ask("context", { root, key: "api-1", file: "alice-api-1.md", github: "alice/api#1", on: null }).out;
    assert.deepEqual([alice.notes, alice.notesFile], ["", null]);
    // This task's own file is read as notes, and named for the summary.
    const bob = ask("context", { root, key: "api-1", file: "bob-alice-api-1.md", github: "bob/alice-api#1", on: null }).out;
    assert.equal(bob.notes, "# bob/alice-api#1: t\n\nbob's notes\n");
    assert.equal(bob.notesFile, join(root, ".agents", "tasks", "bob-alice-api-1.md"));
  });
});

// Summarize reads the document as it runs, not what the panel last showed: a document it can't read stops it before any
// AI run, with Linear's words, rather than summarizing against no notes.
test("summarize reads the task's document itself, and a read that fails stops it", () => {
  withApp(LIN_DOCS, { ...TEAM, teams: [] }, ({ ask, root }) => {
    const said = ask("summarize", { notes: { root, key: "SOL-12", file: "SOL-12.md", doc: { parent: "Solopreneur", title: "SOL-12" } },
      title: "SOL-12", present: ["t1"], agents: [{ key: "t1", label: "one", agent: "claude-code", cwd: root, on: null }] });
    assert.equal(said.code, 1);
    assert.match(said.said, /no team with the key "SOL"/);
  });
});

// A task whose document was never made has no notes yet, which is not a read failure: the summary is written over the
// work without them, and only what Linear or the setting gets wrong stops it.
test("summarize with no notes document yet summarizes without notes", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root }) => {
    const said = ask("summarize", { notes: { root, key: "SOL-12", file: "SOL-12.md", doc: { parent: "Solopreneur", title: "SOL-12" } },
      title: "SOL-12", present: ["t1"], agents: [{ key: "t1", label: "one", agent: "claude-code", cwd: root, on: null }] });
    // It got past the notes and stopped where the transcript should have been.
    assert.equal(said.code, 1);
    assert.doesNotMatch(said.said, /notes document/);
    assert.match(said.said, /transcript/);
  });
});

test("docread with the notes in files says so, and a team Linear can't see says which", () => {
  withApp(SETTINGS, TEAM, ({ ask, doc }) => {
    const said = ask("docread", doc);
    assert.equal(said.code, 1);
    assert.match(said.said, /notes\.documents is off/);
  });
  // A team Linear can't see says which, when the notes are made and when they are only read.
  withApp(LIN_DOCS, { ...TEAM, teams: [] }, ({ ask, doc }) => {
    const said = ask("notes", doc);
    assert.equal(said.code, 1);
    assert.match(said.said, /no team with the key "SOL"/);
    const read = ask("docread", doc);
    assert.equal(read.code, 1);
    assert.match(read.said, /no team with the key "SOL"/);
  });
});

// The file a task's notes were kept in, as the panel finds it: `.agents/tasks/<name>` of the repo it is on.
const wrote = (root, name, text) => {
  mkdirSync(join(root, ".agents", "tasks"), { recursive: true });
  writeFileSync(join(root, ".agents", "tasks", name), text);
};

// A GitHub task's file gained its owner, so a file from before that (`api-1.md`, which two owners' `api` repositories
// used to share) is not this task's: it is left exactly as it is, and neither read for the section nor offered to
// Upload — the owner-qualified file is the one made from the document.
test("a file from before the owner-qualified name is left alone, and not used", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "the document's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root }) => {
    wrote(root, "api-1.md", "# api#1\n\nold notes from before\n");
    const old = readFileSync(join(root, ".agents", "tasks", "api-1.md"), "utf8");
    const read = ask("docread", { doc: { parent: "alice", title: "api#1" }, id: "SOL:document:alice/api#1",
      root, file: "alice-api-1.md", heading: "alice/api#1: t", on: null });
    const named = "# alice/api#1: t\n\nthe document's notes\n";
    assert.equal(read.out.text, named);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "alice-api-1.md"), "utf8"), named);
    // The file the change renamed away from is not read for the section, nor offered to Upload: it is where it was.
    assert.equal(ask("docfile", { root, file: "alice-api-1.md" }).out.text, named);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "api-1.md"), "utf8"), old);
  });
});

// A file the naming rule this change replaces made for another task can already be at a GitHub task's new path
// (`bob/alice-api#1` was `alice-api-1.md`, which is now `alice/api#1`'s). Its generated title line says whose it is, so
// it is left where it is and is neither shown as this task's notes nor uploaded.
test("an old naming rule's file at the new path is not this task's draft", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const file = join(root, ".agents", "tasks", "alice-api-1.md");
    const old = "# bob/alice-api#1: Bob's thing\n\nbob's draft\n";
    wrote(root, "alice-api-1.md", old);
    const args = { doc: { parent: "alice", title: "api#1" }, github: "alice/api#1", id: "SOL:document:alice/api#1",
      root, file: "alice-api-1.md", heading: "alice/api#1: t", on: null };
    const read = ask("docread", args);
    assert.deepEqual([read.out.legacy, read.out.unknown, read.out.text, read.out.wrote],
      [true, false, "# alice/api#1: t\n\nalice's notes\n", false]);
    // Nothing is written at the path, and nothing of it goes up.
    assert.equal(readFileSync(file, "utf8"), old);
    assert.deepEqual(ask("docupload", args).out, { doc: null, added: false, why: "legacy" });
    assert.equal(linear().documents[1].content, "alice's notes\n");
  });
});

// A GitHub task's own file, made in file mode before documents were turned on, has this task's title line: it is this
// task's notes, shown and sent by Upload as any unmarked file is.
test("an unmarked file with this task's own title line is still its notes", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const mine = "# alice/api#1: t\n\nmine\n";
    wrote(root, "alice-api-1.md", mine);
    const args = { doc: { parent: "alice", title: "api#1" }, github: "alice/api#1", id: "SOL:notes:github:alice/api#1",
      root, file: "alice-api-1.md", heading: "alice/api#1: t", on: null };
    const read = ask("docread", args);
    assert.deepEqual([read.out.text, read.out.legacy, read.out.unknown, read.out.missing], [mine, false, false, true]);
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents[1].content, "mine\n");
  });
});

// An unmarked file at a GitHub task's path with no title line the naming rule could have made cannot be told from
// another task's, so it is not this task's: nothing is shown from it or uploaded, and it is left as it is.
test("an unmarked file that cannot be told is refused", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const file = join(root, ".agents", "tasks", "alice-api-1.md"), mine = "# my own notes\n\nprivate\n";
    wrote(root, "alice-api-1.md", mine);
    const args = { doc: { parent: "alice", title: "api#1" }, github: "alice/api#1", id: "SOL:notes:github:alice/api#1",
      root, file: "alice-api-1.md", heading: "alice/api#1: t", on: null };
    const read = ask("docread", args);
    assert.deepEqual([read.out.unknown, read.out.text, read.out.wrote], [true, "# alice/api#1: t\n\nalice's notes\n", false]);
    assert.deepEqual(ask("docupload", args).out, { doc: null, added: false, why: "unknown" });
    assert.equal(readFileSync(file, "utf8"), mine);
    assert.equal(linear().documents[1].content, "alice's notes\n");
  });
});

// File mode with documents off: the owner-qualified path can hold the old naming rule's file for another task, and Open
// notes does not open it (nothing in it is shown as this task's notes either), while it is left exactly as it is. A file
// whose title line names this task is opened as always.
test("file mode does not open the old naming rule's file for another task", () => {
  withApp(SETTINGS, TEAM, ({ ask, root }) => {
    const old = "# bob/alice-api#1: Bob's thing\n\nbob's draft\n";
    wrote(root, "alice-api-1.md", old);
    const said = ask("notes", { root, file: "alice-api-1.md", heading: "alice/api#1: t", github: "alice/api#1", on: null });
    assert.equal(said.code, 0);
    assert.equal(said.out.file, join(root, ".agents", "tasks", "alice-api-1.md"));
    assert.match(said.out.foreign, /another task by the naming rule/);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "alice-api-1.md"), "utf8"), old);
    // This task's own title line opens its file as before.
    wrote(root, "bob-alice-api-1.md", "# bob/alice-api#1: t\n\nbob's notes\n");
    assert.deepEqual(ask("notes", { root, file: "bob-alice-api-1.md", heading: "bob/alice-api#1: t", github: "bob/alice-api#1", on: null }).out,
      { file: join(root, ".agents", "tasks", "bob-alice-api-1.md") });
  });
});

// The prompt's check has to read the notes where they are: a task whose file is on another machine must have that
// machine's file classified, not an own file that happens to sit at the same path here, and not nothing because the
// path is not here. A stub hc answers as `hc exec --on` does, reading the machine's checkout.
const STUB_HC = `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const { readFileSync, writeFileSync } = require("node:fs");
const argv = process.argv.slice(2), at = argv.indexOf("--");
const [node, flag, dash, cmd, json] = argv.slice(at + 1);
const arg = JSON.parse(json);
if (arg.root) arg.root = process.env.REMOTE_ROOT;
writeFileSync(process.env.HC_MARK, cmd);
const out = spawnSync(node, [flag, dash, cmd, JSON.stringify(arg)], { input: readFileSync(0, "utf8"), encoding: "utf8" });
process.stdout.write(out.stdout || "");
process.stderr.write(out.stderr || "");
process.exit(out.status ?? 0);
`;

test("the prompt's check reads the notes file on its own machine", { skip: process.platform === "win32" ? "a shell hc stub" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-remote-"));
  try {
    const here = join(dir, "here"), there = join(dir, "there"), hc = join(dir, "hc"), mark = join(dir, "hc-called");
    // Here is this task's own file; the machine's checkout holds the old rule's file for another task, same name.
    wrote(here, "alice-api-1.md", "# alice/api#1: t\n\nmine\n");
    wrote(there, "alice-api-1.md", "# bob/alice-api#1: Bob's thing\n\nbob's draft\n");
    writeFileSync(hc, STUB_HC, { mode: 0o755 });
    withApp(LIN_DOCS, TEAM, ({ ask }) => {
      const read = ask("doccheck", { root: here, file: "alice-api-1.md", terminal: null, legacy: null, on: "vps" }).out;
      // The machine's file is the one read — and it is the other task's.
      assert.match(read.text, /bob\/alice-api#1/);
      assert.equal(unmarkedKind(read.text, "alice/api#1"), "foreign");
      assert.equal(readFileSync(mark, "utf8"), "docfile");
    }, { HC_BIN: hc, REMOTE_ROOT: there, HC_MARK: mark });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// The Notes section's Upload, run from here as the click runs it: the task's own notes file, read where it is, written
// into the document as Linear has it now. A document the task has is appended to; one it doesn't is made holding the
// notes, where the hierarchy puts it.
test("an upload appends the local notes to the document the task has, and makes one holding them when it has none", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote in Linear\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, doc, linear }) => {
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\r\n\r\nfrom the file\r\n");
    const uploaded = { doc: doc.doc, root, file: "SOL-12.md", on: null };
    const appended = ask("docupload", uploaded);
    assert.equal(appended.code, 0);
    assert.deepEqual(appended.out, { doc: { id: "d2", title: "SOL-12", url: "https://linear.app/test/document/sol-12-d2", parent: "Solopreneur", parentId: "d1" }, added: true, why: null });
    assert.equal(linear().documents[1].content, "what I wrote in Linear\n\nfrom the file\n");
    // The same file again is already at the end of the document: nothing is written, and the answer says so.
    assert.deepEqual(ask("docupload", uploaded).out,
      { doc: { id: "d2", title: "SOL-12", url: "https://linear.app/test/document/sol-12-d2", parent: "Solopreneur", parentId: "d1" }, added: false, why: "already" });
    assert.equal(linear().documents[1].content, "what I wrote in Linear\n\nfrom the file\n");
    // The file as it reads now is what goes up: edited since, its new notes follow the ones already there.
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n\nand more\n");
    assert.equal(ask("docupload", uploaded).out.added, true);
    assert.equal(linear().documents[1].content, "what I wrote in Linear\n\nfrom the file\n\nfrom the file\n\nand more\n");
    // A task whose document was never made is given one holding the notes, under its organization's.
    wrote(root, "SOL-13.md", "# SOL-13: Another thing\n\nnotes of SOL-13\n");
    const made = ask("docupload", { doc: { parent: "Solopreneur", title: "SOL-13" }, root, file: "SOL-13.md", on: null });
    assert.equal(made.code, 0);
    assert.deepEqual([made.out.added, made.out.doc.title], [true, "SOL-13"]);
    const docs = linear().documents;
    assert.deepEqual(docs.map((d) => d.title), ["Solopreneur", "SOL-12", "SOL-13"]);
    assert.equal(docs[2].parentId, "d1");
    assert.equal(docs[2].content, "notes of SOL-13\n");
  });
});

// A terminal whose notes were still a section of its space's old file has them there, as a file-backed task's notes are
// read: the section comes up, and it is what Upload sends. What it opens with is the notes' own heading, not a title the
// file gave it — the heading that named the section was cut off with the wrapper — and the draft is carried into a file
// of its own once it is uploaded.
test("an upload reads the notes a space's old file kept for the terminal", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, doc, linear }) => {
    wrote(root, "api.md", "# api\r\n\r\n## t42\r\n\r\nmine\r\n\r\n## t7\r\n\r\nnot mine\r\n"
      + "\r\n## t8\r\n\r\n# Release caveat\r\n\r\nBody\r\n\r\n## t9\r\n\r\n# Only a heading\r\n");
    const section = (title, terminal) => ask("docupload", { doc: { parent: "api", title }, root, file: `api-${terminal}.md`,
      heading: `api · ${terminal}`, terminal, legacy: "api.md", on: null });
    assert.equal(section("t42", "t42").out.doc.title, "t42");
    let content = (title) => linear().documents.find((d) => d.title === title)?.content;
    assert.equal(content("t42"), "mine\n");
    assert.equal(readFileSync(join(root, ".agents", "tasks", "api-t42.md"), "utf8"), "# api · t42\n\nmine\n");
    // The section's own first heading is part of its notes, and one that is only a heading is notes all the same.
    assert.equal(section("t8", "t8").out.added, true);
    assert.equal(content("t8"), "# Release caveat\n\nBody\n");
    assert.equal(section("t9", "t9").out.added, true);
    assert.equal(content("t9"), "# Only a heading\n");
    // A section is sent as it was written, not trimmed first: an indented code block keeps its four spaces and the hard
    // break its last line ends with.
    wrote(root, "pages.md", "## t42\n\n    exact code  \n\n## t7\n\nnot mine\n");
    assert.equal(ask("docupload", { doc: { parent: "api", title: "t10" }, root, file: "api-t10.md", heading: "api · t10", terminal: "t42", legacy: "pages.md", on: null }).out.added, true);
    assert.equal(content("t10"), "    exact code  \n");
    // The draft is carried into a file of its own, which is the document's cache from then on.
    assert.equal(readFileSync(join(root, ".agents", "tasks", "api-t10.md"), "utf8"), "# api · t10\n\n    exact code  \n");
  });
});

// No local file is nothing to upload, and neither is one holding only its title: nothing is made or written, and the
// answer says why. With the notes in files there is no document to upload into at all, and the setting says which.
test("an upload with no local notes writes nothing, and the notes in files upload nothing at all", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, doc, linear }) => {
    const nothing = { doc: doc.doc, root, file: "SOL-12.md", on: null };
    assert.deepEqual(ask("docupload", nothing).out, { doc: null, added: false, why: "empty" });
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\n");
    assert.deepEqual(ask("docupload", nothing).out, { doc: null, added: false, why: "empty" });
    // A repo that was never there at all is no notes either.
    assert.deepEqual(ask("docupload", { ...nothing, root: join(root, "gone") }).out, { doc: null, added: false, why: "empty" });
    // A task whose notes were a Linear issue's keeps no file, and has nothing to upload.
    assert.deepEqual(ask("docupload", { doc: doc.doc, root: null, file: "SOL-12.md", on: null }).out, { doc: null, added: false, why: "empty" });
    assert.deepEqual(linear().documents, []);
  });
  withApp(SETTINGS, TEAM, ({ ask, root, doc }) => {
    wrote(root, "SOL-12.md", "from the file\n");
    const said = ask("docupload", { doc: doc.doc, root, file: "SOL-12.md", on: null });
    assert.equal(said.code, 1);
    assert.match(said.said, /notes\.documents is off/);
  });
});

// An upload names the team it was drawn under: one changed since is refused before anything is written, as a create is,
// rather than appending to a document in another team than the click was about.
test("an upload asked for in another team than the configured one is refused, and writes nothing", () => {
  const state = { ...TEAM, teams: [{ id: "t1", key: "SOL", name: "Solopreneur" }, { id: "t2", key: "ENG", name: "Engineering" }] };
  withApp(LIN_DOCS, state, ({ ask, root, doc, linear }) => {
    wrote(root, "SOL-12.md", "from the file\n");
    const said = ask("docupload", { doc: doc.doc, root, file: "SOL-12.md", team: "ENG", on: null });
    assert.equal(said.code, 1);
    assert.match(said.said, /asked for in the team "ENG", and notes\.documents\.team names "SOL"/);
    assert.deepEqual(linear().documents, []);
  });
});

// A ticket's item can leave the fetched list while its notes stay under the project's document: the task now resolves
// the notes under its key's prefix, and a mark written while the item was listed names the project. Both are this
// ticket's notes, so the file is shown and uploaded from, not refused as another task's — and the document is found
// under its project even with no mark at all.
test("a ticket's notes are found under the project its item named after the item is no longer listed", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Gradual", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490", alt: "Gradual" }, id = "SOL:notes:jira:SC-15490";
    const args = { doc, id, root, file: "SC-15490.md", heading: "SC-15490", on: null, team: "SOL" };
    // No file and no mark: the document is looked for where the task says, and then under the project its item named.
    const first = ask("docread", args).out;
    assert.deepEqual([first.foreign, first.missing, first.text], [false, false, "# SC-15490\n\nthe notes\n"]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SC-15490.md"), "utf8"), first.text);
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", "SC-15490.md.json"), "utf8")).lookup, id);
    // A mark a read left while the item was listed names the document's place then, and is still this task's.
    wrote(root, "SC-15490.md", "# SC-15490\n\nthe notes\n\nafterwards\n");
    writeFileSync(join(root, ".agents", "tasks", ".doc", "SC-15490.md.json"), JSON.stringify({ id: "d2", updatedAt: "2026-01-01T00:00:02.000Z",
      content: "the notes\n", text: "# SC-15490\n\nthe notes\n", lookup: "SOL:document:Gradual/SC-15490" }));
    const again = ask("docread", args).out;
    // The mark is this task's, and the document is written over the file — the extra line in it is the cache's to lose.
    assert.deepEqual([again.foreign, again.text, again.wrote], [false, "# SC-15490\n\nthe notes\n", true]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SC-15490.md"), "utf8"), "# SC-15490\n\nthe notes\n");
    // Its upload adds nothing: the document already ends with the notes, and it is the same document under the project.
    const up = ask("docupload", args).out;
    assert.deepEqual([up.added, up.why, up.doc.id], [false, "already", "d2"]);
    assert.equal(linear().documents[1].content, "the notes\n");
    assert.deepEqual(linear().documents.map((d) => d.title), ["Gradual", "SC-15490"]);
    // Open in Linear finds the document that is there, and makes nothing.
    assert.equal(ask("notes", { doc, existing: true, on: null }).out.doc.id, "d2");
    assert.equal(linear().documents.length, 2);
  });
});

// Two agents on one ticket share its notes file and its document: the mark the first agent's read leaves is the
// second's own, and the second uploads nothing twice. With both presses in flight at once, both write the same notes —
// the document has them once — and one cache publication is refused by the file the other wrote.
test("both agents of one ticket show its notes, and two uploads add them once", async () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Gradual", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  await withApp(LIN_DOCS, state, async ({ ask, askAsync, root, dir, linear, setLinear }) => {
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490", alt: "Gradual" }, id = "SOL:notes:jira:SC-15490";
    const args = { doc, id, root, file: "SC-15490.md", heading: "SC-15490", on: null, team: "SOL" };
    // Agent A's read, over a mark written while the item was listed: it shows the notes and leaves its own mark.
    wrote(root, "SC-15490.md", "# SC-15490\n\nthe notes\n");
    mkdirSync(join(root, ".agents", "tasks", ".doc"), { recursive: true });
    const legacy = { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "the notes\n", text: "# SC-15490\n\nthe notes\n",
      lookup: "SOL:document:Gradual/SC-15490" };
    writeFileSync(join(root, ".agents", "tasks", ".doc", "SC-15490.md.json"), JSON.stringify(legacy));
    const a = ask("docread", args).out;
    assert.deepEqual([a.foreign, a.text], [false, "# SC-15490\n\nthe notes\n"]);
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", "SC-15490.md.json"), "utf8")).lookup, id);
    // Agent B's read sees A's mark as the notes' own, and the same notes.
    const b = ask("docread", args).out;
    assert.deepEqual([b.foreign, b.text], [false, "# SC-15490\n\nthe notes\n"]);
    // B's Upload adds nothing: the document already ends with the notes.
    assert.deepEqual(((out) => [out.added, out.why])(ask("docupload", args).out), [false, "already"]);
    assert.equal(linear().documents[1].content, "the notes\n");
    // Notes written since: the next press sends them and marks the file with them, and the press after adds nothing.
    wrote(root, "SC-15490.md", "# SC-15490\n\nboth of us\n");
    const sent = ask("docupload", args).out;
    assert.deepEqual([sent.added, sent.doc.title], [true, "SC-15490"]);
    assert.equal(linear().documents[1].content, "the notes\n\nboth of us\n");
    assert.deepEqual(((out) => [out.added, out.why])(ask("docupload", args).out), [false, "already"]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SC-15490.md"), "utf8"), "# SC-15490\n\nthe notes\n\nboth of us\n");
  });
});

// Two agents on two machines keep their own cache file and mark; only the document they both hold can keep the same
// notes from going in twice, and it does.
test("two agents' uploads of one ticket's notes from two checkouts add them once", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Gradual", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, dir, linear }) => {
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490", alt: "Gradual" }, id = "SOL:notes:jira:SC-15490";
    const here = join(dir, "here"), there = join(dir, "there");
    wrote(here, "SC-15490.md", "# SC-15490\n\nthe notes\n");
    wrote(there, "SC-15490.md", "# SC-15490\n\nthe notes\n");
    const at = (where) => ({ doc, id, root: where, file: "SC-15490.md", heading: "SC-15490", on: null, team: "SOL" });
    assert.equal(ask("docupload", at(here)).out.added, true);
    // The other machine's file is the same notes, and the document ends with them: nothing is appended again.
    assert.deepEqual(((out) => [out.added, out.why])(ask("docupload", at(there)).out), [false, "already"]);
    assert.equal(linear().documents[1].content, "the notes\n");
    // Each checkout has its own mark, and both are this notes' cache.
    for (const where of [here, there]) {
      assert.equal(JSON.parse(readFileSync(join(where, ".agents", "tasks", ".doc", "SC-15490.md.json"), "utf8")).lookup, id);
    }
    assert.ok(root.endsWith("repo"));
  });
});

// Another task's mark is refused however it is written: the accepted collision's two tasks name different identifiers,
// and their files are still two sets of notes.
test("another task's mark is still refused, now that the work item names the notes", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "alice/foo-bar#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "alice-foo", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "alice-foo/bar#1", content: "bob's notes\n", team: "SOL", parentId: "d3", createdAt: "2026-01-01T00:00:04.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    // One file, two tasks: alice/foo-bar#1 and alice-foo/bar#1 share the owner-and-dash name.
    const file = "alice-foo-bar-1.md";
    const aliceDoc = { parent: "alice", title: "alice/foo-bar#1", notesId: "github:alice/foo-bar#1" },
      bobDoc = { parent: "alice-foo", title: "alice-foo/bar#1", notesId: "github:alice-foo/bar#1" };
    const args = (doc, id) => ({ doc, id, root, file, heading: "api#1", on: null, team: "SOL" });
    const alice = ask("docread", args(aliceDoc, "SOL:notes:github:alice/foo-bar#1")).out;
    assert.equal(alice.text, "# api#1\n\nalice's notes\n");
    const mine = "# api#1\n\nalice's notes\n\nwritten in\n";
    wrote(root, file, mine);
    // Bob's mark, in the new form and in the old one, is not Bob's notes: the file names another identifier.
    const bob = args(bobDoc, "SOL:notes:github:alice-foo/bar#1");
    const mark = join(root, ".agents", "tasks", ".doc", `${file}.json`);
    for (const lookup of ["SOL:notes:github:alice/foo-bar#1", "SOL:document:alice/alice/foo-bar#1"]) {
      writeFileSync(mark, JSON.stringify({ id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "alice's notes\n", text: "# api#1\n\nalice's notes\n", lookup }));
      const read = ask("docread", bob).out;
      assert.deepEqual([read.foreign, read.text], [true, "# api#1\n\nbob's notes\n"]);
      assert.deepEqual(ask("docupload", bob).out, { doc: null, added: false, why: "foreign" });
      assert.equal(readFileSync(join(root, ".agents", "tasks", file), "utf8"), mine);
      assert.equal(linear().documents[3].content, "bob's notes\n");
    }
  });
});

// The document is chosen the same way by the read and by Open in Linear: the notes under the organization the task names
// first, and the ticket's document under the project its item named only when that one has none. A document under both
// places is read and opened as the one the task names.
test("a document under both places is the oldest, whichever place the caller named", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "SC", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "under the prefix\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "Gradual", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "SC-15490", content: "under the project\n", team: "SOL", parentId: "d3", createdAt: "2026-01-01T00:00:04.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const id = "SOL:notes:jira:SC-15490";
    // Two callers, each resolving the ticket's other place first: the notes are one document, chosen the same way.
    const prefix = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490", alt: "Gradual" };
    const project = { parent: "Gradual", title: "SC-15490", notesId: "jira:SC-15490", alt: "SC" };
    const at = (doc) => ({ doc, id, root, file: "SC-15490.md", heading: "SC-15490", on: null, team: "SOL" });
    assert.deepEqual([ask("docread", at(prefix)).out.text, ask("docread", at(prefix)).out.doc.id], ["# SC-15490\n\nunder the prefix\n", "d2"]);
    assert.deepEqual([ask("docread", at(project)).out.text, ask("docread", at(project)).out.doc.id], ["# SC-15490\n\nunder the prefix\n", "d2"]);
    assert.deepEqual([ask("notes", { doc: prefix, existing: true }).out.doc.id, ask("notes", { doc: project, existing: true }).out.doc.id], ["d2", "d2"]);
    // Upload from either appends to that one, and the other places it was not read from are left as they are.
    wrote(root, "SC-15490.md", "# SC-15490\n\nadded\n");
    assert.equal(ask("docupload", at(project)).out.added, true);
    assert.equal(linear().documents.find((d) => d.id === "d2").content, "under the prefix\n\nadded\n");
    assert.equal(linear().documents.find((d) => d.id === "d4").content, "under the project\n");
  });
});

// A file another task wrote its mark on is no draft of this task's, so a document is made for this task without holding
// itself back over it — while the task whose mark it is is held back over notes that have not been sent.
test("a create is held back only by this task's own marked notes", () => {
  const state = { ...TEAM, documents: [] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    // One file two tasks' names collide on, marked by alice's task with its pre-change lookup.
    const file = "alice-foo-bar-1.md", text = "# api#1\n\nalice's notes\n\nwritten in\n";
    wrote(root, file, text);
    mkdirSync(join(root, ".agents", "tasks", ".doc"), { recursive: true });
    writeFileSync(join(root, ".agents", "tasks", ".doc", `${file}.json`),
      JSON.stringify({ id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "alice's notes\n", text: "# api#1\n\nalice's notes\n",
        lookup: "SOL:document:alice/alice/foo-bar#1" }));
    const alice = { doc: { parent: "alice", title: "alice/foo-bar#1", notesId: "github:alice/foo-bar#1" },
      id: "SOL:notes:github:alice/foo-bar#1", root, file, heading: "api#1", github: "alice/foo-bar#1", on: null, team: "SOL" };
    const bob = { ...alice, doc: { parent: "alice-foo", title: "alice-foo/bar#1", notesId: "github:alice-foo/bar#1" },
      id: "SOL:notes:github:alice-foo/bar#1", github: "alice-foo/bar#1" };
    // Alice's own marked notes are held back: they go into a document with Upload, not an empty one beside them.
    const held = ask("notes", alice).out;
    assert.equal(held.missing, true);
    assert.match(held.text, /Upload makes the document/);
    assert.deepEqual(linear().documents, []);
    // Bob's create goes ahead: the file is alice's, and is left exactly as it is.
    const made = ask("notes", bob).out;
    assert.equal(made.doc.title, "alice-foo/bar#1");
    assert.equal(readFileSync(join(root, ".agents", "tasks", file), "utf8"), text);
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", `${file}.json`), "utf8")).lookup, "SOL:document:alice/alice/foo-bar#1");
  });
});

// A document with the ticket's title is not its notes unless it is a child of the organization the ticket's item named
// (its project, or its key's prefix): a same-titled document nested elsewhere is never read, opened or written from.
test("a same-titled document elsewhere is not this ticket's notes", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Other", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "Nested", content: "", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "SC-9", content: "someone else's\n", team: "SOL", parentId: "d2", createdAt: "2026-01-01T00:00:03.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const doc = { parent: "SC", title: "SC-9", notesId: "jira:SC-9" };
    const args = { doc, id: "SOL:notes:jira:SC-9", root, file: "SC-9.md", heading: "SC-9", on: null, team: "SOL" };
    const draft = "# SC-9\n\nthe draft\n";
    wrote(root, "SC-9.md", draft);
    // No document under the ticket's own organization: the draft is the notes, and the nested document is untouched.
    const read = ask("docread", args).out;
    assert.deepEqual([read.doc, read.missing, read.text, read.wrote], [null, true, draft, false]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SC-9.md"), "utf8"), draft);
    // Upload makes the ticket's own document under its key's prefix, not into the one that only shares its title.
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents.find((d) => d.id === "d3").content, "someone else's\n");
    const made = linear().documents.filter((d) => d.title === "SC-9" && d.id !== "d3");
    assert.equal(made.length, 1);
    assert.equal(linear().documents.find((d) => d.id === made[0].parentId).title, "SC");
    assert.equal(made[0].content, "the draft\n");
  });
});

// The user's notes are split right now: some under the project document the rule this change replaces named
// ("Gradual"), some under the key's prefix ("SC"). A ticket whose document is still under the project document is read
// and uploaded there — the read answers the parent it is under, so the panel can say where the notes are — and nothing
// is made under the prefix beside it. Only the move asked for takes that one document under the prefix, and after it
// every path finds it there.
test("a ticket's notes under the old project document are read there, named where they are, and moved only when asked", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Gradual", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490", alt: "Gradual" }, id = "SOL:notes:jira:SC-15490";
    const args = { doc, id, root, file: "SC-15490.md", heading: "SC-15490", on: null, team: "SOL" };
    const tree = () => linear().documents.map((d) => `${d.parentId ? linear().documents.find((x) => x.id === d.parentId).title : ""}/${d.title}`);
    // Read: the document where it is, and the document it is under, which is not the one the notes would be made in.
    const read = ask("docread", args).out;
    assert.deepEqual([read.doc.id, read.doc.parent, read.text], ["d2", "Gradual", "# SC-15490\n\nthe notes\n"]);
    // Open in Linear opens that one too, and reads find it: the prefix's document is not made by looking.
    assert.equal(ask("notes", { doc, existing: true, on: null }).out.doc.id, "d2");
    assert.deepEqual(tree(), ["/Gradual", "Gradual/SC-15490"]);
    // Upload appends where the notes are, not into a new document under the prefix.
    wrote(root, "SC-15490.md", "# SC-15490\n\nmore\n");
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents.find((d) => d.id === "d2").content, "the notes\n\nmore\n");
    assert.deepEqual(tree(), ["/Gradual", "Gradual/SC-15490"]);
    // Nothing is moved without the document the read answered: the click names it, and its parent, so that the move is
    // about the document that was shown.
    const withoutDocument = ask("docmove", { doc, team: "SOL" });
    assert.equal(withoutDocument.code, 1);
    assert.match(withoutDocument.said, /Move needs the document the notes were last read in/);
    assert.deepEqual(tree(), ["/Gradual", "Gradual/SC-15490"]);
    // The move asked for: the prefix's document is made for it, and this ticket's document goes under it. The project's
    // document is left as it is, and nothing else in it moves.
    const shown = { id: read.doc.id, parentId: read.doc.parentId, url: read.doc.url };
    const moved = ask("docmove", { ...args, from: shown }).out;
    assert.deepEqual([moved.moved, moved.doc.id, moved.doc.parent], [true, "d2", "SC"]);
    assert.equal(linear().documents.find((d) => d.id === "d1").title, "Gradual");
    assert.deepEqual(tree(), ["/Gradual", "SC/SC-15490", "/SC"]);
    // From then on every path finds the same document under the prefix, and a second ask moves nothing.
    const again = ask("docread", args).out;
    assert.deepEqual([again.doc.id, again.doc.parent, again.text], ["d2", "SC", "# SC-15490\n\nthe notes\n\nmore\n"]);
    assert.equal(ask("notes", { doc, existing: true, on: null }).out.doc.id, "d2");
    assert.deepEqual(((out) => [out.moved, out.doc.id])(ask("docmove", { ...args, from: { id: again.doc.id, parentId: again.doc.parentId } }).out),
      [false, "d2"]);
    assert.equal(linear().documents.filter((d) => d.title === "SC-15490").length, 1);
    // A document that changed since the read — the one the section was shown is gone — is refused rather than taking
    // the place of another document of that title.
    const stale = ask("docmove", { ...args, from: { id: "d9", parentId: "d1" } });
    assert.equal(stale.code, 1);
    assert.match(stale.said, /is no longer in Linear — deleted or archived — so nothing was moved/);
    assert.deepEqual(tree(), ["/Gradual", "SC/SC-15490", "/SC"]);
  });
});

// An upload in flight must not claim a file that another task's read has written meanwhile: its cache publication is
// refused when the path now names another task, so that task's body and mark stay as they are, and a retry refuses it.
test("an upload in flight does not claim another task's file", async () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "alice/foo-bar#1", content: "", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "alice-foo", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "alice-foo/bar#1", content: "B notes\n", team: "SOL", parentId: "d3", createdAt: "2026-01-01T00:00:04.000Z" },
  ] };
  await withApp(LIN_DOCS, state, async ({ ask, askAsync, root, dir, linear, setLinear }) => {
    const file = "alice-foo-bar-1.md", path = join(root, ".agents", "tasks", file), mark = join(root, ".agents", "tasks", ".doc", `${file}.json`);
    const A = { doc: { parent: "alice", title: "alice/foo-bar#1", notesId: "github:alice/foo-bar#1" },
      id: "SOL:notes:github:alice/foo-bar#1", root, file, heading: "alice/foo-bar#1: t", github: "alice/foo-bar#1", on: null, team: "SOL" };
    const B = { ...A, doc: { parent: "alice-foo", title: "alice-foo/bar#1", notesId: "github:alice-foo/bar#1" },
      id: "SOL:notes:github:alice-foo/bar#1", github: "alice-foo/bar#1" };
    wrote(root, file, "# alice/foo-bar#1: t\n\nA draft\n");
    // A has read its file and is waiting for Linear; meanwhile B's read writes its document over the shared path.
    setLinear({ ...linear(), gate: join(dir, "gate") });
    writeFileSync(join(dir, "gate"), "");
    const pending = askAsync("docupload", A);
    for (let i = 0; i < 500 && !existsSync(join(dir, "gate.waiting")); i++) await new Promise((r) => setTimeout(r, 10));
    writeFileSync(path, "# alice-foo/bar#1: t\n\nB notes\n");
    mkdirSync(join(root, ".agents", "tasks", ".doc"), { recursive: true });
    writeFileSync(mark, JSON.stringify({ lookup: B.id }));
    rmSync(join(dir, "gate"), { force: true });
    const up = await pending;
    assert.equal(up.out.added, true, up.said);
    // B's pair is preserved, and A's document holds only A's draft.
    assert.equal(readFileSync(path, "utf8"), "# alice-foo/bar#1: t\n\nB notes\n");
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { lookup: B.id });
    assert.equal(linear().documents.find((d) => d.id === "d2").content, "A draft\n");
    // A retry refuses B's file instead of uploading B's notes into A's document.
    assert.deepEqual(ask("docupload", A).out, { doc: null, added: false, why: "foreign" });
    assert.equal(linear().documents.find((d) => d.id === "d2").content, "A draft\n");
  });
});

// The mark the listed view wrote is the same ticket's notes to the view that no longer knows its tracker: a task on
// `key:SC-9` reads and uploads the file a `jira:SC-9` mark names, and the other way round.
test("a ticket whose provider is not known accepts the mark the listed view wrote", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "SC", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-9", content: "the notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const file = "SC-9.md", path = join(root, ".agents", "tasks", file), mark = join(root, ".agents", "tasks", ".doc", `${file}.json`);
    const doc = { parent: "SC", title: "SC-9", notesId: "key:SC-9" };
    const args = { doc, id: "SOL:notes:key:SC-9", root, file, heading: "SC-9", on: null, team: "SOL" };
    wrote(root, file, "# SC-9\n\nthe notes\n");
    mkdirSync(join(root, ".agents", "tasks", ".doc"), { recursive: true });
    writeFileSync(mark, JSON.stringify({ lookup: "SOL:notes:jira:SC-9" }));
    const read = ask("docread", args).out;
    assert.deepEqual([read.foreign, read.text], [false, "# SC-9\n\nthe notes\n"]);
    assert.equal(JSON.parse(readFileSync(mark, "utf8")).lookup, "SOL:notes:key:SC-9");
    assert.deepEqual(ask("docupload", args).out,
      { doc: { id: "d2", title: "SC-9", url: "https://linear.app/test/document/sc-9-d2", parent: "SC", parentId: "d1" }, added: false, why: "already" });
    assert.equal(linear().documents[1].content, "the notes\n");
    // Two trackers both known are two notes: a Linear SC-9's mark is not this task's.
    writeFileSync(mark, JSON.stringify({ lookup: "SOL:notes:linear:SC-9" }));
    assert.deepEqual([ask("docread", args).out.foreign, ask("docupload", args).out.why], [true, "foreign"]);
  });
});

// The publication itself refuses a place another task's cache has taken: a publication from elsewhere holds the cache
// while the read is about to write, and the read finds that task's pair at the publication and reports the file foreign.
test("a refresh whose publication finds another task's mark reports the file foreign", async () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "SC", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "the notes\n\nfrom Linear\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  await withApp(LIN_DOCS, state, async ({ askAsync, root }) => {
    const file = "SC-15490.md", path = join(root, ".agents", "tasks", file),
      mark = join(root, ".agents", "tasks", ".doc", `${file}.json`), lock = join(root, ".agents", "tasks", ".doc", `${file}.lock`);
    // A's cache is the document before it changed; another publication holds the cache while A publishes.
    wrote(root, file, "# SC-15490\n\nthe notes\n");
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(mark, JSON.stringify({ lookup: "SOL:notes:jira:SC-15490" }));
    writeFileSync(lock, `${JSON.stringify({ host: hostname(), pid: process.pid, token: "elsewhere" })}\n`);
    const pending = askAsync("docread", { doc: { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" },
      id: "SOL:notes:jira:SC-15490", root, file, heading: "SC-15490", on: null });
    await new Promise((r) => setTimeout(r, 500));
    // While it waits for the publication, another task's read writes its pair; then the holder lets go.
    writeFileSync(path, "# SC-15490\n\nB notes\n");
    writeFileSync(mark, JSON.stringify({ lookup: "SOL:notes:jira:SC-9999" }));
    rmSync(lock, { force: true });
    const read = await pending;
    assert.equal(read.code, 0, read.said);
    assert.deepEqual([read.out.foreign, read.out.wrote, read.out.cacheError], [true, false, null]);
    // The other task's body and mark are untouched.
    assert.equal(readFileSync(path, "utf8"), "# SC-15490\n\nB notes\n");
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { lookup: "SOL:notes:jira:SC-9999" });
  });
});

// A document is only a ticket's child when its parent is the top-level organization, not a nested document whose title
// is an organization's name: the older nested one is neither read nor written from.
test("a nested document under an organization's name is not the ticket's notes", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Other", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "alice", content: "", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "alice/foo-bar#1", content: "the nested one\n", team: "SOL", parentId: "d2", createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:04.000Z" },
    { id: "d5", title: "alice/foo-bar#1", content: "the real one\n", team: "SOL", parentId: "d4", createdAt: "2026-01-01T00:00:05.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const doc = { parent: "alice", title: "alice/foo-bar#1", notesId: "github:alice/foo-bar#1" };
    const args = { doc, id: "SOL:notes:github:alice/foo-bar#1", root, file: "alice-foo-bar-1.md", heading: "alice/foo-bar#1: t", on: null, team: "SOL" };
    const read = ask("docread", args).out;
    assert.deepEqual([read.doc.id, read.text], ["d5", "# alice/foo-bar#1: t\n\nthe real one\n"]);
    wrote(root, "alice-foo-bar-1.md", "# alice/foo-bar#1: t\n\nadded\n");
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents.find((d) => d.id === "d5").content, "the real one\n\nadded\n");
    assert.equal(linear().documents.find((d) => d.id === "d3").content, "the nested one\n");
  });
});

// The ownership check and the writes it guards are one publication on the file's host: a process paused inside it
// holds the cache's lock, so another process's publication waits and then finds the pair it left. The lock's age is no
// evidence of death: the paused holder is alive, and its old-looking lock is still its own.
const GATE_LOCK = `const fs = require("node:fs");
const started = () => {
  fs.writeFileSync(process.env.GATE_STARTED, "");
  while (!fs.existsSync(process.env.GATE_RELEASE)) { /* hold the publication lock */ }
};
if (process.env.GATE_ON === "body") {
  const rename = fs.renameSync;
  fs.renameSync = function (from, to) {
    const said = rename.call(fs, from, to);
    if (String(to).endsWith(".md")) started();
    return said;
  };
} else {
  const read = fs.readFileSync;
  let gated = false;
  fs.readFileSync = function (path, ...rest) {
    const parts = String(path).split(String.fromCharCode(92)).join("/").split("/");
    if (!gated && parts.includes(".doc") && String(path).endsWith(".json")) { gated = true; started(); }
    return read.call(fs, path, ...rest);
  };
}
`;
test("a publication holds the cache while it checks and writes, and age does not take it from a live holder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-lock-"));
  try {
    const root = join(dir, "repo"), file = "A-1.md", path = join(root, ".agents", "tasks", file),
      mark = join(root, ".agents", "tasks", ".doc", `${file}.json`), lock = join(root, ".agents", "tasks", ".doc", `${file}.lock`),
      gate = join(dir, "gate.cjs"), started = join(dir, "started"), release = join(dir, "release");
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(gate, GATE_LOCK);
    const run = (notesId, body, env = {}) => new Promise((resolve) => {
      const id = `SOL:notes:${notesId}`;
      const child = spawn(process.execPath, [SCRIPT, "docwrite", JSON.stringify({ root, file, text: `# A-1\n\n${body}\n`,
        cache: { lookup: id }, owner: { id, doc: { parent: "SC", title: notesId.slice(5), notesId }, team: "SOL" },
        expected: { text: null, cache: null } })], { env: { ...process.env, ...env } });
      let out = "", err = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { err += d; });
      child.on("close", () => { try { resolve(JSON.parse(out.trim().split("\n").pop())); } catch { resolve({ error: `${out}${err}` }); } });
    });
    // B takes the lock and pauses after checking the vacant place. Its lock is made to look hours old while B is alive.
    const b = run("jira:A-1", "B body", { NODE_OPTIONS: `--require=${gate}`, GATE_STARTED: started, GATE_RELEASE: release });
    for (let i = 0; i < 500 && !existsSync(started); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(existsSync(started), "the held publication never started");
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(lock, old, old);
    // A starts and must not take the lock from the live holder, whatever its age.
    const a = run("jira:A-2", "A body");
    await new Promise((r) => setTimeout(r, 300));
    writeFileSync(release, "");
    const [saidB, saidA] = [await b, await a];
    // B published its pair; A, once the lock was free, found it and wrote nothing.
    assert.deepEqual([saidB.ok, saidB.written], [true, true], JSON.stringify(saidB));
    assert.deepEqual([saidA.ok, saidA.foreign], [false, true], JSON.stringify(saidA));
    assert.equal(readFileSync(path, "utf8"), "# A-1\n\nB body\n");
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { lookup: "SOL:notes:jira:A-1" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// A holder that loses its lock publishes nothing more: after its body is renamed, a takeover's token is in the lock, so
// it refuses before its mark and does not report the publication as written.
test("a holder whose lock is taken over publishes no mark", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-fence-"));
  try {
    const root = join(dir, "repo"), file = "A-1.md", path = join(root, ".agents", "tasks", file),
      mark = join(root, ".agents", "tasks", ".doc", `${file}.json`), lock = join(root, ".agents", "tasks", ".doc", `${file}.lock`),
      gate = join(dir, "gate.cjs"), started = join(dir, "started"), release = join(dir, "release");
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(gate, GATE_LOCK);
    const run = (env = {}) => new Promise((resolve) => {
      const child = spawn(process.execPath, [SCRIPT, "docwrite", JSON.stringify({ root, file, text: "# A-1\n\nA body\n",
        cache: { lookup: "SOL:notes:jira:A-1" }, owner: { id: "SOL:notes:jira:A-1", doc: { parent: "SC", title: "A-1", notesId: "jira:A-1" }, team: "SOL" },
        expected: { text: null, cache: null } })], { env: { ...process.env, ...env } });
      let out = "", err = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { err += d; });
      child.on("close", () => { try { resolve(JSON.parse(out.trim().split("\n").pop())); } catch { resolve({ error: `${out}${err}` }); } });
    });
    const a = run({ NODE_OPTIONS: `--require=${gate}`, GATE_ON: "body", GATE_STARTED: started, GATE_RELEASE: release });
    for (let i = 0; i < 500 && !existsSync(started); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(existsSync(started), "the held publication never started");
    // It has renamed its body and is paused before its mark: a takeover puts another token in the lock.
    writeFileSync(lock, `${JSON.stringify({ host: "elsewhere", pid: process.pid, token: "another" })}\n`);
    writeFileSync(release, "");
    const said = await a;
    assert.deepEqual([said.ok, said.written], [false, false], JSON.stringify(said));
    assert.equal(existsSync(mark), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
