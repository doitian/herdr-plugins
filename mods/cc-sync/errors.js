// A click handler that throws, or a spawned task that rejects, is lost: Herdr has nothing for either in
// `herdr-app status`, nothing in the window, so the click looks like it did nothing and the task dies without a trace.
// These wrappers catch it, post Herdr's notification (the toast the layout draws) and append the message and the stack
// to <app home>/cc-errors.log.
//
// A mod may not import another's file, so this one is in each of the five mods byte for byte, and test/errors.test.mjs
// keeps them alike.
//
// The same failure — the same message from the same place — is shown and written at most once a minute, so a handler
// that throws on every render, or a task that throws in a loop, says so once and does not flood the window or the log.
// The count belongs to the loaded mod: a reload starts it again, and says the failure once more.

export const QUIET_MS = 60_000;
export const LOG = "cc-errors.log";
// The log keeps its last stretch, so a failure that keeps coming cannot grow it without bound.
const KEEP = 128 * 1024;

// The first frame of the stack that is not one of the wrappers below: where the failure was thrown. The engine puts its
// build's version in the path (`main.js?v=7`), and reloads the mods after every install: it is dropped, so the same
// failure in the next build still counts as the same one.
const where = (error) => {
  for (const line of String(error?.stack ?? "").split("\n")) {
    const frame = line.trim();
    if (!frame.startsWith("at ") || frame.includes("errors.js")) continue;
    return frame.slice(3)
      .replace(/\?v=\d+/g, "")
      .replace(/\(([^)]*)\)/, (whole, path) => `(${path.replace(/^.*[\\/]mods[\\/]/, "")})`);
  }
  return "";
};
const reason = (error) => (typeof error === "string" ? error : String(error?.message ?? error ?? "no error")).slice(0, 240);
const entry = (kind, error, at, time) => `${new Date(time).toISOString()} ${kind}${at ? ` at ${at}` : ""}: ${reason(error)}\n${String(error?.stack ?? "").trim()}\n\n`;

// `read` and `write` are Herdr's readTextFile and writeTextFile: the write is taken only if the file still holds what
// was read, so a failure from another mod is not overwritten, and one that lost the race reads again and adds to it.
export function guarded({ notify, appHome, read, write, now = Date.now, quietMs = QUIET_MS, keep = KEEP }) {
  const told = new Map();
  // This mod's reports are written one after the other; another mod's are met by the read-and-compare above.
  let writing = Promise.resolve();
  const file = () => `${appHome()}/${LOG}`;

  const append = async (path, text) => {
    for (let tries = 0; tries < 4; tries++) {
      const before = await read(path).catch(() => null);
      let next = `${before ?? ""}${text}`;
      if (next.length > keep) {
        const cut = next.slice(next.length - keep);
        next = cut.slice(Math.max(0, cut.indexOf("\n") + 1));
      }
      try { await write(path, next, before); return; } catch { /* another report wrote first: read it and add to that */ }
    }
  };

  const remember = (text) => {
    const attempt = writing.then(() => append(file(), text));
    writing = attempt.catch(() => null);
    return attempt;
  };

  const say = (kind, error) => {
    const message = reason(error), at = where(error), key = `${message}\n${at}`, time = now();
    for (const [seen, when] of told) if (time - when >= quietMs) told.delete(seen);
    if (told.has(key)) return;
    told.set(key, time);
    remember(entry(kind, error, at, time)).catch(() => { /* a log that cannot be written must not break the click */ });
    try {
      notify({
        title: kind === "click" ? "Command Center: a click failed" : "Command Center: a background task failed",
        body: `${message} — recorded in ${file()}`,
        level: "error",
        timeout: 20_000,
      });
    } catch { /* no window to show it in: the log still has it */ }
  };

  // The handler's own answer is returned unchanged, so a click that works does exactly what it did before; a failure,
  // thrown now or the rejection of a promise the handler returns, is the only thing taken. Herdr reports neither.
  const click = (handler) => function (...args) {
    try {
      const answer = handler.apply(this, args);
      if (!answer || typeof answer.then !== "function") return answer;
      return answer.then(null, (error) => { say("click", error); });
    } catch (error) {
      say("click", error);
    }
  };

  // `cx.spawn` adopts the body's promise and writes a rejection to the app's own log; nothing in the window or
  // `herdr-app status` shows it. This keeps the Task `cx.spawn` hands back, reports the rejection above, and lets it go
  // on to `cx.spawn`, whose own line it had before, so nothing that was written down is taken away.
  const spawn = (cx, body) => cx.spawn(async (task) => {
    try { return await body(task); } catch (error) { say("task", error); throw error; }
  });

  // Resolves once every report started so far has been written, or given up on: a test's way to the file.
  const settled = () => writing.then(() => undefined, () => undefined);

  return { click, spawn, settled };
}
