// An agent's command with its model, permission mode and effort level, and its first message. No Herdr imports, so
// node --test covers it. Most take `--model <model>` and the message as an argument; OpenCode (2.4) takes the message
// as --prompt, and a model only in its minimal interface, `opencode mini`. Claude Code also takes --permission-mode, and
// an effort level, which is `--effort` there and `--thinking` for pi: effort.js says which agents take one, and how.
import { effortArgv } from "./effort.js";

export function agentArgv({ key, run }, { mode, model, effort, message }) {
  if (key === "opencode") return [...run, ...(model ? ["mini", "--model", model] : []), "--prompt", message];
  // `--` ends the options first: the message is yours to edit, so one that starts with a dash is still the message and
  // not a flag (`--help` would open the help instead of the issue).
  return [...run, ...(key === "claude" && mode ? ["--permission-mode", mode] : []), ...effortArgv(key, effort),
    ...(model ? ["--model", model] : []), ...(key === "claude" ? ["--"] : []), message];
}

// The level a Start job asks for. `effortPick` is what the dialog writes when you pick one in it; `effort` is the field
// before that, which the dialog wrote for every agent while only Claude Code's command ever used it, so a legacy job's
// leftover level stays Claude Code's: on a pi or OpenCode job it never was a flag, and it must not become one.
export function jobEffort(job) {
  if (Object.hasOwn(job ?? {}, "effortPick")) return String(job.effortPick ?? "");
  return job?.agent?.key === "claude" ? String(job.effort ?? "") : "";
}
