// The folder picker's state and transitions apart from Herdr: loading a folder, moving around, typed shortcuts and
// staged machine switches. The view passes the host, listing and UI callbacks in, so test/folder-picker.test.mjs runs
// these transitions under Node.

import { backspaceAction, descendFolder, enterAction, folderStyleError, machineShortcut, matchFolders, shortcutAction, startPath, typedPathFolder } from "./folders.js";

const failureLine = (error) => String(error?.message ?? error).split("\n")[0].slice(0, 200);

export class Picker {
  constructor({
    machine = null,
    home = "",
    hostDirs,
    startOn,
    switchStartOn = null,
    listDirs,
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
    this.query = "";
    this.children = [];
    this.at = 0;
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
    this.hostDirs = hostDirs;
    this.startOn = startOn;
    this.switchStartOn = switchStartOn ?? startOn;
    this.listDirs = listDirs;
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
    this.pathSeq++;
  }

  matches() {
    return matchFolders(this.children, this.query);
  }

  setQuery(value) {
    this.query = String(value ?? "");
    this.at = 0;
    this.changed();
  }

  clearInput() {
    this.pathSeq++;
    this.query = "";
    this.at = 0;
    this.setInput("");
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
    this.ready = true;
    const typed = this.tryTypedPath(this.query, this.pathSeq);
    await Promise.all([this.load(), typed]);
  }

  async load() {
    const seq = ++this.loadSeq;
    const folder = this.folder;
    const machine = this.machine;
    this.children = [];
    this.at = 0;
    this.loading = true;
    this.error = "";
    this.changed();
    try {
      const result = await this.listDirs(machine, folder);
      if (seq !== this.loadSeq) return;
      this.folder = result.path;
      this.spelling = folder;
      this.children = result.names;
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.folder = folder;
      this.spelling = folder;
      this.children = [];
      this.error = failureLine(error);
    }
    this.loading = false;
    this.focus();
    this.changed();
  }

  change(value) {
    this.query = String(value ?? "");
    this.at = 0;
    this.retrySeq++;
    const token = ++this.pathSeq;
    this.changed();
    if (this.closed || this.switching) return null;
    const action = shortcutAction({
      query: this.query,
      windows: this.windows,
      ready: this.ready,
      submit: false,
      ...this.machineGroups(),
    });
    if (action) return this.runShortcut(action, this.query);
    return this.tryTypedPath(this.query, token);
  }

  // A typed path ending in a separator goes there as soon as the folder exists, without Enter: a full path can be
  // typed straight through. A path that doesn't list leaves the query and the current listing as they were.
  tryTypedPath(query, token) {
    if (!this.ready) return null;
    const folder = typedPathFolder(this.folder, query, this.home, this.windows);
    if (!folder) return null;
    return this.goTypedPath(folder, query, token);
  }

  async goTypedPath(folder, query, token) {
    const machine = this.machine;
    const result = await this.listDirs(machine, folder).catch(() => null);
    if (!result || token !== this.pathSeq || this.closed || this.switching || this.machine !== machine || this.query !== query) return null;
    this.folder = result.path;
    this.spelling = folder;
    this.children = result.names;
    this.loading = false;
    this.error = "";
    this.incompatibleFolder = "";
    this.loadSeq++;
    this.clearInput();
    this.scrollTop();
    this.focus();
    this.changed();
    return null;
  }

  submit(value) {
    this.query = String(value ?? "");
    this.retrySeq++;
    if (this.closed || this.switching) return null;
    const action = shortcutAction({
      query: this.query,
      windows: this.windows,
      ready: this.ready,
      submit: true,
      ...this.machineGroups(),
    });
    if (action) {
      if (action.kind === "unavailable" && this.refreshMachines && this.query.length > 1 && this.query.endsWith(":")) {
        return this.retryMachineShortcut(this.query);
      }
      return this.runShortcut(action, this.query, true);
    }
    const enter = enterAction({
      folder: this.folder,
      query: this.query,
      matches: this.matches(),
      at: this.at,
      loading: this.loading,
      error: this.error,
    });
    if (!enter) {
      if (this.refreshMachines && this.query.length > 1 && this.query.endsWith(":")) {
        return this.retryMachineShortcut(this.query);
      }
      return null;
    }
    if (enter.kind === "open") {
      this.openFolder(enter.folder);
      return null;
    }
    return this.descend(enter.name);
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
      return;
    }
    const value = await this.switchStartOn(machine, info).catch(() => null);
    if (token !== this.switchSeq || this.closed) return;
    if (value === null) {
      this.switching = null;
      this.changed();
      this.notify({ title: `${machine} didn't answer`, level: "error", timeout: 5000 });
      return;
    }
    const folder = startPath(value, info.home);
    const style = folderStyleError(folder, info.home);
    let result = null;
    let failure = style ? new Error(style) : null;
    if (!failure) {
      try {
        result = await this.listDirs(machine, folder);
      } catch (error) {
        failure = error;
      }
    }
    if (token !== this.switchSeq || this.closed) return;
    if (failure && failure.unreachable) {
      this.switching = null;
      this.changed();
      this.notify({ title: `${machine} didn't answer`, level: "error", timeout: 5000 });
      return;
    }
    this.startSeq++;
    this.machine = machine;
    this.home = info.home;
    this.windows = info.windows;
    this.folder = result ? result.path : folder;
    this.spelling = folder;
    this.children = result ? result.names : [];
    this.incompatibleFolder = style ? folder : "";
    this.error = failure ? failureLine(failure) : "";
    this.loading = false;
    this.ready = true;
    this.switching = null;
    this.loadSeq++;
    this.clearInput();
    this.scrollTop();
    this.focus();
    this.changed();
  }

  async tryDrive(action, query, submit = false) {
    const token = ++this.driveSeq;
    const machine = this.machine;
    const result = await this.listDirs(machine, action.folder).catch(() => null);
    if (token !== this.driveSeq || this.closed || this.machine !== machine || this.query !== query || this.switching) return null;
    if (result) return this.goTo(result.path);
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
    if (!folder || this.switching) return null;
    if (this.incompatibleFolder) {
      const style = folderStyleError(folder, this.home);
      if (style) {
        this.folder = folder;
        this.spelling = folder;
        this.children = [];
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
    return this.goTo(descendFolder(this.folder, this.spelling, name));
  }

  openFolder(folder) {
    if (!folder || this.loading || this.error || this.switching) return;
    this.open(folder, this.machine, this.spelling);
  }

  backspace(value) {
    this.query = String(value ?? this.query);
    if (this.closed || this.switching) return null;
    if (this.incompatibleFolder && this.query === "") {
      this.incompatibleFolder = "";
      return { kind: "parent", task: this.goTo(this.home) };
    }
    const action = backspaceAction({ folder: this.folder, query: this.query });
    if (!action) return null;
    if (action.kind === "native") return { kind: "native" };
    return { kind: "parent", task: this.goTo(action.folder) };
  }

  moveSelection(by) {
    if (!this.query || this.switching) return;
    const matches = this.matches();
    if (!matches.length) return;
    this.at = (this.at + by + matches.length) % matches.length;
  }
}
