// How the notes editor is given a line, by what settings' `notes.editor` resolves to: the vi family takes `+12` before
// the file, VS Code's takes `--goto` and a `file:line` argument, and the rest that take a line spell it `file:line`.
// An editor not listed opens at the top, as it always has, and so does any editor given no line.
const VI = new Set(["vim", "nvim", "vi"]);
const GOTO = new Set(["code", "code-insiders", "codium"]);
const AT_FILE = new Set(["hx", "zed", "subl"]);

export function editorArgv(editor, file, line = null) {
  const argv = editor.length ? [...editor] : ["nvim"];
  const command = argv.shift();
  if (!(Number.isInteger(line) && line > 0)) return [command, ...argv, file];
  if (VI.has(command)) return [command, ...argv, `+${line}`, file];
  if (GOTO.has(command)) return [command, ...argv, "--goto", `${file}:${line}`];
  if (AT_FILE.has(command)) return [command, ...argv, `${file}:${line}`];
  return [command, ...argv, file];
}
