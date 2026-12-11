// How long to wait after `quiet` runs in a row that failed or brought nothing new: `first` after a run that did,
// doubling with each quiet one, never more than `max`.
export const backoff = (quiet, first, max) => Math.min(max, first * 2 ** Math.max(0, quiet));
