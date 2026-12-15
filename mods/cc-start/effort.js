// Whether an agent takes an effort level, which flag carries it, and how each level is named there. Start's dialog and
// the agent's argv both read this table, so a level is never offered for an agent that could not be told it.
// A mod's imports stay in its own folder, so cc-start keeps its own copy (test/effort.test.mjs).

// The chips the dialog offers; Default is no flag at all, so the agent's own last level or default applies.
export const EFFORTS = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" },
  { id: "xhigh", label: "XHigh" }, { id: "max", label: "Max" }];

const AGENTS = {
  // `claude --effort low|medium|high|xhigh|max`.
  claude: { flag: "--effort", names: { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" } },
  // `pi --thinking off|minimal|low|medium|high|xhigh|max`: the levels the chips offer, under pi's own flag.
  pi: { flag: "--thinking", names: { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" } },
};

// The agent's row, looked up as its own key: an agent called "constructor" has no row rather than the object's.
const rowOf = (key) => (Object.hasOwn(AGENTS, key) ? AGENTS[key] : null);

// The levels an agent offers, in the dialog's order: none at all for an agent with no row in the table, which is
// OpenCode's minimal interface and every agent no one has verified a flag for.
export function effortLevels(key) {
  const row = rowOf(key);
  return row ? EFFORTS.filter((e) => Object.hasOwn(row.names, e.id)) : [];
}

// The flag and the level as that agent names it, or nothing when it has no row or no level was picked.
export function effortArgv(key, level) {
  const row = rowOf(key);
  const name = level && Object.hasOwn(row?.names ?? {}, level) ? row.names[level] : "";
  return name ? [row.flag, name] : [];
}
