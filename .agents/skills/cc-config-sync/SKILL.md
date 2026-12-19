---
name: cc-config-sync
description: Sync Command Center's settings file, command-center.json, across this computer and the herdr-core (hc) machines. Pulls every machine's file, finds options no installed mods read, shows each difference as a chunk in a Markdown report the user reviews in tuicr, then writes the values the user picked to every machine with a backup, keeping keys, tokens and machine names per machine. Use when asked to sync, compare, diff, align or clean up command-center.json (Command Center settings) between machines.
---

# Sync command-center.json across machines

`scripts/sync.mjs` (Node, no dependencies) does the reading, comparing and
writing. Other machines go through `hc exec --on <machine>`, so a machine
`hc machine ls` doesn't show as connected is skipped and named, and Node is
needed only here. Each machine's file is
`${HERDR_APP_HOME:-~/.config/herdr-app}/command-center.json`. On Windows
`HERDR_APP_HOME` is usually the scoop data folder, not `~/.config`.

Use your scratchpad (or another private temp folder) as `OUT` below: the
snapshot holds the keys and tokens.

## Steps

1. Pull. This changes nothing:

   ```sh
   node .agents/skills/cc-config-sync/scripts/sync.mjs pull --out OUT
   ```

   It writes `OUT/report.md` (no secrets: keys show only their last 4
   characters) and `OUT/snapshot.json` (0600). Add `--machine NAME`
   (`local` for this computer) to narrow it.

2. Open the report in a Herdr tab for the user to review and comment on:

   ```sh
   herdr-app do tab.new --name "config sync" --argv '["tuicr","--file","OUT/report.md"]'
   ```

   Tell the user what's in it in a few lines: the obsolete options you'll
   remove, the machines skipped, and how many differences there are. Then wait.
   Their tuicr comments come back as `report.md:LINE - text`: each refers to
   the `### N. \`option\`` chunk above that line ("use 8", "use value of
   d9l", "do not change").

3. Write the plan to `OUT/plan.json` from their answers, then apply it:

   ```json
   {
     "set": { "github.everyMin": 8, "ignore": ["fiber#931"] },
     "from": { "notes.documents": "d9l", "models": "d9l" },
     "remove": ["someObsoleteOption"],
     "machines": { "local": { "set": { "notes.machine": "laptop" } } },
     "only": ["local", "d7l"]
   }
   ```

   - `set`: a value for every machine. `from`: copy that machine's value to
     every machine. A path names any level (`notes.documents` sets the whole
     object).
   - `remove`: options to delete everywhere. `machines.<name>`: `set` or
     `remove` for one machine only. `only`: limit which machines are written
     (optional).

   ```sh
   node .agents/skills/cc-config-sync/scripts/sync.mjs apply OUT/plan.json --out OUT
   ```

   It re-reads each file and skips any that changed since the pull (pull
   again, then re-apply). It keeps the file as it was in
   `command-center.json.before-sync` and writes into the existing file, so
   the mode stays 0600. Then it reads the file back. A `SKIP` or `FAIL` line
   means that machine wasn't written.

4. Pull again and tell the user what still differs. Normally that's only the
   per-machine options, ignored options and anything on a machine that was
   skipped. Offer to apply to a skipped machine once it's reachable.

## Rules

- **Obsolete** means no installed mods on any machine read the option. The
  report's "Obsolete" section lists those, worked out from each machine's
  installed `mods/cc-sync/settings.js`. Never judge it from this repo's
  checkout, which may be older than what's installed.
- An option under "Read only by some installed mods" is not obsolete: some
  machines run a newer or older version. Leave it unless the user says
  otherwise. Their next install adds it to or drops it from their own file.
- `linear.apiKey`, `jira.apiToken` and `notes.machine` belong to each
  machine. The script refuses them in `set` and `from`: give them under
  `machines.<name>.set`, only when the user asks. `notes.machine` is the
  computer's own name. When `notes.documents.enabled` is true and a machine's
  `notes.machine` is `""`, ask the user what to call that machine.
- Never print keys or tokens in your reply. Quote the report's masked values.
- Don't apply anything the user hasn't decided. When a comment is unclear for
  a chunk, ask about that chunk.
