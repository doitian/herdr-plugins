// The plannotator-tui entries the new-tab menu offers, in the order they show, by the letter that starts them.
// Each opens its review in one Herdr terminal, named by `--terminal`: the one the menu was opened from, so the
// annotator lands where the person was reading. The id is put into the argv when the menu opens, not written as
// ${HC_TERMINAL_ID}: the menu's commands start in a new tab, whose own id that variable is, and the argv below goes to
// the tab's shell as words rather than as text it would expand.

export const PROGRAM = "plannotator-tui";
// The program's own glyph in the menu's row, as the apps carry theirs: Lucide's message-square-text, for the notes a
// review leaves on a document. The same on all three rows, which are one program's commands.
export const ICON = "mods/cc-new-menu/icons/plannotator.svg";
// What the tab an entry starts must not pass on. hc gives a background terminal the terminal it was started from as
// its parent, and that is this tab, which exits as soon as the program returns: the review would end with it. Without
// the variable there is no parent, so the review stands on its own — as it has to, to outlive the launcher.
export const UNSET = ["HC_TERMINAL_ID"];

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

// The terminal the menu was opened from, as Herdr's focus names it: a shown replacement is the one the person is
// looking at and the one that takes the commands, and a layout terminal block or an overlay's terminal has no pane at
// all, which panes() cannot see. Nothing focused is nothing to point at: among a tab's several terminals the first
// would be a guess.
export function terminalAt(focus) {
  return focus?.shown || focus?.terminal || null;
}

// The terminal's id on `host`, the machine the menu starts its tab on, which is what --terminal takes: a pane of
// another machine's space names it `host/tN`, and the tab runs on that machine, so the qualifier goes and the id stays
// bare. A bare address is this computer's, so it names nothing on a machine's own core: an id from another host is
// refused rather than run, since that host may have a terminal of the same id, another agent's.
export function onHost(address, host) {
  if (!address) return null;
  const cut = address.lastIndexOf("/");
  const machine = cut < 0 ? null : address.slice(0, cut), id = cut < 0 ? address : address.slice(cut + 1);
  return machine === (host ?? null) && id ? id : null;
}
