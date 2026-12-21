# Command Center

Herdr's own layout with a Tasks sidebar on the right: Linear and Jira issues, GitHub issues, PRs that ask for your
review and every other agent, as one list in the stages In progress, the ones settings name by hand (In review, Ready
and Shipped, each with a colour), Offline and To do. Each task
shows its agents and its branch's pull request; under the list, the task of the tab you are in shows your notes and
a summary of its agent's work.

![Command Center](https://github.com/doitian/herdr-plugins/releases/download/preview/preview.png)

## What you see

- Herdr's `main` (0.1.21), unchanged: the sidebar (`sheet-side`: search, spaces, agents, foot), the 46 px tab row
  (`sheet-tabs`, with Files and Changes), the rounded sheet with the shown tab's panes (`sheet-pane` headers) and
  the Files / Changes panel. Theme `catppuccin-latte` in light mode, `graphite` in dark; all mod colours come from
  `theme()`.
- **Tasks**, a 380 px column (280–900) at the sheet's right edge, behind a 1 px divider, on `background`. One view
  at a time:
  - A 40 px header over a 1 px line: two pills, **Tasks** with a count and **Details** (26 px, fully rounded; the
    shown one filled `selected`), then when the sources were last read ("2m ago", "checking…"), a refresh
    icon and a gear. Under it, in `blocked`, one line per problem: a source's error, a source that is on with no
    token, a settings file that doesn't parse.
  - A 24 px **Inbox** bar with 10.5 px text below either view, outside the scroll area: a `dim` dot at zero,
    `blocked` with pending messages, and their total over this computer and connected machines. Skip machines
    without `hc-inbox-cli` until reconnect or reload; hide the bar when none has it. Click for a focused `hc-inbox-tui`
    terminal dialog on its own machine. Its title bar cycles through machines with pending messages, refreshed on open
    and every two seconds until closed. Otherwise check after 2, 4, 8, then 16 minutes while the total holds,
    and on agent status changes on the affected machines at most once every two minutes.
  - **The list**: one row: the search box (30 px, `raised`, `flex_1` so it gives way), then **Filter** (24 px, fully
    rounded, filled `selected` while it narrows the list, the word and how many options it takes over a
    chevron-down) and **Clear** (a 24 px text button, an x and "Clear", `dim` and inert while nothing is filtered and
    the search box is empty, `muted` and a click away while either is set), which saves none and empties the search
    box. Filter opens one 220 px dropdown under its button (a `Popover`: a press elsewhere or
    Escape closes it), a group per filter under a 10.5 px `dim` heading, a 1 px `border` line between them: **Source**
    (Any source, Linear, Jira, GitHub, No task), **Priority** (Any priority, High+, Starred) and **Machine** (Any
    machine, This computer, each machine a task's agents run on), a 30 px row per option with its count and a
    checkbox tick. A press on an option ticks it or takes it off and leaves the menu open, so the options that go
    together are taken in one go; a group's first row is ticked and clears the group while nothing in it is picked.
    The filters are shared state, so the list answers at once. Then the groups, as Linear draws them: each under a 32 px
    `raised` bar with 8 px corners, 8 px in from the sides: a chevron, a dot in the stage's colour (In progress
    `working`, Offline `unknown`, To do `dim`, each stage you move a task to the colour settings give it: In review
    `accent`, Ready `ansi2` and Shipped `ansi5` by default), its name and a
    count. Click a heading to fold it. Offline is there only while it has tasks.
  - A task is up to four lines; a child task is indented 18 px more. A 1 px
    `border` line comes down from a parent's row and turns, with a 6 px corner, to each child's; it ends at the
    last. A parent has its children's count and a chevron (right while folded, down otherwise) at the end of
    its first line, and that count folds its children when clicked. First its agent's app icon from the program
    table, or while no agent is on it its tracker's mark (`muted`, 13 px), in an 18 px slot (as the builtin Agents
    panel leads a row; a task with neither keeps the slot empty) and its title, 13 px medium, with its mark at the
    end of the line: a spinner in `working` while an agent works and none needs you, else an 8 px dot — `blocked`
    when one needs you, `done` when one finished, else the stage's colour — or, while the task is starred, a star in
    that same colour in the dot's place. The spinner wins over the star, so a starred task whose agent works shows the
    spinner, and its star comes back once the agent stops. The mark is the star's switch either way: a click stars or
    unstars the task (a hover gives it the `hover` background), without opening the details. Then in
    `dim` 11.5 px: who is on it (the tab's name or the agent's title, and the space; "3 agents"; for a task without
    agents its tracker state and project), "needs you" or "finished",
    Urgent / High / Medium / Low (`blocked`, `working`, `dim`), the due date, and at the end its key (`ENG-412`,
    `docs#57`). A line of its own, when it has any, for its labels: 16 px pills, a 6 px dot in the label's colour
    (`dim` for Jira's) and its name, as many as it has, wrapping. A line, for a task with a branch or a PR: a
    git-branch icon and the branch its first agent is on, what that
    checkout's git says as a prompt does (`!` in `working` when it has uncommitted files, `↑2` in `done` ahead of its
    upstream, `↓1` in `working` behind it, with the counts in a tooltip), then its PRs at the end (`#88` with the PR's state and a ✓ ✗ …; two as
    `#88 ✓ #91 ✗`, more as `+1`). The task of the pane you are in has a `selected` background with 8 px corners; rows are 8 px in from
    the sides. The agent text, the branch and each PR number show their full names in a tooltip.
  - A task being started says "starting…" at the end of its first line. A right click on a task opens a 190 px
    popup, each part when it applies: Star / Unstar, Start work… / Start another… and Open in Linear/Jira/GitHub
    (or, for an agent on no task, Link to a task… and Create a ticket…), Set parent…, then the stages you can move it
    to, as settings have them (a dot in its colour, the name, a tick on the current one), and "Use its own stage"
    after them while one of them holds the task (its `chosen`). The popup's height counts that row. The stages are
    there for a task in To do too, where nothing is ticked.
  - **The details**: the mark (the spinner while an agent works, else the star while the task is starred, a click toggling it), the title at 14 px semibold and an open-in-browser icon; the key in `accent` with
    its source and project; all its labels as pills; a `raised` box with the stage, priority and due date, a line per PR (`PR #88`, Open /
    Draft / Merged / Closed, `checks ✓ ✗ …`, approved / changes requested / review required, its title), a line
    with a git-branch icon, the branch its first agent is on and how that checkout stands (`!`, `↑2`, `↓1` as in the
    list), and "Move to" with the stages settings name, in their order (the current one in `accent`), and "Use its own
    stage" after them while one of them holds the task, unless the task is In progress or Offline (To do has them too).
    Then sections behind 1 px lines, each a chevron, a name, sometimes a count badge, and text buttons at the end:
    Agents (**Start work** / **Start another**; a row per agent in two lines: its app icon, its name and its PR's
    number, with its mark at the end of the line and no word beside it, then its space, its branch and what that
    checkout's git says), Notes
    (**Open notes**), Summary (**Summarize**, **Clear**; GOAL, PLAN ✓ ◐ ○, DECISIONS AND ASSUMPTIONS tagged
    DECISION, ASSUMPTION, YOU SAID, NOT DONE OR RISKY), Description, Resources, Properties (name left, value right; Jira's
    custom fields too, a URL value in `accent` and clickable, and the notes' path, which a click copies: the one value
    that acts here rather than opening a page, so it keeps the value's colour and takes the hover of the agent row's
    address). Notes and Description are `TextView.markdown` (one id
    per task, selectable, `.scrollable(false)` so the page scrolls), and the notes are the file's Markdown: the block
    under an `<!-- resources -->` marker is not shown there, since it is the task's Resources, shown once. The marker
    is an HTML comment on a line of its own, case and inner spacing aside, and the first one counts; blank lines may
    stand between it and its list, and anything else there means no list is taken. The marker line, those blanks
    and the list all leave the notes, with the one blank line above the marker too, so what is left reads as if the
    block was never written; notes without a marker keep every list they have and take nothing from them. Resources
    lists each link the Description names, once, in the order
    it first appears; a link named once and shown as its URL another time keeps the name. A link row has the
    site's icon (`links.js` reads the host; GitHub, Slack, Linear, Jira, Notion, Figma and Claude have one, and a site
    without one of its own has none), the link's text (its Markdown taken off) or its URL — a bare link fetches the
    page's own
    `<title>` in the background, four at a time with an 8 s limit, once per URL for the life of the copy, and shows the
    URL until then and when the page has none — a tooltip of the URL and a click opening it. The marked list's items
    follow those rows, one row each (`markedList` takes the run of list lines at one indentation with the lines indented
    into them, whatever their markers: a peer item behind a blank line is another list, a `- ` inside a code fence is
    code, a code block or a break that opens before the item's text column stands apart): the item's own reading,
    without its marker or `[ ]`/`[x]`, a muted `☐` before one still to get and a muted `✓` before a ticked one, in the
    row's one icon column where a link row's site icon stands: one thing fills that column, the mark or the icon of the
    first link the item names, so a check item that links shows its box or tick and no icon, and a row showing nothing
    there — an item naming no link, or one whose site has no icon — holds the column with a spacer, so text stands at one
    x. The mark and the icon fill one box of the column's size, dropped the same two pixels into the row's first line, so
    a box, a tick and a site icon share a centre line.
    A row's links open on a click of their own, which a body of Markdown (`TextView.markdown`, as Notes and Description
    are) is not told to do, so a row is made of the item's segments instead (`links.js` reads its runs of text and its
    links in the order they come: emphasis off, inline code as it stands, an image gone, its lines joined, a code block
    taking no part): each run in the page's colour, each link's label in `accent`, a pointer cursor, a tooltip of its
    URL, and a click that opens it and stops there. The row itself is no target, so nothing opens that was not pointed
    at; an item naming no link has none. An item whose link is already a row is no second row, and its line still
    leaves the notes. A row wraps rather than cuts: a long item or URL takes the lines it needs and the row grows with
    it, the icon or the check box's glyph staying on the first line, while the row's padding and gap are as they were.
    Only an http(s) URL is a link: a relative path, an anchor and `mailto:` are left alone. Inline code, code
    fences, indented code blocks and images are not read, nor is a bare URL that runs to the end of a description
    cc-sync cut at 600 characters — that URL was cut too. Shown only while there is a row.
- **Tasks button**, a 102 px block at the end of the tab row, drawn like `sheet-tabs`' Files and Changes buttons
  (28 px tall, 14 px icon, `selected` while the column shows; while the column is hidden and `cc.inbox` has at least
  one pending message, a `blocked` 8 px dot sits at the end of the button with the inbox breakdown in its tooltip).
  Where Herdr draws the window's buttons (Windows,
  Linux), install.mjs makes the block wider, gives it props `{ captions: true }` and swaps the tab bar for
  `cc-sheet-tabs`, a copy of `sheet-tabs` whose `window()` reports no buttons; the block then draws minimize,
  maximize and close after Tasks, as `sheet-tabs` would (`mods/tabs/win-*.svg`).
- **Create ticket**, a 640 px dialog: "Create a ticket for <agent>"; chips Linear and Jira (those with a token);
  for Linear a Team field and a chip per team, for Jira Project and Type fields and chips Story, Task, Bug, Chore
  where the project has them; a Title field; a 270 px Description box; a line saying what happens (or "Drafting from
  the agent's transcript…", "Creating…", or the error in `blocked`); Draft again, Cancel, Create in Linear/Jira.
- **Standup**, a 780 px dialog:
  - **Header:** "Standup", chips Last 24 h (settings' `standup.hours`), Last 72 h and Since the last one, the window
    and when the standup shown was made, a zoom button (`zoom.svg`, `unzoom.svg` while zoomed) and Esc. Zoomed, it is a
    94% × 92% dialog. A dialog can't be resized, so the button opens a new one and closes itself, handing over the
    window chip, unfolded rows, typed times and ticks, and sent jobs; localStorage `standupZoom` remembers the choice.
  - **Body:** it scrolls when the window is short. Under STANDUP, with **Copy** in `accent`, the standup as
    `TextView.markdown` on `raised` in a box of its own height that scrolls. It is made again from the rows in the
    dialog, with the titles the trackers gave and the PRs linked (`linkPrs`). Under TIME SPENT, which a click folds
    (localStorage `standupTable`; the report then takes the room), with all of the window's activity without overlaps
    beside it, a
    header row (Ticket, Active, You, Logged, To log), then a 34 px row per ticket: a 16 px tick box (only on a Jira
    ticket that tracks time), a chevron, the key in `accent` (opens the ticket), the title, the three times, an 84 px
    To log field (its border `blocked` while it doesn't read as a duration) or why there is none, then … ✓ ✗ once it
    is sent. Unfolded, a line per span (`09:12–10:40 · Claude Code · on mac2 · branch`) and per commit. Other, for
    agents on no ticket, comes last and has no tick.
  - **Foot:** a line saying what Log will do, or what is happening or wrong, then Make again, Close and Log N
    (primary).
- **Start**, a 600 px dialog in two steps, "Step 1 of 2" beside Esc: the task's key, source and title, then the step's
  fields, then Cancel and Next (Cancel, Back and Start on the second step). The first step is where the work starts:
  WHERE (New worktree | New tab in the repo), HOST (this computer | each machine Herdr reaches, when there is one), a
  repo filter and a 150 px repo list of that host's repos ("open", "suggested"), a BRANCH field while the work is a
  worktree of a task that isn't a review (the name the item and settings make, editable; one git won't take is said
  under the field and stops the way on to step 2), and a line saying the host and the setup command. A fast agent writes
  the branch name from the title as the dialog opens, for a name Start derives itself: a Linear issue's own branch name
  and a review's PR branch are the item's, so they stay and no agent is asked for one. The field takes the answer only
  while it still holds the name it was given: a name typed in it is never overwritten, and Next, Cancel, Esc or the
  first change to the field drops the ask, so cc-sync skips it. The highlighted row is the repo Next acts on: the repo
  picked there while the filter keeps it, else the task's suggestion while that is shown, else the first row shown — so
  the selection always follows the filter; a filter that leaves no row leaves nothing selected (the line says "Pick a
  repo", Start is disabled) and Next says so instead of going on — as it does while the host has no repo yet, telling
  you to wait for the scan. Clearing the filter brings the picked repo back. Next carries that row to the second step as
  the repo the work starts in — its machine and root, looked up in that machine's own repos and for a machine the dialog
  still offers — so neither a scan that lists other repos in between nor another machine becoming ready moves it; if
  that repo or its machine is there no longer, the second step says so (and a Start press says to go Back), Start is
  disabled until you go Back and pick again, and Back keeps the pick and the filter as they were. The second is who does
  it: AGENT (the agents installed on that host, less the new-tab menu's apps and a program retired from the menus, so an
  installed tuicr is not offered; a shell alone when retirement took the host's last one, never a command that host says
  it hasn't got, and this computer's list when the host had none of its own to begin with), then Shell as the last row;
  Claude Code has no mode control; it always starts in Auto mode. The Model field accepts `:high` for the agent's
  default model at high effort, or a suffix such as `opus:high` for a specific model and effort. Supported levels
  appear under the field, and effort is not remembered. A chip appears per model settings' `models` lists for that
  agent (`fable`, `opus`, `sonnet`, `haiku` for Claude Code by default); the FIRST MESSAGE heading with two pills beside it, drawn as the task
  list's filters are, both on when the step opens and shown while the box is empty or once the answer names their part —
  `PR` keeps the tail's PR sentence in the message or drops it, `Ticket` the ticket (the line on where it was read from,
  then the title, description and comments in tags); then a 240 px box holding the whole first message, in Linear's
  prompt format (`Work on Linear issue SOL-8: <url>`, then the tail asking for notes and a PR, a line on where it was
  copied from, and the issue's title, description and comments in tags last — no branch, which the job makes before the
  agent starts), filled from `cc.start.ask` when the step opens, with a line under it saying whether it is read yet. A
  message an agent wrote with settings' `ai.prompt` is its own prose rather than tags, so it has the first pill only; a
  Linear or Jira issue moves to In Progress when the work starts. A step's fields scroll when the window is too short to
  hold them, so the buttons stay in reach on a small screen.

## How it behaves

- Stage: an agent `blocked` → In progress and "needs you", listed first there after the starred tasks; else an agent `working` → In
  progress. Otherwise any stage you put it in by hand but the first (`cc.stage`, `{key: {stage, at}}`, the stage `id`
  from settings' `stages`; the first is kept as `{stage: <its id>, at}`, `"review"` by default) holds while no
  agent's `since` is later than `at`: once one has worked again the task comes back to the first stage. On a task
  with no agent left (its agents all closed, or it never had one — a parent's are its family's, so a child's agents
  hold it too) the choice holds for settings' `holdHours` (24) from `at` — the first stage included, where a live
  agent's choice of it is no choice at all — and then the task stands where it would without one: To do, or the first
  stage when its PR is merged. The list shows that on its next rebuild: Herdr renders on what changed, not on a clock,
  so the release lands with the next agent state, fetch or click. A bare stage, stored before choices had a time, is
  older than any window. `stageOf`'s answer carries `chosen`, whether the stage the task stands in is the one a choice
  of yours put it there, which is when the row offers "Use its own stage":
  that writes `auto` (tasks.js' `NO_STAGE`) as the choice — the task stands as if it had none — rather than dropping
  the entry, so the time beats an older stage another host still has, and it stays a stage to `state.js` all the way
  through a merge. Something older that doesn't know `auto` reads it as a stage its settings lack, so the task stands
  in its first stage until a newer choice replaces it; a stale stage id from older settings still does that here, too.
  Otherwise the first stage with an agent (`idle` or `done`), To do without one. To do is movable like a stage of
  yours (`at("todo", true)`): picking one there is the same choice, so it holds and lapses under the same rule, and In
  progress and Offline are the only answers that offer no stage. A stage the settings no longer list puts the task in
  the first. A PR's state moves nothing. A group's heading says in `blocked` how many of its tasks need you.
- Parents: the tracker's first (Linear `parent { identifier }`, Jira `fields.parent.key`, when that issue is
  listed), else shared `cc.parents` (`{child's key: parent's key}`, "" for No parent, with when each was chosen in
  `cc.parentsAt`), set from "Set parent…" (details, right-click
  menu) with the link popup listing "No parent" and every task that is nobody's child. A choice between two issues
  of one tracker also goes to shared `cc.parent.jobs`, and `cc-sync` sets it there (Linear `issueUpdate` with
  `parentId`; Jira `PUT /issue` with `fields.parent`, asked only when the parent's `issuetype.hierarchyLevel` is
  one above the child's), toasting how it went. Two levels: a task that is a
  parent is nobody's child. A parent's stage, mark and "needs you" come from its family's agents with its own
  stage chosen by hand; children take the parent's stage and can't be moved, but keep their own mark (by their own agents: To do's
  colour without any; with idle ones the parent's stage). A task that changes parent takes the family's stage with
  it, once the list shows it under the new parent: shared `cc.reparent` holds the choice until then, and
  `settleReparents` drops one five minutes old, as a parent a tracker refused never shows. `settleStages` then has
  `carryStage` set a stage past the first on a new parent with no children and no choice of its own, or on the task
  itself when it is left on its own, and `resetStage` put a parent whose last child moves away, with no agent of its
  own, back to no choice (`auto`), where a task without one stands — To do, or the first stage when its PR is merged,
  not In review where nobody put it; a stage chosen after the move is the newer choice and stays. A folded parent
  (kept in `localStorage`)
  is marked as the active task when the active one is among its children. Details: Subtasks on a parent, "Part of"
  on a child.
- Offline: an agent in a space whose machine's `machines()` layout is `unavailable` has no state; a task whose
  agents are all such is Offline, unless you put it in a stage after the first one.
- Standup:
  - **Making it:** `cc-task.mjs standup` (palette `cc-tasks.standup`, taken by the tab row's button copy, which opens
    the dialog) runs `activity` on each ready machine (`at(on, …)`, over `hc exec` like `read`). That command finds
    the Claude Code and pi transcripts with lines in the window and cuts them into pieces: one folder and branch each,
    a subfolder counting as the session's own folder. Each piece has the minutes it was written in, your minutes, and
    a 6000-character digest; with them come your commits (`git log --all --source`, once per repo, worktrees shared).
  - **Which ticket:** `standup.js` gives each piece a ticket in this order: the folder's link by hand, then the task
    the branch names (`onBranch`), then a key with a known prefix in the branch, then the task the sidebar has an agent
    of that folder on. A folder two tasks share counts for neither.
  - **The rows:** it builds spans (gap, pad, cut to the window, overlaps merged per ticket), drops the tasks
    `standup.include` / `standup.exclude` leave out, and runs `ai.standup` once per ticket, four at a time, for done /
    next / blockers. It writes `data/cc-standup/last.json` and `<date>.json`.
  - **The Jira side:** `timeRows` merges a non-Jira ticket's Active and You spans into each Jira ticket named in its
    title, leaving the original rows for the summaries. The dialog asks cc-sync in `cc.worklog.request` →
    `cc.worklog.meta` for `summary` and `timetracking` (tracking is the field being there, `{}` included), then your
    worklogs since the window opened (`/myself`, `worklog?startedAfter=`). It asks again for any new Jira keys found
    in titles that came back from Linear.
  - **Logging:** Log appends `{ id, key, seconds, started, comment }` jobs to `cc.worklog.jobs`. cc-sync takes each
    off the queue before it is sent, skips one matching a worklog you have (same seconds, `started` within 60 s), and
    posts `worklog?adjustEstimate=auto` with `started` as local time with its offset and the comment as ADF. It answers
    in `cc.worklog.results` by job id and toasts how it went; the dialog then reads the Jira side again.
- Create ticket: `cc-task.mjs draft` (one Haiku run over the transcript) fills the title and description; Create
  posts a job to shared `cc.create.jobs`; `cc-sync` creates the issue assigned to you (Linear `issueCreate`, Jira
  `POST /rest/api/3/issue` with the description as ADF), labels the terminal `cc.task=<key>`, reads the source again
  and answers in `cc.create.result`, which closes the dialog or shows the error. Jira's search also reads the keys
  agents are linked to (`key in (…)`), falling back to the plain JQL if that fails.
- An issue whose tracker state is completed or cancelled is not listed, and neither are the agents on its branch;
  nor is one whose key (`SC-1234`, `fiber#931` or `owner/fiber#931`, any case) is in settings' `ignore`.
  An agent whose terminal (`terminals()`, by address) has a label named in settings' `ignoreLabels` (default
  `["hc-bot"]`, the value not looked at) is dropped before `buildTasks` (`unlabelled` in `tasks.js`); `goneAgents`
  still sees it, so its old record is not taken for a closed agent.
- The active task is the one with an agent in the focused pane (else in the focused tab). When the focused pane
  changes: the list scrolls to the active task (`ScrollHandle.scroll_to_item`), unfolding its stage; the details
  show it, dropping the task that was clicked. Clicking a task shows its details and goes to its first agent
  (`space.select`, `tab.select`, `pane.focus`), unless the focused pane is one of its agents'. With several
  agents, the row of the focused pane's agent has the list's `selected` background.
  `cc-tasks.list` and `cc-tasks.details` switch the view from a key. `cc-tasks.zoom`, or the header's expand
  button, hides `main` and gives `tasks` weight 1 with no max, so the sidebar takes the terminal area; the size to go
  back to is in localStorage because `layout.set` writes the installed layout and an install replaces it. `zoom.js`
  (tree edits, tested by `node --test`) does that and the reverse; the tab row's button and `cc-tasks.toggle`
  hide the column while zoomed by restoring `main` first. An agent row in Details leaves the zoom before focusing its
  terminal. The keys are `cc-tasks.toggle` now, and the installer updates the earlier `layout.toggle:tasks` binding;
  on Windows and Linux the menu took the toggle's Alt+Shift+T, so the toggle moved to Ctrl+Alt+T.
- Within a stage: starred tasks first, then, in To do, the tasks due today or overdue (the soonest first among equal
  priorities) before the rest; elsewhere the ones that need you, then the ones whose agents moved most recently (the
  latest `since` among its live agents, or its family's for a parent). Then by priority and the sooner due date. A
  child's star orders it among its siblings, as the same rule does: it never leaves its family.
- The star is shared `cc.starred`, a sorted array of task keys, set from a task's mark (in the list and in its
  details) or the menu's Star / Unstar. A key stays while its task is not listed (filtered, or not fetched). Not
  synced between hosts.
- An agent joins the task its terminal's `cc.task` label names (a key as shown, with or without the owner; "none"
  for no task), else the first task whose branch matches (see README's table); otherwise its tab is a task of its
  own, titled with the tab's name, or the agent's title when nobody named the tab.
- Linking: "Link to task…" in the Agents heading of a one-agent task, a right click on an agent's row, or "Link to
  a task…" in the list's menu of an agent-only task opens a 360 × 330 popup: a search input, then "By its branch
  (automatic)", "No task: on its own" and every issue and PR (key in `accent`, title, a tick on the linked one),
  narrowed as you type; ↑ ↓ and Enter or a click runs `hc label <terminal> cc.task=<key>` and closes.
- In the details, an agent's row goes to its space, tab and terminal; a task's key, the PR line and the icon beside
  the title open the browser.
- A task's source is its tracker; GitHub for a GitHub issue, a review, or an agent with a PR on its branch; No task
  for an agent with neither. The priority filter takes Urgent and High tickets, or starred tasks; the machine filter
  takes the tasks with a live agent on any of the machines picked, this computer as "this". Each filter is a list:
  free of them all shows every task, and several within one widen the list (Linear or Jira; this computer or d7l).
- Start posts a job and closes. `cc-sync` makes the worktree on the host the job names (or reuses the branch's
  checkout), marks it set up, and opens a space with `focus: false`, whose terminal runs the setup command and then the
  agent with the job's model and effort (only the level picked in the dialog, and only for an agent that names
  one), Claude Code with `--permission-mode auto` whatever the job says, and its `message` as its argument (a box you
  emptied has the issue read when it starts); a space on
  another machine is `space.new`'s `machine`. While the dialog is open, its second step asks shared `cc.start.ask`
  (`{id, item, at, until}`) for that message: `cc-sync` reads the whole issue, or has the agent settings'
  `ai.prompt` names write the message from the issue, and answers in `cc.start.message`
  (`{id, texts, ticket, error, pr}`), which the box shows and you edit: `texts` is the message for each pair of the two
  checkboxes (`{pr, ticket, text}`), `pr` the sentence and `ticket` the issue's part on its own, which a box you wrote
  in gets added to or dropped from. `until` is how long the dialog keeps
  waiting (a minute; five with an AI prompt writer), so
  an ask that queued behind a slow build isn't taken for a dialog that closed. Coming back to the step after a read that
  failed asks again (which is also what an answer with a fallback message and an error counts as); the generated text
  goes while the new one is read, so a Start before it arrives leaves cc-sync to read the issue, and the box is refilled
  only if you haven't edited it. A build a newer ask overtook is dropped, so the answer kept is the newest one's. Step 1
  asks shared `cc.start.branch.ask` (`{id, item, at, until}`) once, as the dialog opens, for the branch name a fast
  agent writes from the title: `cc-sync` runs `cc-task.mjs branch` with settings' `ai.branch` beside the issue's read
  rather than behind it, checks the answer into a name git takes (the task's key, then the title's words, in the key's
  case), and answers in `cc.start.branch` (`{id, name, error}`). The dialog asks only for a name Start derives, and takes
  an answer only while it is still on step 1 of
  that item, before `until` (the message ask's own deadline: a minute, five with a writer), and while the field still
  holds the name it was given; Next and Cancel clear the ask, as
  does the first typed change, so an answer for it later is nobody's. Toasts:
  "Starting …", "… is ready" (click to go there), "… didn't start".
- ⌘⌥T or ⌘⌃T (Ctrl+Alt+T on Windows and Linux) and the Tasks button bring the list up when the column is hidden or
  shows a task's details, and hide the column when the list shows: `layout.show` for a hidden column and the shared
  "cc.view" set to the list for both, a `layout.set` with the column hidden (and the zoom left, if it had it) for
  the last.

## Built from

- `layouts/command-center.json`: Herdr's `main.json` with root `title` and `theme`, a column `tasks` (block
  `tasks-body` → `cc-tasks`) as the last child of `sheet`, `work-bottom` (the 8 px row under the sheet) turned
  into a block showing `cc-sync`, and the `tabs` block put in a row `tab-row` with a block `tasks-button`
  (`cc-tasks` with props `{button: true}`) after it. The `pane_gaps` option gives `tasks` what it gives `panel`.
- `cc-sync` (always shown, so always running; draws `chrome`):
  - `settings.js`: `command-center.json` with defaults; read when it changes (`watchFolder` on the app home) and each
    minute; published without tokens as `cc.settings`. Its `settleSettings` (pure, tested by `node --test`) is what
    `install.mjs` settles an existing file with: every option the defaults have and the file lacks is added with the
    default value, at every level, and every key the defaults' shape doesn't have is removed; a list is taken whole,
    `models` and `branch.overrides` keep every key they hold, and a value is never overwritten. It returns what it added
    and removed; `install.mjs` prints that, keeps the file as it was as `command-center.json.before-command-center`
    (0600, replaced by the next install that removes something) whenever it removes anything, and doesn't write a file
    that is already current. Every write of it is staged in a 0600 temporary file and renamed into place, so one that
    fails leaves the file that was there; a symlink at the settings path, or at the backup path or that is the settings
    file itself, is named and left alone and the install fails, while a symlinked app home folder is written through.
  - `hosts.js`: a machine as herdr-core reaches it: its home and Herdr folder, asked once (`node -e` there, then
    `sh`); its own `command-center.json`, read each time (`{repoRoots, worktree, …}`, null when it hasn't this app, a
    read or parse error thrown); and whether its shell is PowerShell, asked once.
  - `linear.js`, `jira.js`, `github.js` → shared `cc.linear`, `cc.jira` (`{issues, at, running, error}`) and
    `cc.github` (`{issues, reviews, prs, …}`, one `gh api graphql` request: three searches, and the newest PR of
    every branch checked out in a terminal, per GitHub remote), each on its `everyMin`, or at once on
    `cc-sync.refresh` / shared `cc.refresh`. A failed read is tried again a minute later. GitHub instead backs off
    (`backoff.js`): a minute after a read whose result differs from the last, doubling with each read in a row that
    failed or came back the same, up to its `everyMin` (8). Every interval (these,
    git state, the repo scan, the settings, sync) counts from when the run before finished, not from when it
    started. Nothing polls: what is due is looked at when a render (shared state, spaces, panes), a finished job or
    read, or a watched checkout says something changed, and on one timer set for the soonest wait. `jira.js` resolves
    settings' `jira.customFields` names (PRD and Tech Design) through `/rest/api/3/field`, adds their ids to the
    search, and puts their values in each issue's `custom`.
  - `git.js`: per terminal folder, `git rev-parse` and `git remote -v` → shared `cc.repos.byCwd`
    (`{root, main, common, name, slugs}`, every GitHub remote, origin first); a `find` under the repo folders, here and on each
    machine whose layout is ready → `cc.repos.list` for Start (`{root, name, slugs, machine}`), and those machines'
    own `worktree.setup` → `cc.hosts`. That folder's checkout → shared `cc.git` (`{branch, upstream, ahead,
    behind, changed}`: what a prompt shows), read once per checkout however many terminals are in it: on this
    computer when `watchFolder` on the checkout (and a linked worktree's git folder) reports a change, at most every
    15 s, and every 5 minutes all the same; another machine's every 15 s; none while the window isn't shown.
  - `start.js`: jobs from shared `cc.start.jobs`, one at a time, removed when done, on the machine each job names
    (`exec`/`readTextFile` with `on`, the machine's own `worktree.setup`, `space.new`'s `machine`); the job's `message`
    is the box's text, and a job without one gets an issue read then —
    unless the dialog was still reading it or its ask still waited behind another build, which its `askId` names: then
    the job waits for that answer as long as the ask's own deadline allows, and drops the ask if that passes, so the
    queued one can't be built on top of the message the job makes instead (a finished answer is also kept by its id for
    ten minutes, since another dialog's can replace the shared one first). It also answers `cc.start.ask` as
    `cc.start.message`, `message.js`'s `composeMessage` writing the message: the issue's first paragraph with its URL,
    what to do at the end, the line on where it was read from, and the issue in tags last — with the PR sentence and the
    ticket left out as the job's `pr` and `ticket` (Start's checkboxes) say. `prSentence` there is the tail's delivery
    sentence on its own and `ticketText` the ticket's paragraphs, which the answer carries as `pr` and `ticket` for the
    box; `texts` holds every combination of the two. A message an agent settings' `ai.prompt` wrote has its prose in
    place of the tags, which no checkbox drops, so its `ticket` is empty. `branch-answer.js` there is cc-start's copy,
    for the answer to `cc.start.branch.ask`: `branchOf` runs `cc-task.mjs branch` with settings' `ai.branch` (one run of a
    fast agent, beside the issue's read, never behind it), and `agentBranch` checks it into a name git takes and publishes
    as `cc.start.branch` (`{id, name, error}`) — nothing at all once the dialog's ask has gone, which is how a
    request that is no longer wanted is skipped, nor for an item that carries its own branch name (`ownBranch`: a
    review's, a Linear issue's), which costs no run.
  - The setup command is `env ROOT_WORKTREE_PATH=<main checkout> sh -c '<worktree.setup>'` in the worktree, run as
    the new space's first tab: Start's jobs chain the agent after it, and `cc-new-menu` passes it as the worktree
    dialog's `argv` so a worktree made from the menu has it too. A setup that fails with an agent isn't followed by
    the agent; on its own it leaves the error on screen and the shell below it.
  - `sync.js`, unless settings' `sync.enabled` is false or in demo mode: backing off like GitHub up to `everyMin`
    (15), a round that set shared state or wrote its own file counting as one with something new; and at once on
    `cc-sync.refresh` (right after the round under way, if one is), one round at a time,
    `state.js`'s `syncPeers` merges shared `cc.stage`, `cc.parents` and `cc.parentsAt` (Linear, Jira, GitHub and
    review keys only) with this app's own `command-center-state.json` (`{version: 1, updatedAt, stage, parents,
    parentsAt}`), the same file on every `machines()` entry whose layout is ready (`readTextFile(path, {on})`), and
    every `*.json` in its own `command-center-peers/` (`fs.readdir`); the later entry per key, on a tie the one
    whose JSON sorts last. It sets what changed in shared state, writes its own file if it changed (`writeTextFile`,
    atomic, only over what was read), and pushes it to each of those machines whose copy is out of date:
    `cc-state.mjs` (Node) writes `<their app home>/command-center-peers/<hostname>-<hash of this app home>.json`
    with `hc file write --on` to a temp file and `hc exec --on -- mv -f` (in place where there is no `mv`). A
    machine's app home is `hosts.js`'s, asked once, with `node -e` there (`HERDR_APP_HOME`, else `~/.config/herdr-app`),
    then `sh`. Failures toast once per distinct error and machine, and count as rounds with nothing new.
- `cc-tasks`: `tasks.js` is plain JavaScript (`buildTasks`, tested by `node --test`); `main.js` draws it.
  `cc-task.mjs` (Node) makes the notes file, summarizes an agent's transcript, drafts a ticket, writes a first
  message, writes the branch name Start's field suggests and clears a summary. It always runs here; `on` names the
  machine a repo or agent is on. Its `read`
  (an agent's transcript digest from given cursors), `context` (last summary and notes) and `store` run there by
  `hc exec --on <m> -i -- node --input-type=module - <cmd> <json>` with its own source on stdin; `notes` and `clear`
  are sent there whole, as is the offer of a space's other note files and the rename of the one picked to the
  terminal's own name, so no file is listed or moved from here. Summarize reads each chosen agent (all readable ones, minus the addresses in localStorage
  `leftOut[task key]`), each from where its own last summary stopped, and runs one AI job per agent with new work,
  in parallel (`ask` spawns without blocking), then with several agents one more that compiles their summaries.
  It stores the compiled fields plus `parts: {agent address: {…its summary, label, name, branch, transcript,
  cursor}}`, keeping only agents still on the task; a new session in the same terminal updates that agent's part
  from its first line. An agent that can't be read, or whose run fails, keeps its last part and is named.
  The terminal id there is the address after its last `/`. `notesOf` takes a remote agent only when no agent here
  is in a repo, and only while its machine is reachable; its files are read with `readTextFile(path, {on})` each
  minute (no remote `watchFolder`), and Open notes is `tab.new` in that agent's space, or `space.new` on its machine
  once that space is gone; here it is `tab.new` in a space here (`open.js`). Both hand the editor `launch.js`'s argv,
  which closes the tab when it quits: `exec` on a Unix shell, the editor in a shell that exits after it on Windows.
  `noteArgv` takes that answer from `windowsHost()` here, and there from a remote machine's `uname -s`, asked once and
  cached (`shells.js`); an answer it doesn't give within 10 s leaves the argv bare — deliberately unlike `hosts.js`,
  which reads no answer as Unix, a tab left as a shell costing less than a note that doesn't open. The machine's spaces
  are read only after that answer, so one closed meanwhile gets a new space instead of a tab asked for by an id that is
  gone. Both send settings' `notes.editor`, so the editor has to be on the machine that opens it. The Properties row of
  the notes' path copies the prompt, `files.js`'s `promptOf` (tested by `node --test`) in this app's own clipboard,
  `cx.write_to_clipboard`, so nothing runs on that machine and the line is pasted where the work is: a path with `/` on
  every OS, and the file it names. The path is relative to the focused
  terminal's folder — the `cwd` of `panes()`' pane for the `pane` `focused()` names — while the notes are inside it, the
  test being a path prefix after both sides are spelled with `/` (`/repo/tasks-x` is not inside `/repo/tasks`) and
  without case on a Windows path; the text keeps the spelling the root has. No focused terminal, no `cwd` or notes
  outside it: the whole path, as before. Notes kept in Linear documents instead (`notes.documents`) are `docs.js`:
  `docOf` names the document a task's notes are in — the document titled `notes` in a Linear issue, else a child
  document under the organization's (a Jira project's name, a GitHub owner, a space's name) — and Linear's GraphQL API
  is called from here with `linear.apiKey`, read from the same settings file: shared state still carries no token. An
  agent on no task's child is titled with its machine and terminal, `d7l/t42`: `notes.machine` names this computer (no
  name, no title: the paths say what to set), and `notes.machines` maps another machine's hc name to its canonical one,
  so `{ "d7r": "d7l" }` puts both under `d7l`. The map is one way, and an unmapped machine keeps its hc name. The
  local file name stays `<space>-<terminal>.md`: it lives in one machine's checkout, where the id is unique.
  `notes` makes the documents as they are needed, or offers a terminal with none of its own the child documents of its
  space and renames the one picked into place — only a terminal's own, of its own machine or of no machine at all (one
  made before machines named them), and checked again when it is taken (still under
  the parent, still a terminal's, still titled what the row showed, the machine name still resolving to that title, not
  one another agent works in), since a rename here
  is final; `docread` reads one without making anything, and is what the panel shows each minute and after each action.
  Its notes are cached in the file a file-backed task's are in, at the same path: the panel paints that file first, and
  `docread` refreshes it from the document — `docs.js`'s `notesFrom` decides, from the file, the mark the last refresh
  left in `.agents/tasks/.doc/<name>.json` and the document, whether the file is the cache to write over (never when it
  holds notes the document does not, which is a conflict Upload settles). The document is read before the file, and
  `cc-task.mjs`'s `docwrite` does everything slow — the folders, the notes folder's exclude, the text written aside —
  before it checks the file, mark and draft it planned against, holds a lock beside the cache so one publisher has that
  check and its renames to itself, and links a new cache into place rather than replacing a file that appeared; a save
  made while Linear answers, or during the publish's own git work, is never written over. It writes where the file is,
  another machine's too. The mark carries the notes it belongs to (`lookup`), so a file carried over from other notes —
  the accepted owner/dash collision, or an identity changed under it — is never taken over and never uploaded; an
  upload leaves the file as the document's whole notes
  and the mark with it, a draft in a space's old file making a file of its own then (and staying the source if it was
  written in meanwhile), and an untouched cache is not uploaded again. A cache that cannot be written is the answer's
  `cacheError`, not a failed read. The panel keeps one task's notes and its last command's word under `files.js`'s `notesCacheId`: the document's own
  identity and team when the notes are documents — two tasks whose files would share `api-1` are different documents —
  else the file's. A GitHub file's name carries its owner (`alice-api-1.md`); a file an older rule left at that exact
  path is told by its generated title line (`# alice/api#1: …`): another identifier's is left alone and unused — including
  in file mode, where `ensureNotes` refuses to open it, the panel does not show it, `context` reads no summary notes
  from it and the Notes row offers no prompt for it (the row waits for the file's read, and Copy checks the file again
  where it is — `doccheck`, which reads `docfile` through `at` on the notes' machine — before writing anything) — this
  task's is its own (and is
  painted from disk before Linear answers, `files.js`'s `firstPaintFile`), and one without a GitHub title line is claimed
  only by the user (`docclaim`, a mark and nothing else) before it is shown or uploaded, bound to the text the read
  inspected so a file written since, or another task's recognizable file, is never claimed. The summary is kept apart, under `summaryCacheId`: it is written in the checkout of the lead agent
  (`.agents/tasks/.summary/<key>.json`), so it is the checkout's, not the notes' — a lead that moves to another
  checkout, or has none, shows no summary at all rather than the one left behind, and Clear always names the checkout
  the summary shown came from. A repo whose notes are documents is not watched: its notes are the file the document
  refreshes, read when the section is shown, and its summary is read again a minute after the last read. Every lookup is filtered by title where Linear allows it and follows `pageInfo`, so a document behind an
  organization's first page is still found. A document opens in Linear, not in the editor; the prompt the Properties row
  copies is its address; and a summary reads it when Summarize is pressed. `./docs.js` is imported dynamically, only in
  those handlers: a forwarded command is this file's own source run on another machine by `node --input-type=module -`,
  where a static import of a sibling module would be resolved against that machine's folder and fail before the command
  runs. `test/fake-linear.mjs` answers these queries in the tests (`--import`ed ahead of cc-task.mjs), pages them as
  Linear does, and throws on any it doesn't know, so no test reaches the real API. Each AI job — a task's summary, a ticket draft, an agent's first message, a
  branch name from a task's title — is one run without tools of the agent settings' `ai` entry that names it
  (`ai.summary`, `ai.ticket`, `ai.prompt`, `ai.branch`: `claude -p --json-schema`, `pi -p --no-session --no-tools`,
  or `opencode run --archived`), Claude Code with Haiku when nothing is set.
  A task's popup menu is the same mod, opened with `openOverlay({ kind: "popup", props: { menu: {…} } })`, and so
  is the link popup (`props: { link: {…} }`). Links are read from `terminals()`' `labels`.
  The stage chosen by hand is shared `cc.stage`, its `stage` the `id` settings' `stages` give it, or `auto` for a
  choice taken off with "Use its own stage"; the star is shared `cc.starred`. Notes and an
  issue's description go through
  `TextView.markdown`; the stored description is the 600-character list copy, so a capped one gets a trailing `…`.
- `cc-start`: `knownAgents()` for the agents; repos from `cc.repos`; the job goes to `cc.start.jobs`, with the chosen
  model, the level picked here as `effortPick` when one was (never from the `last` record, which keeps the agent and
  host alone) and the box's text as `message`, and the ask's id as `askId` only while it is still being read
  and the box is as it left it; step 1 asks `cc.start.branch.ask` once and polls `cc.start.branch` for the branch name a
  fast agent writes from the title (only for a name Start derives: `ownBranch` keeps a review's PR branch and a Linear
  issue's own), `branch.js`'s `branchAnswer` taking it only on that item, on that step, before the
  ask's deadline and while the field still holds the name it was given — `branch-answer.js` is its copy of cc-sync's,
  and `branch-answer.test.mjs` keeps the two alike as `effort.test.mjs` keeps `effort.js`; step 2
  asks `cc.start.ask` once and polls `cc.start.message` for its id, filling the box with it if it is as it left it.
- Herdr commands used: `layout.toggle`, `space.select`, `tab.select`, `pane.focus`, `space.new`, `tab.new`,
  `pane.split`, `terminal.open`. Shipped mods: `sheet-side`, `sheet-tabs`, `sheet-pane`, `files`, `changes`,
  `worktree`, `menu`, `new-menu`; icons from `workspace-chrome`.

## Watch out

- The Tasks pane exists only while this layout is the one Herdr shows, and Herdr remembers the shown layout in
  `shared("layout")`: a window on another layout has no Tasks column and no Tasks button, which reads as a mod that
  didn't load when it is nothing of the kind. Herdr also drops the window to `main` with an empty `errors` list when a
  layout it starts on has a block whose mod is gone — an update that replaces Herdr's mods can leave that gap — so
  `layout: main, errors: []` is a fallback too, not proof nothing failed. The column can also be hidden by a click or
  declared `"hidden": true` in the layout file (a saved click overrides the declared value either way); both survive
  restarts. A clone of the layout draws the same panes, so visibility is read from the shown layout's blocks and their
  effective hidden state (declared plus saved), never from its name. `herdr-app status` says which layout is shown and
  lists a mod the app couldn't load; `node install.mjs --check` says the same plus which mods this layout puts there
  aren't on screen and why, and checks the generated `cc-sheet-tabs` when the layout references it (Herdr's own `check`
  can't see the window); `layout.switch` (⌘⇧L) brings this one back, `layout.show {id}` a hidden block, and an install
  leaves the window's own choice alone, gates the layout write on every referenced mod loading, and leaves a linked mod
  path untraversed.
- A mod copy starts the first time its block shows. The fetcher and the job runner are in the strip, not the Tasks
  column, so hiding the column stops nothing.
- A dialog's tasks die with it: work that must outlive Start runs in `cc-sync`, asked through shared state, and is
  taken off the queue only when done. The first message is built when Start's second step opens, not when it starts: an
  ask whose dialog closed first is dropped after a minute, `cc.start.message` keeps the last answer (a dialog takes
  only the one with its own id, a build a newer ask overtook isn't published, and one build runs at a time, so the
  tracker and an AI prompt writer are never asked twice at once), and a dialog that waits a minute for it (five, with
  an AI prompt writer) leaves the box empty, which has Start read the issue itself.
- Shipped `sheet-tabs` draws buttons only for Files and Changes and hides the panel on a space switch when its
  child isn't one of them: Tasks is a column of its own, not a child of `panel-body`.
- `setShared` works in a `cx.spawn` task or a handler; spread the previous value first when publishing.
- The first tick must wait for the settings, or every source looks unconfigured.
- Set a label before closing the popup that asked for it (`await hc(...)` first): closing a copy stops its calls.
- Keep tokens out of shared state (and `shared.json`): publish only whether a source is ready.
- Sync one key's choice and its time together: shared state is read after every file and set before writing, with
  nothing awaited between, and `cc.parents` and `cc.parentsAt` are set back to back. Give every file one writer
  (an app's own file, and one file per peer in `command-center-peers/`): pull alone misses a computer that never
  added this one as a machine, and pushing into a shared file loses writes.
- Don't delete a synced choice: store the first stage you can move a task to and No parent (`{stage: "review"}`,
  `""`), or a later stage or parent on another host comes back. Sync only tracker keys: a `tab:` key is a core's own id.
- A stage is an `id`, not a name: `cc.stage` and the synced files keep it, and each app's `stages` gives it a name and
  a colour. Another app may have stages this one doesn't, so a stage's id is kept through a merge and cc-tasks puts a
  task in a stage it doesn't know in the first one (which is what a stage taken out of `stages` does, without writing
  over a choice another app still has). `auto` is the id a cleared choice keeps: `state.js`'s `STAGE` takes it like any
  other slug, so `normalize` keeps it, `merge` keeps the later `at` over it, and `nextStage` never drops it for not
  being a stage; cc-tasks' `stageOf` reads it as no choice, `resetStage` writes it for a parent whose last child moves
  away rather than the first stage (the task is without a choice, and one chosen In review would be a stage nobody
  picked), and it leaves an `auto` it finds as it is.
- Another app's file that doesn't parse or isn't version 1 is left out, never merged as empty; an app's own file
  only it writes, so one that doesn't parse is written over.
- `hc file` takes `~` literally, a Windows app home isn't under `~`, and `exec` has no stdin: ask each machine for
  its app home, and hand the helper what to write in a file under this app home.
- Match an issue key in a branch as a whole word (`sc-12` is not in `sc-123-…`), and GitHub numbers only in the
  issue's own repo, which for a fork is a remote other than origin.
- `gh api graphql` exits 1 when one aliased repo can't be seen, with the rest of the answer intact: read the
  answer, not the exit code. Fetch a PR's head without `+`, or a local branch of the same name loses its commits.
- Compare queued jobs by id: two reads of shared state are not the same objects.
- Agents differ in how they take a model, an effort level and a first message: most `--model <model> <message>`,
  OpenCode 2.4 `--prompt <message>` with a model only under `opencode mini`, and Claude Code's message after `--` (it is
  yours to edit, and one that starts with a dash mustn't turn into a flag), and `--permission-mode auto` before the
  rest: no dialog control sets it, and a job's `mode` field from when one did is ignored. An effort level is optional
  and never remembered: no suffix passes no flag, and `cc-sync/effort.js` is the table of supported flags and
  levels — Claude Code `--effort low|medium|high|xhigh|max`, pi `--thinking`
  with the same five, OpenCode none (its minimal interface has no effort or variant flag), and an agent with no row none
  either, rather than a guessed flag. Never clamp a level: one an agent doesn't name is not passed. Check `--help`
  before adding a row. A job's level comes from `jobEffort` (`agent-argv.js`), not from a field read straight off the
  job: `effortPick` is the dialog's own pick, while the older `effort` was written for every agent when only Claude
  Code's command used it, so a level left on a queued pi or OpenCode job stays out of its command rather than becoming
  a flag it never had (`test/agent-argv.test.mjs`).
- `exec` has no env option: pass variables with `env NAME=value sh -c …`. The setup's `sh` doesn't know shell
  functions or aliases, so the agent's command must be a program on the PATH.
- Launcher shells differ by host: Unix `exec` closes the tab on quit; Windows' PowerShell has no exec, so the menu,
  Open notes and the settings file run `Invoke-Expression "& 'prog' …; exit $LASTEXITCODE"` instead. A mod may not
  import another's file, so each keeps its own `launch.js` (`test/launch.test.mjs` keeps them alike), and so does
  `effort.js`: cc-sync's is the table the argv reads, and cc-start's copy identifies the model field's effort suffixes
  (`test/effort.test.mjs` keeps them alike). A remote host's
  OS is asked once with `uname -s` (no answer: Unix; cc-tasks' Open notes leaves the argv bare there instead, see
  above). Worktree setup on a Windows host is PowerShell text, wrapped
  the same way. Files here (the settings file, Open notes) get their tab in a space here, not the shown space when
  that is another machine's: each mod's own `open.js` (`test/open-here.test.mjs` keeps them alike) picks the shown
  space when it is here, else the first here, else a new space here (`space.new`'s `machine` empty, or a click would
  make it on the shown space's machine).
- Linear's personal API key goes in `Authorization` with no `Bearer`; GraphQL errors can come with HTTP 200.
  Jira Cloud search is `POST /rest/api/3/search/jql`; `openSprints()` errors on boards without sprints.
- `user-review-requested:@me` is direct requests; `review-requested:@me` includes teams (often dozens).
- Herdr's `fs/promises` reads only inside HOME and writes only under the app home.
- macOS only as built: `open`. Copying uses the first of `wl-copy`, `pbcopy`, `xclip` and `clip.exe`.

## Done when

- `node install.mjs` prints `ok` for `cc-start`, `cc-sync` and `cc-tasks`, and `herdr-app status` shows no errors and
  names this layout as the one shown — `node install.mjs --check` says so too, with the reason, for every mod it places
  that isn't on screen: the window on another layout, or its block hidden.
- `node --test` passes.
- `node scripts/preview.mjs` saves `.preview/preview.png` (the list: the active task highlighted In progress, two In
  review, one Ready, one Shipped, six To do) and `.preview/details.png` (ENG-412: its PR, two agents with the focused
  one marked, two notes, its
  goal, four plan steps and three decisions).
- Going to another agent's pane moves the highlight there and scrolls it into view; with Details shown, it shows
  that agent's task.
- ⌘⌥T or ⌘⌃T (Ctrl+Alt+T on Windows and Linux) and the Tasks button hide and show the Tasks column; the gear opens
  `command-center.json` in a new tab.
- The expand button in the Tasks header fills the terminal area with it; the same button, the Tasks button or
  ⌘⌥T or ⌘⌃T (Ctrl+Alt+T on Windows and Linux) while zoomed gives the terminals back, with the column at the width it
  had.
- With a Linear API key and Jira's site, email and token, their issues appear within a minute; a branch named
  after an issue puts its agent under that issue, and its open PR shows there.
