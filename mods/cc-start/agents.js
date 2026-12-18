// The programs that left the menus, by the key a machine reports them under. install.mjs keeps a programs.json entry
// the person wrote themselves, and an app home an older install wrote can still list one, so a machine keeps reporting
// it installed after its row went. cc-new-menu/apps.js retires the same keys for the new-tab menu; a mod's imports stay
// in its own folder, so this is cc-start's copy, and test/agents.test.mjs keeps the two retiring the same keys.
export const RETIRED = new Set(["tuicr"]);

// What Start offers as an agent, from the programs a host's own shell reports installed: less the new-tab menu's apps,
// which install.mjs gives programs.json entries too, and less a program that retired — whatever programs.json holds.
export function agentRows(reported, menuApps) {
  return (reported ?? [])
    .filter((a) => a.installed && !RETIRED.has(a.key) && !menuApps?.has(a.key))
    .map((a) => ({ key: a.key, name: a.name, run: a.run }));
}

// The agent the dialog starts on: the one it started on last, unless that program retired, which leaves the first of
// the list it starts from — so the panel is never left with no agent picked and Start never without a command.
export function startAgent(remembered, first) {
  return remembered && !RETIRED.has(remembered) ? remembered : first;
}
