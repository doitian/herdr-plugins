// node --test
// Where the folder picker starts, how its paths move and match, which space an opened folder focuses, and the key the
// installer gives it (mods/cc-folders/folders.js and install.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, publishedSettings, settleSettings, withDefaults } from "../mods/cc-sync/settings.js";
import { DEFAULT_START, FOLDER_ACTION, LIST_JS, LIST_SH, backspaceAction, base64Utf8, cleanPath, descendFolder, displayPath, enterAction, expandStart, folderKey, fromBase64Utf8, joinFolder, matchFolders, openFolderAction, parentFolder, parentRaw, parseNodeList, parsePsList, parseShList, powershellListCommand, readDirsInProcess, samePath, sameSpelling, folderStyleError, groupMachines, machineShortcut, shortcutAction, startFromText, startOf, startPath, targetMachine, typedPathFolder, unreachableAnswers, windowsFromUname } from "../mods/cc-folders/folders.js";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  // Dot components in a configured start resolve on the target filesystem without needing the folder to exist.
  assert.equal(expandStart("./codebase", "/home/me"), "/home/me/codebase");
  assert.equal(expandStart("../codebase", "/home/me"), "/home/codebase");
  assert.equal(expandStart("$HOME/../work", "/home/me"), "/home/work");
  assert.equal(expandStart("../../..", "/home/me"), "/");
  assert.equal(expandStart("./codebase", "C:\\Users\\me"), "C:\\Users\\me\\codebase");
  assert.equal(expandStart("..\\codebase", "C:\\Users\\me"), "C:\\Users\\codebase");
  assert.equal(expandStart("C:\\Users\\me\\..\\codebase", "C:\\Users\\me"), "C:\\Users\\codebase");
  // On POSIX a final backslash in the home is part of its name, not a separator.
  assert.equal(startPath("$HOME/codebase", "/srv/me\\"), "/srv/me\\/codebase");
  assert.equal(startPath("codebase", "/srv/me\\"), "/srv/me\\/codebase");
  assert.equal(expandStart("$HOME/codebase", "/srv/me\\"), "/srv/me\\/codebase");
});

test("a typed path ending in a separator names a folder relative to the current one, home or absolute", () => {
  assert.equal(typedPathFolder("/work", "src/", "/home/me"), "/work/src");
  assert.equal(typedPathFolder("/work", "src/app/", "/home/me"), "/work/src/app");
  assert.equal(typedPathFolder("/work", "../other/", "/home/me"), "/work/../other");
  assert.equal(typedPathFolder("/work", "/srv/code/", "/home/me"), "/srv/code");
  assert.equal(typedPathFolder("/work", "~/code/", "/home/me"), "/home/me/code");
  assert.equal(typedPathFolder("/work", "$HOME/code/", "/home/me"), "/home/me/code");
  assert.equal(typedPathFolder("/work", "src", "/home/me"), null);
  assert.equal(typedPathFolder("/work", "/", "/home/me"), null);
  assert.equal(typedPathFolder("/work", "foo/", ""), "/work/foo");
  // Literal whitespace is part of a typed path (both sibling folders exist).
  assert.equal(typedPathFolder("/work", "/tmp/team /", "/home/me"), "/tmp/team ");
  assert.equal(typedPathFolder("/work", "/tmp/team/", "/home/me"), "/tmp/team");
  assert.equal(typedPathFolder("/work", "~/team /", "/home/me"), "/home/me/team ");
  // Home tokens are complete path components; a token prefix in a folder name stays relative.
  assert.equal(typedPathFolder("/work", "~scratch/", "/home/me"), "/work/~scratch");
  assert.equal(typedPathFolder("/work", "~scratch/child/", "/home/me"), "/work/~scratch/child");
  assert.equal(typedPathFolder("/work", "$HOMELESS/", "/home/me"), "/work/$HOMELESS");
  assert.equal(typedPathFolder("/work", "${HOME}stuff/", "/home/me"), "/work/${HOME}stuff");
  assert.equal(typedPathFolder("/work", "~/scratch/", "/home/me"), "/home/me/scratch");
  // Windows drive and UNC syntax is absolute only on a Windows target.
  assert.equal(typedPathFolder("/work", "C:/src/", "/home/me"), "/work/C:/src");
  assert.equal(typedPathFolder("/work", "\\\\server\\share/", "/home/me"), "/work/\\\\server\\share");
  assert.equal(typedPathFolder("D:\\work", "C:/src/", "C:\\Users\\me", true), "C:/src");
  assert.equal(typedPathFolder("D:\\work", "~scratch\\", "C:\\Users\\me", true), "D:\\work\\~scratch");
  assert.equal(typedPathFolder("D:\\work", "~\\scratch\\", "C:\\Users\\me", true), "C:\\Users\\me\\scratch");
  assert.equal(typedPathFolder("C:\\Users\\me\\work", "src/", "C:\\Users\\me", true), "C:\\Users\\me\\work\\src");
  assert.equal(typedPathFolder("C:\\Users\\me\\work", "C:/", "C:\\Users\\me", true), "C:\\");
  assert.equal(typedPathFolder("C:\\Users\\me\\work", "D:\\code\\", "C:\\Users\\me", true), "D:\\code");
  // A single leading separator roots a Windows path at the current drive, not the current folder.
  assert.equal(typedPathFolder("D:\\work", "\\src\\", "C:\\Users\\me", true), "D:\\src");
  assert.equal(typedPathFolder("D:/work", "\\src\\sub\\", "C:\\Users\\me", true), "D:\\src\\sub");
  assert.equal(typedPathFolder("D:\\work", "/src/", "C:\\Users\\me", true), "D:\\src");
  assert.equal(typedPathFolder("D:\\work", "\\\\server\\share\\", "C:\\Users\\me", true), "\\\\server\\share");
  assert.equal(typedPathFolder("C:\\Users\\me\\work", "src\\", "C:\\Users\\me", false), null);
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
  // On a POSIX filesystem a backslash is part of a name, not a separator.
  assert.equal(cleanPath("/tmp/foo\\"), "/tmp/foo\\");
  assert.equal(joinFolder("/tmp", "foo\\"), "/tmp/foo\\");
  assert.equal(joinFolder("/tmp/foo\\", "child"), "/tmp/foo\\/child");
  assert.equal(parentFolder("/tmp/foo\\"), "/tmp");
  assert.equal(parentFolder("/tmp/foo\\/child"), "/tmp/foo\\");
  assert.equal(samePath("/tmp/foo\\", "/tmp/foo"), false);
  assert.equal(sameSpelling("/home/me/link/../codebase", "/home/me/codebase"), false);
  assert.equal(sameSpelling("/home/me/link/", "/home/me/link"), true);
  assert.equal(displayPath("/tmp/foo\\/bar", "/tmp"), "~/foo\\/bar");
});

test("subfolders match what is typed fuzzily, case-insensitively, with starts and exact names first", () => {
  const names = ["backend", "my-api", "api-docs", "API", "other", "backend-old"];
  assert.deepEqual(matchFolders(names, ""), ["API", "api-docs", "backend", "backend-old", "my-api", "other"]);
  assert.deepEqual(matchFolders(names, "api"), ["API", "api-docs", "my-api"]);
  assert.deepEqual(matchFolders(names, "back"), ["backend", "backend-old"]);
  assert.deepEqual(matchFolders(names, "zzz"), []);
  assert.deepEqual(matchFolders(["a", "a", ""], ""), ["a"]);
  // The query's characters have to come in order, anywhere in the name, without finishing a word.
  const fuzzy = ["backoffice-feature-flag", "my-api", "api-docs", "backend", "API"];
  assert.deepEqual(matchFolders(fuzzy, "bfc"), ["backoffice-feature-flag"]);
  assert.deepEqual(matchFolders(fuzzy, "cbf"), []);
  assert.deepEqual(matchFolders(fuzzy, "API"), ["API", "api-docs", "my-api"]);
  // A tighter match ranks above a scattered one, and a tie is alphabetical.
  assert.deepEqual(matchFolders(["a123456789b123456789c", "xabc", "abc"], "abc"), ["abc", "xabc", "a123456789b123456789c"]);
  assert.deepEqual(matchFolders(["ac", "ab"], "a"), ["ab", "ac"]);
  // An exact or starting name beats a fuzzier match that would score higher on its own.
  assert.deepEqual(matchFolders(["aBcDeFg-h", "abcdefgh-more", "abcdefgh"], "abcdefgh"),
    ["abcdefgh", "abcdefgh-more", "aBcDeFg-h"]);
  assert.deepEqual(matchFolders(["ABCDEFGH", "abcdefgh-more"], "abcdefgh"), ["ABCDEFGH", "abcdefgh-more"]);
  // Whole code points are matched, never surrogate halves from two different emoji.
  assert.deepEqual(matchFolders(["😁🪀", "launch🚀"], "🚀"), ["launch🚀"]);
  assert.deepEqual(matchFolders(["😁🪀"], "🚀"), []);
  // Whole-string case conversion keeps final sigma, so the exact name is not dropped.
  assert.deepEqual(matchFolders(["οσ-other", "ΟΣ"], "ΟΣ"), ["ΟΣ"]);
  assert.deepEqual(matchFolders(["ΟΣ-more", "ΟΣ"], "ος"), ["ΟΣ", "ΟΣ-more"]);
  // A space is a query of its own, not trimmed away.
  assert.deepEqual(matchFolders(["a b", "ab", "a"], " "), ["a b"]);
  assert.deepEqual(matchFolders(["ab"], " "), []);
});

test("the folder picker carries the same fuzzy matcher as the tab picker", () => {
  const read = (mod) => readFileSync(new URL(`../mods/${mod}/fuzzy.js`, import.meta.url), "utf8");
  assert.equal(read("cc-folders"), read("cc-picker"));
});

test("the folder listers return subfolders with spaces, quotes, $, backticks and (on POSIX) backslashes in their names", () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-folders-list-"));
  const names = ["one", "two 2", "it's", "it\u2019s", "$HOME", "`tick`", "paren (1)"];
  if (process.platform !== "win32") names.push("foo\\");
  try {
    for (const name of names) mkdirSync(join(dir, name));
    symlinkSync(join(dir, "one"), join(dir, "linked"));
    const node = parseNodeList(execFileSync(process.execPath, ["-e", LIST_JS, dir], { encoding: "utf8" }));
    assert.ok(node);
    assert.equal(node.path, realpathSync(dir));
    assert.deepEqual(node.names.sort(), [...names, "linked"].sort());
    const resolved = parseNodeList(execFileSync(process.execPath, ["-e", LIST_JS, join(dir, "linked"), "resolve"], { encoding: "utf8" }));
    assert.deepEqual(resolved, { path: realpathSync(join(dir, "one")), names: [] });
    const missingNode = spawnSync(process.execPath, ["-e", LIST_JS, join(dir, "missing")], { encoding: "utf8" });
    assert.notEqual(missingNode.status, 0);
    if (process.platform !== "win32") {
      const runSh = (where) => spawnSync("sh", ["-c", LIST_SH, "sh", where], { encoding: "utf8" });
      const sh = parseShList(execFileSync("sh", ["-c", LIST_SH, "sh", dir], { encoding: "utf8" }));
      assert.ok(sh);
      assert.equal(sh.path, realpathSync(dir));
      assert.deepEqual(sh.names.sort(), [...names, "linked"].sort());
      const resolved = parseShList(execFileSync("sh", ["-c", LIST_SH, "sh", join(dir, "linked"), "resolve"], { encoding: "utf8" }));
      assert.deepEqual(resolved, { path: realpathSync(join(dir, "one")), names: [] });
      const empty = mkdtempSync(join(tmpdir(), "cc-folders-empty-"));
      try {
        const ok = runSh(empty);
        assert.equal(ok.status, 0);
        assert.deepEqual(parseShList(ok.stdout), { path: realpathSync(empty), names: [] });
        const missing = runSh(join(empty, "missing"));
        assert.notEqual(missing.status, 0);
        assert.match(missing.stderr, /not a readable folder/);
      } finally { rmSync(empty, { recursive: true, force: true }); }
    }
    assert.equal(fromBase64Utf8(base64Utf8("it's \u2019 \u9879\u76ee")), "it's \u2019 \u9879\u76ee");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const coreAnswers = (records, calls = []) => async ([command, format, address]) => {
  calls.push([command, format, address]);
  const value = records[address];
  return value ? { code: 0, stdout: JSON.stringify({ state: "live", ...value }) } : { code: 3 };
};

test("listing resolves .. after a symlink on the target filesystem and keeps an unresolved path walkable", { skip: process.platform === "win32" }, async () => {
  const base = mkdtempSync(join(tmpdir(), "cc-folders-symlink-"));
  const home = join(base, "home"), team = join(base, "team"), project = join(team, "project"), codebase = join(team, "codebase");
  try {
    mkdirSync(home);
    mkdirSync(project, { recursive: true });
    mkdirSync(join(codebase, "both", "team-only"), { recursive: true });
    mkdirSync(join(home, "codebase", "both", "home-only"), { recursive: true });
    symlinkSync(project, join(home, "link"));
    const raw = startPath("link/../codebase", home);
    assert.equal(raw, `${home}/link/../codebase`);
    // Lexical collapsing would choose the wrong folder; the backend resolves through the symlink on the target.
    assert.equal(expandStart("link/../codebase", home), `${home}/codebase`);
    const node = parseNodeList(execFileSync(process.execPath, ["-e", LIST_JS, raw], { encoding: "utf8" }));
    assert.ok(node);
    assert.equal(node.path, realpathSync(codebase));
    assert.deepEqual(node.names, ["both"]);
    const sh = parseShList(execFileSync("sh", ["-c", LIST_SH, "sh", raw], { encoding: "utf8" }));
    assert.ok(sh);
    assert.equal(sh.path, realpathSync(codebase));
    assert.deepEqual(sh.names, ["both"]);
    // Focus uses the resolved folder, not the lexically collapsed folder that also exists.
    const spaces = [
      { id: "wrong", machine: null, active: true, tabs: [{ id: "tab-wrong" }] },
      { id: "right", machine: null, active: false, tabs: [{ id: "tab-right" }] },
    ];
    const panes = [{ terminal: "t1", tab: "tab-wrong" }, { terminal: "t2", tab: "tab-right" }];
    const core = coreAnswers({
      t1: { foreground: { cwd: expandStart("link/../codebase", home) } },
      t2: { foreground: { cwd: node.path } },
    });
    assert.deepEqual(await openFolderAction(spaces, panes, core, node.path, null, raw), ["tab.select", { id: "tab-right" }]);
    // Descending uses the resolved path, so a child that exists under both names lands in the resolved subtree.
    const descended = descendFolder(node.path, raw, "both");
    assert.equal(descended, joinFolder(realpathSync(codebase), "both"));
    const child = parseNodeList(execFileSync(process.execPath, ["-e", LIST_JS, descended], { encoding: "utf8" }));
    assert.equal(child.path, realpathSync(join(codebase, "both")));
    assert.deepEqual(child.names, ["team-only"]);
    // A missing component fails resolution; Backspace keeps the uncollapsed parent so the next attempt resolves it.
    const missing = startPath("link/../missing", home);
    assert.notEqual(spawnSync(process.execPath, ["-e", LIST_JS, missing], { encoding: "utf8" }).status, 0);
    assert.equal(parentRaw(missing), `${home}/link/..`);
    assert.deepEqual(backspaceAction({ folder: missing, query: "" }), { kind: "parent", folder: `${home}/link/..` });
    const recovered = parseNodeList(execFileSync(process.execPath, ["-e", LIST_JS, `${home}/link/..`], { encoding: "utf8" }));
    assert.equal(recovered.path, realpathSync(team));
    // A regular file in the middle is rejected by OS traversal, not skipped by lexical ..
    writeFileSync(join(home, "file"), "not a directory");
    const throughFile = startPath("file/../codebase", home);
    const badNode = spawnSync(process.execPath, ["-e", LIST_JS, throughFile], { encoding: "utf8" });
    assert.notEqual(badNode.status, 0);
    assert.match(badNode.stderr, /ENOTDIR|not a directory/i);
    const badSh = spawnSync("sh", ["-c", LIST_SH, "sh", throughFile], { encoding: "utf8" });
    assert.notEqual(badSh.status, 0);
    // The selected spelling of the live cwd still matches when the picker knows the resolved path.
    const alias = startPath("link", home);
    const aliasResolved = parseNodeList(execFileSync(process.execPath, ["-e", LIST_JS, alias], { encoding: "utf8" })).path;
    assert.equal(aliasResolved, realpathSync(project));
    assert.deepEqual(await openFolderAction(spaces, panes, coreAnswers({ t2: { foreground: { cwd: alias } } }), aliasResolved, null, alias),
      ["tab.select", { id: "tab-right" }]);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

const POWERSHELL = ["powershell.exe", "powershell", "pwsh"].find((name) => spawnSync(name, ["-NoProfile", "-Command", "exit 0"], { stdio: "ignore" }).status === 0);
test("the PowerShell lister resolves and lists data paths, including smart apostrophes", { skip: POWERSHELL ? false : "needs PowerShell" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "cc-folders-ps-"));
  try {
    const names = ["plain", "it's", "it\u2019s", "two words"];
    for (const name of names) mkdirSync(join(dir, name));
    const run = (where) => spawnSync(POWERSHELL, ["-NoProfile", "-Command", powershellListCommand(where)], { encoding: "utf8" });
    const out = run(dir);
    assert.equal(out.status, 0, out.stderr);
    const parsed = parsePsList(out.stdout);
    assert.ok(parsed);
    assert.equal(existsSync(parsed.path), true);
    assert.deepEqual(parsed.names.sort(), [...names].sort());
    const empty = join(dir, "empty");
    mkdirSync(empty);
    const emptyOut = run(empty);
    assert.equal(emptyOut.status, 0, emptyOut.stderr);
    const emptyParsed = parsePsList(emptyOut.stdout);
    assert.ok(emptyParsed);
    assert.equal(existsSync(emptyParsed.path), true);
    assert.deepEqual(emptyParsed.names, []);
    assert.notEqual(run(join(dir, "missing")).status, 0);
    const cmd = powershellListCommand("C:\\a'b \u2019 $x");
    assert.match(cmd, /FromBase64String\('[A-Za-z0-9+/=]+'\)/);
    assert.equal(cmd.includes("a'b"), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the picker uses the focused terminal's machine before the selected space's", () => {
  const list = [
    { id: "1", machine: null, active: true },
    { id: "box/2", machine: "box", active: false },
  ];
  assert.equal(targetMachine(list, { space: "box/2", terminal: "box/t9" }), "box");
  assert.equal(targetMachine(list, { space: "1", terminal: "t3" }), null);
  // A local selection over a remote terminal, and a remote selection over a local terminal.
  assert.equal(targetMachine(list, { space: "1", terminal: "box/t9" }), "box");
  assert.equal(targetMachine(list, { space: "box/2", terminal: "t3" }), null);
  // A shown replacement terminal is the focused one; the original terminal behind it doesn't matter.
  assert.equal(targetMachine(list, { space: "1", terminal: "t3", shown: "box/t10" }), "box");
  assert.equal(targetMachine(list, { space: "box/2", terminal: "box/t9", shown: "t10" }), null);
  // No terminal at all falls back to the selected space's machine.
  assert.equal(targetMachine(list, { space: "box/2", terminal: null, shown: null }), "box");
  assert.equal(targetMachine(list, null), null);
  assert.equal(targetMachine([{ id: "box/2", machine: "box", active: true }], null), "box");
  assert.equal(targetMachine([], { terminal: "box/t9" }), "box");
  assert.equal(targetMachine([], null), null);
});

test("opening a folder ignores stale app and launch folders, later tabs, and other machines", async () => {
  const requested = "/Users/me/.dotfiles/repos/public";
  const spaces = [
    { id: "local", machine: null, active: true, folder: requested, tabs: [{ id: "first" }, { id: "later", active: true }] },
    { id: "remote", machine: "box", folder: requested, tabs: [{ id: "box/first" }] },
  ];
  const panes = [
    { terminal: "t1", tab: "first", cwd: requested },
    { terminal: "t2", tab: "later", cwd: requested },
    { terminal: "box/t1", tab: "box/first", cwd: requested },
    { terminal: "box/t2", tab: "first", cwd: requested },
    { terminal: null, tab: "first" },
  ];
  const asks = [];
  const core = coreAnswers({
    t1: { cwd: requested, foreground: { cwd: "/Users/me/codebase/herdr-plugins" } },
    t2: { foreground: { cwd: requested } },
    "box/t1": { foreground: { cwd: requested } },
    "box/t2": { foreground: { cwd: requested } },
  }, asks);
  assert.deepEqual(await openFolderAction(spaces, panes, core, requested), ["space.new", { folder: requested, machine: "" }]);
  assert.deepEqual(asks, [["get", "--json", "t1"]]);
  assert.deepEqual(await openFolderAction(spaces, panes, core, requested, "box"), ["tab.select", { id: "box/first" }]);
  assert.deepEqual(asks[1], ["get", "--json", "box/t1"]);
});

test("opening a folder selects the first tab with an exact live cwd, preferring the active space", async () => {
  const requested = "C:\\Users\\me\\code";
  const spaces = [
    { machine: "box", tabs: [{ id: "box/other" }] },
    { machine: "box", active: true, folder: "C:\\older", tabs: [{ id: "box/first" }, { id: "box/later", active: true }] },
  ];
  const panes = [
    { terminal: "box/t1", tab: "box/other" },
    { terminal: "box/t2", tab: "box/first" },
    { terminal: "box/t3", tab: "box/first" },
    { terminal: "box/t4", tab: "box/later" },
  ];
  const core = coreAnswers({
    "box/t1": { foreground: { cwd: requested } },
    "box/t2": { foreground: { cwd: `${requested}\\sub` } },
    "box/t3": { cwd: "C:\\older", foreground: { cwd: "c:/Users/me/code" } },
    "box/t4": { foreground: { cwd: requested } },
  });
  assert.deepEqual(await openFolderAction(spaces, panes, core, requested, "box"), ["tab.select", { id: "box/first" }]);
});

test("missing or finished core terminals cannot match their launch folder or last cwd", async () => {
  const folder = "/tmp/foo\\";
  const spaces = [{ folder, tabs: [{ id: "tab" }] }];
  const panes = ["t1", "t2", "t3", "t4"].map((terminal) => ({ terminal, tab: "tab", cwd: folder }));
  const core = coreAnswers({
    t1: { cwd: folder, foreground: null },
    t2: { state: "finished", foreground: { cwd: folder } },
    t3: { foreground: { cwd: "/tmp/foo" } },
  });
  assert.deepEqual(await openFolderAction(spaces, panes, core, folder), ["space.new", { folder, machine: "" }]);
});

test("changing input during the core lookup cancels the open action", async () => {
  let reply;
  let current = true;
  const core = () => new Promise((resolve) => { reply = resolve; });
  const action = openFolderAction([{ tabs: [{ id: "tab" }] }], [{ terminal: "t1", tab: "tab" }],
    core, "/tmp/work", null, null, () => current);
  current = false;
  reply({ code: 0, stdout: JSON.stringify({ state: "live", foreground: { cwd: "/tmp/work" } }) });
  assert.equal(await action, null);
});

test("the popup's Enter and Backspace transitions use the actual input value", () => {
  const folder = "/tmp/work";
  const children = ["a b", "ab", "caf\u00e9", "\u9879\u76ee"];
  let query = "", at = 0;
  const change = (value) => { query = value; at = 0; return matchFolders(children, query); };
  // Text arriving through composition or AltGr is the input's change value and matched as typed.
  let matches = change("caf\u00e9");
  assert.deepEqual(matches, ["caf\u00e9"]);
  assert.deepEqual(enterAction({ folder, query, matches, at }), { kind: "descend", name: "caf\u00e9" });
  matches = change("\u9879");
  assert.deepEqual(enterAction({ folder, query, matches, at }), { kind: "descend", name: "\u9879\u76ee" });
  // A single space is a query: it chooses a matching subfolder, and never opens the current folder.
  matches = change(" ");
  assert.deepEqual(enterAction({ folder, query, matches, at }), { kind: "descend", name: "a b" });
  assert.equal(enterAction({ folder, query: " ", matches: matchFolders(["ab"], " "), at: 0 }), null);
  // Empty input opens the current folder; Backspace goes to the parent, while text uses native deletion.
  assert.deepEqual(enterAction({ folder, query: "", matches: matchFolders(children, ""), at: 0 }), { kind: "open", folder });
  assert.deepEqual(enterAction({ folder, query: "", matches: matchFolders(children, ""), at: 1, moved: true }),
    { kind: "descend", name: "ab" });
  assert.equal(enterAction({ folder, query: "", matches: [], at: 0, loading: true }), null);
  assert.equal(enterAction({ folder, query: "", matches: [], at: 0, error: "missing" }), null);
  assert.deepEqual(backspaceAction({ folder, query: "" }), { kind: "parent", folder: "/tmp" });
  assert.deepEqual(backspaceAction({ folder: "/tmp/work", query: "a" }), { kind: "native" });
  assert.equal(backspaceAction({ folder: "/", query: "" }), null);
  // Descending or going up resets the query before the next Enter.
  query = ""; at = 0;
  assert.deepEqual(enterAction({ folder: "/tmp/work/a b", query, matches: matchFolders(["child"], ""), at: 0 }),
    { kind: "open", folder: "/tmp/work/a b" });
});

test("machines come from Herdr's layouts and herdr-core, without temporary sandboxes", () => {
  const groups = groupMachines(
    [
      { name: null, layout: "ready" },
      { name: "loading", layout: "loading" },
      { name: "downloading", layout: "loading" },
      { name: "off", layout: "unavailable" },
      { name: "stale", layout: "ready" },
      { name: "temp", layout: "ready", temporary: true },
    ],
    [
      { name: "d9l", state: "connected" },
      { name: "loading", state: "connected" },
      { name: "downloading", state: "unreachable" },
      { name: "off", state: "unreachable" },
      { name: "stale", state: "unreachable" },
      { name: "away", state: "unreachable" },
      { name: "sandbox", state: "connected", temporary: true },
    ],
  );
  assert.deepEqual(groups.machines.sort(), ["d9l", "loading", "stale"]);
  assert.deepEqual(groups.unavailable.sort(), ["away", "downloading", "off"]);
});

test("an absolute path in the other platform's style is a folder error, not a relative path", () => {
  assert.equal(folderStyleError("C:/work", "/home/me"), "not a readable folder on this machine: C:/work");
  assert.equal(folderStyleError("\\\\server\\share\\work", "/home/me"), "not a readable folder on this machine: \\\\server\\share\\work");
  assert.equal(folderStyleError("/work", "C:\\Users\\me"), "not a readable folder on this machine: /work");
  assert.equal(folderStyleError("C:\\work", "C:\\Users\\me"), null);
  assert.equal(folderStyleError("//server/share/work", "C:\\Users\\me"), null);
  assert.equal(folderStyleError("/work", "/home/me"), null);
  assert.equal(folderStyleError("", "/home/me"), null);
});

test("typed shortcuts go home, to a root, to a Windows drive or to another machine", () => {
  const machines = ["d7l", "box-2", "c", "build"];
  const unavailable = ["away"];
  assert.deepEqual(shortcutAction({ query: "~/", machines }), { kind: "home" });
  assert.deepEqual(shortcutAction({ query: "~/", windows: true, machines }), { kind: "home" });
  assert.deepEqual(shortcutAction({ query: "/", machines }), { kind: "root" });
  assert.equal(shortcutAction({ query: "/", windows: true, machines }), null);
  assert.deepEqual(shortcutAction({ query: "c:", windows: true, machines }),
    { kind: "drive", folder: "C:\\", fallback: null });
  assert.deepEqual(shortcutAction({ query: "c:", windows: true, machines, submit: true }),
    { kind: "drive", folder: "C:\\", fallback: { kind: "machine", machine: "c" } });
  assert.deepEqual(shortcutAction({ query: "z:", windows: true, machines }), { kind: "drive", folder: "Z:\\", fallback: null });
  assert.equal(shortcutAction({ query: "z:", machines }), null);
  assert.deepEqual(shortcutAction({ query: "c:", machines, submit: true }), { kind: "machine", machine: "c" });
  assert.equal(shortcutAction({ query: "~/", machines, ready: false }), null);
  assert.equal(shortcutAction({ query: "/", machines, ready: false }), null);
  assert.equal(shortcutAction({ query: "c:", windows: true, machines, ready: false }), null);
  assert.equal(shortcutAction({ query: "d7l:", machines, ready: false }), null);
  assert.deepEqual(shortcutAction({ query: "d7l:", machines, ready: false, submit: true }), { kind: "machine", machine: "d7l" });
  // A machine shortcut waits for Enter so a longer folder query can still be typed.
  assert.equal(shortcutAction({ query: "build:", machines }), null);
  assert.deepEqual(shortcutAction({ query: "build:", machines, submit: true }), { kind: "machine", machine: "build" });
  assert.deepEqual(shortcutAction({ query: "box-2:", machines, submit: true }), { kind: "machine", machine: "box-2" });
  assert.deepEqual(shortcutAction({ query: "away:", machines, unavailable, submit: true }), { kind: "unavailable", machine: "away" });
  assert.equal(shortcutAction({ query: "nope:", machines, unavailable, submit: true }), null);
  assert.equal(shortcutAction({ query: "d7l:", machines: ["D7L"], submit: true }), null);
  assert.equal(shortcutAction({ query: ":", machines, submit: true }), null);
  // A one-letter machine gives way to a Windows drive, and back when that drive isn't there.
  assert.deepEqual(machineShortcut("c", { machines }), { kind: "machine", machine: "c" });
  assert.deepEqual(machineShortcut("away", { machines, unavailable }), { kind: "unavailable", machine: "away" });
  assert.equal(machineShortcut("nope", { machines, unavailable }), null);
  // A partial match is an ordinary query, and so is a drive-like query off Windows.
  assert.equal(shortcutAction({ query: "d7", machines, submit: true }), null);
  assert.equal(shortcutAction({ query: "~/codebase", machines, submit: true }), null);
  assert.equal(shortcutAction({ query: "~", machines, submit: true }), null);
  assert.equal(windowsFromUname("Linux"), false);
  assert.equal(windowsFromUname("Darwin"), false);
  assert.equal(windowsFromUname("MINGW64_NT-10.0"), true);
  assert.equal(windowsFromUname(""), false);
  // Only a machine where no listing backend could start is unreachable; a missing folder was still answered.
  assert.equal(unreachableAnswers([{ error: new Error("offline") }, { error: new Error("offline") }, { error: new Error("offline") }]), true);
  assert.equal(unreachableAnswers([{ error: new Error("node missing") }, { code: 1, stderr: "not a readable folder" }, { error: new Error("powershell missing") }]), false);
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

test("a folder on a Windows drive is read in process, junctions included, and anything unsure is left to the backends", async () => {
  const tree = new Map([
    ["C:\\work", [["src", true], ["link", false], ["notes.txt", false]]],
    ["C:\\work\\link", []],
    ["C:\\work\\src", []],
  ]);
  const asked = [];
  const readdir = async (path, options) => {
    asked.push(path);
    if (!tree.has(path)) throw new Error(`cannot list ${path}`);
    const entries = tree.get(path);
    return options?.withFileTypes ? entries.map(([name, dir]) => ({ name, isDirectory: () => dir })) : entries.map(([name]) => name);
  };
  assert.deepEqual(await readDirsInProcess(readdir, "C:\\work"), { path: "C:\\work", names: ["src", "link"] });
  assert.deepEqual(await readDirsInProcess(readdir, "C:\\work\\src", true), { path: "C:\\work\\src", names: [] });
  assert.equal(await readDirsInProcess(readdir, "C:\\missing"), null);
  assert.equal(await readDirsInProcess(readdir, "C:\\missing", true), null);
  asked.length = 0;
  for (const unsure of ["C:\\work\\src\\..", "C:\\work/src", "/home/me/work", "\\\\server\\share\\work", "work"]) {
    assert.equal(await readDirsInProcess(readdir, unsure), null);
  }
  assert.deepEqual(asked, []);

  const crowded = async (path, options) => {
    if (path !== "C:\\big" || !options?.withFileTypes) throw new Error("a file");
    return Array.from({ length: 300 }, (_, i) => ({ name: `file-${i}`, isDirectory: () => false }));
  };
  assert.equal(await readDirsInProcess(crowded, "C:\\big"), null);
});
