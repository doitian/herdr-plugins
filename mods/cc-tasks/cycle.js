// One step of the Tasks toggle, from whether the column shows and which view it shows: a hidden column comes back as
// the list, the list goes to the details, and the details hide it. No Herdr imports, so test/cycle.test.mjs runs it.
export const nextStep = (shown, view) => (!shown ? "show" : view === "list" ? "details" : "hide");
