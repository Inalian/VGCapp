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

/** Return the next eligible battle/base form id when switching a Pokémon in-battle. */
export function battleFormSwitchTarget({forms, requirements, species, current, origin, available, itemAvailable}) {
  if (!forms) return;
  return nextBattleForm(forms, current.id, origin?.id, available, id => {
    const entry = species[id];
    if (!entry) return false;
    const {ability, move} = requirements?.[id] || {};
    const required = entry.requiredItems || [];
    const hasItem = !required.length || (required.includes(current.item) && Boolean(itemAvailable(current.item)));
    return hasItem && (!ability || (origin?.ability ?? current.ability) === ability) && (!move || current.moves.includes(move));
  });
}

/** Build the next species/ability/formOrigin state after switching to `targetId`. */
export function switchBattleFormState({forms, current, origin, targetId, abilitiesFor}) {
  const formOrigin = forms?.[targetId] ? (origin || {id: current.id, ability: current.ability}) : undefined;
  const previousAbility = (origin?.id === targetId && origin.ability) || current.ability;
  const candidates = abilitiesFor(targetId);
  const ability = candidates.includes(previousAbility) ? previousAbility : (candidates[0] || '');
  return {id: targetId, ability, formOrigin};
}
