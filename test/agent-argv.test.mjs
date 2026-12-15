// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentArgv } from "../mods/cc-sync/agent-argv.js";

const claude = { key: "claude", run: ["claude"] };

test("Claude Code's effort level goes before the -- that ends its options, and before the message", () => {
  const argv = agentArgv(claude, { mode: "auto", model: "opus", effort: "xhigh", message: "Work on SOL-8" });
  assert.deepEqual(argv, ["claude", "--permission-mode", "auto", "--effort", "xhigh", "--model", "opus", "--", "Work on SOL-8"]);
  assert.ok(argv.indexOf("--effort") < argv.indexOf("--"));
});

test("no effort level is no --effort flag", () => {
  assert.deepEqual(agentArgv(claude, { mode: "auto", model: "opus", effort: "", message: "Work on SOL-8" }),
    ["claude", "--permission-mode", "auto", "--model", "opus", "--", "Work on SOL-8"]);
  assert.deepEqual(agentArgv(claude, { effort: undefined, message: "Work on SOL-8" }), ["claude", "--", "Work on SOL-8"]);
});

test("an effort level is Claude Code's alone", () => {
  assert.deepEqual(agentArgv({ key: "pi", run: ["pi"] }, { effort: "high", message: "Work on SOL-8" }), ["pi", "Work on SOL-8"]);
  assert.deepEqual(agentArgv({ key: "opencode", run: ["opencode"] }, { effort: "high", message: "Work on SOL-8" }), ["opencode", "--prompt", "Work on SOL-8"]);
});
