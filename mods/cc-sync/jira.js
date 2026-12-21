// Jira Cloud's REST API with a site URL, email and API token from settings (id.atlassian.com → Security → API
// tokens). The list is the active sprint and the epics its tickets are under, grouped by status for a kanban;
// moveToStarted runs only from Start.

import { JIRA_JQL } from "./settings.js";

const CATEGORY = { new: "unstarted", indeterminate: "started", done: "completed" };
const PRIORITY = { highest: 1, urgent: 1, blocker: 1, critical: 1, high: 2, major: 2, medium: 3, low: 4, lowest: 4, minor: 4, trivial: 4 };
const FIELDS = ["summary", "status", "priority", "project", "description", "labels", "duedate", "parent", "issuetype"];
// A site's PRD and Tech Design are its own customfield_… ids; settings' jira.customFields names them instead.
const CUSTOM = ["PRD", "Tech Design"];
const fieldCache = new Map();

export function siteUrl(s) {
  let url = (s ?? "").trim().replace(/\/+$/, "");
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url;
}

// btoa isn't guaranteed in the mod runtime; Jira's email and token are ASCII, so a plain base64 does.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(s) {
  let out = "";
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i) & 255;
    const b = i + 1 < s.length ? s.charCodeAt(i + 1) & 255 : NaN;
    const c = i + 2 < s.length ? s.charCodeAt(i + 2) & 255 : NaN;
    const n = (a << 16) | ((Number.isNaN(b) ? 0 : b) << 8) | (Number.isNaN(c) ? 0 : c);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
      + (Number.isNaN(b) ? "=" : B64[(n >> 6) & 63]) + (Number.isNaN(c) ? "=" : B64[n & 63]);
  }
  return out;
}

const configured = (cfg) => Boolean(siteUrl(cfg?.site) && cfg?.email && cfg?.apiToken);

function customNames(cfg) {
  return (Array.isArray(cfg?.customFields) ? cfg.customFields : CUSTOM).map((n) => String(n ?? "").trim()).filter(Boolean);
}

// The custom fields by their Jira names, so their ids stay out of this file. A failed lookup leaves them out for
// now and is not cached, so the next read tries again.
async function customFields(cfg) {
  const names = customNames(cfg);
  if (!names.length) return [];
  const key = `${siteUrl(cfg.site)}|${names.join("|").toLowerCase()}`;
  if (fieldCache.has(key)) return fieldCache.get(key);
  let found = [];
  try {
    const all = await call(cfg, "/rest/api/3/field");
    const byName = new Map();
    for (const f of all) {
      const name = String(f?.name ?? "").trim(), lower = name.toLowerCase();
      if (f?.id && names.some((n) => n.toLowerCase() === lower) && !byName.has(lower)) byName.set(lower, { name, id: f.id });
    }
    found = [...byName.values()];
  } catch { return []; }
  fieldCache.set(key, found);
  return found;
}

// A custom field's value as text, whatever its type: a string (PRD and Tech Design are URLs), a select option, a
// user, or several of them.
function customValue(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (Array.isArray(v)) return v.map(customValue).filter(Boolean).join(", ");
  if (typeof v === "object") return customValue(v.value ?? v.name ?? v.displayName ?? v.key ?? "");
  return String(v).trim();
}

// A read that never got an answer ("error sending request") is sent once more; an answer, even an error status, is
// not, and neither is a write, which may have landed.
async function send(url, init, retry) {
  try { return await fetch(url, init); }
  catch (error) { if (!retry) throw error; return fetch(url, init); }
}

async function call(cfg, path, init = {}) {
  if (!configured(cfg)) throw Object.assign(new Error("Jira isn't configured"), { notConfigured: true });
  const read = !init.method || path.startsWith("/rest/api/3/search");
  const res = await send(`${siteUrl(cfg.site)}${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${base64(`${cfg.email}:${cfg.apiToken}`)}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "herdr-command-center",
      ...(init.headers ?? {}),
    },
  }, read);
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok) {
    const detail = body?.errorMessages?.join("; ") || body?.message
      || (Array.isArray(body?.errors) ? body.errors.map((e) => e.message ?? e).join("; ") : "");
    throw new Error(`Jira answered ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  return body ?? {};
}

export function adfText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfText).join("");
  const kids = (node.content ?? []).map(adfText);
  switch (node.type) {
    case "text": return node.text ?? "";
    case "hardBreak": return "\n";
    case "paragraph": case "heading": return `${kids.join("")}\n`;
    case "listItem": return `- ${kids.join("")}`;
    case "mention": return `@${node.attrs?.text ?? ""}`;
    case "emoji": return node.attrs?.text ?? "";
    case "inlineCard": case "blockCard": return node.attrs?.url ?? "";
    case "mediaSingle": case "media": return "[image]";
    default: return kids.join("");
  }
}

function shape(cfg, issue, custom = []) {
  const f = issue.fields ?? {};
  const key = issue.key;
  const base = siteUrl(cfg.site);
  return {
    provider: "jira",
    identifier: key,
    title: f.summary ?? "",
    state: f.status?.name ?? "",
    stateType: CATEGORY[f.status?.statusCategory?.key] ?? "unstarted",
    priority: PRIORITY[String(f.priority?.name ?? "").toLowerCase()] ?? 0,
    url: `${base}/browse/${key}`,
    branchName: "",
    dueDate: String(f.duedate ?? "").slice(0, 10),
    description: adfText(f.description).slice(0, 600),
    cycle: "",
    project: f.project?.name ?? "",
    // Jira's labels are bare words, with no colour of their own.
    labels: (Array.isArray(f.labels) ? f.labels : []).map((name) => ({ name, color: null })),
    // A Sub-task's parent names its Story, not the Epic; sprintIssues keeps only the Epic.
    parent: f.parent?.key ?? "",
    // Jira's levels: an Epic (1), a Story or Task (0), a Sub-task (-1).
    level: f.issuetype?.hierarchyLevel ?? 0,
    custom: custom.map(({ name, id }) => {
      const value = customValue(f[id]);
      return value ? { name, value, url: /^https?:\/\//i.test(value) ? value : "" } : null;
    }).filter(Boolean),
  };
}

// The epic an issue is under: its parent when that is an Epic (level 1), or for a Sub-task, whose parent is a Story,
// the Story's parent. `known` maps a key to the issue read for it. Only an Epic is a parent here.
export function epicOf(issue, known) {
  if (!issue?.parent || issue.level === 1) return "";
  const parent = known.get(issue.parent);
  if (!parent) return "";
  return parent.level === 1 ? parent.identifier : parent.parent || "";
}

// The issues these keys name, whatever the sprint or assignee: an epic is usually in neither. One key Jira won't
// return fails that search's whole answer, so a failed batch is tried one key at a time.
async function byKey(cfg, keys) {
  const found = new Map();
  const unique = [...new Set(keys.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    try {
      for (const issue of await search(cfg, `key in (${chunk.join(", ")})`)) found.set(issue.identifier, issue);
    } catch (e) {
      // A key Jira won't return fails the batch, so it is tried alone; one it won't return is left out. Any other
      // failure fails the read, so the last good list stands.
      if (e.notConfigured || !/answered 400\b/.test(e.message ?? "")) throw e;
      if (chunk.length === 1) continue;
      for (const key of chunk) {
        try { for (const issue of await search(cfg, `key in (${key})`)) found.set(issue.identifier, issue); } catch {}
      }
    }
  }
  return found;
}

// Gives each ticket the epic it is under, and adds those epics to the list: an epic is usually neither in your sprint
// nor assigned to you, yet it is what its tickets hang from in the sidebar. `read` reads the issues these keys name.
export async function withEpics(cfg, issues, read = byKey) {
  const known = new Map(issues.map((issue) => [issue.identifier, issue]));
  const parentKeys = [...new Set(issues.map((issue) => issue.parent).filter((key) => key && !known.has(key)))];
  for (const [key, issue] of await read(cfg, parentKeys)) known.set(key, issue);
  const resolved = new Map(issues.map((issue) => [issue.identifier, epicOf(issue, known)]));
  const epics = new Set([...resolved.values()].filter(Boolean));
  const missing = [...epics].filter((key) => !known.has(key));
  for (const [key, issue] of await read(cfg, missing)) known.set(key, issue);
  const added = [], listed = new Set(issues.map((issue) => issue.identifier));
  for (const key of epics) {
    const epic = known.get(key);
    if (epic?.level !== 1) continue;
    if (!listed.has(key)) added.push({ ...epic, parent: "" });
  }
  // A ticket hangs from an epic, or from nothing: a parent that isn't a read Epic is no parent here.
  for (const issue of issues) {
    const epic = resolved.get(issue.identifier);
    issue.parent = known.get(epic)?.level === 1 ? epic : "";
  }
  return [...issues, ...added];
}

// openSprints() errors on boards without sprints; that error is surfaced rather than hidden as an empty sprint.
// `linked` are keys agents are linked to by hand (a ticket made for one, say): they are read too, sprint or not. A
// key Jira doesn't know fails the whole search, so that one is tried again without them.
export async function sprintIssues(cfg, linked = []) {
  const base = (cfg?.jql ?? "").trim() || JIRA_JQL;
  let issues;
  if (!linked.length) issues = await search(cfg, base);
  else {
    const [, filter, order = ""] = base.match(/^(.*?)(\s+order\s+by\s+.*)?$/is);
    try { issues = await search(cfg, `(${filter}) OR key in (${linked.join(", ")})${order}`); }
    catch (e) { if (e.notConfigured) throw e; issues = await search(cfg, base); }
  }
  return withEpics(cfg, issues);
}

async function search(cfg, jql) {
  const issues = [];
  const custom = await customFields(cfg), fields = [...FIELDS, ...custom.map((f) => f.id)];
  let token = null;
  for (let page = 0; page < 5; page++) {
    let data;
    try {
      data = await call(cfg, "/rest/api/3/search/jql", {
        method: "POST",
        body: JSON.stringify({ jql, maxResults: 100, fields, ...(token ? { nextPageToken: token } : {}) }),
      });
    } catch (e) {
      // Jira Cloud moved search to /search/jql; a 404/405 means an older deployment, so try the old endpoint once.
      if (page === 0 && /answered (404|405)\b/.test(e.message)) {
        const q = `jql=${encodeURIComponent(jql)}&maxResults=100&fields=${encodeURIComponent(fields.join(","))}`;
        const old = await call(cfg, `/rest/api/3/search?${q}`);
        issues.push(...(old.issues ?? []));
        break;
      }
      throw e;
    }
    issues.push(...(data.issues ?? []));
    if (data.isLast || !data.nextPageToken) break;
    token = data.nextPageToken;
  }
  return issues.map((i) => shape(cfg, i, custom));
}

export async function fullIssue(cfg, key) {
  const id = encodeURIComponent(key);
  const data = await call(cfg, `/rest/api/3/issue/${id}?fields=description`);
  const comments = [];
  let partial = false;
  for (let start = 0; start < 5; start++) {
    const page = await call(cfg, `/rest/api/3/issue/${id}/comment?maxResults=100&startAt=${start * 100}&orderBy=created`);
    comments.push(...(page.comments ?? []));
    if (comments.length >= (page.total ?? comments.length)) break;
    if (start === 4) partial = true;
  }
  return {
    description: adfText(data.fields?.description),
    comments: comments.map((c) => ({ body: adfText(c.body), createdAt: c.created, author: { name: c.author?.displayName ?? "" } })),
    partial,
  };
}

export async function moveToStarted(cfg, key) {
  const id = encodeURIComponent(key);
  const data = await call(cfg, `/rest/api/3/issue/${id}/transitions`);
  const list = data.transitions ?? [];
  const target = list.find((t) => t.to?.statusCategory?.key === "indeterminate" && /progress/i.test(t.to?.name ?? t.name ?? ""))
    ?? list.find((t) => t.to?.statusCategory?.key === "indeterminate");
  if (!target) throw new Error("no transition to a started status");
  await call(cfg, `/rest/api/3/issue/${id}/transitions`, { method: "POST", body: JSON.stringify({ transition: { id: target.id } }) });
  return target.to?.name ?? target.name ?? "In Progress";
}

// Markdown as far as a ticket needs it, in Jira's document format: headings, bullet and numbered lists, paragraphs.
// Emphasis and code marks are dropped, their text kept.
export function toAdf(markdown) {
  const text = (s) => [{ type: "text", text: s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1") }];
  const paragraph = (s) => ({ type: "paragraph", content: text(s) });
  const content = [];
  let list = null, para = [];
  const flush = () => { if (para.length) content.push(paragraph(para.join(" "))); para = []; list = null; };
  for (const raw of String(markdown ?? "").split("\n")) {
    const line = raw.trim();
    const heading = line.match(/^(#{1,6})\s+(.*)$/), bullet = line.match(/^[-*]\s+(.*)$/), numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (!line) flush();
    else if (heading) { flush(); content.push({ type: "heading", attrs: { level: heading[1].length }, content: text(heading[2]) }); }
    else if (bullet || numbered) {
      const type = bullet ? "bulletList" : "orderedList";
      if (para.length || list?.type !== type) { flush(); content.push(list = { type, content: [] }); }
      list.content.push({ type: "listItem", content: [paragraph((bullet ?? numbered)[1])] });
    } else { if (list) flush(); para.push(line); }
  }
  flush();
  return { type: "doc", version: 1, content };
}

// The issue types a project takes for a new issue (not sub-tasks), for the Create ticket dialog.
export async function issueTypes(cfg, project) {
  const data = await call(cfg, `/rest/api/3/issue/createmeta/${encodeURIComponent(project)}/issuetypes`);
  return (data.issueTypes ?? data.values ?? []).filter((t) => !t.subtask).map((t) => t.name);
}

// A new issue, assigned to you.
export async function createIssue(cfg, { project, type, title, description }) {
  const me = await call(cfg, "/rest/api/3/myself");
  const out = await call(cfg, "/rest/api/3/issue", { method: "POST", body: JSON.stringify({ fields: {
    project: { key: project }, issuetype: { name: type }, summary: title, description: toAdf(description), assignee: { accountId: me.accountId } } }) });
  if (!out.key) throw new Error("Jira didn't create the issue");
  return { identifier: out.key, url: `${siteUrl(cfg.site)}/browse/${out.key}` };
}

// A time as Jira's worklogs take and give it: local time with its offset, 2026-12-15T09:00:00.000+0800.
// `offsetMin` is minutes east of UTC.
export function jiraTime(ms, offsetMin = -new Date(ms).getTimezoneOffset()) {
  const d = new Date(ms + offsetMin * 60_000), pad = (n, w = 2) => String(n).padStart(w, "0");
  const sign = offsetMin < 0 ? "-" : "+", abs = Math.abs(offsetMin);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
    + `.${pad(d.getUTCMilliseconds(), 3)}${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
}

const accounts = new Map();
async function myself(cfg) {
  const site = siteUrl(cfg.site);
  if (!accounts.has(site)) accounts.set(site, (await call(cfg, "/rest/api/3/myself")).accountId);
  return accounts.get(site);
}

// Your worklogs on an issue that started at or after `sinceMs`: [{ id, started (ms), seconds }].
async function myWorklogs(cfg, key, sinceMs, accountId) {
  const out = [];
  for (let page = 0; page < 5; page++) {
    const data = await call(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}/worklog?startedAfter=${Math.max(0, Math.floor(sinceMs))}&startAt=${page * 1000}&maxResults=1000`);
    const logs = data.worklogs ?? [];
    for (const w of logs) if (w.author?.accountId === accountId) out.push({ id: w.id, started: Date.parse(w.started), seconds: w.timeSpentSeconds ?? 0 });
    if (!logs.length || (page + 1) * 1000 >= (data.total ?? 0)) break;
  }
  return out;
}

// For the standup's time table, each of these issues: whether it tracks time (it has the `timetracking` field, which
// is {} on one nothing is estimated or logged on yet, and missing where time tracking is off or not on its screens),
// whether it is assigned to you, what is spent and left on it, and what you logged on it since `sinceMs`; with its
// title, state, labels and link for the dialog's rows. A key Jira won't return is left out.
export async function timeInfo(cfg, keys, sinceMs) {
  const accountId = await myself(cfg);
  const unique = [...new Set(keys.filter(Boolean))], found = new Map();
  const read = async (chunk) => {
    const data = await call(cfg, "/rest/api/3/search/jql", { method: "POST", body: JSON.stringify({ jql: `key in (${chunk.join(", ")})`, maxResults: 100, fields: ["summary", "status", "labels", "timetracking", "assignee"] }) });
    for (const i of data.issues ?? []) found.set(i.key, i.fields ?? {});
  };
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    try { await read(chunk); } catch (e) {
      if (!/answered 400\b/.test(e.message ?? "")) throw e;
      for (const key of chunk) await read([key]).catch(() => null);
    }
  }
  const issues = {};
  for (const [key, fields] of found) {
    const tracking = Object.hasOwn(fields, "timetracking"), tt = fields.timetracking ?? {};
    const assignedToMe = Boolean(accountId && fields.assignee?.accountId === accountId);
    const mine = tracking ? await myWorklogs(cfg, key, sinceMs, accountId) : [];
    issues[key] = { title: fields.summary ?? "", state: fields.status?.name ?? "", labels: Array.isArray(fields.labels) ? fields.labels : [],
      url: `${siteUrl(cfg.site)}/browse/${key}`, tracking, assignedToMe, assignee: fields.assignee?.displayName ?? "",
      spentSeconds: tt.timeSpentSeconds ?? 0, remainingSeconds: tt.remainingEstimateSeconds ?? null,
      estimateSeconds: tt.originalEstimateSeconds ?? null, mineSeconds: mine.reduce((sum, w) => sum + w.seconds, 0), mine };
  }
  return { accountId, issues };
}

// A worklog that is already the one asked for: yours, as long, starting within a minute of it. Logging is never sent
// twice for one entry, even after a reload replays the job.
export const sameWorklog = (logs, { seconds, started }) => logs.some((w) => w.seconds === seconds && Math.abs(w.started - started) <= 60_000);

// Logs `seconds` of work on an issue assigned to you from `started` (ms), with the remaining estimate lowered as Jira's
// own Log work does. Refuses an issue not assigned to you; skipped when you have that worklog already. { skipped } or { id }.
export async function logWork(cfg, key, { seconds, started, comment }) {
  if (!(seconds > 0)) throw new Error("nothing to log");
  const accountId = await myself(cfg);
  const issue = await call(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}?fields=assignee`);
  if (!accountId || issue.fields?.assignee?.accountId !== accountId) throw new Error("not assigned to you");
  if (sameWorklog(await myWorklogs(cfg, key, started - 60_000, accountId), { seconds, started })) return { skipped: true };
  const body = { timeSpentSeconds: seconds, started: jiraTime(started), ...(comment ? { comment: toAdf(comment) } : {}) };
  const out = await call(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}/worklog?adjustEstimate=auto`, { method: "POST", body: JSON.stringify(body) });
  return { id: out.id ?? "" };
}

// Sets an issue's parent, or with none clears it. Jira refuses one that isn't a level above the issue.
export async function setParent(cfg, key, parent) {
  await call(cfg, `/rest/api/3/issue/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ fields: { parent: parent ? { key: parent } : null } }) });
}
