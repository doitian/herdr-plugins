// A stand-in for Linear's API, for the tests that run cc-task.mjs in a process of its own:
//
//   HERDR_APP_HOME=<dir> FAKE_LINEAR=<state.json> node --import <this file> cc-task.mjs notes '<json>'
//
// `answer` is Linear's answers from a state: `teams` are the teams Linear has, `issues` the identifiers it has, and
// `documents` its documents as { id, title, content, team, parentId, issue, trashed, archivedAt, createdAt, updatedAt }.
// Connections are paged as Linear pages them (`first`, `after`, `pageInfo`), so a lookup that only reads the first
// page finds only what is on it. A query this doesn't know throws: nothing here reaches Linear, so a query the real
// API would answer differently fails the test that makes it rather than quietly passing. Run by a test, the state is
// its own and the answers are awaited as they come; run ahead of cc-task.mjs (`--import`), the state is the JSON file
// FAKE_LINEAR names, written back after every request so that the test sees the documents that were made and renamed.
// `gate` names a file the answer waits to go away, having made `<gate>.waiting` first: a test uses it to act while a
// request is in flight (`/api`'s answer, unlike a local function's, can be held).

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const stamp = (state) => new Date(Date.UTC(2026, 0, 1, 0, 0, (state.clock = (state.clock ?? 0) + 1))).toISOString();

// A document as the API gives it: its parent and its issue by their titles, and the content it holds.
function node(state, doc) {
  const parent = state.documents.find((d) => d.id === doc.parentId) ?? null;
  return { id: doc.id, title: doc.title, url: `https://linear.app/test/document/${slug(doc.title)}-${doc.id}`, content: doc.content ?? "",
    createdAt: doc.createdAt, updatedAt: doc.updatedAt ?? doc.createdAt, trashed: Boolean(doc.trashed), archivedAt: doc.archivedAt ?? null,
    parentDocument: parent ? { id: parent.id, title: parent.title } : null, issue: doc.issue ? { identifier: doc.issue } : null };
}

// One connection, as Linear pages one: `after` is where the last page ended, and the cursor is the offset the fake
// draws it from.
function connection(state, docs, { first = 100, after = null } = {}) {
  const start = after ? Number(after) : 0, size = Number(first ?? 100);
  const slice = docs.slice(start, start + size), end = start + slice.length;
  return { nodes: slice.map((d) => node(state, d)), pageInfo: { hasNextPage: end < docs.length, endCursor: end < docs.length ? String(end) : null } };
}

// What Linear answers one query with, `{ data }` or `{ errors }`, with the state changed as the answer says.
export function answer(state, query, variables = {}) {
  const refuse = (message) => ({ errors: [{ message }] });
  const docs = state.documents;

  if (/teams\(filter/.test(query)) return { data: { teams: { nodes: (state.teams ?? []).filter((t) => t.key === variables.key) } } };

  if (/^mutation/.test(query.trim()) && /documentCreate/.test(query)) {
    const input = variables.input ?? {};
    if (!input.title) return refuse("documentCreate needs a title");
    const parent = docs.find((d) => d.id === input.parentDocumentId);
    if (input.parentDocumentId && !parent) return refuse("parent document not found");
    // A document takes its parent's team, or its issue's; one at the top of a team names that team.
    const team = (state.teams ?? []).find((t) => t.id === input.teamId)?.key ?? parent?.team ?? (input.issueId ? "SOL" : null);
    if (!team) return refuse("a document needs a team");
    if (input.issueId && !(state.issues ?? []).includes(input.issueId)) return refuse(`issue ${input.issueId} not found`);
    const at = stamp(state);
    const doc = { id: randomUUID(), title: input.title, content: input.content ?? "", team, parentId: parent?.id ?? null,
      issue: input.issueId ?? null, createdAt: at, updatedAt: at };
    docs.push(doc);
    return { data: { documentCreate: { success: true, document: node(state, doc) } } };
  }

  if (/^mutation/.test(query.trim()) && /documentUpdate/.test(query)) {
    const doc = docs.find((d) => d.id === variables.id);
    if (!doc) return refuse("document not found");
    // A document's parent is a document of its own, given by id as the API gives it (DocumentUpdateInput).
    const { parentDocumentId, ...input } = variables.input ?? {};
    if (parentDocumentId) {
      if (!docs.some((d) => d.id === parentDocumentId)) return refuse("parent document not found");
      doc.parentId = parentDocumentId;
    }
    Object.assign(doc, input, { updatedAt: stamp(state) });
    return { data: { documentUpdate: { success: true, document: node(state, doc) } } };
  }

  if (/issue\(id: \$issue\)/.test(query)) {
    if (!(state.issues ?? []).includes(variables.issue)) return { data: { issue: null } };
    const found = docs.filter((d) => d.issue === variables.issue && (variables.title === undefined || d.title === variables.title));
    return { data: { issue: { documents: connection(state, found, variables) } } };
  }

  if (/filter: \{ id: \{ eq: \$id \} \}/.test(query)) {
    const found = docs.filter((d) => d.id === variables.id);
    return { data: { documents: connection(state, found, variables) } };
  }

  if (/filter: \{ parentDocument: \{ id: \{ eq: \$parent \} \}, title: \{ eq: \$title \} \}/.test(query)) {
    const found = docs.filter((d) => d.parentId === variables.parent && d.title === variables.title);
    return { data: { documents: connection(state, found, variables) } };
  }

  if (/filter: \{ parentDocument: \{ id: \{ eq: \$parent \} \} \}/.test(query)) {
    const found = docs.filter((d) => d.parentId === variables.parent);
    return { data: { documents: connection(state, found, variables) } };
  }

  if (/filter: \{ team: \{ key: \{ eq: \$key \} \}, title: \{ eq: \$title \} \}/.test(query)) {
    const found = docs.filter((d) => d.team === variables.key && d.title === variables.title);
    return { data: { documents: connection(state, found, variables) } };
  }

  throw new Error(`fake-linear: no answer for ${query.replace(/\s+/g, " ").trim()}`);
}

const response = (said) => ({ ok: true, status: 200, json: async () => said });

if (process.env.FAKE_LINEAR) {
  const file = process.env.FAKE_LINEAR;
  globalThis.fetch = async (_url, init) => {
    const state = JSON.parse(readFileSync(file, "utf8"));
    if (state.gate) {
      writeFileSync(`${state.gate}.waiting`, "");
      while (existsSync(state.gate)) await new Promise((r) => setTimeout(r, 10));
    }
    const { query, variables } = JSON.parse(init.body);
    const said = answer(state, query, variables);
    writeFileSync(file, `${JSON.stringify(state, null, 1)}\n`);
    return response(said);
  };
}
