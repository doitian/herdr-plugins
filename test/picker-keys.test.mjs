// node --test
// Where the picker mod's key lands: ⌘P on macOS, where Herdr's own picker moves to a key of its own first and stays
// where it is if that key is taken, and Ctrl+Shift+K on Windows and Linux, where Herdr's picker is not touched at all.
// A key of the person's own is never clobbered, and an uninstall gives back what the install took.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FALLBACK, HERDR_PICKER, PICKER, bindPicker, pickerKey, unbindPicker } from "../mods/cc-picker/keys.js";
import { POSIX, appHome, install, installFailing, read, uninstall } from "./install-home.mjs";

// These rules are one function's, so both platforms are asked here rather than only the host's.
const MAC = "darwin", PC = "linux"; // the Windows and Linux rules are the same one; linux stands for both.

test("macOS: ⌘P opens the picker mod, and Herdr's picker moves to a key of its own", () => {
  const global = { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" };
  const { said, fallback } = bindPicker(global, { platform: MAC });
  assert.equal(pickerKey(MAC), "cmd-p");
  assert.deepEqual(global, { "cmd-p": PICKER, "cmd-q": "app.quit", "cmd-alt-p": HERDR_PICKER });
  assert.equal(fallback, FALLBACK);
  assert.match(said.join("\n"), /cmd-p opens cc-picker, Herdr's picker is on cmd-alt-p/);
});

test("macOS: with the key Herdr's picker would move to taken, ⌘P stays the picker's and the install says so", () => {
  const global = { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" };
  const { said, fallback } = bindPicker(global, { platform: MAC });
  // Taking ⌘P here would leave Herdr's picker with no key at all, on the strength of a key it never got.
  assert.deepEqual(global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
  assert.equal(fallback, null);
  assert.match(said.join("\n"), /cmd-alt-p is already bound to app\.help, so cmd-p stays Herdr's picker's/);
});

test("macOS: a ⌘P of the person's own is left alone", () => {
  const global = { "cmd-p": "app.palette" };
  const { said } = bindPicker(global, { platform: MAC });
  assert.deepEqual(global, { "cmd-p": "app.palette" });
  assert.match(said.join("\n"), /cmd-p is already bound to app\.palette; left it/);
});

test("macOS: with no picker on ⌘P nothing moves, so no fallback is recorded", () => {
  const global = { "cmd-q": "app.quit" };
  const { said, fallback } = bindPicker(global, { platform: MAC });
  assert.deepEqual(global, { "cmd-q": "app.quit", "cmd-p": PICKER });
  assert.equal(fallback, null);
  assert.match(said.join("\n"), /^cmd-p opens cc-picker$/m);
});

test("macOS: a second install changes nothing, and still owns the fallback it recorded", () => {
  const global = { "cmd-p": HERDR_PICKER };
  const first = bindPicker(global, { platform: MAC });
  const once = JSON.stringify(global);
  const again = bindPicker(global, { platform: MAC, owned: first.fallback });
  assert.equal(JSON.stringify(global), once);
  assert.equal(again.fallback, FALLBACK);
});

test("Windows and Linux: Ctrl+Shift+K opens the picker mod, and Herdr's picker keeps ⌘P", () => {
  const global = { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" };
  const { said, fallback } = bindPicker(global, { platform: PC });
  assert.equal(pickerKey(PC), "ctrl-shift-k");
  assert.deepEqual(global, { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit", "ctrl-shift-k": PICKER });
  assert.equal(fallback, null);
  assert.doesNotMatch(said.join("\n"), /Herdr's picker is on/);
});

test("Windows and Linux: a Ctrl+Shift+K of the person's own is left alone, and so is Herdr's picker there", () => {
  const global = { "ctrl-shift-k": "app.palette", "cmd-p": HERDR_PICKER };
  const { said } = bindPicker(global, { platform: PC });
  assert.deepEqual(global, { "ctrl-shift-k": "app.palette", "cmd-p": HERDR_PICKER });
  assert.match(said.join("\n"), /ctrl-shift-k is already bound to app\.palette; left it/);
});

test("a keymap carried from the other platform is put back, but only with the takeover it belongs to", () => {
  // A Mac's install wrote both of these, and it recorded the fallback: on Windows and Linux they do nothing, so they go.
  const carried = { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER };
  const { fallback } = bindPicker(carried, { platform: PC, owned: FALLBACK });
  assert.deepEqual(carried, { "cmd-p": HERDR_PICKER, "ctrl-shift-k": PICKER });
  assert.equal(fallback, null);
  // ⌘P here is the person's, not the Mac install's, so ⌘⌥P is not this installer's to decide about: it stays, as the
  // only binding the builtin picker has in this keymap.
  const theirs = { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER };
  bindPicker(theirs, { platform: PC, owned: FALLBACK });
  assert.deepEqual(theirs, { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER, "ctrl-shift-k": PICKER });
});

test("an uninstall gives ⌘P back to Herdr's picker and takes only the fallback it recorded writing", () => {
  const global = { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER, "cmd-q": "app.quit" };
  const { said } = unbindPicker(global, { owned: FALLBACK });
  assert.deepEqual(global, { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  assert.match(said.join("\n"), /cmd-p is Herdr's picker's again/);
  // A ⌘⌥P the person already had is not ours to remove: no record says otherwise.
  const theirs = { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER };
  unbindPicker(theirs, { owned: null });
  assert.deepEqual(theirs, { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER });
});

test("an uninstall on Windows and Linux frees Ctrl+Shift+K and touches nothing else", () => {
  const global = { "ctrl-shift-k": PICKER, "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" };
  unbindPicker(global, { owned: null });
  assert.deepEqual(global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
});

test("an uninstall leaves a keymap the picker never touched alone", () => {
  const global = { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER };
  const { said } = unbindPicker(global, { owned: FALLBACK });
  assert.deepEqual(global, { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER });
  assert.deepEqual(said, []);
});

// From here the installer itself, against a throwaway app home: the key is written once cc-picker is installed and
// checked, and left alone when it isn't. The stub that answers the checks is a shell script, so these are POSIX only.
const KEYS_STATE = "command-center-keys.json";
const keys = (app) => JSON.parse(read(app, "keys.json"));

function keysHome(global) {
  const app = appHome();
  writeFileSync(join(app, "keys.json"), JSON.stringify({ global }, null, 2) + "\n");
  return app;
}

test("an install binds the picker's key once cc-picker is installed and checked, and an uninstall gives it back", { skip: !POSIX }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  const { status } = install(app);
  assert.equal(status, 0);
  const bound = keys(app).global;
  assert.equal(bound[pickerKey(process.platform)], PICKER);
  assert.equal(bound["cmd-q"], "app.quit");
  if (process.platform === "darwin") {
    assert.equal(bound[FALLBACK], HERDR_PICKER);
    // What the install wrote is recorded, so the uninstall can give back exactly that and no more.
    assert.equal(JSON.parse(read(app, KEYS_STATE)).picker, FALLBACK);
  }
  assert.equal(uninstall(app).status, 0);
  // macOS: ⌘P is Herdr's picker's again and the fallback is gone. Elsewhere: our own key is gone, and ⌘P never moved.
  assert.deepEqual(pickerKeysOf(app), { "cmd-p": HERDR_PICKER, "cmd-alt-p": undefined, "ctrl-shift-k": undefined });
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
});

// The picker's keys as the file has them now: the installer's own other keys are not what these tests are about.
const pickerKeysOf = (app) => {
  const global = keys(app).global;
  return { "cmd-p": global["cmd-p"], "cmd-alt-p": global["cmd-alt-p"], "ctrl-shift-k": global["ctrl-shift-k"] };
};

test("a mod that fails its check does not get the key", { skip: !POSIX }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  const { said, status } = installFailing(app);
  assert.notEqual(status, 0);
  assert.deepEqual(pickerKeysOf(app), { "cmd-p": HERDR_PICKER, "cmd-alt-p": undefined, "ctrl-shift-k": undefined });
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.match(said, /cc-picker didn't check, so (cmd-p|ctrl-shift-k) is left as it is/);
});

test("a folder of that name that isn't ours does not get the key either", { skip: !POSIX }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  // An unrelated mod already sits where cc-picker would go: nothing was installed, so there is nothing to point a key at.
  mkdirSync(join(app, "mods", "cc-picker"), { recursive: true });
  writeFileSync(join(app, "mods", "cc-picker", "mod.json"), "{ \"place\": \"none\" }\n");
  const { said, status } = install(app);
  assert.notEqual(status, 0);
  assert.deepEqual(pickerKeysOf(app), { "cmd-p": HERDR_PICKER, "cmd-alt-p": undefined, "ctrl-shift-k": undefined });
  assert.match(said, /cc-picker: a folder of that name exists and isn't ours; skipped/);
  assert.match(said, /cc-picker wasn't installed, so (cmd-p|ctrl-shift-k) is left as it is/);
  rmSync(join(app, "mods", "cc-picker"), { recursive: true, force: true });
});
