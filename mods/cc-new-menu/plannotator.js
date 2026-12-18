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
  { action: "review", letter: "r", name: "Review", args: ["review", "--pick"] },
  { action: "open", letter: "f", name: "Open", args: ["open"] },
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
// refused rather than run, since that host may have a terminal of the same id, another agent's. A space's id is read
// the same way, for the label that puts a review into it.
export function onHost(address, host) {
  if (!address) return null;
  const cut = address.lastIndexOf("/");
  const machine = cut < 0 ? null : address.slice(0, cut), id = cut < 0 ? address : address.slice(cut + 1);
  return machine === (host ?? null) && id ? id : null;
}

// The name plannotator-tui gives the terminal it starts for `target`, which is how a menu that has to hand that
// terminal to Herdr finds it: "annotate-" and the target in 1-32 of a-z 0-9 - _, lowercased, anything else a `-`, 23
// of them. It is the name its own notice tells people to `hc attach`, and the one a second review of that terminal is
// refused for, so it is what hc's list of terminals holds the review under and all this menu looks for.
export function reviewName(target) {
  const tail = [...String(target ?? "")].map((c) => (/^[A-Za-z0-9_]$/.test(c) ? c.toLowerCase() : "-")).join("");
  return `annotate-${tail.slice(0, 23)}`;
}

// Whether a terminal is one plannotator-tui started: a review runs its own `hc pane --held`, so the program is in the
// argv whatever name the terminal was given — a name alone is a name any `hc run --name` may take.
export function runsReview(terminal) {
  return (terminal?.argv ?? []).some((w) => /(^|[\\/])plannotator-tui(\.exe)?$/.test(w));
}

// That review's address among hc's terminals once it is there, or null while it is not: a review of a terminal on
// another machine runs on that machine, a terminal of this computer with that name is another review's, a terminal
// that only borrowed the name is not one at all, and one that has finished is what `--rm` has not taken away yet.
// hc refuses a second terminal of a name, so a review of that terminal already open is the one found — bringing that
// one forward is what plannotator-tui's own notice about it says to do.
export function reviewAddress(terminals, machine, name) {
  return terminals.find((t) => t.name === name && t.state === "live" && runsReview(t)
    && onHost(t.address, machine) !== null)?.address ?? null;
}

// What one plannotator entry does where the menu was opened: the command to run, and the `{name, space}` label the
// launcher has to give the review when it is made on another machine. A review there cannot be shown from that
// machine — its herdr-app has no window — so it is made visible by that label, in a tab of the space the menu was
// opened from. On this computer there is nothing to label: plannotator-tui peeks its review over the tab itself.
// One answer for the letter and the click both, so the entries cannot come to differ by how they were picked.
export function plannotatorLaunch(action, target, machine, space) {
  const argv = plannotatorArgv(action, target), label = machine ? onHost(space, machine) : null;
  if (!argv) return null;
  return { argv, label: label ? { name: reviewName(target), space: label } : null };
}

// The tab that holds a terminal, from Herdr's panes(). A review on another machine has no tab until Herdr has read the
// label that gives it one, and then it is this that knows which.
export function tabHolding(panes, address) {
  return panes.find((p) => p.terminal === address)?.tab ?? null;
}
