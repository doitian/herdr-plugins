// The standup's arithmetic, with no Herdr imports so test/standup.test.mjs runs it under Node: when you and your agents
// were active (spans of transcript timestamps), which ticket that activity was for, how long that is, and the standup
// as Markdown. cc-task.mjs `standup` builds its rows here; the dialog in main.js parses and formats durations with it.

import { onBranch } from "./tasks.js";

export const MINUTE = 60_000;

// Times (ms) as spans of activity: two times at most `gapMs` apart are one span, and each span runs `padMs` past its
// last time, for the reading and thinking after it. [[from, to], …], in order.
export function spans(times, gapMs, padMs) {
  const sorted = [...new Set(times.filter(Number.isFinite))].sort((a, b) => a - b);
  const out = [];
  for (const at of sorted) {
    const last = out[out.length - 1];
    if (last && at - last[2] <= gapMs) last[2] = at;
    else out.push([at, at, at]);
  }
  return out.map(([from, , end]) => [from, end + padMs]);
}

// Several lists of spans as one, overlaps merged: two agents on one ticket at once are that time once.
export function union(lists) {
  const all = lists.flat().filter(([from, to]) => to > from).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [from, to] of all) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export const totalMs = (list) => list.reduce((sum, [from, to]) => sum + (to - from), 0);
// Spans cut to the window, so padding never reaches past now and nothing before `since` is counted.
export const clip = (list, since, until) => list.map(([from, to]) => [Math.max(from, since), Math.min(to, until)]).filter(([from, to]) => to > from);
export const roundUp = (ms, stepMs) => (stepMs > 0 ? Math.ceil(ms / stepMs) * stepMs : ms);

// A duration as you type it, in seconds: "1h 30m", "1h30m", "90m", "1.5h", "45" (minutes). null when it doesn't read.
export function parseDuration(text) {
  const s = String(text ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60);
  const m = s.match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?$/);
  if (!m || (!m[1] && !m[2])) return null;
  return Math.round((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60);
}

// Seconds as Jira writes a duration: "1h 30m", "2h", "45m", "0m".
export function formatDuration(seconds) {
  const minutes = Math.round(Math.max(0, seconds) / 60), h = Math.floor(minutes / 60), m = minutes % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

// What a piece of activity (a run of transcript lines in one folder on one branch) was for: the task an agent in that
// folder was linked to by hand (its `cc.task` label, which wins in the sidebar too; "none" keeps it on no task), else
// the task its branch names, else a ticket key its branch holds with a prefix the trackers use (`prefixes`: a ticket
// finished since, no longer listed, is still the work's), else the task the sidebar has an agent of that folder on
// (`homes`, for a detached HEAD or a branch named after nothing), else nothing. `links` and `homes` map
// "<machine>:<cwd>" to a key; `tasks` are { key, item } with the tracker item onBranch reads, and `slugs` a folder's
// GitHub repos.
export function ticketOf(piece, { links = {}, homes = {}, tasks = [], slugs = {}, prefixes = {} } = {}) {
  const where = `${piece.machine ?? ""}:${piece.cwd ?? ""}`;
  const link = links[where];
  if (link) {
    if (link === "none") return null;
    const wanted = link.toLowerCase();
    return tasks.find((t) => t.key.toLowerCase() === wanted || t.item?.identifier?.toLowerCase() === wanted)?.key ?? null;
  }
  const byBranch = piece.branch ? tasks.find((t) => t.item && onBranch(t.item, piece.branch, slugs[where]))?.key : null;
  if (byBranch) return byBranch;
  const held = keyIn(piece.branch, prefixes);
  if (held) return held;
  return tasks.some((t) => t.item && t.key === homes[where]) ? homes[where] : null;
}

// A task's source as the standup's rules name it: linear, jira, github (issues and reviews), or none for an agent on no
// ticket.
export const sourceName = (item) => (!item ? "none" : item.provider === "review" ? "github" : item.provider);

// Whether a rule names a task: every field the rule sets must match, in any case. `source` is linear, jira, github or
// none; `team` is the start of the key (a Linear team, a Jira project: "SOL" matches SOL-8); `labels` is any one of
// them; `repo` is a GitHub repo, "owner/name" or the name alone. A ticket whose labels aren't known yet (`labels`
// undefined: one the sidebar doesn't list) passes the labels for now: the dialog asks its tracker and decides then.
export function ruleMatches(rule, item) {
  if (!rule || typeof rule !== "object") return false;
  const lower = (v) => String(v ?? "").toLowerCase();
  if (rule.source && lower(rule.source) !== sourceName(item)) return false;
  if (rule.team && (!item || lower(item.identifier).split("-")[0] !== lower(rule.team))) return false;
  if (Array.isArray(rule.labels) && rule.labels.length) {
    if (!item) return false;
    if (item.labels !== undefined) {
      const has = new Set(item.labels.map((l) => lower(typeof l === "string" ? l : l?.name)));
      if (!rule.labels.some((l) => has.has(lower(l)))) return false;
    }
  }
  if (rule.repo) {
    const repo = lower(item?.repo);
    if (!repo || (repo !== lower(rule.repo) && repo.split("/").pop() !== lower(rule.repo))) return false;
  }
  return true;
}

// Whether a task's work is in the standup, by settings' standup.include and standup.exclude. An include rule narrows
// only the sources it is about (a rule without `source` is about all of them): a task of a source no include rule names
// is in. Then any exclude rule that names it takes it out. `item` is null for work on no ticket.
export function included(item, { include = [], exclude = [] } = {}) {
  const rules = (v) => (Array.isArray(v) ? v.filter((r) => r && typeof r === "object") : []);
  const source = sourceName(item);
  const about = rules(include).filter((r) => !r.source || String(r.source).toLowerCase() === source);
  if (about.length && !about.some((r) => ruleMatches(r, item))) return false;
  return !rules(exclude).some((r) => ruleMatches(r, item));
}

// A ticket key a branch or a commit holds as a word, with one of these prefixes ({ SC: "jira" }): sc-12-fix is SC-12.
export function keyIn(text, prefixes = {}) {
  for (const prefix of Object.keys(prefixes)) {
    const m = String(text ?? "").match(new RegExp(`(?:^|[^A-Za-z0-9])(${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})-(\\d+)(?:$|[^0-9])`, "i"));
    if (m) return `${prefix.toUpperCase()}-${m[2]}`;
  }
  return null;
}

// The table's rows, one per task that had activity in the window, most active first, then the activity no task claims
// (`other`). Work on a task settings' rules leave out (`filter`: { include, exclude }) is dropped, not counted as other. `activity` is each machine's answer to cc-task.mjs `activity`: { machine, sessions: [{ agent, file, pieces:
// [{ cwd, branch, at: [ms], person: [ms], text }] }], commits: [{ repo, hash, at, ref, subject }] }.
export function rows(activity, { tasks = [], links = {}, homes = {}, slugs = {}, prefixes = {}, filter = {}, since, until, gapMinutes = 15, padMinutes = 5 }) {
  const gap = gapMinutes * MINUTE, pad = padMinutes * MINUTE;
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const groups = new Map();
  const group = (key) => {
    if (!groups.has(key)) groups.set(key, { key, active: [], you: [], pieces: [], commits: [] });
    return groups.get(key);
  };
  for (const host of activity) {
    for (const session of host.sessions ?? []) {
      for (const p of session.pieces ?? []) {
        const piece = { ...p, machine: host.machine ?? null };
        const g = group(ticketOf(piece, { links, homes, tasks, slugs, prefixes }) ?? "");
        const active = clip(spans(p.at ?? [], gap, pad), since, until), you = clip(spans(p.person ?? [], gap, pad), since, until);
        if (!active.length) continue;
        g.active.push(active);
        g.you.push(you);
        g.pieces.push({ machine: piece.machine, agent: session.agent, cwd: p.cwd, branch: p.branch ?? "", spans: active, text: p.text ?? "", edits: p.edits ?? [] });
      }
    }
    for (const c of host.commits ?? []) {
      const key = tasks.find((t) => t.item && (onBranch(t.item, c.ref, slugs[`${host.machine ?? ""}:${c.cwd}`])
        || new RegExp(`(^|[^A-Za-z0-9])${t.item.identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^0-9])`, "i").test(c.subject)))?.key
        ?? keyIn(c.ref, prefixes) ?? keyIn(c.subject, prefixes) ?? "";
      group(key).commits.push({ ...c, machine: host.machine ?? null });
    }
  }
  // A key only a branch held is a ticket no longer listed: its tracker is its prefix's, and its labels are unknown.
  const itemOf = (key) => byKey.get(key)?.item ?? { provider: prefixes[key.split("-")[0]] ?? "", identifier: key };
  for (const key of [...groups.keys()]) if (!included(key ? itemOf(key) : null, filter)) groups.delete(key);
  const out = [];
  let other = null;
  for (const g of groups.values()) {
    const active = union(g.active), you = union(g.you);
    const row = { key: g.key, activeMs: totalMs(active), youMs: totalMs(you), spans: active, youSpans: you, lastEnd: active.length ? active[active.length - 1][1] : 0,
      pieces: g.pieces.sort((a, b) => a.spans[0][0] - b.spans[0][0]), commits: g.commits.sort((a, b) => a.at - b.at) };
    if (!g.key) { other = { ...row, ...reposOf(g, slugs, null) }; continue; }
    const t = byKey.get(g.key), item = itemOf(g.key);
    out.push({ ...row, ...reposOf(g, slugs, item), title: t?.title ?? "", provider: item.provider, url: item.url ?? "", state: item.state ?? "", unlisted: !t });
  }
  out.sort((a, b) => b.activeMs - a.activeMs || a.key.localeCompare(b.key));
  return { rows: out, other, wallMs: totalMs(union(groups.size ? [...groups.values()].flatMap((g) => g.active) : [])) };
}

// A finished Linear ticket may only get its title and labels in the dialog. Count mentions there, after filtering,
// without giving the same transcripts to two standup writers or changing the report's wall time.
export function timeRows(rows, { jira = [], jiraProjects = [], meta, filter = {}, ignore = [] } = {}) {
  const issues = new Map(jira.map((item) => [item.identifier, item]));
  const projects = new Set(jiraProjects);
  for (const key of issues.keys()) projects.add(key.split("-")[0]);
  for (const r of rows) if (r.provider === "jira") projects.add(r.key.split("-")[0]);
  const shown = rows.map((r) => {
    const known = meta?.issues?.[r.key] ?? meta?.linear?.[r.key];
    return known ? { ...r, title: r.title || known.title, url: r.url || known.url, state: r.state || known.state, labels: known.labels } : r;
  }).filter((r) => !r.unlisted || included({ provider: r.provider, identifier: r.key, labels: r.labels }, filter));
  const mentions = new Map();
  for (const r of shown) {
    if (r.provider === "jira" || !r.activeMs) continue;
    for (const key of new Set(r.title?.toUpperCase().match(/\b[A-Z][A-Z0-9]*-\d+\b/g))) {
      if (!projects.has(key.split("-")[0])) continue;
      if (!mentions.has(key)) mentions.set(key, []);
      mentions.get(key).push(r);
    }
  }
  if (!mentions.size) return shown;
  const byKey = new Map(shown.map((r) => [r.key, r]));
  for (const [key, sources] of mentions) {
    let target = byKey.get(key);
    if (!target) {
      if (ignore.some((id) => String(id).trim().toUpperCase() === key) || rows.some((r) => r.key === key)) continue;
      const issue = meta?.issues?.[key] ?? issues.get(key);
      if (!included({ provider: "jira", identifier: key, labels: issue?.labels }, filter)) continue;
      target = { key, provider: "jira", title: issue?.title ?? "", url: issue?.url ?? "", state: issue?.state ?? "",
        unlisted: !issues.has(key), pieces: [], commits: [], spans: [], youSpans: [], youMs: 0 };
    }
    if (target.provider !== "jira") continue;
    const all = [target, ...sources], spans = union(all.map((r) => r.spans));
    // Older saved reports have only the You total, not the intervals needed to merge it.
    const youSpans = all.every((r) => r.youSpans) ? union(all.map((r) => r.youSpans)) : null;
    const pieces = [...target.pieces, ...sources.flatMap((r) => r.pieces.map((p) => ({ ...p, via: r.key })))];
    byKey.set(key, { ...target, spans, activeMs: totalMs(spans), lastEnd: spans[spans.length - 1][1],
      youSpans, youMs: youSpans ? totalMs(youSpans) : target.youMs, pieces: pieces.sort((a, b) => a.spans[0][0] - b.spans[0][0]) });
  }
  return [...byKey.values()].sort((a, b) => b.activeMs - a.activeMs || a.key.localeCompare(b.key));
}

export const canLog = (info) => Boolean(info?.tracking && info?.assignedToMe);

export function noLogReason(row, meta, { pending = false, sources = {} } = {}) {
  if (row.provider !== "jira") return sources[row.provider] ?? "";
  if (!meta) return "…";
  if (meta.ready === false) return "";
  const info = meta.issues?.[row.key];
  if (!info && pending) return "…";
  if (info && !info.assignedToMe) return "not assigned";
  return "no time tracking";
}

// The repos a row's work was in, for linking the PRs its lines name: `slugs` (owner/name, as GitHub has them) from its
// folders' remotes and a GitHub ticket's own repo, `repos` the names alone, with those of the repos it committed to.
function reposOf(g, slugs, item) {
  const owned = new Set([...g.pieces.flatMap((p) => slugs[`${p.machine ?? ""}:${p.cwd}`] ?? []), ...(item?.repo ? [item.repo] : [])]);
  return { slugs: [...owned], repos: [...new Set([...[...owned].map((x) => x.split("/").pop()), ...g.commits.map((c) => c.repo)])] };
}

// A line of the standup with the PRs it names as Markdown links: [#4973](https://github.com/…/pull/4973). A number is
// a PR when the line says so ("PR #12", "PRs #12, #14 and #15") or names the repo of a PR of that number; `prs` are
// those GitHub gave cc-sync ({ number, repo: "owner/name", url }), and the row's own repos (`repos`, `slugs`) say which
// of several is meant. One the line calls a PR that none of them has links to the row's repo when it has just one. A
// bare number nobody calls a PR (a ticket's #123) is left as it is.
export function linkPrs(text, { prs = [], repos = [], slugs = [] } = {}) {
  // "PR 4964", as the writer sometimes has it, is PR #4964.
  text = text.replace(/\b(PRs?)\s+(\d+)\b/g, "$1 #$2");
  const said = new Set();
  for (const m of text.matchAll(/\bPRs?\s*#\d+(?:\s*(?:,|and|&)\s*#\d+)*/gi)) for (const n of m[0].matchAll(/#(\d+)/g)) said.add(n[1]);
  const lower = text.toLowerCase(), mine = new Set(repos.map((r) => r.toLowerCase()));
  const name = (pr) => String(pr.repo ?? "").split("/").pop().toLowerCase();
  return text.replace(/(^|[^\w[/#])#(\d+)\b/g, (whole, before, n) => {
    const all = prs.filter((pr) => String(pr.number) === n && pr.url);
    const named = all.find((pr) => name(pr) && new RegExp(`(^|[^\\w-])${name(pr).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\w-]|$)`).test(lower));
    const pick = named ?? (said.has(n) ? all.find((pr) => mine.has(name(pr))) ?? (all.length === 1 ? all[0] : null) : null);
    const url = pick?.url ?? (said.has(n) && slugs.length === 1 ? `https://github.com/${slugs[0]}/pull/${n}` : "");
    return url ? `${before}[#${n}](${url})` : whole;
  });
}

// A line with the ticket keys it names as Markdown links to those tickets: "SC-12" is [SC-12](https://…/browse/SC-12).
// `urls` maps a key to its ticket's link; a key it lacks, one inside a link already, or one that runs on (SC-123 is
// not SC-12, and sc-12-fix is a branch) is left as it is.
export function linkKeys(text, urls = {}) {
  const keys = Object.keys(urls).filter((k) => urls[k]).sort((a, b) => b.length - a.length);
  if (!keys.length) return text;
  const pattern = new RegExp(`(\\[[^\\]]*\\]\\([^)]*\\))|(^|[^\\w-])(${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-])`, "gi");
  return text.replace(pattern, (whole, linked, before, key) => {
    if (linked) return linked;
    const url = urls[keys.find((k) => k.toLowerCase() === key.toLowerCase())];
    return `${before}[${key}](${url})`;
  });
}

// The standup as Markdown, from each row's own answer ({ done, next, blockers }): what was done per task, what is next,
// and what is in the way. A row with nothing to say is left out; the agents' work on no task is "Other". Each ticket's
// key links to it, in its heading, before its blockers and wherever a line names it; the PRs the lines name link too.
export function standupMarkdown(rows, other, prs = []) {
  const said = [...rows, ...(other ? [{ ...other, key: "", title: "Other" }] : [])].filter((r) => r.done?.length || r.next?.length || r.blockers?.length);
  const urls = Object.fromEntries(rows.filter((r) => r.key && r.url).map((r) => [r.key, r.url]));
  const key = (r) => (urls[r.key] ? `[${r.key}](${urls[r.key]})` : r.key);
  const name = (r) => (r.key ? `**${key(r)}** ${r.title}`.trim() : "**Other**");
  const link = (r) => (line) => linkKeys(linkPrs(line, { prs, repos: r.repos ?? [], slugs: r.slugs ?? [] }), urls);
  const lines = ["### Done"];
  for (const r of said.filter((r) => r.done?.length)) lines.push(`- ${name(r)}`, ...r.done.map(link(r)).map((d) => `  - ${d}`));
  if (!said.some((r) => r.done?.length)) lines.push("- Nothing recorded.");
  lines.push("", "### Next");
  for (const r of said.filter((r) => r.next?.length)) lines.push(`- ${name(r)}`, ...r.next.map(link(r)).map((d) => `  - ${d}`));
  if (!said.some((r) => r.next?.length)) lines.push("- Nothing planned yet.");
  lines.push("", "### Blockers");
  const blockers = said.flatMap((r) => (r.blockers ?? []).map(link(r)).map((b) => `- ${r.key ? `${key(r)}: ` : ""}${b}`));
  lines.push(...(blockers.length ? blockers : ["- None."]));
  return lines.join("\n");
}
