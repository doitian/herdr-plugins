// Which shell a machine starts a tab's program with, asked once with `uname -s` and remembered for the life of the
// copy: a machine that answers is asked no more, and one that doesn't answer isn't remembered, so a slow one is asked
// again the next time. cc-sync's `hosts.js` asks its machines the same way, and a mod's imports stay in its own folder.
import { exec } from "herdr";
import { windowsFrom } from "./launch.js";

const shells = new Map();

// Whether `machine`'s launcher shell is PowerShell: true or false once it answered, and null when it didn't within the
// 10 s or said nothing either way, which leaves the caller's argv as it was (launch.js's `remoteArgv`) and leaves the
// machine to be asked again.
export async function windowsOn(machine) {
  if (!machine) return null;
  if (shells.has(machine)) return shells.get(machine);
  const r = await exec("uname", ["-s"], { on: machine, timeout: 10_000 }).catch(() => null);
  if (r?.code !== 0) return null;
  const windows = windowsFrom(r.stdout);
  if (windows === null) return null;
  shells.set(machine, windows);
  return windows;
}
