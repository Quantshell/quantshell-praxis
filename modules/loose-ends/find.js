// What counts as a loose end. Each rule: what to say, how serious it is, the pattern, and
// the files it is for (all files if there is no such pattern).

const CODE = /\.(m?[jt]sx?|cjs)$/;
export const RULES = [
  ['Unfinished merge', 'high', /^(<{7}|>{7}) /],
  ['Test that runs alone, so the others are skipped', 'high', /\b(test|it|describe)\.only\(/, CODE],
  ['Skipped test', 'medium', /\b(test|it|describe)\.skip\(/, CODE],
  ['Debugger stop', 'high', /^\s*debugger;?\s*$/, CODE],
  ['Debug output', 'low', /\bconsole\.(log|debug)\(/, /^(?!.*(test|script|bin|cli)).*\.(m?[jt]sx?|cjs)$/],
  ['Debug output', 'medium', /\b(breakpoint\(\)|pdb\.set_trace\(\)|dbg!\()/, /\.(py|rs)$/],
  ['Note to do something later', 'low', /\b(TODO|FIXME|XXX|HACK)\b/],
];

/** The loose ends in one file. */
export function looseEnds(name, text) {
  return text.split('\n').flatMap((line, index) => RULES
    .filter(([, , pattern, files]) => (!files || files.test(name)) && line.length < 2000 && pattern.test(line))
    .map(([title, level]) => ({ title, level, where: `${name}:${index + 1}` })));
}
