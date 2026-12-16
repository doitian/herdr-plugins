// What cc-task.mjs is asked for a task's files. They are in the repo of the task's notes' lead agent, which may be on
// another machine: `on` names it, empty on this computer. `notes` and `clear` do their file work wherever it says.
export const notesArgs = (n) => ({ root: n.root, file: n.file, section: n.section, heading: n.heading, on: n.machine ?? null });
export const clearArgs = (n) => ({ root: n.root, key: n.key, on: n.machine ?? null });

// A task's notes as one line to paste into an agent's terminal: the file as an `@` reference, and the heading when a
// section of a file is what tells them apart. `/` on every OS, and not the separator this computer joins a path with:
// a Windows root comes with backslashes. A path with a space takes quotes, the `@` outside them as a prompt reads it.
export const promptOf = (n) => {
  const root = n.root.replace(/\\/g, "/").replace(/\/+$/, "");
  const path = `${root}/.agents/tasks/${n.file}`;
  const ref = path.includes(" ") ? `@"${path}"` : `@${path}`;
  return n.section ? `${ref} under heading "## ${n.section}"` : ref;
};
