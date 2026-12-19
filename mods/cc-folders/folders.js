// Folder picking apart from Herdr: where it starts, how paths move, what the typed text matches, and which space an
// opened folder belongs to. No Herdr imports, so test/folders.test.mjs runs it under Node.

export const DEFAULT_START = "$HOME/codebase";
export const FOLDER_ACTION = "mod.open:cc-folders";
export const folderKey = (platform) => (platform === "darwin" ? "cmd-shift-g" : "alt-shift-g");
export const HOME_TOKEN = /^(~|\$HOME|\$\{HOME\}|%USERPROFILE%)(.*)$/i;

// The scripts that list a folder's immediate subdirectories: Node where it is there, for any OS and any name; sh
// and PowerShell as fallbacks. The folder is always an argument or a single-quoted PowerShell literal, never shell
// text.
export const LIST_JS = 'const fs=require("fs"),p=require("path");try{const d=process.argv[1],n=[];for(const e of fs.readdirSync(d)){try{if(fs.statSync(p.join(d,e)).isDirectory())n.push(e)}catch{}}process.stdout.write(JSON.stringify(n))}catch(e){process.stderr.write(String(e&&e.message||e));process.exit(1)}';
export const LIST_SH = 'for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -d "$p" ] || continue; b=${p##*/}; printf "%s\\0" "$b"; done';
export const quotePs = (s) => `'${String(s).replace(/'/g, "''")}'`;
export const powershellListCommand = (folder) => `Get-ChildItem -LiteralPath ${quotePs(folder)} -Force -Directory | ForEach-Object { $_.Name }`;

const slash = (path) => String(path ?? "").replace(/\\/g, "/");
const windowsPath = (path) => /^[A-Za-z]:[\\/]/.test(path) || /^\\\\/.test(path);

export function cleanPath(path) {
  let s = String(path ?? "");
  if (!s) return "";
  while (s.length > 1 && /[\\/]$/.test(s) && !/^[A-Za-z]:[\\/]$/.test(s) && s !== "\\\\" && s !== "//") s = s.slice(0, -1);
  return s;
}

export function sepOf(path) {
  const s = String(path ?? "");
  return /^[A-Za-z]:\\/.test(s) || s.startsWith("\\\\") || (s.includes("\\") && !s.includes("/")) ? "\\" : "/";
}

export function joinFolder(parent, child) {
  const base = cleanPath(parent);
  const name = String(child ?? "");
  if (!base) return name;
  if (base === "/") return `/${name}`;
  const sep = sepOf(base);
  if (/[\\/]$/.test(base)) return `${base}${name}`;
  return `${base}${sep}${name}`;
}

export function parentFolder(folder) {
  const s = cleanPath(folder);
  if (!s || s === "/" || /^[A-Za-z]:[\\/]$/.test(s)) return s;
  const at = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  if (at < 0) return s;
  if (at === 0) return s[0];
  if (at === 2 && /^[A-Za-z]:/.test(s)) return s.slice(0, 3);
  return s.slice(0, at);
}

export function samePath(a, b) {
  const norm = (path) => {
    const s = cleanPath(slash(path));
    return windowsPath(path) ? s.toLowerCase() : s;
  };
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
  const fromHome = (rest) => {
    const parts = rest.split(/[\\/]+/).filter(Boolean);
    return parts.reduce((at, part) => joinFolder(at, part), userHome);
  };
  if (!userHome) return cleanPath(raw);
  const token = HOME_TOKEN.exec(raw);
  if (token) return fromHome(token[2]);
  if (raw.startsWith("/") || windowsPath(raw)) return cleanPath(raw);
  return fromHome(raw);
}

export function displayPath(folder, home) {
  const f = cleanPath(slash(folder));
  const h = cleanPath(slash(home));
  if (h) {
    if (f === h) return "~";
    if (h === "/" ? f.startsWith("/") : f.startsWith(`${h}/`)) return `~${f.slice(h.length)}`;
  }
  return f;
}


export function matchFolders(names, query) {
  const all = [...new Set((names ?? []).filter((name) => typeof name === "string" && name))];
  const q = String(query ?? "").trim().toLowerCase();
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

export function targetMachine(spaces, focused) {
  const list = spaces ?? [];
  const space = list.find((s) => s.id === focused?.space) ?? list.find((s) => s.active);
  if (space) return space.machine ?? null;
  const address = String(focused?.terminal ?? "");
  const cut = address.lastIndexOf("/");
  return cut > 0 ? address.slice(0, cut) : null;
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
