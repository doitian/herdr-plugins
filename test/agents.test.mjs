// node --test
// What the Start panel offers as an agent, from what a machine reports installed (mods/cc-start/agents.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RETIRED, agentRows, startAgent } from "../mods/cc-start/agents.js";
import { menuRows } from "../mods/cc-new-menu/apps.js";

// command-center-programs.json absent, or written before it listed the new-tab menu's apps.
const NONE = new Set();
const program = (key, installed = true) => ({ key, name: key, run: [key], installed });
const keys = (rows) => rows.map((a) => a.key);

// A programs.json entry the person wrote themselves, or one an older install left, keeps tuicr reported installed after
// its row left the new-tab menu. A `menuApps` set without it — the file missing, or from before it listed it — is the
// case the retirement has to cover on its own.
test("tuicr installed beside another agent is not one Start offers", () => {
  const reported = [program("tuicr"), program("claude"), program("lazygit")];
  assert.deepEqual(keys(agentRows(reported, NONE)), ["claude", "lazygit"]);
  assert.deepEqual(keys(agentRows(reported, new Set(["tuicr"]))), ["claude", "lazygit"]);
  assert.deepEqual(keys(agentRows(reported, new Set(["lazygit"]))), ["claude"]);
});

test("a machine whose only agent was retired offers none of its own, so the dialog keeps the one it starts from", () => {
  assert.deepEqual(agentRows([program("tuicr"), program("nvim")], new Set(["nvim"])), []);
  assert.deepEqual(agentRows([program("tuicr")], NONE), []);
  // What the panel starts from with nothing found is its own pair, whose first is Claude Code.
  assert.equal(startAgent("tuicr", "claude"), "claude");
});

test("a remembered agent it can still start is the one the dialog starts on", () => {
  assert.equal(startAgent("opencode", "claude"), "opencode");
  assert.equal(startAgent(undefined, "claude"), "claude");
  assert.equal(startAgent("", "claude"), "claude");
});

test("the new-tab menu's apps are not agents, and neither is a program the host hasn't got", () => {
  const reported = [program("fa"), program("lazygit"), program("nvim", false), program("claude")];
  assert.deepEqual(keys(agentRows(reported, new Set(["fa", "lazygit", "nvim"]))), ["claude"]);
  assert.deepEqual(keys(agentRows([], NONE)), []);
});

test("an agent keeps the name and the command the machine reported", () => {
  const row = { key: "claude", name: "Claude Code", run: ["claude", "--flag"], installed: true, icon: "x.svg" };
  assert.deepEqual(agentRows([row], NONE), [{ key: "claude", name: "Claude Code", run: ["claude", "--flag"] }]);
});

// A mod may not import another's file, so the two retired lists are copies. Every key cc-start retires is one the
// new-tab menu drops as well, so a program leaves both menus together; the menu's list is the one to add to.
test("cc-start retires the keys the new-tab menu retires", () => {
  assert.deepEqual([...RETIRED], ["tuicr"]);
  for (const key of RETIRED) {
    const { apps, agents } = menuRows([{ key, installed: true }]);
    assert.deepEqual([...apps, ...agents], [], `the new-tab menu still shows ${key}`);
  }
});

// The panel's list is the one agents.js builds: a copy of that filter left in main.js is a panel that offers an
// installed tuicr again.
test("the Start panel's agents come from agents.js", () => {
  const main = readFileSync(new URL("../mods/cc-start/main.js", import.meta.url), "utf8");
  assert.match(main, /import \{ agentRows, startAgent \} from "\.\/agents\.js"/);
  assert.match(main, /const found = agentRows\(await knownAgents\(/);
  assert.match(main, /this\.agent = startAgent\(last\.agent, this\.agents\[0\]\.key\)/);
});
