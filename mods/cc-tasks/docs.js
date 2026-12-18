// Linear documents as a task's notes, instead of the files in <repo>/.agents/tasks/: the document a task's notes are
// in, and Linear's own API for reading, making, renaming and writing into one. Files stay the default;
// command-center.json's `notes.documents` is what turns this on, and cc-task.mjs is what reads and writes through it.
//
// The hierarchy is one document per organization, the notes as child documents under it:
//   SC                     an organization: a Jira ticket's key prefix, a GitHub organization or user, or a space's name
//     ├─ SC-43             the notes of one task, named as its notes file is
//     └─ d7l/t42           one terminal's notes, named by the machine it is on and its own id
// A Jira project's name is no organization: a project is not always there to be asked, and a document named after one
// split a ticket's notes in two — under the project while its item was listed, under the key's prefix while it was not.
// Notes written under such a document are still found there (docOf's `alt`), so that nothing already written is lost,
// and are moved under the prefix only when the user asks for it (moveNotes).
// A Linear issue is the other way round: its notes are the document titled "notes" in the issue itself, whose
// hierarchy the issue already is. A terminal's id is unique on its machine only, and two machines' spaces of one name
// share the organization's document, so the machine is part of the title: settings' notes.machine names this computer,
// and notes.machines gives another machine's canonical name, so that two names can be one machine in the title.

export const ENDPOINT = "https://api.linear.app/graphql";
// The title of the document an issue's notes are in.
export const NOTES = "notes";

// Whether Linear documents are the notes provider, and what the setting lacks when they are. command-center.json:
// "notes": { "documents": { "enabled": true, "team": "SOL" } }, `team` a Linear team's key: the documents of that team
// hold the notes of every task that is not a Linear issue, and of every agent on no task. On and lacking something,
// `problem` is what to say instead of making notes nowhere. `apiKey` is cc-sync's linear.apiKey, read here from the
// same file: the mods' shared state never carries it.
export function documentsSetting(settings) {
  const set = settings?.notes?.documents;
  if (set?.enabled !== true) return { on: false, team: "", apiKey: "", problem: null };
  const team = String(set.team ?? "").trim(), apiKey = String(settings?.linear?.apiKey ?? "").trim();
  const problem = !team
    ? "Notes are kept in Linear documents (notes.documents), but notes.documents.team names no team: set it to the key of the Linear team whose documents hold the notes of Jira and GitHub tasks, and of agents on no task."
    : !apiKey ? "Notes are kept in Linear documents (notes.documents), but linear.apiKey is empty: add a Linear API key to command-center.json."
    : null;
  return { on: true, team, apiKey, problem };
}

// The document a task's notes are in: `{ issue, title }` for a Linear issue, whose own document is its notes, else
// `{ parent, title }`, a child document under the organization's. `item` is the task's issue, PR or review as the
// sidebar has it; without one, `key` is the ticket a branch names — `provider` the tracker that key belongs to, when
// the listed tasks say — or `space` and `terminal` name an agent's own notes, `machine` the hc name of the machine it
// is on (null on this computer), and `notes` the settings that name the machines (see nameOfMachine). `project` is a
// Jira project a listed item of the key's prefix names, for a ticket a branch names whose own item is not listed.
//
// A Jira ticket's parent is its key's prefix, and nothing else: the prefix is in the identifier, which every task has,
// where a project is not always there to be asked and a document named after one split one ticket's notes in two. A
// document the rule this change replaces made under the project is still the ticket's, so `alt` is where else it can
// be — looked for, never made, and left there until the user asks for it to be moved (moveNotes). A caller must search
// both, and choose the same document whichever it resolved first.
export function docOf({ item, key, provider, project = null, space, terminal, machine = null, notes = null }) {
  const id = String(item?.identifier ?? key ?? "").trim();
  const at = String(space ?? "").trim(), own = String(terminal ?? id).trim();
  const prefix = /^([A-Za-z][A-Za-z0-9]*)-[0-9]+$/.exec(id)?.[1]?.toUpperCase() ?? null;
  if (item?.provider === "linear") return { issue: item.identifier, title: NOTES };
  if (item) {
    const parent = organization(item, id), legacy = projectName(item.project);
    return { parent, title: id || own, ...(item.provider === "jira" && legacy && legacy !== parent ? { alt: legacy } : {}) };
  }
  // An issue its branch names, whose own item is gone from the list: a prefix the listed tasks call Linear's is a
  // Linear issue, so that the notes stay the document it had while it was listed; any other prefix is its own
  // organization's document.
  if (provider === "linear" && id) return { issue: id, title: NOTES };
  if (prefix) {
    // A ticket's document is made under its key's prefix, whatever tracker the key belongs to and whether its item is
    // listed at all; the project a Jira one names is only where the rule this change replaces put a document of it.
    const legacy = projectName(project);
    return { parent: prefix, title: id, ...(legacy && legacy !== prefix ? { alt: legacy } : {}) };
  }
  if (at) {
    const name = nameOfMachine(notes, machine);
    // No name to put before the terminal's id: the document is not named, and every path that would find or make one
    // says what to set instead of writing a title two machines' terminals can share. A name with a `/` in it cannot be
    // the title's first part either: it would not read back as this machine's document.
    if (!name) return { parent: at, title: own, problem: NO_MACHINE };
    if (/[\u0000-\u001f/]/.test(name)) return { parent: at, title: own, problem: badMachine(name) };
    return { parent: at, title: `${name}/${own}` };
  }
  return null;
}

// What to say when a terminal's notes document has no machine to name it after: where the user sets it, and what the
// title is for. It is said where the notes are, not guessed from a hostname or an hc name this computer has none of.
export const NO_MACHINE = "An agent on no task names its notes document after its machine (d7l/t42), and notes.machine in command-center.json names no machine: set it to the name this computer goes by.";

// A machine name is a document title's first part, so one that holds the `/` the terminal's id follows, or a line
// break, cannot name a document: what set it says which, where the notes are.
const badMachine = (name) => `The machine name "${name}" cannot title a notes document: notes.machine, or the canonical name notes.machines gives a machine, is the part before the terminal's id and cannot contain a / or a line break.`;

// The name a machine goes by in its terminals' notes documents: this computer's, as settings' notes.machine gives it when
// that is a string, and another machine's, as settings' notes.machines renames the hc name it is seen by into its
// canonical one — two names can be one machine, as d7l and d7r both presented as d7l — or else the hc name itself. The
// map is one way: a name it gives is the title's, and is not looked up again, and only a name of its own that is a string
// counts. Empty when this computer has no name, which is no name to put before a terminal's id: a false or an object is
// no name either, and says so rather than becoming "false" or "[object Object]" in a title.
export function nameOfMachine(notes, machine = null) {
  const seen = String(machine ?? "").trim();
  if (!seen) return typeof notes?.machine === "string" ? notes.machine.trim() : "";
  const map = notes?.machines, named = map && typeof map === "object" && Object.hasOwn(map, seen) ? map[seen] : null;
  return (typeof named === "string" ? named.trim() : "") || seen;
}

// The organization a task's notes are under. A Jira ticket's is its key's prefix, which its identifier always carries:
// a project's name is not always there to be asked, and nothing else about a ticket is. GitHub's is the repository's
// owner, an organization or a user, and then "GitHub" for an item that names none: an owner is no part of a key a
// branch names, so there is nothing else to derive it from, and the fallback says the owner is unknown.
function organization(item, key) {
  const first = (...names) => names.map((n) => String(n ?? "").trim()).find(Boolean) ?? "";
  if (item.provider === "jira") return first(prefixOf(item.identifier), prefixOf(key));
  if (item.provider === "github" || item.provider === "review") return first(String(item.repo ?? "").split("/")[0], "GitHub");
  return first(item.project, prefixOf(item.identifier), prefixOf(key), "Tasks");
}

const prefixOf = (key) => String(key ?? "").trim().split("-")[0];
const projectName = (name) => String(name ?? "").trim();

// A document as one line names it: the issue it is in, or the organization's document it is under.
export const docLabel = (doc) => (doc?.issue ? `${doc.issue} · ${doc.title}` : doc ? `${doc.parent} / ${doc.title}` : "");

// A place for the notes that names a document: one that could not be named has no title to find or make, and says what
// it lacks before anything is asked of Linear.
const place = (doc) => {
  if (doc?.problem) throw new Error(doc.problem);
  return doc;
};

// A terminal's own document title: its machine and its id, as `hc ls` gives the id from here ("d7l/t42"), or the bare
// id of a document made before machines named them ("t42"). The id starts with a digit after the "t" — `todo` is no
// terminal — and the machine is one part of the title, with no `/` of its own. The picker offers only those, since a
// child named "SOL-12" is a ticket's notes and not a terminal's to take. A GitHub issue's title has no `t...` after its
// last `/` in this shape, so it is no terminal's either.
const TERMINAL_TITLE = /^(?:([^/]+)\/)?(t[0-9][0-9a-z]*)$/;
export function terminalOf(title) {
  const m = typeof title === "string" ? TERMINAL_TITLE.exec(title) : null;
  return m ? { machine: m[1] ?? null, terminal: m[2] } : null;
}
export const isTerminalTitle = (title) => Boolean(terminalOf(title));

// One document's fields. `content` is the Markdown the notes read as, `null` for one made empty.
const FIELDS = "id title url content createdAt updatedAt trashed archivedAt parentDocument { id title } issue { identifier }";
// A document Linear keeps but the notes are not in: one deleted here, or archived. A document's own trash is its
// `trashed` flag.
const live = (doc) => doc && !doc.trashed && !doc.archivedAt;
// The oldest of the documents a title matches: Linear allows two documents to share a title, and the notes are the one
// that was made first, so that every path — reading, opening, making — finds the same document.
const oldest = (docs) => (docs ?? []).filter(live).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0] ?? null;

const PAGE = 100;
const PAGES = 50;

// One connection's documents, a page at a time, until Linear says there are no more: an organization with more notes
// than one page must still find a document that exists, or Open would make a second one. `list` reads the connection
// out of the answer, which is an issue's for a query that asks through one.
async function pages(apiKey, query, variables, list = (data) => data.documents) {
  const nodes = [];
  let after = null;
  for (let page = 0; page < PAGES; page++) {
    const data = await gql(apiKey, query, { ...variables, first: PAGE, after });
    const found = list(data);
    nodes.push(...(found?.nodes ?? []));
    if (!found?.pageInfo?.hasNextPage || !found.pageInfo.endCursor) break;
    after = found.pageInfo.endCursor;
  }
  return nodes;
}

const CHILD = `query($parent: ID!, $first: Int, $after: String) {
  documents(first: $first, after: $after, filter: { parentDocument: { id: { eq: $parent } } }) {
    nodes { ${FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;
const CHILD_TITLED = `query($parent: ID!, $title: String!, $first: Int, $after: String) {
  documents(first: $first, after: $after, filter: { parentDocument: { id: { eq: $parent } }, title: { eq: $title } }) {
    nodes { ${FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;
const TEAM_TITLED = `query($key: String!, $title: String!, $first: Int, $after: String) {
  documents(first: $first, after: $after, filter: { team: { key: { eq: $key } }, title: { eq: $title } }) {
    nodes { ${FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;
const ISSUE_TITLED = `query($issue: String!, $title: String!, $first: Int, $after: String) {
  issue(id: $issue) {
    documents(first: $first, after: $after, filter: { title: { eq: $title } }) {
      nodes { ${FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;
// One document by the id it was read with, as the connection filters it: a document whose id Linear has none of is no
// node rather than an error, so that a move can say the document it was shown is gone.
const BY_ID = `query($id: ID!, $first: Int, $after: String) {
  documents(first: $first, after: $after, filter: { id: { eq: $id } }) {
    nodes { ${FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;

// Linear's API, with the same retry cc-sync's reads make: a read that never got an answer ("error sending request") is
// sent again, twice at most, where a write may have landed. Linear's own words come back as the error, so that a team,
// an issue or a document the key can't see says which.
async function gql(apiKey, query, variables = {}) {
  const init = { method: "POST", headers: { Authorization: apiKey, "Content-Type": "application/json", "User-Agent": "herdr-command-center" },
    body: JSON.stringify({ query, variables }) };
  let res;
  for (let attempt = 0; !res; attempt++) {
    try { res = await fetch(ENDPOINT, init); }
    catch (error) { if (attempt === 2 || query.trimStart().startsWith("mutation")) throw new Error(`Linear could not be reached: ${error?.message ?? error}`); }
  }
  let body = null;
  try { body = await res.json(); } catch { /* said below */ }
  if (!res.ok) throw new Error(`Linear answered ${res.status}${body?.errors?.[0]?.message ? `: ${body.errors[0].message}` : ""}`);
  if (body?.errors?.length) throw new Error(body.errors[0].message);
  if (!body?.data) throw new Error("Linear returned no data");
  return body.data;
}

// The team a key names, which the documents are made in.
export async function findTeam(apiKey, key) {
  const data = await gql(apiKey, `query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id key name } } }`, { key });
  const team = data.teams?.nodes?.[0];
  if (!team) throw new Error(`Linear has no team with the key "${key}" that this API key can see: check notes.documents.team.`);
  return team;
}

// The organization's document in a team: the one of that title at the top of the team's documents, and null when the
// team has none.
export async function rootDocument(apiKey, { team, title }) {
  const nodes = await pages(apiKey, TEAM_TITLED, { key: team, title });
  return oldest(nodes.filter((n) => !n.parentDocument && n.title === title));
}

// The notes' own document under a parent, by its title: the oldest of the documents that title matches, as every path
// chooses it.
export async function childDocument(apiKey, { parent, title }) {
  return oldest((await pages(apiKey, CHILD_TITLED, { parent, title })).filter((n) => n.title === title));
}

// The documents under one, of which a terminal's own is one: what the picker offers, and all of them a page at a time.
export async function childDocuments(apiKey, parent) {
  return (await pages(apiKey, CHILD, { parent })).filter(live);
}

// The document titled `title` in an issue: the notes, and null while the issue has none. An issue Linear doesn't have
// is an error rather than no notes, so that a task whose issue went says so.
export async function issueDocument(apiKey, { issue, title }) {
  const nodes = await pages(apiKey, ISSUE_TITLED, { issue, title }, (data) => {
    if (!data.issue) throw new Error(`Linear doesn't have the issue ${issue} this task's notes belong to.`);
    return data.issue.documents;
  });
  return oldest(nodes.filter((n) => n.title === title));
}

// One document as Linear has it now, by the id a read left with the notes, and null when Linear has none of that id (a
// document deleted since is none; one archived or trashed is the document, and `live` is what says it is not the notes).
export async function documentById(apiKey, id) {
  const nodes = await pages(apiKey, BY_ID, { id });
  return nodes.find((n) => n.id === id) ?? null;
}

export async function createDocument(apiKey, { title, content = "", teamId, parentId, issueId }) {
  const data = await gql(apiKey, `mutation($input: DocumentCreateInput!) { documentCreate(input: $input) { success document { ${FIELDS} } } }`,
    { input: { title, content, ...(issueId ? { issueId } : {}), ...(teamId ? { teamId } : {}), ...(parentId ? { parentDocumentId: parentId } : {}) } });
  if (!data.documentCreate?.success || !data.documentCreate.document) throw new Error(`Linear didn't make the document "${title}".`);
  return data.documentCreate.document;
}

export async function updateDocument(apiKey, id, input) {
  const data = await gql(apiKey, `mutation($id: String!, $input: DocumentUpdateInput!) { documentUpdate(id: $id, input: $input) { success document { ${FIELDS} } } }`, { id, input });
  if (!data.documentUpdate?.success || !data.documentUpdate.document) throw new Error("Linear didn't apply the change to the document.");
  return data.documentUpdate.document;
}

// The organizations a ticket's document can be under: the one the task names (its key's prefix) and the one the rule
// this change replaces named after its item's project, where a document of the ticket made then still is. They are
// resolved to the top-level documents themselves and a document is only this ticket's when it is a child of one of them
// by its id, with the ticket's title: a same-titled document under another parent — even one whose title is an
// organization's name — is not its notes and is never opened or written.
const parentsOf = (doc) => [...new Set([doc.parent, doc.alt].filter((p) => typeof p === "string" && p))];

// The task's notes document as it is, wherever the task resolves it: the issue's, the organization's child, or a
// ticket's child of one of the organizations its item can have named, the oldest when both have one so that every
// caller picks the same document whichever place it named first. Null when it has none.
async function existingNotes(apiKey, { team, doc }) {
  if (doc.issue) return issueDocument(apiKey, { issue: doc.issue, title: doc.title });
  const roots = (await Promise.all(parentsOf(doc).map((title) => rootDocument(apiKey, { team: team.key, title })))).filter(Boolean);
  const children = [];
  for (const root of roots) {
    const child = await childDocument(apiKey, { parent: root.id, title: doc.title });
    if (child) children.push(child);
  }
  return oldest(children);
}

// The ticket's notes moved under the document this rule names — its key's prefix's, made for the move when it is not
// there yet — from the project document the rule this change replaces named, where the read found them. `from` is that
// read's document: its id, the id of the parent it was under, and its address, as the Notes section was shown them. That
// document — not whichever child of the place has the title now — is the one looked up and moved, so a second document
// that appeared, or one that was archived, deleted, retitled or filed elsewhere since the read, is no document this
// moves: the answer is a refusal that says what changed, and Open notes reads the notes again. Both ends are resolved as
// the read resolves them, with the same calls it makes: the no-op is a child of the top-level prefix document by its id,
// and the place it is taken from must be the very document `rootDocument` resolves for the old title — live, in the
// configured team, and the one a read would select among same-titled documents — so a document or a parent archived,
// moved to another team, nested under another document or renamed since is no place a read looks in, and moving its
// child out would be this command reaching into a place the panel cannot see.
// Nothing is merged or deleted: a live document of that name already under the prefix is a collision, refused with both
// addresses, since two children of one title leave only the older one reachable. The user asks for this, and only for
// it: a read, Open notes and Upload all leave the document where they found it. `moved` says whether it had to move,
// and `document` is it either way: one already under the prefix is left as it is.
export async function moveNotes(apiKey, { doc, from = null, team: key }) {
  if (!doc) throw new Error("This task has no place for its notes: name its issue, or the agent and its space.");
  place(doc);
  if (doc.issue) throw new Error("A Linear issue's notes are the document in the issue itself: there is no other document to move them to.");
  const id = String(from?.id ?? "").trim(), parentId = String(from?.parentId ?? "").trim(), shownAt = String(from?.url ?? "").trim() || `"${doc.title}"`;
  if (!id || !parentId) throw new Error("Move needs the document the notes were last read in, and the document it is under: Open notes reads them again.");
  const team = await findTeam(apiKey, key);
  // The destination as every read resolves it: the top-level document of the prefix's title, and null while it is not
  // there. It is what the no-op and the collision are decided against, rather than the title of whatever parent the
  // document has now.
  const target = await rootDocument(apiKey, { team: team.key, title: doc.parent });
  const shown = await documentById(apiKey, id);
  if (!live(shown)) throw new Error(`The document these notes were shown in, ${shownAt}, is no longer in Linear — deleted or archived — so nothing was moved. Open notes reads the notes as they are now.`);
  if (shown.title !== doc.title) throw new Error(`The document ${shownAt} is titled "${shown.title}" now, not "${doc.title}", so nothing was moved. Open notes reads the notes as they are now.`);
  const under = shown.parentDocument?.id ?? null;
  if (target && under === target.id) return { document: shown, moved: false };
  if (under !== parentId)
    throw new Error(`The document ${shownAt} is under "${shown.parentDocument?.title ?? "no parent"}" now, not where these notes were read, so nothing was moved. Open notes reads them again.`);
  // Where it is taken from has to be the very document a read resolves for the old title — `rootDocument`, as the read
  // calls it: the live, top-level document of that title in the configured team, and the one a read would choose among
  // documents that share the title. One archived, moved to another team, nested under another document, renamed, or
  // overtaken by an older document of that title is no place a read looks in, and the notes are not taken out of it.
  const source = await rootDocument(apiKey, { team: team.key, title: projectName(doc.alt) });
  if (!source || source.id !== parentId || source.id !== under)
    throw new Error(`The document the rule this change replaces named "${projectName(doc.alt) || "the ticket's project"}" is not the top-level document a read still finds in the team ${team.key} — it may be archived, in another team, under another document, renamed, or overtaken by an older one of that title — so nothing was moved. Open notes reads the notes as they are now.`);
  const clash = target ? await childDocument(apiKey, { parent: target.id, title: doc.title }) : null;
  if (clash)
    throw new Error(`The document "${doc.parent}" already has one named "${doc.title}" (${clash.url}), and moving ${shownAt} under it would leave two documents of that name there, of which only the older would be read. Nothing was moved: read both in Linear and delete or merge the one you do not want, then move this one.`);
  const parent = target ?? await createDocument(apiKey, { title: doc.parent, teamId: team.id });
  return { document: await updateDocument(apiKey, shown.id, { parentDocumentId: parent.id }), moved: true };
}

// The task's notes as they stand in Linear, and null when it has none yet: a task whose organization's document was
// never made has none to read, and nothing is made to read nothing. A document deleted in Linear is one no longer
// there, which the next Open notes makes afresh.
export async function readNotes(apiKey, { doc, team: key }) {
  if (!doc) return null;
  place(doc);
  if (doc.issue) return issueDocument(apiKey, { issue: doc.issue, title: doc.title });
  // A team the key can't see says so, as it does when the notes are made: no notes is the team's, not a task's.
  const team = await findTeam(apiKey, key);
  return existingNotes(apiKey, { team, doc });
}

// The document the notes are in, making the organization's document and the notes' child as they are needed. An agent
// on no task whose own document is not there yet, and whose space has documents to carry on with, is offered those
// instead of being given one: `{ offers }`, until it answers with `from`, the id of one to rename into place. Nothing
// is made before that is answered, as no file is written before a file is picked.
export async function ensureNotes(apiKey, { doc, team: key, pick = false, from = null, fromTitle = null, omit = [] }) {
  if (!doc) throw new Error("This task has no place for its notes: name its issue, or the agent and its space.");
  place(doc);
  if (doc.issue) {
    const found = await issueDocument(apiKey, { issue: doc.issue, title: doc.title });
    return { document: found ?? await createDocument(apiKey, { title: doc.title, issueId: doc.issue }) };
  }
  const team = await findTeam(apiKey, key);
  // The ticket's document may be under the document its item's project named, where the rule this change replaces put
  // it: it is looked for in both places before a parent is made for it here, so a document is never made empty beside
  // notes already somewhere. The parent this rule names is made only for a ticket that has no document at all.
  const existing = from ? null : await existingNotes(apiKey, { team, doc });
  if (existing) return { document: existing };
  const parent = await rootDocument(apiKey, { team: team.key, title: doc.parent })
    ?? await createDocument(apiKey, { title: doc.parent, teamId: team.id });
  // A picked document takes this terminal's title, if it is still one to take: it must still be under this parent, be
  // a terminal's own, still be titled what the picker showed — one another terminal has already carried on with is not
  // — and not one another agent of the space works in. Anything renamed from here is renamed for good, so the answer
  // is checked where it arrives, against the documents as they are now, not only where it was offered.
  // The machine this terminal's document is on: an offer is a terminal's document of that machine, or one made before
  // machines named them, whose machine is not known. Another machine's terminal document is another set of notes, not
  // this terminal's to rename.
  const mine = terminalOf(doc.title)?.machine ?? null;
  const carryable = (title) => {
    const t = terminalOf(title);
    return Boolean(t) && (t.machine === null || t.machine === mine);
  };
  if (from) {
    const kids = await childDocuments(apiKey, parent.id), picked = kids.find((n) => n.id === from);
    if (!picked || !carryable(picked.title) || (omit ?? []).includes(picked.title) || (fromTitle != null && picked.title !== fromTitle))
      throw new Error(`The document to carry on with is no longer one this terminal can take (${picked ? picked.title : from}): Open notes offers them again.`);
    // This terminal's own that appeared meanwhile is its notes already, chosen as reading it would be; the one it
    // picked is left as it was.
    return { document: oldest(kids.filter((n) => n.title === doc.title)) ?? await updateDocument(apiKey, picked.id, { title: doc.title }) };
  }
  const found = await childDocument(apiKey, { parent: parent.id, title: doc.title });
  if (found) return { document: found };
  // The documents of its space are asked for once: one that was answered with creates the terminal's own.
  if (pick) {
    const offers = (await childDocuments(apiKey, parent.id))
      .filter((n) => carryable(n.title) && !(omit ?? []).includes(n.title))
      .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))
      .map((n) => ({ id: n.id, title: n.title, updatedAt: n.updatedAt }));
    if (offers.length) return { offers };
  }
  return { document: await createDocument(apiKey, { title: doc.title, teamId: team.id, parentId: parent.id }) };
}

// A text without the blank lines and line endings it ends with, and nothing of its last line: the two spaces a code
// block's last line ends with are Markdown's hard break, and stay.
const endTrimmed = (text) => text.replace(/\n(?:[ \t]*\n)*[ \t]*$/, "");

// The text an upload takes into the document: the notes as Markdown reads them — lines end in LF — without the title line
// a whole notes file opens with, since the document is titled already, and without the blank lines at either end. A
// section a space's old file kept for a terminal has no title of its own: its first heading is the notes' (`title`
// false). A text holding nothing else is nothing to upload.
export const uploadBody = (text, { title = true } = {}) => {
  const md = String(text ?? "").replace(/\r\n?/g, "\n");
  const body = endTrimmed((title ? md.replace(/^# [^\n]*\n?/, "") : md).replace(/^(?:[ \t]*\n)+/, ""));
  // Whitespace that is left is no notes, however it is spelled: a file whose title is followed by spaces and a tab alone.
  return body.trim() ? body : "";
};

// A text as an upload compares it: LF line endings, and the blank lines and line endings Linear adds or leaves off at its
// end. Nothing of its last line is touched, so two trailing spaces — Markdown's hard break, and what an indented code
// block's last line may carry — are a difference, as are the same inside it.
const shaped = (text) => endTrimmed(String(text ?? "").replace(/\r\n?/g, "\n"));

// Whether a document already ends with these notes: an upload of a file nobody changed adds nothing a second time, where
// the user asked only that a local file's notes be appended to the ends of the documents that have them. They have to
// stand on their own in the document — be all of it, or follow the blank line the append puts before them — since a
// paragraph that merely ends in the same words has not got them.
export const alreadyUploaded = (content, body) => {
  const doc = shaped(content), want = shaped(body);
  return Boolean(want) && (doc === want || doc.endsWith(`\n\n${want}`));
};

// A document's notes with an upload appended to them: a blank line between what was there and what arrives, and the
// document closed with a newline of its own. A document holding nothing takes the notes as they are, and one whose last
// line ends in a hard break keeps it. Lines end in LF, as Markdown's do, whatever a file handed over.
export const withUpload = (content, body) => {
  const before = endTrimmed(String(content ?? "").replace(/\r\n?/g, "\n"));
  return before ? `${before}\n\n${body}\n` : `${body}\n`;
};

// A task's local notes file uploaded into its document: appended to the end of the one it has, and into a new one — where
// the hierarchy above puts it — when Linear has none yet. Nothing is written when the file holds nothing to upload, or
// when the document already ends with it. The document is read here, right before it is written, so that what is
// appended to is the document as it stands rather than what a panel last showed; an edit made in Linear between this
// read and the write is lost, as it is to any read-then-write. `title` says whether the text is a whole notes file, whose
// first line is a title the document already has, or a section of a space's old file, whose headings are the notes'.
// `added` says whether anything was written, and `why` why nothing was: "empty", or "already" for notes the document
// already ends with.
export async function uploadNotes(apiKey, { doc, text, title = true, team: key }) {
  if (!doc) throw new Error("This task has no place for its notes: name its issue, or the agent and its space.");
  place(doc);
  const body = uploadBody(text, { title });
  if (!body) return { document: null, added: false, why: "empty" };
  const write = async (found, create) => {
    if (!found) return { document: await create(), added: true, why: null };
    if (alreadyUploaded(found.content, body)) return { document: found, added: false, why: "already" };
    return { document: await updateDocument(apiKey, found.id, { content: withUpload(found.content, body) }), added: true, why: null };
  };
  if (doc.issue) return write(await issueDocument(apiKey, { issue: doc.issue, title: doc.title }),
    () => createDocument(apiKey, { title: doc.title, content: withUpload("", body), issueId: doc.issue }));
  const team = await findTeam(apiKey, key);
  // The ticket's document is appended to wherever it is — under its key's prefix, or under the project document the rule
  // this change replaces named — before a new one is made.
  const found = await existingNotes(apiKey, { team, doc });
  if (found) return write(found, null);
  const parent = await rootDocument(apiKey, { team: team.key, title: doc.parent })
    ?? await createDocument(apiKey, { title: doc.parent, teamId: team.id });
  // The parent took a moment to be made: another upload can have made the child under it meanwhile, and that is the
  // document this one appends to rather than making a second.
  const raced = await existingNotes(apiKey, { team, doc });
  if (raced) return write(raced, null);
  return write(null, () => createDocument(apiKey, { title: doc.title, content: withUpload("", body), teamId: team.id, parentId: parent.id }));
}

// The notes of a document as the file a file-backed task keeps them in: the title line the file opens with, then the
// document's Markdown, closed with a newline. A document holding nothing is its title alone, as a notes file made for a
// task is. This is the file the Notes section shows first, from disk, and that a read of the document refreshes.
export function cachedNotes(heading, content) {
  const body = endTrimmed(String(content ?? "").replace(/\r\n?/g, "\n")),
    title = String(heading ?? "").replace(/\r?\n/g, " ").trim();
  if (!title) return body ? `${body}\n` : "";
  return body ? `# ${title}\n\n${body}\n` : `# ${title}\n\n`;
}
