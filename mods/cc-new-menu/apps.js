// The apps in the new-tab menu, in the order they show, by the letter that starts them. `run` is the program the
// menu launches (so quitting it closes its tab); the rest is the program table entry install.mjs adds to
// programs.json. knownAgents() checks each host's own shell, so a menu shows an app only where its host has it.
// b opens the bot picker when hc-bot is installed, n, w and o are the menu's own keys, and the plannotator entries
// bring theirs.
import { PLANNOTATOR } from "./plannotator.js";

export const RESERVED_KEYS = ["b", "n", "w", "o", ...PLANNOTATOR.map((p) => p.letter)];

export const APPS = {
  fa: { letter: "a", name: "FZF Agent", icon: "icons/agent.svg", tint: true, tile: "#7c3aed", color: "#ffffff", run: ["fa"] },
  nvim: { letter: "e", run: ["nvim"] },
  lazygit: { letter: "g", name: "Lazygit", run: ["lazygit"] },
  yazi: { letter: "y", name: "Yazi", icon: "mods/cc-new-menu/icons/yazi.svg", tint: true, tile: "#d99a2b", color: "#ffffff", run: ["yazi"] },
};
// Programs that left the menu, whose key is dropped from whatever a machine reports installed: install.mjs keeps a
// programs.json entry the person wrote themselves, and Git Changes was one of the menu's apps once, so its key can
// still come back from knownAgents(). It is neither a row nor an agent — a digit and a click are ways to start one.
const RETIRED = new Set(["tuicr"]);

// The menu's rows, from the programs each machine reported: the ones installed that are apps in apps.js, by letter,
// then every other installed program as an agent.
export function menuRows(reported) {
  const shown = reported.filter((a) => a.installed && !RETIRED.has(a.key));
  return {
    apps: shown.filter((a) => APPS[a.key]).sort((a, b) => APPS[a.key].letter.localeCompare(APPS[b.key].letter)),
    agents: shown.filter((a) => !APPS[a.key]),
  };
}
// What a plain key does in the menu: an index into the apps shown, an agent's index (a digit), a plannotator
// entry's action, the bot picker, "terminal", "space", "worktree-new", "worktree-open", or null for a key the menu
// ignores.
export function menuAction(key, apps, agents) {
  const lower = key.length === 1 ? key.toLowerCase() : key;
  const app = apps.findIndex((a) => APPS[a.key]?.letter === lower);
  if (app >= 0) return { app };
  if (/^[1-9]$/.test(lower) && Number(lower) <= agents) return { agent: Number(lower) - 1 };
  const plannotator = PLANNOTATOR.find((p) => p.letter === lower);
  if (plannotator) return { plannotator: plannotator.action };
  if (lower === "b") return { bots: true };
  if (lower === "enter" || lower === "return") return { terminal: true };
  if (lower === "n") return { space: true };
  if (lower === "w") return { worktree: "new" };
  if (lower === "o") return { worktree: "open" };
  return null;
}

// How a program starts so quitting it closes the tab: `exec` replaces the Unix login shell. Windows' PowerShell
// has no exec, so Invoke-Expression runs the program in the shell itself, then exits with its code. `unset`: variables
// the program must not inherit, which a tab that came from a program hc would parent things to needs. `label`:
// `{name, space}`, a terminal the program starts that Herdr has to be given, labelled with that space — the one thing
// that outlives the review's start, so a review is not left invisible when the window stops waiting for it. Only when
// the program succeeds: one that failed started no review, and hc would label any other terminal of that name.
// The words are still handed over as arguments, never as text a shell would read.
export function launchArgv(argv, windows, unset = [], label = null) {
  const words = unset.flatMap((k) => ["env", "-u", k]).concat(argv);
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  if (!windows) {
    if (!label) return ["exec", ...words];
    // `exec`, or the tab outlives the program: Herdr runs a tab's words in its shell and opens a login shell once they
    // return, which only a word that execs the program itself keeps from happening.
    return ["exec", "sh", "-c",
      'name=$1; key=$2; shift 2; "$@"; code=$?; [ "$code" = 0 ] && hc label "$name" "$key" >/dev/null 2>&1; exit $code',
      "sh", label.name, `herdr.space=${label.space}`, ...words];
  }
  const drop = unset.map((k) => `$env:${k} = $null; `).join("");
  const quoted = argv.map(quote).join(" ");
  if (!label) return ["Invoke-Expression", `${drop}& ${quoted}; exit $LASTEXITCODE`];
  // `$LASTEXITCODE` starts at a failure, not at whatever this shell last saw: a program PowerShell cannot find sets no
  // exit code at all, so a profile that has run something successful would leave 0 here and this would label by name
  // after a launch that never happened.
  return ["Invoke-Expression", `${drop}$LASTEXITCODE = 1; & ${quoted}; $code = $LASTEXITCODE; `
    + `if ($code -eq 0) { & hc label ${quote(label.name)} ${quote(`herdr.space=${label.space}`)} *> $null }; exit $code`];
}

// A letter starts one app; digits are the agents' and b, n, w, o are the menu's own, so none may repeat.
export function checkLetters(table = APPS) {
  const taken = new Set(RESERVED_KEYS);
  for (const [key, app] of Object.entries(table)) {
    if (!/^[a-z]$/.test(app.letter ?? "") || taken.has(app.letter))
      throw new Error(`mods/cc-new-menu/apps.js: ${key} needs a letter a-z that nothing else uses; ${[...taken].join(", ")} are taken`);
    taken.add(app.letter);
  }
}
