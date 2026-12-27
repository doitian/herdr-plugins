#!/usr/bin/env node
// Compare Command Center's command-center.json on this computer and the hc machines, and write chosen values back.
// See ../SKILL.md.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `usage: node sync.mjs pull [--out DIR] [--machine NAME]...
       node sync.mjs apply PLAN.json [--out DIR]

  pull            read each machine's command-center.json and installed mods/cc-sync/settings.js,
                  write DIR/report.md (no secrets) and DIR/snapshot.json (0600, has secrets)
  apply PLAN      write the plan's values to the machines in DIR/snapshot.json, backing each file up first
  --out DIR       where the snapshot and report go (default: <tmp>/cc-config-sync)
  --machine NAME  only this machine ("local" for this one); repeatable`;

// Each machine's own keys and name: left out of the report, refused in a plan and never changed by apply.
const PER_MACHINE = ['linear.apiKey', 'jira.apiToken', 'notes.machine'];
const isPerMachine = (path) => PER_MACHINE.some((p) => path === p || path.startsWith(`${p}.`));
const SECRET = /apiKey|apiToken/;
// Maps whose keys are the user's, compared whole (as in settings.js).
const OWN_MAPS = new Set(['models', 'branch.overrides', 'notes.machines']);
const BACKUP = '.before-sync';
const REMOTE_HOME = 'printf %s "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"';

function parseArgs(argv) {
  const opts = { cmd: argv[0], plan: null, out: join(tmpdir(), 'cc-config-sync'), machines: [] };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    const value = () => (i + 1 < argv.length ? argv[++i] : die(`${a} needs a value`));
    if (a === '--out') opts.out = value();
    else if (a === '--machine') opts.machines.push(value());
    else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
    else if (opts.cmd === 'apply' && !opts.plan && !a.startsWith('-')) opts.plan = a;
    else die(`unknown argument: ${a}\n${USAGE}`);
  }
  if (!['pull', 'apply'].includes(opts.cmd)) die(USAGE);
  if (opts.cmd === 'apply' && !opts.plan) die(`apply needs a plan file\n${USAGE}`);
  return opts;
}

function die(msg) {
  console.error(msg);
  process.exit(2);
}

// Run argv on a machine. Remote machines go through `hc exec`, whose JSON output carries base64 stdout/stderr.
function run(machine, argv, { input, timeout = 60 } = {}) {
  const hcArgs = ['exec', '--json', '--on', machine, '--timeout', String(timeout)];
  if (input !== undefined) hcArgs.push('-i');
  const r = spawnSync('hc', [...hcArgs, '--', ...argv], { input, encoding: 'utf8', timeout: (timeout + 30) * 1000, windowsHide: true });
  if (r.error) return { code: -1, stdout: '', stderr: r.error.message };
  try {
    const j = JSON.parse(r.stdout);
    const dec = (b) => Buffer.from(b || '', 'base64').toString('utf8');
    return { code: j.timed_out ? -1 : (j.code ?? -1), stdout: dec(j.stdout), stderr: dec(j.stderr) };
  } catch {
    return { code: -1, stdout: '', stderr: (r.stderr || r.stdout || '').trim() };
  }
}

function appHome(machine) {
  if (machine === 'local') return (process.env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app')).replace(/\\/g, '/');
  const r = run(machine, ['sh', '-c', REMOTE_HOME]);
  if (r.code !== 0 || !r.stdout) throw new Error(r.stderr.trim() || `no answer (exit ${r.code})`);
  return r.stdout;
}

// The file's text, or null when it doesn't exist.
function readText(machine, path) {
  if (machine === 'local') return existsSync(path) ? readFileSync(path, 'utf8') : null;
  const r = run(machine, ['sh', '-c', 'test -f "$1" || exit 3; cat "$1"', 'sh', path]);
  if (r.code === 3) return null;
  if (r.code !== 0) throw new Error(r.stderr.trim() || `cat ${path}: exit ${r.code}`);
  return r.stdout;
}

// Writing into the existing file keeps its mode (0600) and owner.
function writeText(machine, path, text) {
  if (machine === 'local') return writeFileSync(path, text);
  const r = run(machine, ['sh', '-c', 'cat > "$1"', 'sh', path], { input: text });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `write ${path}: exit ${r.code}`);
}

function backup(machine, path, text) {
  if (machine === 'local') return writeFileSync(path + BACKUP, text, { mode: 0o600 });
  const r = run(machine, ['cp', '-p', path, path + BACKUP]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `backup ${path}: exit ${r.code}`);
}

// `hc machine ls` exits non-zero when a machine is unreachable, but still prints the list.
function listMachines(only) {
  const r = spawnSync('hc', ['machine', 'ls', '--json'], { encoding: 'utf8', windowsHide: true });
  let list = [];
  try { list = JSON.parse(r.stdout).machines ?? []; } catch { die(`hc machine ls failed: ${(r.stderr || r.stdout || '').trim()}`); }
  const all = [{ name: 'local', reachable: true }, ...list.map((m) => ({ name: m.name, reachable: m.state === 'connected', why: m.why || m.state }))];
  return only.length ? all.filter((m) => only.includes(m.name)) : all;
}

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

function flatten(o, at = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    const p = at ? `${at}.${k}` : k;
    if (isObject(v) && !OWN_MAPS.has(p) && Object.keys(v).length) flatten(v, p, out);
    else out[p] = v;
  }
  return out;
}

function getPath(o, path) {
  return path.split('.').reduce((v, k) => (isObject(v) && Object.hasOwn(v, k) ? v[k] : undefined), o);
}

function setPath(o, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  for (const k of keys) o = isObject(o[k]) ? o[k] : (o[k] = {});
  o[last] = structuredClone(value);
}

function removePath(o, path) {
  const keys = path.split('.');
  const last = keys.pop();
  const parent = keys.reduce((v, k) => (isObject(v) ? v[k] : undefined), o);
  if (isObject(parent)) delete parent[last];
}

// A plan can name a parent (`linear`, `notes`), which would carry these along with it.
function keepPerMachine(o, was) {
  for (const p of PER_MACHINE) {
    const v = getPath(was, p);
    if (v === undefined) removePath(o, p);
    else setPath(o, p, v);
  }
}

const short = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8);

// Each distinct installed settings.js, imported from a copy in the out folder.
async function loadVersions(snap, out) {
  const versions = new Map();
  for (const [name, m] of Object.entries(snap.machines)) {
    if (!m.mods) continue;
    const id = short(m.mods);
    if (!versions.has(id)) {
      const file = join(out, `settings-${id}.mjs`);
      writeFileSync(file, m.mods);
      versions.set(id, { id, machines: [], mod: await import(pathToFileURL(file).href) });
    }
    versions.get(id).machines.push(name);
  }
  return [...versions.values()];
}

const cell = (path, v) => {
  if (v === undefined) return '(absent)';
  if (SECRET.test(path) && typeof v === 'string') return v ? `…${v.slice(-4)}` : '`""`';
  return '`' + JSON.stringify(v).replace(/\|/g, '\\|') + '`';
};

async function pull(opts) {
  mkdirSync(opts.out, { recursive: true });
  const snap = { at: new Date().toISOString(), machines: {}, skipped: {} };
  for (const m of listMachines(opts.machines)) {
    if (!m.reachable) { snap.skipped[m.name] = m.why; continue; }
    try {
      const home = appHome(m.name);
      const path = `${home}/command-center.json`;
      const text = readText(m.name, path);
      if (text === null) { snap.skipped[m.name] = `no ${path}`; continue; }
      snap.machines[m.name] = { path, text, mods: readText(m.name, `${home}/mods/cc-sync/settings.js`) };
    } catch (e) {
      snap.skipped[m.name] = String(e.message ?? e);
    }
  }
  writeFileSync(join(opts.out, 'snapshot.json'), JSON.stringify(snap, null, 2), { mode: 0o600 });

  const names = Object.keys(snap.machines);
  const parsed = {};
  const lines = [`# command-center.json across machines`, '', `Pulled ${snap.at}.`, '', '## Machines', ''];
  for (const n of names) {
    const m = snap.machines[n];
    try { parsed[n] = JSON.parse(m.text); } catch (e) { lines.push(`- **${n}: not valid JSON, left out**: ${e.message}`); }
    lines.push(`- ${n}: \`${m.path}\`, mods ${m.mods ? short(m.mods) : 'not installed'}`);
  }
  for (const [n, why] of Object.entries(snap.skipped)) lines.push(`- ${n}: skipped (${why})`);
  const ok = names.filter((n) => parsed[n]);

  const versions = await loadVersions(snap, opts.out);
  if (versions.length > 1) {
    lines.push('', '## Installed mods differ', '');
    for (const v of versions) lines.push(`- ${v.id} on ${v.machines.join(', ')}: ${Object.keys(flatten(v.mod.DEFAULTS)).length} options`);
  }

  const obsolete = [], partial = [], missing = [];
  for (const n of ok) {
    const removedBy = new Map();
    for (const v of versions) for (const p of v.mod.settleSettings(parsed[n]).removed) removedBy.set(p, [...(removedBy.get(p) ?? []), v]);
    for (const [p, vs] of removedBy) {
      if (isPerMachine(p)) continue;
      if (vs.length === versions.length) obsolete.push(`- ${n}: \`${p}\``);
      else partial.push(`- ${n}: \`${p}\`, read by the mods on ${versions.filter((v) => !vs.includes(v)).flatMap((v) => v.machines).join(', ')}`);
    }
    const own = versions.find((v) => v.machines.includes(n));
    for (const p of own?.mod.settleSettings(parsed[n]).added ?? []) if (!isPerMachine(p)) missing.push(`- ${n}: \`${p}\``);
  }
  const section = (title, items) => items.length && lines.push('', `## ${title}`, '', ...items);
  section('Obsolete: no installed mods read these', obsolete);
  section('Read only by some installed mods (newer or older versions)', partial);
  section("Missing: the machine's next install adds these with defaults", missing);

  const flat = Object.fromEntries(ok.map((n) => [n, flatten(parsed[n])]));
  const keys = [...new Set(ok.flatMap((n) => Object.keys(flat[n])))].filter((k) => !isPerMachine(k));
  const same = [];
  let i = 0;
  lines.push('', '## Differences');
  for (const k of keys) {
    const vals = ok.map((n) => flat[n][k]);
    if (new Set(vals.map((v) => JSON.stringify(v))).size === 1) { same.push(`\`${k}\``); continue; }
    lines.push('', `### ${++i}. \`${k}\``, '');
    lines.push(`| ${ok.join(' | ')} |`, `|${ok.map(() => '---').join('|')}|`, `| ${vals.map((v) => cell(k, v)).join(' | ')} |`);
  }
  if (!i) lines.push('', 'None.');
  section('Same everywhere', [same.join(', ')]);

  const report = join(opts.out, 'report.md');
  writeFileSync(report, lines.join('\n') + '\n');
  console.log(`report: ${report}\nsnapshot: ${join(opts.out, 'snapshot.json')}\nmachines: ${ok.join(', ') || 'none'}`);
  for (const [n, why] of Object.entries(snap.skipped)) console.log(`skipped ${n}: ${why}`);
  console.log(`differences: ${i}, obsolete: ${obsolete.length}, partly read: ${partial.length}, missing: ${missing.length}`);
}

// plan: { set: {path: value}, from: {path: machine}, remove: [path], machines: {name: {set, remove}}, only: [name] }
function apply(opts) {
  const plan = JSON.parse(readFileSync(opts.plan, 'utf8'));
  const snap = JSON.parse(readFileSync(join(opts.out, 'snapshot.json'), 'utf8'));
  const paths = (part) => [...Object.keys(part.set ?? {}), ...Object.keys(part.from ?? {}), ...(part.remove ?? [])];
  for (const p of [plan, ...Object.values(plan.machines ?? {})].flatMap(paths)) {
    if (isPerMachine(p)) die(`${p} belongs to each machine and is never synced: take it out of the plan`);
  }
  const shared = { ...plan.set };
  for (const [p, src] of Object.entries(plan.from ?? {})) {
    if (!snap.machines[src]) die(`from ${src}: not in the snapshot`);
    const v = getPath(JSON.parse(snap.machines[src].text), p);
    if (v === undefined) die(`from ${src}: it has no ${p}`);
    shared[p] = v;
  }
  for (const n of Object.keys(plan.machines ?? {})) if (!snap.machines[n]) die(`machines.${n}: not in the snapshot`);

  let failed = false;
  for (const [n, m] of Object.entries(snap.machines)) {
    if (plan.only && !plan.only.includes(n)) continue;
    try {
      const now = readText(n, m.path);
      if (now !== m.text) { console.log(`SKIP ${n}: the file changed since the pull; pull again`); failed = true; continue; }
      const o = JSON.parse(now);
      for (const [p, v] of Object.entries(shared)) setPath(o, p, v);
      for (const p of plan.remove ?? []) removePath(o, p);
      for (const [p, v] of Object.entries(plan.machines?.[n]?.set ?? {})) setPath(o, p, v);
      for (const p of plan.machines?.[n]?.remove ?? []) removePath(o, p);
      keepPerMachine(o, JSON.parse(now));
      const text = JSON.stringify(o, null, 2) + '\n';
      if (text === now) { console.log(`same ${n}: nothing to change`); continue; }
      backup(n, m.path, now);
      writeText(n, m.path, text);
      if (readText(n, m.path) !== text) throw new Error('read back differs from what was written');
      console.log(`ok   ${n}: ${m.path} (was kept as ${m.path}${BACKUP})`);
    } catch (e) {
      console.log(`FAIL ${n}: ${e.message ?? e}`);
      failed = true;
    }
  }
  for (const [n, why] of Object.entries(snap.skipped ?? {})) console.log(`SKIP ${n}: not pulled (${why})`);
  process.exit(failed ? 1 : 0);
}

const opts = parseArgs(process.argv.slice(2));
if (opts.cmd === 'pull') await pull(opts);
else apply(opts);
