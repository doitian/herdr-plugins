// node --test
// Where the folder picker starts, how its paths move and match, which space an opened folder focuses, and the key the
// installer gives it (mods/cc-folders/folders.js and install.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, publishedSettings, settleSettings, withDefaults } from "../mods/cc-sync/settings.js";
import { DEFAULT_START, FOLDER_ACTION, LIST_JS, LIST_SH, cleanPath, displayPath, expandStart, findOpenSpace, folderKey, joinFolder, matchFolders, openFolderAction, parentFolder, powershellListCommand, samePath, startFromText, startOf, targetMachine } from "../mods/cc-folders/folders.js";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { POSIX, appHome, install, read, uninstall } from "./install-home.mjs";

test("the folder picker starts at $HOME/codebase, and settings' folders.start changes it", () => {
  assert.equal(DEFAULT_START, "$HOME/codebase");
  assert.equal(DEFAULTS.folders.start, "$HOME/codebase");
  assert.equal(startOf({ folders: { start: "~/work" } }), "~/work");
  assert.equal(startOf({}), "$HOME/codebase");
  assert.equal(startOf({ folders: { start: "  " } }), "$HOME/codebase");
  assert.deepEqual(settleSettings({}).settings.folders, DEFAULTS.folders);
  assert.deepEqual(publishedSettings(withDefaults({})).folders, DEFAULTS.folders);
  // As read back from the file the picker actually opens.
  assert.equal(startFromText(JSON.stringify({ folders: { start: "$HOME/work" } })), "$HOME/work");
  assert.equal(startFromText(JSON.stringify({ folders: { start: "" } })), DEFAULT_START);
  assert.equal(startFromText(JSON.stringify({})), DEFAULT_START);
  assert.equal(startFromText("not json"), null);
  assert.equal(expandStart(startFromText(JSON.stringify({ folders: { start: "~/work" } })), "/home/me"), "/home/me/work");
});

test("a start folder expands ~ and $HOME on the machine it opens on", () => {
  assert.equal(expandStart("$HOME/codebase", "/Users/me"), "/Users/me/codebase");
  assert.equal(expandStart("~/codebase", "/Users/me"), "/Users/me/codebase");
  assert.equal(expandStart("${HOME}/src", "/home/me"), "/home/me/src");
  assert.equal(expandStart("%USERPROFILE%\\code", "C:\\Users\\me"), "C:\\Users\\me\\code");
  assert.equal(expandStart("$HOME/codebase", "C:\\Users\\me"), "C:\\Users\\me\\codebase");
  assert.equal(expandStart("/opt/code", "/Users/me"), "/opt/code");
  assert.equal(expandStart("codebase", "/Users/me"), "/Users/me/codebase");
  assert.equal(expandStart("~/a/b", "/Users/me"), "/Users/me/a/b");
  assert.equal(expandStart("", "/Users/me"), "/Users/me/codebase");
});

test("paths join and walk up on Unix and Windows, stopping at the root", () => {
  assert.equal(joinFolder("/Users/me", "codebase"), "/Users/me/codebase");
  assert.equal(joinFolder("/", "tmp"), "/tmp");
  assert.equal(joinFolder("C:\\Users\\me", "codebase"), "C:\\Users\\me\\codebase");
  assert.equal(joinFolder("C:/Users/me", "codebase"), "C:/Users/me/codebase");
  assert.equal(parentFolder("/Users/me/codebase/"), "/Users/me");
  assert.equal(parentFolder("/Users"), "/");
  assert.equal(parentFolder("/"), "/");
  assert.equal(parentFolder("C:\\Users\\me\\codebase"), "C:\\Users\\me");
  assert.equal(parentFolder("C:\\Users"), "C:\\");
  assert.equal(parentFolder("C:\\"), "C:\\");
  assert.equal(cleanPath("/a/b///"), "/a/b");
  assert.equal(samePath("C:\\Users\\Me\\Code", "c:/users/me/code"), true);
  assert.equal(samePath("/Users/Me/Code", "/Users/me/code"), false);
  assert.equal(displayPath("/Users/me/codebase", "/Users/me"), "~/codebase");
  assert.equal(displayPath("/Users/me", "/Users/me"), "~");
  assert.equal(displayPath("C:\\Users\\me\\codebase", "C:\\Users\\me"), "~/codebase");
});

test("subfolders match what is typed, case-insensitively, with starts and exact names first", () => {
  const names = ["backend", "my-api", "api-docs", "API", "other", "backend-old"];
  assert.deepEqual(matchFolders(names, ""), ["API", "api-docs", "backend", "backend-old", "my-api", "other"]);
  assert.deepEqual(matchFolders(names, "api"), ["API", "api-docs", "my-api"]);
  assert.deepEqual(matchFolders(names, "back"), ["backend", "backend-old"]);
  assert.deepEqual(matchFolders(names, "zzz"), []);
  assert.deepEqual(matchFolders(["a", "a", ""], ""), ["a"]);
});

test("the folder listers return subfolders with spaces, quotes, $ and backticks in their names", () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-folders-list-"));
  const names = ["one", "two 2", "it's", "$HOME", "`tick`", "paren (1)"];
  try {
    for (const name of names) mkdirSync(join(dir, name));
    symlinkSync(join(dir, "one"), join(dir, "linked"));
    const node = JSON.parse(execFileSync(process.execPath, ["-e", LIST_JS, dir], { encoding: "utf8" }));
    assert.deepEqual(node.sort(), [...names, "linked"].sort());
    if (process.platform !== "win32") {
      const sh = execFileSync("sh", ["-c", LIST_SH, "sh", dir], { encoding: "utf8" }).split("\0").filter(Boolean);
      assert.deepEqual(sh.sort(), [...names, "linked"].sort());
    }
    assert.equal(powershellListCommand("C:\\a'b $x"),
      "Get-ChildItem -LiteralPath 'C:\\a''b $x' -Force -Directory | ForEach-Object { $_.Name }");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the picker uses the machine of the active focused terminal", () => {
  const list = [
    { id: "1", machine: null, active: true },
    { id: "box/2", machine: "box", active: false },
  ];
  assert.equal(targetMachine(list, { space: "box/2", terminal: "box/t9" }), "box");
  assert.equal(targetMachine(list, { space: "1", terminal: "t3" }), null);
  assert.equal(targetMachine(list, null), null);
  assert.equal(targetMachine([{ id: "box/2", machine: "box", active: true }], null), "box");
  assert.equal(targetMachine([], { terminal: "box/t9" }), "box");
  assert.equal(targetMachine([], null), null);
});

test("an opened folder focuses a space already there on the same machine, else makes a new space with a shell", () => {
  const spaces = [
    { id: "remote", machine: "box", active: true, folder: "/srv/code", tabs: [{ id: "t1" }] },
    { id: "local", machine: null, active: true, folder: "/Users/me/code", tabs: [{ id: "t2" }] },
    { id: "via-pane", machine: "box", active: false, folder: "/srv", tabs: [{ id: "t3" }] },
  ];
  const panes = [
    { terminal: "t2", tab: "t2", cwd: "/Users/me/code" },
    { terminal: "box/t9", tab: "t3", cwd: "/srv/other" },
  ];
  assert.equal(findOpenSpace(spaces, panes, "/Users/me/code", null).id, "local");
  assert.equal(findOpenSpace(spaces, panes, "/srv/code", "box").id, "remote");
  assert.equal(findOpenSpace(spaces, panes, "/srv/other", "box").id, "via-pane");
  // The same path on another machine is another place.
  assert.equal(findOpenSpace(spaces, panes, "/Users/me/code", "box"), null);
  assert.equal(findOpenSpace(spaces, panes, "/srv/code", null), null);
  assert.deepEqual(openFolderAction(spaces, panes, "/Users/me/code", null), ["space.select", { id: "local" }]);
  assert.deepEqual(openFolderAction(spaces, panes, "/Users/me/new", null), ["space.new", { folder: "/Users/me/new", machine: "" }]);
  assert.deepEqual(openFolderAction(spaces, panes, "/srv/new", "box"), ["space.new", { folder: "/srv/new", machine: "box" }]);
  // A space whose own folder matches wins over one only holding a pane that cd'd there.
  const more = [
    { id: "cwd-space", machine: null, active: true, folder: "/Users/me/elsewhere", tabs: [{ id: "t9" }] },
    { id: "folder-space", machine: null, active: false, folder: "/Users/me/code", tabs: [] },
  ];
  assert.equal(findOpenSpace(more, [{ terminal: "t9", tab: "t9", cwd: "/Users/me/code" }], "/Users/me/code", null).id, "folder-space");
});

const KEY = process.platform === "darwin" ? "cmd-shift-g" : "alt-shift-g";
const OTHER = process.platform === "darwin" ? "alt-shift-g" : "cmd-shift-g";

test("the folder picker's key is Cmd+Shift+G on macOS and Alt+Shift+G elsewhere", () => {
  assert.equal(folderKey("darwin"), "cmd-shift-g");
  assert.equal(folderKey("linux"), "alt-shift-g");
  assert.equal(folderKey("win32"), "alt-shift-g");
});

test("an install binds the folder picker's key, and an uninstall frees it with the mod", { skip: !POSIX }, () => {
  const plain = appHome();
  try {
    assert.equal(install(plain).status, 0);
    const global = JSON.parse(read(plain, "keys.json")).global;
    assert.equal(global[KEY], FOLDER_ACTION);
    assert.equal(global[OTHER], undefined);
    assert.equal(uninstall(plain).status, 0);
    assert.equal(JSON.parse(read(plain, "keys.json")).global?.[KEY], undefined);
    assert.equal(existsSync(join(plain, "mods", "cc-folders")), false);
  } finally { rmSync(plain, { recursive: true, force: true }); }
});
