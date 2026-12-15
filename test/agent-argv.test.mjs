// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentArgv } from "../mods/cc-sync/agent-argv.js";

const claude = { key: "claude", run: ["claude"] };
const pi = { key: "pi", run: ["pi"] };
const opencode = { key: "opencode", run: ["opencode"] };

test("Claude Code's effort level goes before the -- that ends its options, and before the message", () => {
  const argv = agentArgv(claude, { mode: "auto", model: "opus", effort: "xhigh", message: "Work on SOL-8" });
  assert.deepEqual(argv, ["claude", "--permission-mode", "auto", "--effort", "xhigh", "--model", "opus", "--", "Work on SOL-8"]);
  assert.ok(argv.indexOf("--effort") < argv.indexOf("--"));
});

test("pi's effort level is its own --thinking, before the model and the message", () => {
  assert.deepEqual(agentArgv(pi, { effort: "high", model: "anthropic/sonnet", message: "Work on SOL-8" }),
    ["pi", "--thinking", "high", "--model", "anthropic/sonnet", "Work on SOL-8"]);
  assert.deepEqual(agentArgv(pi, { effort: "max", message: "Work on SOL-8" }), ["pi", "--thinking", "max", "Work on SOL-8"]);
});

test("no effort level is no effort flag, for any agent", () => {
  for (const agent of [claude, pi, opencode, { key: "future", run: ["future"] }]) {
    for (const effort of ["", undefined]) {
      const argv = agentArgv(agent, { effort, message: "Work on SOL-8" });
      assert.deepEqual(argv, agentArgv(agent, { message: "Work on SOL-8" }), `${agent.key} with ${effort}`);
      assert.ok(!argv.includes("--effort") && !argv.includes("--thinking"), `${agent.key} with ${effort}`);
    }
  }
});

test("an effort level reaches the agents whose flag names it, and no other", () => {
  assert.deepEqual(agentArgv(opencode, { effort: "high", message: "Work on SOL-8" }), ["opencode", "--prompt", "Work on SOL-8"]);
  assert.deepEqual(agentArgv({ key: "future", run: ["future"] }, { effort: "high", message: "Work on SOL-8" }),
    ["future", "Work on SOL-8"]);
  assert.deepEqual(agentArgv(claude, { effort: "high", message: "Work on SOL-8" }), ["claude", "--effort", "high", "--", "Work on SOL-8"]);
});
