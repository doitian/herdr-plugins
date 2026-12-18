// What cc-task.mjs is asked for a task's files. They are in the repo of the task's notes' lead agent, which may be on
// another machine: `on` names it, empty on this computer. `notes` and `clear` do their file work wherever it says.
// An agent without a task keeps its notes in a file of its own, beside others of its space: `pick` asks which of them
// to carry on with when it has none yet, `from` is the one taken, and `omit` are the files other agents are still
// working in. A task's notes are one file, and nothing is asked.
// Notes kept in Linear documents are not files: their document is named instead (`doc`, from docs.js), and there is
// nothing `on` a machine to do — Linear is reached from here, with this computer's key. `documents` is whether the
// settings keep the notes in documents; off, the notes are the files they always were. `create` is the Notes row asking
// for a document and only a document: a picker still open when notes.documents is turned off sends the document's args
// anyway, so that cc-task.mjs refuses and says why rather than writing the files of a provider that was not asked for.
// `team` is the team the ask was made for, which a create names: the command refuses one whose team has changed since,
// before making anything, so a document is never made for another team than the notes it will be kept under.
// `pick` is whether an agent's own notes may be another document of its space's, which an answer — a picker's choice —
// turns off: it is the space's documents that were already offered and answered.
import { docLabel, docOf, nameOfMachine } from "./docs.js";

export const notesArgs = (n, { pick = true, from = null, fromTitle = null, omit = [], create = false, team = "" } = {}, documents = false) =>
  (documents || create) && n.doc
    ? { doc: n.doc, pick: Boolean(n.prefix) && pick, omit, ...(team ? { team } : {}),
      ...(from ? { from } : {}), ...(fromTitle ? { fromTitle } : {}) }
    : n.prefix
      ? { root: n.root, file: n.file, heading: n.heading, terminal: n.terminal, prefix: n.prefix, legacy: n.legacy, pick, omit,
        ...(n.github ? { github: n.github } : {}), ...(from ? { from } : {}), on: n.machine ?? null }
      : { root: n.root, file: n.file, heading: n.heading, ...(n.github ? { github: n.github } : {}), on: n.machine ?? null };

// Where the mark beside a document's cache file is: what the last refresh or upload left there, so that a refresh can
// tell the file it wrote from notes written in it since, and a path two tasks' notes files share can say whose cache it
// is. `.agents/tasks/` is kept out of git, mark and all.
export const cacheMarkFile = (file) => `.doc/${file}.json`;

// Whose an unmarked GitHub issue's or review's notes file is, now that its owner-qualified name can be the exact path an
// older `<repo>-<number>.md` rule gave another task: the generated title line names an identifier ("# alice/api#1: Fix
// it"), so a file naming another one is that task's ("foreign"), one naming this task is its own ("own"), and one with
// no such line cannot be told ("unknown"). `github` is the task's identifier, or empty when it is no GitHub task.
const GITHUB_ID = /^[^/\s]+\/[^/\s]+#[0-9]+$/;
export const unmarkedKind = (text, github) => {
  if (!github || text === null || text === undefined) return null;
  const id = /^# (\S+): /.exec(String(text).split("\n")[0])?.[1] ?? "";
  if (!GITHUB_ID.test(id)) return "unknown";
  return id === github ? "own" : "foreign";
};

// What a GitHub task's Notes section may show from its file before Linear answers: a marked file as it always was, and
// an unmarked one only while its title line names this task — a foreign file, or one that cannot be told, waits for the
// read rather than being shown as this task's notes. `own` is whether the mark, if any, is this notes' own.
export const firstPaintFile = (text, cache, github, own = true) => {
  if (text === null || text === undefined) return null;
  if (cache && !own) return null;
  if (!cache && github) return unmarkedKind(text, github) === "own" ? text : null;
  return text;
};

// Whether the notes file is the document's cache, as the mark beside it says: the mark names a document, is this notes'
// own, is no claim, and the file is still exactly the text that read or upload put there. Anything else — no mark, a
// claim's, another notes' mark, a file written in since — may hold notes the document does not have, and is no cache.
export const markOfCache = (mark, text, id = null) => Boolean(mark?.id) && !mark.claim
  && (!mark.lookup || !id || mark.lookup === id) && typeof text === "string" && mark.text === text;

// Whether the notes the panel kept are the ones a read would show, so that the read can be skipped: the same provider — a
// file's notes read while the settings moved them into documents are not the document's — read from the same place. The
// place is the document's alone (`src`, the machine and path its local file would be at, main.js's localSrc): a lead
// agent that moves to another checkout or machine, or arrives on an issue that had none, is another place to look, while
// a file's notes are where the task's key says they are.
export const notesCached = (had, { doc = false, src = "" } = {}) => Boolean(had) && !had.stale
  && Boolean(had.doc) === Boolean(doc) && (!doc || had.src === src);

// The key one task's notes are kept under in the panel, and what its last action said: a document's own identity when
// the notes are documents — two tasks whose file would share a name (`alice/api#1` and `bob/api#1` both `api-1`) have
// different documents — else the file's own name, which carries the owner for a GitHub task: the key stayed `api-1` for
// the summary's sake, and the files are what tell the two tasks apart.
export const notesCacheId = (n, documents = false, team = "") => documents && n.doc
  ? `${team}:document:${n.doc.issue ? `issue:${n.doc.issue}` : `${n.doc.parent}/${n.doc.title}`}`
  : `${n.machine ?? ""}:${n.root ?? ""}/.agents/tasks/${n.file ?? n.key}`;

// A task's summary is not its notes: it is written in `.agents/tasks/.summary/<key>.json` of the checkout its lead agent
// works in, so it is keyed by that file — its root and machine — and separately from the notes, whose notes kept in a
// Linear document outlive any checkout. A task with no repo has no summary at all. A lead that moves to another
// checkout is another summary, and the pane never shows, or offers Clear for, the one left behind.
export const summaryCacheId = (n) => (n?.root ? `${n.machine ?? ""}:${n.root}/.agents/tasks/.summary/${n.key}` : null);

export const clearArgs = (n) => ({ root: n.root, key: n.key, on: n.machine ?? null });

// `/` on every OS, and not the separator this computer joins a path with: a Windows root comes with backslashes, and a
// trailing one would double the separator after it.
const slashed = (path) => path.replace(/\\/g, "/").replace(/\/+$/, "");
// A Windows path: a drive, or a share's server when it has no drive of its own. Its folders compare without case as
// Windows compares them, while the text copied keeps the spelling the root has.
const WINDOWS = /^(?:[A-Za-z]:|\/\/)/;

// The notes file as the prompt names it: from the folder of the terminal it is pasted into (`cwd`) when the file is
// inside it, absolute when it isn't or there is no folder to measure from. A sibling of that folder is not inside it,
// so the test is a path prefix and not a string one: `/repo/tasks-x` is not under `/repo/tasks`.
export const promptPath = (n, cwd) => {
  const path = `${slashed(n.root)}/.agents/tasks/${n.file}`;
  if (typeof cwd !== "string" || !cwd) return path;
  const base = slashed(cwd);
  const fold = (p) => (WINDOWS.test(path) || WINDOWS.test(base) ? p.toLowerCase() : p);
  return fold(path).startsWith(`${fold(base)}/`) ? path.slice(base.length + 1) : path;
};

// A task's notes as one line to paste into an agent's terminal: the file as an `@` reference. A path with a space
// takes quotes, the `@` outside them as a prompt reads it, and the relative form takes them too. Notes kept in a
// Linear document are no file an agent can open: the line is the document's own address, or its name while it has not
// been read yet.
export const promptOf = (n, cwd, doc = null) => {
  if (doc) return doc.url || docLabel(doc);
  const path = promptPath(n, cwd);
  return path.includes(" ") ? `@"${path}"` : `@${path}`;
};

// The Notes row under Properties: the document's address once Linear has one, the place the notes go while it has not
// been read, and, while Linear has no document for the task at all, the action that makes one — `makes`, so that the
// row's click creates the document rather than copying the prompt. `upload` is whether the Notes section's Upload is
// that action instead: a file waiting to become the notes makes the document with its text, so the row names the notes
// rather than offering to make an empty document the file would then have to fill. A document that cannot be named at
// all (an agent on no task and no notes.machine) says so at the row, and its click reports what to set; files are named
// as the prompt spells them, and copy as they always did: a file is made by the editor that opens it, not by this row.
export const notesRow = (n, cwd, { documents = false, missing = false, url = null, foreign = false, upload = false } = {}) => (documents && n.doc?.problem
  ? { value: "Set notes.machine", makes: true }
  : documents && missing && !upload
    ? { value: "Create in Linear", makes: true }
    : foreign && !documents
      ? { value: "Another task's file here", makes: false, foreign: true }
      : { value: documents ? url ?? docLabel(n.doc) : promptPath(n, cwd), makes: false });

// Whether the Notes section offers Upload, and whether Open in Linear stands beside it. Upload sends the local notes file
// into the task's document, and is offered while the notes have no document in Linear yet and only then: a document that
// exists is written in Linear, and the local file is its cache. `body` is the text the file holds to send, `missing`
// what the last read found — true for no document, false for one, null or absent before it answers — and `cached`
// whether the mark beside the file says it is a document's cache, which is known before Linear is asked: a file that is
// one does not flash Upload while a read is in the air. Upload alone, with no Open in Linear beside it to make an empty
// document the file would then have to fill, is a file waiting to become the notes. Notes kept in files are no
// documents' notes, and have no Upload at all.
export const notesActions = ({ documents = false, body = "", missing = null, cached = false } = {}) => {
  if (!documents) return { open: true, upload: false };
  const upload = Boolean(body) && (missing === true || (missing !== false && !cached));
  return { open: !(upload && missing === true), upload };
};

// A space's name as its document parent: docOf trims the name it is given, and an unnamed space's name is the
// checkout's basename with whatever whitespace the folder has, so both sides compare the same way.
const parentName = (name) => String(name ?? "").trim();

// What another agent is still working in, which a terminal with none of its own must not be offered to carry on with.
// Files live in one physical space's checkout: only its agents' files are beside this terminal's. Documents live under
// a parent titled with the space's name, which every machine's space of that name shares, so any live agent whose space
// has that title and whose machine makes the same canonical name works in the same document. The terminal that asks is
// the one agent left out: its own old document is its own to take. `documents` is whether the ask is about documents.
export function busyNotes(n, { agents = [], spaces = [], notes = null, documents = false } = {}) {
  if (!n?.prefix) return [];
  const others = agents.filter((a) => a.address !== n.agent?.address);
  if (!(documents && n.doc)) return others.filter((a) => a.space === n.agent?.space)
    .map((a) => `${n.prefix}${String(a.address).split("/").pop()}.md`);
  const parent = parentName(n.doc.parent);
  return others.flatMap((a) => {
    const space = spaces.find((s) => s.id === a.space);
    if (parentName(space?.name) !== parent) return [];
    const terminal = String(a.address).split("/").pop(), name = nameOfMachine(notes, space?.machine ?? null);
    return name ? [`${name}/${terminal}`, terminal] : [terminal];
  });
}

// Whether the document a notes picker offered is still this terminal's destination under the settings as they are now:
// the picker captured the title when it opened, and a machine name cleared, renamed or mapped elsewhere since makes that
// title one no read would find. False is a picker to open again rather than a document to rename into it.
export const pickerDocIsCurrent = (n, notes) => {
  const now = docOf({ space: n?.doc?.parent, terminal: n?.terminal, machine: n?.machine, notes });
  return Boolean(now) && !now.problem && now.parent === parentName(n.doc?.parent) && now.title === n.doc?.title;
};

// What a `cc-task.mjs notes` answer means to the view that asked, whichever view it is: the documents of a space to pick
// from (`offers`), the document to open (`open`), the file the editor opens (`file`), what went wrong (`error`), or —
// when the Notes row asked for the document rather than for it to be opened — the document the row now has and the
// words it says about it (`made`, `text`). The picker completes an answer in its own popup and the panel completes one
// at the row, so the meaning is decided here, once.
export const notesAnswer = ({ answer = null, error = null, create = false } = {}) => {
  if (answer?.offers?.length) return { offers: answer.offers };
  if (error) return { error };
  if (answer?.foreign) return { error: answer.foreign };
  if (!answer?.doc) return { file: true };
  // Neutral words: the document may be the one that was there all along, found rather than made.
  return create ? { made: answer.doc, text: "The notes are in Linear." } : { open: answer.doc };
};

// What a `cc-task.mjs docupload` answer means to the Notes section that asked: the document the notes are in now, and
// the words to say about them where the Upload was — what went into Linear, that there was nothing to upload, or that
// the settings moved under the click. `sent` is whether the document now holds the file's notes — the upload wrote them
// there, or found them there already — so the file is its cache and the section says nothing of notes left outside it.
export const uploadAnswer = ({ answer = null, error = null } = {}) => {
  if (error) return { doc: answer?.doc ?? null, text: error, error };
  // With Upload gone from a document's notes, the upload that took the action away is the one that says so.
  if (answer?.added) return { doc: answer.doc ?? null, sent: true, text: "Uploaded into Linear: the file is the document's cache now.", error: null };
  return { doc: answer?.doc ?? null, sent: answer?.why === "already", error: null,
    text: answer?.why === "already" ? "The document already ends with these notes: nothing to upload."
      : answer?.why === "cached" ? "This file is the document's own cache, with no notes of yours in it since: nothing to upload."
      : answer?.why === "foreign" ? "This file is the cache of another task's notes, whose file name it shares: nothing to upload."
      : answer?.why === "legacy" ? "This file was made for another task by the naming rule this change replaces: nothing to upload."
      : answer?.why === "unknown" ? "This unmarked file cannot be told from another task's: keep it as this task's own notes first."
      : "Nothing to upload: the notes file is empty." };
};

// Where a completion is said. It belongs to the notes the request was made for (`id`), not to the settings as they are
// when the answer arrives: a team or a provider changed under a request is another identity and another row. A success is
// said under the notes it was made for, which is this row only while the settings have not moved; a failure is said
// here, where the user is looking, since something that did not happen is true of this row too and is what they need.
export const saidAt = ({ id, live, error = false }) => (error ? live : id);
