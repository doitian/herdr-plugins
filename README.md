# Command Center for Herdr

[Herdr](https://herdr.dev)'s own layout with one thing added: a **Tasks** sidebar on the right. It lists your Linear
and Jira issues, the GitHub issues assigned to you, the pull requests that ask for your review and every agent that
works on none of those, as one list in stages: **In progress**, **In review**, **Ready**, **Shipped** and
**To do**, plus **Offline** while a machine with agents can't be reached. The stages you move a task to by hand, their
names and their colours, are yours to set in the settings file. The task of the pane you are in is marked and scrolled to. Click a task for its details: its agents,
its branch's pull request, your notes and a summary of the agent's work.

![Command Center: the task list](https://github.com/doitian/herdr-plugins/releases/download/preview/preview.png)

![A task's details](https://github.com/doitian/herdr-plugins/releases/download/preview/details.png)

Runs on macOS, Windows and Linux. Needs the Herdr app, Node, `gh` signed in, and Claude Code for summaries. Linear is read
with a personal API key and Jira with a site URL, email and API token.

Both screenshots are made by `node scripts/preview.mjs` from made-up data (`scripts/preview/demo.json`) in a
separate Herdr window with its own home folder and herdr-core, so it never touches your spaces or logins. They
are kept out of git: `--upload` replaces the assets of the
[`preview` release](https://github.com/doitian/herdr-plugins/releases/tag/preview), which these images link to.

## Install

```sh
node install.mjs            # copy layouts/, mods/cc-* and themes/*.json into ~/.config/herdr-app, then check each mod
node install.mjs --switch   # and switch the window to it (⌘⇧L cycles back)
node install.mjs --check    # check each installed mod and say why a pane isn't on screen; installs nothing
node install.mjs --uninstall
```

Edit here, then run `node install.mjs` again: Herdr reloads the mods in place. The installer only replaces folders
it installed itself (marked `.cc-managed`), removes the mods earlier versions shipped, adds and takes away options in
`command-center.json` to match this version (see Settings), and binds ⌘⌥T (the toggle
of the Tasks sidebar: the list when the sidebar is hidden or shows a task, hidden when the list shows), ⌘⌃T for the
same toggle, ⌘⇧T (the new-tab menu), ⌘P (Go to, below) and ⌘⇧G (Open folder, below) in `keys.json`, leaving a key you already use. On Windows and Linux the toggle
is Ctrl+Alt+T, the menu Alt+Shift+T, Go to Ctrl+Shift+K and Open folder Alt+Shift+G: ⌘ is the Windows key there, where ⌘P is the system's
projection switcher, Ctrl+P is every shell's history, and Ctrl+Shift+T is Herdr's new tab. Ctrl+Alt is
AltGr on Windows, so Ctrl+Alt+T takes AltGr+T from typing, and a Linux desktop that opens its terminal on Ctrl+Alt+T
takes the key before Herdr sees it.

The Tasks pane is part of the layout, and Herdr shows one layout at a time and remembers it: a window on another
layout has no Tasks pane at all, and looks exactly like a mod that failed to load. Herdr also falls back to its `main`
layout, with nothing in `errors` and `shared("layout")` rewritten, when a layout it starts on has a block whose mod
isn't there — a Herdr update that replaces its own mods can leave that gap — and a column a click hid is saved and
survives restarts.

So `node install.mjs` keeps a mod loadable at its installed path: one that is already installed is updated in place,
file by file (each file written beside itself and renamed over, the entry file last; an update is not version-atomic, so
a killed install leaves a mix of the two versions for the next install to finish), and a mod that isn't there yet is
built complete in a hidden staging folder and renamed into its path. A mod path that is a link — to your checkout, say
— is left alone and never written through, and the layout is written only once every mod it names really loads; if one
doesn't — a shipped Herdr mod the layout names included, when a copy of it is there — the layout stays as it was and
the install exits non-zero. One install runs per app home (a lock in the app home, taken by no `--check`), so two runs
cannot delete each other's work; a lock a killed run left behind is refused, naming the file, rather than taken over.

The install names every mod it puts in the layout that isn't on screen, with the reason: the window is on another
layout that doesn't draw the block the installed layout gives that mod (⌘⇧L, Ctrl+Shift+L, cycles the layouts and
`--switch` puts this one on; a layout that only draws the Tasks button still lacks the Tasks column), or its block is
hidden — declared hidden in the layout file, or hidden by a saved click (`herdr-app do layout.show '{"id":"tasks"}'`
shows it again). A
clone of the layout (`layout.clone`) draws the same panes, so the window's layout *name* is never the answer — the
blocks it shows are. The install leaves the window where it is.

`herdr-app check <mod>` is Herdr's own binary and cannot see the window, so `node install.mjs --check` runs it for every
installed mod — the generated `cc-sheet-tabs` too, when the layout references it — and adds the one line it can't: any
mod this layout puts there that isn't on screen, and why. `herdr-app status` still says which layout is shown and lists
any mod the app couldn't load.

On Windows and Linux Herdr draws the window's buttons at the end of its tab bar, `sheet-tabs`. So that Tasks comes
before them, the installer makes `mods/cc-sheet-tabs`, a copy of that Herdr's `sheet-tabs` without the buttons, puts
it in the layout and has the Tasks button draw them after itself. Run `node install.mjs` again after updating Herdr,
so the copy follows its tab bar; if `sheet-tabs` has changed too much to copy, Tasks stays after the buttons. The layout starts with the choices
you made for Herdr's own layout in Settings > Look.

Herdr starts Cursor as `agent`, a name the `grok-build` cask also installs for Grok. Where `agent` is Grok, the
installer points Cursor at `cursor-agent` in `~/.config/herdr-app/programs.json`, so Cursor is offered only when it
is installed, in Start and in Herdr's own new-tab menu (where it then shows as not installed). An entry you wrote
for Cursor yourself is left alone, and `--uninstall` removes the installer's.

The new-tab menu (⌘⇧T, Alt+Shift+T on Windows and Linux, or `herdr-app do mod.open --name cc-new-menu`) lists the
apps in `mods/cc-new-menu/apps.js` — FZF Agent (`a`), Neovim (`e`), Lazygit (`g`) and Yazi (`y`) — then Bots (`b`) when
`hc-bot` is installed on the space's host, then the agents installed on that host (`1`–`9`), then the plannotator entries
below, then New space (`n`), New worktree (`w`) and Open worktree (`o`).
Enter opens a plain terminal. Change a letter in `apps.js` and run `node install.mjs` again; a letter needs to be
left alone by the other apps and the menu's own keys.

Bots (`b`) opens the bot picker (`mods/cc-bots`, also in the command palette as **Bots: go to or start a bot** and
`herdr-app do mod.open --name cc-bots`). It combines the bots of this computer and every connected machine into one
list, each row showing the bot's name, state and machine, with a fuzzy search box, ↑ ↓ (or ctrl+j and ctrl+k) and
Enter; Esc leaves. The search box finds any part of a bot's name, machine, state, command or error, its characters in
order and its words in any field, with the best match first, as Go to… does. Selecting a running bot focuses its tab;
selecting a stopped one, or one whose cached tab is gone, runs `hc-bot start` on its machine and focuses the tab when it
is ready. Each remote machine's `hc-bot list --json` answer is cached in the
picker's localStorage for a minute, so reopening the picker does not ask remote machines again until the cache is
stale; this computer is asked each time, and starting a bot updates its cached row. A machine without `hc-bot`
contributes no bots; a machine whose list failed keeps its last rows and shows the error under the list. A failed
start closes the picker and shows a notification with hc-bot's first line of output. The selection stays on the same
bot while a machine's answer reorders the rows.

Three entries in `mods/cc-new-menu/plannotator.js` — Review (`r`), Open (`f`) and Last (`l`), each with the same
glyph, Lucide's `message-square-text` in `mods/cc-new-menu/icons/plannotator.svg` — run
`plannotator-tui hc review --pick`, `hc open` and `hc last`, each with `--terminal <id>`, where the id is the terminal
that was active when the menu opened: the review lands in the terminal you were reading, not in the tab the menu
starts. That terminal is the one Herdr's focus names, a `terminal.show` replacement included, so a terminal block
focused on the layout counts and a whole tab of terminals is never guessed at. The id is written into the command as
the menu opens, not left as `${HC_TERMINAL_ID}`, which in that new tab would be the new tab's own; a pane of another
machine's space names its terminal bare on that machine, so the qualifier goes, while a terminal of any other machine
— an id of this computer read while a remote space is active — leaves the three entries out, since that machine may
know the same id as another agent's terminal. They stay out too when nothing has the focus, since a command run
without `--terminal` would fall back to the id of the tab it starts in. The tab also drops `HC_TERMINAL_ID` from its
environment, so the review is no child of it:
hc keeps a background terminal alive only as long as the terminal it was started from. The entries are there wherever
`plannotator-tui` is, without asking first: a `plannotator-tui` the host hasn't got, or one that fails as it starts,
is named in Herdr's own "Terminal failed to start" notice with the line it printed.

A review of a terminal on another machine runs on that machine, and cannot be put on screen from there: the
`herdr-app` it asks with `terminal.peek` is that machine's, which has no window, so it refuses and the review is left a
terminal with no pane. Herdr shows a terminal whose core carries the `herdr.space` label, as a tab of that space, so
the launcher labels the review with the space the menu was opened from once `plannotator-tui` returns having started
it — and only then, since a name alone could be any other terminal's — and the menu waits the half second that takes,
finds the review terminal by that name (`annotate-<terminal>`, `plannotator-tui`'s own for it, taken from the target it
reviews) and by the program it runs, and brings the tab Herdr gave it forward. The review is a tab of its own in the
space you were in, full width, the way a review wants it, and it goes when you close it. The labelling is the
launcher's, on that machine, so a menu that stops waiting (Escape, a machine slower than the wait) leaves the review
in a tab of the space all the same. On this computer none of that happens: `plannotator-tui` puts its review over the
tab with `terminal.peek` as before, and the menu closes at once.

The installer gives every app an entry in `~/.config/herdr-app/programs.json`, so Herdr's own new-tab menu lists
it too. Which apps a menu offers is decided per host: Herdr checks each machine's own shell (PowerShell on
Windows, the login shell on Unix), so a remote space's menu shows what that machine has installed. The installer
remembers what it wrote in `command-center-programs.json`: a later install updates those entries and `--uninstall`
takes them back, while an entry you wrote yourself is left alone. Our menu starts an app so quitting it closes its
tab (`exec` on Unix; on Windows, PowerShell runs it and exits after); Herdr's own menu runs it in your shell,
which stays open. The icons of the apps Herdr doesn't know are Lucide glyphs in `mods/cc-new-menu/icons/`.

The layout uses `catppuccin-latte` in light mode and Herdr's `graphite` in dark mode. Themes are terminal palettes
(`themes/<name>.json`), installed into `themes/` next to your own. One you edited is kept as
`<name>.json.before-command-center` when the installer replaces it, and `--uninstall` only deletes theme files
still byte-for-byte the ones it copied.

When something in a mod fails, it is said: a click that throws or a background task that rejects shows Herdr's
notification (`Command Center: a click failed`, `Command Center: a background task failed`) and writes the message and
the stack to that mod's log in the app home — `cc-errors-cc-tasks.log`, `cc-errors-cc-sync.log`, `cc-errors-cc-start.log`,
`cc-errors-cc-new-menu.log`, `cc-errors-cc-picker.log`, `cc-errors-cc-bots.log` and `cc-errors-cc-folders.log`
(`~/.config/herdr-app` by default; `HERDR_APP_HOME` moves them with the rest). Each mod has a log of its own, so seven failing at once cannot contend for
one file, and a
notification says when its line could not be recorded. The same failure from the same place is written at most once a
minute, and one place says a failure on screen at most once a minute whatever its message, so a loop cannot flood the
window. Each log keeps its last 128 KiB: a failure too large for the room loses the tail of its stack, never the
line that says what failed.

## Go to (⌘P, Ctrl+Shift+K on Windows and Linux)

Herdr's own Go to… switcher, with a search box that is fuzzy. Type any part of a tab's name, its folder, its branch, its
PR number, its space, its machine or its agents, in any order and without finishing a word: `bofc` finds `sc-15226-backoffice`, and
`herdr fz` the fuzzy-picker tab in herdr-plugins. The characters have to come in order, anywhere; one at the start of a
word scores above one inside it, a run of them above the same characters spread out, and the row that scores highest is
the one Enter takes. A row says beside it what it matched when that isn't the tab's own name, so a hit on a folder or a
branch is not a mystery. The scoring is `mods/cc-picker/fuzzy.js` (its tests are `test/picker.test.mjs`), `rows.js`
makes the rows and `history.js` remembers the searches (its tests are `test/picker-history.test.mjs`), all of them plain
JavaScript the tests run without a window.

Everything ⌘P does today is still there and still works: a row per tab under the name of its space (with the space's
avatar, in the colour the Herdr mods give it), spaces with an agent that needs you first, then those with one that has
finished, then the other busy ones, quiet spaces (no agent running) folded under
`earlier: 3 quiet spaces ▾`, each tab's status (a spinner while an agent works, "needs you", "finished"), who is in it
and how many agents work under them, then `new tab`, `new space` and `new space on <machine>` for each connected machine.
A space on another computer says which one in its heading (`platform on d7l`), and while searching its rows carry the
machine too. The fixed line under the search box shows the selected tab's space and terminal ID. Click the ID or
press Ctrl+Y to copy it without leaving the picker. Remote IDs include the machine (`d7l/t42`). For a split tab,
the picker uses the focused terminal, or the first terminal if none has focus.
The picker opens with the tab you are in selected, and its space is listed even when it is quiet. The list itself opens at
the top, so the spaces that need you are in view even when the selected tab is further down (the fixed line names it);
the first ↑ or ↓ scrolls to the selection. The order of the spaces is taken as
the picker opens, so an agent that finishes meanwhile doesn't move the rows.
The first nine tabs of this list are numbered. Type just that digit and the list stays whole with that tab selected, so
`3` Enter goes to tab 3. Anything longer is a search, as is a digit no tab has; search results have no numbers.
↑ ↓ and Ctrl+J/Ctrl+K move, Enter goes to the tab, Ctrl+P/Ctrl+N walk the searches, `earlier` unfolds, Esc leaves, and
the wheel scrolls. Ctrl+D asks before closing only the selected terminal, not its sibling splits. The confirmation
offers three unchecked options: delete the linked worktree, delete the local branch, and delete its tracked remote
branch. Move between available options with ↑/↓ or Tab/Shift+Tab and toggle with Space, or press 1, 2, or 3 directly.
Enter confirms and submits in one step, just like **Close terminal**. Esc returns to the picker without closing
anything. Cleanup runs after the terminal closes, in the order shown. Git can refuse to
remove a dirty worktree or delete a branch that is still checked out or unmerged.

A row is drawn in fixed columns — the status mark, the name, the status word, the space/path and who is in the tab —
and only the name is flexible (`rowColumns` in `mods/cc-picker/rows.js`). The widths are what make every row's columns
start at one x: a column never sizes itself by its own text, so a long name is cut with an ellipsis at the column's
edge and nothing is ever drawn over the column beside it. While a query is in, the space/path column says where the row
is, and what it was found by when that is not on the row: a folder or a branch is on no other column, while an agent's
name is already under who. The space is a cell of its own in front of the match (`frontend › main`),
so two tabs called `1` that both matched the branch `main` in different spaces still read differently — ranked
results have no headings above them — and a path that begins with its own space's name keeps only the part that adds
something (`gradual-platform › sc-14758-…`; when that part is the tab's own name, the column says the space alone).
When the query's terminal results include a space on another computer, a machine cell of its own sits between the
space and the match, on every row's `where` (`platform` · `d7l` · `sc-15226-backoffice`, the machine's full name on
hover), whether or not the query matched the machine, so a long space name cannot eat the machine name and two
machines' spaces of one name still differ. A query that finds only local tabs keeps the local columns, with no empty
machine cell reserved because a remote tab exists elsewhere. The selected terminal's full place is on the fixed line
above the list, so keyboard selection does not depend on reading a truncated cell. Each cell has its own width, and
the `›` sits inside the match cell's width along with its text, so neither a long space name nor a long match can
overrun the column. The grouped list has no space/path column, since the space is on the heading above its rows, and
that heading says `on <machine>` for a remote space;
a space's name and the `earlier` row's chevron sit in those same columns, over the names of the tabs under them.

At the 640 px popup of `mod.json` the columns are 12 + 196 + 60 + 156 (88 for the space and 64 for the match, 4 px
between them) + 112 px, with 10 px between the columns. When the ranked results include a remote space, the machine cell adds 56 px
and 4 px between the cells: 12 + 196 + 60 + 188 (60 for the space, 56 for the machine and 64 for the match) + 80 px.
The space gives up 28 px and who gives up 32 px for it, so the name keeps its 196 px and the breakpoints below stay at
the same popup widths. A popup too narrow to keep the name's 160 px does not squeeze the name: cells go instead, the
match first (below a 604 px popup, 36 px narrower than `mod.json`'s, where the name then gets 227 px and the space
stays — it is what tells two rows apart), then who is in the tab (below 536 px, name 281 px, or 249 px with the
machine cell), and the whole space/path column last (below 414 px, name 257 px; below 446 px when the machine cell is
present, name 289 px), leaving the name and the status word. The width is read from the list itself, so a narrower
overlay sorts itself out, and nothing is dropped at the 640 px popup.

The leading column is the tab's status, not a selection circle (the selection is the row's band): the spinner while an
agent works, a hollow circle while the tab is idle, a filled one when it needs you or is finished, and nothing at all
when the tab has no status — an empty column, which keeps the text of every row at the same x either way. Row heights
come from one table too (`HEIGHT`, `boxOf`), so the strip the list scrolls over and the rows drawn on it are the same
numbers; the room the `earlier` row and `new tab` keep above themselves is part of their height.

Ctrl+J moves the selection down and Ctrl+K moves it up, as vim's `j` and `k` do, beside ↑ ↓. They are not a second
handler: `rows.js` has one step — `selectionStep` says which way a key goes, `moveSelection` takes the step — and the
arrows and the two letters go through it, so they cannot disagree. Both wrap at the ends, as Herdr's picker's arrows do:
down from the last row is the first, up from the first is the last. Both step the same one list of selectable rows, so
the folded `earlier` row and `new tab`, `new space`, `new space on <machine>` are reached by any of the four keys. And
whichever moved the selection, the render scrolls it into view the way the wheel's does, so the wheel, the arrows and the
letters never disagree about where you are.

They work while the box has the keyboard, which is where your fingers are: they are the picker's own key handler's, the
one that already takes Esc, Ctrl+D and Ctrl+P/Ctrl+N from the box under it. Neither key does anything else here: Herdr's
keymap binds neither, this mod binds neither, and neither
does the box in Herdr 0.1.21 (`gpui-base` 0.11), which binds neither ctrl+j nor ctrl+k and skips every ctrl key before
its own text path. Should a Herdr update bring one, the box would take ctrl+k before the picker saw it: GPUI runs a bound
action first and the key stops at the box unless that action hands it on, which kill-to-end-of-line (Ctrl+K in readline,
and in later `gpui-base`) does not do — so the query would lose its tail instead of the selection moving up. Enter is the
box's submit and still goes to the tab, a plain `j` or `k` is still typed, and ctrl with shift or alt is nobody's step.

Ctrl+P and Ctrl+N step through the last ten searches, newest first: ctrl+p shows the newest and then one older each
time, stopping at the oldest rather than wrapping round, and ctrl+n walks the same list back and, past the newest, puts
back what was typed before the first ctrl+p. A search is kept when it ran — Enter or a click chose a row — and not when
the picker was left with Esc, so a typo abandoned on the way out takes no slot. One search typed twice is one entry,
moved to the front in the spelling just typed (matching ignores case anyway), an older duplicate moves up rather than
taking a second slot, and the eleventh drops the oldest. A recalled query is put back in the box and the list is redrawn
at once, so it can be edited and run again; an edit to a recalled query is not recorded, and stepping away from it loses
the edit. A recall moves the query and nothing else: the selected row stays selected while the recalled list still lists
it — where it now ranks, with the list scrolled no further than showing it takes — and a row the recalled query filters
out leaves the first row, the best match, as typing does. So ctrl+p and ctrl+n only ever move the query, and the
selection is the arrows' and ctrl+j/ctrl+k's alone. With no history yet both keys do nothing. The ten live in the mod's
own localStorage (`data/cc-picker/` in the app home), so they are still there after a restart; a second window of the same
app home reads them as they were when it started. Neither key is bound by Herdr or by the box, so nothing else answers to
them while the picker is open.

Tab is deliberately not a key here. Peeking the selected tab's terminal before going to it would mean Herdr's own
`terminal.peek` drawn over the picker, and that peek takes the keyboard from the picker: a Return pressed as it opens
reaches the program in a terminal the person only meant to look at, and Esc then closes the peek instead of leaving
(a mod cannot bind Esc there, and cannot name that overlay to close it alone). A read-only preview drawn inside the
popup has none of those faults, but it is a screen of text rather than the terminal, and a peek of that kind is not what
this picker is for. So Tab stays unbound in the search: type, ↑ ↓ (or Ctrl+J/Ctrl+K), Enter to go, Ctrl+D to ask to
close the selected terminal, Ctrl+P/Ctrl+N for the last searches, Esc to leave.

A mod can't bind a key, so `node install.mjs` writes it into `~/.config/herdr-app/keys.json`: `cmd-p` opens
`mod.open:cc-picker` on macOS and `ctrl-shift-k` on Windows and Linux (there `cmd-p` is the Windows key's, which Windows
keeps for its projection switcher, and Ctrl+P is every shell's history). On both platforms that is Herdr's own picker's
key, so Herdr's picker moves to `cmd-alt-p` (⌘⌥P) on macOS or `alt-shift-p` (Alt+Shift+P) on Windows and Linux first,
and stays where it is when that fallback is taken or shadowed, so you are never left without a switcher. A key bound to
something of your own is left alone and the install says so; the picker is then still a
`herdr-app do mod.open --name cc-picker` away, or one line in the `global` section of `keys.json`:
`"cmd-p": "mod.open:cc-picker"` (`"ctrl-shift-k": "mod.open:cc-picker"` on Windows and Linux). To go back to Herdr's
picker, `node install.mjs --uninstall` gives the key back to Herdr's picker and takes the fallback away; putting
`"cmd-p": "mod.open:picker"` in `keys.json` (`"ctrl-shift-k": "mod.open:picker"` on Windows and Linux) does the same by
hand.

## Open folder (⌘⇧G, Alt+Shift+G on Windows and Linux)

A folder picker for the machine the focused terminal is on (`mods/cc-folders`; also in the command palette as
**Folders: go to or open a folder** and `herdr-app do mod.open --name cc-folders`). It opens on the current folder
followed by a text box: type any part of a subfolder's name to narrow the list under it, fuzzy like Go to… — its
characters in order, anywhere in the name, without finishing a word, with an exact or starting name first, and the
best match on Enter — ↑ ↓ to choose, Enter to go into the chosen subfolder, and Ctrl+Enter to open it directly. With
an empty box, ↑ ↓ selects an entry from the list (Enter goes into it and Ctrl+Enter opens it); without a selection,
Enter or Ctrl+Enter opens the current folder. Search several levels with `foo/bar/test`: each component
matches folder names at that level across all matching branches. Remote search waits briefly while you type and shows
matches as they arrive. Click the star or press Ctrl+B to bookmark or unbookmark the selected folder (the current
folder when the box is empty). Bookmarks are saved separately for each machine. At the configured starting folder,
starred folders appear at the top of the same scrolling list and are included in searches, even if they live
elsewhere. A bookmarked subfolder is moved to the top, not listed twice. Backspace in an empty box goes up to its
parent folder. Esc leaves. A typed path ending in `/` (such as `src/`, `../other/`,
`/srv/code/` or `~/code/`; `\` on Windows too) goes straight there as soon as that folder exists, without Enter, so a
full path can be typed in one go. Typing `~/`, `/` or `X:` as the whole box goes there at once:
`~/` to that machine's home, `/` to the filesystem root on Linux and macOS, and `X:` to a drive root on Windows when
that drive is a readable disk. `<machine>:` switches to another machine Herdr or herdr-core knows (`hc machine ls`)
and can reach on Enter, starting afresh there, so a folder query that starts with that prefix can still be typed. There
is no shortcut back to this computer; reopen the picker from a terminal here to come back. On Windows a readable drive
wins over a machine whose name is the same single letter; when the drive isn't readable, Enter still switches to that
machine.

The picker starts at `$HOME/codebase` on that machine, configurable with `folders.start` in `command-center.json`
(below); a machine with its own `command-center.json` uses that file's when the picker is opened on it, while switching
to another machine with `<machine>:` uses this computer's `folders.start`, resolved on the target. `~` and `$HOME` mean
that machine's home, and a relative path is taken from it. The configured path is resolved on that machine (including
symlinks and `..`) before it is listed, focused or opened; a missing folder keeps its error while Backspace walks back
up it. When switching to another machine, an absolute path written for another platform (such as a Windows drive
path used on a Linux machine) shows a folder error rather than being read relative to the lister's working folder.
Opening a folder selects the first tab of an existing space if a terminal there is currently in that folder, using
herdr-core's live working directory. A space's saved folder and terminals in later tabs don't count. If no first
tab matches, the picker opens a new shell space on that same machine. That check asks herdr-core about each candidate
terminal, so the picker says **Opening…** until it answers; typing or moving to another folder meanwhile drops the
open. On Windows, folders inside this computer's home are listed by Herdr itself, not by starting a process for each
one. A
key bound to something of your own is left alone and the install says so, so the palette entry and
`herdr-app do mod.open --name cc-folders` always open it too.

## Tasks

| Task | From | An agent belongs to it when |
|---|---|---|
| Linear issue | your open issues (Linear API) | its branch is the issue's branch name, or holds the key as a word (`eng-412-…`) |
| Jira issue | your active sprint (Jira Cloud API) | its branch holds the key as a word (`sc-1234-…`) |
| GitHub issue | open issues assigned to you (`gh`) | its checkout has the issue's repo as a remote and its branch starts with the number (`57-…`, `gh-57-…`) |
| Review | open PRs that ask for your review (`gh`) | its checkout has the PR's repo as a remote and its branch is the PR's |
| Agent | every other agent | one task per tab |

An agent can also be linked to a task by hand, whatever its branch. In a task's details, **Link to task…** in the
Agents heading (or a right click on an agent when there are several) opens a search box over your tasks: type a key
or some of the title, pick one with ↑ ↓ and Enter or a click. "By its branch" undoes the link and "No task" keeps
the agent on its own. In the list, a right click on an agent that has no task offers the same. The link is the
terminal's `cc.task` label, so it lasts as long as the agent does and an agent can set it itself:

```sh
hc label $HC_TERMINAL_ID cc.task=SC-1234   # or fiber#931, or none; cc.task= removes it
```

An agent with no task can get a new ticket instead: **Create ticket…** in its details' Agents heading, or
**Create a ticket…** in its right-click menu. The dialog drafts a title and description from the agent's transcript
(one Haiku run, 10–30 s, Claude Code and pi only), which you can change or have drafted again. Pick Linear and a
team, or Jira with a project and issue type, and press Create: the ticket is made assigned to you, and the agent
is linked to it. Nothing is sent before you press Create. A Jira ticket made this way shows in the sidebar even
outside your sprint, as does any Jira key an agent is linked to by hand.

A task's pull requests are the newest one from each of its agents' branches, in any GitHub repo the checkout has as
a remote (so a fork's PR in its upstream is found), whoever opened it; and for an issue, any of your 50 most recent
PRs from a branch named after it, unless it was closed without merging. A branch on another computer is asked of that
computer's `gh` as well when this one's token can't see its repository. Each shows its number, Draft / Open /
Merged, checks, and review state.

The **Inbox** bar stays at the bottom of both views. Its dot lights up when messages are pending on this computer
or a connected Herdr machine; when the Tasks sidebar is collapsed and at least one message is pending, the same dot
appears at the end of the **Tasks** button in the toolbar. Hover for the breakdown; **Partial** means a machine
couldn't be read or is still
being checked. Machines without `hc-inbox-cli` are skipped. If none has it, the bar stays hidden. After installing
the CLI, reconnect that machine or reload Command Center. Each inbox needs a running server and
`hc-inbox-cli`, 0.8.0 or newer for live counts.

Click the count to open a focused `hc-inbox-tui` dialog on a machine with work (or an available inbox at zero).
**Previous** and **Next** cycle through machines with pending messages and focus the new inbox. Close with **×**
or quit the TUI with `q`.

Counts update as soon as a message arrives, is answered or is linked: each machine keeps one
`hc-inbox-cli count --waiting --wait` open while the window is visible, and is read again when a hidden window
returns. A machine that can't be read keeps its last known count; one whose live count drops is retried after ten
seconds, then after 2, 4, 8, then every 16 minutes. A machine with an older CLI is polled instead: every two seconds
while the inbox dialog is open, otherwise two minutes apart, doubling to sixteen while its count stays the same.
Agent status changes there prompt a check at most every two minutes. An upgraded CLI is noticed at the next
scheduled check.

The sidebar shows one view at a time, picked in its header:

- **Tasks**, the list. Each task is two to four lines: its agent's app icon, or its tracker's mark while no agent is
  on it, then its title (a Jira epic carries its lightning bolt beside it), and at the end of that line the dot of
  where it stands for you: a click turns it into a star of the dot's colour, which keeps the task ahead of the rest of
  its stage, and a click on the star turns it back to the dot (hovering the mark turns it into a star: an outline
  while it is a dot, filled while it is starred); while an agent on it (or, for a parent, on one of its
  children) works and none of them needs you, the spinner shows in place of either, and a click there stars or unstars
  it (so the star shows once that agent stops); then who is on it (and, for agents on another computer,
  that
  computer's name as this Herdr knows it in `hc machine ls`), what needs you ("needs you", "finished"), its
  priority and due date, and its key; with no agent it names its tracker state and project instead, or for a parent
  the stage its children put it in; then, when it has any, its labels on a line of their own; then, for a task with
  a branch or a PR, its branch with what that checkout's git says as a prompt does (`!` for uncommitted files, `↑2` ahead of its
  upstream, `↓1` behind it) and its PRs. The task of the pane you are in is highlighted, and
  the list scrolls to it when you move to another pane. Click a task's key (`SC-1234`, `docs#57`) to open the issue
  or PR in the browser; click the task row to open its details. Alt-click (Option-click on macOS) the row to focus
  its first live agent's terminal without leaving the list, or keep the current terminal if it is one of the task's
  agents. Alt-click does nothing when the row has no live agent. The search box filters by key or text.
  A right click on a task opens a menu: Star (Unstar while it is starred), the stages to move it to (In review,
  Ready and Shipped as they come, for a task in To do too) and Use its own stage for a task one of them holds, Set
  parent, and for an issue or PR, Start and Open in the browser; for an agent on no task, Link to a task and Create a
  ticket.
- **Details**, one task: its labels, where it stands (its stage, priority, due date, PRs and its branch with that
  checkout's git state), then sections you can fold: Agents
  (click one to go to its terminal; **Start work** is here; each in two lines, its app's icon, its name and PR, with
  the dot of how it is doing at the end of the line, then the
  other computer it runs on, if any, its space, branch and git state, and its terminal's id as `hc` takes it from
  here, `t42` or `d9l/t42`, which a click copies), Notes, Summary, Description, Resources and Properties (including
  Jira's custom fields: PRD and Tech Design by default, a URL opening on click, and the notes' path, which a click
  copies as a prompt). The Resources section lists each link
  the Description names and then each item of the list the notes mark for it, each once: a link row with the icon of
  the site it goes to (GitHub, Slack, Linear, Jira, Notion, Figma, Claude, and none for a site without one of its own),
  which a click opens. An item is a row that reads as the item does: its Markdown taken off, its inline code without the
  backticks, an image gone, its lines joined into one. Every link in it opens its own URL on a click, each on its own, and
  the row itself opens nothing; the link's label is in `accent` with a tooltip of where it goes. An item that is a check
  box keeps its box
  — a muted `☐` before one still to get, a `✓` before a ticked one — drawn in the row's icon column, where a link row's
  site icon stands and at the same height as it: one thing fills that column, the check box's mark or the site's icon, so
  a check item, a link row and a plain item all begin at one column, and a check item that also links shows its box or
  tick rather than the icon. The icon is the first link's, a site without one of its own leaving the column empty, and a
  row wraps, so a long item or URL takes the lines it needs, the mark or the icon keeping to the first line. The list is
  the one under an
  `<!-- resources -->` marker, on a line of its own, its case and inner spacing aside; the first marker counts, blank
  lines may stand between it and the list, and anything else there takes nothing. That block
  is shown here instead of in the notes: the marker line and the list both leave the notes. Notes with no marker take
  nothing, and Resources is then only what the Description links to. A link the Description gives no text
  for shows its page's own title once that page has been fetched in the background, the URL until then (or for good,
  when the page has none). It shows
  the task you clicked, and when you move to another pane, that pane's task. Opening a task's details brings its
  first agent's pane forward, unless you are already in a pane of one of its agents; when a task has several
  agents, the one of the pane you are in is marked.

A tab you close doesn't take its agent out of its task. The details keep it, greyed under the agents that still
run, with its name, space and branch and **Resume**; a click starts that agent again in its folder, in a tab of its
space while that is still there or in a space of its own, carrying on the conversation it closed on where its
program can (Claude Code, pi, OpenCode and Grok continue the folder's last session, Codex its last; others start
fresh). The task it was linked to by hand goes with it, and its greyed row goes once the agent is running; one that
doesn't start keeps it for another try. A right click on a greyed row forgets it. What the sidebar saw of an agent
while it ran is kept in the window's own storage for a month, not in the task's files, so every Herdr window keeps
its own. An agent whose task was its own tab goes with that tab.

The **Filter** menu beside the search box narrows the list, one group of checkboxes per filter: **Source** (Linear,
Jira, GitHub — issues, reviews, and agents whose branch has a PR — or No task, for agents with neither an issue nor
a PR), **Priority** (High+, the Urgent and High tickets, or Starred), **Machine** (this computer, or any other
computer its agents run on) and **Agent depth** (All, Roots, or 2 Levels: one choice, hiding child or grandchild
agents from every task while the tasks stay listed; an agent's own task goes only once no agent is left to show). A group takes any number of
its options, and its first row ("Any source" and the like) clears it; ticking one leaves the menu open, so the
options that go together are taken in one go. The button is
filled while it narrows the list and says how many options it takes; **Clear** takes them all off, and empties the
search box with them, so the list comes back to everything they leave. With none set, everything shows, and a source
turned off in settings isn't offered. The groups narrow together, and a family shows together: a parent with the
children that match, a child with the parent that does. The filters are shared state, so the list answers a choice at
once.

The workflow the stages follow: start a task with an agent, review what it did, mark it ready, get it shipped.
In progress, Offline and To do are the sidebar's own; the stages you move a task to by hand are settings' `stages`.

| Stage | A task is there when |
|---|---|
| In progress | one of its agents needs you (marked "needs you", and ahead of the stage's other tasks) or is working |
| In review | its PR is merged, or it has agents and they are idle or have finished: the first of your stages, where a task is without a choice; or you put it there and its agents are gone, for `holdHours` |
| Ready | you put it there |
| Shipped | you put it there |
| Offline | all its agents are on a machine that can't be reached now, and no PR of it is merged (shown only then, before To do) |
| To do | it has no agent and no merged PR (and can still be moved by hand) |

Pick **In review**, **Ready** or **Shipped** under "Move to" in the details, or in the right-click menu, on any
task that isn't In progress or Offline; a task in To do has them too, so one that fell out of a stage can be put back.
Every stage but the first holds until one of the task's agents works again: the task is then In progress, and when
the agent stops it is back In review, since there is something new to review. A task with no agent left — its
agents' tabs are closed, or it never had one — keeps the stage you put it in, In review included, for settings'
`holdHours` (24 hours), and after that stands where it would without a choice: To do, or In review when its PR is
merged. That is how a ticket nobody is working on leaves Ready on its own; **Use its own stage**, beside the stages
in the menu and under "Move to", takes the choice off at once and in every app this one is connected to.
A merged PR puts a task whose agents aren't working in the first of your stages, or in the one you moved it to, so it
can be reviewed and moved on when its agent's tab is gone; an open or closed PR moves nothing by itself, and a merged
one moves nothing while an agent works.

A stage lists starred tasks first. **To do** puts the tasks that are due today or overdue before the rest, then goes
by priority; the other stages put the tasks that need you first, then the ones whose agents moved most recently, and
fall back to priority and the sooner due date. Within a family, a starred child comes before its siblings; it stays
under its parent either way.

`stages` is a list, in the order the stages follow, of `{ "id", "name", "color" }`:

```json
"stages": [
  { "id": "review", "name": "In review", "color": "accent" },
  { "id": "ready", "name": "Ready", "color": "ansi2" },
  { "id": "shipped", "name": "Shipped", "color": "ansi5" }
]
```

The first one is where a task is without a choice: its agents have stopped, or one of them worked since you moved
it. Any task whose stage you later take away comes back there too, so there is always one. `color` is any theme tone
(`accent`, `working`, `done`, `blocked`, `dim`, `muted`, `foreground`, or `ansi0`…`ansi15`) and is the dot of its list
heading and of its row in the menus; a name with no colour is `dim`. Add a stage, rename one, take one out: the list,
the right-click menu and "Move to" follow as soon as the file is saved, and every Herdr app uses its own file's
stages. A task keeps its stage by `id`, so to rename a stage keep its id and change its name; a stage whose id is gone
from the list takes its tasks to the first stage. (In progress, Offline, To do and `auto`, the id a cleared choice is
kept under, are the sidebar's own: an entry with one of their ids is ignored, and a file with no `stages`, or nothing
usable in it, uses the three above.)

A task's parent is the one its tracker gives it, when that one is in the list too: Linear's parent issue, or Jira's
epic, which is read along with the tickets (a Sub-task takes its Story's epic; its Story is not a parent), so a Jira
ticket that has an epic always shows it. Otherwise it is the one you set: **Set parent…** in its details or in its
right-click menu opens the same search box over your tasks. For two issues of one tracker the choice is set there as
well, so the tracker stays the record: Linear takes any issue as a parent, Jira only one a level up, and a choice Jira
can't hold (a Story under a Story, or a Sub-task under an Epic, say) is kept in the sidebar only. A ticket its epic
already holds shows that epic, whatever you choose. "No parent" clears the tracker's too. There are two levels at
most, so a task with children can't have a parent and a child can't be one. Children are listed under their parent,
indented, and stand in the stage it is in; each child's dot still shows its own state, from its own agents: working,
needs you, to do. A child whose agents have stopped shows its parent's In review, Ready or Shipped. The parent's stage
comes from the agents of the whole family, its own and its children's; with no agent of its own it follows where its
children stand, so it is In review when one of them is (a merged PR counts) and To do only when they all are. A stage
you move a task to is set on the parent. A task you give another parent carries the stage its family stood in over
to it, once the list shows it there, when its new parent has no children and no choice of its own; a parent whose last
child moves away, with no agent of its own, drops its choice: To do, or In review when its PR is merged. An epic with no
children left, such as one whose children you moved under
another parent, is not listed unless an agent is on it. A line runs from a parent's row down to each child. The count
at the end of a parent's row says how many
children it has, with a chevron that shows whether they are folded. Click the count to fold and unfold them. A
parent's details list them under Subtasks, and a child's details name its parent.

A task its tracker calls done (or cancelled) is not listed, nor are the agents on its branch; the same goes for a
task whose key is in settings' `ignore`. An agent whose terminal has a label settings' `ignoreLabels` names
(`hc-bot` by default, whatever its value: `hc label $HC_TERMINAL_ID hc-bot=triage`) is not listed at all. `ignoreSpaces`
also hides live and closed agents from spaces with those exact names, without hiding their tracker tasks. An agent that
is a task of its own goes when its tab is closed. To do is shown last, under the work that is under way.

The **Tasks** button at the end of the tab row (or ⌘⌥T, ⌘⌃T; Ctrl+Alt+T on Windows and Linux) brings the list up when
the sidebar is hidden or shows a task's details, and hides the sidebar when the list shows; the palette's entry for
it does the same. The
expand button in its header fills the terminal area with the sidebar, and the same button gives the terminals back;
hiding the sidebar while zoomed (the Tasks button, ⌘⌥T or ⌘⌃T) does too. Alt-clicking a task row in the list or clicking
an agent row in Details leaves the zoom to show the agent's terminal.
The header's ↻ checks Linear, Jira and GitHub now and syncs stages and parents with the other Herdr apps, and the
gear opens the settings file in a tab on this computer. The palette has "Tasks:
zoom", "Tasks: show the list or hide the sidebar", "Tasks: refresh", "Tasks: settings" and "Tasks: standup" (see Standup).

### Between hosts

With Herdr on two computers, one reaching the other's spaces through `hc machine add`, most of a task already
follows you: an agent's link to a task is a label on its terminal, kept by the machine it runs on, and a task's PRs
come from the branches checked out in its agents' folders, wherever they are. What you choose by hand in the sidebar,
the stage a task is in and its parent, is kept the same in every Herdr app, with nothing to set up: there is no hub, and
each app syncs with every computer in its `hc machine ls` that can be reached.

Each app keeps what it knows in its own `command-center-state.json`, in its app home (`~/.config/herdr-app`, or
`HERDR_APP_HOME`), which only it writes. Every so often (see below), and when you click the Tasks header's ↻, it
reads that file on each computer it is connected to, and what other apps have put in its own `command-center-peers/`; merges
all of it with its own choices; and puts the result in each of those computers' `command-center-peers/<its host>.json`. So a link one way is enough: a Windows
laptop that added a Mac with `hc machine add` reads the Mac's file and writes into the Mac's folder, and the Mac,
which never added the laptop, still gets its choices. Two computers that can't reach each other stay the same
through a third running Herdr that both can reach. Every file has one writer, so two apps never write over each other.

Each task's stage and parent go by the last choice made, on whichever computer, so the computers' clocks should be
roughly right; a time later than the reader's own clock counts as now. The first stage and "No parent" are choices
too, so they win over an older later stage or parent. A star is not synced: it lives in the app's own shared state
(`cc.starred`), so every window of that Herdr app shows it and another computer doesn't. A stage's id is kept, not
its name, so a stage another computer has and this
one doesn't shows here in this one's first stage (and is back where it was once this computer's `stages` has it). A
computer that can't be reached is skipped, says so once, and is merged
with when it is back. Another app's file that doesn't parse is left out until it does. `"sync": { "enabled": false }`
in `command-center.json` turns it off on that computer. A round that brought something new (a choice from another
computer, or one made here to pass on) is followed by another a minute later; each round in a row that failed or
brought nothing new doubles the wait, up to `everyMin`: 1, 2, 4, 8, then every 15 minutes.

Only Linear, Jira and GitHub tasks are synced. An agent on no task is a tab of that computer, so its stage stays
there; an issue whose parent is such a task has that parent there and none on the other computers. Notes and
summaries stay in the repo they were written in; the `ignore` list, tokens and what was fetched stay in each
computer's own settings and state. The files never shrink: a choice for a task that has since gone stays in them.

## Start

**Start work** in a task's details (or **Start another** when it has agents) asks for:

- the host, when Herdr reaches more than one computer (`hc machine ls`): this one, or another, where the agent then
  runs. It starts on the host of the space you are in, else the one you last started on;
- the repo there (the repos open in Herdr, then every repo under `repoRoots`; a GitHub task suggests its own), and a
  new worktree or a new tab in the repo. A filter above the list narrows it, and the highlighted row is the repo Next
  carries on: the one you picked while the filter keeps it, else the task's suggestion while it is shown, else the
  first shown. So the selection follows the filter, and clearing it gives you your own pick back. A filter that leaves
  no repo leaves nothing selected, and Next says so (clear the filter, or pick another host) instead of going on; a
  host with no repo yet leaves the same, and Next says to wait for the scan. Next carries the highlighted row to the
  second step as the repo the work starts in (its machine and root, looked up in that machine's own repos and for a
  machine the dialog still offers), so neither a scan that lists other repos in between nor another machine becoming
  ready moves it: if that repo or its machine is gone, the second step says so, Start is disabled and a Start press
  says to go Back, and Back keeps your pick and the filter;
- the agent: any agent Herdr knows is installed on that host, or a shell — not the new-tab menu's apps, which the
  installer gives `programs.json` entries too, and not a program retired from the menus, so an installed tuicr is absent
  however `programs.json` still lists it. A host that answered with agents, the last of which that retirement took away,
  offers the shell alone rather than starting Claude Code on a machine that says it hasn't got it; one that had none of
  its own before — no answer, nothing installed, only the new-tab menu's apps — keeps this computer's list as before
  (`mods/cc-start/agents.js`);
- the model: typed, or one of the models listed for that agent in settings' `models` (Claude Code's `fable`,
  `opus`, `sonnet`, `haiku` unless you change them). It is passed as `--model`; empty means the agent's default.
  The last one is remembered per agent. For Claude Code and pi, type `:high` to use the agent's default model at
  high effort, or append the level to a model, as in `openai-codex/gpt-6.2-sol:high` for pi. Supported suffixes are
  `:low`, `:medium`, `:high`, `:xhigh` and `:max`. Effort applies only to this launch; omit the suffix to keep the
  agent's own effort setting. OpenCode takes a model only in its minimal interface, so with a model it starts as
  `opencode mini --model …`;
- for Claude Code, no mode to choose: it always starts in Auto mode (`--permission-mode auto`), as the agents with
  no mode control at all do. A job queued while the dialog still had its mode control starts in Auto mode too, whatever
  its `mode` says;
- the first message itself, in Linear's own prompt format: `Work on Linear issue SOL-8: <url>`, then what to do at the
  end, then the issue's title, description and comments in tags — last, so the ticket is the message's final paragraph.
  No branch: the worktree's branch is made before the agent starts. `cc-sync` reads the issue when the box appears, so
  keep it as it is, edit it, or keep its first paragraph and write your own;
- two pills beside the box's heading, both on every time the dialog opens and shown while the box is empty or once the
  issue is read: **PR**, the PR the message asks for (`When done, open a PR titled "SOL-8: …" and stop.`, `that closes
  #57` for a GitHub issue), for work that has another delivery, and **Ticket**, the ticket in tags (the line on where
  it was read from, then the title, description and comments). They still count when the box is empty or still being
  read, since `cc-sync` writes the message then. An `ai.prompt` writer's prose has no ticket to drop, so that message has
  the PR pill only;
- a Linear or Jira issue that isn't started yet (Triage, Backlog or To do; one In Review or already In Progress stays
  where it is) moves to In Progress when the work starts;

The dialog closes at once. In the background, `cc-sync` makes the worktree on that host, where Herdr's own New
worktree puts them (`<worktrees.directory>/<repo>/<branch>`, default `~/.herdr/worktrees`; a branch that already has a
checkout opens that one), and opens a space there without taking the keyboard; its terminal runs the setup command
and then the agent with the message as you left it (one you emptied has `cc-sync` read the issue when it starts). A
toast says when it is ready; click it to go there. A review gets a worktree on the PR's branch (fetched
from `refs/pull/<number>/head`, fast-forward only, so a local branch of that name with commits of its own is opened as
it is) and a first message asking for a review. A shell gets the prompt on the clipboard.

Every worktree is on the task's branch: a review on the PR's, a Linear issue on the branch name Linear gives it, and
the rest on `<key>-<title>`, the issue's key and then its title: without punctuation, without the articles and
conjunctions it reads the same without (`for` and `on` stay, since a name can mean one), and cut at a word boundary
to 48 characters of the title (`sc-1120-add-user-export`). The name is a field in step 1, so you can edit it before
you go on, and a name git won't take is shown under the field rather than sent; an emptied field goes back to the
name the item and settings make. A review has no branch field: its branch is the PR's, and that one is what its
worktree checks out.

A fast agent writes the name from the title as the dialog opens (`ai.branch`, Claude Code with Haiku by default), and
the field shows it while you read the rest of the step. Only a name Start derives is written: a Linear issue's own
branch name (its team's template, `ian/sol-8-switch`) and a review's PR branch are the item's, so they stay and no
agent is asked for one. Otherwise the answer goes in only while the field still holds the name it was given, so a name
you type is never overwritten, and going on to step 2 — or the first change to the field — drops the request, so an
answer nobody waits for is never paid for. The field shows **Generating…**, **Done**, or **Failed** beside the name
when a generation is attempted. If it fails, times out, or gives a name Git won't take or that doesn't match the
task, the derived name stays.

The key is in lower case, unless settings' `branch` keeps it as the tracker writes it. That is per ticket prefix, so
one project can keep `SC-1120` while the next stays `sol-8`:

```json
{ "branch": { "lowercase": true, "overrides": { "SC": { "lowercase": false } } } }
```

A prefix matches in any case (`"sc"` is the same rule as `"SC"`), `false` is shorthand for `{ "lowercase": false }`,
and only the key is ever kept: a title's capitals go either way, since the key is what a repo's rule for branch names
names. A key is kept as the tracker writes it — `SC-1120` in capitals, never forced — and in a Linear issue's own
branch name too (`ian/sc-1120-fix` becomes `ian/SC-1120-fix`).

Herdr's own start (the + menu, New worktree) picks an agent but has no model or first message, which is why this
dialog exists.

### Worktree setup

A new worktree is set up with `worktree.setup` from the settings, run with `sh` in the worktree, with the repo's
main checkout in `$ROOT_WORKTREE_PATH`; on another computer, that computer's own `command-center.json` says how (its
`worktree.setup`, or this one's when it has no file of its own; one that can't be read stops the job rather than run
the wrong command there). The default is:

```sh
git-wta --setup "$ROOT_WORKTREE_PATH" .
```

Start runs it in the new terminal ahead of the agent, so you see its output; if it fails, the agent isn't started
and the shell stays with the error. The new-tab menu's New worktree (and its `w` key) runs it too: the space Herdr's
worktree dialog opens gets it as its first tab's command, so its output is on screen and a shell is there when it is
done. New worktrees from Herdr's own menus (the sidebar's space menu, the + menu) get nothing: that dialog has no
command of ours to run. `"setup": ""` turns it off.

## Notes and summary

They are in a task's details, in the Notes and Summary sections. A task has them when it has an agent in a git
repo: on this computer, else on another one that can be reached, where they then live. They live
in the repo, in `.agents/tasks/` (added to
`.git/info/exclude`): `<ISSUE>.md` for a Linear or Jira issue (also once the issue is finished and no longer
listed, as long as the branch carries its key), `<owner>-<repo>-<number>.md` for a GitHub issue or review
(`alice/api#1` is `alice-api-1.md`, so two owners' same-named repositories keep their notes apart; a name the owner
and a dash in the repository can still make the same, `alice/foo-bar#1` and `alice-foo/bar#1`, is a known limit: those
two tasks reach one filename, and there one task's notes can end up marked as the other's, and an Upload from one can
append the other's text into its own Linear document — inside the risk taken when the owner-qualified names were chosen
with that overlap; two agents of the same task always see the same notes, and their Uploads do not append the same text
twice), else
`<space>-<terminal>.md`, the agent's terminal id and no machine (`api-t42.md`): `hc` never hands
an id to a second terminal, so a renamed tab, or one closed and opened again, can neither take its notes nor pick up
another agent's, and the same file read from another computer names the terminal the same. The file keeps the machine
out of its name: it is in one machine's checkout, and a file made before is still found by the terminal that made it;
the document's title, which the machines share, is where the machine goes (below). A file an older GitHub naming rule
made (`api-1.md` for both owners, which can be exactly a new owner-qualified name) is left where it is: its generated
title line says whose it is, so one naming another task is not shown, uploaded, opened by **Open notes**, summarized,
or copied as the notes reference the Properties row gives (the row waits for the file's read, and the copy checks the
file again), one naming this task is its own (shown from disk at once), and one that says neither cannot be told from
another task's, so it is not used. A resumed agent is a new
terminal, so it starts with notes of its own: while its file is not there, Open notes offers the other note files of
its space, the one written last first, and the one you pick is renamed for this terminal, its title with it. A file
another agent of that space is still working in is not offered. A space's notes from before this are one file,
`<space>.md`, with a `## <terminal>` section per terminal: the section of the terminal that asks is its notes, carried
into its new file without a question, and the other sections stay there as they are, for the terminals they name; they
are not offered, since a resumed agent's new terminal has none of its own. Until that file is made, the Notes section
and Summarize read the section, so its notes are there without the editor being opened. The Notes section shows
the file's Markdown, and Description the issue's, as rich text: headings, lists, checkboxes, code and links. The list
under an `<!-- resources -->` marker is not shown there: it is the task's Resources, each item a row, beside the links
the Description names, with the icon of its site (GitHub, Slack, Linear, Jira, Notion, Figma, Claude, and none for a
site without one of its own).
An item's row reads as the item does, so a link in it reads as the link's label rather than its Markdown, and each
link opens its own URL on a click of its own; the row is no target itself, so nothing opens that was not pointed at.
The marker line and the list both leave the notes, so what is left reads as if the block was never written. Notes that
mark nothing take nothing: their lists stay in the notes, and Resources holds only the Description's links. A link
given no text of its own shows the page's title, fetched in the background once.

With `notes.documents` on, the notes are Linear documents, cached in the local file a file-backed task's notes are in
(`.agents/tasks/<name>`, which stays out of git): the Notes section shows that file as soon as the task's details open,
from disk, and the document is written over it in the background — once a minute while the task is shown and after
anything that acts on it. The file is a cache: Linear is what it holds, so **a local edit not yet in Linear is silently
overwritten by the next read**. The mark beside it in `.agents/tasks/.doc/<name>.json` names the notes it belongs to,
nothing else. A cache that cannot be written still shows the document's notes, with the trouble said apart from
Linear's. The file belongs to
one task — a GitHub issue's or review's name carries its owner, so two owners' same-named repositories no longer share
one — and the mark beside it names the notes it was made for: the work item's own identity (its ticket or issue key, or
a GitHub identifier), not the agent, terminal or machine whose read or upload left it, nor the place its document was
found under. Every agent of one task — a second terminal on it, another Herdr window, another computer — reads the same
notes as the task's, and uploads from them. The ownership check and the write that follows it are one step on the
computer the file is on, so two tasks' caches cannot interleave there; same-task edits are still overwritten. A note's
document is the task's: a Jira ticket's under its key's prefix and the one the rule before this change made under its
item's project's name are the same document's two places, not two tasks'.
A ticket whose item leaves the list keeps its notes even where the key's prefix is also another tracker's: the key is
then its identity, and a Jira ticket's organization's document is the same notes — a Linear ticket's notes are its
issue's document, which is another task's.
A file whose mark names other notes, carried over by the accepted owner/dash collision or by a notes identity changed
under it, is another task's and is left where it is: not shown, not written over, and nothing of it is uploaded. A
Linear issue's notes are the document titled **notes** in the issue. Every other task's are a child document under one
document per organization, made empty when it is first needed and in the team `notes.documents.team` names: a Jira
ticket's under a document named by its key's prefix (`SC` for `SC-15490`), whatever its project is called and whether a
project answers at all — a Jira project is not always there to be asked, and a document named after one put the same
ticket's notes in two places, under the project while its item was listed and under the prefix while it was not. Notes
written there are still found, and nothing new is made under that name, but only while the ticket's Jira project is
known to name the document to look under: the listed item's own project, or, for a ticket a branch names whose item is
not listed, the listed items of the same key prefix. Where nothing names it — a Jira that did not answer, or a project
whose tickets are not listed — there is no document to look for, and the Notes section says so before Open in Linear or
Upload makes a second, empty document under the prefix; to recover notes left that way, open the team's documents in
Linear, find the project's document, look for the ticket's exact key under it (there may be a copy under the prefix
too), and check both before moving either. Discovery looks in top-level documents only, and the oldest is the one,
wherever the task happened to name first — a same-titled document under any other parent, even a nested one titled like
an organization, is not this task's. The Notes section says where such notes are and offers **Move under** its key's
prefix. It moves the document the panel read and showed, named by its id, so one archived, retitled or filed elsewhere
since is refused with what changed rather than replaced by another of that title; and it is refused when the prefix's
document already has one of that name, pointing at both, since two children of one title would leave only the older one
read. Nothing is merged or deleted, and nothing else ever moves a document. A GitHub issue's or
review's under the repository's owner — an organization, or a user — and an agent's on no task under a document named after its
space, its own named by the machine it is on and the terminal's id (`d7l/t42`): a terminal's id is unique on its
machine only, and two machines' spaces of one name share the space's document, so the title carries the machine. This
computer's name is `notes.machine`, which you set — no hostname is guessed, and without it (or with a value that is not
a string) an agent on no task makes
nothing and its Notes row says **Set notes.machine**. Another machine's is its canonical name from `notes.machines`,
which maps the name `hc machine ls` gives it to the name its titles carry: `{ "d7r": "d7l" }` makes d7r's terminals
titles of `d7l`'s, while a machine the map leaves out carries its hc name as it is. The map is one way — a name it gives
is the title's, and is not looked up again. Each computer's `notes.machine` has to be the name every other computer's
`notes.machines` resolves it to, or the same agent is two documents from two apps; and mapping two distinct machines to
one name is for when their terminals' notes really are one set, since it puts them back in one place. **Open in Linear** opens the document in Linear, where it is written;
the Notes section shows the cached file at once, and the read writes the document's notes over it. Resources reads the list the notes
mark as a file's would be. A terminal with no document of its own yet is offered the ones
under its space's document instead, the one written last first, and the one picked is renamed for this terminal. Only a
terminal's own documents are offered — a child named `SOL-12` is a ticket's notes, another machine's terminal document
is another machine's notes — and one made before machines named them, titled with the bare id (`t19s`), is offered too,
and takes this machine's name when it is picked. Its title names no machine, so which machine it came from is not known:
picking it is your choice about whose notes they are. A pick is checked once more when
it is taken, against the space as it is then: one that went, one another agent of the space works in, one another
terminal has already taken (its title is no longer the one the row showed), or one that is no longer a terminal's, or
another machine's, is refused with the reason instead of being renamed or replaced; so is an answer whose machine name
has changed since the picker opened, which is a picker to open again. A document made before this stays in
Linear under its old bare title: it is not renamed, so the terminal it named no longer finds it as its own — it is
offered as one to carry on with, and picking it gives it the machine's title with the notes it holds. A document deleted
in Linear says so, and its notes stay in the cached file — nothing of yours is thrown away — and **Upload** makes one
afresh from that file, since a task with no document is where Upload is still offered; a document cleared there is
simply empty, and the file that was its cache has nothing to send to it. **Notes** in Properties copies the
document's address, which is what a terminal can be given, or — while Linear has no document for the task at all and no
file is waiting to be sent —
offers **Create in Linear**, which makes it where the hierarchy above puts it (or, for an agent on no task whose space
has documents to carry on with, offers those first, as Open in Linear does), finds one that appeared meanwhile rather
than making a second, and says so under the row; a row that failed to make one says why, and keeps offering it. A create
is one ask about one team: `notes.documents` turned off, or `notes.documents.team` naming another team, while its picker
is open makes the ask fail with both names under the row, and makes nothing there or in the new team — ask again to make
it there. It opens
nothing, since **Open in Linear** is where a document is written. Summarize reads the document when you press it — the text
as it stands, not what the panel last showed — so a document it can't read stops the summary with Linear's words. A
task whose document was never made has no developer notes yet, and is summarized over its work alone. The summary
itself is the lead agent's checkout's, as it always was: a lead that moves to another checkout shows that checkout's
summary, and none until it writes one. Notes kept in documents need no git repo: an agent in none has them. A summary
does need one, since it is kept beside the repo's notes, and the Summary section says so. `notes.documents.team` is the Linear team the documents live
in — its key, `"SOL"` — and Notes says so where it is missing rather than making notes nowhere; so does a team, an issue
or a document the API key can't see, and Linear being unreachable. Turning the setting on leaves the files already in
`.agents/tasks/` where they are — a task's file becomes the cache its document is written over; a task whose document is
not there yet offers **Upload**, which makes it from that file — and turns them off: the panel reads documents from then
on. Turning it off reads
the files again, and the documents stay in Linear. While its notes file is still there — or the section a space's old file
kept for the terminal — and a read has found that Linear has no document for those notes yet, the Notes section offers
**Upload** and nothing else that could make the document: those notes are the only copy, and Upload sends them into the
document, appended to the end of one that appeared meanwhile, and into a new one where the hierarchy above puts it when
Linear has none. Nothing says Linear has none until a read says so: before the first answer, and after one that failed
without an answer, the section offers **Open in Linear** and no Upload, so a file beside a document that is already
there is never offered one a slower answer would take away. Once a document exists, Upload is gone: the file is that
document's cache, written in Linear and refreshed from it, so the section offers **Open in Linear** instead and says the
file is the cache: notes written in it while a document exists are overwritten by the next read, which is the trade this
makes. An upload
brings the file up to the whole document it went into, and a draft in a space's old file is carried into a file of its
own, which is the document's cache from then on; while there is no document the draft is the notes a read shows and an
Upload sends, and once there is one the document wins and the file is written from it. The title line a whole notes file opens with is not sent, since the
document is titled already, and neither are the blank lines at either end; the section of a space's old file has no title of its own, so a heading it opens with is part of its notes, and it
is sent as it was written, an indented code block's own spaces and a last line's hard break included. A file holding
nothing but its title, or only whitespace below it, has nothing to upload, and offers no Upload.
A blank line separates the notes from what the document held, and the document's last line is left as it was written. An
upload of notes the document already ends with adds nothing — they stand on their own in it, after a blank line, so a
paragraph that merely ends in the same words has not got them — and a document that appeared meanwhile therefore does
not get the same text twice; a file edited since is appended as it now reads. The notes are compared as they were written,
a line's own trailing spaces included: only the blank lines and line endings Linear leaves off the end of a document are
no difference. The file is left where it is, with the
document holding its notes from then on. What it did is said under the notes, where the action is — the section opens
itself when it was folded away — as uploaded, nothing to upload, or what Linear or the setting got wrong. A new
document carries its notes in the same request that makes it, and an append is one write, so a failed upload leaves no
half-written notes — at most the organization's document, made empty for them to go under, as **Open in Linear** would
leave it. An edit made in Linear between the read the click makes and that write is lost, as it is to anyone who reads
and then writes. A team changed under the click is refused before anything is written, as a create is.

- **Upload** in the Notes section, while `notes.documents` is on, the task still has its notes file — or the section a
  space's old file kept for the terminal — and a read has found that Linear has no document for those notes yet: those
  notes, read where they are — another machine's too — and sent into the document, appended to the end of it after a
  blank line, or into a new document where the hierarchy puts it when Linear has none. A document that exists is written
  in Linear, the file being its cache, so a task with one offers no Upload; and nothing offers it before a read has
  answered, so a lookup that failed offers none either. Nothing is uploaded before the click: opening a task or its
  Notes sends nothing. See Notes and summary above for the title line, the blank lines and where the result is said.
- **Open in Linear** opens the document there, where it is written. A document that is not there yet is made only where
  the panel has read that Linear has none *and* the notes here have nothing to send: a Notes section that has not read
  yet, or whose read failed, asks only for a document that is already there. The command is the same last word, for it
  as for the Notes row's **Create in Linear**: it looks for the document first — one that is there is opened without
  touching the machine the notes are on, which may be slow or away — and only a create reads the notes, where they are:
  the file, or the section a space's old file keeps for the terminal. A document is never made empty over notes that
  have not been sent, a file written since the panel's own read included; those go into a document with **Upload**,
  which makes it holding them. A file at that path that is another task's — an old naming rule's, or one whose mark
  names other notes — is no draft of this task's and is left exactly as it is. Notes that cannot be read at all (that
  machine away, a folder that will not answer) make no document either, rather than one over notes nobody has seen.
- **Open notes** opens the file in your editor, in a new tab on this computer even while another machine's space is
  shown; quitting the editor closes the tab. Notes on another computer open in the agent's space, or in a new space on
  that computer once that space is gone, and close the same way there: that computer's shell is asked once, with
  `uname -s`, and the argv is wrapped as its answer says (`exec` on a Unix shell, `Invoke-Expression …; exit
  $LASTEXITCODE` on PowerShell). One that doesn't answer is given the editor's argv unwrapped, so the tab stays as a
  shell but the note still opens. The editor settings name runs on that computer: it has to be installed there.
  Every note is a file of its own, so the editor opens at the top of it. A terminal with no notes of its own yet, and
  files of its space to carry on with, picks one first: type to search, `↑` and `↓` to move, Enter or a click to take
  it, Escape to leave the notes unwritten. Its first row is a new file for this terminal, which is what you get when
  none of the others is the one you want; from then on it has a file, and nothing is asked again.
- **The Notes row in Properties** copies one line, to paste into an agent's terminal: `@<path>`, with `/` as the
  separator on every OS. The path is the one from the folder of the terminal you are in, while the notes are inside it:
  `@.agents/tasks/SC-15153.md` in `C:/Users/me/codebase/herdr-plugins`; from anywhere else, and with no terminal of a
  folder to measure from, the whole path
  (`@C:/Users/me/codebase/herdr-plugins/.agents/tasks/SC-15153.md`), and `@"<path>"` when the path it carries has a
  space. The row shows that path, and the click says "Copied the prompt." under the row. A task's notes and a
  terminal's own are both one file, `@.agents/tasks/api-t42.md` for the terminal. The row is there exactly when
  **Open notes** is.
- **Summarize** reads the transcripts of the task's agents (Claude Code: the session `~/.claude/sessions` names
  for that terminal; pi: the newest session under `~/.pi/agent/sessions` for its folder) and has Haiku (about 1–2¢,
  10–30 s) write `.agents/tasks/.summary/<key>.json`: goal, plan, decisions and assumptions, what's not done.
  Pressed again, it reads only what happened since. Other agents aren't read yet. With several agents, the **Reads**
  row lists them: all are read until you click one to leave it out (click again to read it); this panel remembers
  the choice per task, and an agent that joins later is read. Each agent read is summarized on its own first, all
  at once, and one more run compiles those into the task's summary; each agent's own is kept with it, so the next
  press re-summarizes only the agents with something new (one Haiku run each, plus the compile). An agent on another computer is read there over `hc`
  (that computer needs Node, not this mod); the Haiku run is always on this one. A summary kept on another computer
  is read from there each minute while it is shown. **Create ticket…** drafts from such an agent the same way.
- **Clear** deletes the summary; your notes stay.

Nothing in `~/.claude` is changed for this.

## Standup

**Tasks: standup** in the palette opens a dialog with what you and your agents did in the last 24 hours (`standup.hours`;
**Last 72 h** for a Monday, or **Since the last one**), and the time spent on each ticket, ready to log on Jira.

It reads every Claude Code and pi transcript written in the window, on this computer and on each machine `hc machine
ls` can reach (that computer needs Node, not this mod), and your commits in the repos they worked in. Each run of
transcript lines goes to the ticket:

1. that its folder's agent is linked to by hand;
2. that its branch names: a ticket finished since still counts, by its key's prefix;
3. that the sidebar has an agent of that folder on.

Work on no ticket is **Other**. Then one run per ticket (Haiku, `ai.standup`; a few cents in all, 15 s to 3 min) writes
what was done, what is next and what blocks. The standup is that, put together as Markdown, with **Copy**.

Each ticket's key is a Markdown link to the ticket, in its heading, before its blockers and wherever a line names a
ticket of the report, `[SC-15153](https://…/browse/SC-15153)`; a key inside a longer one or a branch name
(`sc-15153-fix`) is left alone. A PR it names is a Markdown link too, `[#4973](https://github.com/…/pull/4973)`. The number has to be called a PR in the line
("PR #4973", "PRs #11, #14"), or the line has to name that PR's repo. The URL comes from the PRs cc-sync reads from
GitHub (your 50 most recent and those that ask for your review), else from the ticket's own repo. A bare `#123`, such
as a support ticket's number, stays as it is.

The zoom button beside Esc opens the dialog over most of the window, for a long report, and it opens the same way next
time. Its window, unfolded rows and the times you typed and ticked come with it. The **Time spent** heading folds the
table, which gives its room to the report and says in one line how many tickets there are and what is ticked.

The dialog shows the last standup made until you press **Make again**. One older than 12 hours is made again when it
opens. Each is kept as `data/cc-standup/<date>.json` in the app home, `last.json` being the one shown. A ticket the sidebar
doesn't list (finished, or someone else's) gets its title, link and labels from its tracker when the dialog opens, and
an include rule's `labels` is checked then.

**Time spent** has a row per ticket:

- **Active** is when anything was written in its transcripts. Times less than `gapMinutes` (15) apart make one span,
  and each span runs `padMinutes` (5) past its last time.
- **You** is the same, counting your own prompts and answers only.
- **Logged** is the time you logged on the ticket in the window.

For a Linear issue, GitHub issue or PR review, **Active** and **You** also count toward each Jira ticket named in
its title. For example, `Review SC-12345` adds time to `SC-12345` even if you didn't work on it directly. The title
must contain the full ticket key, in any case, from a known Jira project. The original row stays; unfold the Jira
row to see which spans came from it.

Overlapping time on one ticket counts once, including time from other tickets that name it. Agents on different
tickets in parallel each count it, so the heading also gives all of the window's activity without overlaps.

A Jira ticket assigned to you that tracks time (it has Jira's `timetracking` field, even an empty one) has a tick and a
**To log** field (unassigned tickets and tickets assigned to someone else still show their time spent, labeled `not
assigned`, and work isn't logged on them):

- The field starts at Active less Logged, rounded up to `roundMinutes` (15). It is ticked when that is more than
  nothing.
- It takes `1h 30m`, `90m`, `1.5h` or a number of minutes.
- **Log** makes one worklog per ticked ticket, as Jira's own Log work does. The worklog ends when the ticket's last
  span did, lowers the remaining estimate, and has the ticket's "done" lines as its comment (`standup.comment: false`
  for none).
- A job leaves the queue before it is sent, and a worklog you already have (the same length, starting within a minute)
  is never sent again, so a reload logs nothing twice.

A chevron unfolds a row's spans and commits.

`standup.include` and `standup.exclude` choose which tasks it covers, with rules `{ "source", "team", "labels", "repo"
}`, each field optional:

- `source` is `linear`, `jira`, `github` or `none` (work on no ticket);
- `team` is the start of the key (a Linear team, a Jira project);
- `labels` matches any one of them;
- `repo` is a GitHub repo.

An include rule narrows only the source it names (all sources, without one), and an exclude rule takes out what it
names. Work on a task left out is dropped, not counted as Other:

```json
"standup": {
  "include": [{ "source": "linear", "team": "SOL", "labels": ["work"] }],
  "exclude": [{ "source": "linear", "team": "LOG" }]
}
```

## Settings

`~/.config/herdr-app/command-center.json`, edited by hand (the gear opens it in your notes editor, in a tab on this
computer even while another machine's space is shown) and applied as soon as you save it. The installer writes it,
readable only by you, when it's missing, and on every install brings it up to date: the options this version has and
the file doesn't are added with their defaults, the ones it no longer has are taken out, and it prints which it added
and which it removed. Nothing you set is changed: a value stays as it is, a list (`stages`, `ignore`, `ignoreLabels`,
`ignoreSpaces`, `jira.customFields`) is taken whole, and the two maps whose keys are yours, `models` (one per agent) and
`branch.overrides` (one per ticket prefix), never gain or lose a key. A file that has
to lose an option is kept beside it as `command-center.json.before-command-center` first, 0600 like the file itself,
and a later install that has to take something out replaces that copy, as the themes' copies are. Both are staged in a
private temporary file and renamed into place, so a write that fails (a full disk, say) leaves the file as it was. A
`command-center.json` that is a symlink is left as it is: the install names it and fails rather than writing through it,
since the file it edits is the one Herdr reads, and the same goes for a copy path that is a symlink or is the settings
file itself. A symlinked app home folder is fine. A file that doesn't parse is left as it is, named but never quoted,
and the sidebar says so. Tokens stay in this file: mods other than `cc-sync` see only whether a source is ready. The one
other reader is `cc-task.mjs`, a program the panel runs rather than a mod in it, which reads `linear.apiKey` from the
file for the notes it keeps in Linear documents: nothing of the key reaches shared state or another computer.

| Key | Default | |
|---|---|---|
| `repoRoots` | `null` | folders Start lists repos from, three levels deep, here and on each machine Herdr reaches (a machine with its own `command-center.json` uses that file's); `null`: the parent folders of the repos open in Herdr |
| `folders.start` | `"$HOME/codebase"` | where Open folder starts on the machine the focused terminal is on, and on a machine switched to with `<machine>:`; `~` and `$HOME` mean that machine's home, a relative path is from it (opening the picker on a machine with its own `command-center.json` uses that file's) |
| `ignore` | `[]` | tasks to leave out of the sidebar, by key as it shows them: `["SC-1234", "fiber#931"]` |
| `ignoreLabels` | `["hc-bot"]` | agents to leave out of the sidebar: one whose terminal has any of these labels, whatever its value; `[]` disables label exclusions |
| `ignoreSpaces` | `[]` | agents to leave out of Tasks by exact, case-sensitive space name, on any machine; `[]` disables space exclusions |
| `models` | `{ "claude": ["fable", "opus", "sonnet", "haiku"] }` | the models Start offers for an agent, by its name in the dialog (`"Claude Code"`, `"pi"`) or its key; add agents as you need: `"pi": ["openai-codex/gpt-6.1-sol"]` |
| `create` | `{ "linear": { "team": "" }, "jira": { "project": "", "type": "Task" } }` | where Create ticket starts from; empty: what you used last, and for Jira the project most of your sprint is in |
| `ai` | see below | which agent writes summaries, ticket drafts, first messages and branch names, with which model and effort |
| `notes.editor` | `"nvim"` | the command and arguments; the file goes last |
| `notes.documents` | `{ "enabled": false, "team": "" }` | keep the notes in Linear documents, cached in the files in `.agents/tasks/` the panel shows first, the documents of the team `team` names (its key, `"SOL"`): see Notes and summary |
| `notes.machine` | `""` | the name this computer goes by in an agent's notes document title (`d7l/t42`): you set it as a string, since no hostname is guessed, and an agent on no task makes nothing without it |
| `notes.machines` | `{}` | another machine's canonical name, by the name `hc machine ls` gives it: `{ "d7r": "d7l" }` puts d7r's terminals under d7l's titles; a machine the map leaves out carries its hc name |
| `branch` | `{ "lowercase": true, "overrides": {} }` | how Start writes a ticket's key in a branch name: lower case, with a rule per ticket prefix for the ones a repo wants kept as written: `"overrides": { "SC": { "lowercase": false } }` |
| `worktree.setup` | `git-wta --setup "$ROOT_WORKTREE_PATH" .` | see Worktree setup |
| `github` | `{ "enabled": true, "everyMin": 8, "reviews": "direct" }` | `"reviews": "all"` adds your teams' review requests; `everyMin` is the longest wait between reads |
| `linear` | `{ "enabled": true, "everyMin": 15, "apiKey": "" }` | a personal API key (linear.app → Settings → Security & access) |
| `jira` | `{ "enabled": true, "everyMin": 15, "site": "", "email": "", "apiToken": "", "jql": …, "customFields": ["PRD", "Tech Design"] }` | an API token from id.atlassian.com → Security; `customFields` names the fields in Properties |
| `sync` | `{ "enabled": true, "everyMin": 15 }` | the stages chosen by hand and parents the same in every connected Herdr app; `everyMin` is the longest wait between rounds: see Between hosts |
| `stages` | In review, Ready and Shipped, with their colours | the stages you can move a task to by hand, in their order: see Tasks |
| `standup` | `{ "hours": 24, "gapMinutes": 15, "padMinutes": 5, "roundMinutes": 15, "comment": true, "include": [], "exclude": [] }` | see Standup |
| `holdHours` | `24` | how long, in hours, a stage you put a task in holds it once no agent is left on it, before it stands where it would without the choice; `0` holds it not at all: see Tasks |

`ai` has one entry per thing written for you, each `{ "agent", "model", "effort" }`:

```json
"ai": {
  "summary": { "agent": "claude", "model": "haiku", "effort": "" },
  "ticket": { "agent": "claude", "model": "haiku", "effort": "" },
  "prompt": { "agent": "", "model": "", "effort": "" },
  "branch": { "agent": "claude", "model": "haiku", "effort": "" },
  "standup": { "agent": "claude", "model": "haiku", "effort": "" }
}
```

`summary` is a task's summary, `standup` each ticket's part of the standup, `ticket` the title and description Create ticket drafts, `prompt` the first
message Start's box shows, and `branch` the branch name Start's field shows while you read step 1: written from the
task's title, the key as a branch carries it then a few words of the title, and only where the name is one Start
derives, so a Linear issue's own branch name or a review's PR branch stands and nothing is written over it. It is
dropped too when the task has no branch field or you go on without it. `prompt` has no agent at first, and then the
message is the issue in tags; name one and that agent writes the message from the issue instead (10–30 s more before
the box fills). `branch` is a fast one by default, since it is one short line and Start keeps the derived name until
it arrives. `agent` is `claude`, `pi` or `opencode`, run once without tools; `model` and `effort` are as that agent
names them (`--model` and `--effort` for Claude Code, `--model` and `--thinking` for pi, `provider/model#variant`
for OpenCode), empty for its default.

Jira's `jql` defaults to `assignee = currentUser() AND sprint in openSprints() ORDER BY rank ASC`; use
`sprint in openSprints() ORDER BY rank ASC` for the whole team's sprint. A source that is on but has no token says
so at the top of the sidebar; `"enabled": false` hides it. A Linear or Jira read that fails is tried again a minute
later, and is
mentioned there only once the list is two intervals old.

What runs on its own, and how often. Each wait counts from when the run before it finished, so a slow run (a remote
that takes its time to answer, say) is never started again on top of itself, and the next one waits its full
interval after it. GitHub and sync back off while there is nothing new: a minute after a run that brought something
new, then twice as long after each run in a row that failed or brought nothing new, up to their `everyMin`.

| What | How often | Set by |
|---|---|---|
| GitHub: your issues, review requests, PRs of the open branches | 1, 2, 4, then 8 min while nothing changes; 1 min once a terminal is on a branch not yet asked about | `github.everyMin` (the 8) |
| Linear: your open issues | 15 min; 1 min after a failed read | `linear.everyMin` |
| Jira: your sprint | 15 min; 1 min after a failed read, or once an agent is linked to a key not yet read | `jira.everyMin` |
| Stages and parents, with the other Herdr apps | 1, 2, 4, 8, then 15 min while nothing changes, and on ↻ | `sync.everyMin` (the 15) |
| Git state of the open checkouts | 15 s | |
| The repos Start lists | 10 min, and when the folders they are in change | |
| This settings file | 1 min, and at once when it is saved | |

## What's in it

| Part | Where | What it does |
|---|---|---|
| `layouts/command-center.json` | | Herdr's `main` (0.1.21) with a `tasks` column in the sheet and `cc-sync` in the strip under it |
| `cc-tasks` | right sidebar | The task list, its stages, and a task's notes and summary. Reads shared state; fetches nothing |
| `cc-sync` | the 8 px strip under the terminals | Draws nothing. The only fetcher (Linear and Jira APIs, one `gh api graphql` request), runs Start's jobs, sets up new worktrees, and with `sync` on keeps stages and parents the same between hosts |
| `cc-start` | dialog | Start: repo, agent, model, effort, first message |
| `cc-bots` | overlay | The bot picker: every machine's `hc-bot` bots in one list; focus a running bot or start it first |
| `cc-folders` | overlay | Open folder: pick a subfolder on the focused terminal's machine; focus its space or start a shell space there |

`node --test` runs the tests of how tasks are built and staged (`mods/cc-tasks/tasks.js`), of how hosts'
stages and parents are merged (`mods/cc-sync/state.js`), of how an install brings `command-center.json` up to date and
where it puts the picker's key (`mods/cc-sync/settings.js`, `mods/cc-picker/keys.js`, and `install.mjs` itself against a
throwaway app home), of the picker's matching and rows (`mods/cc-picker/fuzzy.js`, `rows.js`), of the bot list, fuzzy
matching, remote cache and focus
target (`mods/cc-bots/bots.js`, `fuzzy.js`), and of the folder picker's start path, fuzzy folder matching and space
target (`mods/cc-folders/folders.js`, `fuzzy.js`). `node scripts/check-syntax.mjs`
checks that every JavaScript and JSON file parses.

GitHub Actions (`.github/workflows/ci.yml`) runs both on every pull request and on `main`, with Node 22, 24 and 26
on Ubuntu and Node 24 on Windows.

Neither Linear, Jira nor GitHub reads go through Claude or cost anything. Writes to a tracker are these: moving an issue
into In Progress, which every Start of a Linear or Jira issue does while its state isn't one of the started types (one
Linear `issueUpdate`, or the Jira workflow transition to the first started status), with no way to opt out; Create ticket
(Linear `issueCreate`, or Jira `POST /issue`), Set parent between two issues of one tracker (Linear `issueUpdate`, or
Jira `PUT /issue`) and the Standup's Log (Jira `POST /issue/{key}/worklog`), which run when you ask.

## Credits

Ideas and approaches from [Bettr](https://github.com/dissimulate/bettr) (the separate-window preview script). The
code here is new.

## Licence

MIT, see [LICENSE](LICENSE).
