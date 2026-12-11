// A machine as this Herdr reaches it through herdr-core: its home and Herdr's folder there (HERDR_APP_HOME, else
// ~/.config/herdr-app), asked once and remembered; whether its shell is PowerShell; and its own Command Center
// settings. A machine that doesn't answer is asked again a minute later, so a slow one holds nothing back.

import { exec, home, appHome, readTextFile } from "herdr";
import { withDefaults } from "./settings.js";

const DIRS_JS = 'const p=require("path"),o=require("os"),h=o.homedir();process.stdout.write(h+"\\n"+(process.env.HERDR_APP_HOME||p.join(h,".config","herdr-app")))';
const DIRS_SH = 'printf "%s\\n%s" "$HOME" "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"';
const RETRY = 60_000;
const asked = new Map();
const shells = new Map();

// { home, appHome } on `machine` (this computer's for null), or null when it didn't answer.
export async function hostInfo(machine) {
  if (!machine) return { home: home(), appHome: appHome() };
  const known = asked.get(machine);
  if (known?.info || (known && Date.now() < known.retry)) return known.info ?? null;
  const ask = async (program, args) => {
    const r = await exec(program, args, { on: machine, timeout: 20_000 }).catch(() => null);
    const [dirHome, dirApp] = (r?.code === 0 ? r.stdout : "").trim().split("\n");
    return dirHome && dirApp ? { home: dirHome, appHome: dirApp } : null;
  };
  // Node is there wherever Command Center is installed; sh is the fallback for a machine that only runs herdr-core.
  const info = await ask("node", ["-e", DIRS_JS]) ?? await ask("sh", ["-c", DIRS_SH]);
  asked.set(machine, info ? { info } : { retry: Date.now() + RETRY });
  return info;
}

// A machine's own command-center.json, with the defaults under it: the folders its repos come from, and the setup its
// new worktrees run. null when it didn't answer or has no file (a machine Herdr only reaches through herdr-core); one
// that can't be read or parsed rejects, so a job doesn't take this computer's setup for that machine's.
export async function hostSettings(machine) {
  const info = await hostInfo(machine);
  if (!info) return null;
  const path = `${info.appHome}/command-center.json`;
  const text = await readTextFile(path, { on: machine }).catch((e) => { throw new Error(`Couldn't read ${path} on ${machine}: ${e?.message ?? e}`); });
  if (text === null) return null;
  try { return withDefaults(JSON.parse(text)); } catch (e) { throw new Error(`${path} on ${machine} doesn't parse: ${e?.message ?? e}`); }
}

// Whether a machine's launcher shell is PowerShell, asked once. One that doesn't answer is taken as Unix, as Herdr's
// own remote checks do; this computer's answer is git.js's windowsHost.
export async function windowsOn(machine) {
  if (!machine) return false;
  if (shells.has(machine)) return shells.get(machine);
  const r = await exec("uname", ["-s"], { on: machine, timeout: 10_000 }).catch(() => null);
  const windows = r?.code === 0 && !/^(Linux|Darwin|FreeBSD|OpenBSD|NetBSD|DragonFly|SunOS|AIX)/.test(r.stdout.trim());
  shells.set(machine, windows);
  return windows;
}