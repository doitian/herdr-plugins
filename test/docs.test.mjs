// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { documentsSetting, docOf, docLabel, ensureNotes, isTerminalTitle, nameOfMachine, terminalOf, NO_MACHINE, readNotes, cachedNotes, notesFrom, uploadBody, withUpload, alreadyUploaded, uploadNotes } from "../mods/cc-tasks/docs.js";
import { answer } from "./fake-linear.mjs";

const SETTINGS = { linear: { apiKey: "key" }, notes: { editor: "nvim", documents: { enabled: true, team: "SOL" } } };
const STATE = () => ({ teams: [{ id: "t1", key: "SOL", name: "Solopreneur" }], issues: ["SOL-43"], documents: [] });
const doc = (id, title, more = {}) => ({ id, title, content: "", team: "SOL", parentId: null, createdAt: `2026-01-01T00:00:${String(Number(id.slice(1)) || 1).padStart(2, "0")}.000Z`, ...more });

// A Linear that answers from `state` and records what it was asked, as the API is asked it: one GraphQL query at a time.
function linear(state = STATE()) {
  const original = globalThis.fetch, asked = [];
  globalThis.fetch = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    asked.push({ query, variables });
    return { ok: true, status: 200, json: async () => answer(state, query, variables) };
  };
  return { state, asked, done: () => { globalThis.fetch = original; } };
}
// The state as the test reads it: the documents' titles, in their parent's shape.
const tree = (state) => state.documents.map((d) => (d.parentId ? `${state.documents.find((x) => x.id === d.parentId).title}/${d.title}` : d.title));

test("the notes are files until notes.documents is on, and on it says what it lacks", () => {
  assert.deepEqual(documentsSetting({ notes: { editor: "nvim" } }), { on: false, team: "", apiKey: "", problem: null });
  assert.equal(documentsSetting({ ...SETTINGS, notes: { documents: { enabled: false, team: "SOL" } } }).on, false);
  // On, and what the setting lacks said in the words the panel shows: the team the documents of other tasks live in,
  // and the key cc-sync already reads.
  assert.deepEqual(documentsSetting(SETTINGS), { on: true, team: "SOL", apiKey: "key", problem: null });
  assert.match(documentsSetting({ ...SETTINGS, notes: { documents: { enabled: true } } }).problem, /notes\.documents\.team names no team/);
  assert.match(documentsSetting({ linear: { apiKey: "" }, notes: SETTINGS.notes }).problem, /linear\.apiKey is empty/);
});

test("a Linear issue keeps its notes in the document named notes in the issue", () => {
  const item = { provider: "linear", identifier: "SOL-43", title: "Revoke sessions", project: "Auth", team: "Solopreneur" };
  assert.deepEqual(docOf({ item, key: "SOL-43" }), { issue: "SOL-43", title: "notes" });
  assert.equal(docLabel(docOf({ item })), "SOL-43 · notes");
});

// Jira's organization is its project's name, which is what a project is called. Without one, the ticket's key prefix
// is the project's key, so the notes still go under the project rather than under one document for all of Jira.
test("a Jira ticket's notes go under its project's name, and by its key without one", () => {
  assert.deepEqual(docOf({ item: { provider: "jira", identifier: "SOL-12", project: "Solopreneur" } }), { parent: "Solopreneur", title: "SOL-12" });
  assert.deepEqual(docOf({ item: { provider: "jira", identifier: "SOL-12", project: "" } }), { parent: "SOL", title: "SOL-12" });
  assert.deepEqual(docOf({ item: { provider: "jira", identifier: "ENG-3" } }), { parent: "ENG", title: "ENG-3" });
  // No project and no key: plainly Jira.
  assert.deepEqual(docOf({ item: { provider: "jira", identifier: "3" } }), { parent: "3", title: "3" });
});

test("a GitHub issue's notes go under its owner's document, an organization or a user", () => {
  const item = { provider: "github", identifier: "nervosnetwork/fiber#931", repo: "nervosnetwork/fiber" };
  assert.deepEqual(docOf({ item, key: "fiber-931" }), { parent: "nervosnetwork", title: "nervosnetwork/fiber#931" });
  assert.deepEqual(docOf({ item: { ...item, provider: "review" } }), { parent: "nervosnetwork", title: "nervosnetwork/fiber#931" });
  assert.deepEqual(docOf({ item: { provider: "github", identifier: "a/repo#1", repo: "a" } }), { parent: "a", title: "a/repo#1" });
  assert.deepEqual(docOf({ item: { provider: "github", identifier: "repo#1" } }), { parent: "GitHub", title: "repo#1" });
});

// An agent on no task has the space's document, and its own document under it named by the machine it is on and its
// terminal: an id hc hands to one terminal on one machine only, so the machine is what keeps two machines' t19s apart.
test("an agent on no task has its space's document and its machine's terminal's document under it", () => {
  const notes = { machine: "d7l", machines: { d7r: "d7l" } };
  assert.deepEqual(docOf({ space: "api server", terminal: "t42", notes }), { parent: "api server", title: "d7l/t42" });
  // Two machines that present as one: d7r's terminal has the title d7l's would, under the same space's document.
  assert.deepEqual(docOf({ space: "api", terminal: "t19s", machine: "d7r", notes }), { parent: "api", title: "d7l/t19s" });
  // A machine the map leaves out keeps the name hc gives it, and the map is one way: a name it gives is the title's.
  assert.deepEqual(docOf({ space: "api", terminal: "t5", machine: "d9z", notes }), { parent: "api", title: "d9z/t5" });
  assert.equal(nameOfMachine({ machine: "d7l", machines: { d7r: "d7l" } }, "d7r"), "d7l");
  assert.equal(nameOfMachine({ machine: "d7l", machines: { d7r: "d7l" } }, "d7l"), "d7l");
  assert.equal(nameOfMachine({ machine: "d7l", machines: { d7r: "d7l" } }, "d9z"), "d9z");
  // Only a name of the map's own that is a string is one: a value of another type, an empty one, or a key the object
  // merely inherits falls back to the hc name.
  assert.equal(nameOfMachine({ machine: "d7l", machines: { d7r: 42, d9z: "  ", d10: null } }, "d7r"), "d7r");
  assert.equal(nameOfMachine({ machine: "d7l", machines: { d7r: "d7l" } }, "constructor"), "constructor");
  // A name that would not read back as this machine's part of a title names no document either, and says which setting
  // to fix, where the notes are.
  assert.match(docOf({ space: "api", terminal: "t42", notes: { machine: "a/b" } }).problem, /cannot contain a \/ or a line break/);
  assert.match(docOf({ space: "api", terminal: "t42", notes: { machine: "a\nb" } }).problem, /cannot title a notes document/);
  // An issue the branch names, with no item to say which tracker it is in: the key's prefix is its team or project —
  // and when the listed tasks say the prefix is Linear's, the issue's own document, so that a listed issue and a gone
  // one are the same notes.
  assert.deepEqual(docOf({ key: "SOL-7" }), { parent: "SOL", title: "SOL-7" });
  assert.deepEqual(docOf({ key: "SOL-7", provider: "linear" }), { issue: "SOL-7", title: "notes" });
  assert.deepEqual(docOf({ key: "t42", space: "api", terminal: "t42", notes }), { parent: "api", title: "d7l/t42" });
  assert.equal(docOf({}), null);
});

// This computer has no hc name of its own to fall back on, so the name it goes by is yours to set: without it the title
// is not made, and the paths that would find or make the document say what to set, where the notes are.
test("an agent on no task with no notes.machine says what to set, and asks Linear for nothing", async () => {
  const broken = docOf({ space: "api", terminal: "t42" });
  assert.deepEqual(broken, { parent: "api", title: "t42", problem: NO_MACHINE });
  assert.match(NO_MACHINE, /notes\.machine/);
  // A name that is not a string is no name: settings normalization leaves a false or an object alone, and it must not
  // become "false" or "[object Object]" in a title two machines could then share.
  for (const machine of [false, true, 42, {}, [], null]) {
    assert.deepEqual(docOf({ space: "api", terminal: "t42", notes: { machine } }), broken, JSON.stringify(machine));
  }
  const api = linear();
  try {
    await assert.rejects(ensureNotes("key", { doc: broken, team: "SOL" }), /notes\.machine/);
    await assert.rejects(readNotes("key", { doc: broken, team: "SOL" }), /notes\.machine/);
    await assert.rejects(uploadNotes("key", { doc: broken, text: "notes\n", team: "SOL" }), /notes\.machine/);
    assert.deepEqual(api.asked, []);
  } finally { api.done(); }
});

test("a document is a terminal's own by its title, with its machine or, before machines named them, without", () => {
  assert.deepEqual(["t42", "t1b1", "t0", "d7l/t42", "work laptop/t0"].filter(isTerminalTitle),
    ["t42", "t1b1", "t0", "d7l/t42", "work laptop/t0"]);
  // A word that merely starts with a t is no terminal's, and a title with two machine parts is no terminal's either.
  assert.deepEqual(["SOL-12", "api-t42", "t", "T42", "todo", "tasks", "d7l/", "d7l/todo", "a/b/t1",
    "nervosnetwork/fiber#931", "", null].filter(isTerminalTitle), []);
  assert.deepEqual(terminalOf("d7l/t42"), { machine: "d7l", terminal: "t42" });
  assert.deepEqual(terminalOf("t42"), { machine: null, terminal: "t42" });
  assert.equal(terminalOf("d7l/SOL-12"), null);
});

test("the organization's document and the notes' child are made as they are needed, the child under the parent", async () => {
  const api = linear();
  try {
    const made = await ensureNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" });
    assert.deepEqual(tree(api.state), ["Solopreneur", "Solopreneur/SOL-12"]);
    assert.equal(made.document.parentDocument.title, "Solopreneur");
    // Asked again, the same two are found: the notes are one document, as one file was.
    const again = await ensureNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" });
    assert.equal(again.document.id, made.document.id);
    assert.deepEqual(tree(api.state), ["Solopreneur", "Solopreneur/SOL-12"]);
    // A document made empty: Linear's own editor is where it is written, and there is no title line to keep.
    assert.equal(api.state.documents[1].content, "");
  } finally { api.done(); }
});

test("notes already there are read as they are, and an organization with no document of its own is read as none", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "Solopreneur"), doc("d2", "SOL-12", { parentId: "d1", content: "notes as written\n" })] });
  try {
    assert.equal((await readNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" })).content, "notes as written\n");
    // Nothing to read is not nothing to read badly: no document is made by a read.
    assert.equal(await readNotes("key", { doc: { parent: "Tickets", title: "SOL-12" }, team: "SOL" }), null);
    assert.deepEqual(tree(api.state), ["Solopreneur", "Solopreneur/SOL-12"]);
  } finally { api.done(); }
});

// A terminal with no document of its own yet, and its space's documents beside it, picks one: the one picked takes its
// terminal's name, and nothing is made before it answers.
test("an agent with no notes yet is offered its space's documents, and the one it picks is renamed into place", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "api"), doc("d2", "t7", { parentId: "d1", content: "earlier\n" }), doc("d3", "t19", { parentId: "d1" })] });
  try {
    const offered = await ensureNotes("key", { doc: { parent: "api", title: "t42" }, team: "SOL", pick: true, omit: ["t19"] });
    assert.deepEqual(offered.offers.map((o) => o.title), ["t7"]);
    assert.deepEqual(tree(api.state), ["api", "api/t7", "api/t19"]);
    const taken = await ensureNotes("key", { doc: { parent: "api", title: "t42" }, team: "SOL", pick: true, from: "d2" });
    assert.equal(taken.document.title, "t42");
    assert.deepEqual(tree(api.state), ["api", "api/t42", "api/t19"]);
    // The notes it carried on with are the document's own.
    assert.equal(taken.document.content, "earlier\n");
  } finally { api.done(); }
});

// The picker offers only a space's terminal notes, never a ticket's notes that share the document's name with the
// space (a Jira project called "api", say): renaming one of those would take that ticket's notes away from it. The
// answer is checked again where it arrives — the space as it is then, and the title the picker showed — since a rename
// here is final.
test("the picker offers terminal documents only, and a pick that is no longer one is refused", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "Acme"), doc("d2", "ACME-2", { parentId: "d1" }), doc("d3", "t7", { parentId: "d1", content: "earlier\n" })] });
  const pick = { doc: { parent: "Acme", title: "t42" }, team: "SOL", pick: true };
  try {
    assert.deepEqual((await ensureNotes("key", pick)).offers.map((o) => o.title), ["t7"]);
    // A ticket's document, one gone, one another agent of the space works in, one renamed since the picker showed it:
    // none is this terminal's to take.
    const refused = /no longer one this terminal can take/;
    await assert.rejects(ensureNotes("key", { ...pick, from: "d2" }), refused);
    await assert.rejects(ensureNotes("key", { ...pick, from: "d99" }), refused);
    await assert.rejects(ensureNotes("key", { ...pick, from: "d3", omit: ["t7"] }), refused);
    await assert.rejects(ensureNotes("key", { ...pick, from: "d3", fromTitle: "t8" }), refused);
    assert.deepEqual(tree(api.state), ["Acme", "Acme/ACME-2", "Acme/t7"]);
    // One that appeared meanwhile is this terminal's notes already, chosen as reading chooses it — the oldest of two
    // duplicates, listed newest first — and the one it picked is left as it was.
    api.state.documents.push(doc("d5", "t42", { parentId: "d1", content: "newer\n", createdAt: "2026-01-01T00:00:09.000Z" }));
    api.state.documents.push(doc("d4", "t42", { parentId: "d1", content: "older\n", createdAt: "2026-01-01T00:00:04.000Z" }));
    const appeared = await ensureNotes("key", { ...pick, from: "d3", fromTitle: "t7" });
    assert.deepEqual([appeared.document.id, appeared.document.content], ["d4", "older\n"]);
    const read = await readNotes("key", { doc: pick.doc, team: "SOL" });
    assert.deepEqual([read.id, read.content], ["d4", "older\n"]);
    assert.deepEqual(tree(api.state), ["Acme", "Acme/ACME-2", "Acme/t7", "Acme/t42", "Acme/t42"]);
    // The picked document is still there under its own title, its notes untouched.
    assert.equal(api.state.documents.find((d) => d.id === "d3").title, "t7");
  } finally { api.done(); }
});

// The offers are this terminal's machine's documents, or ones made before machines named them: another machine's
// terminal document is another set of notes, and renaming it into this machine's title would take them away from it.
test("a terminal's offers are its own machine's documents, and old ones with no machine, renamed into place", async () => {
  const api = linear({ ...STATE(), documents: [
    doc("d1", "api"),
    doc("d2", "d7l/t7", { parentId: "d1" }),
    doc("d3", "d7r/t8", { parentId: "d1" }),
    doc("d4", "t9", { parentId: "d1" }),
  ] });
  const pick = { doc: { parent: "api", title: "d7l/t42" }, team: "SOL", pick: true };
  try {
    assert.deepEqual((await ensureNotes("key", pick)).offers.map((o) => o.title).sort(), ["d7l/t7", "t9"]);
    // A document of another machine, even under the same space, is not this terminal's to take.
    await assert.rejects(ensureNotes("key", { ...pick, from: "d3" }), /no longer one this terminal can take/);
    // One made before machines named its title is taken, and takes this machine's title with this terminal's id.
    const taken = await ensureNotes("key", { ...pick, from: "d4" });
    assert.equal(taken.document.title, "d7l/t42");
    assert.deepEqual(tree(api.state), ["api", "api/d7l/t7", "api/d7r/t8", "api/d7l/t42"]);
  } finally { api.done(); }
});

// Linear allows two documents of one title and returns them in no order the notes can use: reading, opening and making
// all choose the oldest that is still there, so they are the same document.
test("a deleted or archived document is not the notes, and every path takes the oldest of a repeated title", async () => {
  const api = linear({ ...STATE(), documents: [
    doc("d1", "Solopreneur"),
    doc("d2", "SOL-12", { parentId: "d1", trashed: true }),
    doc("d3", "SOL-12", { parentId: "d1", archivedAt: "2026-01-02T00:00:00.000Z" }),
    // The newer one is listed first, as Linear may list it.
    doc("d5", "SOL-12", { parentId: "d1", content: "the newer one\n", createdAt: "2026-01-01T00:00:09.000Z" }),
    doc("d4", "SOL-12", { parentId: "d1", content: "the notes\n", createdAt: "2026-01-01T00:00:04.000Z" }),
  ] });
  try {
    const read = await readNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" });
    assert.deepEqual([read.id, read.content], ["d4", "the notes\n"]);
    // Opening finds the same one rather than the first the API happens to give.
    assert.equal((await ensureNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" })).document.id, "d4");
  } finally { api.done(); }
});

// A connection is paged: a space with more documents than one page still offers the oldest of its terminal notes, which
// is what a terminal carries on with when it has none of its own.
test("a document on a later page is found, and every match on every page is considered", async () => {
  const documents = [doc("d1", "api")];
  for (let n = 2; n <= 250; n++) documents.push(doc(`d${n}`, `SOL-${n}`, { parentId: "d1" }));
  documents.push(doc("d251", "t7", { parentId: "d1", updatedAt: "2025-01-01T00:00:00.000Z" }));
  const api = linear({ ...STATE(), documents });
  try {
    const offered = await ensureNotes("key", { doc: { parent: "api", title: "t42" }, team: "SOL", pick: true });
    assert.deepEqual(offered.offers.map((o) => o.title), ["t7"]);
    // The pages of the untitled listing, the one the picker's candidates come from.
    const listings = api.asked.filter((a) => /filter: \{ parentDocument: \{ id: \{ eq: \$parent \} \} \}/.test(a.query) && !/\$title: String!/.test(a.query));
    assert.ok(listings.length >= 3, `listed ${listings.length} pages of documents`);
    // The terminal's own document is found where a page-at-a-time listing would have stopped looking.
    const own = await ensureNotes("key", { doc: { parent: "api", title: "t7" }, team: "SOL" });
    assert.deepEqual([own.document.id, api.state.documents.length], ["d251", 251]);
    // So is an organization's own document, among more documents of its title than a page holds, and the oldest of
    // them is the one chosen: it is on the second page here.
    api.state.documents.push(...Array.from({ length: 100 }, (_, n) => doc(`r${n}`, "Solopreneur", { createdAt: `2026-03-01T00:00:${String(n % 60).padStart(2, "0")}.000Z` })));
    api.state.documents.push(doc("r100", "Solopreneur", { createdAt: "2026-01-01T00:00:00.000Z" }));
    const made = await ensureNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" });
    assert.equal(made.document.parentDocument.id, "r100");
  } finally { api.done(); }
});

test("a Linear issue's notes are the document in the issue, made there when it has none", async () => {
  const api = linear();
  try {
    assert.equal((await readNotes("key", { doc: { issue: "SOL-43", title: "notes" }, team: "SOL" })), null);
    const made = await ensureNotes("key", { doc: { issue: "SOL-43", title: "notes" }, team: "SOL" });
    assert.deepEqual([made.document.title, made.document.issue.identifier], ["notes", "SOL-43"]);
    // No team is asked for: the issue is where the document is.
    assert.deepEqual(api.asked.filter((a) => /teams\(filter/.test(a.query)), []);
    api.state.documents[0].content = "what I wrote\n";
    assert.equal((await readNotes("key", { doc: { issue: "SOL-43", title: "notes" }, team: "SOL" })).content, "what I wrote\n");
  } finally { api.done(); }
});

test("a team Linear doesn't have, or an issue it doesn't, says which, and names what set it", async () => {
  const api = linear({ ...STATE(), teams: [] });
  try {
    await assert.rejects(ensureNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" }),
      /Linear has no team with the key "SOL".*notes\.documents\.team/);
    await assert.rejects(readNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" }), /no team with the key "SOL"/);
    await assert.rejects(readNotes("key", { doc: { issue: "SOL-999", title: "notes" }, team: "SOL" }), /Linear doesn't have the issue SOL-999/);
  } finally { api.done(); }
});

// A document's notes cached as the file a file-backed task's are: its title, then the Markdown, and a document with
// nothing is its title alone.
test("a document's notes are cached as the notes file would read, title and Markdown", () => {
  assert.equal(cachedNotes("SOL-12: Revoke sessions", "what I wrote\n"), "# SOL-12: Revoke sessions\n\nwhat I wrote\n");
  assert.equal(cachedNotes("SOL-12", "a\r\nb\n\n"), "# SOL-12\n\na\nb\n");
  assert.equal(cachedNotes("SOL-12", ""), "# SOL-12\n\n");
  assert.equal(cachedNotes("", "body\n"), "body\n");
});

// The cache file first: before the document is read, the section shows the file and nothing is asked of Linear — no
// write, no network call, only the file's own notes.
test("before the document is read, the cache file is what is shown", () => {
  const file = "# SOL-12: Revoke sessions\n\ncached notes\n";
  assert.deepEqual(notesFrom({ file }), { text: file, write: null, adopt: null, conflict: false, gone: false, missing: false, error: null, reading: true });
  // No file yet: nothing to show, and the section says it is reading rather than that the notes are empty.
  assert.deepEqual(notesFrom({}), { text: null, write: null, adopt: null, conflict: false, gone: false, missing: false, error: null, reading: true });
});

// The first read makes the cache file from the document; a later read with Linear unchanged writes nothing, so an editor
// is not reloaded for nothing, and one with the document changed writes it over the file the last refresh put there.
test("the document makes the cache file, and refreshes it only when Linear changed", () => {
  const read = { id: "d2", content: "what I wrote\n", updatedAt: "2026-01-01T00:00:02.000Z" };
  const made = notesFrom({ heading: "SOL-12: Revoke sessions", read });
  assert.equal(made.text, "# SOL-12: Revoke sessions\n\nwhat I wrote\n");
  assert.equal(made.write, made.text);
  assert.deepEqual(made.adopt, { id: "d2", updatedAt: read.updatedAt, content: "what I wrote", text: made.text });
  // The file is exactly what that read wrote: Linear unchanged is no write at all.
  const cache = made.adopt, file = made.text;
  assert.deepEqual(notesFrom({ heading: "SOL-12: Revoke sessions", file, cache, read: { ...read } }).write, null);
  // Linear's notes changed: they are written over the file.
  const newer = { ...read, content: "what I wrote\n\nand more\n", updatedAt: "2026-01-01T00:05:00.000Z" };
  assert.equal(notesFrom({ heading: "SOL-12: Revoke sessions", file, cache, read: newer }).write, "# SOL-12: Revoke sessions\n\nwhat I wrote\n\nand more\n");
  // A read Linear answered before the one the cache holds writes nothing, however it reads.
  const stale = notesFrom({ heading: "SOL-12", file, cache, read: { ...newer, content: "older\n", updatedAt: "2026-01-01T00:00:01.000Z" } });
  assert.deepEqual([stale.write, stale.text], [null, file]);
});

// The user's own notes in the file are never written over: an unchanged document leaves them be and says nothing, and a
// document that changed too is a conflict — the file is shown as written, and Upload is what sends it.
test("a local edit is kept, and one Linear changed under is a conflict", () => {
  const read = { id: "d2", content: "what I wrote\n", updatedAt: "2026-01-01T00:00:02.000Z" };
  const cache = { id: "d2", updatedAt: read.updatedAt, content: read.content, text: "# SOL-12\n\nwhat I wrote\n" };
  const file = "# SOL-12\n\nwhat I wrote\n\nmine too\n";
  // Linear has not changed: the file's own notes are shown, with nothing said of a conflict.
  assert.deepEqual(notesFrom({ heading: "SOL-12", file, cache, read }), { text: file, write: null, adopt: null, conflict: false, gone: false, missing: false, error: null, reading: false });
  // Both changed: the file stays as the user wrote it, and the conflict is said where the notes are.
  const newer = { ...read, content: "what I wrote\n\nfrom Linear\n", updatedAt: "2026-01-01T00:05:00.000Z" };
  const both = notesFrom({ heading: "SOL-12", file, cache, read: newer });
  assert.deepEqual([both.text, both.write, both.conflict], [file, null, true]);
  // Notes the document already ends with are where they belong: the file is marked with the part of the document it is,
  // and no conflict is said.
  const uploaded = "# SOL-12\n\nwhat I wrote\n\nmine too\n";
  const synced = notesFrom({ heading: "SOL-12", file: uploaded, cache: null, read: { ...read, content: "earlier\n\nwhat I wrote\n\nmine too\n" } });
  assert.deepEqual([synced.write, synced.conflict, synced.adopt?.text, synced.adopt?.content], [null, false, uploaded, "what I wrote\n\nmine too"]);
  // The next read of that document brings the whole of it over the file the cache holds, rather than reading as
  // unchanged because only the part the file is was marked.
  const full = notesFrom({ heading: "SOL-12", file: uploaded, cache: synced.adopt, read: { ...read, content: "earlier\n\nwhat I wrote\n\nmine too\n" } });
  assert.deepEqual([full.write, full.text], ["# SOL-12\n\nearlier\n\nwhat I wrote\n\nmine too\n", "# SOL-12\n\nearlier\n\nwhat I wrote\n\nmine too\n"]);
});

// A document Linear no longer has, and a read that failed: the cache file is what is shown, and stays as it is.
test("a document that went or could not be read leaves the cache file showing", () => {
  const file = "# SOL-12\n\ncached notes\n", cache = { id: "d2", updatedAt: "2026-01-01T00:00:02.000Z", content: "cached notes\n", text: file };
  assert.deepEqual(notesFrom({ heading: "SOL-12", file, cache, read: null }),
    { text: file, write: null, adopt: null, conflict: false, gone: true, missing: true, error: null, reading: false });
  assert.deepEqual(notesFrom({ heading: "SOL-12", file, cache, read: { error: "Linear answered 502" } }),
    { text: file, write: null, adopt: null, conflict: false, gone: false, missing: false, error: "Linear answered 502", reading: false });
  // A task whose document was never made has nothing that went, and one to make.
  assert.deepEqual(notesFrom({ heading: "SOL-12", read: null }).missing, true);
  assert.equal(notesFrom({ heading: "SOL-12", read: null }).gone, false);
});

// The text an upload takes into the document: the file as Markdown reads it, and without the title line the document is
// already titled with. A file holding nothing else is nothing to upload — the Notes section offers no Upload for it.
test("an upload's text is the notes file without its title, its CRLF and the blank lines at either end", () => {
  assert.equal(uploadBody("# SOL-12: Revoke sessions\r\n\r\nwhat I found\r\n\r\n## Decisions\r\n\r\none\r\n"), "what I found\n\n## Decisions\n\none");
  assert.equal(uploadBody("no title at all\n"), "no title at all");
  // A title alone, a title with blank lines after it, and an empty file are all nothing to upload.
  for (const text of ["# SOL-12: Revoke sessions\n", "# SOL-12: Revoke sessions\n\n", "", null, undefined, "\n\n"])
    assert.equal(uploadBody(text), "", JSON.stringify(text));
  // Only the first line is a title to drop: a heading further down is the notes'.
  assert.equal(uploadBody("# T\n\n# Not a title\n\nbody\n"), "# Not a title\n\nbody");
  // Lines end in LF and nothing of the last line goes with the blank lines after it: the two spaces an indented code
  // block's last line ends with are Markdown's hard break.
  assert.equal(uploadBody("body\r\n\r\n    code  \r\n"), "body\n\n    code  ");
  // Whitespace left after the title is no notes, however it is spelled.
  for (const text of ["# X\n\n \t", "# X\n   ", "# X\n\n\n  \n\t\n"])
    assert.equal(uploadBody(text), "", JSON.stringify(text));
});

// A section of a space's old file has no title line of its own — the heading that named it was cut off with the
// wrapper — so its first heading is the notes', and the whole of a section that is one heading is notes to upload.
test("a section's own heading is part of its notes", () => {
  assert.equal(uploadBody("# Release caveat\n\nBody\n", { title: false }), "# Release caveat\n\nBody");
  assert.equal(uploadBody("# Release caveat\n", { title: false }), "# Release caveat");
  assert.equal(uploadBody("\n\n# Release caveat\n\nBody\n", { title: false }), "# Release caveat\n\nBody");
  assert.equal(uploadBody("# Release caveat\n", { title: true }), "");
});

// What is appended: a blank line between what was there and what arrives, and no blank lines after it. The document's
// last line is left as it was written, hard break and all.
test("an upload is appended after one blank line, its last line left as it was", () => {
  assert.equal(withUpload("", "body"), "body\n");
  assert.equal(withUpload("earlier\n\n", "body"), "earlier\n\nbody\n");
  assert.equal(withUpload("earlier", "body"), "earlier\n\nbody\n");
  assert.equal(withUpload("Example:\n\n    line with trailing spaces  \n", "body"), "Example:\n\n    line with trailing spaces  \n\nbody\n");
});

// A second click with a file nobody changed writes nothing, and the notes have to stand on their own in the document:
// a paragraph that merely ends in the same words, or the same words without the hard break the notes carry, is a
// different text and is appended.
test("the same notes are not appended twice", () => {
  assert.ok(alreadyUploaded("earlier\n\nbody\n", "body"));
  assert.ok(alreadyUploaded("body", "body"));
  // What Linear leaves off the end of a document is no difference: blank lines and line endings.
  assert.ok(alreadyUploaded("earlier\n\nbody\n\n\n", "body"));
  assert.ok(alreadyUploaded("earlier\n\n\nbody\r\n", "body"));
  // Spaces after the last line are: an indented code block's own trailing spaces are part of the notes, so the same
  // code without them is other notes.
  assert.ok(alreadyUploaded("Example:\n\n    exact code  \n", "Example:\n\n    exact code  "));
  assert.ok(!alreadyUploaded("Example:\n\n    exact code\n", "Example:\n\n    exact code  "));
  assert.ok(!alreadyUploaded("earlier\n\nbody \n", "body"));
  assert.ok(!alreadyUploaded("earlier\n\nbody\n\nmore\n", "body"));
  // A line boundary is not the append boundary: these notes begin a paragraph of their own, after a blank line.
  assert.ok(!alreadyUploaded("Previously reviewed:\nship Friday\n", "ship Friday"));
  // Two spaces before a line's end are a hard break: adding one makes other notes.
  assert.ok(!alreadyUploaded("earlier\n\nline\nnext\n", "line  \nnext"));
  // A document ending in the same letters is not ending in the same notes.
  assert.ok(!alreadyUploaded("not done\n", "done"));
  assert.ok(!alreadyUploaded("", "body"));
  assert.ok(!alreadyUploaded("body\n", ""));
});

// A document that has no notes yet is given one holding the upload, where the hierarchy puts it: the organization's
// document made for it, and the notes' child under it.
test("an upload into a task with no document makes it, holding the notes, under its organization's", async () => {
  const api = linear();
  try {
    const made = await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL",
      text: "# SOL-12: Revoke sessions\r\n\r\nwhat I found\r\n" });
    assert.deepEqual([made.added, made.why], [true, null]);
    assert.deepEqual(tree(api.state), ["Solopreneur", "Solopreneur/SOL-12"]);
    assert.equal(made.document.content, "what I found\n");
    // Read back as the notes the panel shows, and nothing more made of it.
    assert.equal((await readNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" })).content, "what I found\n");
    assert.equal(api.state.documents.length, 2);
  } finally { api.done(); }
});

// The document it has is appended to, not replaced: what was written in Linear stays, and the file's notes follow it.
test("an upload into a document that exists appends to the end of it", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "Solopreneur"), doc("d2", "SOL-12", { parentId: "d1", content: "# The notes\r\n\r\nwhat I wrote in Linear\r\n" })] });
  try {
    const made = await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL", text: "# SOL-12\n\nfrom the file\n" });
    assert.deepEqual([made.added, made.document.id], [true, "d2"]);
    assert.equal(made.document.content, "# The notes\n\nwhat I wrote in Linear\n\nfrom the file\n");
    // Read right before the write, so an edit made in Linear since the panel last read is in what is appended to.
    api.state.documents[1].content = "changed in Linear\n";
    assert.equal((await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL", text: "from the file\n" })).document.content,
      "changed in Linear\n\nfrom the file\n");
  } finally { api.done(); }
});

// Clicked twice, or with a file nobody changed, nothing is written: the notes are already at the end of the document,
// and the answer says so rather than appending them again.
test("an upload of notes the document already ends with writes nothing", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "Solopreneur"), doc("d2", "SOL-12", { parentId: "d1", content: "earlier\n\nfrom the file\n" })] });
  try {
    const again = await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL", text: "# SOL-12\n\nfrom the file\n" });
    assert.deepEqual([again.added, again.why, again.document.id], [false, "already", "d2"]);
    assert.equal(again.document.content, "earlier\n\nfrom the file\n");
    assert.deepEqual(api.asked.filter((a) => /documentUpdate/.test(a.query)), []);
  } finally { api.done(); }
});

// A cache the user has not written in is no notes of theirs: a document that changed under it is the read's to refresh,
// not the click's to write, so nothing is appended from a stale copy of Linear's own notes.
test("an untouched cache is not appended after its document changed", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "Solopreneur"), doc("d2", "SOL-12", { parentId: "d1", content: "changed in Linear\n" })] });
  try {
    const made = await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL",
      text: "# SOL-12\n\nwhat it held before\n", synced: true });
    assert.deepEqual([made.added, made.why, made.document.id], [false, "cached", "d2"]);
    assert.equal(api.state.documents[1].content, "changed in Linear\n");
    assert.deepEqual(api.asked.filter((a) => /documentUpdate/.test(a.query)), []);
  } finally { api.done(); }
});

// A file with nothing but its title, and no file at all, are nothing to upload: nothing is made and nothing is written,
// where a task whose document went is given one afresh.
test("nothing to upload makes nothing, and a document that went is made again", async () => {
  const api = linear({ ...STATE(), documents: [doc("d1", "Solopreneur"), doc("d2", "SOL-12", { parentId: "d1", content: "old\n", trashed: true })] });
  try {
    assert.deepEqual(await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL", text: "# Only a title\n" }),
      { document: null, added: false, why: "empty" });
    assert.deepEqual(await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL" }),
      { document: null, added: false, why: "empty" });
    assert.deepEqual(api.asked, []);
    assert.equal(api.state.documents[1].content, "old\n");
    // A document deleted in Linear is no notes at all: the upload makes the notes' child again, beside the one that went.
    const made = await uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL", text: "from the file\n" });
    assert.deepEqual([made.added, made.document.id !== "d2"], [true, true]);
    assert.deepEqual(tree(api.state), ["Solopreneur", "Solopreneur/SOL-12", "Solopreneur/SOL-12"]);
  } finally { api.done(); }
});

// A Linear issue's notes are the document in the issue, as a read and a make find them: an upload writes into that one,
// making it in the issue when it has none, and a team the key can't see says which.
test("an issue's notes take the upload too, and a team Linear can't see says which", async () => {
  const api = linear();
  try {
    const made = await uploadNotes("key", { doc: { issue: "SOL-43", title: "notes" }, team: "SOL", text: "what I found\n" });
    assert.deepEqual([made.document.issue.identifier, made.document.content], ["SOL-43", "what I found\n"]);
    assert.equal((await uploadNotes("key", { doc: { issue: "SOL-43", title: "notes" }, team: "SOL", text: "and more\n" })).document.content,
      "what I found\n\nand more\n");
    // No team is asked for to write into an issue's document.
    assert.deepEqual(api.asked.filter((a) => /teams\(filter/.test(a.query)), []);
  } finally { api.done(); }
  const unknown = linear({ ...STATE(), teams: [] });
  try {
    await assert.rejects(uploadNotes("key", { doc: { parent: "Solopreneur", title: "SOL-12" }, team: "SOL", text: "notes\n" }), /no team with the key "SOL"/);
    await assert.rejects(uploadNotes("key", { doc: null, team: "SOL", text: "notes\n" }), /no place for its notes/);
  } finally { unknown.done(); }
});

// Two agents' uploads of the same notes can be in flight at once. Both read the document before either writes, and both
// write the same text, so it lands in the document once; a task with no document yet is the case Linear offers no lock
// for: both presses make a document, and the next read keeps the oldest.
test("two uploads in flight add the same text once, and two creates make two documents", async () => {
  const state = STATE();
  state.documents.push(doc("d1", "Gradual"), doc("d2", "SC-15490", { parentId: "d1", content: "the notes\n" }));
  const original = globalThis.fetch;
  const holdWrites = (name, both) => {
    let held = 0;
    globalThis.fetch = async (_url, init) => {
      const { query, variables } = JSON.parse(init.body);
      if (new RegExp(`document${name}`).test(query)) {
        if (++held === 2) both.resolve();
        else await both.gate;
      }
      return { ok: true, status: 200, json: async () => answer(state, query, variables) };
    };
  };
  const barrier = () => { let resolve; const gate = new Promise((r) => { resolve = r; }); return { gate, resolve }; };
  try {
    // A document that is there: both append, and the same text is in it once.
    let both = barrier();
    holdWrites("Update", both);
    const doc9 = { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" };
    const [a, b] = await Promise.all([
      uploadNotes("key", { doc: doc9, text: "# SC-15490\n\nboth of us\n", team: "SOL" }),
      uploadNotes("key", { doc: doc9, text: "# SC-15490\n\nboth of us\n", team: "SOL" }),
    ]);
    assert.deepEqual([a.added, b.added], [true, true]);
    assert.equal(state.documents[1].content, "the notes\n\nboth of us\n");
    // No document yet: both presses create one, each with the notes; the next read keeps the oldest.
    both = barrier();
    holdWrites("Create", both);
    const fresh = { parent: "Gradual", title: "SC-9999", notesId: "jira:SC-9999" };
    const made = await Promise.all([
      uploadNotes("key", { doc: fresh, text: "# SC-9999\n\nthe notes\n", team: "SOL" }),
      uploadNotes("key", { doc: fresh, text: "# SC-9999\n\nthe notes\n", team: "SOL" }),
    ]);
    assert.deepEqual(made.map((m) => m.added), [true, true]);
    assert.equal(state.documents.filter((d) => d.title === "SC-9999").length, 2);
    const read = await readNotes("key", { doc: fresh, team: "SOL" });
    assert.equal(read.content, "the notes\n");
    assert.equal(read.id, state.documents.find((d) => d.title === "SC-9999").id);
  } finally { globalThis.fetch = original; }
});
