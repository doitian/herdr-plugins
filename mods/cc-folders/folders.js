// Folder picking apart from Herdr: where it starts, how paths move, what the typed text matches, and which space an
// opened folder belongs to. No Herdr imports, so test/folders.test.mjs runs it under Node.

import { score } from "./fuzzy.js";

export const DEFAULT_START = "$HOME/codebase";
export const FOLDER_ACTION = "mod.open:cc-folders";
export const folderKey = (platform) => (platform === "darwin" ? "cmd-shift-g" : "alt-shift-g");
export const HOME_TOKEN = /^(~|\$HOME|\$\{HOME\}|%USERPROFILE%)(.*)$/i;

// The scripts that resolve a folder on the target filesystem and list its immediate subdirectories: Node where it is
// there, for any OS and any name; sh and PowerShell as fallbacks. The folder is always data (an argument, or base64
// text inside PowerShell), never executable source. Each returns the resolved folder path with the names, so a
// configured ../.. is walked by that filesystem rather than collapsed lexically.
// Exit 42 means the script ran but the path failed, so trying another shell won't help.
export const FOLDER_READ_FAILED = 42;
export const LIST_JS = String.raw`const fs=require("fs"),p=require("path");try{process.chdir(process.argv[1]);let d=process.cwd();try{d=fs.realpathSync(d)}catch{}const n=[];if(process.argv[2]!=="resolve")for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.isDirectory())n.push(e.name);else if(e.isSymbolicLink()){try{if(fs.statSync(p.join(d,e.name)).isDirectory())n.push(e.name)}catch{}}}process.stdout.write(JSON.stringify({path:d,names:n}))}catch(e){process.stderr.write(String(e&&e.message||e));process.exit(${FOLDER_READ_FAILED})}`;
export const LIST_SH = `d=$(CDPATH= cd -P "$1" 2>/dev/null && pwd -P) || { printf "not a readable folder: %s\\n" "$1" >&2; exit ${FOLDER_READ_FAILED}; }; if [ "$2" = resolve ]; then printf "%s\\0" "$d"; exit 0; fi; if [ ! -r "$d" ] || [ ! -x "$d" ]; then printf "not a readable folder: %s\\n" "$1" >&2; exit ${FOLDER_READ_FAILED}; fi; printf "%s\\0" "$d"; for p in "$d"/* "$d"/.[!.]* "$d"/..?*; do [ -d "$p" ] || continue; b=\${p##*/}; printf "%s\\0" "$b"; done`;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function utf8Bytes(text) {
  const bytes = [];
  for (const ch of String(text ?? "")) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}
export function base64Utf8(text) {
  const bytes = utf8Bytes(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)]
      + (i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : "=")
      + (i + 2 < bytes.length ? B64[c & 63] : "=");
  }
  return out;
}
export function fromBase64Utf8(text) {
  const bytes = [];
  let buffer = 0, bits = 0;
  for (const ch of String(text ?? "")) {
    if (ch === "=") break;
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 255); }
  }
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    let cp;
    if (b < 0x80) cp = b;
    else if ((b & 0xe0) === 0xc0) cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if ((b & 0xf0) === 0xe0) cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    else cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    out += String.fromCodePoint(cp);
  }
  return out;
}

export function powershellListCommand(folder, resolveOnly = false) {
  const encoded = base64Utf8(folder);
  return "$ErrorActionPreference='Stop'; try { "
    + `$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')); `
    + "[IO.Directory]::SetCurrentDirectory($p); "
    + "$d=[IO.Directory]::GetCurrentDirectory(); "
    + "$o=[Text.Encoding]::UTF8; "
    + "[Console]::Out.WriteLine([Convert]::ToBase64String($o.GetBytes($d))); "
    + (resolveOnly ? "" : "Get-ChildItem -LiteralPath $d -Force -Directory | ForEach-Object { [Console]::Out.WriteLine([Convert]::ToBase64String($o.GetBytes($_.Name))) } ")
    + `} catch { [Console]::Error.WriteLine($_.Exception.Message); exit ${FOLDER_READ_FAILED} }`;
}

export function parseNodeList(stdout) {
  try {
    const data = JSON.parse(stdout ?? "");
    if (!data || typeof data.path !== "string" || !Array.isArray(data.names)) return null;
    return { path: data.path, names: data.names.filter((name) => typeof name === "string" && name) };
  } catch { return null; }
}
export function parseShList(stdout) {
  const parts = String(stdout ?? "").split("\0");
  const path = parts.shift() ?? "";
  return path ? { path, names: parts.filter(Boolean) } : null;
}
export function parsePsList(stdout) {
  const lines = String(stdout ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  const path = fromBase64Utf8(lines[0]);
  return path ? { path, names: lines.slice(1).map(fromBase64Utf8).filter(Boolean) } : null;
}

// Windows paths are a drive letter or a UNC share; everything else is a POSIX path, where a backslash is an ordinary
// filename character.
export const isWindowsPath = (path) => /^[A-Za-z]:[\\/]/.test(String(path ?? "")) || /^\\\\/.test(String(path ?? ""));

// Starting a process per folder costs 0.1 to 2 seconds on Windows, so a folder on this computer's own drive is read
// with Herdr's `readdir` when it can be: only a path with nothing left to resolve, since `readdir` returns no resolved
// path. Herdr reports a junction or symlink as a non-directory, so each of those entries is tried as a folder; a
// folder with more of them than LINK_PROBES is left to the listing backends, as is anything `readdir` refuses (Herdr
// reads only inside the home folder). Returns null when the backends should answer.
const LINK_PROBES = 256;
export async function readDirsInProcess(readdir, folder, resolveOnly = false) {
  const path = String(folder ?? "");
  if (!/^[A-Za-z]:[\\/]/.test(path) || normalizePath(path) !== trimTrailing(path)) return null;
  try {
    if (resolveOnly) {
      await readdir(path);
      return { path, names: [] };
    }
    const entries = await readdir(path, { withFileTypes: true });
    const others = entries.filter((entry) => !entry.isDirectory());
    if (others.length > LINK_PROBES) return null;
    const linked = new Set();
    await Promise.all(others.map(async (entry) => {
      try {
        await readdir(joinFolder(path, entry.name));
        linked.add(entry.name);
      } catch { /* a file */ }
    }));
    return { path, names: entries.filter((entry) => entry.isDirectory() || linked.has(entry.name)).map((entry) => entry.name) };
  } catch { return null; }
}

export function sepOf(path) {
  const s = String(path ?? "");
  if (!isWindowsPath(s)) return "/";
  return /^[A-Za-z]:\//.test(s) || (!s.includes("\\") && s.includes("/")) ? "/" : "\\";
}

function trimTrailing(path) {
  const s = String(path ?? "");
  if (!s) return "";
  if (isWindowsPath(s)) {
    let out = s;
    while (out.length > 3 && /[\\/]$/.test(out)) out = out.slice(0, -1);
    return out;
  }
  let out = s;
  while (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

// A path with its "." and ".." components resolved lexically, without requiring the folders to exist. Only for
// comparing paths and for showing; the configured start is resolved on the target filesystem by the listing backend.
export function normalizePath(path) {
  const raw = String(path ?? "");
  if (!raw) return "";
  if (!isWindowsPath(raw)) {
    const absolute = raw.startsWith("/");
    const out = [];
    for (const part of raw.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (out.length && out[out.length - 1] !== "..") out.pop();
        else if (!absolute) out.push("..");
        continue;
      }
      out.push(part);
    }
    if (absolute) return out.length ? `/${out.join("/")}` : "/";
    return out.length ? out.join("/") : ".";
  }
  const sep = sepOf(raw);
  const value = raw.replace(/\//g, "\\");
  const unc = /^\\\\[^\\]+\\[^\\]+/.exec(value);
  if (unc) {
    const root = unc[0].replace(/\\/g, sep);
    const out = [];
    for (const part of value.slice(unc[0].length).split("\\")) {
      if (!part || part === ".") continue;
      if (part === "..") { if (out.length) out.pop(); continue; }
      out.push(part);
    }
    return out.length ? `${root}${sep}${out.join(sep)}` : root;
  }
  const drive = /^([A-Za-z]:)(.*)$/.exec(value);
  if (drive) {
    const root = `${drive[1]}${sep}`;
    const out = [];
    for (const part of drive[2].replace(/^\\+/, "").split("\\")) {
      if (!part || part === ".") continue;
      if (part === "..") { if (out.length) out.pop(); continue; }
      out.push(part);
    }
    return out.length ? `${root}${out.join(sep)}` : root;
  }
  return raw;
}

export function cleanPath(path) {
  return normalizePath(path);
}

export function joinFolder(parent, child) {
  const base = cleanPath(parent);
  const name = String(child ?? "");
  if (!base) return cleanPath(name);
  if (!isWindowsPath(base)) return cleanPath(base === "/" ? `/${name}` : `${base}/${name}`);
  const joined = /[\\/]$/.test(base) ? `${base}${name}` : `${base}${sepOf(base)}${name}`;
  return cleanPath(joined);
}

// The parent of a path as written, without resolving "." or ".." or symlinks, so an unresolved start can walk back
// component by component and let the target filesystem resolve each step.
export function parentRaw(folder) {
  const s = trimTrailing(folder);
  if (!s) return s;
  if (!isWindowsPath(s)) {
    if (s === "/") return s;
    const at = s.lastIndexOf("/");
    if (at < 0) return s;
    return at === 0 ? "/" : s.slice(0, at);
  }
  if (/^[A-Za-z]:[\\/]$/.test(s)) return s;
  const unc = /^\\\\[^\\/]+[\\/][^\\/]+/.exec(s);
  const floor = unc ? unc[0].length : 0;
  const at = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
  if (at < 0) return s;
  if (at < floor) return s.slice(0, floor);
  if (at === 2 && /^[A-Za-z]:/.test(s)) return s.slice(0, 3);
  return s.slice(0, at);
}

export function parentFolder(folder) {
  return parentRaw(cleanPath(folder));
}

export function samePath(a, b) {
  const aw = isWindowsPath(a), bw = isWindowsPath(b);
  if (aw !== bw) return false;
  if (!aw) return cleanPath(a) === cleanPath(b);
  const norm = (path) => cleanPath(String(path ?? "").replace(/\//g, "\\")).toLowerCase();
  return norm(a) === norm(b);
}

// The same path spelling without collapsing "." or ".." (so a raw "link/../codebase" alias never matches a lexically
// collapsed sibling). Used only for an alternate spelling kept for an existing space opened under an alias.
export function sameSpelling(a, b) {
  const aw = isWindowsPath(a), bw = isWindowsPath(b);
  if (aw !== bw) return false;
  if (!aw) return trimTrailing(a) === trimTrailing(b);
  const norm = (path) => trimTrailing(String(path ?? "").replace(/\//g, "\\")).toLowerCase();
  return norm(a) === norm(b);
}

export function startOf(settings) {
  const value = settings?.folders?.start;
  return typeof value === "string" && value.trim() ? value.trim() : DEFAULT_START;
}

// The start value a command-center.json text names (its default when the object has no folders.start), or null when
// the text isn't a settings object at all.
export function startFromText(text) {
  if (typeof text !== "string") return null;
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return startOf(data);
  } catch { return null; }
}

function joinRaw(base, rest) {
  if (!rest) return base;
  if (!base) return rest;
  const windows = isWindowsPath(base);
  if (!windows && base === "/") return `/${rest.replace(/^\/+/, "")}`;
  const atSeparator = windows ? /[\\/]$/.test(base) : base.endsWith("/");
  return atSeparator ? `${base}${rest}` : `${base}${sepOf(base)}${rest}`;
}

// The configured start as an absolute path with its "." and ".." components left in place for the target filesystem
// to resolve (so ".." after a symlink follows the real directory, not a lexical shortcut).
const isForwardUnc = (path) => /^\/\/[^/\\]+[/\\][^/\\]+/.test(String(path ?? ""));

// An absolute path written for the other path style cannot be opened on this machine; the listing backends would
// otherwise resolve it against their own cwd. Returns the folder error, or null when the folder suits the machine.
// Windows accepts a UNC path written with forward slashes, which is not a POSIX path on a Windows target.
export function folderStyleError(folder, home) {
  if (!folder || !home) return null;
  if (isWindowsPath(home)) {
    if (isWindowsPath(folder) || isForwardUnc(folder)) return null;
    return `not a readable folder on this machine: ${folder}`;
  }
  if (isWindowsPath(folder)) return `not a readable folder on this machine: ${folder}`;
  return null;
}

export function startPath(value, home) {
  const raw = typeof value === "string" && value.trim() ? value.trim() : DEFAULT_START;
  const userHome = trimTrailing(home);
  if (!userHome) return raw;
  const windowsHome = isWindowsPath(userHome);
  const token = HOME_TOKEN.exec(raw);
  if (token) {
    const rest = token[2].replace(windowsHome ? /^[\\/]+/ : /^\/+/, "");
    return trimTrailing(rest ? joinRaw(userHome, rest) : userHome);
  }
  if (raw.startsWith("/") || isWindowsPath(raw)) return trimTrailing(raw);
  return trimTrailing(joinRaw(userHome, raw));
}

export function expandStart(value, home) {
  return normalizePath(startPath(value, home));
}

// A typed path keeps its whitespace, unlike a configured start that is trimmed: expanding its home token or taking it
// absolute only removes trailing separators. Dot segments are left for the target filesystem to resolve.
function typedStartPath(value, home, windows) {
  const userHome = trimTrailing(home);
  if (!userHome) return trimTrailing(value);
  const token = typedHomeToken(value, windows);
  if (token) {
    const rest = token[2].replace(windows ? /^[\\/]+/ : /^\/+/, "");
    return trimTrailing(rest ? joinRaw(userHome, rest) : userHome);
  }
  return trimTrailing(value);
}

// A home token names the home folder only when it is a complete path component: the whole path is the token or a
// separator follows it. `~scratch` is a folder of that literal name, not home's `scratch`.
function typedHomeToken(value, windows) {
  const match = HOME_TOKEN.exec(value);
  if (!match) return null;
  const rest = match[2];
  if (rest && !(windows ? /^[\\/]/.test(rest) : rest.startsWith("/"))) return null;
  return match;
}

function windowsDriveRoot(folder, home) {
  for (const path of [folder, home]) {
    const match = /^([A-Za-z]):/.exec(String(path ?? ""));
    if (match) return `${match[1].toUpperCase()}:\\`;
  }
  return "";
}

// The folder a typed path names once the text ends with a separator (`/`, or `\` on Windows), or null when it doesn't.
// Classification follows the target platform: home tokens must be complete components, absolute paths and complete
// home tokens start from home, a Windows path with a single leading separator starts at the current drive root, and
// Windows drive/UNC syntax counts only on Windows; anything else is taken from the current folder.
export function typedPathFolder(folder, query, home = "", windows = false) {
  const text = String(query ?? "");
  if (!text.endsWith("/") && !(windows && text.endsWith("\\"))) return null;
  const body = text.slice(0, -1);
  if (!body) return null;
  const value = windows && /^[A-Za-z]:$/.test(body) ? `${body[0].toUpperCase()}:\\` : body;
  if (windows && (/^\\[^\\]/.test(value) || /^\/(?!\/)/.test(value))) {
    const root = windowsDriveRoot(folder, home);
    if (root) return `${root}${value.replace(/^[\\/]+/, "")}`;
  }
  if (typedHomeToken(value, windows) || value.startsWith("/") || (windows && isWindowsPath(value))) {
    return typedStartPath(value, home, windows);
  }
  return folder ? joinRaw(folder, value) : null;
}

// Use the literal root (absolute, home, or leading dot components) as the search base. Each remaining component
// matches a separate directory name, not the joined path; backslashes only separate components on Windows.
export function folderSearchPlan(folder, query, home, windows) {
  const separator = windows ? /[\\/]/ : /\//;
  if (!separator.test(query)) return null;
  const unc = windows && /^[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?/.exec(query);
  const drive = windows && /^[A-Za-z]:[\\/]/.exec(query);
  const rooted = unc?.[0] || drive?.[0] || (separator.test(query[0]) ? query[0] : "");
  const parts = query.slice(rooted.length).split(separator).filter(Boolean);
  let base = rooted
    ? (windows && rooted.length === 1 ? windowsDriveRoot(folder, home) : rooted)
    : folder;
  if (!rooted && parts.length && typedHomeToken(parts[0], windows)) {
    base = home;
    parts.shift();
  }
  while (parts[0] === "." || parts[0] === "..") base = joinRaw(base, parts.shift());
  return base && parts.length ? { base, parts } : null;
}

export function displayPath(folder, home) {
  const f = trimTrailing(folder);
  const h = trimTrailing(home);
  if (h && isWindowsPath(h)) {
    const ff = f.replace(/\\/g, "/"), hh = h.replace(/\\/g, "/");
    if (ff === hh) return "~";
    if (hh === "/" ? ff.startsWith("/") : ff.startsWith(`${hh}/`)) return `~${ff.slice(hh.length)}`;
    return ff;
  }
  if (h) {
    if (f === h) return "~";
    if (h === "/" ? f.startsWith("/") : f.startsWith(`${h}/`)) return `~${f.slice(h.length)}`;
  }
  return f;
}

// The subfolders `query` keeps, best first: an exact name, then one that starts with the query, then any other
// fuzzy match, each tier ranked by the tab picker's search score (`fuzzy.js`). A folder name is one string and spaces
// are part of it, so the query is scored whole rather than split into words. Ties are alphabetical; an empty query
// lists every subfolder alphabetically.
const nameOrder = { numeric: true, sensitivity: "base" };
const byName = typeof Intl === "undefined"
  ? (a, b) => a.localeCompare(b, undefined, nameOrder)
  : new Intl.Collator(undefined, nameOrder).compare;

function* folderMatches(names, query) {
  const q = String(query ?? "");
  const seen = new Set();
  const hits = [];
  const lowerQuery = q.toLowerCase();
  let scanned = 0;
  for (const name of names ?? []) {
    if (++scanned % 256 === 0) yield;
    if (typeof name !== "string" || !name || seen.has(name)) continue;
    seen.add(name);
    const rank = q ? score(q, name) : 0;
    if (rank === null) continue;
    const lowerName = name.toLowerCase();
    const tier = lowerName === lowerQuery ? 0 : lowerName.startsWith(lowerQuery) ? 1 : 2;
    hits.push({ name, tier, rank });
  }
  hits.sort((a, b) => a.tier - b.tier || b.rank - a.rank || byName(a.name, b.name));
  return hits.map((hit) => hit.name);
}

export function matchFolders(names, query) {
  if (!query) return [...new Set((names ?? []).filter((name) => typeof name === "string" && name))].sort(byName);
  const match = folderMatches(names, query);
  for (let step; ; ) {
    step = match.next();
    if (step.done) return step.value;
  }
}

// Long scans yield to Herdr's input loop and stop as soon as the query is obsolete.
export async function matchFoldersAsync(names, query, pause, current) {
  const match = folderMatches(names, query);
  for (let step = match.next(); ; step = match.next()) {
    if (step.done) return step.value;
    await pause(1);
    if (!current()) return [];
  }
}

function machineOfAddress(address) {
  const value = String(address ?? "");
  const cut = value.lastIndexOf("/");
  return cut > 0 ? value.slice(0, cut) : null;
}

export function targetMachine(spaces, focused) {
  const address = String(focused?.shown ?? focused?.terminal ?? "");
  if (address) return machineOfAddress(address);
  const list = spaces ?? [];
  const space = list.find((s) => s.id === focused?.space) ?? list.find((s) => s.active);
  return space?.machine ?? null;
}

async function liveCwd(hc, terminal) {
  try {
    const result = await hc(["get", "--json", terminal]);
    if (result.code !== 0) return null;
    const { state, foreground } = JSON.parse(result.stdout);
    return state === "live" && typeof foreground?.cwd === "string" ? foreground.cwd : null;
  } catch {
    return null;
  }
}

// Only a live terminal in a space's first tab identifies that space. App folder fields and core launch cwd are
// defaults, not evidence that a terminal is still there. Probe on demand and prefer the currently shown space.
export async function openFolderAction(spaces, panes, hc, folder, machine = null, spelling = null, current = () => true) {
  const firstTabs = new Map();
  for (const space of spaces) {
    const tab = space.tabs?.[0];
    if (tab && (space.machine ?? null) === machine) firstTabs.set(tab.id, space.active);
  }
  const candidates = [];
  for (const pane of panes) {
    if (pane.terminal && firstTabs.has(pane.tab) && machineOfAddress(pane.terminal) === machine) candidates.push(pane);
  }
  candidates.sort((a, b) => Number(Boolean(firstTabs.get(b.tab))) - Number(Boolean(firstTabs.get(a.tab))));
  const batchSize = 8;
  for (let i = 0; i < candidates.length && current(); i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const paths = batch.map(({ terminal }) => liveCwd(hc, terminal));
    for (let j = 0; j < paths.length; j++) {
      const path = await paths[j];
      if (!current()) return null;
      if (path && (samePath(path, folder) || (spelling && sameSpelling(path, spelling)))) {
        return ["tab.select", { id: batch[j].tab }];
      }
    }
  }
  return current() ? ["space.new", { folder, machine: machine ?? "" }] : null;
}

// Descending uses the resolved folder, never an alternate spelling with ".." that lexical joins would collapse.
export function descendFolder(folder, spelling, name) {
  return joinFolder(folder || spelling || "", name);
}

// What Enter does: open the current folder when the input is empty and no list entry was chosen with the arrow
// keys; otherwise descend into the chosen matching subfolder, doing nothing when none matches.
export function enterAction({ folder, query, matches, at = 0, moved = false, loading = false, error = "" }) {
  if (loading || error || !folder) return null;
  if (query === "" && !moved) return { kind: "open", folder };
  const list = matches ?? [];
  if (!list.length) return query === "" ? { kind: "open", folder } : null;
  return { kind: "descend", name: list[Math.min(Math.max(0, at), list.length - 1)] };
}

// What Backspace does: in an empty input it goes to the parent folder as written (nothing at the root); with text it is
// the input's own native backward-delete.
export function backspaceAction({ folder, query }) {
  if (query !== "") return { kind: "native" };
  if (!folder) return null;
  const parent = parentRaw(folder);
  if (!parent || parent === folder) return null;
  return { kind: "parent", folder: parent };
}

// Which machines the picker accepts as shortcuts: Herdr's own layout entries plus the machines herdr-core knows from
// `hc machine ls`, since a connected machine can be absent from `machines()` until its layout has loaded. Temporary
// agent sandboxes are left out. A machine still loading its layout is switchable rather than refused.
export function groupMachines(herdr = [], core = []) {
  const layout = new Map();
  for (const machine of herdr ?? []) {
    if (!machine?.name || machine.temporary) continue;
    layout.set(machine.name, machine.layout);
  }
  const ready = new Set(), unavailable = new Set();
  for (const [name, state] of layout) {
    if (state === "unavailable") unavailable.add(name);
    else ready.add(name);
  }
  for (const machine of core ?? []) {
    if (!machine?.name || machine.temporary) continue;
    if (machine.state === "connected") {
      unavailable.delete(machine.name);
      ready.add(machine.name);
    } else if (layout.get(machine.name) !== "ready") {
      ready.delete(machine.name);
      unavailable.add(machine.name);
    }
  }
  return { machines: [...ready], unavailable: [...unavailable] };
}

export function machineShortcut(name, { machines = [], unavailable = [] } = {}) {
  const value = String(name ?? "");
  if (!value) return null;
  if ((machines ?? []).includes(value)) return { kind: "machine", machine: value };
  if ((unavailable ?? []).includes(value)) return { kind: "unavailable", machine: value };
  return null;
}

// Typed shortcuts in the picker's box: `~/` for that machine's home, `/` for the filesystem root on Linux and
// macOS, `X:` for a drive root on Windows, and `name:` for another machine Herdr knows. The path shortcuts need the
// current machine's home and platform; a machine name is matched on Enter so a folder query such as `build:logs` can
// still be typed. A drive is chosen before a machine of the same one-letter name; on Enter its fallback is the
// machine that name would have chosen when the drive can't be listed.
export function shortcutAction({ query, windows = false, machines = [], unavailable = [], ready = true, submit = false } = {}) {
  const text = String(query ?? "");
  if (text === "~/") return ready ? { kind: "home" } : null;
  if (text === "/") return ready && !windows ? { kind: "root" } : null;
  if (ready && windows && /^[A-Za-z]:$/.test(text)) {
    return {
      kind: "drive",
      folder: `${text[0].toUpperCase()}:\\`,
      fallback: submit ? machineShortcut(text.slice(0, -1), { machines, unavailable }) : null,
    };
  }
  if (submit && text.endsWith(":")) return machineShortcut(text.slice(0, -1), { machines, unavailable });
  return null;
}

// Whether every listing backend failed to start, rather than one of them starting and reporting that the folder
// couldn't be read: the machine is unreachable when none of them could even run.
export function unreachableAnswers(answers) {
  return (answers ?? []).every((answer) => Boolean(answer?.error));
}

const UNIX_UNAME = /^(Linux|Darwin|FreeBSD|OpenBSD|NetBSD|DragonFly|SunOS|AIX)/;
export function windowsFromUname(text) {
  const name = String(text ?? "").trim();
  return Boolean(name) && !UNIX_UNAME.test(name);
}
