// node --test
// Where the picker mod's key lands: ⌘P on macOS, where Herdr's own picker moves to a key of its own first and stays
// where it is when that key is taken or shadowed, and Ctrl+Shift+K on Windows and Linux, where Herdr's picker is not
// touched at all. A key of the person's own is never clobbered, and an uninstall gives back exactly what the install
// took — nothing the person already had.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FALLBACK, HERDR_PICKER, PICKER, bindPicker, boundIn, pickerKey, unbindPicker } from "../mods/cc-picker/keys.js";
import { POSIX, appHome, install, installFailing, read, uninstall } from "./install-home.mjs";

// These rules are one function's, so both platforms are asked here rather than only the host's.
const MAC = "darwin", PC = "linux"; // the Windows and Linux rules are the same one; linux stands for both.

test("a key is read where Herdr reads it: the terminal's first, then a layout's, then the keymap's", () => {
  const keys = { global: { "cmd-alt-p": "app.help" } };
  assert.deepEqual(boundIn(keys, "cmd-alt-p"), { where: "the keymap", action: "app.help" });
  assert.equal(boundIn(keys, "cmd-q"), null);
  keys["layout:command-center"] = { "cmd-alt-p": "app.palette" };
  assert.deepEqual(boundIn(keys, "cmd-alt-p"), { where: "the command-center layout", action: "app.palette" });
  keys.terminal = { "cmd-alt-p": "terminal.search" };
  assert.deepEqual(boundIn(keys, "cmd-alt-p"), { where: "the terminal", action: "terminal.search" });
});

test("macOS: ⌘P opens the picker mod, and Herdr's picker moves to a key of its own", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" } };
  const { said, fallback } = bindPicker(keys, { platform: MAC });
  assert.equal(pickerKey(MAC), "cmd-p");
  assert.deepEqual(keys.global, { "cmd-p": PICKER, "cmd-q": "app.quit", "cmd-alt-p": HERDR_PICKER });
  assert.equal(fallback, FALLBACK);
  assert.match(said.join("\n"), /cmd-p opens cc-picker, Herdr's picker is on cmd-alt-p/);
});

test("macOS: with the key Herdr's picker would move to taken, ⌘P stays the picker's and the install says so", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" } };
  const { said, fallback } = bindPicker(keys, { platform: MAC });
  // Taking ⌘P here would leave Herdr's picker with no key at all, on the strength of a key it never got.
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
  assert.equal(fallback, null);
  assert.match(said.join("\n"), /cmd-alt-p is already bound to app\.help, so cmd-p stays Herdr's picker's/);
});

test("macOS: a fallback the terminal's keys take is no fallback, so ⌘P stays Herdr's picker's", () => {
  // A `terminal` binding wins over the keymap's: the fallback would go to the program whenever a terminal has focus.
  const keys = { global: { "cmd-p": HERDR_PICKER }, terminal: { "cmd-alt-p": "terminal.search" } };
  const { said, fallback } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys, { global: { "cmd-p": HERDR_PICKER }, terminal: { "cmd-alt-p": "terminal.search" } });
  assert.equal(fallback, null);
  assert.match(said.join("\n"), /cmd-alt-p is bound for the terminal, so cmd-p stays Herdr's picker's/);
});

test("macOS: a fallback a layout's keys take is no fallback either", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER }, "layout:command-center": { "cmd-alt-p": "app.help" } };
  const { said } = bindPicker(keys, { platform: MAC });
  assert.equal(keys.global["cmd-p"], HERDR_PICKER);
  assert.match(said.join("\n"), /cmd-alt-p is bound for the command-center layout/);
});

test("a key of ours that a section of the keymap takes says so", () => {
  // ⌘P still reaches cc-picker everywhere the terminal's binding doesn't apply, and the builtin's move is unaffected.
  const keys = { global: { "cmd-p": HERDR_PICKER }, terminal: { "cmd-p": "send:\\u0001" } };
  const { said } = bindPicker(keys, { platform: MAC });
  assert.equal(keys.global["cmd-p"], PICKER);
  assert.equal(keys.terminal["cmd-p"], "send:\\u0001");
  assert.match(said.join("\n"), /cmd-p is also bound for the terminal, which wins over the keymap's/);
});

test("macOS: a ⌘P of the person's own is left alone", () => {
  const keys = { global: { "cmd-p": "app.palette" } };
  const { said } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys.global, { "cmd-p": "app.palette" });
  assert.match(said.join("\n"), /cmd-p is already bound to app\.palette; left it/);
});

test("macOS: with no picker on ⌘P nothing moves, so no fallback is recorded", () => {
  const keys = { global: { "cmd-q": "app.quit" } };
  const { said, fallback } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys.global, { "cmd-q": "app.quit", "cmd-p": PICKER });
  assert.equal(fallback, null);
  assert.match(said.join("\n"), /^cmd-p opens cc-picker$/m);
});

test("macOS: a second install changes nothing, and still owns the fallback it recorded", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER } };
  const first = bindPicker(keys, { platform: MAC });
  const once = JSON.stringify(keys);
  const again = bindPicker(keys, { platform: MAC, owned: first.fallback });
  assert.equal(JSON.stringify(keys), once);
  assert.equal(again.fallback, FALLBACK);
});

test("macOS: a fallback the person already had is not claimed, and a round trip leaves it", () => {
  // Both keys on Herdr's picker: the installer writes neither, so neither is its to take away.
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER } };
  const { fallback } = bindPicker(keys, { platform: MAC });
  assert.equal(fallback, null);
  assert.deepEqual(keys.global, { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER });
  unbindPicker(keys, { owned: fallback });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER });
});

test("Windows and Linux: Ctrl+Shift+K opens the picker mod, and Herdr's picker keeps ⌘P", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" } };
  const { said, fallback } = bindPicker(keys, { platform: PC });
  assert.equal(pickerKey(PC), "ctrl-shift-k");
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit", "ctrl-shift-k": PICKER });
  assert.equal(fallback, null);
  assert.doesNotMatch(said.join("\n"), /Herdr's picker is on/);
});

test("Windows and Linux: a Ctrl+Shift+K of the person's own is left alone, and so is Herdr's picker there", () => {
  const keys = { global: { "ctrl-shift-k": "app.palette", "cmd-p": HERDR_PICKER } };
  const { said } = bindPicker(keys, { platform: PC });
  assert.deepEqual(keys.global, { "ctrl-shift-k": "app.palette", "cmd-p": HERDR_PICKER });
  assert.match(said.join("\n"), /ctrl-shift-k is already bound to app\.palette; left it/);
});

test("a keymap carried from the other platform is put back, but only with the takeover it belongs to", () => {
  // A Mac's install wrote both of these, and it recorded the fallback: on Windows and Linux they do nothing, so they go.
  const carried = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER } };
  const { fallback } = bindPicker(carried, { platform: PC, owned: FALLBACK });
  assert.deepEqual(carried.global, { "cmd-p": HERDR_PICKER, "ctrl-shift-k": PICKER });
  assert.equal(fallback, null);
  // ⌘P here is the person's, not the Mac install's, so ⌘⌥P is not this installer's to decide about: it stays, as the
  // only binding the builtin picker has in this keymap.
  const theirs = { global: { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER } };
  bindPicker(theirs, { platform: PC, owned: FALLBACK });
  assert.deepEqual(theirs.global, { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER, "ctrl-shift-k": PICKER });
});

test("an uninstall gives ⌘P back to Herdr's picker and takes only the fallback it recorded writing", () => {
  const keys = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER, "cmd-q": "app.quit" } };
  const { said } = unbindPicker(keys, { owned: FALLBACK });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  assert.match(said.join("\n"), /cmd-p is Herdr's picker's again/);
  // A ⌘⌥P the person already had is not ours to remove: no record says otherwise.
  const theirs = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER } };
  unbindPicker(theirs, { owned: null });
  assert.deepEqual(theirs.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER });
});

test("an uninstall on Windows and Linux frees Ctrl+Shift+K and touches nothing else", () => {
  const keys = { global: { "ctrl-shift-k": PICKER, "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" } };
  unbindPicker(keys, { owned: null });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
});

test("an uninstall leaves a keymap the picker never touched alone", () => {
  const keys = { global: { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER } };
  const { said } = unbindPicker(keys, { owned: FALLBACK });
  assert.deepEqual(keys.global, { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER });
  assert.deepEqual(said, []);
});

// From here the installer itself, against a throwaway app home: the key is written once cc-picker is installed and
// checked, taken back when it isn't, and an uninstall gives the keymap back as it found it. The stub that answers the
// checks is a shell script, so these are POSIX only.
const KEYS_STATE = "command-center-keys.json";
const keys = (app) => JSON.parse(read(app, "keys.json"));
// The picker's keys as the file has them now: the installer's own other keys are not what these tests are about.
const pickerKeysOf = (app) => {
  const global = keys(app).global;
  return { "cmd-p": global["cmd-p"], "cmd-alt-p": global["cmd-alt-p"], "ctrl-shift-k": global["ctrl-shift-k"] };
};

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

test("a mod that fails its check does not get the key", { skip: !POSIX }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  const { said, status } = installFailing(app);
  assert.notEqual(status, 0);
  assert.deepEqual(pickerKeysOf(app), { "cmd-p": HERDR_PICKER, "cmd-alt-p": undefined, "ctrl-shift-k": undefined });
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.match(said, /cc-picker didn't check, so ((cmd-p|ctrl-shift-k) is left as it is|its key goes back)/);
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
  assert.match(said, /cc-picker wasn't installed, so ((cmd-p|ctrl-shift-k) is left as it is|its key goes back)/);
  rmSync(join(app, "mods", "cc-picker"), { recursive: true, force: true });
});

test("an update that fails takes the key back off the mod it no longer loads", { skip: !POSIX }, () => {
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  assert.equal(install(app).status, 0);
  assert.equal(keys(app).global[pickerKey(process.platform)], PICKER);
  // The files were replaced by a copy that doesn't load: the shortcut must go back rather than point at nothing.
  const { said, status } = installFailing(app);
  assert.notEqual(status, 0);
  const after = pickerKeysOf(app);
  assert.equal(after["cmd-p"], HERDR_PICKER);
  assert.equal(after["cmd-alt-p"], undefined);
  assert.equal(after["ctrl-shift-k"], undefined);
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.match(said, /cc-picker didn't check, so its key goes back/);
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
});

test("a fallback the person already had survives a full install and uninstall", { skip: !POSIX }, () => {
  // Both keys on Herdr's picker before the install: the installer writes neither, so the uninstall may take neither.
  const app = keysHome({ "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER });
  assert.equal(install(app).status, 0);
  assert.equal(keys(app).global["cmd-alt-p"], HERDR_PICKER);
  // Nothing of the fallback's was written, so nothing about it is recorded.
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
  assert.equal(uninstall(app).status, 0);
  assert.deepEqual(keys(app).global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER });
});
