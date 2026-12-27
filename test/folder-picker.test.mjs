// node --test
// The folder picker's transitions apart from Herdr: typed shortcuts, staged machine switches and stale load guards
// (mods/cc-folders/picker.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Picker } from "../mods/cc-folders/picker.js";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function makePicker({ machine = null, home = "/home/me", hostDirs, startOn, switchStartOn, listDirs, pause, readBookmarks, saveBookmarks, machineGroups, refreshMachines, open, changed } = {}) {
  const notes = [];
  const opened = [];
  const inputs = [];
  const picker = new Picker({
    machine,
    home,
    hostDirs: hostDirs ?? (async (m) => m
      ? { home: `/home/${m}`, appHome: `/home/${m}/.config/herdr-app`, windows: false }
      : { home, appHome: `${home}/.config/herdr-app`, windows: false }),
    startOn: startOn ?? (async (m) => m ? `/home/${m}/codebase` : "/home/me/work"),
    switchStartOn,
    listDirs: listDirs ?? (async (_m, folder) => ({ path: folder, names: [] })),
    pause,
    readBookmarks,
    saveBookmarks,
    machineGroups: machineGroups ?? (() => ({ machines: [], unavailable: [] })),
    refreshMachines,
    notify: (note) => notes.push(note),
    open: open ?? ((folder, machine, spelling) => opened.push([folder, machine, spelling])),
    focus: () => {},
    scrollTop: () => {},
    setInput: (value) => inputs.push(value),
    changed,
  });
  return { picker, notes, opened, inputs };
}

test("Ctrl+Enter opens the current or selected folder without listing the selected folder's children", async () => {
  const requests = [];
  const { picker, opened } = makePicker({
    machine: "box",
    listDirs: async (machine, folder, resolveOnly) => {
      requests.push([machine, folder, Boolean(resolveOnly)]);
      if (folder.endsWith("/Alias-build")) return { path: "/srv/build", names: [] };
      if (folder.endsWith("/Alias")) return { path: "/srv/main", names: ["app"] };
      return { path: folder, names: ["Alias", "Alias-build"] };
    },
  });
  const root = "/home/box/codebase";
  await picker.start();
  await picker.submit("", true);
  await picker.change("alias");
  picker.moveSelection(1);
  await picker.submit("alias", true);
  assert.deepEqual(opened, [[root, "box", root], ["/srv/build", "box", `${root}/Alias-build`]]);
  assert.equal(picker.folder, root);

  await picker.change("Alias");
  await picker.submit("Alias");
  assert.equal(picker.folder, "/srv/main");
  assert.deepEqual(picker.matches(), ["app"]);
  assert.deepEqual(requests, [["box", root, false], ["box", `${root}/Alias-build`, true], ["box", `${root}/Alias`, false]]);
});

test("arrow keys choose a listed subfolder before anything is typed", async () => {
  const root = "/home/me/work";
  const tree = new Map([[root, ["alpha", "beta"]], [`${root}/alpha`, ["inner"]], [`${root}/beta`, []]]);
  const { picker, opened } = makePicker({
    listDirs: async (_machine, folder) => ({ path: folder, names: tree.get(folder) ?? [] }),
  });
  await picker.start();
  await picker.submit("", true);
  picker.moveSelection(1);
  assert.equal(picker.matches()[picker.at], "alpha");
  picker.moveSelection(1);
  assert.equal(picker.matches()[picker.at], "beta");
  picker.moveSelection(1);
  assert.equal(picker.matches()[picker.at], "alpha");
  await picker.submit("");
  assert.equal(picker.folder, `${root}/alpha`);
  assert.equal(picker.moved, false);
  await picker.submit("", true);
  assert.deepEqual(opened, [[root, null, root], [`${root}/alpha`, null, `${root}/alpha`]]);
  picker.moveSelection(-1);
  assert.equal(picker.matches()[picker.at], "inner");
  await picker.submit("", true);
  assert.deepEqual(opened, [[root, null, root], [`${root}/alpha`, null, `${root}/alpha`], [`${root}/alpha/inner`, null, `${root}/alpha/inner`]]);
});

test("arrow keys do nothing on an empty list and keep choosing the same folder after pins reorder it", async () => {
  const root = "/home/me/work";
  const { picker } = makePicker({
    listDirs: async (_machine, folder) => ({ path: folder, names: [] }),
  });
  await picker.start();
  picker.moveSelection(1);
  assert.equal(picker.moved, false);
  assert.equal(picker.at, 0);

  const pinned = makePicker({
    readBookmarks: () => [`${root}/beta`],
    listDirs: async (_machine, folder) => ({ path: folder, names: ["alpha", "beta"] }),
  });
  await pinned.picker.start();
  assert.deepEqual(pinned.picker.matches(), ["beta", "alpha"]);
  pinned.picker.moveSelection(1);
  assert.equal(pinned.picker.matches()[pinned.picker.at], "beta");
  pinned.picker.bookmarks = [];
  pinned.picker.orderChildren();
  assert.equal(pinned.picker.matches()[pinned.picker.at], "beta");
  assert.equal(pinned.picker.moved, true);
});

test("Ctrl+Enter opens a remote folder even while its children are still loading", async () => {
  const listing = deferred();
  const requested = deferred();
  const { picker, opened } = makePicker({
    machine: "box",
    listDirs: async (_machine, folder, resolveOnly) => {
      if (resolveOnly) return { path: "/srv/code", names: [] };
      requested.resolve();
      await listing.promise;
      return { path: folder, names: ["child"] };
    },
  });
  const starting = picker.start();
  await requested.promise;
  await picker.submit("", true);
  assert.deepEqual(opened, [["/srv/code", "box", "/home/box/codebase"]]);
  assert.equal(picker.loading, true);
  listing.resolve();
  await starting;
});

test("remote typing coalesces path searches and a stale branch cannot start another request or replace fresh results", async () => {
  const timers = [];
  const slow = deferred();
  const started = deferred();
  const requests = [];
  const root = "/home/box/codebase";
  const { picker } = makePicker({
    machine: "box",
    pause: () => {
      const timer = deferred();
      timers.push(timer);
      return timer.promise;
    },
    listDirs: async (_machine, folder) => {
      requests.push(folder);
      if (folder === root) return { path: folder, names: ["foo", "other"] };
      if (folder === `${root}/foo`) {
        started.resolve();
        await slow.promise;
        return { path: folder, names: ["bar"] };
      }
      throw new Error(`unexpected listing: ${folder}`);
    },
  });
  await picker.start();
  const trailing = picker.change("foo/");
  const middle = picker.change("foo/ba");
  const deep = picker.change("foo/bar/test");
  assert.equal(picker.query, "foo/bar/test");
  assert.deepEqual(requests, [root]);
  timers[0].resolve();
  timers[1].resolve();
  await Promise.all([trailing, middle]);
  assert.deepEqual(requests, [root]);

  timers[2].resolve();
  await started.promise;
  const fresh = picker.change("other");
  assert.deepEqual(picker.matches(), []);
  timers[3].resolve();
  await fresh;
  assert.deepEqual(picker.matches(), ["other"]);
  slow.resolve();
  await deep;
  assert.deepEqual(requests, [root, `${root}/foo`]);
  assert.deepEqual(picker.matches(), ["other"]);
  assert.equal(picker.folder, root);
});

test("a long remote list yields to fresh input during fuzzy matching", async () => {
  const yielded = deferred();
  const resume = deferred();
  const root = "/home/box/codebase";
  const { picker } = makePicker({
    machine: "box",
    pause: async (ms) => {
      if (ms > 1) return;
      yielded.resolve();
      await resume.promise;
    },
    listDirs: async () => ({
      path: root,
      names: Array.from({ length: 512 }, (_, i) => `project-${i}`),
    }),
  });
  await picker.start();
  const search = picker.change("pro");
  await yielded.promise;
  picker.change("");
  assert.equal(picker.query, "");
  assert.equal(picker.matches()[0], "project-0");
  resume.resolve();
  await search;
  assert.equal(picker.matches()[0], "project-0");
  assert.equal(picker.matches().at(-1), "project-511");
});

test("each path component fans out across all matching branches, with incremental results and cached prefixes", async () => {
  const root = "/home/box/codebase";
  const slow = deferred();
  const partial = deferred();
  const requests = [];
  const tree = new Map([
    ["", ["foo", "foo-next", "foo-offline", "unrelated"]],
    ["foo", ["bar", "bar-tools", "unrelated"]],
    ["foo-next", ["bar-assets"]],
    ["foo/bar", ["tests", "test"]],
    ["foo/bar-tools", ["testing"]],
    ["foo-next/bar-assets", ["test-plugins", "testdata"]],
  ]);
  const { picker, opened } = makePicker({
    machine: "box",
    changed: () => {
      if (picker.matches().includes("foo-next/bar-assets/test-plugins")) partial.resolve();
    },
    listDirs: async (_m, folder, resolveOnly) => {
      const relative = folder.slice(root.length + 1);
      requests.push(relative);
      if (relative === "foo") await slow.promise;
      if (relative === "foo-offline") throw new Error("not readable");
      if (resolveOnly) return { path: "/srv/testdata", names: [] };
      assert.ok(tree.has(relative), `unexpected listing: ${folder}`);
      return { path: folder, names: tree.get(relative) };
    },
  });
  await picker.start();
  const search = picker.change("foo/bar/test");
  await partial.promise;
  assert.deepEqual(picker.matches(), ["foo-next/bar-assets/test-plugins", "foo-next/bar-assets/testdata"]);
  picker.moveSelection(1);
  slow.resolve();
  await search;
  assert.deepEqual(picker.matches(), [
    "foo/bar/test", "foo/bar/tests", "foo/bar-tools/testing",
    "foo-next/bar-assets/test-plugins", "foo-next/bar-assets/testdata",
  ]);
  await picker.submit("foo/bar/test", true);
  assert.deepEqual(opened, [["/srv/testdata", "box", `${root}/foo-next/bar-assets/testdata`]]);
  const before = requests.length;
  await picker.change("foo/bar/testdata");
  assert.deepEqual(picker.matches(), ["foo-next/bar-assets/testdata"]);
  // A failed branch can be retried, but editing the leaf doesn't re-list any successful prefix.
  assert.deepEqual(requests.slice(before), ["foo-offline"]);
});

test("Windows path searches accept mixed separators and pending Enter searches the latest text immediately", async () => {
  const timer = deferred();
  const root = "C:\\work";
  const tree = new Map([
    [root, ["FooOne", "FooTwo"]],
    [`${root}\\FooOne`, ["bar-one"]],
    [`${root}\\FooTwo`, ["bar-two"]],
    [`${root}\\FooOne\\bar-one`, ["tests"]],
    [`${root}\\FooTwo\\bar-two`, ["build", "testing"]],
    [`${root}\\FooOne\\bar-one\\tests`, ["fixtures"]],
  ]);
  const { picker } = makePicker({
    machine: "win",
    hostDirs: async () => ({ home: "C:\\Users\\me", windows: true }),
    startOn: async () => root,
    pause: () => timer.promise,
    listDirs: async (_m, folder) => {
      assert.ok(tree.has(folder), `unexpected listing: ${folder}`);
      return { path: folder, names: tree.get(folder) };
    },
  });
  await picker.start();
  const queued = picker.change("foo\\bar/test");
  await picker.submit("foo\\bar/test");
  assert.equal(picker.folder, `${root}\\FooOne\\bar-one\\tests`);
  assert.deepEqual(picker.matches(), ["fixtures"]);
  timer.resolve();
  await queued;
});

test("bookmarks persist per machine, pin a direct child once, and extend relative search only at the resolved starter", async () => {
  const saved = new Map([["box", ["/srv/extra/remote-tools"]], ["other", ["/other/favorite"]]]);
  const tree = new Map([
    ["/home/box/codebase", { path: "/work", names: ["aaa", "remote-local", "zeta"] }],
    ["/work", { path: "/work", names: ["aaa", "remote-local", "zeta"] }],
    ["/work/aaa", { path: "/work/aaa", names: ["remote-ordinary"] }],
    ["/work/remote-local", { path: "/work/remote-local", names: ["build"] }],
    ["/srv/extra/remote-tools", { path: "/srv/extra/remote-tools", names: ["tests"] }],
    ["/home/other/codebase", { path: "/other", names: ["first", "favorite"] }],
  ]);
  const { picker, opened } = makePicker({
    machine: "box",
    machineGroups: () => ({ machines: ["other"], unavailable: [] }),
    readBookmarks: (machine) => saved.get(machine) ?? [],
    saveBookmarks: (machine, bookmarks) => saved.set(machine, bookmarks),
    listDirs: async (_machine, folder) => {
      if (folder === "/srv/extra/remote-tools/tests") return { path: folder, names: [] };
      assert.ok(tree.has(folder), `unexpected listing: ${folder}`);
      return tree.get(folder);
    },
  });
  await picker.start();
  await picker.change("ze");
  await picker.toggleBookmark();
  assert.equal(picker.bookmarkFor("/work/zeta"), "/work/zeta");
  assert.deepEqual(saved.get("box"), ["/srv/extra/remote-tools", "/work/zeta"]);
  await picker.change("");
  assert.deepEqual(picker.matches(), ["/srv/extra/remote-tools", "zeta", "aaa", "remote-local"]);

  await picker.change("remote");
  assert.deepEqual(picker.matches(), ["/srv/extra/remote-tools", "remote-local"]);
  await picker.change("remote/test");
  assert.deepEqual(picker.matches(), ["/srv/extra/remote-tools/tests"]);
  await picker.submit("remote/test", true);
  assert.deepEqual(opened, [["/srv/extra/remote-tools/tests", "box", "/srv/extra/remote-tools/tests"]]);

  await picker.goTo("/work/aaa");
  await picker.change("remote");
  assert.deepEqual(picker.matches(), ["remote-ordinary"]);
  await picker.goTo("/work");
  await picker.change("ze");
  await picker.toggleBookmark();
  await picker.change("");
  assert.deepEqual(picker.matches(), ["/srv/extra/remote-tools", "aaa", "remote-local", "zeta"]);
  assert.deepEqual(saved.get("box"), ["/srv/extra/remote-tools"]);

  await picker.submit("other:");
  assert.deepEqual(picker.matches(), ["favorite", "first"]);
  assert.deepEqual(saved.get("other"), ["/other/favorite"]);
});

test("bookmarking the current folder outside the starter pins it after reopening the picker", async () => {
  let saved = [];
  const options = {
    readBookmarks: () => saved,
    saveBookmarks: (_machine, bookmarks) => { saved = bookmarks; },
    listDirs: async (_machine, folder) => ({ path: folder, names: ["child"] }),
  };
  const first = makePicker(options).picker;
  await first.start();
  await first.goTo("/srv/tools");
  await first.toggleBookmark();
  assert.deepEqual(first.matches(), ["child"]);
  assert.equal(first.bookmarkTarget(), "/srv/tools");
  assert.equal(first.bookmarkFor(first.bookmarkTarget()), "/srv/tools");
  first.close();

  const reopened = makePicker(options).picker;
  await reopened.start();
  assert.deepEqual(reopened.matches(), ["/srv/tools", "child"]);
  await reopened.change("tool");
  assert.deepEqual(reopened.matches(), ["/srv/tools"]);
});

test("a machine shortcut waits for Enter so a folder query with its prefix can still be typed", async () => {
  const hostCalls = [];
  const { picker, notes, inputs } = makePicker({
    machineGroups: () => ({ machines: ["build"], unavailable: [] }),
    hostDirs: async (m) => {
      hostCalls.push(m);
      return m === "build"
        ? { home: "/home/build", appHome: "/home/build/.config/herdr-app", windows: false }
        : { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false };
    },
    startOn: async (m) => m === "build" ? "/srv/build" : "/home/me/work",
    listDirs: async (m, folder) => m === "build"
      ? { path: "/srv/build", names: [] }
      : { path: folder, names: ["build:logs"] },
  });
  await picker.start();
  assert.equal(picker.machine, null);
  assert.equal(picker.ready, true);

  assert.equal(picker.change("build:"), null);
  assert.equal(picker.machine, null);
  assert.equal(picker.switching, null);
  assert.deepEqual(picker.matches(), ["build:logs"]);
  assert.equal(picker.change("build:logs"), null);
  assert.equal(picker.machine, null);
  assert.deepEqual(picker.matches(), ["build:logs"]);
  assert.equal(hostCalls.filter((m) => m === "build").length, 0);

  await picker.submit("build:");
  assert.equal(picker.machine, "build");
  assert.equal(picker.folder, "/srv/build");
  assert.equal(hostCalls.filter((m) => m === "build").length, 1);
  assert.deepEqual(notes, []);
  assert.equal(inputs.includes(""), true);

  const offline = makePicker({
    machineGroups: () => ({ machines: [], unavailable: ["away"] }),
    listDirs: async (_m, folder) => ({ path: folder, names: ["away:logs"] }),
  });
  await offline.picker.start();
  assert.equal(offline.picker.change("away:"), null);
  assert.equal(offline.picker.query, "away:");
  assert.deepEqual(offline.picker.matches(), ["away:logs"]);
  assert.deepEqual(offline.notes, []);
  assert.deepEqual(offline.inputs, []);
});

test("a typed path ending in / goes there immediately when the folder exists", async () => {
  const listed = [];
  const { picker, inputs } = makePicker({
    home: "/home/me",
    startOn: async () => "/home/me/work",
    listDirs: async (m, folder) => {
      listed.push([m, folder]);
      if (["/home/me/work", "/home/me/work/src", "/srv/app", "/home/me/code"].includes(folder)) {
        return { path: folder, names: ["child"] };
      }
      throw new Error(`not a readable folder: ${folder}`);
    },
  });
  await picker.start();
  await picker.change("src/");
  assert.equal(picker.folder, "/home/me/work/src");
  assert.equal(picker.query, "");
  assert.deepEqual(picker.children, ["child"]);
  assert.equal(picker.loading, false);
  assert.equal(picker.error, "");
  assert.equal(inputs.at(-1), "");
  await picker.change("/srv/app/");
  assert.equal(picker.folder, "/srv/app");
  assert.equal(picker.query, "");
  await picker.change("~/code/");
  assert.equal(picker.folder, "/home/me/code");
  assert.equal(picker.query, "");
  // A missing typed folder leaves the query and current listing alone.
  await picker.change("missing/");
  assert.equal(picker.folder, "/home/me/code");
  assert.equal(picker.query, "missing/");
  assert.deepEqual(picker.children, ["child"]);
  assert.deepEqual(picker.matches(), []);
  assert.ok(listed.some(([, folder]) => folder === "/home/me/code/missing"));
});

test("a typed path keeps literal spaces and Windows drive-root paths", async () => {
  const asked = [];
  const { picker } = makePicker({
    home: "/home/me",
    startOn: async () => "/home/me/work",
    listDirs: async (m, folder) => {
      asked.push(folder);
      if (["/home/me/work", "/tmp/team", "/tmp/team "].includes(folder)) return { path: folder, names: ["child"] };
      throw new Error(`not a readable folder: ${folder}`);
    },
  });
  await picker.start();
  await picker.change("/tmp/team /");
  assert.equal(picker.folder, "/tmp/team ");
  await picker.change("/tmp/team/");
  assert.equal(picker.folder, "/tmp/team");
  assert.ok(asked.includes("/tmp/team "));

  const windowsAsked = [];
  const win = makePicker({
    machine: null,
    home: "D:\\Users\\me",
    hostDirs: async () => ({ home: "D:\\Users\\me", appHome: "D:\\Users\\me\\.config\\herdr-app", windows: true }),
    startOn: async () => "D:\\work",
    listDirs: async (m, folder) => {
      windowsAsked.push(folder);
      if (folder === "D:\\work" || folder === "D:\\src") return { path: folder, names: ["child"] };
      throw new Error(`not a readable folder: ${folder}`);
    },
  });
  await win.picker.start();
  await win.picker.change("\\src\\");
  assert.equal(win.picker.folder, "D:\\src");
  assert.ok(windowsAsked.includes("D:\\src"));
});

test("typed paths classify home tokens and Windows syntax for the target platform", async () => {
  const asked = [];
  const { picker } = makePicker({
    home: "/home/me",
    startOn: async () => "/work",
    listDirs: async (m, folder) => {
      asked.push(folder);
      if (["/work", "/work/~scratch", "/home/me/scratch", "/work/C:/src"].includes(folder)) {
        return { path: folder, names: ["child"] };
      }
      throw new Error(`not a readable folder: ${folder}`);
    },
  });
  await picker.start();
  await picker.change("~scratch/");
  assert.equal(picker.folder, "/work/~scratch");
  await picker.change("/work/");
  await picker.change("~/scratch/");
  assert.equal(picker.folder, "/home/me/scratch");
  await picker.change("/work/");
  await picker.change("C:/src/");
  assert.equal(picker.folder, "/work/C:/src");
  assert.ok(asked.includes("/work/C:/src"));
  assert.ok(!asked.includes("C:/src"));
});

test("a typed path entered while startup is pending goes there when ready", async () => {
  const host = deferred();
  const asked = [];
  const { picker, inputs } = makePicker({
    home: "/home/me",
    hostDirs: async () => host.promise,
    startOn: async () => "/home/me/work",
    listDirs: async (m, folder) => {
      asked.push(folder);
      if (folder === "/home/me/work" || folder === "/srv/app") return { path: folder, names: ["child"] };
      throw new Error(`not a readable folder: ${folder}`);
    },
  });
  const starting = picker.start();
  assert.equal(picker.change("/srv/app/"), null);
  assert.equal(picker.query, "/srv/app/");
  host.resolve({ home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false });
  await starting;
  assert.equal(picker.folder, "/srv/app");
  assert.equal(picker.query, "");
  assert.deepEqual(picker.children, ["child"]);
  assert.equal(inputs.at(-1), "");
  assert.ok(asked.includes("/srv/app"));
});

test("a superseded typed path is not revived when startup becomes ready", async () => {
  const host = deferred();
  const asked = [];
  const { picker } = makePicker({
    home: "/home/me",
    hostDirs: async () => host.promise,
    startOn: async () => "/home/me/work",
    listDirs: async (m, folder) => {
      asked.push(folder);
      if (folder === "/home/me/work") return { path: folder, names: ["child"] };
      throw new Error(`not a readable folder: ${folder}`);
    },
  });
  const starting = picker.start();
  picker.change("/srv/app/");
  picker.change("child");
  host.resolve({ home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false });
  await starting;
  assert.equal(picker.folder, "/home/me/work");
  assert.equal(picker.query, "child");
  assert.deepEqual(picker.children, ["child"]);
  assert.ok(!asked.includes("/srv/app"));
});

test("a typed path answer that arrives after the input changed is ignored", async () => {
  const slow = deferred();
  const { picker } = makePicker({
    home: "/home/me",
    startOn: async () => "/home/me/work",
    listDirs: async (m, folder) => {
      if (folder === "/home/me/work/slow") return slow.promise;
      return { path: folder, names: ["child"] };
    },
  });
  await picker.start();
  const task = picker.change("slow/");
  picker.change("child");
  slow.resolve({ path: "/home/me/work/slow", names: ["old-child"] });
  await task;
  assert.equal(picker.folder, "/home/me/work");
  assert.equal(picker.query, "child");
  assert.deepEqual(picker.children, ["child"]);
});

test("a failed initial host probe still lets a machine shortcut switch on Enter", async () => {
  const { picker, notes } = makePicker({
    machine: "d7l",
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "d7l"
      ? null
      : { home: "/home/box", appHome: "/home/box/.config/herdr-app", windows: true },
    startOn: async () => "/srv/code",
    listDirs: async () => ({ path: "/srv/code", names: ["app"] }),
  });
  await picker.start();
  assert.equal(picker.ready, false);
  assert.equal(picker.error, "d7l didn't answer");
  assert.equal(picker.machine, "d7l");

  await picker.submit("box:");
  assert.equal(picker.switching, null);
  assert.equal(picker.machine, "box");
  assert.equal(picker.home, "/home/box");
  assert.equal(picker.windows, true);
  assert.equal(picker.folder, "/srv/code");
  assert.deepEqual(picker.children, ["app"]);
  assert.equal(picker.error, "");
  assert.deepEqual(notes, []);
});

test("a pending machine switch suppresses old-host navigation until the delayed target answers", async () => {
  const hostBox = deferred();
  const oldList = deferred();
  const { picker, notes, opened } = makePicker({
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "box"
      ? hostBox.promise
      : { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false },
    startOn: async (m) => m === "box" ? "/srv/box" : "/home/me/work",
    listDirs: async (m, folder) => {
      if (m === "box") return { path: "/srv/box", names: ["box-child"] };
      if (folder === "/home/me") return oldList.promise;
      return { path: folder, names: ["child"] };
    },
  });
  await picker.start();
  assert.equal(picker.folder, "/home/me/work");

  const oldLoad = picker.goTo("/home/me");
  assert.equal(picker.loading, true);
  const switchTask = picker.submit("box:");
  assert.ok(switchTask);
  assert.equal(picker.switching, "box");
  assert.equal(picker.machine, null);

  assert.equal(picker.backspace(""), null);
  assert.equal(picker.descend("child"), null);
  assert.equal(picker.submit(""), null);
  assert.deepEqual(opened, []);

  oldList.resolve({ path: "/home/me", names: ["old-child"] });
  await oldLoad;
  assert.equal(picker.loading, false);
  assert.equal(picker.switching, "box");
  assert.equal(picker.submit(""), null);
  assert.deepEqual(opened, []);
  assert.equal(picker.machine, null);
  assert.equal(picker.folder, "/home/me");

  hostBox.resolve({ home: "/home/box", appHome: "/home/box/.config/herdr-app", windows: false });
  await switchTask;
  assert.equal(picker.machine, "box");
  assert.equal(picker.folder, "/srv/box");
  assert.deepEqual(picker.children, ["box-child"]);
  assert.equal(picker.switching, null);
  assert.deepEqual(notes, []);
});

test("a target that drops after its home probe leaves the previous host and listing intact", async () => {
  const { picker, notes } = makePicker({
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "box"
      ? { home: "/home/box", appHome: "/home/box/.config/herdr-app", windows: false }
      : { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false },
    startOn: async (m) => m === "box" ? "$HOME/codebase" : "/home/me/work",
    listDirs: async (m, folder) => {
      if (m === "box") {
        const error = new Error("box didn't answer");
        error.unreachable = true;
        throw error;
      }
      return { path: folder, names: ["old-child"] };
    },
  });
  await picker.start();
  assert.equal(picker.folder, "/home/me/work");
  assert.deepEqual(picker.children, ["old-child"]);

  await picker.submit("box:");
  assert.equal(picker.machine, null);
  assert.equal(picker.home, "/home/me");
  assert.equal(picker.folder, "/home/me/work");
  assert.equal(picker.spelling, "/home/me/work");
  assert.deepEqual(picker.children, ["old-child"]);
  assert.equal(picker.error, "");
  assert.equal(picker.switching, null);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, "box didn't answer");
});

test("a reachable target with a missing start folder switches and shows that folder's error", async () => {
  const { picker, notes } = makePicker({
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "box"
      ? { home: "/home/box", appHome: "/home/box/.config/herdr-app", windows: false }
      : { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false },
    startOn: async (m) => m === "box" ? "$HOME/missing" : "/home/me/work",
    listDirs: async (m, folder) => {
      if (m === "box") throw new Error("not a readable folder: /home/box/missing");
      return { path: folder, names: ["old-child"] };
    },
  });
  await picker.start();
  await picker.submit("box:");
  assert.equal(picker.machine, "box");
  assert.equal(picker.home, "/home/box");
  assert.equal(picker.folder, "/home/box/missing");
  assert.equal(picker.spelling, "/home/box/missing");
  assert.deepEqual(picker.children, []);
  assert.equal(picker.loading, false);
  assert.equal(picker.ready, true);
  assert.match(picker.error, /not a readable folder/);
  assert.equal(picker.switching, null);
  assert.deepEqual(notes, []);
});

test("a failed switch leaves an in-flight startup on the current host alive", async () => {
  const hostA = deferred();
  const { picker, notes } = makePicker({
    machine: "a",
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => {
      if (m === "a") return hostA.promise;
      if (m === "box") return null;
      return { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false };
    },
    startOn: async (m) => m === "a" ? "/srv/a" : "/srv/box",
    listDirs: async (m, folder) => ({ path: folder, names: m === "a" ? ["a-child"] : [] }),
  });
  const startTask = picker.start();
  assert.equal(picker.loading, true);
  assert.equal(picker.ready, false);
  await picker.submit("box:");
  assert.equal(picker.switching, null);
  assert.equal(picker.machine, "a");
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, "box didn't answer");
  hostA.resolve({ home: "/home/a", appHome: "/home/a/.config/herdr-app", windows: false });
  await startTask;
  assert.equal(picker.machine, "a");
  assert.equal(picker.home, "/home/a");
  assert.equal(picker.folder, "/srv/a");
  assert.deepEqual(picker.children, ["a-child"]);
  assert.equal(picker.loading, false);
  assert.equal(picker.ready, true);
  assert.deepEqual(picker.matches(), ["a-child"]);
});

test("typing a Windows drive letter with no readable drive doesn't switch machines until Enter", async () => {
  const calls = [];
  const { picker, notes } = makePicker({
    machineGroups: () => ({ machines: ["z"], unavailable: [] }),
    hostDirs: async (m) => {
      calls.push(["hosts", m]);
      if (!m) return { home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true };
      return { home: "/home/z", appHome: "/home/z/.config/herdr-app", windows: false };
    },
    startOn: async (m) => m ? "/srv/z" : "$HOME/work",
    listDirs: async (m, folder) => {
      calls.push(["lists", m, folder]);
      if (folder === "Z:\\") throw new Error("not a readable folder: Z:\\");
      return { path: m === "z" ? "/srv/z" : folder, names: m === "z" ? ["z-child"] : ["child"] };
    },
  });
  await picker.start();
  assert.equal(picker.machine, null);
  assert.equal(picker.windows, true);
  assert.equal(picker.folder, "C:\\Users\\me\\work");
  await picker.change("z:");
  assert.equal(picker.machine, null);
  assert.equal(picker.switching, null);
  assert.equal(picker.query, "z:");
  assert.equal(calls.filter(([kind, who]) => kind === "hosts" && who === "z").length, 0);
  assert.equal(picker.folder, "C:\\Users\\me\\work");
  await picker.submit("z:");
  assert.equal(picker.machine, "z");
  assert.equal(picker.home, "/home/z");
  assert.equal(picker.folder, "/srv/z");
  assert.deepEqual(picker.children, ["z-child"]);
  assert.equal(picker.switching, null);
  assert.deepEqual(notes, []);
});

test("a machine switch uses this computer's start setting, not the target machine's own", async () => {
  const { picker } = makePicker({
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "box"
      ? { home: "/home/box", appHome: "/home/box/.config/herdr-app", windows: false }
      : { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false },
    startOn: async (m) => m === "box" ? "/srv/box-own-start" : "/home/me/work",
    switchStartOn: async () => "$HOME/codebase",
    listDirs: async (m, folder) => ({ path: folder, names: [] }),
  });
  await picker.start();
  assert.equal(picker.folder, "/home/me/work");
  await picker.submit("box:");
  assert.equal(picker.machine, "box");
  assert.equal(picker.folder, "/home/box/codebase");
  assert.equal(picker.error, "");
});

test("a machine known only to herdr-core is found after refreshing machines on Enter", async () => {
  let core = [];
  const { picker, notes } = makePicker({
    machineGroups: () => ({ machines: core, unavailable: [] }),
    refreshMachines: async () => {
      core = ["d9l"];
      return core;
    },
    hostDirs: async (m) => m === "d9l"
      ? { home: "/home/d9l", appHome: "/home/d9l/.config/herdr-app", windows: false }
      : { home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true },
    startOn: async (m) => m === "d9l" ? "/srv/d9l" : "$HOME/work",
    listDirs: async (m, folder) => ({ path: m === "d9l" ? "/srv/d9l" : folder, names: m === "d9l" ? ["d9l-child"] : ["child"] }),
  });
  await picker.start();
  assert.equal(picker.machine, null);
  await picker.submit("d9l:");
  assert.equal(picker.machine, "d9l");
  assert.equal(picker.folder, "/srv/d9l");
  assert.deepEqual(picker.children, ["d9l-child"]);
  assert.equal(picker.switching, null);
  assert.deepEqual(notes, []);
});

test("a pending machine lookup is dropped when the input changes or the picker closes", async () => {
  const pending = deferred();
  let group = { machines: [], unavailable: [] };
  const { picker } = makePicker({
    machineGroups: () => group,
    refreshMachines: async () => { await pending.promise; group = { machines: ["d9l"], unavailable: [] }; return group; },
    hostDirs: async (m) => m === "d9l"
      ? { home: "/home/d9l", appHome: "/home/d9l/.config/herdr-app", windows: false }
      : { home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true },
    startOn: async (m) => m === "d9l" ? "/srv/d9l" : "$HOME/work",
    listDirs: async (m, folder) => ({ path: folder, names: [] }),
  });
  await picker.start();
  const task = picker.submit("d9l:");
  assert.ok(task);
  picker.change("d9l");
  pending.resolve();
  await task;
  assert.equal(picker.machine, null);
  assert.equal(picker.switching, null);

  const again = picker.submit("d9l:");
  picker.close();
  await again;
  assert.equal(picker.machine, null);
});

test("an unavailable machine is looked up again before it is refused", async () => {
  let group = { machines: [], unavailable: ["d9l"] };
  const { picker, notes } = makePicker({
    machineGroups: () => group,
    refreshMachines: async () => { group = { machines: ["d9l"], unavailable: [] }; return group; },
    hostDirs: async (m) => m === "d9l"
      ? { home: "/home/d9l", appHome: "/home/d9l/.config/herdr-app", windows: false }
      : { home: "/home/me", appHome: "/home/me/.config/herdr-app", windows: false },
    startOn: async (m) => m === "d9l" ? "/srv/d9l" : "/home/me/work",
    listDirs: async (m, folder) => ({ path: folder, names: [] }),
  });
  await picker.start();
  await picker.submit("d9l:");
  assert.equal(picker.machine, "d9l");
  assert.equal(picker.folder, "/srv/d9l");
  assert.deepEqual(notes, []);
});

test("an unreadable Windows drive falls back to a one-letter machine found by refresh", async () => {
  for (const initial of [{ machines: [], unavailable: [] }, { machines: [], unavailable: ["z"] }]) {
    let group = initial;
    let refreshed = 0;
    const driveProbes = [];
    const { picker, notes } = makePicker({
      machineGroups: () => group,
      refreshMachines: async () => { refreshed++; group = { machines: ["z"], unavailable: [] }; return group; },
      hostDirs: async (m) => m === "z"
        ? { home: "/home/z", appHome: "/home/z/.config/herdr-app", windows: false }
        : { home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true },
      startOn: async (m) => m === "z" ? "/srv/z" : "$HOME/work",
      listDirs: async (m, folder) => {
        if (m === null && folder === "Z:\\") {
          driveProbes.push(folder);
          throw new Error("not a readable folder: Z:\\");
        }
        return { path: folder, names: m === "z" ? ["z-child"] : ["child"] };
      },
    });
    await picker.start();
    await picker.submit("z:");
    assert.equal(picker.machine, "z");
    assert.equal(picker.folder, "/srv/z");
    assert.deepEqual(picker.children, ["z-child"]);
    assert.equal(picker.switching, null);
    assert.equal(refreshed, 1);
    assert.deepEqual(driveProbes, ["Z:\\"]);
    assert.deepEqual(notes, []);
  }
});

test("a switch to another platform does not list an incompatible absolute local start as relative", async () => {
  const listed = [];
  const { picker, notes } = makePicker({
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "box"
      ? { home: "/home/box", appHome: "/home/box/.config/herdr-app", windows: false }
      : { home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true },
    startOn: async (m) => m === "box" ? "/srv/box" : "$HOME/work",
    switchStartOn: async () => "C:/work",
    listDirs: async (m, folder) => {
      listed.push([m, folder]);
      return { path: folder, names: [] };
    },
  });
  await picker.start();
  listed.length = 0;
  await picker.submit("box:");
  assert.equal(picker.machine, "box");
  assert.equal(picker.home, "/home/box");
  assert.equal(picker.folder, "C:/work");
  assert.equal(picker.spelling, "C:/work");
  assert.deepEqual(picker.children, []);
  assert.equal(picker.switching, null);
  assert.match(picker.error, /not a readable folder on this machine: C:\/work/);
  assert.deepEqual(listed, []);
  assert.deepEqual(notes, []);

  const up = picker.backspace("");
  assert.ok(up);
  await up.task;
  assert.equal(picker.machine, "box");
  assert.equal(picker.folder, "/home/box");
  assert.equal(picker.error, "");
  assert.deepEqual(picker.children, []);
  assert.deepEqual(listed, [["box", "/home/box"]]);
});

test("a configured UNC start with forward slashes still works on a Windows machine", async () => {
  const listed = [];
  const { picker, notes } = makePicker({
    machineGroups: () => ({ machines: ["box"], unavailable: [] }),
    hostDirs: async (m) => m === "box"
      ? { home: "C:\\Users\\box", appHome: "C:\\Users\\box\\.config\\herdr-app", windows: true }
      : { home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true },
    startOn: async (m) => m === "box" ? "//server/share/work" : "$HOME/work",
    switchStartOn: async () => "//server/share/work",
    listDirs: async (m, folder) => {
      listed.push([m, folder]);
      return { path: folder, names: ["child"] };
    },
  });
  await picker.start();
  assert.equal(picker.folder, "C:\\Users\\me\\work");
  assert.deepEqual(picker.children, ["child"]);
  await picker.submit("box:");
  assert.equal(picker.machine, "box");
  assert.equal(picker.folder, "//server/share/work");
  assert.deepEqual(picker.children, ["child"]);
  assert.equal(picker.error, "");
  assert.equal(picker.switching, null);
  assert.deepEqual(listed, [[null, "C:\\Users\\me\\work"], ["box", "//server/share/work"]]);
  assert.deepEqual(notes, []);
});

test("opening the picker on Windows does not apply the machine-switch cross-platform path guard", async () => {
  const listed = [];
  const { picker } = makePicker({
    startOn: async () => "/work",
    hostDirs: async () => ({ home: "C:\\Users\\me", appHome: "C:\\Users\\me\\.config\\herdr-app", windows: true }),
    listDirs: async (m, folder) => {
      listed.push([m, folder]);
      return { path: "C:\\work", names: ["child"] };
    },
  });
  await picker.start();
  assert.deepEqual(listed, [[null, "/work"]]);
  assert.equal(picker.folder, "C:\\work");
  assert.deepEqual(picker.children, ["child"]);
  assert.equal(picker.error, "");
});

test("Enter on an empty box opens the shown folder while its listing is still loading, and says an open is on its way", async () => {
  const listing = deferred();
  const requested = deferred();
  const probing = deferred();
  const opened = deferred();
  const states = [];
  const { picker } = makePicker({
    listDirs: async (_machine, folder, resolveOnly) => {
      if (resolveOnly) return { path: folder, names: [] };
      requested.resolve();
      await listing.promise;
      return { path: folder, names: ["child"] };
    },
    open: async (folder) => {
      states.push([folder, picker.opening]);
      opened.resolve();
      await probing.promise;
    },
  });
  const starting = picker.start();
  await requested.promise;
  assert.equal(picker.loading, true);
  const opening = picker.submit("");
  await opened.promise;
  assert.deepEqual(states, [["/home/me/work", true]]);
  probing.resolve();
  await opening;
  assert.equal(picker.opening, false);

  const dropped = picker.submit("", true);
  assert.equal(picker.opening, true);
  picker.change("chi");
  assert.equal(picker.opening, false);
  await dropped;
  listing.resolve();
  await starting;
});
