// node --test
// Where the picker mod's key lands: ⌘P on macOS and Ctrl+Shift+K on Windows and Linux, where Herdr's own picker uses
// that key too and moves to a fallback first (and stays where it is when the fallback is taken or shadowed). A key of
// the person's own is never clobbered, and an uninstall gives back exactly what the install took — nothing the person
// already had.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FALLBACK, HERDR_PICKER, PICKER, bindPicker, boundIn, fallbackKey, pickerKey, unbindPicker } from "../mods/cc-picker/keys.js";
import { POSIX, appHome, install, installFailing, read, uninstall } from "./install-home.mjs";

// These rules are one function's, so both platforms are asked here rather than only the host's.
const MAC = "darwin", PC = "linux"; // the Windows and Linux rules are the same one; linux stands for both.
// Whether this host is one of them, for the tests that run the installer itself.
const ON_MAC = process.platform === "darwin";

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
  const { said, fallback, taken, displaced } = bindPicker(keys, { platform: MAC });
  assert.equal(pickerKey(MAC), "cmd-p");
  assert.deepEqual(keys.global, { "cmd-p": PICKER, "cmd-q": "app.quit", "cmd-alt-p": HERDR_PICKER });
  assert.equal(fallback, FALLBACK);
  assert.equal(taken, "cmd-p");
  assert.equal(displaced, true);
  assert.match(said.join("\n"), /cmd-p opens cc-picker, Herdr's picker is on cmd-alt-p/);
});

test("macOS: with the key Herdr's picker would move to taken, ⌘P stays the picker's and the install says so", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" } };
  const { said, fallback, taken } = bindPicker(keys, { platform: MAC });
  // Taking ⌘P here would leave Herdr's picker with no key at all, on the strength of a key it never got.
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
  assert.equal(fallback, null);
  assert.equal(taken, null);
  assert.match(said.join("\n"), /cmd-alt-p is already bound to app\.help, so cmd-p stays Herdr's picker's/);
});

test("macOS: a fallback the terminal's keys take is no fallback, so ⌘P stays Herdr's picker's", () => {
  // A `terminal` binding wins over the keymap's: the fallback would go to the program whenever a terminal has focus.
  const keys = { global: { "cmd-p": HERDR_PICKER }, terminal: { "cmd-alt-p": "terminal.search" } };
  const { said, fallback, taken } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys, { global: { "cmd-p": HERDR_PICKER }, terminal: { "cmd-alt-p": "terminal.search" } });
  assert.equal(fallback, null);
  assert.equal(taken, null);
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
  const { said, taken } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys.global, { "cmd-p": "app.palette" });
  assert.equal(taken, null);
  assert.match(said.join("\n"), /cmd-p is already bound to app\.palette; left it/);
});

test("macOS: with no picker on ⌘P nothing moves, so no fallback is recorded", () => {
  const keys = { global: { "cmd-q": "app.quit" } };
  const { said, fallback, taken, displaced } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys.global, { "cmd-q": "app.quit", "cmd-p": PICKER });
  assert.equal(fallback, null);
  assert.equal(taken, "cmd-p");
  assert.equal(displaced, false);
  assert.match(said.join("\n"), /^cmd-p opens cc-picker$/m);
});

test("macOS: a second install changes nothing, and still owns the key and fallback it recorded", () => {
  const keys = { global: { "cmd-p": HERDR_PICKER } };
  const first = bindPicker(keys, { platform: MAC });
  const once = JSON.stringify(keys);
  const again = bindPicker(keys, { platform: MAC, key: first.taken, picker: first.fallback, displaced: first.displaced });
  assert.equal(JSON.stringify(keys), once);
  assert.equal(again.fallback, FALLBACK);
  assert.equal(again.taken, "cmd-p");
  assert.equal(again.displaced, true);
});

test("Windows and Linux: a Ctrl+Shift+K already this mod's is claimed only when an install recorded taking it", () => {
  // Written by hand, with no install behind it: claiming it would let a failed update or an uninstall delete it.
  const theirs = { global: { "ctrl-shift-k": PICKER } };
  const { taken } = bindPicker(theirs, { platform: PC });
  assert.equal(taken, null);
  assert.equal(theirs.global["ctrl-shift-k"], PICKER);
  const ours = { global: { "ctrl-shift-k": PICKER } };
  assert.equal(bindPicker(ours, { platform: PC, key: "ctrl-shift-k" }).taken, "ctrl-shift-k");
});

test("macOS: a ⌘P already this mod's is claimed only when an install recorded taking it", () => {
  // The person may have bound it themselves, with no install behind it: then nothing here is this installer's to give
  // back later, so it records nothing.
  const theirs = { global: { "cmd-p": PICKER } };
  assert.equal(bindPicker(theirs, { platform: MAC }).taken, null);
  const ours = { global: { "cmd-p": PICKER } };
  assert.equal(bindPicker(ours, { platform: MAC, key: "cmd-p" }).taken, "cmd-p");
});

test("macOS: a fallback key that holds this mod's own action is not taken over either", () => {
  // However it came to hold it, that key is the person's to keep; Herdr's picker stays on ⌘P rather than onto it.
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-alt-p": PICKER } };
  const { said, fallback, taken } = bindPicker(keys, { platform: MAC });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": PICKER });
  assert.equal(fallback, null);
  assert.equal(taken, null);
  assert.match(said.join("\n"), /cmd-alt-p is already bound to mod\.open:cc-picker/);
});

test("macOS: a fallback the person already had is not claimed, and a round trip leaves it", () => {
  // Both keys on Herdr's picker: the installer writes neither, so neither is its to take away.
  const keys = { global: { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER } };
  const { fallback, taken } = bindPicker(keys, { platform: MAC });
  assert.equal(fallback, null);
  assert.equal(taken, "cmd-p");
  assert.deepEqual(keys.global, { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER });
  unbindPicker(keys, { key: taken, picker: fallback, displaced: true });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": HERDR_PICKER });
});

test("Windows and Linux: Ctrl+Shift+K opens the picker mod, and Herdr's picker moves to Alt+Shift+P", () => {
  const keys = { global: { "ctrl-shift-k": HERDR_PICKER, "cmd-q": "app.quit" } };
  const { said, fallback, taken, displaced } = bindPicker(keys, { platform: PC });
  assert.equal(pickerKey(PC), "ctrl-shift-k");
  assert.equal(fallbackKey(PC), "alt-shift-p");
  assert.deepEqual(keys.global, { "ctrl-shift-k": PICKER, "cmd-q": "app.quit", "alt-shift-p": HERDR_PICKER });
  assert.equal(fallback, "alt-shift-p");
  assert.equal(taken, "ctrl-shift-k");
  assert.equal(displaced, true);
  assert.match(said.join("\n"), /ctrl-shift-k opens cc-picker, Herdr's picker is on alt-shift-p/);
});

test("Windows and Linux: a free Ctrl+Shift+K opens the picker mod without moving Herdr's picker", () => {
  const keys = { global: { "cmd-q": "app.quit" } };
  const { said, fallback, taken, displaced } = bindPicker(keys, { platform: PC });
  assert.deepEqual(keys.global, { "cmd-q": "app.quit", "ctrl-shift-k": PICKER });
  assert.equal(fallback, null);
  assert.equal(taken, "ctrl-shift-k");
  assert.equal(displaced, false);
  assert.match(said.join("\n"), /^ctrl-shift-k opens cc-picker$/m);
});

test("Windows and Linux: a Ctrl+Shift+K of the person's own is left alone", () => {
  const keys = { global: { "ctrl-shift-k": "app.palette", "alt-shift-p": HERDR_PICKER } };
  const { said, fallback, taken } = bindPicker(keys, { platform: PC });
  assert.deepEqual(keys.global, { "ctrl-shift-k": "app.palette", "alt-shift-p": HERDR_PICKER });
  assert.equal(fallback, null);
  assert.equal(taken, null);
  assert.match(said.join("\n"), /ctrl-shift-k is already bound to app\.palette; left it/);
});

test("Windows and Linux: with Alt+Shift+P taken, Ctrl+Shift+K stays Herdr's picker's", () => {
  const keys = { global: { "ctrl-shift-k": HERDR_PICKER, "alt-shift-p": "app.help" } };
  const { said, fallback, taken } = bindPicker(keys, { platform: PC });
  assert.deepEqual(keys.global, { "ctrl-shift-k": HERDR_PICKER, "alt-shift-p": "app.help" });
  assert.equal(fallback, null);
  assert.equal(taken, null);
  assert.match(said.join("\n"), /alt-shift-p is already bound to app\.help, so ctrl-shift-k stays Herdr's picker's/);
});

test("Windows and Linux: an Alt+Shift+P the terminal's keys take is no fallback either", () => {
  const keys = { global: { "ctrl-shift-k": HERDR_PICKER }, terminal: { "alt-shift-p": "terminal.search" } };
  const { said, fallback, taken } = bindPicker(keys, { platform: PC });
  assert.deepEqual(keys, { global: { "ctrl-shift-k": HERDR_PICKER }, terminal: { "alt-shift-p": "terminal.search" } });
  assert.equal(fallback, null);
  assert.equal(taken, null);
  assert.match(said.join("\n"), /alt-shift-p is bound for the terminal, so ctrl-shift-k stays Herdr's picker's/);
});

test("Windows and Linux: a second install changes nothing, and still owns the key and fallback it recorded", () => {
  const keys = { global: { "ctrl-shift-k": HERDR_PICKER } };
  const first = bindPicker(keys, { platform: PC });
  const once = JSON.stringify(keys);
  const again = bindPicker(keys, { platform: PC, key: first.taken, picker: first.fallback, displaced: first.displaced });
  assert.equal(JSON.stringify(keys), once);
  assert.equal(again.fallback, "alt-shift-p");
  assert.equal(again.taken, "ctrl-shift-k");
  assert.equal(again.displaced, true);
});

test("Windows and Linux: moving Herdr's picker off Ctrl+Shift+K is undone by an uninstall", () => {
  const keys = { global: { "ctrl-shift-k": HERDR_PICKER, "cmd-q": "app.quit" } };
  const before = JSON.stringify(keys);
  const { taken, fallback, displaced } = bindPicker(keys, { platform: PC });
  assert.deepEqual(keys.global, { "ctrl-shift-k": PICKER, "cmd-q": "app.quit", "alt-shift-p": HERDR_PICKER });
  unbindPicker(keys, { key: taken, picker: fallback, displaced });
  assert.equal(JSON.stringify(keys), before);
});

test("a keymap carried from the other platform is put back, but only with the record and the takeover it belongs to", () => {
  // A Mac's install recorded taking both of these: on Windows and Linux they do nothing, so they go, but Herdr's picker
  // moves to this platform's fallback rather than being left unreachable.
  const carried = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER } };
  const { fallback, taken, displaced } = bindPicker(carried, { platform: PC, key: "cmd-p", picker: FALLBACK, displaced: true });
  assert.deepEqual(carried.global, { "ctrl-shift-k": PICKER, "alt-shift-p": HERDR_PICKER });
  assert.equal(fallback, "alt-shift-p");
  assert.equal(taken, "ctrl-shift-k");
  assert.equal(displaced, true);
  // And the other way around.
  const back = { global: { "ctrl-shift-k": PICKER, "alt-shift-p": HERDR_PICKER } };
  const reverse = bindPicker(back, { platform: MAC, key: "ctrl-shift-k", picker: "alt-shift-p", displaced: true });
  assert.deepEqual(back.global, { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER });
  assert.equal(reverse.fallback, FALLBACK);
  assert.equal(reverse.taken, "cmd-p");
  assert.equal(reverse.displaced, true);
  // Without that record, a ⌘P on this mod and a ⌘⌥P on Herdr's picker are the person's: nothing is undone.
  const theirs = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER } };
  const result = bindPicker(theirs, { platform: PC });
  assert.deepEqual(theirs.global, { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER, "ctrl-shift-k": PICKER });
  assert.equal(result.fallback, null);
  assert.equal(result.displaced, false);
});

test("an uninstall gives ⌘P back to Herdr's picker and takes only the fallback it recorded writing", () => {
  const keys = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER, "cmd-q": "app.quit" } };
  const { said } = unbindPicker(keys, { key: "cmd-p", picker: FALLBACK, displaced: true });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-q": "app.quit" });
  assert.match(said.join("\n"), /cmd-p is Herdr's picker's again/);
  // A ⌘⌥P the person already had is not ours to remove: no record says otherwise. Nor is a ⌘P that looks like ours.
  const theirs = { global: { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER } };
  assert.deepEqual(unbindPicker(theirs, { picker: FALLBACK }).said, []);
  assert.deepEqual(theirs.global, { "cmd-p": PICKER, "cmd-alt-p": HERDR_PICKER });
});

test("an uninstall of an old Windows and Linux record frees Ctrl+Shift+K and touches nothing else", () => {
  // Records from before `displaced` existed only ever claimed a free Ctrl+Shift+K there.
  const keys = { global: { "ctrl-shift-k": PICKER, "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" } };
  unbindPicker(keys, { key: "ctrl-shift-k" });
  assert.deepEqual(keys.global, { "cmd-p": HERDR_PICKER, "cmd-alt-p": "app.help" });
});

test("an uninstall on Windows and Linux gives Ctrl+Shift+K back to Herdr's picker and takes only the fallback it wrote", () => {
  const keys = { global: { "ctrl-shift-k": PICKER, "alt-shift-p": HERDR_PICKER, "cmd-q": "app.quit" } };
  const { said } = unbindPicker(keys, { key: "ctrl-shift-k", picker: "alt-shift-p", displaced: true });
  assert.deepEqual(keys.global, { "ctrl-shift-k": HERDR_PICKER, "cmd-q": "app.quit" });
  assert.match(said.join("\n"), /ctrl-shift-k is Herdr's picker's again/);
  assert.match(said.join("\n"), /alt-shift-p is free again/);
});

test("an uninstall of a record that took a free Ctrl+Shift+K deletes it", () => {
  const keys = { global: { "ctrl-shift-k": PICKER, "cmd-q": "app.quit" } };
  const { said } = unbindPicker(keys, { key: "ctrl-shift-k", displaced: false });
  assert.deepEqual(keys.global, { "cmd-q": "app.quit" });
  assert.match(said.join("\n"), /ctrl-shift-k is free again/);
});

test("an uninstall leaves a keymap the picker never took anything from alone", () => {
  const keys = { global: { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER } };
  const { said } = unbindPicker(keys, { picker: FALLBACK });
  assert.deepEqual(keys.global, { "cmd-p": "app.palette", "cmd-alt-p": HERDR_PICKER });
  assert.deepEqual(said, []);
});

// From here the installer itself, against a throwaway app home: the key is written once cc-picker is installed and
// checked, taken back when it isn't, and an uninstall gives the keymap back as it found it. The stub that answers the
// checks is a shell script, so these are POSIX only.
const KEYS_STATE = "command-center-keys.json";
const PICKER_KEY = pickerKey(process.platform);
const PICKER_FALLBACK = fallbackKey(process.platform);
const keys = (app) => JSON.parse(read(app, "keys.json"));
// The picker's keys as the file has them now: the installer's own other keys are not what these tests are about.
const pickerKeysOf = (app) => {
  const global = keys(app).global;
  return { "cmd-p": global["cmd-p"], "cmd-alt-p": global["cmd-alt-p"], "ctrl-shift-k": global["ctrl-shift-k"], "alt-shift-p": global["alt-shift-p"] };
};
const pickerKeys = (values = {}) => ({ "cmd-p": undefined, "cmd-alt-p": undefined, "ctrl-shift-k": undefined, "alt-shift-p": undefined, ...values });

function keysHome(global) {
  const app = appHome();
  writeFileSync(join(app, "keys.json"), JSON.stringify({ global }, null, 2) + "\n");
  return app;
}

test("an install binds the picker's key once cc-picker is installed and checked, and an uninstall gives it back", { skip: !POSIX }, () => {
  const app = keysHome({ [PICKER_KEY]: HERDR_PICKER, "cmd-q": "app.quit" });
  const { status } = install(app);
  assert.equal(status, 0);
  const bound = keys(app).global;
  assert.equal(bound[PICKER_KEY], PICKER);
  assert.equal(bound[PICKER_FALLBACK], HERDR_PICKER);
  assert.equal(bound["cmd-q"], "app.quit");
  // What the install wrote is recorded, so the uninstall can give back exactly that and no more.
  const state = JSON.parse(read(app, KEYS_STATE));
  assert.equal(state.key, PICKER_KEY);
  assert.equal(state.picker, PICKER_FALLBACK);
  assert.equal(state.displaced, true);
  assert.equal(uninstall(app).status, 0);
  // The key is Herdr's picker's again and the fallback is gone.
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ [PICKER_KEY]: HERDR_PICKER }));
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
});

test("a mod that fails its check does not get the key", { skip: !POSIX }, () => {
  const app = keysHome({ [PICKER_KEY]: HERDR_PICKER, "cmd-q": "app.quit" });
  const { said, status } = installFailing(app);
  assert.notEqual(status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ [PICKER_KEY]: HERDR_PICKER }));
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.match(said, /cc-picker didn't check, so ((cmd-p|ctrl-shift-k) is left as it is|its key goes back)/);
});

test("a folder of that name that isn't ours takes no key and loses none", { skip: !POSIX }, () => {
  // An unrelated mod already sits where cc-picker would go, and the person has a shortcut to it of their own. The
  // installer skips the folder, and must not touch that shortcut: it took nothing, so it has nothing to give back.
  const app = keysHome({ [PICKER_KEY]: PICKER, "cmd-q": "app.quit" });
  mkdirSync(join(app, "mods", "cc-picker"), { recursive: true });
  writeFileSync(join(app, "mods", "cc-picker", "mod.json"), "{ \"place\": \"none\" }\n");
  const { said, status } = install(app);
  assert.notEqual(status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ [PICKER_KEY]: PICKER }));
  assert.match(said, /cc-picker: a folder of that name exists and isn't ours; left it alone/);
  assert.match(said, /cc-picker wasn't installed, so ((cmd-p|ctrl-shift-k) is left as it is|its key goes back)/);
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
  // The uninstall leaves it too: the folder isn't ours to remove, and neither is the shortcut.
  assert.equal(uninstall(app).status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ [PICKER_KEY]: PICKER }));
  rmSync(join(app, "mods", "cc-picker"), { recursive: true, force: true });
});

test("an update that fails takes the key back off the mod it no longer loads", { skip: !POSIX }, () => {
  const app = keysHome({ [PICKER_KEY]: HERDR_PICKER, "cmd-q": "app.quit" });
  assert.equal(install(app).status, 0);
  assert.equal(keys(app).global[PICKER_KEY], PICKER);
  assert.equal(keys(app).global[PICKER_FALLBACK], HERDR_PICKER);
  // The files were replaced by a copy that doesn't load: the shortcut must go back rather than point at nothing.
  const { said, status } = installFailing(app);
  assert.notEqual(status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ [PICKER_KEY]: HERDR_PICKER }));
  assert.equal(keys(app).global["cmd-q"], "app.quit");
  assert.match(said, /cc-picker didn't check, so its key goes back/);
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
});

test("a hand-written Ctrl+Shift+K is not adopted, and neither a failed update nor an uninstall takes it", { skip: !POSIX || ON_MAC }, () => {
  // The Windows and Linux counterpart of the manual ⌘P case: no record, so nothing here is the installer's to undo.
  const app = keysHome({ "ctrl-shift-k": PICKER, "cmd-q": "app.quit" });
  assert.equal(install(app).status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ "ctrl-shift-k": PICKER }));
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
  assert.notEqual(installFailing(app).status, 0);
  assert.equal(keys(app).global["ctrl-shift-k"], PICKER);
  assert.equal(uninstall(app).status, 0);
  assert.equal(keys(app).global["ctrl-shift-k"], PICKER);
  assert.equal(keys(app).global["cmd-q"], "app.quit");
});

test("a hand-written ⌘P is not adopted, and an uninstall takes it away from no one", { skip: !POSIX || !ON_MAC }, () => {
  const app = keysHome({ "cmd-p": PICKER, "cmd-q": "app.quit" });
  assert.equal(install(app).status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ "cmd-p": PICKER }));
  assert.equal(existsSync(join(app, KEYS_STATE)), false);
  assert.equal(uninstall(app).status, 0);
  assert.deepEqual(pickerKeysOf(app), pickerKeys({ "cmd-p": PICKER }));
});

test("a fallback the person already had survives a full install and uninstall", { skip: !POSIX }, () => {
  // Both keys on Herdr's picker before the install: the installer writes neither, so the uninstall may take neither.
  const app = keysHome({ [PICKER_KEY]: HERDR_PICKER, [PICKER_FALLBACK]: HERDR_PICKER });
  assert.equal(install(app).status, 0);
  assert.equal(keys(app).global[PICKER_FALLBACK], HERDR_PICKER);
  // Nothing of the fallback's was written, so nothing about it is recorded; the key it did take is.
  const state = JSON.parse(read(app, KEYS_STATE));
  assert.equal(state.picker, undefined);
  assert.equal(state.key, PICKER_KEY);
  assert.equal(state.displaced, true);
  assert.equal(uninstall(app).status, 0);
  assert.deepEqual(keys(app).global, { [PICKER_KEY]: HERDR_PICKER, [PICKER_FALLBACK]: HERDR_PICKER });
});
