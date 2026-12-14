// One step of the Tasks toggle, from whether the column shows and which view it shows: a hidden column and the details
// page both come back as the list, and the list hides the column. No Herdr imports, so test/cycle.test.mjs runs it.
export const nextStep = (shown, view) => (!shown || view !== "list" ? "show" : "hide");
