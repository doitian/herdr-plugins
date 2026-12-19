// The picker's key in keys.json, kept out of install.mjs so both platforms' rules are tested on any machine. ⌘P is
// Herdr's own picker's key on macOS. On Windows and Linux ⌘P is the Windows key's, which Windows keeps for its
// projection switcher, while Ctrl+P is every shell's history, so the picker mod is on Ctrl+Shift+K — which is Herdr's
// own picker's key there.
//
// Neither the builtin's shortcut nor the person's own is clobbered. On both platforms Herdr's picker moves to this
// platform's fallback before its key is taken from it, and the key stays Herdr's picker's when that fallback is taken —
// including by a `terminal` or layout section, which win over the global one and would leave the person without a
// switcher. A key of the person's own is left and named. Only a fallback this installer writes is recorded as its own,
// so an uninstall gives back exactly that, and only a key this installer recorded taking is ever given back.

export const PICKER = "mod.open:cc-picker";
export const HERDR_PICKER = "mod.open:picker";
// Where Herdr's picker goes when this platform's key becomes this mod's: ⌘⌥P on macOS, Alt+Shift+P on Windows and Linux
// (free there, unlike Ctrl+Alt+P which is AltGr on Windows).
export const FALLBACK = "cmd-alt-p";
export const PC_FALLBACK = "alt-shift-p";
export const fallbackKey = (platform) => (platform === "darwin" ? FALLBACK : PC_FALLBACK);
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
const noRoom = (key, spare, where) => `key ${spare} is bound for ${where}, so ${key} stays Herdr's picker's; cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`;

// Binds the picker mod's key by editing `keys` in place. `key`, `picker` and `displaced` are what an earlier install
// recorded taking, writing and moving; the answer's `taken`, `fallback` and `displaced` are what this one owns — bound
// or written here, or kept from that record — for the caller to record, and `said` is what to tell the person. A key
// this installer never bound is never claimed, so nothing of the person's is given back on the strength of looking
// like ours.
export function bindPicker(keys, { platform, key: ownedKey = null, picker: ownedPicker = null, displaced = null } = {}) {
  const said = [];
  const global = (keys.global ??= {});
  const key = pickerKey(platform);
  const spare = fallbackKey(platform);
  let fallback = ownedKey === key ? ownedPicker : null;
  let displacedHere = ownedKey === key && displaced === true;
  let taken = null;
  // A key another platform's install recorded taking does nothing here: it goes, with the fallback Herdr's picker was
  // moved to there — never on its own, and never a key no install recorded taking. An install that had moved Herdr's
  // picker leaves it on this platform's key first when that key is free, so the move below keeps it reachable.
  let carried = false;
  for (const name of PICKER_KEYS.filter((each) => each !== key)) {
    if (name !== ownedKey || global[name] !== PICKER) continue;
    delete global[name];
    carried = true;
  }
  if (carried && displaced === true) {
    displacedHere = true;
    if (global[key] === undefined) global[key] = HERDR_PICKER;
  }
  if (ownedPicker && global[ownedPicker] === HERDR_PICKER && global[key] === HERDR_PICKER) {
    delete global[ownedPicker];
  }
  const held = global[key];
  if (!held) {
    // Nobody's key: nothing of Herdr's picker's to move.
    global[key] = PICKER;
    taken = key;
    said.push(`${key} opens cc-picker`);
  } else if (held !== HERDR_PICKER && held !== PICKER) {
    said.push(left(key, held));
  } else if (held === PICKER) {
    // Already this mod's. Only an install that recorded taking it may claim it, and only then is it given back later.
    if (ownedKey === key) taken = key;
    if (shadowed(keys, spare)) said.push(`key ${spare} is bound for ${boundIn(keys, spare).where}, so Herdr's picker has no key of its own; ${key} is still cc-picker's`);
    else if (global[spare] === HERDR_PICKER) {
      if (ownedPicker === spare) fallback = spare;
      said.push(`${key} opens cc-picker, Herdr's picker is on ${spare}`);
    }
  } else if (shadowed(keys, spare)) {
    // Herdr's picker would move to a key an enclosing section takes from it, so it stays on its own key.
    said.push(noRoom(key, spare, boundIn(keys, spare).where));
  } else if (global[spare] === HERDR_PICKER) {
    // Already there: an earlier install recorded writing it, or it is the person's own, and either way it stays.
    if (ownedPicker === spare) fallback = spare;
    displacedHere = true;
    global[key] = PICKER;
    taken = key;
    said.push(`${key} opens cc-picker, Herdr's picker is on ${spare}`);
  } else if (!global[spare]) {
    global[spare] = HERDR_PICKER;
    fallback = spare;
    displacedHere = true;
    global[key] = PICKER;
    taken = key;
    said.push(`${key} opens cc-picker, Herdr's picker is on ${spare}`);
  } else {
    // The fallback is someone else's key, so Herdr's picker stays where it is rather than leaving the person without a
    // switcher.
    said.push(`key ${spare} is already bound to ${global[spare]}, so ${key} stays Herdr's picker's; cc-picker has no key (herdr-app do mod.open --name cc-picker opens it)`);
  }
  noteAlias(keys, key, said);
  return { said, fallback, taken, displaced: displacedHere };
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

// Takes back what this installer recorded taking: the key it bound — returning to Herdr's picker when that is where it
// came from, free again when Herdr's picker was never on it — and the fallback it wrote, while that still holds what was
// written. A key no record accounts for is the person's, however it looks, and is left where it is. Older records
// predate `displaced`: their ⌘P always came from Herdr's picker, their Ctrl+Shift+K only from a free key.
export function unbindPicker(keys, { key = null, picker = null, displaced } = {}) {
  const said = [];
  const global = keys.global;
  if (!global) return { said };
  let released = false;
  if (key && global[key] === PICKER) {
    const restore = displaced ?? key === "cmd-p";
    if (restore) global[key] = HERDR_PICKER;
    else delete global[key];
    released = true;
    said.push(restore ? `${key} is Herdr's picker's again` : `${key} is free again`);
  }
  if (released && picker && global[picker] === HERDR_PICKER) {
    delete global[picker];
    said.push(`${picker} is free again`);
  }
  return { said };
}
