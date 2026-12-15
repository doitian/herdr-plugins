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
