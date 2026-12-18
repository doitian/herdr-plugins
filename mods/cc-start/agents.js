// The programs that left the menus, by the key a machine reports them under. install.mjs keeps a programs.json entry
// the person wrote themselves, and an app home an older install wrote can still list one, so a machine keeps reporting
// it installed after its row went. cc-new-menu/apps.js retires the same keys for the new-tab menu; a mod's imports stay
// in its own folder, so this is cc-start's copy, and test/agents.test.mjs keeps the two retiring the same keys.
export const RETIRED = new Set(["tuicr"]);

// The programs a host reports installed that Start would start, before a program that retired is taken out.
const eligible = (reported, menuApps) => (reported ?? []).filter((a) => a.installed && !menuApps?.has(a.key));

// What Start offers as an agent, from the programs a host's own shell reports installed: less the new-tab menu's apps,
// which install.mjs gives programs.json entries too, and less a program that retired — whatever programs.json holds.
export function agentRows(reported, menuApps) {
  return eligible(reported, menuApps)
    .filter((a) => !RETIRED.has(a.key))
    .map((a) => ({ key: a.key, name: a.name, run: a.run }));
}

// What the AGENT seg shows for one host's answer, and the agent the dialog starts on. `reported` is what that host's own
// shell said is installed, or null when the ask failed; `shell` is the entry that always starts.
//
// null comes back when that host had nothing for Start before retirement either — an ask that failed, nothing installed,
// or only the new-tab menu's apps — and Start keeps the list this computer starts from, as it did all along. A report
// whose last agent Start could start was retired gets the shell alone: Claude Code there would be a command that host
// says it hasn't got, where the retired program itself still starts there. `remembered` is the one picked while the seg
// shows it, else the first.
export function agentPlan({ reported, menuApps, shell, remembered }) {
  if (reported === null) return null;
  const before = eligible(reported, menuApps), rows = agentRows(reported, menuApps);
  if (!before.length) return null;
  const agents = rows.length ? [...rows, shell] : [shell];
  return { agents, key: agents.some((a) => a.key === remembered) ? remembered : agents[0].key };
}

// The agent the dialog starts on before a host answers: the one it started on last, unless that program retired, which
// leaves the first of the list it starts from — so the panel is never left with no agent picked and Start never without
// a command.
export function startAgent(remembered, first) {
  return remembered && !RETIRED.has(remembered) ? remembered : first;
}
