export function nextBattleForm(forms, current, origin, available, eligible) {
  const sources = forms[current] || [];
  const inBattle = Object.hasOwn(forms, current);
  let candidates = sources;
  if (!inBattle || sources.includes(origin)) {
    const start = inBattle ? origin : current;
    const family = [start, ...Object.keys(forms).filter(id => forms[id].includes(start))];
    const index = family.indexOf(current);
    candidates = [...family.slice(index + 1), ...family.slice(0, index)];
  }
  return candidates.find(id => id !== current && available(id) && eligible(id));
}
