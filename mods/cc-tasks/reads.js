// Reading a task's notes takes a while, and more than one read can be in the air — the minute refresh, the one a task
// is shown with, the one an action sets off — while a write lands between two of their answers. What an older read
// found is not the notes as they are then: a read that saw no document may not put the Notes row's "Create in Linear"
// back over the document a write just made.
//
// `opened` numbers a read: the panel keeps one number per task's notes, and asks for one when it starts a read, and
// again when something writes them. `current` says whether a read's answer is still the one to keep — every read
// opened after it, and every write, makes it stale. The panel itself is no module node --test can load, so the rule
// is here.
export const opened = (reads, id) => (reads[id] = (reads[id] ?? 0) + 1);
export const current = (reads, id, read) => reads[id] === read;
