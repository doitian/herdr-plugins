// A file on this computer opens in a tab of a space here, not with `terminal.open`: that uses the shown space, which
// may be another machine's, where the file isn't and the shell may not be the one this argv is written for. The shown
// space when it is here, else the first here, else a new space here.
export function openHere(list, argv, folder, name) {
  const here = list.find((s) => s.active && !s.machine) ?? list.find((s) => !s.machine);
  return here
    ? ["tab.new", { space: here.id, folder, argv, name }]
    : ["space.new", { machine: "", folder, argv, tab: name }];
}
