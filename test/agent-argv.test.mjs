// node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelSelection } from "../mods/cc-start/model.js";
import { agentArgv, jobArgv, jobEffort } from "../mods/cc-sync/agent-argv.js";

const claude = { key: "claude", run: ["claude"] };
const pi = { key: "pi", run: ["pi"] };
const opencode = { key: "opencode", run: ["opencode"] };

test("Claude Code's effort level goes before the -- that ends its options, and before the message", () => {
  const argv = agentArgv(claude, { model: "opus", effort: "xhigh", message: "Work on SOL-8" });
  assert.deepEqual(argv, ["claude", "--permission-mode", "auto", "--effort", "xhigh", "--model", "opus", "--", "Work on SOL-8"]);
  assert.ok(argv.indexOf("--effort") < argv.indexOf("--"));
});

test("Claude Code always starts in auto, with no mode picked anywhere", () => {
  for (const extra of [{}, { mode: "plan" }, { mode: "manual" }, { mode: "" }, { mode: undefined }]) {
    assert.deepEqual(agentArgv(claude, { ...extra, message: "Work on SOL-8" }),
      ["claude", "--permission-mode", "auto", "--", "Work on SOL-8"], JSON.stringify(extra));
  }
  // The mode is Claude Code's alone: another agent is passed on as it is.
  assert.deepEqual(agentArgv(pi, { message: "Work on SOL-8" }), ["pi", "Work on SOL-8"]);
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
  assert.deepEqual(agentArgv(claude, { effort: "high", message: "Work on SOL-8" }), ["claude", "--permission-mode", "auto", "--effort", "high", "--", "Work on SOL-8"]);
});

// The command a job in `cc.start.jobs` gets, as cc-sync builds it (`jobArgv` is what StartJobs calls).
const job = (extra) => jobArgv(extra, "Work on SOL-8");

test("a job queued before the dialog lost its mode control starts Claude Code in auto, and nothing else changes", () => {
  // `mode` is the field the dialog wrote while it had a Plan mode | Auto mode | Ask first control; cc-sync reads none
  // of it, so an in-flight job with one launches the same command as a job without it.
  const plain = job({ agent: claude });
  assert.deepEqual(plain, ["claude", "--permission-mode", "auto", "--", "Work on SOL-8"]);
  for (const mode of ["plan", "auto", "manual", "", undefined]) {
    assert.deepEqual(job({ agent: claude, mode }), plain, String(mode));
  }
  // A job with everything else on it too: the mode still changes nothing.
  assert.deepEqual(job({ agent: claude, mode: "plan", model: "opus", effortPick: "xhigh" }),
    ["claude", "--permission-mode", "auto", "--effort", "xhigh", "--model", "opus", "--", "Work on SOL-8"]);
  // Other agents never take a mode flag, whatever the job holds.
  assert.deepEqual(job({ agent: pi, mode: "plan", model: "anthropic/sonnet" }), ["pi", "--model", "anthropic/sonnet", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: opencode, mode: "plan" }), ["opencode", "--prompt", "Work on SOL-8"]);
});

test("a legacy job's level stays Claude Code's, as it was when it was queued", () => {
  // `effort` is the field before the dialog's own pick: Start wrote it for every agent, but only Claude Code's command
  // ever used it, so a pi job queued with a leftover level launched without --thinking and still does.
  assert.deepEqual(job({ agent: claude, effort: "max" }), ["claude", "--permission-mode", "auto", "--effort", "max", "--", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: pi, effort: "max", model: "anthropic/sonnet" }), ["pi", "--model", "anthropic/sonnet", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: opencode, effort: "max" }), ["opencode", "--prompt", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: { key: "future", run: ["future"] }, effort: "max" }),
    ["future", "Work on SOL-8"]);
});

test("an effort-only model input keeps the default model, and a suffix can accompany an explicit model", () => {
  assert.deepEqual(job({ agent: pi, ...modelSelection("pi", ":high") }), ["pi", "--thinking", "high", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: pi, ...modelSelection("pi", " openai-codex/gpt-6.2-sol:high ") }),
    ["pi", "--thinking", "high", "--model", "openai-codex/gpt-6.2-sol", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: claude, ...modelSelection("claude", ":max") }),
    ["claude", "--permission-mode", "auto", "--effort", "max", "--", "Work on SOL-8"]);
});

test("only the final supported suffix is effort; other colons stay in the model ID", () => {
  assert.deepEqual(job({ agent: pi, ...modelSelection("pi", "provider/model:v2:high") }),
    ["pi", "--thinking", "high", "--model", "provider/model:v2", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: pi, ...modelSelection("pi", "provider/model:v2") }),
    ["pi", "--model", "provider/model:v2", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: opencode, ...modelSelection("opencode", "provider/model:high") }),
    ["opencode", "mini", "--model", "provider/model:high", "--prompt", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: pi, ...modelSelection("pi", " ") }), ["pi", "Work on SOL-8"]);
});

test("a level picked in the dialog reaches pi and Claude Code, and Default is no flag", () => {
  assert.deepEqual(job({ agent: pi, effortPick: "max" }), ["pi", "--thinking", "max", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: claude, effortPick: "xhigh" }), ["claude", "--permission-mode", "auto", "--effort", "xhigh", "--", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: opencode, effortPick: "max" }), ["opencode", "--prompt", "Work on SOL-8"]);
  // Default is the pick with no level, and a level in the old field beside it is not a second, implicit choice.
  assert.equal(jobEffort({ agent: claude, effort: "max", effortPick: "" }), "");
  assert.deepEqual(job({ agent: claude, effort: "max", effortPick: "" }), ["claude", "--permission-mode", "auto", "--", "Work on SOL-8"]);
  assert.deepEqual(job({ agent: pi, effort: "max", effortPick: "low" }), ["pi", "--thinking", "low", "Work on SOL-8"]);
});
