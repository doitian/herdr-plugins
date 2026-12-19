// Folder picking apart from Herdr: where it starts, how paths move, what the typed text matches, and which space an
// opened folder belongs to. No Herdr imports, so test/folders.test.mjs runs it under Node.

export const DEFAULT_START = "$HOME/codebase";
export const FOLDER_ACTION = "mod.open:cc-folders";
export const folderKey = (platform) => (platform === "darwin" ? "cmd-shift-g" : "alt-shift-g");
export const HOME_TOKEN = /^(~|\$HOME|\$\{HOME\}|%USERPROFILE%)(.*)$/i;

// The scripts that list a folder's immediate subdirectories: Node where it is there, for any OS and any name; sh
// and PowerShell as fallbacks. The folder is always data: an argument or the process folder, never part of the
// script. Both fallbacks fail rather than report an empty folder they couldn't read.
export const LIST_JS = 'const fs=require("fs"),p=require("path");try{const d=process.argv[1],n=[];for(const e of fs.readdirSync(d)){try{if(fs.statSync(p.join(d,e)).isDirectory())n.push(e)}catch{}}process.stdout.write(JSON.stringify(n))}catch(e){process.stderr.write(String(e&&e.message||e));process.exit(1)}';
export const LIST_SH = 'if [ ! -d "$1" ] || [ ! -r "$1" ] || [ ! -x "$1" ]; then printf "not a readable folder: %s\\n" "$1" >&2; exit 1; fi; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -d "$p" ] || continue; b=${p##*/}; printf "%s\\0" "$b"; done';
export const LIST_PS = "$ErrorActionPreference='Stop'; try { Get-ChildItem -Force -Directory | ForEach-Object { $_.Name } } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";

// Windows paths are a drive letter or a UNC share; everything else is a POSIX path, where a backslash is an ordinary
// filename character.
const isWindowsPath = (path) => /^[A-Za-z]:[\\/]/.test(String(path ?? "")) || /^\\\\/.test(String(path ?? ""));

export function sepOf(path) {
  const s = String(path ?? "");
  if (!isWindowsPath(s)) return "/";
  return /^[A-Za-z]:\//.test(s) || (!s.includes("\\") && s.includes("/")) ? "/" : "\\";
}

// A path with its "." and ".." components resolved lexically on the target filesystem, without requiring the
// intermediate folders to exist. POSIX paths split only at "/", so a backslash stays part of a name; Windows paths
// split at both separators and stop at the drive root or UNC share root.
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

export function parentFolder(folder) {
  const s = cleanPath(folder);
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

export function samePath(a, b) {
  const aw = isWindowsPath(a), bw = isWindowsPath(b);
  if (aw !== bw) return false;
  if (!aw) return cleanPath(a) === cleanPath(b);
  const norm = (path) => cleanPath(String(path ?? "").replace(/\//g, "\\")).toLowerCase();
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

export function expandStart(value, home) {
  const raw = typeof value === "string" && value.trim() ? value.trim() : DEFAULT_START;
  const userHome = cleanPath(home);
  if (!userHome) return cleanPath(raw);
  const windowsHome = isWindowsPath(userHome);
  const fromHome = (rest) => (windowsHome ? rest.split(/[\\/]+/) : rest.split("/")).filter(Boolean)
    .reduce((at, part) => joinFolder(at, part), userHome);
  const token = HOME_TOKEN.exec(raw);
  if (token) return fromHome(token[2]);
  if (raw.startsWith("/") || isWindowsPath(raw)) return cleanPath(raw);
  return fromHome(raw);
}

export function displayPath(folder, home) {
  const f = cleanPath(folder);
  const h = cleanPath(home);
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

export function matchFolders(names, query) {
  const all = [...new Set((names ?? []).filter((name) => typeof name === "string" && name))];
  const q = String(query ?? "").toLowerCase();
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  if (!q) return all.sort(byName);
  const hits = [];
  for (const name of all) {
    const lower = name.toLowerCase();
    const at = lower.indexOf(q);
    if (at < 0) continue;
    hits.push({ name, rank: at === 0 ? (lower === q ? 0 : 1) : 2, at, length: name.length });
  }
  hits.sort((a, b) => a.rank - b.rank || a.at - b.at || a.length - b.length || byName(a.name, b.name));
  return hits.map((hit) => hit.name);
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

export function findOpenSpace(spaces, panes, folder, machine = null) {
  if (!folder) return null;
  const on = machine ?? null;
  const cwds = new Map();
  for (const pane of panes ?? []) {
    if (!pane?.terminal || !pane.cwd || !pane.tab) continue;
    const list = cwds.get(pane.tab) ?? [];
    list.push(pane.cwd);
    cwds.set(pane.tab, list);
  }
  const here = (spaces ?? []).filter((space) => (space.machine ?? null) === on);
  const byFolder = here.filter((space) => space.folder && samePath(space.folder, folder));
  const byPane = here.filter((space) => !byFolder.includes(space)
    && (space.tabs ?? []).some((tab) => (cwds.get(tab.id) ?? []).some((cwd) => samePath(cwd, folder))));
  const pick = (list) => list.find((space) => space.active) ?? list[0] ?? null;
  return pick(byFolder) ?? pick(byPane);
}

export function openFolderAction(spaces, panes, folder, machine = null) {
  const open = findOpenSpace(spaces, panes, folder, machine);
  return open ? ["space.select", { id: open.id }] : ["space.new", { folder, machine: machine ?? "" }];
}

// What Enter does: open the current folder only when the input is truly empty; otherwise descend into the chosen
// matching subfolder, doing nothing when none matches.
export function enterAction({ folder, query, matches, at = 0, loading = false, error = "" }) {
  if (loading || error || !folder) return null;
  if (query === "") return { kind: "open", folder };
  const list = matches ?? [];
  if (!list.length) return null;
  return { kind: "descend", name: list[Math.min(Math.max(0, at), list.length - 1)] };
}

// What Backspace does: in an empty input it goes to the parent folder (nothing at the root); with text it is the input's
// own native backward-delete.
export function backspaceAction({ folder, query }) {
  if (query !== "") return { kind: "native" };
  if (!folder) return null;
  const parent = parentFolder(folder);
  if (!parent || samePath(parent, folder)) return null;
  return { kind: "parent", folder: parent };
}
