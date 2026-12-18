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

// Whether the notes the panel kept are the ones a read would show, so that the read can be skipped: the same provider — a
// file's notes read while the settings moved them into documents are not the document's — read from the same place. The
// place is the document's alone (`src`, the machine and path its local file would be at, main.js's localSrc): a lead
// agent that moves to another checkout or machine, or arrives on an issue that had none, is another place to look, while
// a file's notes are where the task's key says they are.
export const notesCached = (had, { doc = false, src = "" } = {}) => Boolean(had) && !had.stale
  && Boolean(had.doc) === Boolean(doc) && (!doc || had.src === src);

// The key one task's notes are kept under in the panel, and what its last action said: the work item's own identity when
// it has one (`n.doc.notesId`, source-qualified: `jira:SC-15490`, `github:alice/api#1`), because a document's place is not
// its identity — a Jira ticket's document can still be under the project document the rule this change replaces named —
// else the document's place for an agent's own notes, or the file's own name when the notes are files. Two tasks whose
// files would share a name (`alice/api#1` and `bob/api#1`) have different identifiers, and their documents differ too.
export const notesCacheId = (n, documents = false, team = "") => documents && n.doc
  ? n.doc.notesId
    ? `${team}:notes:${n.doc.notesId}`
    : `${team}:document:${n.doc.issue ? `issue:${n.doc.issue}` : `${n.doc.parent}/${n.doc.title}`}`
  : `${n.machine ?? ""}:${n.root ?? ""}/.agents/tasks/${n.file ?? n.key}`;

// That a ticket's notes were found under the parent the rule this change replaces named — its item's project's document
// — rather than under its key's prefix, which is where new ones are made: `{ from, to }`, the title of the document they
// are under and the one the prefix names, for the section to say so and to offer the move (docs.js's moveNotes). `found`
// is the parent title a read answered with, and null where the document has none to be under (an issue's notes, or a
// ticket with no document yet). Null when the notes are where this rule makes them, or when the place is not the old
// rule's: a document someone filed elsewhere by hand is their own arrangement, not a move this panel offers.
export const notesElsewhere = (n, found) => {
  const under = String(found ?? "").trim(), to = parentName(n?.doc?.parent), from = parentName(n?.doc?.alt);
  return from && to && from !== to && under === from ? { from, to } : null;
};

// A Jira ticket whose notes were read as none while no project's name is known to look under: the notes can still be in
// the document the rule this change replaces named after that project, and this task has no name to find it by (`docOf`
// only looks under the project's document when something names the project). `{ to }` is the document a document made
// now would be under, for the section to say so before Open in Linear makes a second, empty one. Null for a ticket whose
// project is known (the old place is looked for, and `notesElsewhere` speaks of what was found there) and for one the
// panel has no reason to think is Jira's.
export const notesUnfound = (n, { documents = false, missing = null } = {}) => {
  const jira = String(n?.doc?.notesId ?? "").startsWith("jira:");
  const to = parentName(n?.doc?.parent);
  return documents && missing === true && jira && to && !parentName(n?.doc?.alt) && !n?.doc?.issue ? { to } : null;
};

// Whether two notes identities are one work item's: the same identity, or a ticket whose provider is not known
// (`key:`) against a known provider that uses the organization's document as it does — a Jira ticket's, never the
// issue document a Linear ticket's notes are.
const sameTicket = (theirs, mine) => {
  if (theirs === mine) return true;
  if (!(theirs.startsWith("key:") || mine.startsWith("key:"))) return false;
  const known = theirs.startsWith("key:") ? mine : theirs;
  return !known.startsWith("linear:") && theirs.slice(theirs.indexOf(":") + 1) === mine.slice(mine.indexOf(":") + 1);
};

// Whether a lookup recorded beside a notes file names this task's notes: the work item's own, source-qualified identity,
// or — for a mark written before the identity was the item's — the document's place it was keyed by then. An issue's
// place is its identifier; a GitHub task's is its owner and identifier, which does not move; a Jira item's project and
// its key's prefix are two places of one ticket, so either is its own (as an unknown tracker's two places would be).
// Another task's mark names another identifier, so the accepted `alice/foo-bar#1` vs `alice-foo/bar#1` collision is
// still two tasks' notes. An agent's own notes have no item to fall back to: their place is their whole identity.
export const notesLookupOwns = (lookup, n, documents = false, team = "") => {
  if (!lookup) return true;
  if (lookup === notesCacheId(n, documents, team)) return true;
  const notes = documents && n?.doc?.notesId ? n.doc.notesId : "";
  if (!notes) return false;
  // A ticket whose item left the list can lose its provider where another tracker also uses the key's prefix (`key:`).
  // That task's document is the organization's child, as a Jira ticket's is, so it is the same notes as the listed
  // Jira one; a Linear ticket's notes are the issue's document, which is another notes for the same file, and stays
  // another task's. Two known providers are two as well.
  const prefix = `${team}:notes:`;
  if (lookup.startsWith(prefix)) return sameTicket(lookup.slice(prefix.length), notes);
  if (n.doc.issue) return lookup === `${team}:document:issue:${n.doc.issue}`;
  const drifts = notes.startsWith("jira:") || notes.startsWith("key:");
  if (!drifts) return lookup === `${team}:document:${n.doc.parent}/${n.doc.title}`;
  return lookup.startsWith(`${team}:document:`) && lookup.endsWith(`/${n.doc.title}`);
};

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
// rather than offering to make an empty document the file would then have to fill. `checked` is whether the notes here
// were read for this answer: a document known to be absent while the notes are not is no offer to make one. A document that cannot be named at
// all (an agent on no task and no notes.machine) says so at the row, and its click reports what to set; files are named
// as the prompt spells them, and copy as they always did: a file is made by the editor that opens it, not by this row.
export const notesRow = (n, cwd, { documents = false, missing = false, url = null, foreign = false, upload = false, checked = true } = {}) => (documents && n.doc?.problem
  ? { value: "Set notes.machine", makes: true }
  : documents && missing && !upload && checked
    ? { value: "Create in Linear", makes: true }
    : foreign && !documents
      ? { value: "Another task's file here", makes: false, foreign: true }
      : { value: documents ? url ?? docLabel(n.doc) : promptPath(n, cwd), makes: false });

// What the Notes section offers, and what it says of the notes beside the document, from what is known of both. Every
// way into Linear is decided here, once, rather than at a button: `documents` is whether the settings keep the notes in
// Linear, `body` the text the local file — or the section a space's old file keeps for the terminal — holds to send
// (nothing at all when there is none), and `shown` whether the section is showing notes. `missing` is what the last read
// found: true for no document, false for one, null before it answers and after a lookup that failed. `gone` is a
// document that left Linear; `legacy`, `unknown` and `foreign` are files that are not this task's to send.
//   open    Open in Linear, or Open notes for a file's notes: unless Upload is the only way, which is a confirmed
//           absence with notes to send — making an empty document there would leave those notes outside it. `checked` is
//           whether the notes here were read for this answer: an absence known while they are not is no reason to offer
//           the one action that makes a document, since there may be notes to send, unseen.
//   upload  only for a confirmed absence with notes to send: Upload is what makes the document, with them.
//   move    only for a ticket's document found under the document the rule this change replaces named after its item's
//           project (notesElsewhere): Move under the key's prefix puts that one document where the notes are made now.
// `notice` is the one line the section says of the notes and the document: the document gone, the document under the
// old parent, a Jira ticket whose project is unknown and whose notes may be under its project's document (notesUnfound),
// or the file being the document's cache. Nothing is said of another task's file, nor before a read answers.
export const notesSection = ({ documents = false, body = "", shown = false, checked = false, missing = null,
  gone = false, legacy = false, unknown = false, foreign = false, elsewhere = null, unfound = null } = {}) => {
  if (!documents) return { open: true, upload: false, move: false, notice: null };
  const upload = Boolean(body) && missing === true, move = Boolean(elsewhere);
  const notice = gone
    ? { tone: "working", text: upload
      ? "The document is no longer in Linear: Upload makes a new one from this file."
      : "The document is no longer in Linear. Open in Linear makes a new one." }
    : move
      ? { tone: "working", text: `These notes are in the document "${elsewhere.from}", which the rule this change replaces named after the ticket's project. Move under ${elsewhere.to} puts this ticket's document under the key's prefix, where new notes are made; nothing is moved until you click it.` }
      : unfound
        ? { tone: "working", text: `This Jira ticket's project is not named here, so notes the rule before this change filed under the project's document cannot be looked for from this task: check the ticket's key in Linear first, under the project's document and under "${unfound.to}", before ${upload ? "Upload" : "Open in Linear"} makes a second, empty document.` }
        : legacy || unknown || foreign ? null
          : missing === false && shown
            ? { tone: "dim", text: "This file is the document's cache: the notes are written in Linear." }
            : null;
  return { open: !upload && (checked || missing !== true), upload, move, notice };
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
  // Asked for a document that is not there: nothing was made — the notes here may not be sent yet, in which case Upload
  // is what makes the document with them. The panel says what this says, and reads again.
  if (answer?.missing) return { missing: true, text: answer.text ?? "" };
  if (!answer?.doc) return { file: true };
  // Neutral words: the document may be the one that was there all along, found rather than made.
  return create ? { made: answer.doc, text: "The notes are in Linear." } : { open: answer.doc };
};

// What a `cc-task.mjs docupload` answer means to the Notes section that asked: the document the notes are in now, and
// the words to say about them where the Upload was — what went into Linear, that there was nothing to upload, or that
// the settings moved under the click.
export const uploadAnswer = ({ answer = null, error = null } = {}) => {
  if (error) return { doc: answer?.doc ?? null, text: error, error };
  if (answer?.added) return { doc: answer.doc ?? null, error: null, text: "Uploaded into Linear: the file is the document's cache now." };
  return { doc: answer?.doc ?? null, error: null,
    text: answer?.why === "already" ? "The document already ends with these notes: nothing to upload."
      : answer?.why === "foreign" ? "This file is the cache of another task's notes, whose file name it shares: nothing to upload."
      : answer?.why === "legacy" ? "This file was made for another task by the naming rule this change replaces: nothing to upload."
      : answer?.why === "unknown" ? "This unmarked file cannot be told from another task's: nothing to upload."
      : "Nothing to upload: the notes file is empty." };
};

// What a `cc-task.mjs docmove` answer means to the Notes section that asked: the document the notes are in, now under
// the document its key's prefix names, and the words to say about the move — or that it was there already, or what
// stopped it. Neutral about which document it is: the one found is the one moved, and nothing else was written.
export const moveAnswer = ({ answer = null, error = null } = {}) => {
  if (error) return { doc: answer?.doc ?? null, text: error, error };
  return { doc: answer?.doc ?? null, error: null,
    text: answer?.moved ? "Moved under the key's prefix: the notes are where new notes for this ticket are made."
      : answer?.doc ? "The notes are under the key's prefix already: nothing was moved."
      : "Nothing was moved." };
};

// Where a completion is said. It belongs to the notes the request was made for (`id`), not to the settings as they are
// when the answer arrives: a team or a provider changed under a request is another identity and another row. A success is
// said under the notes it was made for, which is this row only while the settings have not moved; a failure is said
// here, where the user is looking, since something that did not happen is true of this row too and is what they need.
export const saidAt = ({ id, live, error = false }) => (error ? live : id);
