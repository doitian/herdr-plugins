#!/usr/bin/env node
// Writes this app's Command Center state into another machine's command-center-peers/, for cc-sync's sync.js: Herdr
// mods can read a file on a machine but not write one there. It moves text and nothing else: merging is state.js's.
//
//   cc-state.mjs write <machine> <path> [from]  write the JSON on stdin, or in the file `from`, as the file
//
// A machine is a name from `hc machine ls`, reached with `hc file` and `hc exec`.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

const HC = process.env.HC_BIN || (existsSync(join(homedir(), ".local", "bin", "hc")) ? join(homedir(), ".local", "bin", "hc") : "hc");
// Each hc call; sync.js gives a whole write (up to three calls) longer than all of them.
const TIMEOUT = 15_000;

// process.exit could cut off what was written: a pipe is written asynchronously on macOS.
const STOP = Symbol("stop");
const fail = (message, code = 1) => { process.stderr.write(`${message}\n`); process.exitCode = code; throw STOP; };

// hc prints its own failures to stderr as {"error": {kind, message}}; anything else is the program's own output.
function hc(args, input) {
  const r = spawnSync(HC, args, { input, encoding: "utf8", timeout: TIMEOUT });
  if (r.error) return { code: -1, error: { kind: r.error.code === "ETIMEDOUT" ? "timeout" : "spawn", message: `hc: ${r.error.message}` } };
  let error = null;
  try { error = JSON.parse(r.stderr)?.error ?? null; } catch {}
  return { code: r.status, stdout: r.stdout, stderr: r.stderr.trim(), error };
}

const failed = (what, r) => fail(`${what}: ${r.error?.message ?? (r.stderr || `exit ${r.code}`)}`);

// Into a file beside it first, then renamed over it, so nobody reads half a file. The temp file is named after this
// computer, and the reader skips anything but .json, so a half-written file is never read.
function write(machine, path, text) {
  const tmp = `${path}.${hostname().replace(/[^\w.-]+/g, "-")}.tmp`;
  const put = (to) => hc(["file", "write", "--json", "--on", machine, to], text);
  let r = put(tmp);
  if (r.code !== 0) failed(`writing ${path} on ${machine}`, r);
  r = hc(["exec", "--on", machine, "--timeout", "10", "--", "mv", "-f", tmp, path]);
  if (r.code === 0) return;
  // A machine without mv (Windows) is written in place; one where mv ran and failed is a failure.
  if (r.error?.kind !== "spawn_failed") failed(`moving ${path} into place on ${machine}`, r);
  r = put(path);
  if (r.code !== 0) failed(`writing ${path} on ${machine}`, r);
}

function main([command, machine = "", path = "", from]) {
  if (command === "write" && machine && path) {
    let text;
    try { text = readFileSync(from ?? 0, "utf8"); } catch (e) { fail(`reading what to write: ${e.message}`); }
    return write(machine, path, text);
  }
  fail("usage: cc-state.mjs write <machine> <path> [from]", 2);
}

try { main(process.argv.slice(2)); } catch (e) { if (e !== STOP) throw e; }
