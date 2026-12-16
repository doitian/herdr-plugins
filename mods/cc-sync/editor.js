// The command and arguments that open `file`: the first of `names` that holds anything (settings' notes.editor, then
// this computer's $EDITOR), split on whitespace, and nvim when none does. The file goes last, unquoted, as
// notes.editor's value always has. A mod's imports stay in its own folder, so cc-tasks keeps its own copy
// (test/editor.test.mjs).
export function editorArgv(file, ...names) {
  const words = names.map((name) => String(name ?? "").trim().split(/\s+/).filter(Boolean));
  return [...(words.find((chosen) => chosen.length) ?? ["nvim"]), file];
}
