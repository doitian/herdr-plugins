// What cc-task.mjs is asked for a task's files. They are in the repo of the task's notes' lead agent, which may be on
// another machine: `on` names it, empty on this computer. `notes` and `clear` do their file work wherever it says.
export const notesArgs = (n) => ({ root: n.root, file: n.file, section: n.section, heading: n.heading, on: n.machine ?? null });
export const clearArgs = (n) => ({ root: n.root, key: n.key, on: n.machine ?? null });
