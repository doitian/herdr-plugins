// node --test
// cc-task.mjs's notes with settings that keep them in Linear documents: the file it makes otherwise, the error when the
// team the documents live in is not set, and the documents themselves — through a Linear that `--import` stands in for,
// so that nothing here reaches the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { unmarkedKind } from "../mods/cc-tasks/files.js";
import { uploadBody } from "../mods/cc-tasks/docs.js";
import { resourcesIn } from "../mods/cc-tasks/links.js";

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

test("a Jira ticket's notes are a document under its project's, made as they are needed", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, doc, linear }) => {
    // A document is no machine's file: one asked for with a machine named is still made from here, not sent there.
    const made = ask("notes", { ...doc, on: "d9l" });
    assert.equal(made.code, 0);
    assert.equal(made.out.doc.title, "SOL-12");
    assert.match(made.out.doc.url, /^https:\/\/linear\.app\//);
    const docs = linear().documents;
    assert.deepEqual(docs.map((d) => d.title), ["Solopreneur", "SOL-12"]);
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
    assert.deepEqual(ask("docread", doc).out, { doc: null, text: null, conflict: false, gone: false, missing: true, wrote: false, cacheError: null, unsent: false });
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
      { doc: null, text: null, conflict: false, gone: false, missing: true, wrote: false, cacheError: null, unsent: false });
    assert.equal(linear().documents.length, 2);
  });
});

// The notes a document holds are cached where a file-backed task keeps them: the read writes the file at the task's own
// notes path, a read with Linear unchanged leaves it alone, and a document that changed is written over it. The section
// shows that file, which is what makes its first paint come from disk.
test("a document's notes are cached in the notes file, and refreshed from it when Linear changes", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md"), mark = join(root, ".agents", "tasks", ".doc", "SOL-12.md.json");
    const first = ask("docread", args);
    assert.equal(first.code, 0);
    const cached = "# SOL-12: Revoke sessions\n\nwhat I wrote\n";
    assert.deepEqual([first.out.text, first.out.wrote, first.out.missing], [cached, true, false]);
    assert.equal(readFileSync(file, "utf8"), cached);
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "what I wrote", text: cached });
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
    assert.deepEqual([gone.out.doc, gone.out.gone, gone.out.missing, gone.out.wrote, gone.out.text], [null, true, true, false, refreshed.out.text]);
    assert.equal(readFileSync(file, "utf8"), refreshed.out.text);
  });
});

// The section says of the file beside a document whether it holds notes the document does not (`unsent`): with a
// document in Linear, Upload is not offered any more, so that is what the words under the notes are about, and what
// tells a file that is the document's own cache from one holding notes of the user's. The four states the section
// decides on are here, and a lookup that fails leaves the file exactly as it was for the next read.
test("docread says whether the file holds notes its document does not", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const doc = { parent: "Solopreneur", title: "SOL-12" };
    const args = { doc, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md"), mine = "# SOL-12: Revoke sessions\n\nmine\n";
    // A document, with its notes written into the cache file: they are where they belong, and nothing is left outside it.
    const cached = ask("docread", args);
    assert.deepEqual([cached.out.missing, cached.out.unsent, cached.out.wrote], [false, false, true]);
    // Notes written in the file since: the document does not have them. Linear has not changed, so this is no conflict —
    // the file is kept as the user wrote it, and `unsent` is what the section says of it.
    writeFileSync(file, mine);
    const edited = ask("docread", args);
    assert.deepEqual([edited.out.missing, edited.out.unsent, edited.out.conflict, edited.out.wrote], [false, true, false, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
    // The document gone: no document at all, and the file's notes are all there is to send.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], trashed: true }] });
    const gone = ask("docread", args);
    assert.deepEqual([gone.out.missing, gone.out.unsent, gone.out.gone], [true, true, true]);
    // No document and no file: nothing to send, and nothing of a file to say.
    const none = ask("docread", { ...args, file: "SOL-13.md" });
    assert.deepEqual([none.out.missing, none.out.text, none.out.wrote, none.out.unsent], [true, null, false, false]);
    // A lookup that fails is no answer at all: the panel keeps the mark beside the file as what it knows, and the file is
    // left for the next read.
    setLinear({ ...linear(), teams: [] });
    const failed = ask("docread", args);
    assert.equal(failed.code, 1);
    assert.match(failed.said, /no team with the key "SOL"/);
    assert.equal(readFileSync(file, "utf8"), mine);
  });
});

// The file is also what the user writes in, and what Upload sends: notes written since the last refresh are never
// written over. A document that changed under them is a conflict, said where the notes are, and the file is left as it
// was written; an Upload marks it as the cache, so the document's later changes refresh it again.
test("a local edit is kept by the refresh, and one Linear changed under is a conflict Upload settles", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const doc = { parent: "Solopreneur", title: "SOL-12" };
    const args = { doc, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md");
    ask("docread", args);
    // The user's own notes, written into the file the cache is in.
    const mine = "# SOL-12: Revoke sessions\n\nwhat I wrote\n\nmine too\n";
    writeFileSync(file, mine);
    // Linear has not changed: the file's notes are shown, and no conflict is said of a file that is only newer.
    const kept = ask("docread", args);
    assert.deepEqual([kept.out.text, kept.out.conflict, kept.out.wrote], [mine, false, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
    // Both changed: the file stays exactly as the user wrote it, and the read says so.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
    const both = ask("docread", args);
    assert.deepEqual([both.out.text, both.out.conflict, both.out.wrote], [mine, true, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
    // Upload sends it, and brings the file up to the document's whole notes as it marks it: the next read is no
    // conflict and writes nothing, and Linear changing after it refreshes the file again.
    assert.equal(ask("docupload", { doc, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null }).out.added, true);
    const full = "# SOL-12: Revoke sessions\n\n" + linear().documents[1].content;
    const after = ask("docread", args);
    assert.deepEqual([after.out.text, after.out.conflict, after.out.wrote], [full, false, false]);
    assert.equal(readFileSync(file, "utf8"), full);
    const now = linear().documents;
    setLinear({ ...linear(), documents: [now[0], { ...now[1], content: `${now[1].content}\nfrom Linear\n`, updatedAt: "2026-01-01T00:09:00.000Z" }] });
    const refreshed = ask("docread", args);
    assert.deepEqual([refreshed.out.text, refreshed.out.wrote], ["# SOL-12: Revoke sessions\n\n" + linear().documents[1].content, true]);
  });
});

// A notes file that was there before Linear kept them, or a document that Linear no longer has, is no notes to write
// over: the file stays, and the row offers to make a document again.
test("a file kept before Linear did is not written over, and a document that went leaves it", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "from Linear\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const file = join(root, ".agents", "tasks", "SOL-12.md"), mine = "# SOL-12: Revoke sessions\n\nmine\n";
    wrote(root, "SOL-12.md", mine);
    const kept = ask("docread", args);
    assert.deepEqual([kept.out.text, kept.out.conflict, kept.out.wrote], [mine, true, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
    // Linear's document goes: the file it was cached in is all that is left of the notes, and stays.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], trashed: true }] });
    const gone = ask("docread", args);
    // Nothing marks the file as a document's cache, so there is no document this row knew had gone; there is one to make.
    assert.deepEqual([gone.out.doc, gone.out.gone, gone.out.missing, gone.out.text], [null, false, true, mine]);
    assert.equal(readFileSync(file, "utf8"), mine);
  });
});

// A file that ends with the document's own notes has them where they belong — Uploaded already, or read from it before —
// so it is marked as the document's cache rather than called a conflict, and the next change of the document refreshes it.
test("a file the document already ends with is marked as its cache, not a conflict", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "earlier\n\nmine\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const mine = "# SOL-12: Revoke sessions\n\nmine\n";
    wrote(root, "SOL-12.md", mine);
    const read = ask("docread", args);
    assert.deepEqual([read.out.text, read.out.conflict, read.out.wrote], [mine, false, false]);
    // The mark says what the file is of the document — the part it ends with — so the next read brings the whole over.
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", "SOL-12.md.json"), "utf8")).content, "mine");
    const full = ask("docread", args);
    assert.deepEqual([full.out.text, full.out.wrote], ["# SOL-12: Revoke sessions\n\nearlier\n\nmine\n", true]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SOL-12.md"), "utf8"), full.out.text);
  });
});

// The document is read first and the file after it, so a save made while Linear is answering is what the file is
// compared as — and a refresh that would overwrite it is a conflict instead, the file left as the user saved it.
test("an edit saved while Linear is answering is not written over", async () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  await withApp(LIN_DOCS, state, async ({ ask, askAsync, root, dir, linear, setLinear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    ask("docread", args);
    const file = join(root, ".agents", "tasks", "SOL-12.md"), gate = join(dir, "gate");
    const mine = "# SOL-12: Revoke sessions\n\nwhat I wrote\n\nmy own\n";
    // Linear's next answer waits until the test has saved the edit, and its notes have changed meanwhile.
    const docs = linear().documents;
    setLinear({ ...linear(), gate, documents: [docs[0], { ...docs[1], content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
    writeFileSync(gate, "");
    const pending = askAsync("docread", args);
    for (let i = 0; i < 500 && !existsSync(`${gate}.waiting`); i++) await new Promise((r) => setTimeout(r, 10));
    writeFileSync(file, mine);
    rmSync(gate, { force: true });
    const read = await pending;
    // Both changed: the edit is kept and shown, and the document's notes are not written over it.
    assert.deepEqual([read.out.text, read.out.conflict, read.out.wrote], [mine, true, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
  });
});

// A cache write is published only over the file and mark the read planned against, so an edit saved between the read and
// the write is not overwritten either.
test("a cache write is not published over a file that changed after the read", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root }) => {
    const file = join(root, ".agents", "tasks", "SOL-12.md"), mine = "# SOL-12\n\nmine\n";
    wrote(root, "SOL-12.md", mine);
    const cache = { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "theirs", text: "# SOL-12\n\ntheirs\n" };
    // Planned against a file that is no longer the one there: nothing is written.
    assert.deepEqual(ask("docwrite", { root, file: "SOL-12.md", text: "# SOL-12\n\ntheirs\n", cache,
      expect: { text: "# SOL-12\n\nolder\n", cache: null } }).out, { ok: false, written: false });
    assert.equal(readFileSync(file, "utf8"), mine);
    // Against the file as it is: the notes and the mark land together.
    assert.deepEqual(ask("docwrite", { root, file: "SOL-12.md", text: "# SOL-12\n\ntheirs\n", cache,
      expect: { text: mine, cache: null } }).out, { ok: true, written: true });
    assert.equal(readFileSync(file, "utf8"), "# SOL-12\n\ntheirs\n");
  });
});

// Two tasks whose notes files share a name have different documents, and the cache says which notes it was made for:
// a read of the other notes leaves it and its path alone, and shows its own document without a file rather than take
// the shared path over — so a file from one note and a mark from another are never made, or read as a local edit here.
test("a cache generated for other notes is left alone, and its task's notes are read without a file", () => {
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

// A cache of other notes that someone has written in since is neither shown to this task nor written over — nor uploaded
// into its document: the notes belong to the task whose cache they are.
test("a foreign cache written in since is not shown, written over or uploaded", () => {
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
    assert.deepEqual([bob.out.text, bob.out.wrote], ["# api#1\n\nbob's notes\n", false]);
    // Alice's file is no draft of Bob's either: nothing here says notes are left to send, which would tell him to put
    // another task's notes into his document.
    assert.deepEqual([bob.out.foreign, bob.out.unsent], [true, false]);
    assert.equal(readFileSync(file, "utf8"), mine);
    // Bob's Upload sends nothing of Alice's notes into his document.
    assert.deepEqual(ask("docupload", { ...args("bob", "SOL:document:bob/api#1") }).out, { doc: null, added: false, why: "foreign", cached: false });
    assert.equal(linear().documents[3].content, "bob's notes\n");
    // Alice's own Upload still sends hers.
    assert.equal(ask("docupload", args("alice", "SOL:document:alice/api#1")).out.added, true);
  });
});

// A file still exactly what its document's cache left there holds no notes of the user's: a document that changed under
// it is the next read's to refresh, not an upload's to append a stale copy of into.
test("an untouched cache is not uploaded after its document changed", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "earlier\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    ask("docread", args);
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "earlier\n\nnewer\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
    // The click writes nothing: the document is as Linear has it, and the cache is brought up to it instead.
    const up = ask("docupload", args);
    assert.deepEqual([up.out.added, up.out.why], [false, "cached"]);
    assert.equal(linear().documents[1].content, "earlier\n\nnewer\n");
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SOL-12.md"), "utf8"), "# SOL-12: Revoke sessions\n\nearlier\n\nnewer\n");
  });
});

// A terminal whose notes are still a section of its space's old file has a draft the document's cache must not hide: a
// read makes no file of its own over it while the document does not have it, and shows the draft itself — with Upload
// gone for a document that exists, what is there to send has to be readable where it is, to be put into Linear by hand.
// Once the document ends with the draft, the read makes the file from the document, as an upload used to.
test("a draft in the space's old file is shown, and gets its file once Linear has it", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "api", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "t42", content: "", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "t8", content: "their notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:03.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    wrote(root, "api.md", "# api\n\n## t42\n\nmy draft\n\n## t8\n\nanother draft\n");
    const read = (title) => ask("docread", { doc: { parent: "api", title }, id: `SOL:document:api/${title}`,
      root, file: `api-${title}.md`, heading: `api · ${title}`, terminal: title, legacy: "api.md", on: null });
    // The document holds nothing, and the draft is what the section shows: the notes the document does not have.
    const empty = read("t42");
    assert.deepEqual([empty.out.text, empty.out.unsent, empty.out.wrote], ["# api · t42\n\nmy draft\n", true, false]);
    assert.ok(!existsSync(join(root, ".agents", "tasks", "api-t42.md")));
    assert.equal(ask("docfile", { root, file: "api-t42.md", terminal: "t42", legacy: "api.md" }).out.kept.trim(), "my draft");
    // One that holds notes is no reason to make the file either, and the draft is shown rather than the document's.
    const some = read("t8");
    assert.deepEqual([some.out.text, some.out.unsent, some.out.wrote], ["# api · t8\n\nanother draft\n", true, false]);
    assert.ok(!existsSync(join(root, ".agents", "tasks", "api-t8.md")));
    // The draft put into the document in Linear: the next read makes the file from the document, marked as its cache.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], docs[1], { ...docs[2], content: "their notes\n\nanother draft\n", updatedAt: "2026-01-01T00:09:00.000Z" }] });
    const done = read("t8");
    const file = join(root, ".agents", "tasks", "api-t8.md");
    assert.deepEqual([done.out.text, done.out.unsent, done.out.wrote], ["# api · t8\n\ntheir notes\n\nanother draft\n", false, true]);
    assert.equal(readFileSync(file, "utf8"), done.out.text);
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", "api-t8.md.json"), "utf8")).id, "d3");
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
    const read = ask("docread", { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null });
    assert.equal(read.code, 0);
    assert.equal(read.out.text, "# SOL-12: Revoke sessions\n\nthe notes\n");
    assert.ok(read.out.cacheError);
    // Without the notes' file, the document reads as it always did.
    assert.equal(ask("docread", { doc: { parent: "Solopreneur", title: "SOL-12" } }).out.text, "the notes\n");
  });
});

// Everything slow in a publish — the notes folder's git exclude — is done before the place is checked, so a save made
// while that subprocess runs is seen by the check and kept, not replaced by the notes the read planned to write.
test("a save made during the publish's git work is not written over", { skip: process.platform === "win32" ? "a shell git shim" : false }, () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SOL-12", content: "what I wrote\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  const dir = mkdtempSync(join(tmpdir(), "cc-shim-")), bin = join(dir, "bin");
  try {
    mkdirSync(bin);
    withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
      const file = join(root, ".agents", "tasks", "SOL-12.md");
      // A git that answers the notes folder's exclude check, and saves into the notes file while it does: the save lands
      // after the plan was made and before the publish checks the place.
      writeFileSync(join(bin, "git"), `#!/bin/sh\nif [ -f '${file}' ]; then printf '\\nmy save\\n' >> '${file}'; fi\necho .git\n`, { mode: 0o755 });
      const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
        root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
      ask("docread", args);
      const docs = linear().documents;
      setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" }] });
      const read = ask("docread", args);
      // Both changed by the time the publish checked: the save is shown and kept, and nothing was written.
      assert.match(read.out.text, /my save/);
      assert.deepEqual([read.out.conflict, read.out.wrote], [true, false]);
      assert.equal(readFileSync(file, "utf8"), read.out.text);
    }, { PATH: `${bin}:${process.env.PATH}` });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// One publisher at a time: a publish that finds another's lock does not write, and the place is left for the read that
// asked to look at again.
test("a publish under another publisher's lock writes nothing", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root }) => {
    const file = join(root, ".agents", "tasks", "SOL-12.md"), lock = join(root, ".agents", "tasks", ".doc", "SOL-12.md.lock");
    wrote(root, "SOL-12.md", "# SOL-12\n\nmine\n");
    mkdirSync(join(root, ".agents", "tasks", ".doc"), { recursive: true });
    writeFileSync(lock, "1");
    const cache = { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "theirs", text: "# SOL-12\n\ntheirs\n" };
    assert.deepEqual(ask("docwrite", { root, file: "SOL-12.md", text: "# SOL-12\n\ntheirs\n", cache,
      expect: { text: "# SOL-12\n\nmine\n", cache: null } }).out, { ok: false, written: false });
    assert.equal(readFileSync(file, "utf8"), "# SOL-12\n\nmine\n");
    assert.ok(existsSync(lock));
    // The lock gone, the same write lands.
    rmSync(lock);
    assert.deepEqual(ask("docwrite", { root, file: "SOL-12.md", text: "# SOL-12\n\ntheirs\n", cache,
      expect: { text: "# SOL-12\n\nmine\n", cache: null } }).out, { ok: true, written: true });
    assert.equal(readFileSync(file, "utf8"), "# SOL-12\n\ntheirs\n");
  });
});

// A draft in a space's old file is part of what an upload publishes against: more text saved into that section while
// the upload runs leaves it the source — no cache file is made over it, and the next Upload sends the newer text.
test("a draft saved during its upload is not shadowed by the migrated cache", async () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "api", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "t42", content: "their notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  await withApp(LIN_DOCS, state, async ({ ask, askAsync, root, dir, linear, setLinear }) => {
    const legacy = join(root, ".agents", "tasks", "api.md"), file = join(root, ".agents", "tasks", "api-t42.md"), gate = join(dir, "gate");
    wrote(root, "api.md", "# api\n\n## t42\n\nmy draft\n");
    const args = { doc: { parent: "api", title: "t42" }, id: "SOL:document:api/t42", root,
      file: "api-t42.md", heading: "api · t42", terminal: "t42", legacy: "api.md", on: null };
    setLinear({ ...linear(), gate });
    writeFileSync(gate, "");
    const pending = askAsync("docupload", args);
    for (let i = 0; i < 500 && !existsSync(`${gate}.waiting`); i++) await new Promise((r) => setTimeout(r, 10));
    // More notes in the old file's section while the upload is in flight.
    writeFileSync(legacy, "# api\n\n## t42\n\nmy draft\n\nnewer draft\n");
    rmSync(gate, { force: true });
    const up = await pending;
    assert.equal(up.out.added, true);
    // Linear was written; the cache was not published over the newer draft, and the answer says the two apart.
    assert.equal(up.out.cached, false);
    assert.equal(linear().documents[1].content, "their notes\n\nmy draft\n");
    // The newer draft is still the Upload source: no cache file was made over it.
    assert.ok(!existsSync(file));
    assert.equal(ask("docfile", { root, file: "api-t42.md", terminal: "t42", legacy: "api.md" }).out.kept.trim(), "my draft\n\nnewer draft");
    // And the next Upload sends it, migrating it then.
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents[1].content, "their notes\n\nmy draft\n\nmy draft\n\nnewer draft\n");
    assert.match(readFileSync(file, "utf8"), /newer draft/);
  });
});

// A claim's mark records that the file is this task's own notes, never that it is a document's cache: an upload that
// writes Linear publishes a cache mark of its own, so a document changed afterwards is refreshed into the file rather
// than read as a conflict against notes the upload was said to have cached.
test("an upload over a claimed file publishes its cache mark, and the document's next change refreshes it", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "Solopreneur", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const text = "# SOL-12: Revoke sessions\n\nfrom the file\n", file = join(root, ".agents", "tasks", "SOL-12.md"),
      mark = join(root, ".agents", "tasks", ".doc", "SOL-12.md.json"), id = "SOL:document:Solopreneur/SOL-12";
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id, root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    wrote(root, "SOL-12.md", text);
    assert.deepEqual(ask("docclaim", { root, file: "SOL-12.md", id, github: "", expect: text }).out, { claimed: true });
    // The first upload makes the document with the file's notes, which is the whole of it: the file is now its cache.
    const up = ask("docupload", args).out;
    assert.equal(up.added, true);
    assert.equal(up.cached, true);
    const cache = JSON.parse(readFileSync(mark, "utf8"));
    assert.deepEqual([cache.id, cache.claim, cache.lookup], [up.doc.id, undefined, id]);
    // Linear changed under it: the next read refreshes the file from the document instead of calling it a conflict.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "from the file\n\nfrom Linear\n", updatedAt: "2026-01-01T00:09:00.000Z" }] });
    const read = ask("docread", args).out;
    assert.deepEqual([read.text, read.conflict, read.wrote, read.unsent], ["# SOL-12: Revoke sessions\n\nfrom the file\n\nfrom Linear\n", false, true, false]);
    assert.equal(readFileSync(file, "utf8"), read.text);
  });
});

// What became of the cache is said apart from what Linear got, for each way the publish can end: written, refused by a
// lock another publisher holds, or failed, which is no notes to send and no cache either.
test("an upload says apart what Linear wrote and what the cache became", () => {
  // Published: the mark is written beside the file.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    const up = ask("docupload", args).out;
    assert.deepEqual([up.added, up.cached], [true, true]);
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", "SOL-12.md.json"), "utf8")).id, up.doc.id);
  });
  // A lock another publisher holds, with the file unchanged: Linear is written, and the cache is not.
  withApp(LIN_DOCS, TEAM, ({ ask, root, linear }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    mkdirSync(join(root, ".agents", "tasks", ".doc"), { recursive: true });
    writeFileSync(join(root, ".agents", "tasks", ".doc", "SOL-12.md.lock"), String(process.pid));
    const up = ask("docupload", args).out;
    assert.deepEqual([up.added, up.cached], [true, false]);
    assert.ok(!existsSync(join(root, ".agents", "tasks", ".doc", "SOL-12.md.json")));
    assert.equal(readFileSync(join(root, ".agents", "tasks", "SOL-12.md"), "utf8"), "# SOL-12: Revoke sessions\n\nfrom the file\n");
  });
  // A cache folder that cannot be made at all: the write throws, and the answer is the same no.
  withApp(LIN_DOCS, TEAM, ({ ask, root }) => {
    const args = { doc: { parent: "Solopreneur", title: "SOL-12" }, id: "SOL:document:Solopreneur/SOL-12",
      root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\nfrom the file\n");
    writeFileSync(join(root, ".agents", "tasks", ".doc"), "not a folder\n");
    const up = ask("docupload", args).out;
    assert.deepEqual([up.added, up.cached], [true, false]);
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
    assert.deepEqual([read.missing, read.unsent], [true, true]);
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

// A draft in a space's old file with a Resources block of its own: the section shows the paragraphs and takes the list
// out for the Resources rows, so the draft's own Markdown — the body an upload would send, which is what Copy notes puts
// on the clipboard — is the whole of it, and putting exactly that into Linear is what lets the read take the draft up.
// Matching the stripped text instead would be a migration that silently dropped the Resources block.
test("a space's draft with a Resources block is copied whole, and taken up once Linear ends with it", () => {
  const draft = "first paragraph\n\n<!-- resources -->\n\n- [the PR](https://example.com/pr)\n\nsecond paragraph";
  const state = { ...TEAM, documents: [
    { id: "d1", title: "api", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "t42", content: "their notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear, setLinear }) => {
    const id = "SOL:document:api/t42", args = { doc: { parent: "api", title: "t42" }, id, root,
      file: "api-t42.md", heading: "api · t42", terminal: "t42", legacy: "api.md", on: null };
    wrote(root, "api.md", `# api\n\n## t42\n\n${draft}\n`);
    const read = ask("docread", args).out;
    assert.deepEqual([read.text, read.unsent], [`# api · t42\n\n${draft}\n`, true]);
    // What the section renders has the list taken out; what Copy notes copies is the draft whole, marker included.
    const shown = resourcesIn("", read.text).text;
    assert.ok(!shown.includes("<!-- resources -->") && !shown.includes("the PR"), shown);
    const kept = ask("docfile", { root, file: "api-t42.md", terminal: "t42", legacy: "api.md" }).out.kept;
    const body = uploadBody(kept, { title: false });
    assert.equal(body, draft);
    // The paragraphs alone, appended in Linear, are not the notes: the draft is still outside the document.
    const docs = linear().documents;
    setLinear({ ...linear(), documents: [docs[0], { ...docs[1], content: "their notes\n\nfirst paragraph\n\nsecond paragraph\n",
      updatedAt: "2026-01-01T00:05:00.000Z" }] });
    const stripped = ask("docread", args).out;
    assert.deepEqual([stripped.unsent, stripped.wrote], [true, false]);
    // The whole of it, as the clipboard has it, is what the read takes up: the file is made from the document.
    const now = linear().documents;
    setLinear({ ...linear(), documents: [now[0], { ...now[1], content: `their notes\n\n${body}\n`, updatedAt: "2026-01-01T00:09:00.000Z" }] });
    const done = ask("docread", args).out;
    assert.deepEqual([done.unsent, done.wrote], [false, true]);
    assert.equal(readFileSync(join(root, ".agents", "tasks", "api-t42.md"), "utf8"), `# api · t42\n\ntheir notes\n\n${body}\n`);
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
    assert.deepEqual(ask("docupload", args).out, { doc: null, added: false, why: "legacy", cached: false });
    assert.equal(linear().documents[1].content, "alice's notes\n");
  });
});

// A GitHub task's own file, made in file mode before documents were turned on, has this task's title line: it is this
// task's draft, shown and offered to Upload as any unmarked file is.
test("an unmarked file with this task's own title line is still its draft", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "their notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const mine = "# alice/api#1: t\n\nmine\n";
    wrote(root, "alice-api-1.md", mine);
    const args = { doc: { parent: "alice", title: "api#1" }, github: "alice/api#1", id: "SOL:document:alice/api#1",
      root, file: "alice-api-1.md", heading: "alice/api#1: t", on: null };
    const read = ask("docread", args);
    assert.deepEqual([read.out.text, read.out.legacy, read.out.unknown], [mine, false, false]);
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents[1].content, "their notes\n\nmine\n");
  });
});

// An unmarked file at a GitHub task's path with no title line the naming rule could have made cannot be told from
// another task's, so nothing is shown or uploaded until the user says it is this task's own; the file itself is never
// changed by that.
test("an unmarked file that cannot be told is kept only by the user's word", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const file = join(root, ".agents", "tasks", "alice-api-1.md"), mine = "# my own notes\n\nprivate\n";
    wrote(root, "alice-api-1.md", mine);
    const args = { doc: { parent: "alice", title: "api#1" }, github: "alice/api#1", id: "SOL:document:alice/api#1",
      root, file: "alice-api-1.md", heading: "alice/api#1: t", on: null };
    const read = ask("docread", args);
    assert.deepEqual([read.out.unknown, read.out.text], [true, "# alice/api#1: t\n\nalice's notes\n"]);
    assert.deepEqual(ask("docupload", args).out, { doc: null, added: false, why: "unknown", cached: false });
    // The user's word: the file is this task's own from now on, unchanged, and Upload sends it.
    assert.deepEqual(ask("docclaim", { root, file: "alice-api-1.md", id: "SOL:document:alice/api#1",
      github: "alice/api#1", expect: read.out.cacheText, on: null }).out, { claimed: true });
    assert.equal(readFileSync(file, "utf8"), mine);
    const now = ask("docread", args);
    assert.deepEqual([now.out.unknown, now.out.text], [false, mine]);
    assert.equal(ask("docupload", args).out.added, true);
    assert.equal(linear().documents[1].content, "alice's notes\n\nprivate\n");
  });
});

// Keep this file is bound to the file the read inspected: one replaced after that read — by the old rule's file for
// another task — is refused as a different file, and the recognizable foreign file is refused even when it is the one
// the claim was asked against. Either way the file is left as it is and Upload still refuses it.
test("a stale Keep cannot claim another task's old-naming-rule file", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "alice", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "api#1", content: "alice's notes\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root, linear }) => {
    const file = join(root, ".agents", "tasks", "alice-api-1.md"), args = { root, file: "alice-api-1.md", id: "SOL:document:alice/api#1", github: "alice/api#1", on: null };
    // An untellable draft, read, and then replaced by the old rule's file for bob/alice-api#1 before Keep is run.
    wrote(root, "alice-api-1.md", "# my own notes\n\nprivate\n");
    const read = ask("docread", { doc: { parent: "alice", title: "api#1" }, ...args, heading: "alice/api#1: t" });
    assert.equal(read.out.unknown, true);
    const bob = "# bob/alice-api#1: Bob's thing\n\nbob's draft\n";
    writeFileSync(file, bob);
    // The inspected version is no longer there: refused, and no claim is written.
    assert.deepEqual(ask("docclaim", { ...args, expect: read.out.cacheText }).out, { claimed: false, changed: true });
    assert.equal(readFileSync(file, "utf8"), bob);
    // Even asked against the file that is there now, a recognizable foreign file is never claimed.
    assert.deepEqual(ask("docclaim", { ...args, expect: bob }).out, { claimed: false, legacy: true });
    assert.equal(readFileSync(file, "utf8"), bob);
    // And the read and Upload still treat it as another task's.
    assert.equal(ask("docread", { doc: { parent: "alice", title: "api#1" }, ...args, heading: "alice/api#1: t" }).out.legacy, true);
    assert.deepEqual(ask("docupload", { doc: { parent: "alice", title: "api#1" }, ...args, heading: "alice/api#1: t" }).out,
      { doc: null, added: false, why: "legacy", cached: false });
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
    assert.deepEqual(appended.out, { doc: { id: "d2", title: "SOL-12", url: "https://linear.app/test/document/sol-12-d2" }, added: true, why: null, cached: true });
    assert.equal(linear().documents[1].content, "what I wrote in Linear\n\nfrom the file\n");
    // The same file again is already at the end of the document: nothing is written, and the answer says so.
    assert.deepEqual(ask("docupload", uploaded).out,
      { doc: { id: "d2", title: "SOL-12", url: "https://linear.app/test/document/sol-12-d2" }, added: false, why: "already", cached: true });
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
    assert.deepEqual(ask("docupload", nothing).out, { doc: null, added: false, why: "empty", cached: false });
    wrote(root, "SOL-12.md", "# SOL-12: Revoke sessions\n\n");
    assert.deepEqual(ask("docupload", nothing).out, { doc: null, added: false, why: "empty", cached: false });
    // A repo that was never there at all is no notes either.
    assert.deepEqual(ask("docupload", { ...nothing, root: join(root, "gone") }).out, { doc: null, added: false, why: "empty", cached: false });
    // A task whose notes were a Linear issue's keeps no file, and has nothing to upload.
    assert.deepEqual(ask("docupload", { doc: doc.doc, root: null, file: "SOL-12.md", on: null }).out, { doc: null, added: false, why: "empty", cached: false });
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
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" }, id = "SOL:notes:jira:SC-15490";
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
    assert.deepEqual([again.foreign, again.conflict, again.text], [false, false, "# SC-15490\n\nthe notes\n\nafterwards\n"]);
    // Its upload appends to the same document, under the project, rather than making one under the prefix.
    const up = ask("docupload", args).out;
    assert.deepEqual([up.added, up.why, up.doc.id], [true, null, "d2"]);
    assert.equal(linear().documents[1].content, "the notes\n\nthe notes\n\nafterwards\n");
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
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" }, id = "SOL:notes:jira:SC-15490";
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
    // Notes written since: both presses at once. Each answer is held, and both write the same text into the document.
    wrote(root, "SC-15490.md", "# SC-15490\n\nboth of us\n");
    setLinear({ ...linear(), gate: join(dir, "gate") });
    writeFileSync(join(dir, "gate"), "");
    const x = askAsync("docupload", args), y = askAsync("docupload", args);
    for (let i = 0; i < 500 && !existsSync(join(dir, "gate.waiting")); i++) await new Promise((r) => setTimeout(r, 10));
    rmSync(join(dir, "gate"), { force: true });
    const [ux, uy] = [await x, await y];
    assert.deepEqual([ux.code, uy.code], [0, 0], `${ux.said ?? ""} ${uy.said ?? ""}`);
    assert.equal(linear().documents[1].content, "the notes\n\nboth of us\n");
    // One of the two published the cache over the file; the other's was refused by what the first wrote, and says so.
    assert.deepEqual([ux.out.cached, uy.out.cached].sort(), [false, true]);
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
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" }, id = "SOL:notes:jira:SC-15490";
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
      assert.deepEqual(ask("docupload", bob).out, { doc: null, added: false, why: "foreign", cached: false });
      assert.equal(readFileSync(join(root, ".agents", "tasks", file), "utf8"), mine);
      assert.equal(linear().documents[3].content, "bob's notes\n");
    }
  });
});

// The document is chosen the same way by the read and by Open in Linear: the notes under the organization the task names
// first, and the ticket's document under the project its item named only when that one has none. A document under both
// places is read and opened as the one the task names.
test("a document under both places is read and opened as the one the task names", () => {
  const state = { ...TEAM, documents: [
    { id: "d1", title: "SC", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:01.000Z" },
    { id: "d2", title: "SC-15490", content: "under the prefix\n", team: "SOL", parentId: "d1", createdAt: "2026-01-01T00:00:02.000Z" },
    { id: "d3", title: "Gradual", content: "", team: "SOL", parentId: null, createdAt: "2026-01-01T00:00:03.000Z" },
    { id: "d4", title: "SC-15490", content: "under the project\n", team: "SOL", parentId: "d3", createdAt: "2026-01-01T00:00:04.000Z" },
  ] };
  withApp(LIN_DOCS, state, ({ ask, root }) => {
    const doc = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" };
    const args = { doc, id: "SOL:notes:jira:SC-15490", root, file: "SC-15490.md", heading: "SC-15490", on: null, team: "SOL" };
    assert.deepEqual([ask("docread", args).out.text, ask("docread", args).out.doc.id], ["# SC-15490\n\nunder the prefix\n", "d2"]);
    assert.equal(ask("notes", { doc, existing: true, on: null }).out.doc.id, "d2");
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
