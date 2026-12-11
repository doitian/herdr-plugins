#!/usr/bin/env node
// Clean up git worktrees left behind by closed herdr-core (hc) terminals.
// Dry run by default; --apply carries out the plan. See ../SKILL.md.

import { spawnSync } from 'node:child_process';

const USAGE = `usage: node cleanup.mjs [--apply] [--only PATH]... [--force PATH]... [--machine NAME]...
                         [--since DURATION] [--keep-remote] [--json]

  --apply          carry out the plan (default: print it only)
  --only PATH      only this worktree; repeatable (apply exactly what was approved)
  --force PATH     also clean this blocked worktree (dirty, unpushed, guessed)
  --machine NAME   only this machine ("local" for this one); repeatable
  --since DUR      only worktrees whose last terminal closed within DUR (30m, 12h, 7d)
  --keep-remote    never delete remote branches
  --json           print the plan or the results as JSON`;

function parseArgs(argv) {
  const opts = { apply: false, only: [], force: [], machines: [], since: null, keepRemote: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) die(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--apply') opts.apply = true;
    else if (a === '--only') opts.only.push(value());
    else if (a === '--force') opts.force.push(value());
    else if (a === '--machine') opts.machines.push(value());
    else if (a === '--since') opts.since = parseDuration(value());
    else if (a === '--keep-remote') opts.keepRemote = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
    else die(`unknown argument: ${a}\n${USAGE}`);
  }
  return opts;
}

function parseDuration(s) {
  const m = /^(\d+)\s*([smhdw])$/.exec(s);
  if (!m) die(`bad duration: ${s} (use e.g. 30m, 12h, 7d)`);
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[m[2]];
  return Number(m[1]) * unit;
}

function die(msg) {
  console.error(msg);
  process.exit(2);
}

// Run argv on a machine. Remote machines go through `hc exec`, whose JSON
// output carries base64 stdout/stderr.
function run(machine, argv, { cwd, timeout = 60 } = {}) {
  if (machine === 'local') {
    const r = spawnSync(argv[0], argv.slice(1), {
      cwd, encoding: 'utf8', timeout: timeout * 1000, windowsHide: true,
    });
    if (r.error) return { code: -1, stdout: '', stderr: r.error.message };
    return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
  }
  const hcArgs = ['exec', '--json', '--on', machine, '--timeout', String(timeout)];
  if (cwd) hcArgs.push('--cwd', cwd);
  const r = spawnSync('hc', [...hcArgs, '--', ...argv], {
    encoding: 'utf8', timeout: (timeout + 30) * 1000, windowsHide: true,
  });
  if (r.error) return { code: -1, stdout: '', stderr: r.error.message };
  try {
    const j = JSON.parse(r.stdout);
    const dec = (b) => Buffer.from(b || '', 'base64').toString('utf8');
    return { code: j.timed_out ? -1 : (j.code ?? -1), stdout: dec(j.stdout), stderr: dec(j.stderr) };
  } catch {
    return { code: -1, stdout: '', stderr: (r.stderr || r.stdout || '').trim() };
  }
}

function hcJson(args) {
  const r = run('local', ['hc', ...args, '--json']);
  if (r.code !== 0) throw new Error(`hc ${args.join(' ')} failed: ${r.stderr.trim()}`);
  return JSON.parse(r.stdout);
}

const out = (r) => r.stdout.trim();

const normPath = (p) => p.replace(/\\/g, '/').replace(/(.)\/+$/, '$1');
// Windows paths compare case-insensitively; remote machines here are Unix.
const pathKey = (machine, p) => {
  const n = normPath(p);
  return machine === 'local' && process.platform === 'win32' ? n.toLowerCase() : n;
};
const isInside = (machine, child, parent) => {
  const c = pathKey(machine, child);
  const p = pathKey(machine, parent);
  return c === p || c.startsWith(p + '/');
};
const baseName = (p) => normPath(p).split('/').pop();
const machineOf = (address) => (address.includes('/') ? address.split('/')[0] : 'local');

const PROTECTED_BRANCHES = new Set(['main', 'master', 'develop', 'trunk']);

function mainWorktree(machine, dir) {
  const r = run(machine, ['git', '-C', dir, 'worktree', 'list', '--porcelain']);
  if (r.code !== 0) return null;
  const entries = [];
  let cur = null;
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('worktree ')) entries.push((cur = { path: line.slice(9) }));
    else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).replace(/^refs\/heads\//, '');
    else if (cur && line.startsWith('prunable')) cur.prunable = true;
  }
  return { main: entries[0]?.path, entries };
}

// Resolve a terminal folder to its git checkout: { top, main, linked } or
// { gone: true } when the folder no longer resolves.
const resolveCache = new Map();
function resolveCheckout(machine, cwd) {
  const k = machine + '\0' + pathKey(machine, cwd);
  if (resolveCache.has(k)) return resolveCache.get(k);
  let res;
  const r = run(machine, ['git', '-C', cwd, 'rev-parse', '--path-format=absolute',
    '--show-toplevel', '--git-dir', '--git-common-dir']);
  if (r.code !== 0) {
    res = /cannot change to|no such file|not a directory/i.test(r.stderr) ? { gone: true } : { notGit: true };
  } else {
    const [top, gitDir, common] = out(r).split(/\r?\n/);
    const linked = pathKey(machine, gitDir) !== pathKey(machine, common);
    const wt = linked ? mainWorktree(machine, top) : null;
    res = { top, linked, main: linked ? wt?.main : top };
  }
  resolveCache.set(k, res);
  return res;
}

// A vanished folder: find its repo's main checkout among other terminals'
// folders on that machine (herdr lays worktrees out as <dir>/<repo>/<branch>).
function resolveGone(machine, cwd, allCwds) {
  const parts = normPath(cwd).split('/');
  const name = parts.at(-1);
  const repo = parts.at(-2);
  for (const other of allCwds) {
    const c = resolveCheckout(machine, other);
    if (!c.main || c.linked || baseName(c.main) !== repo) continue;
    const wt = mainWorktree(machine, c.main);
    const entry = wt?.entries.find((e) => pathKey(machine, e.path) === pathKey(machine, cwd));
    if (entry) return { top: cwd, main: c.main, branch: entry.branch ?? null, gone: true, registered: true };
    const ref = run(machine, ['git', '-C', c.main, 'show-ref', '--verify', '--quiet', `refs/heads/${name}`]);
    if (ref.code === 0) return { top: cwd, main: c.main, branch: name, gone: true, guessed: true };
    // Local branch already deleted: the remote one may still linger.
    const remotes = gitLine(machine, c.main, ['remote'])?.split('\n') ?? [];
    if (remotes.includes('origin')) {
      const ls = run(machine, ['git', '-C', c.main, 'ls-remote', '--heads', 'origin', `refs/heads/${name}`]);
      if (ls.code === 0 && out(ls)) return { top: cwd, main: c.main, branch: name, gone: true, guessed: true };
    }
    return null;
  }
  return null;
}

function gitLine(machine, main, args) {
  const r = run(machine, ['git', '-C', main, ...args]);
  return r.code === 0 ? out(r) : null;
}

function prsFor(machine, main, branch) {
  const argv = ['gh', 'pr', 'list', '--head', branch, '--state', 'all',
    '--json', 'number,state,url,headRefOid', '--limit', '20'];
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    last = run(machine, argv, { cwd: main, timeout: 60 });
    if (last.code === 0) {
      try { return { prs: JSON.parse(last.stdout) }; } catch { /* retry */ }
    }
  }
  return { error: (last.stderr || last.stdout).trim().split('\n')[0] || 'gh failed' };
}

const mbxCache = new Map();
function hasMbx(machine) {
  if (!mbxCache.has(machine)) mbxCache.set(machine, run(machine, ['mbx', '--version']).code === 0);
  return mbxCache.get(machine);
}

function inspect(c, opts) {
  const { machine, top, main } = c;
  const blockers = [];
  const notes = [];
  const actions = [];
  const forcedByUser = opts.force.some((f) => isInside(machine, f, top));
  let dirty = false;

  if (!c.gone) {
    const st = run(machine, ['git', '-C', top, 'status', '--porcelain']);
    if (st.code !== 0) blockers.push(`git status failed: ${st.stderr.trim()}`);
    else if (out(st)) {
      dirty = true;
      blockers.push(`uncommitted changes (${out(st).split('\n').length} paths)`);
    }
    c.branch = gitLine(machine, top, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    if (!c.branch) notes.push('detached HEAD: no branch to delete');
  }
  if (c.guessed) blockers.push(`folder is gone; branch "${c.branch}" guessed from its name`);

  const mainBranch = gitLine(machine, main, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  let branch = c.branch;
  if (branch && (PROTECTED_BRANCHES.has(branch) || branch === mainBranch)) {
    notes.push(`branch ${branch} is protected or checked out in the main repo: kept`);
    branch = null;
  }
  if (branch) {
    const other = mainWorktree(machine, main)?.entries.find(
      (e) => e.branch === branch && pathKey(machine, e.path) !== pathKey(machine, top));
    if (other) {
      notes.push(`branch ${branch} is also checked out at ${other.path}: kept`);
      branch = null;
    }
  }

  const hasFile = (dir, rev) => run(machine, ['git', '-C', dir, 'cat-file', '-e', `${rev}:Cargo.toml`]).code === 0;
  c.cargo = c.gone
    ? !!c.branch && (hasFile(main, `refs/heads/${c.branch}`) || hasFile(main, `refs/remotes/origin/${c.branch}`))
    : hasFile(top, 'HEAD');
  if (c.cargo) {
    if (hasMbx(machine)) actions.push({ kind: 'mbx', argv: ['mbx', 'clean', top], cwd: main, timeout: 600, soft: true });
    else notes.push('cargo project, but mbx is not installed on this machine');
  }

  if (!c.gone) {
    const force = forcedByUser && dirty;
    actions.push({ kind: 'worktree', argv: ['git', '-C', main, 'worktree', 'remove', ...(force ? ['--force'] : []), top] });
  } else if (c.registered) {
    actions.push({ kind: 'worktree', argv: ['git', '-C', main, 'worktree', 'prune'] });
  }

  if (branch) {
    c.sha = gitLine(machine, main, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
    const remote = gitLine(machine, main, ['config', `branch.${branch}.remote`])
      || (gitLine(machine, main, ['remote'])?.split('\n').includes('origin') ? 'origin' : null);
    const remoteBranch = (gitLine(machine, main, ['config', `branch.${branch}.merge`]) || branch)
      .replace(/^refs\/heads\//, '');
    c.remote = remote;
    c.remoteBranch = remoteBranch;

    const pr = prsFor(machine, main, remoteBranch);
    c.prs = pr.prs ?? null;
    if (pr.error) notes.push(`PR lookup failed (${pr.error}): remote branch kept`);
    const prAtHead = c.prs?.some((p) => p.headRefOid === c.sha);

    const unpushed = Number(gitLine(machine, main, ['rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes']) ?? 0);
    if (unpushed > 0 && !prAtHead) blockers.push(`${unpushed} commit(s) on ${branch} are on no remote`);

    if (c.sha) actions.push({ kind: 'branch', argv: ['git', '-C', main, 'branch', '-D', branch] });

    if (remote && !opts.keepRemote) {
      const ls = run(machine, ['git', '-C', main, 'ls-remote', '--heads', remote, `refs/heads/${remoteBranch}`], { timeout: 60 });
      if (ls.code !== 0) notes.push(`could not reach ${remote}: remote branch kept`);
      else if (!out(ls)) notes.push(`no ${remote}/${remoteBranch} on the remote`);
      else if (c.prs && c.prs.length === 0) {
        const head = gitLine(machine, main, ['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`]);
        const ahead = head ? gitLine(machine, main, ['rev-list', '--count', `refs/remotes/${remote}/${remoteBranch}`, '--not', head]) : null;
        if (ahead && Number(ahead) > 0) notes.push(`${remote}/${remoteBranch} has ${ahead} commit(s) not on ${head}`);
        actions.push({ kind: 'remote', argv: ['git', '-C', main, 'push', remote, '--delete', remoteBranch], timeout: 120 });
      } else if (c.prs?.length) {
        notes.push(`PR ${c.prs.map((p) => `#${p.number} ${p.state.toLowerCase()}`).join(', ')}: remote branch kept`);
      }
    }
  }

  c.blockers = blockers;
  c.notes = notes;
  c.actions = actions;
  c.forced = blockers.length > 0 && forcedByUser;
  c.status = blockers.length === 0 ? 'ready' : c.forced ? 'forced' : 'blocked';
  return c;
}

function collect(opts) {
  const ls = hcJson(['ls', '--all']);
  const reachable = new Set(['local', ...ls.machines.filter((m) => m.state === 'connected').map((m) => m.name)]);
  const unreachable = ls.machines.filter((m) => m.state !== 'connected').map((m) => m.name);
  const wanted = (m) => reachable.has(m) && (opts.machines.length === 0 || opts.machines.includes(m));

  const terminals = ls.terminals.map((t) => ({ ...t, machine: machineOf(t.address) }))
    .filter((t) => t.cwd && wanted(t.machine));

  // Folders live terminals use: their launch folder and the foreground folder.
  const busy = [];
  for (const t of terminals.filter((t) => t.state === 'live')) {
    busy.push({ machine: t.machine, path: t.cwd, by: t.address });
    try {
      const fg = hcJson(['get', t.address]).foreground?.cwd;
      if (fg) busy.push({ machine: t.machine, path: fg, by: t.address });
    } catch { /* gone between ls and get */ }
  }

  const cwdsByMachine = new Map();
  for (const t of terminals) {
    if (!cwdsByMachine.has(t.machine)) cwdsByMachine.set(t.machine, new Map());
    cwdsByMachine.get(t.machine).set(pathKey(t.machine, t.cwd), t.cwd);
  }

  const candidates = new Map();
  const skipped = [];
  for (const t of terminals.filter((t) => t.state === 'finished')) {
    const r = resolveCheckout(t.machine, t.cwd);
    let found = null;
    if (r.linked && r.main) found = { top: r.top, main: r.main };
    else if (r.gone) found = resolveGone(t.machine, t.cwd, [...cwdsByMachine.get(t.machine).values()]);
    if (!found) continue;
    const k = t.machine + '\0' + pathKey(t.machine, found.top);
    if (!candidates.has(k)) candidates.set(k, { machine: t.machine, ...found, terminals: [] });
    candidates.get(k).terminals.push(t.address);
  }

  const result = [];
  for (const c of candidates.values()) {
    if (opts.only.length && !opts.only.some((p) => pathKey(c.machine, p) === pathKey(c.machine, c.top))) continue;
    const user = busy.find((b) => b.machine === c.machine && isInside(c.machine, b.path, c.top));
    if (user) { skipped.push({ machine: c.machine, top: c.top, why: `in use by live terminal ${user.by}` }); continue; }
    if (opts.since != null) {
      const closed = Math.max(...c.terminals.map((a) => {
        try { return hcJson(['get', a]).finished_ms ?? 0; } catch { return 0; }
      }));
      c.closedMs = closed;
      if (Date.now() - closed > opts.since) { skipped.push({ machine: c.machine, top: c.top, why: 'closed before --since' }); continue; }
    }
    result.push(inspect(c, opts));
  }
  return { candidates: result, skipped, unreachable };
}

function apply(plan) {
  for (const c of plan.candidates) {
    c.results = [];
    if (c.status === 'blocked') continue;
    for (const a of c.actions) {
      const r = run(c.machine, a.argv, { cwd: a.cwd, timeout: a.timeout ?? 60 });
      const ok = r.code === 0;
      c.results.push({ kind: a.kind, cmd: a.argv.join(' '), ok, output: (ok ? r.stdout : r.stderr || r.stdout).trim() });
      if (!ok && !a.soft) break;
    }
  }
}

function where(c) {
  return c.machine === 'local' ? c.top : `${c.machine}:${c.top}`;
}

function printPlan(plan, applied) {
  if (plan.unreachable.length) console.log(`unreachable machines (skipped): ${plan.unreachable.join(', ')}\n`);
  if (plan.candidates.length === 0) console.log('No worktrees of closed terminals to clean up.');
  for (const c of plan.candidates) {
    const tag = { ready: 'READY', forced: 'FORCED', blocked: 'BLOCKED' }[c.status];
    console.log(`[${tag}] ${where(c)}`);
    console.log(`  repo: ${c.main}   branch: ${c.branch ?? '(none)'}${c.gone ? '   (folder already gone)' : ''}${c.cargo ? '   cargo' : ''}`);
    console.log(`  closed terminals: ${c.terminals.join(', ')}`);
    for (const b of c.blockers) console.log(`  ! ${b}`);
    for (const n of c.notes) console.log(`  - ${n}`);
    if (applied && c.results) {
      for (const r of c.results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.cmd}${r.ok || !r.output ? '' : `\n       ${r.output.split('\n').join('\n       ')}`}`);
      if (c.status !== 'blocked' && c.results.length < c.actions.length && c.results.at(-1)?.ok === false) {
        console.log('  stopped after the failure above');
      }
    } else {
      for (const a of c.actions) console.log(`  > ${a.argv.join(' ')}`);
    }
    console.log('');
  }
  for (const s of plan.skipped) console.log(`skipped ${s.machine === 'local' ? s.top : `${s.machine}:${s.top}`}: ${s.why}`);
}

const opts = parseArgs(process.argv.slice(2));
const plan = collect(opts);
if (opts.apply) apply(plan);
if (opts.json) console.log(JSON.stringify(plan, null, 2));
else printPlan(plan, opts.apply);
if (opts.apply && plan.candidates.some((c) => c.results?.some((r) => !r.ok))) process.exit(1);
