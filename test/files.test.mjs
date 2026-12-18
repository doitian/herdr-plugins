// A GitHub task's file name carries its owner, and the path an older `<repo>-<number>.md` rule used can be the same one:
// the generated title line says whose an unmarked file is, and the first paint shows only this task's own.
test("an unmarked GitHub file is told apart by its title line before Linear answers", () => {
  const own = "# alice/api#1: Fix it\n\nnotes\n", foreign = "# bob/alice-api#1: Other\n\ntheirs\n", plain = "# my notes\n\nprivate\n";
  assert.equal(unmarkedKind(own, "alice/api#1"), "own");
  assert.equal(unmarkedKind(foreign, "alice/api#1"), "foreign");
  assert.equal(unmarkedKind(plain, "alice/api#1"), "unknown");
  // No GitHub task, no rule: a Linear or terminal file is what it always was.
  assert.equal(unmarkedKind(own, ""), null);
  assert.equal(unmarkedKind(null, "alice/api#1"), null);
  // The first paint: an own-title file from disk at once, a foreign or untellable one not until the read says.
  assert.equal(firstPaintFile(own, null, "alice/api#1"), own);
  assert.equal(firstPaintFile(foreign, null, "alice/api#1"), null);
  assert.equal(firstPaintFile(plain, null, "alice/api#1"), null);
  // A marked file is shown as before; another notes' mark is not.
  assert.equal(firstPaintFile(foreign, { id: "d2" }, "alice/api#1"), foreign);
  assert.equal(firstPaintFile(foreign, { lookup: "other" }, "alice/api#1", false), null);
  assert.equal(firstPaintFile(plain, null, ""), plain);
  assert.equal(cacheMarkFile("alice-api-1.md"), ".doc/alice-api-1.md.json");
});

// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { notesArgs, clearArgs, promptOf, promptPath, notesRow, notesSection, notesAnswer, uploadAnswer, notesCached, saidAt, notesCacheId, summaryCacheId,
  busyNotes, pickerDocIsCurrent, cacheMarkFile, unmarkedKind, firstPaintFile, notesLookupOwns, notesElsewhere, notesUnfound, moveAnswer } from "../mods/cc-tasks/files.js";

const REMOTE = { root: "/Users/me/repo", key: "A-1", file: "A-1.md", heading: "A-1: Fix the thing", machine: "d9l" };
const SPACE = { ...REMOTE, key: "t42", file: "api-t42.md", heading: "api · t42", terminal: "t42", prefix: "api-", legacy: "api.md" };

// Notes made here for a repo there leave the editor with no file to open: the machine they are on is part of the ask.
test("notes are made on the machine they are on, and here when that is this computer", () => {
  assert.deepEqual(notesArgs(REMOTE),
    { root: "/Users/me/repo", file: "A-1.md", heading: "A-1: Fix the thing", on: "d9l" });
  assert.equal(notesArgs({ ...REMOTE, machine: null }).on, null);
});

// An agent without a task keeps its notes beside the rest of its space's: where its own is not there yet, the files to
// carry on with are asked for first, unless one was picked, and the ones other agents work in are left out.
test("a terminal's notes ask for its space's files, and say which one was picked", () => {
  assert.deepEqual(notesArgs(SPACE, { omit: ["api-t7.md"] }), { root: "/Users/me/repo", file: "api-t42.md", heading: "api · t42",
    terminal: "t42", prefix: "api-", legacy: "api.md", pick: true, omit: ["api-t7.md"], on: "d9l" });
  assert.deepEqual(notesArgs(SPACE, { pick: false, from: "api-t41.md" }), { root: "/Users/me/repo", file: "api-t42.md",
    heading: "api · t42", terminal: "t42", prefix: "api-", legacy: "api.md", pick: false, omit: [], from: "api-t41.md", on: "d9l" });
  // A task's file is one file: nothing to pick, no other file to name.
  assert.deepEqual(notesArgs(REMOTE, { pick: false, from: "A-2.md" }), notesArgs(REMOTE));
});

// Notes kept in a Linear document name the document, and nothing on any machine: Linear is reached from here, with
// this computer's key. The setting that keeps them there is what picks the form, not the task.
test("notes kept in a Linear document are the document's, with no file and no machine", () => {
  const DOC = { ...REMOTE, doc: { parent: "Solopreneur", title: "SOL-12" } };
  assert.deepEqual(notesArgs(DOC, {}, true), { doc: { parent: "Solopreneur", title: "SOL-12" }, pick: false, omit: [] });
  // An agent on no task may carry on with another document of its space, as it may with another file.
  const own = { ...SPACE, doc: { parent: "api", title: "t42" } };
  assert.deepEqual(notesArgs(own, { omit: ["t7"] }, true), { doc: { parent: "api", title: "t42" }, pick: true, omit: ["t7"] });
  // A picker's answer names the document it chose: the offers were the space's documents, and this is the one of them,
  // or "Start a new document", which asks for none of them.
  assert.deepEqual(notesArgs(own, { pick: false, from: "d2" }, true), { doc: { parent: "api", title: "t42" }, pick: false, omit: [], from: "d2" });
  // Off, the file is the notes as it always was.
  assert.deepEqual(notesArgs(DOC, {}), notesArgs(REMOTE));
  assert.deepEqual(notesArgs(own, {}), notesArgs(SPACE));
  // A document that cannot be named travels to the click with what it lacks, so the command says it where the click is.
  const unnamed = { ...SPACE, doc: { parent: "api", title: "t42", problem: "notes.machine names no machine" } };
  assert.equal(notesArgs(unnamed, {}, true).doc.problem, "notes.machine names no machine");
});

// A document in use is one under the same Linear parent, which every machine's space of that name shares, whose
// canonical machine is this one: a remote agent's live document is not offered to a local terminal just because its
// physical space is another. Files stay in the physical space's checkout.
test("documents in use are found by parent and canonical machine, files by the physical space", () => {
  const n = { ...SPACE, machine: null, doc: { parent: "api", title: "d7l/t42" }, agent: { address: "t42", space: "s", spaceName: "api" } };
  const notes = { machine: "d7l", machines: { d7r: "d7l" } };
  const spaces = [{ id: "s", name: "api", machine: null }, { id: "r", name: "api", machine: "d7r" },
    { id: "q", name: "api", machine: "d9z" }, { id: "x", name: "box", machine: "d7r" }];
  const agents = [{ address: "t42", space: "s" }, { address: "t43", space: "s" },
    { address: "d7r/t7", space: "r" }, { address: "d9z/t8", space: "q" }, { address: "d7r/t9", space: "x" }];
  // The asking terminal is the one left out; the same physical space's terminal, the remote space of the same name
  // (mapped to d7l or not), and both of each one's titles are in use.
  assert.deepEqual(busyNotes(n, { agents, spaces, notes, documents: true }).sort(),
    ["d7l/t43", "d7l/t7", "d9z/t8", "t43", "t7", "t8"].sort());
  // A space of another name is another document, however near its machine.
  assert.ok(!busyNotes(n, { agents, spaces, notes, documents: true }).includes("d7l/t9"));
  // Files are the physical space's alone.
  assert.deepEqual(busyNotes(n, { agents, spaces, notes, documents: false }), ["api-t43.md"]);
  // An unnamed space's name comes from the checkout's basename, which may carry edge whitespace; docOf trims the title
  // it makes, so the live space is compared trimmed too. In one physical space, t7's live document stays in use.
  const padded = [{ id: "s", name: "api ", machine: null }, { id: "r", name: " api", machine: "d7r" }];
  const paddedAgents = [{ address: "t42", space: "s" }, { address: "t7", space: "s" }, { address: "d7r/t7", space: "r" }];
  assert.deepEqual([...new Set(busyNotes(n, { agents: paddedAgents, spaces: padded, notes, documents: true }))].sort(),
    ["d7l/t7", "t7"].sort());
});

// A picker's document was named when it opened: if the machine name has moved since, the title it would rename into is
// one nothing reads, so the pick answers no.
test("a picker's document is current only under the machine name the settings give now", () => {
  const n = { ...SPACE, machine: null, doc: { parent: "api", title: "d7l/t42" } };
  assert.equal(pickerDocIsCurrent(n, { machine: "d7l" }), true);
  assert.equal(pickerDocIsCurrent(n, { machine: "d7r" }), false);
  assert.equal(pickerDocIsCurrent(n, {}), false);
  assert.equal(pickerDocIsCurrent({ ...n, doc: { parent: "api", title: "t42", problem: "no machine" } }, { machine: "d7l" }), false);
  // A remote machine's title is the one the map gives it now, not the one it gave when the picker opened.
  const far = { ...n, machine: "d7r", doc: { parent: "api", title: "d7l/t42" } };
  assert.equal(pickerDocIsCurrent(far, { machine: "d7l", machines: { d7r: "d7l" } }), true);
  assert.equal(pickerDocIsCurrent(far, { machine: "d7l", machines: { d7r: "d7r" } }), false);
  assert.equal(pickerDocIsCurrent(far, { machine: "d7l" }), false);
});

// A pick is answered with the title its row showed and the notes in use now: a document another agent has taken since
// the popup opened is not renamed again, and one renamed since is not the one the row named.
test("a document picked is answered with its shown title and the notes in use now", () => {
  const own = { ...SPACE, doc: { parent: "api", title: "t42" } };
  assert.deepEqual(notesArgs(own, { pick: false, from: "d2", fromTitle: "t7", omit: ["t19"] }, true),
    { doc: { parent: "api", title: "t42" }, pick: false, omit: ["t19"], from: "d2", fromTitle: "t7" });
  // "Start a new document" is the same answer with nothing named: this terminal's own document is made, and the
  // space's other documents, still there to carry on with, are not asked for again.
  assert.deepEqual(notesArgs(own, { pick: false }, true), { doc: { parent: "api", title: "t42" }, pick: false, omit: [] });
});

// The panel keeps one task's notes under the work item's own identity when it has one — the ticket or issue it is, not
// the document's place, which moves with the organization a task is resolved under (a Jira item's project while it is
// listed, its key's prefix while it is not) — and under a document's place only for an agent's own notes. Two tasks
// whose files the accepted collision makes one (`alice/foo-bar#1` and `alice-foo/bar#1`) are still two identifiers.
test("notes are cached under the work item's identity, its document's place only without one", () => {
  const alice = { ...SPACE, key: "api-1", file: "alice-api-1.md", root: "/code/repo", doc: { parent: "alice", title: "alice/api#1", notesId: "github:alice/api#1" } };
  const bob = { ...alice, file: "bob-api-1.md", doc: { parent: "bob", title: "bob/api#1", notesId: "github:bob/api#1" } };
  assert.equal(notesCacheId(alice, true, "SOL"), "SOL:notes:github:alice/api#1");
  assert.notEqual(notesCacheId(alice, true, "SOL"), notesCacheId(bob, true, "SOL"));
  // A ticket whose item is no longer listed names its document by its key's prefix, and is the same notes as the item
  // that named its project: one identity, whatever place the task resolves the document under.
  const listed = { ...alice, doc: { parent: "Gradual", title: "SC-15490", notesId: "jira:SC-15490" } };
  const unlisted = { ...alice, doc: { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" } };
  assert.equal(notesCacheId(listed, true, "SOL"), notesCacheId(unlisted, true, "SOL"));
  assert.notEqual(notesCacheId(listed, true, "SOL"), notesCacheId(alice, true, "SOL"));
  // An agent's own notes have no item: their place is their identity.
  assert.equal(notesCacheId({ ...SPACE, doc: { parent: "api", title: "d9l/t42" } }, true, "SOL"), "SOL:document:api/d9l/t42");
  // An issue's notes are the issue's, and the team they are kept in is part of it: the same issue in another team is
  // another place, and no repo is needed to name it.
  const issue = { ...alice, root: null, doc: { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" } };
  assert.equal(notesCacheId(issue, true, "SOL"), "SOL:notes:linear:SOL-43");
  assert.notEqual(notesCacheId(issue, true, "SOL"), notesCacheId(issue, true, "ENG"));
  // Off, the file's own name: the two tasks' key is one name, and their files — and their Notes state — are two.
  assert.notEqual(notesCacheId(alice, false, "SOL"), notesCacheId(bob, false, "SOL"));
  assert.equal(notesCacheId(alice, false, "SOL"), "d9l:/code/repo/.agents/tasks/alice-api-1.md");
  assert.equal(notesCacheId({ ...alice, machine: null }, false), ":/code/repo/.agents/tasks/alice-api-1.md");
  // A notes object with no file of its own still has an identity.
  assert.equal(notesCacheId({ ...alice, file: undefined }, false), "d9l:/code/repo/.agents/tasks/api-1");
});

// A mark beside a file names the notes it was made for. A work item keeps its own identity across the place its
// document is resolved under (a Jira item's project, or its key's prefix once the item is not listed), so a mark the
// other agent of the same task, terminal or machine left is this task's. Another task's mark is not: the accepted
// collision's two tasks name different identifiers, and an agent's own notes have no item to fall back to.
test("a mark is this task's by the work item it names, wherever its document was", () => {
  const ticket = { ...SPACE, doc: { parent: "Gradual", title: "SC-15490", notesId: "jira:SC-15490" } };
  // The identity the panel keeps the notes under, and the one a read writes beside the file.
  assert.ok(notesLookupOwns("SOL:notes:jira:SC-15490", ticket, true, "SOL"));
  // A mark #38 wrote, whose lookup was the document's place: under the project the item named, or the key's prefix.
  assert.ok(notesLookupOwns("SOL:document:Gradual/SC-15490", ticket, true, "SOL"));
  assert.ok(notesLookupOwns("SOL:document:SC/SC-15490", ticket, true, "SOL"));
  // A Linear issue's old mark named the issue, not its place; and no mark at all is this task's own.
  const issue = { ...SPACE, doc: { issue: "SOL-43", title: "notes", notesId: "linear:SOL-43" } };
  assert.ok(notesLookupOwns("SOL:document:issue:SOL-43", issue, true, "SOL"));
  assert.ok(notesLookupOwns(null, issue, true, "SOL"));
  // Another task's: another team, another identifier, or a file mode id where a document is expected.
  assert.ok(!notesLookupOwns("ENG:notes:jira:SC-15490", ticket, true, "SOL"));
  assert.ok(!notesLookupOwns("SOL:notes:jira:SC-15491", ticket, true, "SOL"));
  assert.ok(!notesLookupOwns("SOL:notes:linear:SC-15490", ticket, true, "SOL"));
  // The accepted collision, whose two tasks' files are one name: the marks name different identifiers.
  const a = { ...SPACE, doc: { parent: "alice", title: "alice/foo-bar#1", notesId: "github:alice/foo-bar#1" } };
  const b = { ...SPACE, doc: { parent: "alice-foo", title: "alice-foo/bar#1", notesId: "github:alice-foo/bar#1" } };
  assert.ok(notesLookupOwns("SOL:document:alice/alice/foo-bar#1", a, true, "SOL"));
  assert.ok(!notesLookupOwns("SOL:document:alice/alice/foo-bar#1", b, true, "SOL"));
  // An agent's own notes are their file's place, exactly: another space's same terminal id is another notes.
  const own = { ...SPACE, doc: { parent: "api", title: "d9l/t42" } };
  assert.ok(notesLookupOwns("SOL:document:api/d9l/t42", own, true, "SOL"));
  assert.ok(!notesLookupOwns("SOL:document:box/d9l/t42", own, true, "SOL"));
  // With the notes in files there is no mark to own.
  assert.ok(!notesLookupOwns("SOL:document:Gradual/SC-15490", ticket, false, "SOL"));
});

// A task's summary is not its notes: it is written in `.agents/tasks/.summary/<key>.json` of the checkout its lead
// agent works in. The notes of one document stay the same document whichever checkout that is; the summary is that
// checkout's, and a lead with none has none — so the pane never shows, or offers Clear for, a summary left behind.
test("a summary is keyed by its checkout, apart from the notes it goes with", () => {
  const doc = { parent: "nervosnetwork", title: "nervosnetwork/fiber#931" };
  const at = (root, machine = null) => ({ ...REMOTE, root, machine, key: "fiber-931", file: "fiber-931.md", doc });
  const a = at("/code/a"), b = at("/code/b"), none = at(null);
  assert.equal(notesCacheId(a, true, "SOL"), notesCacheId(b, true, "SOL"));
  assert.equal(notesCacheId(none, true, "SOL"), notesCacheId(a, true, "SOL"));
  assert.notEqual(summaryCacheId(a), summaryCacheId(b));
  assert.equal(summaryCacheId(none), null);
  assert.equal(summaryCacheId(a), ":/code/a/.agents/tasks/.summary/fiber-931");
  // The same folder on another computer is another checkout of another summary.
  assert.notEqual(summaryCacheId(a), summaryCacheId(at("/code/a", "d9l")));
  // Notes in files keep the file's own name, machine and all.
  assert.equal(notesCacheId(a), ":/code/a/.agents/tasks/fiber-931.md");
  assert.equal(notesCacheId(at("/code/a", "d9l")), "d9l:/code/a/.agents/tasks/fiber-931.md");
});

test("a summary is cleared on the machine it is on", () => {
  assert.deepEqual(clearArgs(REMOTE), { root: "/Users/me/repo", key: "A-1", on: "d9l" });
  assert.equal(clearArgs({ ...REMOTE, machine: null }).on, null);
});

// What is pasted into the terminal names the file, and the whole path says which one it is: a task with an issue, and
// a terminal's own notes beside the rest of its space's, are both one file.
const NOTE = { root: "/Users/me/repo", key: "SC-15153", file: "SC-15153.md" };

test("a task's notes are referenced by their file, and so are a terminal's", () => {
  assert.equal(promptOf(NOTE), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, file: "api-t42.md" }), "@/Users/me/repo/.agents/tasks/api-t42.md");
});

// A space ends a path in a shell, so the path alone takes quotes, after the `@`.
test("a path with a space is quoted after the @, and nothing else is", () => {
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/my repo" }), "@\"/Users/me/my repo/.agents/tasks/SC-15153.md\"");
  assert.equal(promptOf({ ...NOTE, file: "a b.md" }), "@\"/Users/me/repo/.agents/tasks/a b.md\"");
});

// A Windows root comes with backslashes and a drive, and a prompt reads a path with slashes on every OS, a trailing
// separator or not.
test("a Windows root is spelled with slashes, with no doubled separator", () => {
  assert.equal(promptOf({ ...NOTE, root: "C:\\Users\\me\\codebase\\herdr-plugins" }),
    "@C:/Users/me/codebase/herdr-plugins/.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/repo/" }), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, root: "C:\\" }), "@C:/.agents/tasks/SC-15153.md");
});

// The line is pasted into a terminal whose folder its path can be measured from: from there when the notes are inside
// it, and the whole path when they are not, as before; with no folder to measure from it stays whole.
test("notes inside the terminal's folder are named from it, and anything else by its whole path", () => {
  assert.equal(promptOf(NOTE, "/Users/me/repo"), "@.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, file: "api-t42.md" }, "/Users/me/repo"), "@.agents/tasks/api-t42.md");
  assert.equal(promptOf(NOTE, "/Users/me/repo/fiber"), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf(NOTE, "/Users/me/other"), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf(NOTE, "/Users/me/repo/.agents"), "@tasks/SC-15153.md");
  assert.equal(promptOf(NOTE, null), "@/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptOf(NOTE, ""), "@/Users/me/repo/.agents/tasks/SC-15153.md");
});

// The folder is matched as a path, not as a string that happens to start the same: `/repo/tasks-x` is not inside
// `/repo/tasks`, and a folder named with a trailing separator is the same folder.
test("a sibling folder that only starts the same is not inside, and a trailing separator changes nothing", () => {
  assert.equal(promptPath(NOTE, "/Users/me/repo/.agents/tasks-x"), "/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptPath(NOTE, "/Users/me/repo/.agents/tas"), "/Users/me/repo/.agents/tasks/SC-15153.md");
  assert.equal(promptPath(NOTE, "/Users/me/repo/"), ".agents/tasks/SC-15153.md");
  assert.equal(promptPath(NOTE, "/Users/me/repo//"), ".agents/tasks/SC-15153.md");
  // The root of the disk is a folder too.
  assert.equal(promptPath(NOTE, "/"), "Users/me/repo/.agents/tasks/SC-15153.md");
});

// A Windows terminal's folder comes with backslashes and a drive, and its drive and folders compare without case; the
// text copied keeps the spelling the notes' root has. A UNC path has a server where the drive would be, and compares
// without case the same way.
test("a Windows folder is read through its backslashes and without case", () => {
  const win = { ...NOTE, root: "C:\\Users\\me\\codebase\\herdr-plugins" };
  assert.equal(promptPath(win, "C:\\Users\\me\\codebase\\herdr-plugins"), ".agents/tasks/SC-15153.md");
  assert.equal(promptPath(win, "c:\\users\\me\\codebase\\herdr-plugins\\"), ".agents/tasks/SC-15153.md");
  assert.equal(promptPath(win, "C:/Users/me/codebase/herdr-plugins/src"),
    "C:/Users/me/codebase/herdr-plugins/.agents/tasks/SC-15153.md");
  assert.equal(promptPath(win, "C:\\Users\\me\\codebase\\herdr-plugins-old"),
    "C:/Users/me/codebase/herdr-plugins/.agents/tasks/SC-15153.md");
  assert.equal(promptPath({ ...win, root: "C:\\" }, "C:\\"), ".agents/tasks/SC-15153.md");
});

// A UNC root is a share on another machine: its server and its share compare without case like a drive, and the part
// left of the path keeps the spelling the root has.
test("a UNC root's server and folders are read without case too", () => {
  const unc = { ...NOTE, root: "\\\\Server\\Share\\Repo" };
  assert.equal(promptOf(unc, "\\\\server\\share"), "@Repo/.agents/tasks/SC-15153.md");
  assert.equal(promptPath(unc, "//SERVER/SHARE/Repo/"), ".agents/tasks/SC-15153.md");
  assert.equal(promptPath(unc, "//server/share/Repo-old"), "//Server/Share/Repo/.agents/tasks/SC-15153.md");
});

// Notes kept in a document are no file an agent can open: the line is the document's own address, or its name while it
// has not been read yet, so that what is copied is never a path to a file that does not exist.
test("a document is pasted as its address or its name, and a file as the @ reference it always was", () => {
  assert.equal(promptOf(NOTE, null, { url: "https://linear.app/doitian/document/notes-1", parent: "api", title: "t42" }),
    "https://linear.app/doitian/document/notes-1");
  assert.equal(promptOf(NOTE, null, { parent: "api", title: "t42" }), "api / t42");
  assert.equal(promptOf(NOTE, null, { issue: "SOL-43", title: "notes" }), "SOL-43 · notes");
  assert.equal(promptOf(NOTE, "/Users/me/repo", null), "@.agents/tasks/SC-15153.md");
});

// A relative path is a path like any other: a space in it takes the quotes, and the `@` stays outside them.
test("a relative path with a space is quoted too", () => {
  // The folder's own space is not in what is left of the path.
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/my repo" }, "/Users/me/my repo"), "@.agents/tasks/SC-15153.md");
  assert.equal(promptOf({ ...NOTE, file: "a b.md" }, "/Users/me/repo"), "@\".agents/tasks/a b.md\"");
  // The whole path keeps its space when the terminal is elsewhere.
  assert.equal(promptOf({ ...NOTE, root: "/Users/me/my repo" }, "/Users/me/repo"),
    "@\"/Users/me/my repo/.agents/tasks/SC-15153.md\"");
});

// The Notes row under Properties: the document's address once Linear has one, the place the notes go while that is not
// read yet, and — while Linear has no document for the task at all — the action that makes one, which the click does
// rather than copying the prompt. A file's notes are the line the prompt spells, and are never made by this row.
test("the Notes row offers to make the document while Linear has none, and names it once there is one", () => {
  const DOC = { ...NOTE, doc: { parent: "Solopreneur", title: "SOL-12" } };
  assert.deepEqual(notesRow(DOC, "/Users/me/repo", { documents: true, missing: true }),
    { value: "Create in Linear", makes: true });
  // A file the panel will not open as this task's is no prompt reference either.
  assert.deepEqual(notesRow(REMOTE, "/Users/me/repo", { foreign: true }), { value: "Another task's file here", makes: false, foreign: true });
  // Before the document is read at all: where the notes go, not an action.
  assert.deepEqual(notesRow(DOC, "/Users/me/repo", { documents: true }), { value: "Solopreneur / SOL-12", makes: false });
  assert.deepEqual(notesRow(DOC, "/Users/me/repo", { documents: true, url: "https://linear.app/x/document/sol-12-d1" }),
    { value: "https://linear.app/x/document/sol-12-d1", makes: false });
  // A read that failed is not a document that is missing: no action, and the place the notes go, as before.
  assert.deepEqual(notesRow(DOC, "/Users/me/repo", { documents: true, missing: false, url: null }),
    { value: "Solopreneur / SOL-12", makes: false });
  // A refresh of a task whose last answer said Linear has no document, while the notes here are read again: no Create,
  // since what the notes hold is not known yet.
  assert.deepEqual(notesRow(DOC, "/Users/me/repo", { documents: true, missing: true, checked: false }),
    { value: "Solopreneur / SOL-12", makes: false });
  // A file waiting to become the notes makes the document with its text: the row names the notes rather than offering
  // to make an empty document that the file would then have to fill.
  assert.deepEqual(notesRow(DOC, "/Users/me/repo", { documents: true, missing: true, upload: true }),
    { value: "Solopreneur / SOL-12", makes: false });
  // A file's notes still say so, whatever a document's Upload would do.
  assert.deepEqual(notesRow(NOTE, "/Users/me/repo", { missing: true, upload: true }), { value: ".agents/tasks/SC-15153.md", makes: false });
  // A document that cannot be named (an agent on no task and no notes.machine): the row says what to set, and its click
  // reports the whole of it where the notes are.
  const broken = { ...NOTE, doc: { parent: "api", title: "t42", problem: "notes.machine names no machine" } };
  assert.deepEqual(notesRow(broken, "/Users/me/repo", { documents: true, missing: true }), { value: "Set notes.machine", makes: true });
  assert.deepEqual(notesRow(broken, "/Users/me/repo", { documents: false, missing: true }), { value: ".agents/tasks/SC-15153.md", makes: false });
  // Notes in files, and Linear's documents off: named as the prompt spells them, and copied.
  assert.deepEqual(notesRow(NOTE, "/Users/me/repo", { missing: true }), { value: ".agents/tasks/SC-15153.md", makes: false });
  assert.deepEqual(notesRow(NOTE, null, { documents: false }), { value: "/Users/me/repo/.agents/tasks/SC-15153.md", makes: false });
});

// What the Notes section offers and says, cell by cell: the document as the panel last knew it (not read, absent, or
// there) against what is beside the documents (no notes, a draft, a draft still in a space's old file, the document's own
// cache, or another task's file), each with what a read would have said of the two. A cell the section gets wrong is a
// click that writes the wrong thing or words that promise one, so every cell is here rather than a sample of them.
const DRAFT = "# SOL-12: Revoke sessions\n\nmine\n", CACHE = "# SOL-12: Revoke sessions\n\ntheirs\n";
const CACHE_SAID = "This file is the document's cache";
const GONE_UPLOAD_SAID = "The document is no longer in Linear: Upload makes a new one from this file.";
const GONE_OPEN_SAID = "The document is no longer in Linear. Open in Linear makes a new one.";

test("the Notes section decides every state once: what it offers and what it says", () => {
  const open = (extra) => ({ open: true, upload: false, move: false, notice: null, ...extra });
  const cases = [
    // Not read yet — the first paint, and a lookup that failed before it answered. Nothing says Linear has no document,
    // so nothing is sent and nothing is opened that could make one: only Open, which asks for a document already there.
    ["unknown, no notes at all", { documents: true }, open()],
    ["unknown, a draft", { documents: true, body: DRAFT }, open()],
    ["unknown, a space's draft", { documents: true, body: "my draft" }, open()],
    ["unknown, the document's cache", { documents: true, body: CACHE }, open()],
    ["unknown, another task's file", { documents: true, body: "" }, open()],
    // A refresh of a task whose last answer said Linear has no document: that answer is kept while the notes here are
    // read again, and until it answers nothing may make a document — the notes may be there to send, unseen.
    ["absent, a refresh with the notes here not read", { documents: true, missing: true, checked: false }, open({ open: false })],
    ["there, a refresh with the notes here not read", { documents: true, missing: false, checked: false }, open()],
    // Linear has no document. With notes to send, Upload is the only way, and it is what makes the document; with none,
    // Open in Linear is what makes one.
    ["absent, no notes at all", { documents: true, missing: true, checked: true }, open()],
    ["absent, a draft", { documents: true, body: DRAFT, missing: true, checked: true }, open({ open: false, upload: true })],
    ["absent, a space's draft", { documents: true, body: "my draft", missing: true, checked: true }, open({ open: false, upload: true })],
    ["absent, its cache (the document went)", { documents: true, body: CACHE, missing: true, checked: true, gone: true },
      open({ open: false, upload: true, notice: GONE_UPLOAD_SAID })],
    ["absent, another task's file", { documents: true, body: "", missing: true, checked: true }, open()],
    // The document is there: it is written in Linear, and the file is its cache — the section says so once it has notes.
    ["there, no local file", { documents: true, missing: false, checked: true }, open()],
    ["there, its cache", { documents: true, body: CACHE, missing: false, checked: true, shown: true }, open({ notice: CACHE_SAID })],
    ["there, its cache with nothing to show", { documents: true, body: CACHE, missing: false, checked: true }, open()],
    ["there, another task's file", { documents: true, body: "", missing: false, checked: true, shown: true, foreign: true }, open()],
    ["there, an old rule's file for another task", { documents: true, body: "", missing: false, checked: true, shown: true, legacy: true }, open()],
    ["there, a file that cannot be told", { documents: true, body: "", missing: false, checked: true, shown: true, unknown: true }, open()],
    // Notes kept in files are no documents' notes: Open notes, and nothing else, whatever else is said of them.
    ["files, an absent document", { body: DRAFT, missing: true }, open()],
    ["files, another task's file", { body: "", missing: false, foreign: true }, open()],
  ];
  for (const [why, state, want] of cases) {
    const got = notesSection(state);
    const notice = got.notice && got.notice.text;
    assert.deepEqual({ open: got.open, upload: got.upload, move: got.move,
      notice: want.notice === null ? notice : notice?.startsWith(want.notice) ? want.notice : notice }, want, why);
  }
});

// A ticket whose document was found under the project document the rule this change replaces named: the section says so
// rather than leaving the notes looking as if they were where new ones are made, and offers the move — which only the
// click takes, and which is not offered for a document found anywhere else, nor with the notes in files.
test("a ticket's document under the old project document says where it is, and offers to move it", () => {
  const ticket = { ...NOTE, doc: { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490", alt: "Gradual" } };
  const elsewhere = notesElsewhere(ticket, "Gradual");
  assert.deepEqual(elsewhere, { from: "Gradual", to: "SC" });
  // Under the prefix, under nothing the old rule named (someone filed it elsewhere by hand), or under a name that is the
  // prefix itself: no move is offered.
  assert.equal(notesElsewhere(ticket, "SC"), null);
  assert.equal(notesElsewhere(ticket, "Somewhere else"), null);
  assert.equal(notesElsewhere(ticket, null), null);
  assert.equal(notesElsewhere({ ...NOTE, doc: { parent: "SC", title: "SC-15490" } }, "Gradual"), null);
  assert.equal(notesElsewhere({ ...ticket, doc: { ...ticket.doc, alt: "SC" } }, "SC"), null);
  // The section: the move offered while the document is where the old rule put it, with the words to say so.
  const sec = notesSection({ documents: true, missing: false, checked: true, shown: true, elsewhere });
  assert.deepEqual([sec.open, sec.upload, sec.move], [true, false, true]);
  assert.match(sec.notice.text, /in the document "Gradual", which the rule this change replaces named after the ticket's project/);
  assert.match(sec.notice.text, /Move under SC puts this ticket's document under the key's prefix, where new notes are made/);
  assert.match(sec.notice.text, /nothing is moved until you click it/);
  // Nothing is offered, and nothing said, where the notes are where this rule makes them.
  const here = notesSection({ documents: true, missing: false, checked: true, shown: true });
  assert.deepEqual([here.open, here.upload, here.move], [true, false, false]);
  assert.match(here.notice.text, /^This file is the document's cache/);
  // Notes in files are no documents' notes: no move either, and nothing said of the document it would move.
  assert.deepEqual(notesSection({ body: DRAFT, missing: false, ...{ elsewhere } }), { open: true, upload: false, move: false, notice: null });
});

// A Jira ticket with no project's name to look under and no document read: the notes can still be in the document the old
// rule named after that project, and making one now makes a second, empty one — so the section says so first. Only for a
// ticket the panel knows is Jira's, only when nothing names its project, and only while it has no document.
test("a Jira ticket whose project is unknown says its notes may be elsewhere before one is made", () => {
  const ticket = { ...NOTE, doc: { parent: "SC", title: "SC-15490", notesId: "jira:SC-15490" } };
  const unfound = notesUnfound(ticket, { documents: true, missing: true });
  assert.deepEqual(unfound, { to: "SC" });
  // A project's name known: the old place is looked for, and what is found there is notesElsewhere's to say.
  assert.equal(notesUnfound({ ...ticket, doc: { ...ticket.doc, alt: "Gradual" } }, { documents: true, missing: true }), null);
  // A document that was read, the notes in files, a Linear issue, and a task that is not a Jira ticket's: nothing to say.
  assert.equal(notesUnfound(ticket, { documents: true, missing: false }), null);
  assert.equal(notesUnfound(ticket, { documents: false, missing: true }), null);
  assert.equal(notesUnfound({ ...NOTE, doc: { issue: "SOL-1", title: "notes", notesId: "linear:SOL-1" } }, { documents: true, missing: true }), null);
  assert.equal(notesUnfound({ ...NOTE, doc: { parent: "alice", title: "alice/api#1", notesId: "github:alice/api#1" } },
    { documents: true, missing: true }), null);
  // The section says it before the action that would make the second document, and offers nothing else.
  const sec = notesSection({ documents: true, missing: true, checked: true, unfound });
  assert.deepEqual([sec.open, sec.upload, sec.move], [true, false, false]);
  assert.match(sec.notice.text, /project is not named here.*cannot be looked for from this task/);
  assert.match(sec.notice.text, /before Open in Linear makes a second, empty document/);
  assert.match(notesSection({ documents: true, missing: true, checked: true, body: DRAFT, unfound }).notice.text, /before Upload makes/);
});

// What a move says where it was clicked: the document as it is now, that there was nothing to move, or what Linear got
// wrong. The words are the same whichever the document was, since the notes did not change.
test("a move's answer is the document and where it now sits, or the failure", () => {
  const DOC = { id: "d2", title: "SC-15490", url: "https://linear.app/x/document/sc-15490-d2", parent: "SC" };
  assert.deepEqual(moveAnswer({ answer: { doc: DOC, moved: true } }),
    { doc: DOC, text: "Moved under the key's prefix: the notes are where new notes for this ticket are made.", error: null });
  assert.deepEqual(moveAnswer({ answer: { doc: DOC, moved: false } }),
    { doc: DOC, text: "The notes are under the key's prefix already: nothing was moved.", error: null });
  assert.deepEqual(moveAnswer({ answer: null, error: 'Linear has no document "SC-1" for these notes' }),
    { doc: null, text: 'Linear has no document "SC-1" for these notes', error: 'Linear has no document "SC-1" for these notes' });
});

// What a `notes` answer means, decided once for the two views that complete one: the panel at the Properties row, and
// the notes picker in its popup. The row that asked for the document (`create`) is told what it made and says it; every
// other asker is handed the document to open. Offers come first, a failure is the error, and a success with no document
// is the file the editor opens.
test("a notes answer is offers, a document to open or make, a file, or the failure", () => {
  const DOC = { id: "d2", title: "SOL-12", url: "https://linear.app/x/document/sol-12-d2" };
  assert.deepEqual(notesAnswer({ answer: { offers: [{ id: "d2", title: "t7" }] }, create: true }),
    { offers: [{ id: "d2", title: "t7" }] });
  assert.deepEqual(notesAnswer({ answer: { doc: DOC } }), { open: DOC });
  // The row's own create: the document, and the words the row says — which are the same whether Linear made it or found
  // one that appeared meanwhile.
  assert.deepEqual(notesAnswer({ answer: { doc: DOC }, create: true }), { made: DOC, text: "The notes are in Linear." });
  assert.deepEqual(notesAnswer({ answer: null, error: "no team with the key \"SOL\"", create: true }),
    { error: "no team with the key \"SOL\"" });
  // Asked only for a document that is there already, and there is none: nothing was made, and the panel says so and
  // reads again instead of opening a file it did not ask about.
  assert.deepEqual(notesAnswer({ answer: { missing: true } }), { missing: true, text: "" });
  assert.deepEqual(notesAnswer({ answer: { missing: true, text: "These notes are in a file here" } }),
    { missing: true, text: "These notes are in a file here" });
  assert.deepEqual(notesAnswer({ answer: null }), { file: true });
  assert.deepEqual(notesAnswer(), { file: true });
});

// What an upload says where it was clicked in the Notes section: what went into Linear, that there was nothing to
// upload — the file holding only its title, or notes the document already ends with — or that Linear got it wrong.
test("an upload's answer is the document and what became of the notes, or the failure", () => {
  const DOC = { id: "d2", title: "SOL-12", url: "https://linear.app/x/document/sol-12-d2" };
  assert.deepEqual(uploadAnswer({ answer: { doc: DOC, added: true } }),
    { doc: DOC, text: "Uploaded into Linear: the file is the document's cache now.", error: null });
  assert.deepEqual(uploadAnswer({ answer: { doc: DOC, added: false, why: "already" } }),
    { doc: DOC, text: "The document already ends with these notes: nothing to upload.", error: null });
  assert.deepEqual(uploadAnswer({ answer: { doc: null, added: false, why: "empty" } }),
    { doc: null, text: "Nothing to upload: the notes file is empty.", error: null });
  assert.deepEqual(uploadAnswer({ answer: { doc: null, added: false, why: "foreign" } }),
    { doc: null, text: "This file is the cache of another task's notes, whose file name it shares: nothing to upload.", error: null });
  assert.deepEqual(uploadAnswer({ answer: null, error: "Linear answered 502" }), { doc: null, text: "Linear answered 502", error: "Linear answered 502" });
});

// What the panel keeps of a task's notes is read again only when the read would show something else: a file's notes
// have no place to move to, so a cached one is taken as it is, where a document's is read again when the checkout its
// local file would be in moves — another lead agent, or the first one on an issue.
test("what the panel kept is used until the notes or the place they are read from change", () => {
  const file = { dir: "/Users/me/repo/.agents/tasks", on: null, src: "", notes: "the notes" };
  assert.ok(notesCached(file, { doc: false }));
  // Files first: the Settings not having loaded yet says nothing of where a file's notes are.
  assert.ok(notesCached(file, { doc: false, src: "/Users/me/repo/.agents/tasks/A-1.md" }));
  assert.ok(!notesCached(file, { doc: true, src: "me:/Users/me/repo/.agents/tasks/A-1.md:" }));
  assert.ok(!notesCached({ ...file, stale: true }, { doc: false }));
  assert.ok(!notesCached(null, { doc: false }));
  const doc = { dir: "/Users/me/repo/.agents/tasks", on: null, doc: true, src: "me:/Users/me/repo/.agents/tasks/A-1.md:", url: "https://linear.app/x/document/a-1" };
  assert.ok(notesCached(doc, { doc: true, src: doc.src }));
  // A lead agent that moved to another checkout or machine, or a first one on an issue, is another place to look.
  assert.ok(!notesCached(doc, { doc: true, src: "me:/Users/me/other/.agents/tasks/A-1.md:" }));
  assert.ok(!notesCached(doc, { doc: true, src: "d9l:/Users/me/repo/.agents/tasks/A-1.md:" }));
  assert.ok(!notesCached(doc, { doc: false }));
});

// The Notes row's Create asks for a document and only a document: a picker still open when notes.documents is turned off
// sends the document's args, so cc-task.mjs refuses with the setting's own words instead of writing files nobody asked
// for. Open's picker keeps following the settings, as it always did.
test("a create asks for the document whatever the settings now say", () => {
  const DOC = { ...REMOTE, doc: { parent: "Solopreneur", title: "SOL-12" } };
  assert.deepEqual(notesArgs(DOC, { omit: [], create: true }, false), { doc: DOC.doc, pick: false, omit: [] });
  assert.deepEqual(notesArgs(DOC, { omit: [], create: true }, true), notesArgs(DOC, { omit: [] }, true));
  // An agent on no task carries on with another document of its space, and its own document is the one it asks for.
  const own = { ...SPACE, doc: { parent: "api", title: "t42" } };
  assert.deepEqual(notesArgs(own, { omit: ["t7"], create: true }, false), { doc: own.doc, pick: true, omit: ["t7"] });
  // A create names the team it asks in, and the answer to its picker asks for no other document: the offers were its
  // own answer, and cc-task.mjs refuses a team that has changed since before it makes anything.
  assert.deepEqual(notesArgs(own, { omit: [], create: true, team: "SOL", pick: false }, false),
    { doc: own.doc, pick: false, omit: [], team: "SOL" });
  assert.deepEqual(notesArgs(DOC, { create: true, team: "SOL" }, true), { doc: DOC.doc, pick: false, omit: [], team: "SOL" });
  // Without the intent, off is files — the Open flow is unchanged.
  assert.equal(notesArgs(DOC, { omit: [] }, false).root, REMOTE.root);
});

// A completion is said under the notes it belongs to, not under settings that moved while the request was in the air: a
// document made for another team is not said over this row, and a failure is said here, where the user is looking.
test("a completion of a create is said at the row it belongs to, and a failure where the user is", () => {
  assert.equal(saidAt({ id: "SOL:document:Solopreneur/SOL-12", live: "SOL:document:Solopreneur/SOL-12" }),
    "SOL:document:Solopreneur/SOL-12");
  // The team moved from SOL to ENG under the request: nothing made for SOL is said over the ENG row.
  assert.equal(saidAt({ id: "SOL:document:Solopreneur/SOL-12", live: "ENG:document:Solopreneur/SOL-12" }),
    "SOL:document:Solopreneur/SOL-12");
  // A failure is true of the row you are looking at too, and goes there.
  assert.equal(saidAt({ id: "SOL:document:Solopreneur/SOL-12", live: "ENG:document:Solopreneur/SOL-12", error: true }),
    "ENG:document:Solopreneur/SOL-12");
  // Documents turned off under it: the file notes' row says why the document was not made.
  assert.equal(saidAt({ id: "SOL:document:Solopreneur/SOL-12", live: ":", error: true }), ":");
});
