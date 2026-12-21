// The Standup dialog's tracker side, since the tokens are here. It asks in shared "cc.worklog.request" ({ id, keys,
// linear, since }) which Jira tickets (`keys`) track time, are assigned to you and what you logged on them since then,
// and the title, link and labels of the Linear tickets the sidebar doesn't list (`linear`), answered in "cc.worklog.meta" ({ id, ready,
// error, issues, linear }); and posts work to log in "cc.worklog.jobs" ([{ id, key, seconds, started, comment }]), each answered in
// "cc.worklog.results" by its id. A job leaves the queue before it is sent: one that fails half way is reported, never
// sent again, and logWork skips a worklog you already have, so nothing is logged twice.

import { shared, setShared, notify } from "herdr";
import { timeInfo, logWork } from "./jira.js";
import { issuesByKey } from "./linear.js";

const JOBS = "cc.worklog.jobs";
const RESULTS = "cc.worklog.results";
const KEEP = 50;
const ready = (s) => s.jira.enabled !== false && Boolean(s.jira.site && s.jira.email && s.jira.apiToken);
// As Jira writes a duration, and as the dialog does (cc-tasks/standup.js): 1h 30m.
const duration = (seconds) => {
  const minutes = Math.round(seconds / 60), h = Math.floor(minutes / 60), m = minutes % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
};

export class WorklogJobs {
  constructor(spawn) { this.spawn = spawn; this.running = false; this.asked = shared("cc.worklog.request")?.id ?? null; }

  check(cx, host) {
    this.meta(cx, host);
    const job = (shared(JOBS) ?? [])[0];
    if (this.running || !job) return;
    this.running = true;
    setShared(JOBS, (shared(JOBS) ?? []).filter((j) => j.id !== job.id));
    this.spawn(cx, async (cx) => {
      let result;
      try {
        if (!ready(host.settings)) throw new Error("Jira isn't configured");
        const done = await logWork(host.settings.jira, job.key, job);
        result = { ok: true, skipped: Boolean(done.skipped) };
        notify({ title: done.skipped ? `${job.key} already had ${duration(job.seconds)} logged` : `${duration(job.seconds)} logged on ${job.key}`, level: "success", timeout: 6000 });
      } catch (e) {
        result = { ok: false, error: String(e?.message ?? e).slice(0, 300) };
        notify({ title: `Time wasn't logged on ${job.key}`, body: result.error, level: "error", timeout: 20_000 });
      }
      const all = { ...(shared(RESULTS) ?? {}), [job.id]: { ...result, key: job.key, at: Date.now() } };
      setShared(RESULTS, Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP)));
      this.running = false;
      cx.notify();
    });
  }

  meta(cx, host) {
    const asked = shared("cc.worklog.request");
    if (!asked?.id || asked.id === this.asked) return;
    this.asked = asked.id;
    this.spawn(cx, async () => {
      const s = host.settings, wanted = asked.linear ?? [];
      const linear = wanted.length && s.linear.enabled !== false && s.linear.apiKey ? await issuesByKey(s.linear.apiKey, wanted).catch(() => ({})) : {};
      if (!ready(s)) return setShared("cc.worklog.meta", { id: asked.id, ready: false, issues: {}, linear });
      try {
        const { issues } = (asked.keys ?? []).length ? await timeInfo(s.jira, asked.keys, asked.since ?? 0) : { issues: {} };
        setShared("cc.worklog.meta", { id: asked.id, ready: true, issues, linear });
      } catch (e) {
        setShared("cc.worklog.meta", { id: asked.id, ready: true, issues: {}, linear, error: String(e?.message ?? e).slice(0, 200) });
      }
    });
  }
}
