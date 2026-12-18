// node --test
// What the Start panel offers as an agent, and which one it starts on, from what a machine reports installed
// (mods/cc-start/agents.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RETIRED, agentPlan, agentRows, startAgent } from "../mods/cc-start/agents.js";
import { menuRows } from "../mods/cc-new-menu/apps.js";

// command-center-programs.json absent, or written before it listed the new-tab menu's apps.
const NONE = new Set();
const SHELL = { key: "shell", name: "Shell", run: null };
const program = (key, installed = true) => ({ key, name: key, run: [key], installed });
const keys = (rows) => rows.map((a) => a.key);
const plan = (reported, remembered = "claude", menuApps = NONE) => agentPlan({ reported, menuApps, shell: SHELL, remembered });

// A programs.json entry the person wrote themselves, or one an older install left, keeps tuicr reported installed after
// its row left the new-tab menu. A `menuApps` set without it — the file missing, or from before it listed it — is the
// case the retirement has to cover on its own.
test("tuicr installed beside another agent is not one Start offers", () => {
  const reported = [program("tuicr"), program("claude"), program("lazygit")];
  assert.deepEqual(keys(agentRows(reported, NONE)), ["claude", "lazygit"]);
  assert.deepEqual(keys(agentRows(reported, new Set(["tuicr"]))), ["claude", "lazygit"]);
  assert.deepEqual(keys(agentRows(reported, new Set(["lazygit"]))), ["claude"]);
});

// The host says it hasn't got Claude Code, and retirement sent its only remaining agent away: the shell is what is left
// to start, so it is the agent picked, whether or not the panel remembers a choice.
test("a host whose last agent was retired starts on Shell, not on a command it hasn't got", () => {
  const only = [program("tuicr")];
  assert.deepEqual(plan(only).agents, [SHELL]);
  assert.equal(plan(only).key, "shell");
  assert.equal(plan(only, "tuicr").key, "shell");
  assert.equal(plan(only, "claude").key, "shell");
  // The same when the other programs it has installed are the new-tab menu's apps.
  assert.deepEqual(plan([program("tuicr"), program("nvim")], "claude", new Set(["nvim"])).agents, [SHELL]);
});

test("a host with a supported agent installs it as the one picked, remembered first", () => {
  const reported = [program("tuicr"), program("claude"), program("codex")];
  assert.deepEqual(keys(plan(reported).agents), ["claude", "codex", "shell"]);
  assert.equal(plan(reported).key, "claude");
  assert.equal(plan(reported, "codex").key, "codex");
  // A remembered agent this host hasn't got is still the first row, as before.
  assert.equal(plan(reported, "pi").key, "claude");
});

// A probe that failed, and a host with nothing installed, keep the list this computer starts from: main.js leaves its
// own pair in place then, so the panel still offers Claude Code.
test("a failed ask, or a host with nothing installed, has no plan of its own", () => {
  assert.equal(plan(null), null);
  assert.equal(plan([]), null);
  assert.equal(plan([program("claude", false), program("tuicr", false)]), null);
});

// A report whose only installed programs are the new-tab menu's apps had nothing Start could start before retirement
// either, so retiring leaves it as it was: the host's own list is no use and Start falls back to this computer's — the
// remote host with Lazygit alone, and this computer with Claude Code and Codex, still shows those with Claude Code
// picked.
test("an app-only report is no reason to change what Start falls back to", () => {
  const apps = new Set(["lazygit"]);
  assert.equal(plan([program("lazygit")], "claude", apps), null);
  assert.equal(plan([program("lazygit"), program("tuicr", false)], "claude", apps), null);
  const local = plan([program("claude"), program("codex")]);
  assert.deepEqual(keys(local.agents), ["claude", "codex", "shell"]);
  assert.equal(local.key, "claude");
  assert.equal(plan([program("claude"), program("codex")], "codex").key, "codex");
});

test("the new-tab menu's apps are not agents", () => {
  const reported = [program("fa"), program("lazygit"), program("claude")];
  assert.deepEqual(keys(agentRows(reported, new Set(["fa", "lazygit"]))), ["claude"]);
  assert.deepEqual(keys(agentRows([], NONE)), []);
});

test("an agent keeps the name and the command the machine reported", () => {
  const row = { key: "claude", name: "Claude Code", run: ["claude", "--flag"], installed: true, icon: "x.svg" };
  assert.deepEqual(agentRows([{ ...row, installed: false }, row], NONE), [{ key: "claude", name: "Claude Code", run: ["claude", "--flag"] }]);
});

test("a remembered agent is started on while the panel can start it", () => {
  assert.equal(startAgent("opencode", "claude"), "opencode");
  assert.equal(startAgent(undefined, "claude"), "claude");
  assert.equal(startAgent("", "claude"), "claude");
  assert.equal(startAgent("tuicr", "claude"), "claude");
});

// A mod may not import another's file, so the two retired lists are copies. Every key cc-start retires is one the
// new-tab menu drops as well (a key retired only in the menu would not be caught here; the menu's list is the one to
// add to), so that program leaves both menus.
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
  assert.match(main, /import \{ agentPlan, startAgent \} from "\.\/agents\.js"/);
  assert.match(main, /const plan = agentPlan\(\{ reported: answer, menuApps: menu, shell: SHELL, remembered: this\.agent \}\)/);
  assert.match(main, /this\.agent = startAgent\(last\.agent, this\.agents\[0\]\.key\)/);
});
