// A tab starts a program so that quitting it closes the tab: `exec` on a Unix shell, PowerShell's own way on Windows.
// A mod's imports stay in its own folder, so cc-new-menu, cc-sync and cc-tasks each have this function; they must not
// drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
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