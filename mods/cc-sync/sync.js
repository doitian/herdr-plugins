// Ready, Shipped and Set parent between hosts, peer to peer and on by itself (settings' `sync.enabled: false` turns
// it off). Every `sync.everyMin` after the last round finished, and when the Tasks header's refresh is clicked, this
// app merges, in state.js's syncPeers:
//   - its own file, <app home>/command-center-state.json, which only it writes;
//   - the own file of each remote this Herdr is connected to (`hc machine ls`), read there;
//   - what other apps pushed here, <app home>/command-center-peers/<their host>.json, each written only by its host.
// It then pushes what it has to each of those remotes' command-center-peers/, so a remote that hasn't added this
// computer as a machine still gets this app's choices. Every file has one writer: none is lost to two writing at once.
// After a round that brought something new (a choice from another app, or one of this app's to pass on) the next is a
// minute away; each round in a row that failed or brought nothing new doubles that, up to everyMin: 1, 2, 4, 8, 15.

import { exec, appHome, machines, notify, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { syncPeers, localTransport, sameState } from "./state.js";
import { backoff } from "./backoff.js";
import { DEFAULTS } from "./settings.js";

const FILE = "command-center-state.json";
const INBOX = "command-center-peers";
// A remote whose app home couldn't be found is asked again after this long, not every round.
const RETRY = 60_000;
// The wait after a round that brought something new.
const FIRST = 60_000;

const HELPER = () => `${appHome()}/mods/cc-sync/cc-state.mjs`;
const message = (r) => (r?.stderr || r?.stdout || `exit ${r?.code}`).trim().split("\n")[0].slice(0, 200);
// A remote's app home, as Herdr finds its own: HERDR_APP_HOME, else ~/.config/herdr-app. Node is there wherever
// Command Center is installed; sh is the fallback for a remote that only runs herdr-core.
const HOME_JS = 'const p=require("path"),o=require("os");process.stdout.write(process.env.HERDR_APP_HOME||p.join(o.homedir(),".config","herdr-app"))';
const HOME_SH = 'printf %s "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"';
// Who this app is in other apps' command-center-peers/: its host, and which app home there (WSL shares Windows' name).
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);

export class StateSync {
  constructor(store) {
    this.store = store;
    this.busy = false;
    this.next = 0;
    this.told = new Set();
    this.homes = new Map();
    this.pushed = new Map();
    this.name = null;
    this.quiet = 0;
    this.again = false;
  }

  check(cx, cfg) {
    if (cfg?.enabled === false || this.busy || Date.now() < this.next) return;
    this.busy = true;
    this.failed = false;
    cx.spawn(async () => {
      let news = false;
      try { news = await this.round(); } catch (e) { this.warn("this computer", e); } finally {
        this.quiet = news && !this.failed ? 0 : this.quiet + 1;
        const every = (Number(cfg?.everyMin) > 0 ? Number(cfg.everyMin) : DEFAULTS.sync.everyMin) * 60_000;
        this.next = this.again ? 0 : Date.now() + backoff(this.quiet, Math.min(FIRST, every), every);
        this.again = false;
        this.busy = false;
      }
    });
  }

  // A round now, or right after the one under way: it may have read the files before the choice it is asked for.
  now(cx, cfg) {
    if (this.busy) this.again = true;
    else { this.next = 0; this.check(cx, cfg); }
  }

  async round() {
    const remotes = machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name);
    const own = localTransport(`${appHome()}/${FILE}`, { readFile: fs.readFile, exists: fs.exists, writeTextFile });
    const { state, text, changed: learned, wrote } = await syncPeers(own, async () => [...await this.inbox(), ...await Promise.all(remotes.map((m) => this.pull(m)))], this.store);
    const changed = remotes.filter((m) => !this.pushed.has(m) || !sameState(this.pushed.get(m), state));
    if (changed.length) {
      const from = `${appHome()}/.${FILE}.outgoing`;
      await fs.writeFile(from, text);
      await Promise.all(changed.map((m) => this.push(m, from, state)));
    }
    // News: a choice from another app, or one of this app's that changed its own file.
    return learned.length > 0 || wrote;
  }

  async inbox() {
    const dir = `${appHome()}/${INBOX}`;
    const names = (await fs.readdir(dir).catch(() => [])).map((n) => (typeof n === "string" ? n : n.name)).filter((n) => n.endsWith(".json"));
    return Promise.all(names.map((n) => fs.readFile(`${dir}/${n}`, "utf8").catch(() => null)));
  }

  async pull(machine) {
    const home = await this.home(machine);
    if (!home) return null;
    try {
      const text = await readTextFile(`${home}/${FILE}`, { on: machine });
      this.ok(machine);
      return text;
    } catch (e) {
      this.warn(machine, e);
      return null;
    }
  }

  // exec has no stdin: what to write goes through a file of this app's own.
  async push(machine, from, state) {
    const home = await this.home(machine);
    if (!home) return;
    const r = await exec("node", [HELPER(), "write", machine, `${home}/${INBOX}/${await this.me()}.json`, from], { timeout: 60_000 }).catch((e) => ({ code: -1, stderr: String(e?.message ?? e) }));
    if (r.code !== 0) return this.warn(machine, new Error(message(r)));
    this.pushed.set(machine, state);
    this.ok(machine);
  }

  async home(machine) {
    const known = this.homes.get(machine);
    if (known?.home || (known && Date.now() < known.retry)) return known.home ?? null;
    const ask = (program, args) => exec(program, args, { on: machine, timeout: 20_000 }).then((r) => (r.code === 0 ? r.stdout.trim() : ""), () => "");
    const home = (await ask("node", ["-e", HOME_JS])) || (await ask("sh", ["-c", HOME_SH]));
    this.homes.set(machine, home ? { home } : { retry: Date.now() + RETRY });
    if (!home) this.warn(machine, new Error(`couldn't find Herdr's folder on ${machine}`));
    return home || null;
  }

  async me() {
    if (this.name) return this.name;
    const r = await exec("hostname", []).catch(() => null);
    const host = (r?.code === 0 ? r.stdout.trim() : "").replace(/[^\w.-]+/g, "-") || "herdr";
    return (this.name = `${host}-${hash(appHome())}`);
  }

  // Once per error until that machine works again: an unreachable one says the same thing every round.
  warn(machine, e) {
    this.failed = true;
    const error = `${machine}: ${String(e?.message ?? e).slice(0, 200)}`;
    if (!this.told.has(error)) notify({ title: "Command Center couldn't sync stages and parents", body: error, level: "warning" });
    this.told.add(error);
  }

  ok(machine) {
    for (const error of this.told) if (error.startsWith(`${machine}: `)) this.told.delete(error);
  }
}
