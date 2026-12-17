// A stand-in for Linear's API, for the tests that run cc-task.mjs in a process of its own:
//
//   HERDR_APP_HOME=<dir> FAKE_LINEAR=<state.json> node --import <this file> cc-task.mjs notes '<json>'
//
// `answer` is Linear's answers from a state: `teams` are the teams Linear has, `issues` the identifiers it has, and
// `documents` its documents as { id, title, content, team, parentId, issue, trashed, archivedAt, createdAt, updatedAt }.
// A query this doesn't know throws: nothing here reaches Linear, so a query the real API would answer differently fails
// the test that makes it rather than quietly passing. Run by a test, the state is its own and the answers are awaited
// as they come; run ahead of cc-task.mjs (`--import`), the state is the JSON file FAKE_LINEAR names, written back after
// every request so that the test sees the documents that were made and renamed.

import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const stamp = (state) => new Date(Date.UTC(2026, 0, 1, 0, 0, (state.clock = (state.clock ?? 0) + 1))).toISOString();

// A document as the API gives it: its parent and its issue by their titles, and the content it holds.
function node(state, doc) {
  const parent = state.documents.find((d) => d.id === doc.parentId) ?? null;
  return { id: doc.id, title: doc.title, url: `https://linear.app/test/document/${slug(doc.title)}-${doc.id}`, content: doc.content ?? "",
    createdAt: doc.createdAt, updatedAt: doc.updatedAt ?? doc.createdAt, trashed: Boolean(doc.trashed), archivedAt: doc.archivedAt ?? null,
    parentDocument: parent ? { id: parent.id, title: parent.title } : null, issue: doc.issue ? { identifier: doc.issue } : null };
}

// What Linear answers one query with, `{ data }` or `{ errors }`, with the state changed as the answer says.
export function answer(state, query, variables = {}) {
  const refuse = (message) => ({ errors: [{ message }] });

  if (/teams\(filter/.test(query)) return { data: { teams: { nodes: (state.teams ?? []).filter((t) => t.key === variables.key) } } };

  if (/^mutation/.test(query.trim()) && /documentCreate/.test(query)) {
    const input = variables.input ?? {};
    if (!input.title) return refuse("documentCreate needs a title");
    const parent = state.documents.find((d) => d.id === input.parentDocumentId);
    if (input.parentDocumentId && !parent) return refuse("parent document not found");
    // A document takes its parent's team, or its issue's; one at the top of a team names that team.
    const team = (state.teams ?? []).find((t) => t.id === input.teamId)?.key ?? parent?.team ?? (input.issueId ? "SOL" : null);
    if (!team) return refuse("a document needs a team");
    if (input.issueId && !(state.issues ?? []).includes(input.issueId)) return refuse(`issue ${input.issueId} not found`);
    const at = stamp(state);
    const doc = { id: randomUUID(), title: input.title, content: input.content ?? "", team, parentId: parent?.id ?? null,
      issue: input.issueId ?? null, createdAt: at, updatedAt: at };
    state.documents.push(doc);
    return { data: { documentCreate: { success: true, document: node(state, doc) } } };
  }

  if (/^mutation/.test(query.trim()) && /documentUpdate/.test(query)) {
    const doc = state.documents.find((d) => d.id === variables.id);
    if (!doc) return refuse("document not found");
    Object.assign(doc, variables.input ?? {}, { updatedAt: stamp(state) });
    return { data: { documentUpdate: { success: true, document: node(state, doc) } } };
  }

  if (/issue\(id: \$issue\)/.test(query)) {
    if (!(state.issues ?? []).includes(variables.issue)) return { data: { issue: null } };
    return { data: { issue: { documents: { nodes: state.documents.filter((d) => d.issue === variables.issue).map((d) => node(state, d)) } } } };
  }

  if (/documents\(first: 50, filter: \{ team/.test(query)) {
    const nodes = state.documents.filter((d) => d.team === variables.key && (variables.title === undefined || d.title === variables.title));
    return { data: { documents: { nodes: nodes.map((d) => node(state, d)) } } };
  }

  if (/documents\(first: 250, filter: \{ parentDocument/.test(query)) {
    return { data: { documents: { nodes: state.documents.filter((d) => d.parentId === variables.parent).map((d) => node(state, d)) } } };
  }

  throw new Error(`fake-linear: no answer for ${query.replace(/\s+/g, " ").trim()}`);
}

const response = (said) => ({ ok: true, status: 200, json: async () => said });

if (process.env.FAKE_LINEAR) {
  const file = process.env.FAKE_LINEAR;
  globalThis.fetch = async (_url, init) => {
    const state = JSON.parse(readFileSync(file, "utf8"));
    const { query, variables } = JSON.parse(init.body);
    const said = answer(state, query, variables);
    writeFileSync(file, `${JSON.stringify(state, null, 1)}\n`);
    return response(said);
  };
}
