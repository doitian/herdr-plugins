// Start work on a task: pick the host, the repo, the agent and its model, and cc-sync does the rest in the background
// (a worktree on the task's branch, its setup, the whole issue as the agent's first message). props: { item, overlay }
// The first message is shown in step 2 as cc-sync builds it — the issue read just now, in Linear's prompt format — so
// that you can edit it before Start: the job carries what you leave in the box.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { spaces, panes, props, theme, knownAgents, closeOverlay, shared, setShared, home, appHome, notify, readTextFile, machines, settings } from "herdr";

const SHELL = { key: "shell", name: "Shell", run: null };
const MODES = [{ id: "plan", label: "Plan mode" }, { id: "auto", label: "Auto mode" }, { id: "manual", label: "Ask first" }];
// The models to offer when settings name none: Claude Code's aliases for its latest ones.
const MODELS = { claude: ["fable", "opus", "sonnet", "haiku"] };
const SOURCE = { linear: "Linear", jira: "Jira", github: "GitHub", review: "GitHub" };

const tilde = (p) => p.replace(home(), "~");
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
const shortTitle = (s) => s.split(/\s+/).reduce((acc, w) => (acc.length + w.length < 26 ? `${acc} ${w}`.trim() : acc), "");
const label = (item) => (item.repo ? `${item.repo.split("/").pop()}#${item.number}` : item.identifier);
const saved = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };

// install.mjs gives the new-tab menu's apps (Lazygit, Neovim, ...) programs.json entries too, so they count as
// "installed agents"; what starts work on a task leaves them out.
async function menuApps() {
  try { return new Set(JSON.parse((await readTextFile(`${appHome()}/command-center-programs.json`)) ?? "{}").apps ?? []); }
  catch { return new Set(); }
}

// A review is checked out on the PR's own branch; a Linear issue brings its branch name; the rest get one.
const branchOf = (item) => item.provider === "review" ? item.branch
  : item.branchName || `${item.provider === "github" ? item.number : item.identifier.toLowerCase()}-${slug(item.title)}`;

// A GitHub issue or PR names its repo. Otherwise the repo whose name appears in the issue's project or title
// (inbound-se for "… Inbound SE"); longest wins.
function suggest(item, repos) {
  if (item.repo) return repos.find((r) => (r.slugs ?? []).some((slug) => slug.toLowerCase() === item.repo.toLowerCase())) ?? null;
  const text = ` ${`${item.project ?? ""} ${item.title}`.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return repos.filter((r) => r.name.length >= 4 && text.includes(` ${r.name.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `))
    .sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

// The repos Start can pick, on this computer and on each machine Herdr reaches: the repos open as spaces (the shown
// one's first), then every repo cc-sync found under the folders (a remote's own settings'). A repo is its main
// checkout, whichever of its worktrees is open: a new worktree's branch starts from the main checkout's HEAD.
function repoList() {
  const known = shared("cc.repos") ?? {}, byMain = new Map(), key = (machine, root) => `${machine ?? ""}:${root}`;
  for (const s of [...spaces()].sort((a, b) => Number(b.active) - Number(a.active))) {
    const tabs = new Set(s.tabs.map((t) => t.id));
    for (const p of panes()) {
      const repo = tabs.has(p.tab) && p.cwd ? known.byCwd?.[`${s.machine ? `${s.machine}:` : ""}${p.cwd}`] : null;
      if (!repo) continue;
      const at = key(s.machine, repo.main);
      const entry = byMain.get(at) ?? { root: repo.main, name: repo.name, slugs: repo.slugs, machine: s.machine ?? null, open: true, space: null };
      // "New tab in the repo" goes to the space that is on the main checkout itself.
      if (repo.root === repo.main) entry.space ??= s.id;
      byMain.set(at, entry);
    }
  }
  for (const r of known.list ?? []) {
    const at = key(r.machine, r.root);
    if (!byMain.has(at)) byMain.set(at, { root: r.root, name: r.name, slugs: r.slugs, machine: r.machine ?? null, open: false, space: null });
  }
  return [...byMain.values()];
}

export default class Start extends View {
  init(_props, cx) {
    const item = props()?.item;
    if (!item) return;
    const last = saved("last", {});
    this.where = "worktree";
    this.step = 1;
    this.agent = last.agent ?? "claude";
    this.mode = last.mode ?? "plan";
    // Start where you are: the space you are in, else the host you started on last.
    const active = spaces().find((s) => s.active);
    this.host = active ? active.machine ?? "" : typeof last.host === "string" ? last.host : "";
    this.models = saved("models", {});
    this.move = (item.provider === "linear" || item.provider === "jira") && item.stateType !== "started";
    this.agents = [{ key: "claude", name: "Claude Code", run: ["claude"] }, SHELL];
    this.repo = null;
    this.query = "";
    this.filter = InputState.new({ placeholder: "Filter repos" });
    this.filter.on("change", (_e, cx) => { this.query = this.filter.value().trim().toLowerCase(); cx.notify(); });
    this.model = InputState.new({ placeholder: "the agent's default", value: this.models[this.agent] ?? "" });
    this.model.on("change", (_e, cx) => { this.models[this.agent] = this.model.value().trim(); cx.notify(); });
    this.message = TextareaState.new({ rows: 12, placeholder: "Reading the issue…" });
    // The box is the message, so the tick that adds or drops its PR sentence is drawn from what is in it.
    this.message.on("change", (_e, cx) => cx.notify());
    this.pr = "";
    // Whether the box holds cc-sync's answer yet: "asking", "done" or "failed" (Start reads the issue itself then).
    this.messageState = "asking";
    this.messageError = "";
    this.reqId = "";
    this.drafted = ""; // the text the last answer wrote, so what you typed is told apart
    this.askedWhere = ""; // the destination that draft was built for
    // Scrolling needs a height and the content-sized box never scrolls, so the fields measure themselves: laid out to
    // their content at first (a short step keeps the dialog small), and once they fill the room the window leaves they
    // take exactly that and scroll. They measure when their box is laid out or changes size (fit()).
    this.fields = ScrollHandle.new();
    this.fieldsFit = true;
    this.handle = cx.focus_handle();
    this.asked = 0;
    cx.spawn(async (cx) => {
      setShared("cc.repos.scan", Date.now());
      await this.loadAgents(this.host);
      cx.notify();
    });
  }

  fit(cx) {
    if (!this.fieldsFit) return;
    const measured = Math.round(this.fields.content_size().height);
    if (measured < 1 || measured < this.cap() - 1) return;
    this.fieldsFit = false;
    cx.notify();
  }

  // The tallest the fields may be: Herdr stops a dialog 8% short of the window's top and bottom, and the title and
  // the buttons around them take about 180 px. Viewport sizes are at zoom 1.
  cap() {
    const room = window.viewport_size().height / (Number(settings()?.zoom) || 1);
    return Math.max(80, Math.round(room * 0.84) - 180);
  }

  // The agents installed on the host the work starts on: knownAgents asks that machine's own shell. A machine that
  // didn't answer, or has none installed, leaves this computer's list. Only the latest ask counts, so an answer for a
  // host that is no longer picked is dropped.
  async loadAgents(host) {
    const mine = ++this.asked;
    const menu = await menuApps();
    const found = (await knownAgents(host ? { on: host } : undefined).catch(() => [])).filter((a) => a.installed && !menu.has(a.key));
    if (mine !== this.asked) return;
    if (found.length) {
      this.agents = [...found.map((a) => ({ key: a.key, name: a.name, run: a.run })), SHELL];
      if (!this.agents.some((a) => a.key === this.agent)) this.pick(this.agents[0].key);
      return;
    }
    if (host) await this.loadAgents("");
  }

  pick(agent) {
    this.agent = agent;
    this.model.set_value(this.models[agent] ?? "");
  }

  // The message is built where the tokens are (cc-sync): the dialog asks for it when step 2 opens and polls for the
  // answer, since a dialog's own tasks run only while it is open. Coming back to the step after a change of
  // destination asks again, unless you have edited the box: then your words are the message. A read that fails, or an
  // agent settings' ai.prompt names that takes its time, leaves the box as it is and Start leaves cc-sync to read the
  // issue when it starts.
  ask(cx) {
    // One ask per destination, and one more after a read that failed; none once you have edited the box: your words
    // are the message then.
    const asked = this.reqId && this.askedWhere === this.where && this.messageState !== "failed";
    if (asked || !this.untouched()) return;
    // What the last draft wrote goes (your own words stay, above), so a Start before this answer arrives sends nothing
    // rather than the other destination's message.
    if (this.drafted) {
      this.message.set_value("");
      this.drafted = "";
    }
    const item = props().item, writer = shared("cc.settings")?.ai?.prompt?.agent, wait = writer ? 300_000 : 60_000;
    const id = `${Date.now()}-${item.identifier}`;
    this.reqId = id;
    this.askedWhere = this.where;
    this.messageState = "asking";
    // `until`: how long this dialog waits for it, so that cc-sync keeps an ask that queued behind a slow build.
    setShared("cc.start.ask", { id, at: Date.now(), until: Date.now() + wait, item, branch: this.where === "worktree" ? branchOf(item) : "" });
    cx.spawn(async (cx) => {
      for (let waited = 0; waited < wait; waited += 250) {
        // A destination that changed meanwhile has asked again: that answer is the one to show.
        if (this.reqId !== id) return;
        const answer = shared("cc.start.message");
        if (answer?.id === id) {
          // An answer with a fallback message shows it, but counts as a failed read: going back asks again.
          this.messageState = answer.message && !answer.error ? "done" : "failed";
          this.messageError = answer.error ?? "";
          this.pr = answer.pr ?? "";
          // Anything typed while the issue was being read stays: it is the message now.
          if (answer.message && this.untouched()) {
            this.message.set_value(answer.message);
            this.drafted = answer.message;
          }
          return cx.notify();
        }
        await cx.sleep(250);
      }
      if (this.reqId !== id) return;
      this.messageState = "failed";
      cx.notify();
    });
  }

  // Whether the box still holds what the last answer wrote.
  untouched() {
    return this.message.value().trim() === this.drafted.trim();
  }

  // The PR sentence in the prompt, on or off: the box is the message, so this changes its text, and a tick drawn from
  // the text says which it is. A box you edited stays edited, so a change of destination won't refill it over this.
  togglePr() {
    if (!this.pr) return;
    const text = this.message.value(), drop = text.includes(this.pr);
    const next = drop ? text.replace(this.pr, "").replace(/\n{3,}/g, "\n\n").trimEnd()
      : [text.trimEnd(), this.pr].filter(Boolean).join("\n\n");
    if (this.untouched()) this.drafted = next;
    this.message.set_value(next);
  }

  // What the box holds, said under it.
  messageNote(item) {
    const what = item.provider === "review" ? "pull request" : "issue";
    if (this.messageState === "asking") return `Reading the ${what}…`;
    if (this.messageError) return `Couldn't read the ${what}: ${this.messageError}`;
    if (this.messageState === "failed") return `Couldn't read the ${what} here; Start reads it again.`;
    return this.agent === "shell" ? "Copied to the clipboard when the shell opens; edit it as you like." : "The message as the agent gets it; edit it as you like.";
  }

  start(repo) {
    const item = props().item, key = `${item.provider}:${item.identifier}`;
    const jobs = shared("cc.start.jobs") ?? [];
    closeOverlay(props().overlay);
    if (jobs.some((j) => `${j.item.provider}:${j.item.identifier}` === key))
      return notify({ title: `${label(item)} is already on its way`, level: "info", timeout: 4000 });
    const agent = this.agents.find((a) => a.key === this.agent), model = (this.models[this.agent] ?? "").trim();
    localStorage.setItem("last", JSON.stringify({ agent: this.agent, mode: this.mode, host: repo.machine ?? "" }));
    localStorage.setItem("models", JSON.stringify(this.models));
    setShared("cc.start.jobs", [...jobs, { id: `${Date.now()}-${key}`, at: Date.now(), item, where: this.where, machine: repo.machine ?? null, repoRoot: repo.root, space: repo.space ?? null,
      branch: branchOf(item), name: `${label(item)} ${shortTitle(item.title)}`, agent: agent?.run ? { key: agent.key, run: agent.run } : null, mode: this.mode, model, message: this.message.value().trim(),
      // The ask only while it is still being read, and the box is as it left it: a box you emptied, or a draft of the
      // other destination, must not come back from the answer it already got.
      askId: this.messageState === "asking" && this.untouched() ? this.reqId : "", move: this.move }]);
    const host = repo.machine ? ` on ${repo.machine}` : "";
    notify({ title: `Starting ${label(item)}`, body: this.where === "worktree" ? `A worktree of ${repo.name} on ${branchOf(item)}${host}` : `A tab in ${repo.name}${host}`, level: "info", timeout: 5000 });
  }

  render() {
    const t = theme();
    const item = props()?.item;
    if (!item) return div();
    const all = repoList();
    // The machines Herdr reaches, this computer first: a worktree can be made and an agent started on any of them.
    const hosts = ["", ...machines().filter((m) => m.name && m.layout === "ready").map((m) => m.name)];
    const host = hosts.includes(this.host) ? this.host : "";
    const repos = all.filter((r) => (r.machine ?? "") === host), suggested = suggest(item, repos);
    // Your pick, else the suggestion, else the first: the list fills in as cc-sync scans.
    const repo = repos.find((r) => r.root === this.repo) ?? suggested ?? repos[0] ?? null;
    const shown = repos.filter((r) => !this.query || r.name.toLowerCase().includes(this.query) || r.root.toLowerCase().includes(this.query));
    const model = this.models[this.agent] ?? "";
    // Settings' `models` lists the ones you use, per agent, by its key ("claude") or its name here ("Claude Code").
    const agent = this.agents.find((a) => a.key === this.agent), listed = shared("cc.settings")?.models ?? MODELS;
    const names = [this.agent, agent?.name ?? ""].map((n) => n.toLowerCase());
    const offered = [...new Set(Object.entries(listed).filter(([name, list]) => names.includes(name.toLowerCase()) && Array.isArray(list)).flatMap(([, list]) => list.map(String)))];
    // A worktree on another machine is set up with that machine's own command, which cc-sync publishes as "cc.hosts".
    const remote = host ? shared("cc.hosts")?.[host] : null;
    const setup = String((remote?.setup ?? shared("cc.settings")?.worktree?.setup) ?? "").trim();
    const setupNote = remote?.error ? "; its settings can't be read there" : setup ? `; set up with ${setup}` : "";
    const path = (r) => (r.machine ? r.root : tilde(r.root));
    // Two steps: where the work starts, then who does it. Each one scrolls when the window is too short for it.
    const summary = !repo ? "Pick a repo"
      : this.where === "worktree" ? `Branch ${branchOf(item)}, in a new space${host ? ` on ${host}` : ""}${setupNote}`
      : `In ${path(repo)}, on the branch it has checked out${repo.space ? "" : ", as a new space"}`;
    const cap = this.cap();

    const heading = (text) => div().pt(14).pb(6).text_size(11).font_medium().text_color(t.dim).child(text);
    const seg = (id, options, value, pick) => h_flex().p(3).gap(2).rounded(8).bg(t.background).border_1().border_color(t.border).children(options.map((o) =>
      div().id(`${id}-${o.id}`).flex_1().py(6).rounded(6).text_center().text_size(12.5).cursor_pointer()
        .bg(value === o.id ? t.selected : t.background).text_color(value === o.id ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { pick(o.id, cx); cx.notify(); }).child(o.label)));
    const button = (id, text, primary, action, enabled = true) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).opacity(enabled ? 1 : 0.5)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(enabled ? 0.88 : 0.5)).on_click((_e, cx) => enabled && action(cx)).child(text);
    // A tick and its label: what the message carries, or which tracker move it asks for.
    const tick = (id, top, text, on, action) => h_flex().id(id).pt(top).gap(8).items_center().cursor_pointer()
      .on_click((_e, cx) => { action(); cx.notify(); })
      .child(div().size(14).rounded(3).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
        .text_size(10).text_color(t.accent_foreground).text_center().child(on ? "✓" : ""))
      .child(div().text_size(12.5).child(text));
    // A step's content is laid out afresh: it fits again until it says otherwise.
    const go = (step, cx) => { this.step = step; this.fieldsFit = true; if (step === 2) this.ask(cx); cx.notify(); };

    return v_flex().id("cc-start").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .w_full().p(20).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(12).text_color(t.accent).child(label(item)))
        .child(div().text_size(11.5).text_color(t.dim).child([item.provider === "review" ? "Review requested" : SOURCE[item.provider], item.state, item.project].filter(Boolean).join(" · ")))
        .child(div().flex_1()).child(div().text_size(11).text_color(t.dim).child(`Step ${this.step} of 2`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(6).text_size(16).font_semibold().child(item.title))
      // One id per step: a step's box reports its first size, even when it is the size the last step's was.
      .child((this.fieldsFit ? v_flex().max_h(cap) : v_flex().h(cap)).id(`cc-start-fields-${this.step}`).on_size_change((_size, cx) => this.fit(cx))
        .pr(9).overflow_y_scrollbar().track_scroll(this.fields)
        .when(this.step === 1, (el) => el
          .child(heading("WHERE"))
          .child(seg("where", [{ id: "worktree", label: "New worktree" }, { id: "tab", label: "New tab in the repo" }], this.where, (v) => { this.where = v; }))
          .when(hosts.length > 1, (el) => el
            .child(heading("HOST"))
            .child(seg("host", hosts.map((m) => ({ id: m || "local", label: m || "This computer" })), host || "local", (v, cx) => {
              this.host = v === "local" ? "" : v;
              this.repo = null;
              // That machine's own agents, with this computer's list meanwhile.
              cx.spawn(async (cx) => { await this.loadAgents(this.host); cx.notify(); });
            })))
          .child(Input.new(this.filter).mt(8).h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5))
          // overflow_y_scrollbar() would wrap the list and clip its border, so the frame and the scrolling list are separate.
          .child(div().mt(8).h(150).flex_none().relative().rounded(8).border_1().border_color(t.border).bg(t.background).overflow_hidden()
            .child(v_flex().id("repo-list").absolute().inset_0().overflow_y_scroll().p(4).gap(1)
              .children(shown.map((r, n) => h_flex().id(`repo-${n}`).flex_none().h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
                .bg(repo === r ? t.selected : t.background).hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => { this.repo = r.root; cx.notify(); })
                .child(div().flex_none().text_size(12.5).text_color(repo === r ? t.foreground : t.muted).child(r.name))
                .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(path(r)))
                .when(Boolean(r.open), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.done).child("open")))
                .when(suggested === r, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.accent).child("suggested")))))
              .when(!repos.length, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child("Looking for repos… Open one as a space, or list folders in settings' repoRoots."))))
            .child(Scrollbar.vertical("repo-list").absolute().inset_0()))
          .child(div().pt(6).text_size(11.5).text_color(t.dim).child(summary)))
        .when(this.step === 2, (el) => el
          .child(heading("AGENT"))
          .child(seg("agent", this.agents.map((a) => ({ id: a.key, label: a.name })), this.agent, (v) => this.pick(v)))
          .when(this.agent === "claude", (el) => el.child(div().pt(8)).child(seg("mode", MODES, this.mode, (v) => { this.mode = v; })))
          .when(this.agent !== "shell", (el) => el
            .child(h_flex().pt(8).gap(6).items_center()
              .child(div().flex_none().text_size(12).text_color(t.muted).child("Model"))
              .child(Input.new(this.model).flex_1().h(30).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5)))
            .when(this.agent === "opencode" && Boolean(model), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.dim)
              .child("OpenCode takes a model only in its minimal interface, so this starts `opencode mini`.")))
            .when(offered.length > 0, (el) => el.child(h_flex().pt(6).gap(6).flex_wrap()
              .children(offered.map((m, n) => div().id(`model-${n}`).flex_none().px(8).py(4).rounded(6).border_1().text_size(12).cursor_pointer()
                .border_color(model === m ? t.accent : t.border).text_color(model === m ? t.accent : t.muted).hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => { this.models[this.agent] = model === m ? "" : m; this.model.set_value(this.models[this.agent]); cx.notify(); }).child(m))))))
          .child(heading(this.agent === "shell" ? "PROMPT, COPIED WHEN THE SHELL OPENS" : "FIRST MESSAGE"))
          .child(div().h(240).px(10).py(8).rounded(8).border_1().border_color(t.input).bg(t.background).child(Textarea.new(this.message).size_full().text_size(12.5)))
          .child(div().pt(6).text_size(11.5).text_color(this.messageError || this.messageState === "failed" ? t.blocked : t.dim).child(this.messageNote(item)))
          .when(Boolean(this.pr), (el) => el.child(tick("pr", 10, "Open a PR when done", this.message.value().includes(this.pr), () => this.togglePr())))
          .when(item.provider === "linear" || item.provider === "jira", (el) => el.child(tick("move", 14, `Move ${item.identifier} to In Progress`, this.move, () => { this.move = !this.move; })))
          .child(div().pt(14).text_size(11.5).text_color(t.dim).child(summary))))
      .child(h_flex().pt(18).gap(8).items_center()
        .child(div().flex_1().text_size(11.5).text_color(t.dim).child("Starts in the background; a toast says when it's ready"))
        .child(button("cs-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .when(this.step === 2, (el) => el.child(button("cs-back", "Back", false, (cx) => go(1, cx))))
        .child(this.step === 1 ? button("cs-next", "Next", true, (cx) => go(2, cx)) : button("cs-start", "Start", true, () => this.start(repo), Boolean(repo))));
  }
}
