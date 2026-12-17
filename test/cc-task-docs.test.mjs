// node --test
// cc-task.mjs's notes with settings that keep them in Linear documents: the file it makes otherwise, the error when the
// team the documents live in is not set, and the documents themselves — through a Linear that `--import` stands in for,
// so that nothing here reaches the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT = fileURLToPath(new URL("../mods/cc-tasks/cc-task.mjs", import.meta.url));
const FAKE = pathToFileURL(fileURLToPath(new URL("./fake-linear.mjs", import.meta.url))).href;
const TEAM = { teams: [{ id: "t1", key: "SOL", name: "Solopreneur" }], issues: ["SOL-43"], documents: [] };
const SETTINGS = { linear: { apiKey: "key" }, notes: { editor: "nvim" } };
const LIN_DOCS = { ...SETTINGS, notes: { ...SETTINGS.notes, documents: { enabled: true, team: "SOL" } } };

// An app home with a settings file and a Linear with the state the test gives it, and the `notes` a panel asks for: one
// file, or the document the settings keep them in. `ask` runs cc-task.mjs with that Linear standing in for the API.
function withApp(settings, state, fn) {
  const dir = mkdtempSync(join(tmpdir(), "cc-docs-"));
  try {
    mkdirSync(join(dir, "app"));
    writeFileSync(join(dir, "app", "command-center.json"), JSON.stringify(settings));
    writeFileSync(join(dir, "linear.json"), JSON.stringify(state));
    const env = { ...process.env, HERDR_APP_HOME: join(dir, "app"), FAKE_LINEAR: join(dir, "linear.json") };
    const ask = (command, arg) => {
      try {
        const out = execFileSync(process.execPath, ["--import", FAKE, SCRIPT, command, JSON.stringify(arg)],
          { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
        return { code: 0, out: JSON.parse(out.trim().split("\n").pop()) };
      } catch (e) { return { code: e.status, said: `${e.stderr ?? ""}${e.stdout ?? ""}`.trim() }; }
    };
    const root = join(dir, "repo"), file = { root, file: "SOL-12.md", heading: "SOL-12: Revoke sessions", on: null };
    const doc = { doc: { parent: "Solopreneur", title: "SOL-12" }, pick: false, omit: [] };
    return fn({ ask, root, file, doc, linear: () => JSON.parse(readFileSync(join(dir, "linear.json"), "utf8")),
      setLinear: (state) => writeFileSync(join(dir, "linear.json"), JSON.stringify(state)) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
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
    assert.deepEqual(JSON.parse(cached.stdout.trim().split("\n").pop()), { text: mark.text, cache: mark });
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
    assert.deepEqual(ask("docread", doc).out, { doc: null, text: null, conflict: false, gone: false, missing: true, wrote: false });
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
      { doc: null, text: null, conflict: false, gone: false, missing: true, wrote: false });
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
    assert.deepEqual(JSON.parse(readFileSync(mark, "utf8")), { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "what I wrote\n", text: cached });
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
    // Upload sends it, and marks the file as the document's cache: the next read is no conflict, and Linear changing
    // after it refreshes the file again.
    assert.equal(ask("docupload", { doc, root, file: "SOL-12.md", on: null }).out.added, true);
    const after = ask("docread", args);
    assert.deepEqual([after.out.text, after.out.conflict, after.out.wrote], [mine, false, false]);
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
    assert.equal(JSON.parse(readFileSync(join(root, ".agents", "tasks", ".doc", "SOL-12.md.json"), "utf8")).content, "earlier\n\nmine\n");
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
    assert.deepEqual(appended.out, { doc: { id: "d2", title: "SOL-12", url: "https://linear.app/test/document/sol-12-d2" }, added: true, why: null });
    assert.equal(linear().documents[1].content, "what I wrote in Linear\n\nfrom the file\n");
    // The same file again is already at the end of the document: nothing is written, and the answer says so.
    assert.deepEqual(ask("docupload", uploaded).out,
      { doc: { id: "d2", title: "SOL-12", url: "https://linear.app/test/document/sol-12-d2" }, added: false, why: "already" });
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
// read: the section comes up, and no file of its own is made for it here. What it opens with is the notes' own heading,
// not a title the file gave it — the heading that named the section was cut off with the wrapper — so it is uploaded.
test("an upload reads the notes a space's old file kept for the terminal", () => {
  withApp(LIN_DOCS, TEAM, ({ ask, root, doc, linear }) => {
    wrote(root, "api.md", "# api\r\n\r\n## t42\r\n\r\nmine\r\n\r\n## t7\r\n\r\nnot mine\r\n"
      + "\r\n## t8\r\n\r\n# Release caveat\r\n\r\nBody\r\n\r\n## t9\r\n\r\n# Only a heading\r\n");
    const section = (title, terminal) => ask("docupload", { doc: { parent: "api", title }, root, file: `api-${terminal}.md`, terminal, legacy: "api.md", on: null });
    assert.equal(section("t42", "t42").out.doc.title, "t42");
    let content = (title) => linear().documents.find((d) => d.title === title)?.content;
    assert.equal(content("t42"), "mine\n");
    // The section's own first heading is part of its notes, and one that is only a heading is notes all the same.
    assert.equal(section("t8", "t8").out.added, true);
    assert.equal(content("t8"), "# Release caveat\n\nBody\n");
    assert.equal(section("t9", "t9").out.added, true);
    assert.equal(content("t9"), "# Only a heading\n");
    // A section is sent as it was written, not trimmed first: an indented code block keeps its four spaces and the hard
    // break its last line ends with.
    wrote(root, "pages.md", "## t42\n\n    exact code  \n\n## t7\n\nnot mine\n");
    assert.equal(ask("docupload", { doc: { parent: "api", title: "t10" }, root, file: "api-t10.md", terminal: "t42", legacy: "pages.md", on: null }).out.added, true);
    assert.equal(content("t10"), "    exact code  \n");
    assert.ok(!existsSync(join(root, ".agents", "tasks", "api-t42.md")));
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
