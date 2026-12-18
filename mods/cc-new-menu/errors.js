// A click handler that throws, or a spawned task that rejects, is lost: Herdr has nothing for either in
// `herdr-app status`, nothing in the window, so the click looks like it did nothing and the task dies without a trace.
// These wrappers catch it, post Herdr's notification (the toast the layout draws) and append the message and the stack
// to the mod's own log under the app home.
//
// A mod may not import another's file, so this one is in each of the five mods byte for byte, and test/errors.test.mjs
// keeps them alike.
//
// Each mod has a log of its own: five mods sharing one file would contend for it, and a report that lost every race
// would be gone. The same failure — the same message from the same place — is written at most once a minute, and one
// place says a failure on screen at most once a minute whatever its message, so a handler that throws on every render,
// or a task that throws in a loop, says so once and does not flood the window or the log. The count belongs to the
// loaded mod: a reload starts it again, and says the failure once more.

export const QUIET_MS = 60_000;
export const SITE_MS = 60_000;
export const PREVIEW = 240;
// The log keeps its last stretch, per mod, so a failure that keeps coming cannot grow it without bound.
const KEEP = 128 * 1024;
// The message a log entry keeps: the toast draws one line of it, the file is where the rest is looked up.
const MESSAGE = 4096;
// A report reads the file and then writes it only if it still holds what was read; one that lost the race reads again.
// A writer per reader is enough for them all to land, and two builds of a mod can report at once over a reload.
const ATTEMPTS = 8;

export const logFile = (mod) => `cc-errors-${mod}.log`;

// A field of a thrown value, which may not be an object at all, or may be one whose getter throws (a refused message,
// a proxy): what cannot be read is empty, never a second failure.
const field = (error, key) => {
  try { return error === null || error === undefined ? undefined : error[key]; } catch { return undefined; }
};
const printable = (value) => {
  try { return typeof value === "string" ? value : String(value ?? ""); } catch { return ""; }
};
// What the failure says: its message, or the value itself when it was thrown as one. A value with no message and no
// `toString` (an Object.create(null), say) is still reported, as one that cannot be printed.
const message = (error) => {
  const said = printable(field(error, "message")) || printable(error);
  return (said || "an error that cannot be printed").slice(0, MESSAGE);
};
const trace = (error) => printable(field(error, "stack"));

// The first frame of the stack that is not one of the wrappers below: where the failure was thrown. The engine puts its
// build's version in the path (`main.js?v=7`), and reloads the mods after every install: it is dropped, so the same
// failure in the next build still counts as the same one.
const where = (error) => {
  for (const line of trace(error).split("\n")) {
    const frame = line.trim();
    if (!frame.startsWith("at ") || frame.includes("errors.js")) continue;
    return frame.slice(3)
      .replace(/\?v=\d+/g, "")
      .replace(/\(([^)]*)\)/, (whole, path) => `(${path.replace(/^.*[\\/]mods[\\/]/, "")})`);
  }
  return "";
};
const entry = (kind, error, at, time) => {
  const head = `${new Date(time).toISOString()} ${kind}${at ? ` at ${at}` : ""}: ${message(error)}`;
  return `${head}\n${trace(error).trim()}\n\n`;
};

// The file's last `keep` characters, as whole entries from `before` plus the new one. The new entry is kept from its
// head, so a stack too large for the room loses its tail, never the line that says what failed.
const merged = (before, text, keep) => {
  if (text.length >= keep) return text.slice(0, keep);
  const held = before ?? "", room = keep - text.length;
  if (held.length <= room) return held + text;
  const cut = held.slice(-room), sep = cut.indexOf("\n\n");
  return (sep < 0 ? "" : cut.slice(sep + 2)) + text;
};

// `readText` and `writeText` are Herdr's readTextFile and writeTextFile: the write is taken only if the file still
// holds what was read, so a report that lost the race reads again and adds to the newer file.
export function guarded({ notify, appHome, mod, readText, writeText, now = Date.now, quietMs = QUIET_MS, siteMs = SITE_MS, keep = KEEP }) {
  const told = new Map();
  const shown = new Map();
  // This mod's reports are written one after the other.
  let writing = Promise.resolve();
  const pending = new Set();
  const file = () => `${appHome()}/${logFile(mod)}`;

  const remember = async (path, text) => {
    for (let tries = 0; tries < ATTEMPTS; tries++) {
      const before = await readText(path).catch(() => null);
      try { await writeText(path, merged(before, text, keep), before); return true; } catch { /* another report wrote first */ }
    }
    return false;
  };
  const remembered = (path, text) => {
    const attempt = writing.then(() => remember(path, text));
    writing = attempt.catch(() => false);
    return attempt;
  };

  const report = async (kind, error) => {
    const said = message(error), at = where(error), time = now();
    const key = `${said}\n${at}`;
    for (const [seen, when] of told) if (time - when >= quietMs) told.delete(seen);
    if (told.has(key)) return;
    told.set(key, time);
    for (const [seen, when] of shown) if (time - when >= siteMs) shown.delete(seen);
    const toast = !(shown.has(at) && time - shown.get(at) < siteMs);
    if (toast) shown.set(at, time);
    // Whether the line really landed is said in the notification, so one that did not cannot look recorded.
    const written = await remembered(file(), entry(kind, error, at, time));
    if (!toast) return;
    try {
      notify({
        title: kind === "click" ? "Command Center: a click failed" : "Command Center: a background task failed",
        body: `${said.slice(0, PREVIEW)} — ${written ? "recorded in" : "could not be recorded in"} ${file()}`,
        level: "error",
        timeout: 20_000,
      });
    } catch { /* no window to show it in: the file still has it */ }
  };

  const say = (kind, error) => {
    const reported = report(kind, error).catch(() => { /* a report that cannot be made must not break the click */ });
    pending.add(reported);
    reported.then(() => pending.delete(reported), () => pending.delete(reported));
  };

  // The handler's own answer is returned unchanged, so a click that works does exactly what it did before; a failure,
  // thrown now or the rejection of a promise the handler returns, is the only thing taken. Herdr reports neither.
  const click = (handler) => function (...args) {
    try {
      const answer = handler.apply(this, args);
      if (!answer || typeof answer.then !== "function") return answer;
      return answer.then(null, (error) => { try { say("click", error); } catch { /* reporting must not break the click */ } });
    } catch (error) {
      try { say("click", error); } catch { /* reporting must not break the click */ }
    }
  };

  // `cx.spawn` adopts the body's promise and writes a rejection to the app's own log; nothing in the window or
  // `herdr-app status` shows it. This keeps the Task `cx.spawn` hands back, reports the rejection above, and lets it go
  // on to `cx.spawn`, whose own line it had before, so nothing that was written down is taken away.
  const spawn = (cx, body) => cx.spawn(async (task) => {
    try { return await body(task); } catch (error) {
      // The original rejection goes on whatever the report does: a report can add to the failure, never replace it.
      try { say("task", error); } finally { throw error; }
    }
  });

  // Resolves once every report started so far has been written and shown: a test's way to the file and the window.
  const settled = () => Promise.all([...pending]).then(() => undefined, () => undefined);

  return { click, spawn, settled };
}
