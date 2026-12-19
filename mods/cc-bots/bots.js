// Bots from every machine as one list, their state, the fuzzy search over them and the cache remote machines keep
// their answers in. No Herdr imports, so test/bots.test.mjs runs it under Node.

import { score, words } from "./fuzzy.js";

// How long a remote machine's list is shown without asking it again. This computer's list is asked each time the
// picker opens; reaching another machine starts a process there, so its answer is kept until it is this old.
export const CACHE_MS = 60_000;

// Herdr's address for a terminal of `machine`: bare on this computer, machine-prefixed on another.
export function addressOf(machine, address) {
  if (!address) return null;
  if (!machine) return address;
  return address.startsWith(`${machine}/`) ? address : `${machine}/${address}`;
}

// The machine an address names, or null for this computer.
export function addressMachine(address) {
  const cut = String(address ?? "").lastIndexOf("/");
  return cut < 0 ? null : String(address).slice(0, cut);
}

// One machine's `hc-bot list --json` rows in the shape every machine's rows share.
export function parseBots(machine, rows) {
  if (!Array.isArray(rows)) throw new Error("hc-bot list --json didn't print a list");
  const on = machine ?? null;
  return rows.filter((row) => row && typeof row.name === "string" && row.name).map((row) => {
    const local = row.terminal && typeof row.terminal.address === "string" ? row.terminal.address : null;
    return {
      id: `${on ?? ""}:${row.name}`,
      name: row.name,
      machine: on,
      command: Array.isArray(row.command) ? row.command : [],
      error: typeof row.error === "string" ? row.error : null,
      hcError: typeof row.hc_error === "string" ? row.hc_error : null,
      address: addressOf(on, local),
      status: typeof row.terminal?.status === "string" ? row.terminal.status : null,
    };
  });
}

// Every machine's bots as one list, sorted by name (this computer first on a tie) so the same set reads the same way
// whichever machines answered first.
export function combineBots(lists) {
  const rows = [];
  for (const { machine, bots } of lists ?? []) {
    const on = machine ?? null;
    for (const bot of bots ?? []) rows.push({
      ...bot,
      id: `${on ?? ""}:${bot.name}`,
      machine: on,
      address: bot.address ? addressOf(on, bot.address) : null,
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || String(a.machine ?? "").localeCompare(String(b.machine ?? "")));
}

export const machineLabel = (machine) => machine ?? "this computer";

// What a row says about the bot, from the list and hc-bot's own terminal probe.
export function stateOf(bot) {
  if (bot?.error) return "config error";
  if (bot?.hcError) return "unknown";
  if (bot?.address) return bot.status || "running";
  return "stopped";
}

// How much each field a bot is found by counts. Its own name says which bot it is; the machine and state say which
// copy of it or what it is doing; the command and any error are why it is there.
const WEIGHT = { name: 1, machine: 0.7, state: 0.7, command: 0.6, error: 0.5 };

function botFields(bot) {
  return [
    { text: bot.name, weight: WEIGHT.name },
    { text: machineLabel(bot.machine), weight: WEIGHT.machine },
    { text: stateOf(bot), weight: WEIGHT.state },
    { text: (Array.isArray(bot.command) ? bot.command : []).join(" "), weight: WEIGHT.command },
    { text: bot.error ?? "", weight: WEIGHT.error },
    { text: bot.hcError ?? "", weight: WEIGHT.error },
  ].filter((field) => field.text);
}

// The rows `query` keeps, best first: every typed word has to match somewhere in the bot's name, machine, state,
// command or error, by the same fuzzy scoring the tab picker uses, and a tie keeps the order the bots came in.
export function visibleBots(bots, query) {
  const list = bots ?? [];
  const terms = words(String(query ?? ""));
  if (!terms.length) return list;
  const cache = new Map();
  const seen = (term, text) => {
    const key = `${term}\u0000${text}`;
    if (!cache.has(key)) cache.set(key, score(term, text));
    return cache.get(key);
  };
  const hits = [];
  list.forEach((bot, at) => {
    const fields = botFields(bot);
    let total = 0;
    for (const term of terms) {
      let best = null;
      for (const field of fields) {
        const scored = seen(term, field.text);
        if (scored === null) continue;
        const weighted = scored * field.weight;
        if (best === null || weighted > best) best = weighted;
      }
      if (best === null) return;
      total += best;
    }
    hits.push({ bot, at, total });
  });
  return hits.sort((a, b) => b.total - a.total || a.at - b.at).map((hit) => hit.bot);
}

// What localStorage holds as a cache: { <machine or "">: { bots, at } }. Anything else is no cache at all.
export function parseCache(text) {
  let data;
  try { data = JSON.parse(text ?? "null"); } catch { return {}; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out = {};
  for (const [key, entry] of Object.entries(data)) {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.bots) || typeof entry.at !== "number") continue;
    out[key] = { bots: entry.bots.filter((bot) => bot && typeof bot.name === "string" && bot.name), at: entry.at };
  }
  return out;
}

// The cached list for `machine` while it is younger than `ttl`, else null.
export function cacheHit(cache, machine, now, ttl = CACHE_MS) {
  const entry = cache?.[machine ?? ""];
  if (!entry || !Array.isArray(entry.bots)) return null;
  return now - entry.at < ttl ? entry : null;
}

// The hosts to ask now: this computer every time, another machine only when its cached list is missing or stale.
export function dueHosts(hosts, cache, now, ttl = CACHE_MS) {
  return (hosts ?? []).filter((machine) => machine === null || !cacheHit(cache, machine, now, ttl));
}

export function cachePut(cache, machine, bots, now) {
  return { ...(cache ?? {}), [machine ?? ""]: { bots, at: now } };
}

// The cache row for a bot hc-bot started, so the next open within the TTL shows it running instead of starting it
// again. Only the row changes: the machine's timestamp still belongs to its full list, so starting one bot does not
// extend the life of every other stale row. A machine with no cached list keeps none.
export function markRunning(cache, machine, name, address) {
  const key = machine ?? "";
  const entry = cache?.[key];
  if (!entry || !Array.isArray(entry.bots)) return cache ?? {};
  const bots = entry.bots.map((bot) => (bot.name === name ? { ...bot, address: address ?? bot.address } : bot));
  return { ...cache, [key]: { ...entry, bots } };
}

// The live terminal hc-bot made for `name` on `machine`, found by the label it puts on it (which is there before
// `hc-bot start` returns, while hc-bot waits to see whether the program stopped at a prompt).
export function terminalForBot(terminals, machine, name) {
  const on = machine ?? null;
  return (terminals ?? []).find((terminal) => terminal?.state === "live"
    && terminal.labels?.["hc-bot"] === name && addressMachine(terminal.address) === on) ?? null;
}

// The tab and pane showing a terminal address.
export function tabForTerminal(panes, address) {
  const pane = (panes ?? []).find((candidate) => candidate?.terminal === address);
  return pane ? { pane: pane.pane, tab: pane.tab } : null;
}

// The normalized terminal address `hc-bot start --json` printed, or null when it printed no address.
export function startedAddress(machine, stdout) {
  let out;
  try { out = JSON.parse(stdout ?? "null"); } catch { return null; }
  return out && typeof out.address === "string" && out.address ? addressOf(machine, out.address) : null;
}
