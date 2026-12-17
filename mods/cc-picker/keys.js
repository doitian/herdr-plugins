// The picker's key in keys.json's `global` section, kept out of install.mjs so both platforms' rules are tested on any
// machine. ⌘P is Herdr's own picker's key on macOS. On Windows and Linux ⌘ is the Windows key there and Win+P is the
// system's projection switcher, while Ctrl+P is every shell's history, so the picker mod is on Ctrl+Shift+K.
//
// Neither the builtin's shortcut nor the person's own is clobbered. On macOS Herdr's picker moves to FALLBACK before ⌘P
// is taken from it, and ⌘P stays Herdr's picker's when that key is taken; a key of the person's own is left and named.
// An uninstall gives back the key this installer wrote, and the fallback only the one it recorded writing.

export const PICKER = "mod.open:cc-picker";
export const HERDR_PICKER = "mod.open:picker";
// Where Herdr's picker goes on macOS when ⌘P becomes this mod's.
export const FALLBACK = "cmd-alt-p";
// The two keys this feature ever writes, so the two an uninstall may take back.
const PICKER_KEYS = ["cmd-p", "ctrl-shift-k"];

export const pickerKey = (platform) => (platform === "darwin" ? "cmd-p" : "ctrl-shift-k");

const left = (key, held) => `key ${key} is already bound to ${held}; left it, so cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`;

// Binds the picker mod's key by editing `global` in place. `owned` is the fallback key an earlier install recorded
// writing; the answer's `fallback` is the one this install has written, for the caller to record or to forget, and
// `said` is what to tell the person.
export function bindPicker(global, { platform, owned = null } = {}) {
  const said = [];
  const key = pickerKey(platform);
  let fallback = owned;
  const free = (name) => !global[name] || global[name] === PICKER;
  // What the other platform's install wrote does nothing here: our own action goes, and the fallback Herdr's picker was
  // moved to goes with the takeover it belongs to, never on its own.
  for (const name of PICKER_KEYS.filter((each) => each !== key)) {
    if (global[name] !== PICKER) continue;
    if (name === "cmd-p") global[name] = HERDR_PICKER;
    else delete global[name];
    if (fallback === FALLBACK && global[FALLBACK] === HERDR_PICKER) { delete global[FALLBACK]; fallback = null; }
  }
  const held = global[key];
  if (platform !== "darwin") {
    // Herdr's picker on those platforms keeps the key it has; only this key changes.
    if (free(key)) { global[key] = PICKER; said.push(`${key} opens cc-picker`); }
    else said.push(left(key, held));
    return { said, fallback };
  }
  if (!held) {
    // Nobody's key: nothing of Herdr's picker's to move.
    global[key] = PICKER;
    said.push(`${key} opens cc-picker`);
  } else if (held !== HERDR_PICKER && held !== PICKER) {
    said.push(left(key, held));
  } else if (global[FALLBACK] === HERDR_PICKER || free(FALLBACK)) {
    // Herdr's picker needs a key before this one leaves it: it is already where an earlier install put it, or it moves
    // there now.
    if (global[FALLBACK] !== HERDR_PICKER) global[FALLBACK] = HERDR_PICKER;
    global[key] = PICKER;
    fallback = FALLBACK;
    said.push(`${key} opens cc-picker, Herdr's picker is on ${FALLBACK}`);
  } else {
    // The fallback is someone else's key, so ⌘P stays where it is rather than leaving the person without a switcher.
    said.push(`key ${FALLBACK} is already bound to ${global[FALLBACK]}, so ${key} stays ${held === HERDR_PICKER ? "Herdr's picker's" : "as it is"}; cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`);
  }
  return { said, fallback };
}

// Takes the picker mod's key back: ⌘P returns to Herdr's picker, the other key goes, and so does the fallback this
// installer recorded writing — while it still holds what was written, and only once our own key has been given back.
export function unbindPicker(global, { owned = null } = {}) {
  const said = [];
  let released = false;
  for (const name of PICKER_KEYS) {
    if (global[name] !== PICKER) continue;
    if (name === "cmd-p") global[name] = HERDR_PICKER;
    else delete global[name];
    released = true;
    said.push(name === "cmd-p" ? `${name} is Herdr's picker's again` : `${name} is free again`);
  }
  if (released && owned && global[owned] === HERDR_PICKER) {
    delete global[owned];
    said.push(`${owned} is free again`);
  }
  return { said };
}
