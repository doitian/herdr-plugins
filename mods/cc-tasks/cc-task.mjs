#!/usr/bin/env node
// Task notes and summaries for the Tasks panel. Files live in <repo>/.agents/tasks/ (kept out of git via info/exclude):
//   <ISSUE>.md               your notes, for work on a Linear or Jira issue's branch
//   <space>-<terminal>.md    the same without an issue: one file per terminal ("api-t42.md"), the terminal's own id
//                            so that two agents in one space keep their notes apart
//   .summary/<key>.json      the summary the Tasks panel shows, written when you press Summarize
// A user who sets notes.documents in command-center.json keeps the notes in Linear documents instead, and no file is
// made: the issue's own document titled "notes", or a child document under the organization's (docs.js says which).
//
//   cc-task.mjs notes <json>      create the panel's notes file: {root, file, heading, on, terminal, prefix, legacy,
//                                 pick, omit, from}, and print where it is: {file}. `pick` asks for another file of the
//                                 same space to carry on with when this terminal has none yet, and nothing is written
//                                 until that is answered: {file, offers: [{file, mtime}]}; `from` is the one taken.
//                                 With the notes in Linear ({doc, pick, omit, from}) it makes the documents it needs and
//                                 prints {doc: {id, title, url}}, or {offers: [{id, title, updatedAt}]} to pick from; `existing`
//                                 asks only for a document that is there already, and prints {missing: true} rather than
//                                 making one. `root`, `file`, `terminal`, `legacy` and `on` say where the notes are: a
//                                 document is never made empty under notes those hold — they go into one with `docupload` —
//                                 and the answer is then {missing: true} with the words for it, or the document that is
//                                 there.
//   cc-task.mjs docread <json>    the notes as Linear has them, and the notes' cache file refreshed from them: {doc, id,
//                                 root, file, heading, terminal, legacy, github, on}, {doc, text, conflict, gone, missing,
//                                 wrote, cacheError, legacy, unknown, cacheText}. `github` is a GitHub task's identifier,
//                                 whose generated title line tells an old naming rule's file for another task from this
//                                 one's; `cacheText` is the file the read looked at. No document is made here; the file
//                                 is, from the document, at the path a file-backed task's notes use.
//   cc-task.mjs docclaim <json>   the user's word that an unmarked file at a GitHub task's path is its own: {root, file,
//                                 id, github, expect, on}, {claimed}, or why not (`legacy` for the old rule's file for
//                                 another task, `changed` for a file not the one inspected). The file is not changed.
//   cc-task.mjs doccheck <json>   a notes file as it reads on the machine it is on: {root, file, terminal, legacy, on},
//                                 {text, cache, kept} — read where the notes are, for the prompt's own check.
//   cc-task.mjs docupload <json>  the Notes section's Upload: the local notes file's text, read where the file is
//                                 ({doc, id, root, file, heading, terminal, legacy, github, on, team}), written into the task's
//                                 document — appended to what it holds, and into a new document when it has none: {doc,
//                                 added, why}. `why` says there was nothing to upload ("empty"), that the document
//                                 already ends with it ("already"), that the file is that document's untouched cache
//                                 ("cached"), that it is the cache of other notes ("foreign"), that it is an old naming
//                                 rule's file for another task ("legacy") or one that cannot be told ("unknown"). The file is marked as,
//                                 and brought up to, the document's cache after a write.
//   cc-task.mjs summarize <json>  summarize a task's agents from their own transcripts (Claude Code, pi):
//                                 {notes: {root, key, file, terminal, legacy, on}, title, branch, present: [agent keys],
//                                 agents: [{key, label, agent, cwd, terminal, on, branch}]}: each agent's own, then one
//   cc-task.mjs clear <json>      delete the stored summary and its error: {root, key, on}
//   cc-task.mjs draft <json>      draft a ticket (title, description) for an agent's work from its transcript, and
//                                 print it as JSON: {agent, cwd, terminal, on, title, notes?}
//   cc-task.mjs prompt <json>     write an agent's first message from an issue, and print it as JSON: {title, issue}
//   cc-task.mjs branch <json>     write a task's branch name from its title: {key, title}
//   cc-task.mjs standup <json>    what you and your agents did in a window, on every machine, per task: the time
//                                 spent and a standup, written to <app home>/data/cc-standup/last.json (see standup())
// summarize, draft, prompt, branch and standup take `ai`: {agent, model, effort}, which program writes it and how (settings'
// `ai`), and run it on this computer. `on` names the machine (`hc machine ls`) a repo or an agent is on, null for this
// one: the work there is this file's read, context and store, run by `hc exec --on` with this file's source on stdin.

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";

const HOME = homedir();
const APP = process.env.HERDR_APP_HOME || join(HOME, ".config", "herdr-app");
const CLAUDE_HOME = process.env.CLAUDE_CONFIG_DIR || join(HOME, ".claude");
const PI_HOME = process.env.PI_CODING_AGENT_DIR || join(HOME, ".pi", "agent");
// Claude Code installs to ~/.local/bin, which isn't always on PATH elsewhere.
const CLAUDE = process.env.CLAUDE_BIN || (existsSync(join(HOME, ".local", "bin", "claude")) ? join(HOME, ".local", "bin", "claude") : "claude");
const HC = process.env.HC_BIN || (existsSync(join(HOME, ".local", "bin", "hc")) ? join(HOME, ".local", "bin", "hc") : "hc");
const EDIT_TOOLS = new Set(["edit", "write", "multiedit", "notebookedit"]);
const ASK_TOOLS = new Set(["askuserquestion", "ask_user", "question"]);
const MODEL = "haiku";
const BUDGET = 24_000;
// Command Center settings, as cc-sync reads them: the notes provider, and Linear's key for the documents it keeps.
const SETTINGS = () => readJson(join(APP, "command-center.json")) ?? {};
// The document module, loaded only where Linear's documents are used: a forwarded command is this file's source run
// on another machine by `node --input-type=module -`, where a static import of ./docs.js would be resolved against
// that machine's folder instead of this mod's and fail before the command runs. Nothing forwarded here loads it.
const DOCS = () => import(new URL("./docs.js", import.meta.url).href);

const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: 20_000 });
  return r.status === 0 ? r.stdout.trim() : null;
};
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const writeAtomic = (f, text) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.tmp`, text); renameSync(`${f}.tmp`, f); };
const list = (dir) => { try { return readdirSync(dir); } catch { return []; } };
const mtime = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };
const newest = (files) => files.map((f) => [f, mtime(f)]).filter(([, m]) => m).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const ESC = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A command of this file on another machine, which needn't have this mod: its source goes on stdin (`node -` takes
// the arguments where a file would). hc's own failure comes as {"error": {message}} on stderr.
function elsewhere(on, cmd, arg, seconds = 60) {
  const r = spawnSync(HC, ["exec", "--on", on, "-i", "--timeout", String(seconds), "--", "node", "--input-type=module", "-", cmd, JSON.stringify(arg)],
    { input: readFileSync(process.argv[1], "utf8"), encoding: "utf8", timeout: (seconds + 15) * 1000, maxBuffer: 16 << 20 });
  let said = (r.error ? `hc: ${r.error.message}` : r.stderr ?? "").trim();
  try { said = JSON.parse(said)?.error?.message ?? said; } catch { /* the program's own words */ }
  return { code: r.error ? -1 : r.status, stdout: r.stdout ?? "", said: said.split("\n").pop() };
}

// A data command (read, context, store, activity) where `on` says, with its answer.
function at(on, cmd, arg, seconds) {
  if (!on) return DATA[cmd](arg);
  const r = elsewhere(on, cmd, arg, seconds);
  if (r.code !== 0) throw new Error(`${on}: ${r.said || `exit ${r.code}`}`);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

function firstLine(file) {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(8192);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return JSON.parse(buf.subarray(0, n).toString("utf8").split("\n")[0]);
  } catch { return null; } finally { closeSync(fd); }
}

function ensureIgnored(root) {
  let common = run("git", ["rev-parse", "--git-common-dir"], root);
  if (!common) return;
  if (!isAbsolute(common)) common = join(root, common);
  const exclude = join(common, "info", "exclude");
  const text = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  if (!text.split("\n").includes(".agents/tasks/")) {
    mkdirSync(dirname(exclude), { recursive: true });
    appendFileSync(exclude, `${text && !text.endsWith("\n") ? "\n" : ""}.agents/tasks/\n`);
  }
}

// The notes file, written with its title when there is none yet, and where a file of the same space goes instead when
// this terminal has one to carry on with: found here because the file may be on another machine.
// A terminal that has no notes file yet is offered the ones its space already has, unless another agent still works in
// one of them. Nothing is written before that is answered, so there is no empty file for a pick to be moved over. The
// file a pick names takes this terminal's name and title; one that appeared or went meanwhile is made afresh.
// A space's file kept the notes of its terminals under "## <terminal>" before each had a file of its own: this
// terminal's own section is its notes, carried into the new file as it was written and asked nothing, and that file is
// left for the terminals it still names.
function ensureNotes({ root, file, heading, terminal, prefix, legacy, pick, from, omit, github }) {
  const dir = join(root, ".agents", "tasks");
  const notes = join(dir, file);
  // The owner-qualified name can already be an old rule's file for another task: its title line says whose it is, and it
  // is left exactly as it is, with no editor opened on it.
  if (github && isFile(notes) && unmarkedKind(readFileSync(notes, "utf8"), github) === "foreign")
    return { file: notes, foreign: `The notes file ${file} was made for another task by the naming rule this change replaces: move it away to keep notes here.` };
  // The notes its space's old file kept under "## <terminal>", which are this terminal's and are asked nothing.
  const kept = terminal && legacy ? keptNotes(join(dir, legacy), terminal) : "";
  const offers = pick && !kept && terminal && !existsSync(notes)
    ? list(dir).filter((f) => f !== file && oneTerminal(prefix, f) && !(omit ?? []).includes(f) && isFile(join(dir, f)))
      .map((f) => ({ file: f, mtime: mtime(join(dir, f)) })).sort((a, b) => b.mtime - a.mtime)
    : [];
  if (offers.length) return { file: notes, offers };
  mkdirSync(dir, { recursive: true });
  ensureIgnored(root);
  // A pick is published at this terminal's own name, and only then removed from where it was: one that appeared
  // meanwhile is this terminal's notes already, and the file it picked is left as it was.
  const source = from && oneTerminal(prefix, from) ? join(dir, from) : null;
  const picked = source && isFile(source) && !existsSync(notes);
  if (picked && publish(notes, retitle(readFileSync(source, "utf8"), heading))) rmSync(source, { force: true });
  // No notes file yet: it gets its title, the space's old file's notes with it when it has them.
  if (!existsSync(notes)) publish(notes, kept ? `# ${heading}\n\n${kept}\n` : `# ${heading}\n\n`);
  // A task's file left empty is given its title, as it always has been. A terminal's is not written over at all: a file
  // another view is publishing is nobody else's to fill in, and what it ends up holding is the terminal's own notes.
  else if (!terminal && readFileSync(notes, "utf8") === "") writeFileSync(notes, `# ${heading}\n\n`);
  return { file: notes };
}

// The notes of a file this terminal has taken over: the terminal's own title over what the file held, or, for a file
// written without one, the title above its text.
const retitle = (text, heading) => (text.startsWith("# ") ? text.replace(/^# .*/, `# ${heading}`) : `# ${heading}\n\n${text}`);

// A terminal's own id, as `hc ls` gives it: "t" and a counter in base 36, so letters are part of it ("t42", "t19x").
const TERMINAL = /^t[0-9a-z]+$/;

// Whether a name in the notes folder is one terminal's own file of the space `prefix` names: "api-t42.md" is, and
// "api-server-t7.md" is another space's, whose name only starts the same.
const oneTerminal = (prefix, file) => typeof file === "string" && Boolean(prefix) && file.endsWith(".md")
  && file.startsWith(prefix) && TERMINAL.test(file.slice(prefix.length, -3));

// Whether an entry in the notes folder is a file to read or move at all: a folder named like one is neither.
const isFile = (path) => { try { return statSync(path).isFile(); } catch { return false; } };

// Publishes a file with the whole of its text at once: written aside, then linked into the name, which fails rather
// than replace it, and leaves nothing half-written there for another view to read. False when something is at the name
// already, its own text left as it was. A file system without hard links is written to directly, making its own file.
// The aside file is this call's alone: a name drawn at random and made with `wx`, so no other process sharing the
// folder (another host or container with the same pid, say) writes into it or is written into by it, and one left there
// by somebody else is neither read nor removed. Once linked, the aside name and the notes are one file until the aside
// name goes, which is this call's own entry.
function publish(file, text) {
  const aside = join(dirname(file), `.${basename(file)}.${randomBytes(8).toString("hex")}.tmp`);
  writeFileSync(aside, text, { flag: "wx" });
  try { linkSync(aside, file); return true; }
  catch (e) { if (e.code === "EEXIST") return false; return writeNew(file, text); }
  finally { rmSync(aside, { force: true }); }
}

// The file itself, written only when there is none: what another view of the panel writes for the same terminal at the
// same time is never replaced. False when it was there already.
function writeNew(file, text) {
  try { writeFileSync(file, text, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; }
}

// The notes file a document's notes are cached in, and what the last refresh or upload put there (`notesFrom`'s mark),
// read where the file is: another machine's notes are read there, as its notes file is read for an upload. `kept` is the
// notes a space's old file still holds for this terminal while it has no file of its own: a draft the cache must not hide.
function docFile({ root, file, terminal, legacy }) {
  if (!root || !file) return { text: null, cache: null, kept: "" };
  const dir = join(root, ".agents", "tasks"), path = join(dir, file), mine = isFile(path);
  return { text: mine ? readFileSync(path, "utf8") : null, cache: readJson(docMark(dir, file)),
    kept: !mine && terminal && legacy ? keptSection(join(dir, legacy), terminal) : "" };
}
const docMark = (dir, file) => join(dir, ".doc", `${file}.json`);

// The notes at a place, read strictly for the create guard: the file's text (`null` when there is none), the mark beside
// it, and the section a space's old file keeps for the terminal while the terminal has no file of its own. Absence is
// `ENOENT` and nothing else — a folder or a file that cannot be read, a path that is not a file — throws, so that a
// document is never made over notes nobody could see. A mark's absence is `null`, and one that will not parse is no mark,
// as it is to the read and the upload: the file's own title line then says whose it is, as theirs do.
function docHeld({ root, file, terminal, legacy }) {
  if (!root || !file) return { text: null, cache: null, kept: "" };
  const dir = join(root, ".agents", "tasks"), path = join(dir, file), mark = docMark(dir, file);
  let text = null, said = null;
  try { text = readFileSync(path, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  try { said = readFileSync(mark, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
  let cache = null;
  try { cache = said ? JSON.parse(said) : null; } catch { cache = null; }
  return { text, cache, kept: text === null && terminal && legacy ? keptSectionStrict(join(dir, legacy), terminal) : "" };
}

// Whether a mark is exactly the one a read or upload would write: a cache of that document, its notes as they were, and
// this notes' own. A claim's mark is no cache, nor is one from another state of the document.
const sameMark = (had, want) => Boolean(had) && !had.claim && had.id === want.id && had.text === want.text
  && had.content === want.content && String(had.updatedAt ?? "") === String(want.updatedAt ?? "")
  && String(had.lookup ?? "") === String(want.lookup ?? "");

// What an unmarked notes file says it is, where a GitHub issue's file name changed and an older rule's file can land at
// the same path: a generated title line names its identifier ("# alice/api#1: Fix it"), so a file naming another one
// belongs to that other task, and one with no such line cannot be told — it is the user's to keep or leave.
const GITHUB_ID = /^[^/\s]+\/[^/\s]+#[0-9]+$/;
const headingId = (text) => /^# (\S+): /.exec(String(text ?? "").split("\n")[0])?.[1] ?? "";
const unmarkedKind = (text, github) => {
  if (!github || text === null) return null;
  const id = headingId(text);
  if (!GITHUB_ID.test(id)) return "unknown";
  return id === github ? "own" : "foreign";
};

// Whether a cache mark's `lookup` names this task's notes: the work item's own, source-qualified identity (the panel's
// `id`), or — for a mark written before the identity was the item's — the document's place it was keyed by then. An
// issue's place is its identifier; a GitHub task's is its owner and identifier, which does not move; a Jira item's
// project and its key's prefix are two places of one ticket, so either is its own. Another task's mark names another
// identifier, so a file two tasks' names collide on is still refused. An agent's own notes have no item to fall back
// to: their place is their whole identity. files.js's notesLookupOwns is the panel's copy of this rule; the tests keep
// the two alike.
const ownsNotes = (lookup, id, doc, team) => {
  if (!lookup || !id) return true;
  if (lookup === id) return true;
  if (!doc?.notesId) return false;
  if (doc.issue) return lookup === `${team}:document:issue:${doc.issue}`;
  const drifts = doc.notesId.startsWith("jira:") || doc.notesId.startsWith("key:");
  if (!drifts) return lookup === `${team}:document:${doc.parent}/${doc.title}`;
  return lookup.startsWith(`${team}:document:`) && lookup.endsWith(`/${doc.title}`);
};

// What a document's read gives its cache, written where the file is: the notes file as it now reads (`text`, null to
// keep it as it is) and the mark beside it, the document and the notes it was last brought into step with. `expect` is
// the place the read planned against — the file, its mark, and the draft still in a space's old file while the terminal
// has none of its own — and the write is published only while all of it is still what is there. The folders, the notes
// folder's git exclude and the text written aside are all done before that check, and one publisher at a time holds the
// lock beside the cache, so the place checked is the place published: everything slow is out of the window between them.
// A cache made where no file was is linked into place, never over a file that appeared meanwhile. `ok` says whether the
// write was published at all, which is false when the place changed under the read or another publisher had it.
function docWrite({ root, file, terminal, legacy, text = null, cache = null, expect = null }) {
  if (!root || !file) return { ok: false, written: false };
  const dir = join(root, ".agents", "tasks"), mark = docMark(dir, file), path = join(dir, file);
  mkdirSync(dirname(mark), { recursive: true });
  ensureIgnored(root);
  const aside = (target, body) => {
    const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    writeFileSync(tmp, body);
    return tmp;
  };
  let asideText = null, asideMark = null;
  try {
    if (text !== null) asideText = aside(path, text);
    if (cache) asideMark = aside(mark, `${JSON.stringify(cache)}\n`);
  } catch (e) {
    for (const tmp of [asideText, asideMark]) if (tmp) rmSync(tmp, { force: true });
    throw e;
  }
  const release = lockCache(dir, file);
  if (!release) {
    for (const tmp of [asideText, asideMark]) if (tmp) rmSync(tmp, { force: true });
    return { ok: false, written: false };
  }
  try {
    const now = isFile(path) ? readFileSync(path, "utf8") : null, had = readJson(mark);
    const kept = terminal && legacy && now === null ? keptSection(join(dir, legacy), terminal) : "";
    if (expect && (now !== (expect.text ?? null) || JSON.stringify(had) !== JSON.stringify(expect.cache ?? null)
      || (expect.kept !== undefined && kept !== expect.kept))) return { ok: false, written: false };
    if (asideText) {
      if (now === null) { if (!linkNew(asideText, path)) return { ok: false, written: false }; }
      else renameSync(asideText, path);
    }
    if (asideMark) renameSync(asideMark, mark);
    return { ok: true, written: Boolean(asideText) };
  } finally {
    release();
    for (const tmp of [asideText, asideMark]) if (tmp) rmSync(tmp, { force: true });
  }
}

// The text at a name that has none: linked in, which fails rather than replace a file that appeared meanwhile, or
// written with `wx` on a filesystem without hard links. False when something is at the name already.
function linkNew(aside, file) {
  try { linkSync(aside, file); return true; }
  catch (e) {
    if (e.code === "EEXIST") return false;
    try { writeFileSync(file, readFileSync(aside, "utf8"), { flag: "wx" }); return true; }
    catch (err) { if (err.code === "EEXIST") return false; throw err; }
  }
}

// The lock a publisher holds for its check and its renames. It is held for microseconds: one held now is waited for a
// little, and one left by a process that died is taken over after a moment. null when it could not be had, which the
// read that asked takes as a place another publisher has, and reads again.
function lockCache(dir, file) {
  const lock = join(dir, ".doc", `${file}.lock`);
  for (let attempt = 0; attempt < 20; attempt++) {
    try { writeFileSync(lock, String(process.pid), { flag: "wx" }); return () => rmSync(lock, { force: true }); }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 5_000) { rmSync(lock, { force: true }); continue; } } catch { continue; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  return null;
}

// The notes file as it reads on the machine it is on, for a panel that checks a GitHub task's file before copying its
// prompt: the file is read where the notes are (`at`, through `docfile`), which is the machine the panel's own read
// came from.
async function docCheck(t) {
  console.log(JSON.stringify(at(t.on ?? null, "docfile", { root: t.root, file: t.file, terminal: t.terminal, legacy: t.legacy })));
}

// What a GitHub task's unmarked file is claimed to be (`docclaimfile` in DATA, asked with `at`): its notes, not a cache beside the document. The mark keeps the
// claim and the notes it belongs to, and is written under the publisher's lock only while the place still has no
// established mark (a claim of this task's own is kept) and the file is still there.
function docClaimFile({ root, file, id, github, expect }) {
  if (!root || !file) return { claimed: false };
  const dir = join(root, ".agents", "tasks"), mark = docMark(dir, file), path = join(dir, file);
  mkdirSync(dirname(mark), { recursive: true });
  const release = lockCache(dir, file);
  if (!release) return { claimed: false };
  try {
    // The file the panel showed, and no other: one written since is not the file the user kept, and a recognizable
    // old naming rule file for another task is never claimed, however stale the Keep that asked for it.
    const now = isFile(path) ? readFileSync(path, "utf8") : null;
    if (now === null || now !== (expect ?? null)) return { claimed: false, changed: true };
    if (unmarkedKind(now, github) === "foreign") return { claimed: false, legacy: true };
    const had = readJson(mark);
    if (had && (!had.claim || (had.lookup && id && had.lookup !== id))) return { claimed: false };
    const aside = join(dir, `.${file}.${randomBytes(6).toString("hex")}.claim`);
    writeFileSync(aside, `${JSON.stringify({ ...(id ? { lookup: id } : {}), claim: true })}\n`);
    try { renameSync(aside, mark); } finally { rmSync(aside, { force: true }); }
    return { claimed: true };
  } finally { release(); }
}

// What a space's old file kept for a terminal under "## <terminal>", before each terminal had a file of its own, exactly
// as it was written: the section's text without its heading, its blank lines and its own leading spaces included, and
// nothing when there is no such section. An upload sends this as it is, and trims only the blank lines at its ends,
// where the copy of a file's notes and a summary's text take it trimmed. It runs to the next terminal's heading rather
// than to the next heading, so a heading of the notes' own stays in them, and a heading of theirs that is spelled like a
// terminal's is the one case it reads as a terminal's. Lines end either way; a copy has LF.
function keptSection(file, terminal) {
  if (!isFile(file)) return "";
  return sectionOf(readFileSync(file, "utf8"), terminal);
}

// The same section, read strictly: no old file is `ENOENT` and nothing else, so a file that cannot be read throws rather
// than reading as a terminal with no draft in it.
function keptSectionStrict(file, terminal) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return ""; throw e; }
  return sectionOf(text, terminal);
}

// The lines a space's old file keeps under "## <terminal>", exactly as they were written.
function sectionOf(text, terminal) {
  const lines = text.split(/\r?\n/), at = lines.findIndex((l) => l.trimEnd() === `## ${terminal}`);
  if (at < 0) return "";
  const next = lines.findIndex((l, i) => i > at && l.startsWith("## ") && TERMINAL.test(l.trimEnd().slice(3)));
  return lines.slice(at + 1, next < 0 ? lines.length : next).join("\n");
}

function keptNotes(file, terminal) {
  return keptSection(file, terminal).trim();
}

// Whether a process was started in that Herdr terminal, to tell apart two agents in one folder.
function inTerminal(pid, terminal) {
  if (!pid || !terminal) return false;
  const proc = `/proc/${pid}/environ`;
  if (existsSync(proc)) { try { return readFileSync(proc, "utf8").split("\0").includes(`HC_TERMINAL_ID=${terminal}`); } catch { return false; } }
  const out = run("ps", ["-E", "-ww", "-p", String(pid), "-o", "command="]);
  return Boolean(out && new RegExp(`(?:^|\\s)HC_TERMINAL_ID=${ESC(terminal)}(?:\\s|$)`).test(out));
}

// Claude Code: ~/.claude/sessions/<pid>.json names the live session; its transcript is projects/<folder>/<id>.jsonl.
function claudeTranscript(cwd, terminal) {
  const projects = join(CLAUDE_HOME, "projects");
  const folder = (dir) => join(projects, dir.replace(/[^a-zA-Z0-9]/g, "-"));
  const sdir = join(CLAUDE_HOME, "sessions");
  const sessions = list(sdir).filter((f) => /^\d+\.json$/.test(f)).map((f) => readJson(join(sdir, f))).filter((s) => s?.sessionId);
  const live = sessions.find((s) => inTerminal(s.pid, terminal))
    ?? sessions.filter((s) => s.cwd === cwd).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (live) {
    const file = [folder(live.cwd ?? cwd), ...list(projects).map((d) => join(projects, d))]
      .map((d) => join(d, `${live.sessionId}.jsonl`)).find(existsSync);
    if (file) return file;
  }
  return newest(list(folder(cwd)).filter((f) => f.endsWith(".jsonl")).map((f) => join(folder(cwd), f)));
}

// The folder of the agent process in that terminal, where /proc shows it: the pane's folder can be a shell's.
function agentCwd(terminal, names) {
  if (!terminal || !existsSync("/proc/self/environ")) return null;
  for (const pid of list("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const argv0 = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0")[0].trim();
      if (!names.includes(argv0.split("/").pop()) || !inTerminal(pid, terminal)) continue;
      return realpathSync(`/proc/${pid}/cwd`);
    } catch { /* gone, or not ours */ }
  }
  return null;
}

// pi: sessions/<folder>/<time>_<id>.jsonl, the first line naming the folder it ran in.
function piTranscript(cwd, terminal) {
  cwd = agentCwd(terminal, ["pi"]) ?? cwd;
  const root = join(PI_HOME, "sessions");
  const latest = list(root).map((d) => newest(list(join(root, d)).filter((f) => f.endsWith(".jsonl")).map((f) => join(root, d, f)))).filter(Boolean);
  return newest(latest.filter((f) => firstLine(f)?.cwd === cwd));
}

const AGENTS = { "claude-code": ["Claude Code", claudeTranscript], claude: ["Claude Code", claudeTranscript], pi: ["pi", piTranscript] };

const stripReminders = (s) => s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
const resultText = (content) => (typeof content === "string" ? content : (content ?? []).map((x) => x.text ?? "").join("\n")).trim();

// Both formats as one list of messages: { line, role, at, parts: [{ text } | { tool, id, input } | { result, id, ok, text }] },
// `at` being when it was written (ms), and for Claude Code the folder and branch it was written in (`cwd`, `branch`).
function readTranscript(file) {
  // Whole lines only: the last piece is "" or a line still being written, left for the next run.
  const lines = readFileSync(file, "utf8").split("\n").slice(0, -1);
  const messages = [];
  lines.forEach((raw, line) => {
    if (!raw) return;
    let o;
    try { o = JSON.parse(raw); } catch { return; }
    const parts = [];
    if ((o.type === "user" || o.type === "assistant") && o.message && !o.isMeta && !o.isSidechain) {
      const content = typeof o.message.content === "string" ? [{ type: "text", text: o.message.content }] : o.message.content ?? [];
      for (const c of content) {
        if (c.type === "text") parts.push({ text: stripReminders(c.text ?? "") });
        else if (c.type === "tool_use") parts.push({ tool: c.name, id: c.id, input: c.input ?? {} });
        else if (c.type === "tool_result") parts.push({ result: true, id: c.tool_use_id, ok: !c.is_error, text: resultText(c.content) });
      }
      messages.push({ line, role: o.type, at: Date.parse(o.timestamp ?? ""), cwd: o.cwd, branch: o.gitBranch, parts });
    } else if (o.type === "message" && o.message) {
      const m = o.message;
      if (m.role === "toolResult") parts.push({ result: true, id: m.toolCallId, ok: !m.isError, text: resultText(m.content) });
      else if (m.role === "user" || m.role === "assistant") {
        for (const c of typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content ?? []) {
          if (c.type === "text") parts.push({ text: c.text ?? "" });
          else if (c.type === "toolCall") parts.push({ tool: c.name, id: c.id, input: c.arguments ?? {} });
        }
      } else return;
      messages.push({ line, role: m.role === "assistant" ? "assistant" : "user", at: Date.parse(o.timestamp ?? ""), parts });
    }
  });
  return { messages, lines: lines.length };
}

// The messages as short lines for the summarizer. Over budget: your first prompt, your latest ones (up to half), then the latest work.
function digest(messages, budget = BUDGET) {
  const out = [], edits = new Set(), plans = new Set(), tools = new Map();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.text && m.role === "user" && !p.result) out.push({ person: true, s: `PERSON: ${p.text.slice(0, 1500)}` });
      else if (p.text && !p.result) out.push({ s: `AGENT: ${p.text.slice(0, 700)}` });
      else if (p.tool) {
        const name = p.tool.toLowerCase(), i = p.input;
        tools.set(p.id, name);
        const file = i.file_path ?? i.notebook_path ?? i.path;
        if (EDIT_TOOLS.has(name) && file) edits.add(file);
        if (/\/\.claude\/plans\/|\.agents\/tasks\/.*plan/i.test(file ?? "")) plans.add(file);
        if (p.tool === "ExitPlanMode" && i.plan) out.push({ s: `PLAN: ${String(i.plan).slice(0, 1500)}` });
        const what = i.command ?? file ?? i.pattern ?? i.description ?? "";
        out.push({ s: `TOOL ${p.tool}${what ? `: ${String(what).slice(0, 160)}` : ""}` });
      } else if (p.result) {
        // A command's outcome, so passing tests and checks count as verified; and answers you gave the agent.
        const name = tools.get(p.id);
        if (name === "bash") out.push({ s: `RESULT ${p.ok ? "(ok)" : "(failed)"}: ${p.text.slice(-240)}` });
        else if (ASK_TOOLS.has(name)) out.push({ person: true, s: `PERSON ANSWERED: ${p.text.slice(0, 600)}` });
      }
    }
  }
  const keep = out.map(() => false);
  let room = budget;
  const take = (n) => { if (!keep[n] && room > 0) { keep[n] = true; room -= out[n].s.length; } };
  const first = out.findIndex((x) => x.person);
  if (first >= 0) take(first);
  for (let n = out.length - 1; n >= 0 && room > budget / 2; n--) if (out[n].person) take(n);
  for (let n = out.length - 1; n >= 0 && room > 0; n--) take(n);
  const text = out.flatMap((x, n) => keep[n] ? [x.s] : n && keep[n - 1] ? ["(…)"] : []).join("\n");
  return { text, edits: [...edits], plans: [...plans] };
}

// spawnSync's answer without blocking, so several runs can go at once.
function spawnAsync(cmd, args, { timeout, ...opts }) {
  return new Promise((resolve) => {
    let stdout = "", stderr = "", error = null, over = false;
    const end = (status) => { if (!over) { over = true; clearTimeout(timer); resolve({ status, stdout, stderr, error }); } };
    const child = spawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => { error = new Error(`no answer in ${timeout / 1000} s`); child.kill(); }, timeout);
    child.stdout.setEncoding("utf8").on("data", (d) => { stdout += d; });
    child.stderr.setEncoding("utf8").on("data", (d) => { stderr += d; });
    child.on("error", (e) => { error = e; end(null); });
    child.on("close", end);
  });
}

// One run, without tools, of the agent settings name for a job, answering in `schema`. ai: { agent: "claude" | "pi" |
// "opencode", model, effort }; nothing set is Claude Code with Haiku. Claude Code is held to the schema; pi and
// OpenCode are asked for JSON, and their answer is read for it. Resolves to { out } or { why, raw }.
async function ask(ai, prompt, schema) {
  // A transcript can hold a NUL, which no program's arguments can.
  prompt = prompt.replace(/\0/g, "");
  const agent = String(ai?.agent || "claude").toLowerCase().replace(/[^a-z]/g, ""), model = String(ai?.model ?? "").trim(), effort = String(ai?.effort ?? "").trim();
  const cwd = join(APP, "data", "cc-claude");
  mkdirSync(cwd, { recursive: true });
  const run = (cmd, args) => spawnAsync(cmd, args, { cwd, timeout: 180_000, env: process.env });
  if (agent === "claude" || agent === "claudecode") {
    // A bigger model than the default costs more for the same job.
    const r = await run(CLAUDE, ["-p", prompt, "--model", model || MODEL, ...(effort ? ["--effort", effort] : []), "--tools", "", "--output-format", "json",
      "--json-schema", schema, "--no-session-persistence", "--max-budget-usd", model && model !== MODEL ? "2" : "0.3"]);
    let reply = null;
    try { reply = JSON.parse(r.stdout); } catch { /* reported below */ }
    if (reply?.structured_output) return { out: reply.structured_output };
    return { why: (reply?.result || r.error?.message || r.stderr || "no answer").trim().split("\n")[0].slice(0, 200), raw: `${r.status}\n${r.stdout}\n${r.stderr}` };
  }
  const asked = `${prompt}\n\nAnswer with one JSON object and nothing else, matching this JSON schema:\n${schema}`;
  const args = agent === "pi" ? ["-p", "--no-session", "--no-tools", ...(model ? ["--model", model] : []), ...(effort ? ["--thinking", effort] : []), asked]
    : agent === "opencode" ? ["run", "--archived", ...(model ? ["--model", effort ? `${model}#${effort}` : model] : []), asked]
    : null;
  if (!args) return { why: `settings' ai names the agent "${ai.agent}": it can be claude, pi or opencode.`, raw: "" };
  const r = await run(agent, args);
  const text = r.stdout ?? "", from = text.indexOf("{"), to = text.lastIndexOf("}");
  try { if (from >= 0 && to > from) return { out: JSON.parse(text.slice(from, to + 1)) }; } catch { /* reported below */ }
  return { why: (r.error?.message || r.stderr || text || "no answer").trim().split("\n")[0].slice(0, 200), raw: `${r.status}\n${r.stdout}\n${r.stderr}` };
}

const SCHEMA = JSON.stringify({
  type: "object", required: ["goal", "steps", "decisions", "notDone"],
  properties: {
    goal: { type: "string" }, planFile: { type: "string" },
    steps: { type: "array", items: { type: "object", required: ["state", "text"], properties: { state: { enum: ["done", "now", "todo"] }, text: { type: "string" } } } },
    decisions: { type: "array", items: { type: "object", required: ["kind", "text"], properties: { kind: { enum: ["decision", "assumption", "you_said"] }, text: { type: "string" } } } },
    notDone: { type: "array", items: { type: "string" } },
  },
});

// One agent's transcript as the summarizer takes it, from where `since` (that agent's last summary: { transcript,
// cursor }) left it; a new session starts from its beginning.
function read({ agent, cwd, terminal, since }) {
  const [name, find] = AGENTS[agent] ?? [];
  if (!find) throw new Error(`${agent ? `${agent}'s` : "this agent's"} transcript can't be read yet: Claude Code and pi only.`);
  const transcript = find(cwd, terminal);
  if (!transcript) throw new Error(`no ${name} transcript found for ${cwd}.`);
  const { messages, lines } = readTranscript(transcript);
  const from = since?.transcript === transcript && since.cursor <= lines ? since.cursor : 0;
  return { name, transcript, lines, from, ...digest(messages.filter((m) => m.line >= from)) };
}

// What a summary is written over, where the notes are: the last one, and the developer's notes for the task. A
// terminal that has no notes file of its own yet keeps them where its space's old one kept them, which is what is read.
// Notes kept in a Linear document are no file of this computer's: their text comes in with the ask (`text`, as the
// panel read it), and only the summary is read here.
function context({ root, key, file, terminal, legacy, github, text }) {
  // An agent outside a git repo has no summary kept anywhere: only the notes it was asked to summarize, if any.
  if (!root) return { prev: null, notes: String(text ?? "").slice(0, 4000), notesFile: null };
  const dir = join(root, ".agents", "tasks");
  let notes = "", notesFile = join(dir, file);
  if (typeof text === "string") notes = text;
  else if (existsSync(notesFile)) {
    const held = readFileSync(notesFile, "utf8");
    // The owner-qualified path can hold the old naming rule's file for another task: it is no notes of this task's to
    // summarize, and there is no file for a summary to point at.
    if (unmarkedKind(held, github) === "foreign") notesFile = null;
    else notes = held;
  } else if (terminal && legacy) notes = keptNotes(join(dir, legacy), terminal);
  return { prev: readJson(join(dir, ".summary", `${key}.json`)), notes: notes.slice(0, 4000), notesFile };
}

// The summary, or what the failed run answered, beside the notes.
function store({ root, key, summary, error }) {
  ensureIgnored(root);
  const dir = join(root, ".agents", "tasks", ".summary");
  if (summary) writeAtomic(join(dir, `${key}.json`), JSON.stringify(summary, null, 2));
  else writeAtomic(join(dir, `${key}.error`), error ?? "");
  return { stored: true };
}

// Every transcript on this computer with work in the window, each cut into pieces: runs of lines in one folder on one
// branch. A piece has the minutes something was written in it (`at`), the minutes you wrote in it (`person`: your
// prompts and answers) and a digest of what was said. pi writes no branch on its lines: its piece takes the branch its
// folder is on now. Then your commits in the window, in each repo those folders are in, with the ref that reached them.
const minutes = (times) => [...new Set(times.filter(Number.isFinite).map((ms) => ms - (ms % 60_000)))];
const PIECE_BUDGET = 6000;

function activity({ since, until = Date.now() }) {
  const files = [];
  const scan = (root, agent) => {
    for (const d of list(root)) for (const f of list(join(root, d))) if (f.endsWith(".jsonl")) files.push([agent, join(root, d, f)]);
  };
  scan(join(CLAUDE_HOME, "projects"), "Claude Code");
  scan(join(PI_HOME, "sessions"), "pi");
  const branchOf = new Map();
  const current = (cwd) => {
    if (!branchOf.has(cwd)) branchOf.set(cwd, run("git", ["-C", cwd, "branch", "--show-current"]) ?? "");
    return branchOf.get(cwd);
  };
  const sessions = [];
  for (const [agent, file] of files) {
    if (mtime(file) < since) continue;
    let messages;
    try { ({ messages } = readTranscript(file)); } catch { continue; }
    const inWindow = messages.filter((m) => m.at >= since && m.at <= until);
    if (!inWindow.length) continue;
    // An agent that steps into a subfolder is still at work in the folder it started in.
    const folder = (agent === "pi" ? firstLine(file)?.cwd : messages.find((m) => m.cwd)?.cwd) ?? "";
    const runs = [];
    for (const m of inWindow) {
      const cwd = folder && (m.cwd ?? folder).startsWith(folder) ? folder : m.cwd ?? folder;
      const named = agent === "pi" ? current(cwd) : m.branch ?? "", branch = named === "HEAD" ? "" : named;
      const last = runs[runs.length - 1];
      if (last && last.cwd === cwd && last.branch === branch) last.messages.push(m);
      else runs.push({ cwd, branch, messages: [m] });
    }
    sessions.push({ agent, file, pieces: runs.map(({ cwd, branch, messages: ms }) => {
      const { text, edits } = digest(ms, PIECE_BUDGET);
      const person = ms.filter((m) => m.role === "user" && m.parts.some((p) => p.text && !p.result));
      return { cwd, branch, at: minutes(ms.map((m) => m.at)), person: minutes(person.map((m) => m.at)), text, edits: edits.slice(0, 20) };
    }) });
  }
  // Worktrees of one repo share its commits: each repo is read once, from the first of its checkouts.
  const repos = new Map();
  for (const s of sessions) for (const p of s.pieces) {
    if (!p.cwd) continue;
    const [top, common] = (run("git", ["-C", p.cwd, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"]) ?? "").split("\n");
    if (top && common && !repos.has(common)) repos.set(common, top);
  }
  const commits = [];
  for (const [common, top] of repos) {
    const email = run("git", ["-C", top, "config", "user.email"]);
    if (!email) continue;
    const log = run("git", ["-C", top, "log", "--all", "--source", "-F", `--author=${email}`, `--since=${new Date(since).toISOString()}`,
      `--until=${new Date(until).toISOString()}`, "--format=%H%x09%at%x09%S%x09%s"]);
    for (const line of (log ?? "").split("\n").filter(Boolean)) {
      const [hash, seconds, ref, ...subject] = line.split("\t");
      commits.push({ cwd: top, repo: common.replace(/\/\.git$/, "").split("/").pop(), hash: hash.slice(0, 10), at: Number(seconds) * 1000, ref: ref.replace(/^refs\/(heads|remotes\/[^/]+)\//, ""), subject: subject.join("\t") });
    }
  }
  return { sessions, commits };
}

const DATA = { read, context, store, activity, docfile: docFile, docheld: docHeld, docwrite: docWrite, docclaimfile: docClaimFile };

const brief = (s) => (s ? JSON.stringify({ goal: s.goal, planFile: s.planFile, steps: s.steps, decisions: s.decisions, notDone: s.notDone }) : "(none)");
const who = (w) => `"${w.label}"${w.branch ? ` on ${w.branch}` : ""}`;

// One agent's own summary, updated with its work since `prev` (that agent's last one).
function partPrompt(t, notes, prev, w, several) {
  return [
    `You keep a short summary of an AI coding agent's work${several ? ` (the agent ${who(w)}, one of several on this task)` : ""}, for the developer who reviews it.`,
    prev ? "Update the previous summary with the agent's work since then. Return the whole summary:" : "Summarize the agent's work so far:",
    "- goal: one or two sentences.",
    "- steps: the plan, at most 7, each done, now or todo.",
    "- decisions: at most 8. kind decision = a choice the agent made; assumption = something it assumed without confirmation, worded so a reviewer knows what to check; you_said = the developer's own instruction or answer, briefly quoted.",
    "- notDone: at most 5: skipped tests, TODOs, open questions, risks.",
    "- planFile: the plan file's path if one was written, else empty.",
    "Plain words, each item under 140 characters. Where the developer's notes say what the task is, follow them. Never invent.",
    `\nTask: ${t.title}`,
    `\nPrevious summary:\n${brief(prev)}`,
    `\nDeveloper's notes:\n${notes || "(none)"}`,
    `\nFiles edited: ${w.edits.slice(0, 30).join(", ") || "none"}`,
    `\nPlan files written: ${w.plans.join(", ") || "none"}`,
    `\n${w.name} transcript${w.from ? " since the last summary" : ""}:\n${w.text}`,
  ].join("\n");
}

// The task's summary from its agents' own.
function compilePrompt(t, notes, parts) {
  return [
    "Several AI coding agents worked on one task. Combine the summaries of their work below into one summary of the task, for the developer who reviews it.",
    "- goal: the task's goal, one or two sentences.",
    "- steps: one plan for the task, at most 7, each done, now or todo. Merge steps that are the same.",
    "- decisions: at most 8, those that matter most for a review, keeping the developer's own (you_said). Same kinds as in the summaries.",
    "- notDone: at most 5, including where the agents' work overlaps or conflicts.",
    "- planFile: a plan file's path if a summary gives one, else empty.",
    "Plain words, each item under 140 characters. Say which agent did what, by its name, where it matters. Use only what the summaries say.",
    `\nTask: ${t.title}`,
    `\nDeveloper's notes:\n${notes || "(none)"}`,
    ...parts.map((p) => `\nAgent ${who(p)} (${p.name}):\n${brief(p)}`),
  ].join("\n");
}

// Each chosen agent's own summary brought up to date (all at once, each transcript read where its agent runs and
// from where that agent's last one stopped), then with several, one run that compiles them into the task's. They
// are kept with it as `parts`, by agent address, so the next run reads each agent from there; a new session in the
// same terminal adds to its agent's. An agent that can't be read, or whose run fails, keeps its last summary and is
// named; with none left, nothing changes.
async function summarize(t) {
  const n = t.notes;
  const lock = join(APP, "data", "cc-tasks", `${createHash("sha1").update(`${n.on ?? ""}:${n.root}:${n.key}`).digest("hex").slice(0, 16)}.lock`);
  if (existsSync(lock) && Date.now() - mtime(lock) < 10 * 60_000) throw new Error("A summary of this task is already being written.");
  writeAtomic(lock, String(process.pid));
  try {
    // The notes as they are now, read here where the key is; the summary itself is kept where the repo is.
    const text = n.doc ? await documentsText(n.doc) : undefined;
    const { prev, notes, notesFile } = at(n.on, "context", text === undefined ? n : { ...n, text });
    const parts = Object.fromEntries(Object.entries(prev?.parts ?? {}).filter(([key]) => (t.present ?? []).includes(key)));
    const done = [], missed = [];
    for (const a of t.agents) {
      try { done.push({ ...a, ...at(a.on, "read", { ...a, since: parts[a.key] && { transcript: parts[a.key].transcript, cursor: parts[a.key].cursor } }) }); } catch (e) { missed.push(`${a.label}: ${e.message}`); }
    }
    if (!done.length) throw new Error(missed.join("; ") || "No agent to summarize.");
    const fresh = done.filter((w) => w.text);
    if (!fresh.length) {
      if (prev) { console.log(missed.length ? `Nothing new. Left out ${missed.join("; ")}` : "Nothing new since the last summary."); return; }
      throw new Error("The transcripts have nothing to summarize yet.");
    }
    const several = done.length > 1;
    const answers = await Promise.all(fresh.map((w) => ask(t.ai, partPrompt(t, notes, parts[w.key], w, several), SCHEMA)));
    const failed = [];
    fresh.forEach((w, i) => {
      const { out, why, raw } = answers[i];
      if (out?.goal) parts[w.key] = { ...out, label: w.label, name: w.name, branch: w.branch, transcript: w.transcript, cursor: w.lines };
      else { failed.push({ why, raw }); missed.push(`${w.label}: its summary run failed: ${why ?? "the answer had no goal"}`); }
    });
    const fail = (what, { why, raw }) => {
      at(n.on, "store", { root: n.root, key: n.key, error: (raw ?? "").slice(-8000) });
      throw new Error(`${what}: ${why ?? "the answer had no goal"}`);
    };
    if (failed.length === fresh.length) fail("The summary run failed", failed[0]);
    const now = done.filter((w) => parts[w.key]);
    let s = parts[now[0].key];
    if (now.length > 1) {
      const compiled = await ask(t.ai, compilePrompt(t, notes, now.map((w) => parts[w.key])), SCHEMA);
      if (!compiled.out?.goal) fail("Compiling the agents' summaries failed", compiled);
      s = compiled.out;
    }
    at(n.on, "store", { root: n.root, key: n.key, summary: { goal: s.goal, planFile: s.planFile, steps: s.steps, decisions: s.decisions, notDone: s.notDone,
      title: t.title, notes: notesFile, branch: t.branch, agents: now.map((w) => ({ label: w.label, name: w.name })), parts,
      runs: (prev?.runs ?? 0) + 1, updatedAt: Date.now() } });
    if (missed.length) console.log(`Left out ${missed.join("; ")}`);
  } finally {
    rmSync(lock, { force: true });
  }
}

const TICKET = JSON.stringify({
  type: "object", required: ["title", "description"],
  properties: { title: { type: "string" }, description: { type: "string" } },
});

// A ticket for work that has none, drafted from the agent's transcript (and the task's summary, when there is one).
// Nothing is written or sent anywhere: the Create ticket dialog shows the draft for you to change.
async function draft(t) {
  const work = at(t.on, "read", t);
  if (!work.text) throw new Error(`The ${work.name} transcript has nothing to go by yet.`);
  const summary = t.notes ? at(t.notes.on, "context", t.notes).prev : null;
  const prompt = [
    "Write a ticket for work a developer is doing with an AI coding agent, from the agent's transcript. A product manager will read it.",
    "- title: one line of at most 80 characters that says the outcome. No ticket key, no trailing period.",
    "- description: Markdown with exactly these sections, each a '## ' heading:",
    "  '## Why it matters': who is affected and how, and why now. Two to four sentences.",
    "  '## What changes': the approach, as three to six bullets.",
    "  '## Done when': criteria someone can test, as bullets.",
    "Plain words, no jargon the transcript doesn't use. Say only what the transcript supports; leave out what it doesn't tell you rather than guess.",
    `\nWhat the session is called: ${t.title || "(nothing)"}`,
    `\nSummary kept of the work:\n${summary ? JSON.stringify({ goal: summary.goal, steps: summary.steps, decisions: summary.decisions, notDone: summary.notDone }) : "(none)"}`,
    `\nFiles edited: ${work.edits.slice(0, 30).join(", ") || "none"}`,
    `\n${work.name} transcript:\n${work.text}`,
  ].join("\n");
  const { out, why } = await ask(t.ai, prompt, TICKET);
  if (!out?.title) throw new Error(`The draft run failed: ${why ?? "the answer had no title"}`);
  console.log(JSON.stringify({ title: String(out.title).trim(), description: String(out.description ?? "").trim() }));
}

// An agent's first message, written from the issue it is started on (its description and comments, as Start read
// them) rather than the issue pasted as it is.
async function firstPrompt(t) {
  const prompt = [
    "Write the first message for an AI coding agent that is about to work on the issue below, in the developer's checkout of the code.",
    "Say what to achieve and why, what is already known or decided, the constraints, how to tell it is done, and anything it should ask or find out before changing code.",
    "Keep every fact the issue gives (names, numbers, links, quoted text); don't add any it doesn't. Plain Markdown, no greeting, at most 400 words.",
    `\nIssue: ${t.title}\n\n${String(t.issue ?? "").slice(0, 40_000)}`,
  ].join("\n");
  const { out, why } = await ask(t.ai, prompt, JSON.stringify({ type: "object", required: ["prompt"], properties: { prompt: { type: "string" } } }));
  if (!out?.prompt) throw new Error(`The prompt run failed: ${why ?? "the answer had no prompt"}`);
  console.log(JSON.stringify({ prompt: String(out.prompt).trim() }));
}

// A branch name for the task, from its title, for the field Start shows while the rest is read: the key as a branch
// carries it, then a few words of the title, in the shape the repo's branches have.
const BRANCH = JSON.stringify({ type: "object", required: ["branch"], properties: { branch: { type: "string" } } });

async function branch(t) {
  const prompt = [
    "Write the name of the git branch a developer starts work on, from the task below.",
    `Start with the ticket key exactly as it is here: ${t.key}`,
    "Then a few words from the title, in lower case, one dash between them.",
    "Leave out the little words (a, an, the, and, or) and all punctuation. At most 48 characters.",
    "No prefix like feature/ or the developer's name.",
    `\nKey: ${t.key}\nTitle: ${String(t.title ?? "")}`,
  ].join("\n");
  const { out, why } = await ask(t.ai, prompt, BRANCH);
  if (!out?.branch) throw new Error(`The branch run failed: ${why ?? "the answer had no branch"}`);
  console.log(JSON.stringify({ branch: String(out.branch).trim() }));
}

const STANDUP = JSON.stringify({
  type: "object", required: ["done", "next", "blockers"],
  properties: {
    done: { type: "array", items: { type: "string" } },
    next: { type: "array", items: { type: "string" } },
    blockers: { type: "array", items: { type: "string" } },
  },
});
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const day = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const STANDUP_TEXT = 40_000;

// One task's part of the standup, from its transcripts, commits and the stages you moved it to; `row` is null-keyed for
// the agents' work on no ticket.
function standupPrompt(t, row, fmt) {
  const pieces = row.pieces.filter((p) => p.text), share = Math.floor(STANDUP_TEXT / Math.max(1, pieces.length));
  const moves = (t.stages ?? []).filter((s) => s.key === row.key).map((s) => `${clock(s.at)} moved to ${s.name}`);
  return [
    `You write one developer's standup from what they and their AI coding agents did ${row.key ? "on one ticket" : "outside any ticket"} in the last ${Math.round((t.until - t.since) / 3_600_000)} hours.`,
    "- done: what was achieved, at most 5 items, outcome first (shipped, merged, fixed, decided, reviewed), not the steps taken to get there.",
    "- next: what is left to do next, at most 3 items.",
    "- blockers: what waits on someone or something else, at most 2; empty when nothing does.",
    `Plain words, each item under 120 characters${row.key ? ", without the ticket key" : ", each saying which repo or folder it was in"}. Say only what the material below supports; never invent.`,
    row.key ? `\nTicket: ${row.key} ${row.title}${row.state ? ` (${row.state})` : ""}` : "\nWork on no ticket.",
    `\nTime active: ${fmt(Math.round(row.activeMs / 1000))}, of it with the developer at the keyboard: ${fmt(Math.round(row.youMs / 1000))}`,
    `\nMoved in the sidebar: ${moves.join("; ") || "nothing"}`,
    `\nCommits: ${row.commits.map((c) => `${clock(c.at)} ${c.repo} ${c.subject}`).join("; ") || "none"}`,
    "\nTranscripts, in order:",
    ...pieces.map((p) => `\n${p.agent}${p.machine ? ` on ${p.machine}` : ""} in ${p.cwd}${p.branch ? ` on ${p.branch}` : ""}, ${clock(p.spans[0][0])}–${clock(p.spans[p.spans.length - 1][1])}`
      + `${p.edits.length ? `, files edited: ${p.edits.map((f) => f.split("/").pop()).join(", ")}` : ""}:\n${p.text.length > share ? `(…)\n${p.text.slice(-share)}` : p.text}`),
  ].join("\n");
}

// What you and your agents did between `since` and `until`, on this computer and each machine in `machines`: each
// task's time spent and its part of the standup (one run per task, four at a time, by settings' ai.standup), written to
// <app home>/data/cc-standup/last.json and a copy by day, for the Standup dialog to read. t: { since, until, machines:
// [null | name], tasks: [{ key, title, item }], links, homes, slugs, prefixes, stages: [{ key, name, at }], gapMinutes, padMinutes,
// filter: { include, exclude }, prs: [{ number, repo, url }] (to link the PRs it names), ai }.
async function standup(t) {
  const { rows, standupMarkdown, formatDuration } = await import(new URL("./standup.js", import.meta.url));
  const dir = join(APP, "data", "cc-standup"), lock = join(dir, ".lock");
  if (existsSync(lock) && Date.now() - mtime(lock) < 10 * 60_000) throw new Error("A standup is already being written.");
  writeAtomic(lock, String(process.pid));
  try {
    const hosts = [], missed = [];
    for (const on of t.machines ?? [null]) {
      try { hosts.push({ machine: on, ...at(on, "activity", { since: t.since, until: t.until }, 120) }); } catch (e) { missed.push(`${on ?? "this computer"}: ${e.message}`); }
    }
    const made = rows(hosts, { tasks: t.tasks ?? [], links: t.links ?? {}, homes: t.homes ?? {}, prefixes: t.prefixes ?? {}, slugs: t.slugs ?? {}, filter: t.filter ?? {},
      since: t.since, until: t.until, gapMinutes: t.gapMinutes ?? 15, padMinutes: t.padMinutes ?? 5 });
    const all = [...made.rows, ...(made.other ? [made.other] : [])];
    let next = 0;
    const work = async () => {
      while (next < all.length) {
        const row = all[next++];
        if (!row.pieces.some((p) => p.text) && !row.commits.length) continue;
        const { out, why } = await ask(t.ai, standupPrompt(t, row, formatDuration), STANDUP).catch((e) => ({ why: e.message }));
        if (out) Object.assign(row, { done: out.done ?? [], next: out.next ?? [], blockers: out.blockers ?? [] });
        else { row.error = why ?? "no answer"; missed.push(`${row.key || "Other"}: ${row.error}`); }
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    const slim = (row) => row && { ...row, pieces: row.pieces.map(({ text, edits, ...p }) => p) };
    const result = { since: t.since, until: t.until, madeAt: Date.now(), rows: made.rows.map(slim), other: slim(made.other), wallMs: made.wallMs,
      jiraProjects: Object.keys(t.prefixes ?? {}).filter((key) => t.prefixes[key] === "jira"),
      markdown: standupMarkdown(made.rows, made.other, t.prs ?? []), prs: t.prs ?? [], missed };
    const text = JSON.stringify(result, null, 2);
    writeAtomic(join(dir, "last.json"), text);
    writeAtomic(join(dir, `${day(t.until)}.json`), text);
    console.log(missed.length ? `Written, leaving out ${missed.join("; ")}` : "Standup written.");
  } finally {
    rmSync(lock, { force: true });
  }
}

function clear(t) {
  if (!t.root) return console.log("Nothing to clear.");
  const dir = join(t.root, ".agents", "tasks", ".summary");
  for (const f of [`${t.key}.json`, `${t.key}.error`]) rmSync(join(dir, f), { force: true });
  console.log("Summary cleared.");
}

// Linear's documents, with the setting that keeps the notes in them checked: what is wrong with it is said here, where
// the notes would be, rather than a pair of wrong documents made.
async function documentsHere() {
  const docs = await DOCS();
  const linear = docs.documentsSetting(SETTINGS());
  if (!linear.on) throw new Error("Notes are files: notes.documents is off in command-center.json.");
  if (linear.problem) throw new Error(linear.problem);
  return { ...linear, ...docs };
}

// What a document's create is refused with when the notes it would be made empty for are here already: they go into the
// document with Upload, which makes it holding them.
const HELD_NOTES = "These notes are in a file here and have not been sent to Linear: Upload makes the document with them.";

// Whether a task's notes hold anything to send into a document, read at the place the panel names for them — its file, or
// the section a space's old file keeps for the terminal — now, so that a file written since the panel's own read counts
// too, and strictly, so that a place that cannot be read is no place with nothing in it (`docheld`). False where the
// panel named no place: a task in no repo keeps no file to send. A file at that path that is not this task's is no draft
// of its either, and is left untouched: one whose mark names other notes, and an unmarked one whose title line names
// another task or none that can be told, are the files `docread` and `docupload` leave alone.
function heldNotes(linear, t) {
  if (!t.root || !t.file) return false;
  const local = at(t.on ?? null, "docheld", { root: t.root, file: t.file, terminal: t.terminal, legacy: t.legacy });
  const mark = local?.cache ?? null;
  if (mark?.lookup && t.id && !ownsNotes(mark.lookup, t.id, t.doc, linear.team)) return false;
  const kind = mark ? null : unmarkedKind(local?.text ?? null, t.github);
  if (kind === "foreign" || kind === "unknown") return false;
  return Boolean(linear.uploadBody(local?.text ?? local?.kept ?? "", { title: local?.text !== null }));
}

// The notes a task keeps in a Linear document, as they are: read when they are used, so that a summary is written over
// the notes as they stand, not over what the panel last showed. A task with no document yet simply has no notes, which
// is a summary of the work without them; what Linear or the setting gets wrong is thrown, and stops the summary.
async function documentsText(doc) {
  const linear = await documentsHere();
  const found = await linear.readNotes(linear.apiKey, { doc, team: linear.team });
  return found?.content ?? "";
}

// The panel's notes, in the file a task's notes have always been, or in Linear's document when settings keep them
// there: the document the task's own notes are in, and, for an agent on no task with none of its own yet, the
// documents of its space to carry on with, which it picks one of. A create names the team it was asked for: one whose
// team has changed since — a picker may wait any length of time — is refused here, before anything is made, rather
// than making the document in another team than the one the row will keep its address under.
// `existing` asks only for a document that is there already; `root`, `file`, `terminal`, `legacy`, `github`, `id` and
// `on` say where the notes are and whose they are, and no document is made empty under notes those hold: what is found is
// opened, and what is not is said.
async function notes(t) {
  if (!t.doc) return console.log(JSON.stringify(ensureNotes(t)));
  const linear = await documentsHere();
  if (t.team && t.team !== linear.team)
    throw new Error(`The notes' document was asked for in the team "${t.team}", and notes.documents.team names "${linear.team}" now: ask again to make it there.`);
  // The document is looked for before the notes are read: one that is there is opened, and opening it is no business of
  // the machine the notes are on, which may be slow or away — nor of a document being made, so only a create reads them.
  const found = await linear.readNotes(linear.apiKey, { doc: t.doc, team: linear.team });
  if (found) {
    const { id, title, url } = found;
    return console.log(JSON.stringify({ doc: { id, title, url } }));
  }
  if (t.existing) return console.log(JSON.stringify({ missing: true }));
  // A document that is not there is not made under notes this task already holds: they go into one with Upload. Their
  // place cannot be read — another machine away, a folder that will not answer — makes nothing either, so that notes
  // that were never seen are not left outside a document made for them.
  let held;
  try { held = heldNotes(linear, t); } catch (e) { throw new Error(`The notes could not be read, so no document was made: ${e?.message ?? e}`); }
  if (held && !t.from) return console.log(JSON.stringify({ missing: true, text: HELD_NOTES }));
  const made = await linear.ensureNotes(linear.apiKey, { doc: t.doc, team: linear.team, pick: Boolean(t.pick), from: t.from ?? null,
    fromTitle: t.fromTitle ?? null, omit: t.omit ?? [] });
  if (made.offers) return console.log(JSON.stringify({ offers: made.offers }));
  const { id, title, url } = made.document;
  console.log(JSON.stringify({ doc: { id, title, url } }));
}

// The notes as Linear has them, for the panel to show, and the notes' cache file brought up to date: the file is the
// notes, read from disk first by the panel, and refreshed from the document here while it is still what the last refresh
// put there (`notesFrom`). The document is read first and the file after it, so a save made while Linear is answering is
// what the file is compared as, and `docwrite` publishes only over the file and mark this read saw. The answer's `text`
// is what the section shows — the file's notes while they are the user's, the document's when the file was refreshed —
// and a file and document that both changed since they last matched is a `conflict`, the file left as the user wrote it.
// `unsent` is whether the file holds notes the document does not, which Upload is not offered for once the document
// exists: what the section says of such a file, and nothing of a file that is the document's own cache. Nothing is made
// here but the cache; a cache that cannot be written is `cacheError`, with the notes still returned, since an unwritable
// checkout is no reason to hide Linear's own notes.
async function docRead(t) {
  const linear = await documentsHere();
  const found = await linear.readNotes(linear.apiKey, { doc: t.doc, team: linear.team });
  const read = found ? { id: found.id, content: found.content ?? "", updatedAt: found.updatedAt } : null;
  const doc = found ? { id: found.id, title: found.title, url: found.url } : null;
  if (!t.root || !t.file) {
    console.log(JSON.stringify({ doc, text: found ? found.content ?? "" : null, conflict: false, gone: false, missing: !found, wrote: false, cacheError: null, unsent: false }));
    return;
  }
  const where = { root: t.root, file: t.file, terminal: t.terminal, legacy: t.legacy };
  const mark = (adopt) => (adopt && t.id ? { ...adopt, lookup: t.id } : adopt);
  // The user's word that an unmarked file is this task's own: a mark that records nothing else, so the file reads as
  // the notes it is, never as a copy of the document.
  const claimed = (cache) => Boolean(cache?.claim && (!cache.lookup || !t.id || cache.lookup === t.id));
  const noFile = () => ({ text: found ? linear.cachedNotes(t.heading ?? "", found.content ?? "") : null, write: null, adopt: null,
    conflict: false, gone: false, missing: !found, unsent: false });
  const planOver = (place) => {
    // A mark generated for other notes — a file carried over by the accepted name collision, or a notes identity
    // changed under it — stays where it is: this read shows this task's notes without a file, and nothing of it is a
    // draft of this task's: `foreign`, so that no Upload or word of notes still to send is said of it. A mark that
    // names this work item under another place — the item was listed when the notes were cached, and is not now — is
    // this task's, and is read.
    if (place.cache?.lookup && t.id && !ownsNotes(place.cache.lookup, t.id, t.doc, linear.team)) return { ...noFile(), foreign: true };
    // An unmarked file at a GitHub issue's path can be a file the naming rule this change replaces made for another
    // task: its title line says whose it is, and one that says nothing is not guessed at.
    const kind = place.cache ? null : unmarkedKind(place.text, t.github);
    if (kind === "foreign" || kind === "unknown")
      return { ...noFile(), legacy: kind === "foreign", unknown: kind === "unknown" };
    const plan = linear.notesFrom({ heading: t.heading ?? "", file: place.text, cache: claimed(place.cache) ? null : place.cache, read });
    // A mark written before the notes were keyed by the work item is brought to that identity — a claim stays a claim —
    // so that every agent of the task writes and reads the same one from here on.
    if (place.cache && place.cache.lookup && place.cache.lookup !== t.id && !plan.adopt) plan.adopt = { ...place.cache, lookup: t.id };
    // A terminal's own notes still in its space's old file are its draft: no cache file is made over them while the
    // document does not have them — the section shows them as they are, since a document that exists offers no Upload to
    // send them with — and once the document ends with them, the file the panel reads is made from the document and
    // marked as its cache, the migration an upload used to do.
    if (!place.text && place.kept.trim()) {
      const want = linear.uploadBody(place.kept, { title: false });
      return !want || (found && linear.alreadyUploaded(found.content, want)) ? plan
        : { ...plan, text: linear.cachedNotes(t.heading ?? "", want), write: null, adopt: null };
    }
    return plan;
  };
  let local, plan = null, cacheError = null, wrote = false;
  try { local = at(t.on ?? null, "docfile", where); } catch (e) { cacheError = String(e?.message ?? e); }
  if (!local) {
    console.log(JSON.stringify({ doc, text: found ? found.content ?? "" : null, conflict: false, gone: false, missing: !found, wrote: false, cacheError, unsent: false }));
    return;
  }
  for (let attempt = 0; ; attempt++) {
    plan = planOver(local);
    if (plan.write === null && !plan.adopt) break;
    if (attempt === 3) break;
    let said;
    try { said = at(t.on ?? null, "docwrite", { ...where, text: plan.write, cache: mark(plan.adopt), expect: { text: local.text, cache: local.cache, kept: local.kept } }); }
    catch (e) { cacheError = String(e?.message ?? e); break; }
    if (said?.ok) { wrote = plan.write !== null; break; }
    // The file or its mark changed while the document was being read: plan again over what is there now.
    try { local = at(t.on ?? null, "docfile", where); } catch (e) { cacheError = String(e?.message ?? e); break; }
  }
  console.log(JSON.stringify({ doc, text: plan ? plan.text : found ? found.content ?? "" : null, conflict: Boolean(plan?.conflict),
    gone: Boolean(plan?.gone), missing: plan ? plan.missing : !found, wrote, cacheError,
    legacy: Boolean(plan?.legacy), unknown: Boolean(plan?.unknown), foreign: Boolean(plan?.foreign), cacheText: local?.text ?? null,
    unsent: unsentNotes(local, plan, wrote, found, linear) }));
}

// Whether the file or the draft in a space's old file holds notes the document does not: the text an upload would send,
// not already at the end of the document. What this read left there is what counts — a refresh wrote the document's own
// notes over it — and a file the read would not use at all (another naming rule's, one that cannot be told, or another
// notes' cache) is no notes of this task's to send.
function unsentNotes(local, plan, wrote, found, linear) {
  if (plan?.legacy || plan?.unknown || plan?.foreign) return false;
  const held = wrote ? plan?.text ?? "" : local?.text ?? local?.kept ?? "";
  const whole = wrote ? true : local?.text !== null && local?.text !== undefined;
  const body = linear.uploadBody(held, { title: whole });
  return Boolean(body) && !(found && linear.alreadyUploaded(found.content, body));
}

// The Notes section's Upload: the local notes file's text written into the task's document, appended to what the document
// holds and into a new one when Linear has none. The file is read where it is — here, or on the machine the notes are on
// (`at`), as a summary's notes are — so its text never rides on a command line, and the document is read by `uploadNotes`
// right before it is written. One snapshot of the file, its mark and the draft in a space's old file is both what is
// sent and what the cache is later published against: a save made since keeps the newer text where it is, unmarked. The
// team is the one the action was drawn under: one changed since is refused, before anything is written, rather than
// appended in a team the click was not about. A file that is the cache of other notes, or still exactly the cache of
// its own document, is not notes the user wrote: nothing is sent from it.
async function docUpload(t) {
  const linear = await documentsHere();
  if (t.team && t.team !== linear.team)
    throw new Error(`The notes' document was asked for in the team "${t.team}", and notes.documents.team names "${linear.team}" now: ask again to upload it there.`);
  const where = { root: t.root, file: t.file, terminal: t.terminal, legacy: t.legacy };
  const local = t.root && t.file ? at(t.on ?? null, "docfile", where) : null;
  const text = local ? local.text ?? local.kept : "", title = local ? local.text !== null : true;
  const stored = local?.cache ?? null;
  // Two tasks whose notes files share a name: a cache that names other notes is not this task's Upload source, and
  // sending it would put another document's notes into this one.
  if (stored?.lookup && t.id && !ownsNotes(stored.lookup, t.id, t.doc, linear.team)) {
    console.log(JSON.stringify({ doc: null, added: false, why: "foreign", cached: false }));
    return;
  }
  // An unmarked file at a GitHub issue's path may be one the naming rule this change replaces made for another task:
  // its title line says whose it is, and one that says nothing is not sent until the user keeps it.
  const claimed = Boolean(stored?.claim && (!stored.lookup || !t.id || stored.lookup === t.id));
  const kind = stored ? null : unmarkedKind(local?.text ?? null, t.github);
  if (kind === "foreign" || kind === "unknown") {
    console.log(JSON.stringify({ doc: null, added: false, why: kind === "foreign" ? "legacy" : "unknown", cached: false }));
    return;
  }
  const cache = claimed ? null : stored;
  // Untouched since the document's cache was written, the file holds no notes of the user's: Linear's own notes are no
  // upload, and a document that changed under the cache is the next read's to refresh.
  const synced = Boolean(cache && local.text === cache.text);
  const made = await linear.uploadNotes(linear.apiKey, { doc: t.doc, text, title, team: linear.team, synced });
  // The document holds the whole of the notes now. The file is brought up to it — a draft in a space's old file is
  // carried into a file of its own — and marked as the document's cache, but published only over the snapshot it was
  // sent from: a file or draft written in since stays the user's, and is not marked as sent. `cached` says whether that
  // publication happened, which is no part of what Linear wrote: a rejected check, a held lock or a file system that
  // would not take the write leaves the newer notes where they are, and the answer says the two apart so that nothing
  // says the file is the document's cache when it is not.
  let cached = false;
  if (made.document && t.root && t.file) {
    const full = linear.cachedNotes(t.heading ?? "", made.document.content ?? "");
    const next = linear.cacheMark(made.document, full), wanted = t.id ? { ...next, lookup: t.id } : next;
    // The file is the document's cache only when the mark beside it is the one this upload would write: a claim's mark,
    // or one from before the document changed, is no cache, and is published — the mark, under the same publisher lock
    // and compare-and-swap as any read, and the text only where the file does not already hold what the document does.
    if (full === (local?.text ?? null) && sameMark(local?.cache, wanted)) cached = true;
    else {
      try { cached = Boolean(at(t.on ?? null, "docwrite", { ...where, text: full === (local?.text ?? null) ? null : full, cache: wanted,
        expect: { text: local?.text ?? null, cache: local?.cache ?? null, kept: local?.kept ?? "" } })?.ok); } catch { /* the upload itself is done */ }
    }
  }
  const doc = made.document ? { id: made.document.id, title: made.document.title, url: made.document.url } : null;
  console.log(JSON.stringify({ doc, added: made.added, why: made.why, cached }));
}

// The user's word that an unmarked file at a GitHub task's notes path is its own, where the old naming rule and the new
// one can share that path and the file cannot say whose it is: a mark records the claim and nothing else, so the file
// stays the notes it is, never a copy of the document, and Upload sends it from then on. Nothing is changed in the file.
async function docClaim(t) {
  console.log(JSON.stringify(at(t.on ?? null, "docclaimfile",
    { root: t.root, file: t.file, id: t.id ?? null, github: t.github ?? "", expect: t.expect ?? null })));
}

const COMMANDS = { notes, summarize, clear, draft, prompt: firstPrompt, branch, standup, docread: docRead, docupload: docUpload, docclaim: docClaim, doccheck: docCheck };
// notes and clear are file work only: with `on` the whole command runs there. Notes kept in a Linear document are no
// machine's file, so `notes` runs here — Linear is reached from this computer, with its own key — and `docread` and
// `docupload` read and write the cache file where it is (`docfile`, `docwrite`, through `at`) rather than running there.
const FORWARD = new Set(["notes", "clear"]);

const [cmd, arg] = process.argv.slice(2);
try {
  const t = arg ? JSON.parse(arg) : {};
  if (FORWARD.has(cmd) && t.on && !t.doc) {
    const r = elsewhere(t.on, cmd, { ...t, on: null });
    process.stdout.write(r.stdout);
    if (r.code !== 0) throw new Error(`${t.on}: ${r.said || `exit ${r.code}`}`);
  } else if (COMMANDS[cmd]) await COMMANDS[cmd](t);
  else if (DATA[cmd]) console.log(JSON.stringify(DATA[cmd](t)));
  else console.log("usage: cc-task.mjs notes <json> | docread <json> | docupload <json> | summarize <json> | clear <json> | draft <json> | prompt <json> | branch <json> | standup <json>");
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
