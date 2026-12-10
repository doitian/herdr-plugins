#!/usr/bin/env node
// Reads and writes the Command Center state file (see state.js) here or on the hub machine, for cc-sync's sync.js.
// It moves text and nothing else: merging is state.js's.
//
//   cc-state.mjs read <machine|""> <path>          print the file; exit 3 when it isn't there, other errors nonzero
//   cc-state.mjs write <machine|""> <path> [from]  write the JSON on stdin, or in the file `from`, as the file
//   cc-state.mjs home <machine>                    print that machine's $HOME
//
// "" is this computer. A machine is a name from `hc machine ls`, reached with `hc file` and `hc exec`.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";

const MISSING = 3;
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

function read(machine, path) {
  if (!machine) {
    try { return process.stdout.write(readFileSync(path, "utf8")); } catch (e) {
      if (e.code === "ENOENT") fail(`no file ${path}`, MISSING);
      fail(`reading ${path}: ${e.message}`);
    }
  }
  const r = hc(["file", "read", "--json", "--on", machine, path]);
  if (r.error?.kind === "not_found") fail(`no file ${path} on ${machine}`, MISSING);
  if (r.code !== 0) failed(`reading ${path} on ${machine}`, r);
  let text;
  try { text = JSON.parse(r.stdout).text; } catch {}
  if (typeof text !== "string") fail(`reading ${path} on ${machine}: hc's answer has no text`);
  process.stdout.write(text);
}

// Into a file beside it first, then renamed over it, so nobody reads half a file. The temp file is named after this
// computer: two hosts writing at once don't share one.
function write(machine, path, text) {
  const tmp = `${path}.${hostname().replace(/[^\w.-]+/g, "-")}.tmp`;
  if (!machine) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(tmp, text);
      renameSync(tmp, path);
    } catch (e) { fail(`writing ${path}: ${e.message}`); }
    return;
  }
  const put = (to) => hc(["file", "write", "--json", "--on", machine, to], text);
  let r = put(tmp);
  if (r.code !== 0) failed(`writing ${path} on ${machine}`, r);
  r = hc(["exec", "--on", machine, "--timeout", "10", "--", "mv", "-f", tmp, path]);
  if (r.code === 0) return;
  // A hub without mv (Windows) is written in place; one where mv ran and failed is a failure.
  if (r.error?.kind !== "spawn_failed") failed(`moving ${path} into place on ${machine}`, r);
  r = put(path);
  if (r.code !== 0) failed(`writing ${path} on ${machine}`, r);
}

function home(machine) {
  const r = hc(["exec", "--on", machine, "--timeout", "10", "--", "sh", "-c", 'printf %s "$HOME"']);
  if (r.code !== 0) failed(`asking ${machine} for its home folder`, r);
  if (!r.stdout.startsWith("/")) fail(`asking ${machine} for its home folder: got "${r.stdout.slice(0, 80)}"`);
  process.stdout.write(r.stdout);
}

function main([command, machine = "", path = "", from]) {
  if (command === "read" && path) return read(machine, path);
  if (command === "write" && path) {
    let text;
    try { text = readFileSync(from ?? 0, "utf8"); } catch (e) { fail(`reading what to write: ${e.message}`); }
    return write(machine, path, text);
  }
  if (command === "home" && machine) return home(machine);
  fail("usage: cc-state.mjs read|write <machine|\"\"> <path> [from] | home <machine>", 2);
}

try { main(process.argv.slice(2)); } catch (e) { if (e !== STOP) throw e; }
