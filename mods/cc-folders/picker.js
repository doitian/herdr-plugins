// The folder picker's state and transitions apart from Herdr: loading a folder, moving around, typed shortcuts and
// staged machine switches. The view passes the host, listing and UI callbacks in, so test/folder-picker.test.mjs runs
// these transitions under Node.

import { backspaceAction, descendFolder, enterAction, folderSearchPlan, folderStyleError, isWindowsPath, machineShortcut, matchFolders, matchFoldersAsync, parentRaw, samePath, sameSpelling, shortcutAction, startPath, typedPathFolder } from "./folders.js";

const failureLine = (error) => String(error?.message ?? error).split("\n")[0].slice(0, 200);
const SEARCH_DELAY = 150;
const SEARCH_WORKERS = 8;
const CACHE_SIZE = 128;
const CACHE_MS = 10_000;

export class Picker {
  constructor({
    machine = null,
    home = "",
    hostDirs,
    startOn,
    switchStartOn = null,
    listDirs,
    pause = async () => {},
    readBookmarks = () => [],
    saveBookmarks = () => {},
    machineGroups = () => ({ machines: [], unavailable: [] }),
    refreshMachines = null,
    notify = () => {},
    open = () => {},
    focus = () => {},
    scrollTop = () => {},
    setInput = () => {},
    changed = () => {},
  } = {}) {
    this.machine = machine;
    this.home = machine ? "" : home;
    this.windows = false;
    this.ready = false;
    this.folder = "";
    this.spelling = "";
    this.starter = "";
    this.readBookmarks = readBookmarks;
    this.saveBookmarks = saveBookmarks;
    this.bookmarks = readBookmarks(machine);
    this.query = "";
    this.children = [];
    this.sortedChildren = this.children;
    this.ordered = this.children;
    this.results = [];
    this.matchBase = "";
    this.searchJob = null;
    this.cache = new Map();
    this.inFlight = new Map();
    this.at = 0;
    this.moved = false;
    this.loading = true;
    this.error = "";
    this.switching = null;
    this.incompatibleFolder = "";
    this.closed = false;
    this.startSeq = 0;
    this.switchSeq = 0;
    this.retrySeq = 0;
    this.loadSeq = 0;
    this.driveSeq = 0;
    this.pathSeq = 0;
    this.openSeq = 0;
    this.openingSeq = -1;
    this.hostDirs = hostDirs;
    this.startOn = startOn;
    this.switchStartOn = switchStartOn ?? startOn;
    this.listDirs = listDirs;
    this.pause = pause;
    this.machineGroups = machineGroups;
    this.refreshMachines = refreshMachines;
    this.notify = notify;
    this.open = open;
    this.focus = focus;
    this.scrollTop = scrollTop;
    this.setInput = setInput;
    this.changed = changed;
  }

  close() {
    this.closed = true;
    this.startSeq++;
    this.switchSeq++;
    this.retrySeq++;
    this.loadSeq++;
    this.driveSeq++;
    this.resetSearch();
  }

  get searching() {
    return this.searchJob !== null;
  }

  // An open is still on its way: typing or moving to another folder drops it.
  get opening() {
    return this.openingSeq === this.pathSeq && !this.closed && !this.switching;
  }

  matches() {
    return this.query ? this.results : this.ordered;
  }

  setChildren(names) {
    this.children = names;
    this.sortedChildren = matchFolders(names, "");
    this.orderChildren();
  }

  targetPath(name, base = this.matchBase || this.folder) {
    if (this.windows ? isWindowsPath(name) : name.startsWith("/")) return name;
    return descendFolder(base, this.spelling, name);
  }

  bookmarkFor(path) {
    return this.bookmarks.find((bookmark) => samePath(bookmark, path));
  }

  bookmarkTarget() {
    if (this.closed || this.switching) return "";
    if (this.query) {
      const name = this.results[this.at];
      return name ? this.targetPath(name) : "";
    }
    if (this.loading || this.error) return "";
    return this.bookmarkFor(this.spelling) || this.bookmarkFor(this.folder)
      || (sameSpelling(parentRaw(this.spelling), this.starter) ? this.spelling : this.folder);
  }

  toggleBookmark() {
    const target = this.bookmarkTarget();
    if (!target) return null;
    const bookmarks = this.readBookmarks(this.machine);
    const next = bookmarks.some((path) => samePath(path, target))
      ? bookmarks.filter((path) => !samePath(path, target))
      : [...bookmarks, target];
    this.saveBookmarks(this.machine, next);
    this.bookmarks = next;
    this.orderChildren();
    this.changed();
    if (!this.query || !this.atStarter()) return null;
    // Re-rank the same query without moving away from the selected folder if it is still in the list.
    this.pathSeq++;
    this.searchJob = null;
    this.moved = true;
    return this.refreshSearch();
  }

  atStarter() {
    return this.starter && (samePath(this.folder, this.starter) || sameSpelling(this.spelling, this.starter));
  }

  pins(base) {
    if (!this.atStarter() || !samePath(this.folder, base) || !this.bookmarks.length) return [];
    return this.bookmarks.map((path) => {
      const parent = parentRaw(path);
      const name = path.slice(Math.max(path.lastIndexOf("/"), this.windows ? path.lastIndexOf("\\") : -1) + 1) || path;
      const direct = samePath(parent, base) && !samePath(path, base);
      return { name, label: direct ? name : path, direct };
    });
  }

  withPins(names, pins) {
    if (!pins.length) return names;
    const key = (name) => this.windows ? name.toLowerCase() : name;
    const direct = new Set(pins.filter((pin) => pin.direct).map((pin) => key(pin.name)));
    return [...pins.map((pin) => pin.label), ...names.filter((name) => !direct.has(key(name)))];
  }

  orderChildren() {
    const selected = !this.query && this.moved ? this.ordered[this.at] : undefined;
    this.ordered = this.withPins(this.sortedChildren, this.pins(this.folder));
    if (!this.query && this.moved) {
      const at = selected === undefined ? -1 : this.ordered.indexOf(selected);
      if (at >= 0) this.at = at;
      else {
        this.at = 0;
        this.moved = false;
      }
    }
  }

  resetSearch() {
    this.pathSeq++;
    this.searchJob = null;
    this.results = [];
    this.matchBase = "";
    this.at = 0;
    this.moved = false;
  }

  setQuery(value) {
    const query = String(value ?? "");
    if (query === this.query) return false;
    this.query = query;
    this.retrySeq++;
    this.resetSearch();
    this.scrollTop();
    return true;
  }

  clearInput() {
    this.resetSearch();
    this.query = "";
    this.setInput("");
  }

  readFolder(machine, folder, resolveOnly = false) {
    const key = JSON.stringify([machine, folder]);
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      if (cached.until > Date.now()) {
        this.cache.set(key, cached);
        return Promise.resolve(cached.result);
      }
    }
    if (resolveOnly) return this.listDirs(machine, folder, true);
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const task = this.listDirs(machine, folder).then((result) => {
      if (!this.closed) {
        this.cache.set(key, { result, until: Date.now() + CACHE_MS });
        if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value);
      }
      return result;
    }).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, task);
    return task;
  }

  async start() {
    const seq = ++this.startSeq;
    const machine = this.machine;
    this.loading = true;
    this.ready = false;
    this.changed();
    const info = await this.hostDirs(machine).catch(() => null);
    if (seq !== this.startSeq || this.closed) return;
    if (!info) {
      this.loading = false;
      this.error = `${machine} didn't answer`;
      this.changed();
      return;
    }
    this.home = info.home;
    this.windows = info.windows;
    const value = await this.startOn(machine, info).catch(() => null);
    if (seq !== this.startSeq || this.closed) return;
    if (value === null) {
      this.loading = false;
      this.error = `${machine} didn't answer`;
      this.changed();
      return;
    }
    this.folder = startPath(value, info.home);
    this.spelling = this.folder;
    this.starter = this.folder;
    this.ready = true;
    const loading = this.load(true);
    await Promise.all([loading, this.refreshSearch()]);
  }

  async load(starter = false) {
    const seq = ++this.loadSeq;
    const startup = this.startSeq;
    const folder = this.folder;
    const machine = this.machine;
    this.setChildren([]);
    this.at = 0;
    this.moved = false;
    this.loading = true;
    this.error = "";
    this.changed();
    try {
      const result = await this.readFolder(machine, folder);
      if (starter && startup === this.startSeq) this.starter = result.path;
      if (seq !== this.loadSeq) return;
      this.folder = result.path;
      this.spelling = folder;
      this.setChildren(result.names);
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.error = failureLine(error);
    }
    this.loading = false;
    if (!this.switching) this.focus();
    this.changed();
    if (!this.searching && !this.results.length) await this.refreshSearch();
  }

  change(value) {
    if (!this.setQuery(value)) return null;
    this.changed();
    return this.refreshSearch(true);
  }

  refreshSearch(delay = false) {
    const query = this.query;
    if (!query || !this.ready || this.closed || this.switching || this.searching) return null;
    const shortcut = shortcutAction({ query, windows: this.windows });
    const exact = typedPathFolder(this.folder, query, this.home, this.windows);
    const plan = folderSearchPlan(this.folder, query, this.home, this.windows);
    if (!this.machine && !shortcut && !exact && !plan && this.children.length < 256 && !this.pins(this.folder).length) {
      if (!this.loading) this.publish(this.folder, matchFolders(this.children, query));
      return null;
    }
    const job = { query, shortcut, exact, plan, task: null };
    this.searchJob = job;
    this.changed();
    return delay && (this.machine || !shortcut && !exact)
      ? this.pause(SEARCH_DELAY).then(() => this.runSearch(job))
      : this.runSearch(job);
  }

  runSearch(job) {
    if (job !== this.searchJob) return null;
    return job.task ??= this.search(job).finally(() => {
      if (job !== this.searchJob) return;
      this.searchJob = null;
      this.changed();
    });
  }

  async search(job) {
    const { query, shortcut, exact, plan } = job;
    const current = () => job === this.searchJob;
    if (shortcut?.kind === "drive") return this.tryDrive(shortcut, query);
    if (shortcut) {
      const task = this.runShortcut(shortcut, query);
      const seq = this.pathSeq;
      await task;
      return seq;
    }
    if (exact) {
      const found = await this.readFolder(this.machine, exact).catch(() => null);
      if (!current()) return;
      if (found) return this.acceptFolder(exact, found);
    }

    const base = plan?.base ?? this.folder;
    if (!base || (!plan && exact)) return;
    const parts = plan?.parts ?? [query];
    const root = base === this.folder && !this.loading
      ? { path: this.folder, names: this.children }
      : await this.readFolder(this.machine, base).catch(() => null);
    if (!root || !current()) return;

    await this.searchBranches(root, parts, current);
  }

  async searchBranches(root, parts, current) {
    const machine = this.machine;
    const pins = this.pins(root.path);
    const queue = [{ prefix: "", order: [] }];
    const found = [];
    let active = 0;
    let published = 0;
    let publishedAt = 0;
    const publish = () => {
      found.sort((a, b) => {
        for (let i = 0; i < a.order.length; i++) {
          if (a.order[i] !== b.order[i]) return a.order[i] - b.order[i];
        }
        return 0;
      });
      this.publish(root.path, found.flatMap((branch) => branch.names));
      published = found.length;
      publishedAt = Date.now();
    };
    const scan = async ({ prefix, order }) => {
      const listing = prefix
        ? await this.readFolder(machine, this.targetPath(prefix, root.path)).catch(() => null)
        : root;
      if (!listing || !current()) return;
      const depth = order.length;
      let names = await matchFoldersAsync(listing.names, parts[depth], this.pause, current);
      if (!current()) return;
      if (!depth && pins.length) {
        const matched = await matchFoldersAsync(pins.map((pin) => pin.name), parts[depth], this.pause, current);
        if (!current()) return;
        const order = new Map(matched.map((name, i) => [name, i]));
        const pinned = pins.filter((pin) => order.has(pin.name));
        pinned.sort((a, b) => order.get(a.name) - order.get(b.name));
        names = this.withPins(names, pinned);
      }
      if (!names.length) return;
      if (depth === parts.length - 1) {
        found.push({ order, names: prefix ? names.map((name) => `${prefix}/${name}`) : names });
        if (Date.now() - publishedAt >= SEARCH_DELAY) publish();
      } else {
        // Explore a branch as soon as it answers. Another slow parent doesn't hold up its descendants.
        for (let i = names.length - 1; i >= 0; i--) {
          queue.push({ prefix: prefix ? `${prefix}/${names[i]}` : names[i], order: [...order, i] });
        }
      }
    };
    await new Promise((resolve, reject) => {
      const pump = () => {
        while (current() && active < SEARCH_WORKERS && queue.length) {
          active++;
          scan(queue.pop()).then(() => { active--; pump(); }, reject);
        }
        if (!active) resolve();
      };
      pump();
    });
    if (current() && published !== found.length) publish();
  }

  publish(base, results) {
    const selected = this.moved ? this.results[this.at] : null;
    this.matchBase = base;
    this.results = results;
    const at = selected ? results.indexOf(selected) : 0;
    const next = Math.max(0, at);
    if (this.at !== next) this.scrollTop(next);
    this.at = next;
    this.changed();
  }

  acceptFolder(spelling, result) {
    this.folder = result.path;
    this.spelling = spelling;
    this.setChildren(result.names);
    this.loading = false;
    this.error = "";
    this.incompatibleFolder = "";
    this.loadSeq++;
    this.clearInput();
    this.scrollTop();
    this.focus();
    this.changed();
    return this.pathSeq;
  }

  submit(value, open = false) {
    if (this.closed || this.switching) return null;
    const changed = this.setQuery(value);
    const query = this.query;
    this.retrySeq++;
    // Enter on an empty box opens the folder shown. Its listing isn't needed for that, so a slow one doesn't swallow
    // the key.
    if (!query && this.loading && this.folder) {
      return this.openPath(this.spelling || this.folder);
    }
    const action = !open && shortcutAction({
      query,
      windows: this.windows,
      ready: this.ready,
      submit: true,
      ...this.machineGroups(),
    });
    if (action) {
      this.resetSearch();
      if (action.kind === "unavailable" && this.refreshMachines && query.length > 1) {
        return this.retryMachineShortcut(query);
      }
      return this.runShortcut(action, query, true);
    }
    if (changed) this.changed();
    const refresh = changed ? this.refreshSearch() : null;
    const job = this.searchJob;
    if (job && !this.results.length) {
      const seq = this.pathSeq;
      return this.runSearch(job).then((navigated) => {
        if (this.closed || this.switching) return null;
        if (seq === this.pathSeq) return this.activate(open);
        if (open && navigated === this.pathSeq && !this.query) return this.openFolder(this.folder);
        return null;
      });
    }
    return refresh ?? this.activate(open);
  }

  activate(open) {
    const enter = enterAction({
      folder: this.folder,
      query: this.query,
      matches: this.matches(),
      at: this.at,
      moved: this.moved,
      loading: this.loading && !this.results.length,
      error: this.results.length ? "" : this.error,
    });
    if (!enter) {
      if (!open && this.refreshMachines && this.query.length > 1 && this.query.endsWith(":")) {
        return this.retryMachineShortcut(this.query);
      }
      return null;
    }
    if (enter.kind === "open") return this.openFolder(enter.folder);
    return open ? this.openMatch(enter.name) : this.descend(enter.name);
  }

  async retryMachineShortcut(query) {
    const token = ++this.retrySeq;
    await this.refreshMachines().catch(() => null);
    if (token !== this.retrySeq || this.closed || this.switching || this.query !== query) return null;
    const action = shortcutAction({
      query,
      windows: this.windows,
      ready: this.ready,
      submit: true,
      ...this.machineGroups(),
    });
    if (!action) return null;
    return this.runShortcut(action, query, true);
  }

  runShortcut(action, query, submit = false) {
    if (action.kind === "home") {
      if (!this.home) return null;
      return this.goTo(this.home);
    }
    if (action.kind === "root") return this.goTo("/");
    if (action.kind === "machine" || action.kind === "unavailable") return this.applyMachine(action);
    if (action.kind === "drive") return this.tryDrive(action, query, submit);
    return null;
  }

  applyMachine(action) {
    if (action.kind === "unavailable") {
      this.refuseMachine(action.machine);
      return null;
    }
    if (action.kind === "machine") return this.switchMachine(action.machine);
    return null;
  }

  refuseMachine(machine) {
    this.clearInput();
    this.changed();
    this.notify({ title: `${machine} can't be reached now`, level: "error", timeout: 5000 });
  }

  async switchMachine(machine) {
    if (this.closed) return;
    const token = ++this.switchSeq;
    this.switching = machine;
    this.clearInput();
    this.driveSeq++;
    this.changed();
    const info = await this.hostDirs(machine).catch(() => null);
    if (token !== this.switchSeq || this.closed) return;
    if (!info) {
      this.switching = null;
      this.changed();
      this.notify({ title: `${machine} didn't answer`, level: "error", timeout: 5000 });
      return this.refreshSearch();
    }
    const value = await this.switchStartOn(machine, info).catch(() => null);
    if (token !== this.switchSeq || this.closed) return;
    if (value === null) {
      this.switching = null;
      this.changed();
      this.notify({ title: `${machine} didn't answer`, level: "error", timeout: 5000 });
      return this.refreshSearch();
    }
    const folder = startPath(value, info.home);
    const style = folderStyleError(folder, info.home);
    let result = null;
    let failure = style ? new Error(style) : null;
    if (!failure) {
      try {
        result = await this.readFolder(machine, folder);
      } catch (error) {
        failure = error;
      }
    }
    if (token !== this.switchSeq || this.closed) return;
    if (failure && failure.unreachable) {
      this.switching = null;
      this.changed();
      this.notify({ title: `${machine} didn't answer`, level: "error", timeout: 5000 });
      return this.refreshSearch();
    }
    this.startSeq++;
    this.machine = machine;
    this.home = info.home;
    this.windows = info.windows;
    this.folder = result ? result.path : folder;
    this.spelling = folder;
    this.starter = this.folder;
    this.bookmarks = this.readBookmarks(machine);
    this.setChildren(result ? result.names : []);
    this.incompatibleFolder = style ? folder : "";
    this.error = failure ? failureLine(failure) : "";
    this.loading = false;
    this.ready = true;
    this.switching = null;
    this.loadSeq++;
    this.scrollTop();
    this.focus();
    this.changed();
    return this.refreshSearch();
  }

  async tryDrive(action, query, submit = false) {
    const token = ++this.driveSeq;
    const machine = this.machine;
    const seq = this.pathSeq;
    const result = await this.readFolder(machine, action.folder).catch(() => null);
    if (token !== this.driveSeq || seq !== this.pathSeq || this.closed || this.machine !== machine || this.query !== query || this.switching) return null;
    if (result) return this.acceptFolder(action.folder, result);
    if (!submit) return null;
    return this.resolveMachine(query.slice(0, -1), () => token === this.driveSeq && this.machine === machine && this.query === query);
  }

  async resolveMachine(name, guard = () => true) {
    const known = machineShortcut(name, this.machineGroups());
    if (known?.kind === "machine") return this.applyMachine(known);
    if (!this.refreshMachines) return known ? this.applyMachine(known) : null;
    const token = ++this.retrySeq;
    await this.refreshMachines().catch(() => null);
    if (token !== this.retrySeq || this.closed || this.switching || !guard()) return null;
    const found = machineShortcut(name, this.machineGroups());
    return found ? this.applyMachine(found) : null;
  }

  goTo(folder) {
    if (!folder || this.closed || this.switching) return null;
    if (this.incompatibleFolder) {
      const style = folderStyleError(folder, this.home);
      if (style) {
        this.folder = folder;
        this.spelling = folder;
        this.setChildren([]);
        this.error = style;
        this.changed();
        return null;
      }
      this.incompatibleFolder = "";
    }
    this.folder = folder;
    this.spelling = folder;
    this.clearInput();
    this.scrollTop();
    this.changed();
    return this.load();
  }

  descend(name) {
    if (!name || this.switching) return null;
    return this.goTo(this.targetPath(name));
  }

  openMatch(name) {
    return this.openPath(this.targetPath(name));
  }

  async openPath(spelling, folder = "") {
    const machine = this.machine;
    const token = ++this.openSeq;
    const seq = this.pathSeq;
    const current = () => !this.closed && !this.switching && seq === this.pathSeq && token === this.openSeq;
    this.openingSeq = seq;
    this.changed();
    try {
      if (!folder) {
        const result = await this.readFolder(machine, spelling, true).catch((error) => {
          if (current()) this.notify({ title: failureLine(error), level: "error", timeout: 5000 });
          return null;
        });
        if (!result || !current()) return;
        folder = result.path;
      }
      return await this.open(folder, machine, spelling, current);
    } finally {
      if (token === this.openSeq) {
        this.openingSeq = -1;
        if (!this.closed) this.changed();
      }
    }
  }

  openFolder(folder) {
    if (!folder || this.closed || this.loading || this.error || this.switching) return;
    return this.openPath(this.spelling, folder);
  }

  backspace(value) {
    const query = String(value ?? this.query);
    if (this.closed) return null;
    if (query) return { kind: "native" };
    if (this.switching) return null;
    if (this.incompatibleFolder) {
      this.incompatibleFolder = "";
      return { kind: "parent", task: this.goTo(this.home) };
    }
    const action = backspaceAction({ folder: this.folder, query });
    if (!action) return null;
    return { kind: "parent", task: this.goTo(action.folder) };
  }

  moveSelection(by) {
    if (this.switching) return;
    const matches = this.matches();
    if (!matches.length) return;
    if (!this.query && !this.moved) {
      this.at = by > 0 ? 0 : matches.length - 1;
    } else {
      this.at = (this.at + by + matches.length) % matches.length;
    }
    this.moved = true;
    this.scrollTop(this.at);
  }
}
