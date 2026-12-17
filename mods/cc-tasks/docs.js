// Linear documents as a task's notes, instead of the files in <repo>/.agents/tasks/: the document a task's notes are
// in, and Linear's own API for reading, making and renaming one. Files stay the default; command-center.json's
// `notes.documents` is what turns this on, and cc-task.mjs is what reads and writes through it.
//
// The hierarchy is one document per organization, the notes as child documents under it:
//   Solopreneur            an organization: a Jira project's name, a GitHub organization or user, or a space's name
//     ├─ SOL-43            the notes of one task, named as its notes file is
//     └─ t42               one terminal's notes, named by its own id
// A Linear issue is the other way round: its notes are the document titled "notes" in the issue itself, whose
// hierarchy the issue already is.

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
// sidebar has it; without one, `key` is the ticket a branch names, or `space` and `terminal` name an agent's own notes.
export function docOf({ item, key, space, terminal }) {
  const id = String(item?.identifier ?? key ?? "").trim();
  if (item?.provider === "linear") return { issue: item.identifier, title: NOTES };
  if (item) return { parent: organization(item, id), title: id };
  // An issue named by the branch, without the item to say which tracker it is in: its key's prefix is the team or
  // project it belongs to, as the file's name is its key.
  const m = /^([A-Za-z][A-Za-z0-9]*)-[0-9]+$/.exec(id);
  if (m) return { parent: m[1].toUpperCase(), title: id };
  const at = String(space ?? "").trim();
  if (at) return { parent: at, title: String(terminal ?? id).trim() };
  return null;
}

// The organization a task's notes are under. Jira's is the ticket's project name, which is what a Jira project is
// called; without one the ticket's own key prefix, which is the project's key, and then "Jira". GitHub's is the
// repository's owner, an organization or a user, and then "GitHub".
function organization(item, key) {
  const first = (...names) => names.map((n) => String(n ?? "").trim()).find(Boolean) ?? "";
  if (item.provider === "jira") return first(item.project, prefixOf(item.identifier), prefixOf(key), "Jira");
  if (item.provider === "github" || item.provider === "review") return first(String(item.repo ?? "").split("/")[0], "GitHub");
  return first(item.project, prefixOf(item.identifier), prefixOf(key), "Tasks");
}

const prefixOf = (key) => String(key ?? "").trim().split("-")[0];

// A document as one line names it: the issue it is in, or the organization's document it is under.
export const docLabel = (doc) => (doc?.issue ? `${doc.issue} · ${doc.title}` : doc ? `${doc.parent} / ${doc.title}` : "");

// One document's fields. `content` is the Markdown the notes read as, `null` for one made empty.
const FIELDS = "id title url content createdAt updatedAt trashed archivedAt parentDocument { id title } issue { identifier }";
// A document Linear keeps but the notes are not in: one deleted here, or archived. A document's own trash is its
// `trashed` flag.
const live = (doc) => doc && !doc.trashed && !doc.archivedAt;
// The oldest of the documents a title matches: Linear allows two documents to share a title, and the notes are the one
// that was made first, so that a second panel reading the same task finds the same document as the first.
const oldest = (docs) => (docs ?? []).filter(live).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0] ?? null;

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
  const data = await gql(apiKey, `query($key: String!, $title: String!) {
    documents(first: 50, filter: { team: { key: { eq: $key } }, title: { eq: $title } }) { nodes { ${FIELDS} } }
  }`, { key: team, title });
  return oldest((data.documents?.nodes ?? []).filter((n) => !n.parentDocument && n.title === title));
}

// The documents under one, of which the notes are one named as the notes file is.
export async function childDocuments(apiKey, parentId) {
  const data = await gql(apiKey, `query($parent: ID!) {
    documents(first: 250, filter: { parentDocument: { id: { eq: $parent } } }) { nodes { ${FIELDS} } }
  }`, { parent: parentId });
  return (data.documents?.nodes ?? []).filter(live);
}

// The document titled `title` in an issue: the notes, and null while the issue has none.
export async function issueDocument(apiKey, { issue, title }) {
  const data = await gql(apiKey, `query($issue: String!) { issue(id: $issue) { documents(first: 50) { nodes { ${FIELDS} } } } }`, { issue });
  if (!data.issue) throw new Error(`Linear doesn't have the issue ${issue} this task's notes belong to.`);
  return oldest((data.issue.documents?.nodes ?? []).filter((n) => n.title === title));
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

// The task's notes as they stand in Linear, and null when it has none yet: a task whose organization's document was
// never made has none to read, and nothing is made to read nothing. A document deleted in Linear is one no longer
// there, which the next Open notes makes afresh.
export async function readNotes(apiKey, { doc, team: key }) {
  if (!doc) return null;
  if (doc.issue) return issueDocument(apiKey, { issue: doc.issue, title: doc.title });
  // A team the key can't see says so, as it does when the notes are made: no notes is the team's, not a task's.
  const team = await findTeam(apiKey, key);
  const parent = await rootDocument(apiKey, { team: team.key, title: doc.parent });
  if (!parent) return null;
  return oldest((await childDocuments(apiKey, parent.id)).filter((n) => n.title === doc.title));
}

// The document the notes are in, making the organization's document and the notes' child as they are needed. An agent
// on no task whose own document is not there yet, and whose space has documents to carry on with, is offered those
// instead of being given one: `{ offers }`, until it answers with `from`, the id of one to rename into place. Nothing
// is made before that is answered, as no file is written before a file is picked.
export async function ensureNotes(apiKey, { doc, team: key, pick = false, from = null, omit = [] }) {
  if (!doc) throw new Error("This task has no place for its notes: name its issue, or the agent and its space.");
  if (doc.issue) {
    const found = await issueDocument(apiKey, { issue: doc.issue, title: doc.title });
    return { document: found ?? await createDocument(apiKey, { title: doc.title, issueId: doc.issue }) };
  }
  const team = await findTeam(apiKey, key);
  const parent = await rootDocument(apiKey, { team: team.key, title: doc.parent })
    ?? await createDocument(apiKey, { title: doc.parent, teamId: team.id });
  const kids = await childDocuments(apiKey, parent.id);
  // A document picked takes this terminal's title; one that went meanwhile is made afresh, as a file would be.
  const picked = from ? kids.find((n) => n.id === from) : null;
  if (picked) return { document: picked.title === doc.title ? picked : await updateDocument(apiKey, picked.id, { title: doc.title }) };
  const found = kids.find((n) => n.title === doc.title);
  if (found) return { document: found };
  // The documents of its space are asked for once: one that was answered with creates the terminal's own.
  if (pick && !from) {
    // The one written last first, as the files it offers are: Linear sorts the documents it lists by nothing the panel
    // can use.
    const offers = kids.filter((n) => !(omit ?? []).includes(n.title))
      .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))
      .map((n) => ({ id: n.id, title: n.title, updatedAt: n.updatedAt }));
    if (offers.length) return { offers };
  }
  return { document: await createDocument(apiKey, { title: doc.title, teamId: team.id, parentId: parent.id }) };
}
