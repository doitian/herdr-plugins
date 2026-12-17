// The picker's key in keys.json, kept out of install.mjs so both platforms' rules are tested on any machine. ⌘P is
// Herdr's own picker's key on macOS. On Windows and Linux ⌘ is the Windows key there and Win+P is the system's projection
// switcher, while Ctrl+P is every shell's history, so the picker mod is on Ctrl+Shift+K.
//
// Neither the builtin's shortcut nor the person's own is clobbered. On macOS Herdr's picker moves to FALLBACK before ⌘P
// is taken from it, and ⌘P stays Herdr's picker's when that key is taken — including by a `terminal` or layout section,
// which win over the global one and would leave the person without a switcher. A key of the person's own is left and
// named. Only a fallback this installer writes is recorded as its own, so an uninstall gives back exactly that.

export const PICKER = "mod.open:cc-picker";
export const HERDR_PICKER = "mod.open:picker";
// Where Herdr's picker goes on macOS when ⌘P becomes this mod's.
export const FALLBACK = "cmd-alt-p";
// The two keys this feature ever writes, so the two an uninstall may take back.
const PICKER_KEYS = ["cmd-p", "ctrl-shift-k"];

export const pickerKey = (platform) => (platform === "darwin" ? "cmd-p" : "ctrl-shift-k");

// The action a key has, and where it is bound, as Herdr reads it: a `terminal` binding wins over a layout's, and both
// over `global`. Null when nothing binds it.
export function boundIn(keys, name) {
  if (keys.terminal?.[name] !== undefined) return { where: "the terminal", action: keys.terminal[name] };
  for (const [section, table] of Object.entries(keys)) {
    if (!section.startsWith("layout:") || table?.[name] === undefined) continue;
    return { where: `the ${section.slice("layout:".length)} layout`, action: table[name] };
  }
  if (keys.global?.[name] === undefined) return null;
  return { where: "the keymap", action: keys.global[name] };
}

const left = (key, held) => `key ${key} is already bound to ${held}; left it, so cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`;
const noRoom = (where) => `key ${FALLBACK} is bound for ${where}, so cmd-p stays Herdr's picker's; cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`;

// Binds the picker mod's key by editing `keys` in place. `owned` is the fallback key an earlier install recorded
// writing; the answer's `fallback` is the one this install owns — written here, or written earlier and still its — for
// the caller to record, and `said` is what to tell the person.
export function bindPicker(keys, { platform, owned = null } = {}) {
  const said = [];
  const global = (keys.global ??= {});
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
    noteAlias(keys, key, said);
    return { said, fallback };
  }
  if (!held) {
    // Nobody's key: nothing of Herdr's picker's to move.
    global[key] = PICKER;
    said.push(`${key} opens cc-picker`);
  } else if (held !== HERDR_PICKER && held !== PICKER) {
    said.push(left(key, held));
  } else if (held === PICKER) {
    // Taken by an earlier install: nothing left to move, so just say where Herdr's picker stands.
    if (shadowed(keys, FALLBACK)) said.push(`key ${FALLBACK} is bound for ${boundIn(keys, FALLBACK).where}, so Herdr's picker has no key of its own; ${key} is still cc-picker's`);
    else if (global[FALLBACK] === HERDR_PICKER) {
      if (owned === FALLBACK) fallback = FALLBACK;
      said.push(`${key} opens cc-picker, Herdr's picker is on ${FALLBACK}`);
    }
  } else if (shadowed(keys, FALLBACK)) {
    // Herdr's picker would move to a key an enclosing section takes from it, so it stays on ⌘P.
    said.push(noRoom(boundIn(keys, FALLBACK).where));
  } else if (global[FALLBACK] === HERDR_PICKER) {
    // Already there: an earlier install recorded writing it, or it is the person's own, and either way it stays.
    if (owned === FALLBACK) fallback = FALLBACK;
    global[key] = PICKER;
    said.push(`${key} opens cc-picker, Herdr's picker is on ${FALLBACK}`);
  } else if (free(FALLBACK)) {
    global[FALLBACK] = HERDR_PICKER;
    fallback = FALLBACK;
    global[key] = PICKER;
    said.push(`${key} opens cc-picker, Herdr's picker is on ${FALLBACK}`);
  } else {
    // The fallback is someone else's key, so ⌘P stays where it is rather than leaving the person without a switcher.
    said.push(`key ${FALLBACK} is already bound to ${global[FALLBACK]}, so ${key} stays Herdr's picker's; cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`);
  }
  noteAlias(keys, key, said);
  return { said, fallback };
}

// Our own key can be shadowed the same way, by a section that wins over the keymap's: it is still worth taking (the
// builtin's binding was in the keymap too), but the person should know what the key reaches.
function noteAlias(keys, key, said) {
  const bound = boundIn(keys, key);
  if (bound && bound.where !== "the keymap") said.push(`${key} is also bound for ${bound.where}, which wins over the keymap's`);
}

const shadowed = (keys, name) => {
  const bound = boundIn(keys, name);
  return Boolean(bound) && bound.where !== "the keymap";
};

// Takes the picker mod's key back: ⌘P returns to Herdr's picker, the other key goes, and so does the fallback this
// installer recorded writing — while it still holds what was written, and only once our own key has been given back.
export function unbindPicker(keys, { owned = null } = {}) {
  const said = [];
  const global = keys.global;
  if (!global) return { said };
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
