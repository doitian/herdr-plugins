// An agent's command with its model and effort level, and its first message. No Herdr imports, so node --test covers
// it. Most take `--model <model>` and the message as an argument; OpenCode (2.4) takes the message as --prompt, and a
// model only in its minimal interface, `opencode mini`. Claude Code always takes `--permission-mode auto` (no control
// in the dialog, like the agents that have no mode at all), and an effort level, which is `--effort` there and
// `--thinking` for pi: effort.js says which agents take one, and how.
import { effortArgv } from "./effort.js";

// `--permission-mode auto` is Claude Code's always, so a job queued before this (still holding a `mode` of its own)
// starts in auto too: nothing here reads that field.
export function agentArgv({ key, run }, { model, effort, message }) {
  if (key === "opencode") return [...run, ...(model ? ["mini", "--model", model] : []), "--prompt", message];
  // `--` ends the options first: the message is yours to edit, so one that starts with a dash is still the message and
  // not a flag (`--help` would open the help instead of the issue).
  return [...run, ...(key === "claude" ? ["--permission-mode", "auto"] : []), ...effortArgv(key, effort),
    ...(model ? ["--model", model] : []), ...(key === "claude" ? ["--"] : []), message];
}

// The level a Start job asks for. `effortPick` is what the dialog writes when you pick one in it; `effort` is the field
// before that, which the dialog wrote for every agent while only Claude Code's command ever used it, so a legacy job's
// leftover level stays Claude Code's: on a pi or OpenCode job it never was a flag, and it must not become one.
export function jobEffort(job) {
  if (Object.hasOwn(job ?? {}, "effortPick")) return String(job.effortPick ?? "");
  return job?.agent?.key === "claude" ? String(job.effort ?? "") : "";
}

// The command a queued job's agent gets: the agent's own row, the model and level the job carries, and `message` (the
// job's own, or the one cc-sync read for it). A job queued while the dialog still had a mode control carries a `mode`
// of its own, and it goes nowhere: Claude Code starts in auto either way.
export function jobArgv(job, message) {
  return agentArgv(job.agent, { model: job.model, effort: jobEffort(job), message });
}
