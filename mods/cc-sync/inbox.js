import { backoff } from "./backoff.js";

const FIRST = 2 * 60_000;
const MAX = 16 * 60_000;
const READ_TIMEOUT = 5_000;
// Longer than the CLI's own 5m, so an unchanged wait ends with a count instead of a rejection.
const WAIT_TIMEOUT = 315_000;
// A server restart drops every wait for a moment, and one shutting down may answer them at once.
const RETRY = 10_000;

// exec rejects for both missing programs and unreachable machines. Only a successful PATH lookup
// that reports the CLI absent disables the host; an inconclusive probe is a retryable failure.
async function missingCli(exec, options) {
  const probe = (command, args) => exec(command, args, options).catch(() => null);
  const result = await probe("sh", ["-c", "command -v hc-inbox-cli >/dev/null 2>&1"])
    ?? await probe("where.exe", ["hc-inbox-cli"]);
  return result !== null && result.code !== 0;
}

const parseCount = (result) => {
  const text = result?.stdout.trim();
  return result?.code === 0 && /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
};

const hostOf = (address) => address.includes("/") ? address.split("/")[0] : null;

// Lives in the always-present sync strip. Herdr re-renders it on terminal and machine changes, including reports
// from helpers without a pane. Each host has its own loop, so a slow machine holds no other back. A host object
// lasts only for one connection; a result that arrives after it was replaced is dropped.
export class InboxSync {
  constructor(exec, spawn, publish, finished, now = Date.now, visible = () => true) {
    this.exec = exec;
    this.spawn = spawn;
    this.publish = publish;
    this.finished = finished;
    this.now = now;
    this.visible = visible;
    this.hosts = new Map();
    this.hidden = false;
  }

  observe(machines, terminals) {
    const connected = new Set([null]);
    for (const m of machines) if (m.name && m.layout === "ready") connected.add(m.name);
    let changed = false;
    for (const name of this.hosts.keys()) if (!connected.has(name)) {
      this.hosts.delete(name);
      changed = true;
    }
    for (const machine of connected) if (!this.hosts.has(machine)) {
      this.hosts.set(machine, { machine, count: null, legacy: false, reading: false, wait: null, readAt: 0, next: 0, quiet: -1, agentAt: 0 });
      changed = true;
    }
    if (changed) this.snapshot();

    const statuses = new Map();
    for (const { address, status } of terminals) {
      if (!status) continue;
      statuses.set(address, status);
      if (this.statuses && this.statuses.get(address) !== status) this.dirty(address);
    }
    if (this.statuses) for (const address of this.statuses.keys()) if (!statuses.has(address)) this.dirty(address);
    this.statuses = statuses;
  }

  dirty(address) {
    const host = this.hosts.get(hostOf(address));
    if (host) host.dirty = true;
  }

  snapshot() {
    const rows = [];
    for (const host of this.hosts.values()) {
      if (host?.stale === undefined) continue;
      const { machine, count, stale, legacy } = host;
      rows.push({ machine, count, stale, legacy });
    }
    this.publish(rows);
  }

  // Return the delay for Sync's single wake timer. A host being read or waited on has none: its loop calls `finished`.
  check(cx, immediate = false) {
    const now = this.now(), visible = this.visible();
    if (visible && this.hidden) immediate = true;
    this.hidden = !visible;
    let delay = Infinity;
    for (const host of this.hosts.values()) {
      if (!host || host.reading) continue;
      if (host.wait) {
        // The connection under a wait can die silently, as in sleep: a quick read beside it finds out.
        if (immediate && now - host.readAt >= RETRY) this.start(cx, host);
        continue;
      }
      if (!immediate && !visible && !host.legacy && host.stale === false) continue;
      const regular = now >= host.next, reported = host.legacy && host.dirty;
      if (immediate || regular) this.start(cx, host, regular);
      else if (reported && now >= host.agentAt) {
        host.agentAt = now + FIRST;
        this.start(cx, host);
      } else delay = Math.min(delay, host.next - now, reported ? host.agentAt - now : Infinity);
    }
    return delay;
  }

  start(cx, host, regular = false) {
    const beside = host.wait, before = host.count;
    host.reading = true;
    this.spawn(cx, async (cx) => {
      try {
        const live = await this.read(host, { regular, wait: beside }).finally(() => { host.reading = false; });
        // A wait that ended meanwhile has newer news. One that agrees with this read stays; any other is replaced.
        if (host.wait !== beside || (beside && live && host.count === before)) return;
        host.wait = null;
        if (live) await this.stand(host);
      } finally {
        this.finished(cx);
      }
    });
  }

  async stand(host) {
    while (this.visible()) {
      const wait = host.wait = {}, began = this.now(), before = host.count;
      const live = await this.read(host, { wait, waiting: true });
      if (host.wait !== wait) return;
      host.wait = null;
      if (!live) return;
      if (host.count === before && this.now() - began < RETRY) {
        host.next = this.now() + RETRY;
        return;
      }
    }
    this.hidden = true;
  }

  // Resolves with whether the host can take a standing wait next. `wait` is the one this read is, or runs beside.
  async read(host, { regular = false, wait = null, waiting = false }) {
    const current = () => this.hosts.get(host.machine) === host && host.wait === wait;
    const options = { on: host.machine, timeout: READ_TIMEOUT };
    const count = (args, timeout = READ_TIMEOUT) =>
      this.exec("hc-inbox-cli", ["count", ...args], { ...options, timeout }).catch(() => null);

    const began = this.now(), wasLegacy = host.legacy;
    host.dirty = false;
    let result;
    if (waiting) result = await count(["--waiting", "--wait", String(host.count), "--timeout", "5m"], WAIT_TIMEOUT);
    else {
      // A regular poll of a legacy host asks again: its CLI may have been upgraded.
      if (!host.legacy || regular) {
        result = await count(["--waiting"]);
        if (!current()) return false;
        // Before 0.8.0 the CLI rejects --waiting as a usage error.
        if (result?.code === 2) host.legacy = true;
        else if (result?.code === 0) host.legacy = false;
      }
      if (host.legacy && (!regular || result?.code === 2)) result = await count(["--status", "pending"]);
    }
    if (!current()) return false;
    if (!result || result.code === 127) {
      const missing = await missingCli(this.exec, options);
      if (!current()) return false;
      if (missing) {
        // Remember the absence until reconnect or mod reload, even on agent and peek refreshes.
        this.hosts.set(host.machine, null);
        this.snapshot();
        return false;
      }
    }

    const now = this.now(), value = parseCount(result), stale = value === null;
    const changed = !stale && host.count !== value;
    host.readAt = now;
    if (host.stale !== stale || changed || host.legacy !== wasLegacy) {
      host.stale = stale;
      if (changed) host.count = value;
      this.snapshot();
    }
    if (!stale && !host.legacy) {
      host.quiet = -1;
      host.next = 0;
      return true;
    }
    // A wait that fails at once isn't a restart: the server may not support it.
    if (wait && (!waiting || now - began >= RETRY)) host.next = now + RETRY;
    // An unchanged extra read must not push back the next regular one.
    else if (regular || waiting || changed) {
      host.quiet = changed ? 0 : host.quiet + 1;
      host.next = now + backoff(host.quiet, FIRST, MAX);
    }
    return false;
  }
}
