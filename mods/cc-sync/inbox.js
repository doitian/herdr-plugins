import { backoff } from "./backoff.js";

const FIRST = 2 * 60_000;
const MAX = 16 * 60_000;

// exec rejects for both missing programs and unreachable machines. Only a successful PATH lookup
// that reports the CLI absent disables the host; an inconclusive probe is a retryable failure.
async function missingCli(exec, options) {
  const probe = (command, args) => exec(command, args, options).catch(() => null);
  const result = await probe("sh", ["-c", "command -v hc-inbox-cli >/dev/null 2>&1"])
    ?? await probe("where.exe", ["hc-inbox-cli"]);
  return result !== null && result.code !== 0;
}

// undefined: no CLI on this connection. null: couldn't get a count this time.
async function pending(exec, machine) {
  const options = { on: machine, timeout: 5_000 };
  const result = await exec("hc-inbox-cli", ["count", "--status", "pending"], options).catch(() => null);
  if ((!result || result.code === 127) && await missingCli(exec, options)) return undefined;
  const text = result?.stdout.trim();
  return result?.code === 0 && /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
}

const hostOf = (address) => address.includes("/") ? address.split("/")[0] : null;

// One scanner in the always-present sync strip. Herdr re-renders it on terminal and machine changes,
// including reports from helpers without a pane. A host object lasts only for one connection.
export class InboxSync {
  constructor(exec, spawn, publish, finished, now = Date.now) {
    this.exec = exec;
    this.spawn = spawn;
    this.publish = publish;
    this.finished = finished;
    this.now = now;
    this.hosts = new Map();
    this.next = 0;
    this.agentAt = 0;
    this.quiet = 0;
    this.busy = false;
  }

  observe(machines, terminals) {
    const connected = new Set([null]);
    for (const m of machines) if (m.name && m.layout === "ready") connected.add(m.name);
    let changed = false;
    for (const [name, host] of this.hosts) if (!connected.has(name)) {
      if (host?.count) {
        this.quiet = 0;
        this.next = Math.min(this.next, this.now() + FIRST);
      }
      this.hosts.delete(name);
      changed = true;
    }
    for (const machine of connected) if (!this.hosts.has(machine)) {
      this.hosts.set(machine, { machine, fresh: true, count: null });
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
      const { machine, count, stale } = host;
      rows.push({ machine, count, stale });
    }
    this.publish(rows);
  }

  // Return the wait for Sync's single wake timer. Peek requests join an active scan, never queue a duplicate.
  // An unchanged targeted read must not push back the next read of the other machines.
  check(cx, immediate = false) {
    if (this.busy || !this.hosts.size) return Infinity;
    const now = this.now(), regular = now >= this.next;
    const wanted = [];
    let wait = Infinity, triggered = false;
    for (const host of this.hosts.values()) {
      if (!host) continue;
      wait = Math.min(wait, this.next - now);
      if (regular || immediate || host.fresh) wanted.push(host);
      else if (host.dirty) {
        if (now >= this.agentAt) { wanted.push(host); triggered = true; }
        else wait = Math.min(wait, this.agentAt - now);
      }
    }
    if (!wanted.length) return wait;
    if (triggered) this.agentAt = now + FIRST;
    this.busy = true;
    this.spawn(cx, async (cx) => {
      const before = this.total();
      try {
        for (const host of wanted) {
          if (this.hosts.get(host.machine) !== host) continue;
          host.dirty = host.fresh = false;
          const count = await pending(this.exec, host.machine);
          if (this.hosts.get(host.machine) !== host) continue;
          if (count === undefined) {
            // Remember the absence until reconnect or mod reload, even on agent and peek refreshes.
            this.hosts.set(host.machine, null);
            this.snapshot();
            continue;
          }
          const stale = count === null;
          if (host.stale !== stale || (!stale && host.count !== count)) {
            host.stale = stale;
            if (!stale) host.count = count;
            this.snapshot();
          }
        }
        const changed = before !== this.total();
        if (regular || changed) {
          this.quiet = changed || !this.next ? 0 : this.quiet + 1;
          this.next = this.now() + backoff(this.quiet, FIRST, MAX);
        }
      } finally {
        this.busy = false;
        this.finished(cx);
      }
    });
    return Infinity;
  }

  total() {
    let total = 0;
    for (const host of this.hosts.values()) total += host?.count ?? 0;
    return total;
  }
}
