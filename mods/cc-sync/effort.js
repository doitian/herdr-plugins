// Start and the agent's argv use the same supported levels. A mod's imports stay in its own folder,
// so cc-start keeps its own copy (test/effort.test.mjs).
const LEVELS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
const NONE = Object.freeze([]);
const FLAGS = { claude: "--effort", pi: "--thinking" };

export function effortLevels(key) {
  return Object.hasOwn(FLAGS, key) ? LEVELS : NONE;
}

// No suffix means no flag: the agent keeps its own effort setting.
export function effortArgv(key, level) {
  return effortLevels(key).includes(level) ? [FLAGS[key], level] : [];
}
