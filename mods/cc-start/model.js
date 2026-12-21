import { effortLevels } from "./effort.js";

// Split only a recognized trailing suffix: colons can also be part of a model ID.
export function modelSelection(agent, input) {
  const model = input.trim(), colon = model.lastIndexOf(":");
  if (colon !== -1) {
    const effortPick = model.slice(colon + 1);
    if (effortLevels(agent).includes(effortPick)) return { model: model.slice(0, colon).trimEnd(), effortPick };
  }
  return { model, effortPick: "" };
}
