// node --test
// Where ⌘P lands: the picker mod's on macOS, where Herdr's own picker moves to a key of its own first, and Ctrl+Shift+K
// on Windows and Linux, where Herdr's picker is not touched. A key of the person's own is never clobbered, and an
// uninstall gives back what the install took.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { POSIX, appHome, install, read, uninstall } from "./install-home.mjs";

const PICKER = "mod.open:cc-picker";
const HERDR_PICKER = "mod.open:picker";
const MAC = process.platform === "darwin";
// The key this platform's install binds, the one it gives Herdr's picker, and a key of the person's own to leave alone.
const OUR_KEY = MAC ? "cmd-p" : "ctrl-shift-k";
const HERDR_KEY = "cmd-alt-p";
const ELSEWHERE = "cmd-p";
const key = (name) => (MAC ? name : name === "cmd-p" ? "ctrl-shift-k" : name);

// An app home whose keys.json is `global`, as a person's own file with its own bindings.
function keysHome(global) {
  const app = appHome();
  writeFileSync(join(app, "keys.json"), JSON.stringify({ global, terminal: { "cmd-c": "terminal.copy" } }, null, 2) + "\n");
  return app;
}
const keys = (app) => JSON.parse(read(app, "keys.json"));
// The installer's exit code is the mod checks' on Windows too, where the tests have no `herdr-app` to run: the keys it
// wrote are what these tests are about.
const ok = (status) => POSIX ? assert.equal(status, 0) : assert.ok(status === 0 || status === 1);

test("an install puts the picker mod on this platform's key", () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit", "cmd-shift-p": "app.palette" });
  const { said, status } = install(app);
  ok(status);
  const bound = keys(app).global;
  assert.equal(bound[OUR_KEY], PICKER);
  // Nobody else's key moved.
  assert.equal(bound["cmd-q"], "app.quit");
  assert.equal(bound["cmd-shift-p"], "app.palette");
  assert.deepEqual(keys(app).terminal, { "cmd-c": "terminal.copy" });
  assert.match(said, new RegExp(`${OUR_KEY} opens cc-picker`));
});

test("on macOS Herdr's picker moves to a key of its own, so replacing the switcher leaves one", { skip: !MAC }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER });
  const { said } = install(app);
  assert.equal(keys(app).global["cmd-p"], PICKER);
  assert.equal(keys(app).global["cmd-alt-p"], HERDR_PICKER);
  assert.match(said, /Herdr's picker is on cmd-alt-p/);
});

test("on Windows and Linux the key Herdr's picker has is left alone", { skip: MAC }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER });
  const { said } = install(app);
  assert.equal(keys(app).global["ctrl-shift-k"], PICKER);
  assert.equal(keys(app).global["cmd-p"], HERDR_PICKER);
  assert.equal("cmd-alt-p" in keys(app).global, false);
  assert.doesNotMatch(said, /Herdr's picker is on/);
});

test("a key bound to something else is left alone, and the install says so", () => {
  const app = keysHome({ [OUR_KEY]: "app.palette" });
  const { said, status } = install(app);
  ok(status);
  assert.equal(keys(app).global[OUR_KEY], "app.palette");
  assert.match(said, new RegExp(`${key("cmd-p")} is already bound to app\\.palette; left it`));
});

test("a ⌘⌥P of one's own is left alone", { skip: !MAC }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
  const { said } = install(app);
  assert.equal(keys(app).global["cmd-p"], PICKER);
  assert.equal(keys(app).global["cmd-alt-p"], "app.help");
  assert.match(said, /cmd-alt-p is already bound to app\.help; left it/);
});

test("a second install changes nothing, and an uninstall undoes the first", () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  install(app);
  const once = read(app, "keys.json");
  install(app);
  assert.equal(read(app, "keys.json"), once);
  const { status } = uninstall(app);
  ok(status);
  const bound = keys(app).global;
  assert.equal(bound["cmd-q"], "app.quit");
  if (MAC) {
    // Herdr's picker is back on ⌘P and the key it was moved to is gone.
    assert.equal(bound["cmd-p"], HERDR_PICKER);
    assert.equal("cmd-alt-p" in bound, false);
  } else {
    // Herdr's picker never left ⌘P, and the key the install bound is gone.
    assert.equal("ctrl-shift-k" in bound, false);
    assert.equal(bound["cmd-p"], HERDR_PICKER);
  }
});

test("an uninstall after two installs leaves the picker keys as the first one found them", () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER });
  install(app);
  install(app);
  uninstall(app);
  const bound = keys(app).global;
  assert.equal(bound["cmd-p"], HERDR_PICKER);
  assert.equal("cmd-alt-p" in bound, false);
  assert.equal("ctrl-shift-k" in bound, false);
});

test("an uninstall leaves a picker key that is not the picker's own where it is", () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER });
  install(app);
  // While installed: the person puts the key on something else.
  const file = keys(app);
  file.global[OUR_KEY] = "app.palette";
  file.global[HERDR_KEY] = "app.help";
  writeFileSync(join(app, "keys.json"), JSON.stringify(file, null, 2) + "\n");
  uninstall(app);
  assert.equal(keys(app).global[OUR_KEY], "app.palette");
  assert.equal(keys(app).global[HERDR_KEY], "app.help");
});

test("an install from the other platform's keymap puts its keys back", { skip: MAC }, () => {
  // A keys.json carried over from a Mac: ⌘P is this mod's, ⌘⌥P is Herdr's picker's.
  const app = keysHome({ "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER });
  install(app);
  const bound = keys(app).global;
  // ⌘P goes back to Herdr's picker, ⌘⌥P stops being written, and this platform's key is the picker mod's.
  assert.equal(bound["cmd-p"], HERDR_PICKER);
  assert.equal("cmd-alt-p" in bound, false);
  assert.equal(bound["ctrl-shift-k"], PICKER);
});

test("a keymap with no picker key at all gets this platform's, and an uninstall takes it away", () => {
  const app = keysHome({ "cmd-q": "app.quit" });
  install(app);
  assert.equal(keys(app).global[OUR_KEY], PICKER);
  uninstall(app);
  if (MAC) {
    // Herdr's own default for ⌘P is its picker, and saying so is clearer than leaving the key out and hoping.
    assert.equal(keys(app).global["cmd-p"], HERDR_PICKER);
  } else {
    assert.equal("ctrl-shift-k" in keys(app).global, false);
  }
  assert.equal(keys(app).global["cmd-q"], "app.quit");
});
