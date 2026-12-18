// One throwaway app home and an installer run against it, for the tests that read what `install.mjs` writes: the live
// home holds tokens and is never the install's target.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const POSIX = process.platform !== "win32";
export const settingsPath = (app) => join(app, "command-center.json");

// A throwaway app home holding `text` as the settings file, and nothing where `text` is null.
export function appHome(text = null) {
  const app = mkdtempSync(join(tmpdir(), "cc-install-"));
  if (text !== null) writeFileSync(settingsPath(app), text);
  return app;
}

// The installer checks each mod with herdr-app, and asks it at the end which layout the window shows. A stub that passes
// every check, answers `status` with the file the test wrote (`windowShows`), and answers nothing where there is none,
// as an app that isn't running does; it holds to shell builtins, since PATH points nowhere else, so asking for `agent`
// or `grok` finds nothing, as on a machine without them. The other stub fails every check, as a mod that doesn't load
// does.
function stubHerdr(app, check = "exit 0") {
  const bin = join(app, "bin");
  mkdirSync(bin, { recursive: true });
  const status = `case "$1" in status) s="${bin}/status.json"; if [ -f "$s" ]; then while IFS= read -r l; do printf '%s\\n' "$l"; done < "$s"; fi; exit 0 ;; esac`;
  writeFileSync(join(bin, "herdr-app"), `#!/bin/sh\n${status}\necho "check failed" >&2\n${check}\n`, { mode: 0o755 });
  return bin;
}

// What the stub answers for `herdr-app status`: the layout the window shows and the mods that failed to load.
export const windowShows = (app, status) => {
  mkdirSync(join(app, "bin"), { recursive: true });
  writeFileSync(join(app, "bin", "status.json"), JSON.stringify(status) + "\n");
};

function installer(app, limit, args, check = "exit 0") {
  const env = { ...process.env, HERDR_APP_HOME: app, PATH: POSIX ? stubHerdr(app, check) : "" };
  const run = limit
    // A file-size limit makes a bigger write fail with EFBIG like a full disk does, rather than half-write it.
    ? ["/bin/sh", ["-c", 'trap "" XFSZ 2>/dev/null; ulimit -f "$1" || exit 1; shift; exec "$@"', "sh", String(limit), process.execPath, join(root, "install.mjs"), ...args]]
    : [process.execPath, [join(root, "install.mjs"), ...args]];
  try { return { said: execFileSync(run[0], run[1], { encoding: "utf8", env, stdio: "pipe" }), status: 0 }; }
  catch (e) { return { said: `${e.stdout ?? ""}${e.stderr ?? ""}`, status: e.status }; }
}

export const install = (app, limit = null) => installer(app, limit, []);
// The standalone diagnostic: the checks and the window's answer, and no install.
export const check = (app) => installer(app, null, ["--check"]);
// The installer as a child process the caller can watch: the point is what the app home looks like while it runs.
export const installAsync = (app) => spawn(process.execPath, [join(root, "install.mjs")],
  { env: { ...process.env, HERDR_APP_HOME: app, PATH: POSIX ? stubHerdr(app) : "" }, stdio: "ignore" });
export const uninstall = (app) => installer(app, null, ["--uninstall"]);
// An install whose mod checks all fail.
export const installFailing = (app) => installer(app, null, [], "exit 1");

export const read = (app, name) => readFileSync(join(app, name), "utf8");
export const mode = (app, name) => statSync(join(app, name)).mode & 0o777;
// No staged write was left behind.
export const temps = (app) => readdirSync(app).filter((name) => name.endsWith(".tmp"));
