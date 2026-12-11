// A tab starts a program so that quitting it closes the tab: `exec` on a Unix shell, PowerShell's own way on Windows.
// A mod's imports stay in its own folder, so cc-new-menu, cc-sync and cc-tasks each have this function; they must not
// drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchArgv as menuLaunches } from "../mods/cc-new-menu/apps.js";
import { launchArgv as syncLaunches } from "../mods/cc-sync/launch.js";
import { launchArgv as tasksLaunch } from "../mods/cc-tasks/launch.js";

test("a program's tab argv, on a Unix shell and on Windows' PowerShell", () => {
  for (const launches of [menuLaunches, syncLaunches, tasksLaunch]) {
    assert.deepEqual(launches(["nvim", "/a repo/a b.md"], false), ["exec", "nvim", "/a repo/a b.md"]);
    assert.deepEqual(launches(["nvim", "/a repo/it's.md"], true),
      ["Invoke-Expression", "& 'nvim' '/a repo/it''s.md'; exit $LASTEXITCODE"]);
  }
});

// What the argv text is worth is the shell's to say: on a Windows host, run it there, with a folder and a file name
// that have a space and an apostrophe, and a program whose exit code must come back.
test("the Windows argv runs the program and keeps its exit code", { skip: process.platform === "win32" ? false : "needs PowerShell" }, () => {
  const shell = ["pwsh", "powershell"].find((name) => spawnSync(name, ["-NoProfile", "-Command", "exit 0"]).status === 0);
  assert.ok(shell, "needs PowerShell");
  const dir = mkdtempSync(join(tmpdir(), "cc launch's "));
  try {
    const file = join(dir, "say it's.js");
    writeFileSync(file, "process.stdout.write(process.argv[1]); process.exit(3);\n");
    const [, command] = tasksLaunch([process.execPath, file], true);
    const run = spawnSync(shell, ["-NoProfile", "-Command", command], { encoding: "utf8" });
    assert.equal(run.stdout, file, run.stderr);
    assert.equal(run.status, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});