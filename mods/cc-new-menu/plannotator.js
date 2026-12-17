// The plannotator-tui entries the new-tab menu offers, in the order they show, by the letter that starts them.
// Each opens its review in one Herdr terminal, named by `--terminal`: the one the menu was opened from, so the
// annotator lands where the person was reading. The id is put into the argv when the menu opens, not written as
// ${HC_TERMINAL_ID}: the menu's commands start in a new tab, whose own id that variable is, and the argv below goes to
// the tab's shell as words rather than as text it would expand.

export const PROGRAM = "plannotator-tui";

export const PLANNOTATOR = [
  { action: "review", letter: "v", name: "Review", args: ["review", "--pick"] },
  { action: "open", letter: "i", name: "Open", args: ["open"] },
  { action: "last", letter: "l", name: "Last", args: ["last"] },
];

// The argv one entry runs on that terminal, or null without a terminal to point it at.
export function plannotatorArgv(action, terminal) {
  const entry = PLANNOTATOR.find((p) => p.action === action);
  return entry && terminal ? [PROGRAM, "hc", ...entry.args, "--terminal", terminal] : null;
}

// The terminal the menu was opened from: the focused pane's, else the one in the same tab, since a key pressed while
// the Tasks column has the focus focuses a mod pane, which is no terminal at all. Null when that tab has none.
export function terminalAt(panes) {
  const focused = panes.find((p) => p.focused);
  if (focused?.terminal) return focused.terminal;
  return panes.find((p) => p.tab === focused?.tab && p.terminal)?.terminal ?? null;
}

// How a machine is asked whether it has a program at all, as install.mjs asks it: on its PATH, through the shell a
// Unix host runs it in or Windows' own where.exe, running neither.
export function presenceArgv(program, windows) {
  return windows ? ["where.exe", [program]] : ["sh", ["-c", `command -v ${program}`]];
}
