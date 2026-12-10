// Ready, Shipped and Set parent between hosts: settings' `sync` names the hub (machine "" is this computer), and
// every few seconds state.js merges this host's choices with the hub's file. cc-state.mjs reads and writes it.

import { exec, appHome, home, notify, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { syncOnce, localTransport } from "./state.js";

const FILE = "command-center-state.json";
// After a failed round: a hub that is offline isn't asked again every few seconds.
const RETRY = 30_000;

const HELPER = () => `${appHome()}/mods/cc-sync/cc-state.mjs`;
const message = (r) => (r?.stderr || r?.stdout || `exit ${r?.code}`).trim().split("\n")[0].slice(0, 200);

export class StateSync {
  constructor(store) {
    this.store = store;
    this.busy = false;
    this.next = 0;
    this.told = new Set();
    this.homes = new Map();
  }

  check(cx, cfg) {
    if (!cfg?.enabled || this.busy || Date.now() < this.next) return;
    this.busy = true;
    cx.spawn(async () => {
      let wait = Math.max(1, Number(cfg.everySec) || 5) * 1000;
      try {
        const machine = String(cfg.machine ?? "").trim();
        await syncOnce(this.transport(machine, await this.path(machine, String(cfg.path ?? "").trim())), this.store);
        this.told.clear();
      } catch (e) {
        const error = String(e?.message ?? e).slice(0, 200);
        // Once per error until a round works: an offline hub says the same one or two things every round.
        if (!this.told.has(error)) notify({ title: "Command Center couldn't sync stages and parents", body: error, level: "warning" });
        this.told.add(error);
        wait = Math.max(wait, RETRY);
      } finally {
        this.next = Date.now() + wait;
        this.busy = false;
      }
    });
  }

  // On the hub, the app home's file. On a mirror, the hub's conventional app home: `hc file` takes ~ literally, so
  // the hub is asked for its $HOME once.
  async path(machine, path) {
    if (!machine) return path ? path.replace(/^~(?=\/|$)/, home()) : `${appHome()}/${FILE}`;
    if (path && !/^~(?=\/|$)/.test(path)) return path;
    if (!this.homes.has(machine)) {
      const r = await exec("node", [HELPER(), "home", machine], { timeout: 20_000 });
      if (r.code !== 0) throw new Error(message(r));
      this.homes.set(machine, r.stdout.trim());
    }
    const hub = this.homes.get(machine);
    return path ? path.replace(/^~/, hub) : `${hub}/.config/herdr-app/${FILE}`;
  }

  transport(machine, path) {
    // Herdr's fs writes only under the app home, so a hub `path` elsewhere goes through the helper too.
    return !machine && path.startsWith(`${appHome()}/`) ? localTransport(path, { readFile: fs.readFile, exists: fs.exists, writeTextFile })
      : this.helper(machine, path);
  }

  // exec has no stdin: what to write goes through a file of this app's own.
  helper(machine, path) {
    return {
      read: async () => {
        const r = await exec("node", [HELPER(), "read", machine, path], { timeout: 20_000 });
        if (r.code === 3) return null;
        if (r.code !== 0) throw new Error(message(r));
        return r.stdout;
      },
      write: async (text) => {
        const from = `${appHome()}/.${FILE}.outgoing`;
        await fs.writeFile(from, text);
        const r = await exec("node", [HELPER(), "write", machine, path, from], { timeout: 60_000 });
        if (r.code !== 0) throw new Error(message(r));
      },
    };
  }
}
