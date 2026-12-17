// How the notes editor is asked for a file, by what settings' `notes.editor` resolves to: its own words, and the file
// last. An editor nobody named is nvim.
export function editorArgv(editor, file) {
  const argv = editor.length ? [...editor] : ["nvim"];
  return [...argv, file];
}
