const toId = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function nextBattleForm(forms, current, origin, available = () => true, eligible = () => true) {
  if (!forms) return undefined;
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

const mergedFormsCache = new WeakMap();
export function mergedBattleForms(snapshot) {
  if (!snapshot?.battleForms) return {};
  if (mergedFormsCache.has(snapshot)) return mergedFormsCache.get(snapshot);
  const merged = {};
  for (const scope of ['champions', 'national']) {
    for (const [formId, sources] of Object.entries(snapshot.battleForms[scope] || {})) {
      if (!Array.isArray(sources)) continue;
      merged[formId] = [...new Set([...(merged[formId] || []), ...sources])];
    }
  }
  mergedFormsCache.set(snapshot, merged);
  return merged;
}

export function isBattleOnlyForm(snapshot, id, entry = snapshot?.species?.[id]) {
  if (!entry) return false;
  const key = toId(entry.name || id);
  const forms = snapshot?.battleForms;
  if (forms) {
    return Boolean(Object.hasOwn(forms.champions || {}, key) || Object.hasOwn(forms.national || {}, key));
  }
  return Boolean(entry.mega);
}

export function availableBattleForms(snapshot, startId, scope = 'champions') {
  const start = snapshot?.species?.[startId];
  if (!start) return [];
  const effectiveScope = scope === 'national' || !start.champions ? 'national' : 'champions';
  const forms = snapshot?.battleForms?.[effectiveScope] || {};
  const requirements = snapshot?.battleFormRequirements?.[effectiveScope] || {};
  const dex = snapshot?.[effectiveScope];
  return Object.keys(forms).filter(formId => {
    if (formId === startId || !forms[formId]?.includes(startId)) return false;
    const entry = snapshot.species?.[formId];
    if (!entry) return false;
    if (effectiveScope === 'champions') {
      if (!entry.champions) return false;
      if (entry.requiredItems?.length && !entry.requiredItems.some(item => dex?.items?.[item]?.available)) return false;
      const req = requirements[formId];
      if (req?.ability && !dex?.abilities?.[req.ability]?.available) return false;
      if (req?.move && !dex?.moves?.[req.move]?.available) return false;
    }
    return true;
  });
}

function speciesMechanicsSignature(snapshot, id, entry, scope) {
  const national = scope === 'national' && entry.national ? entry.national : entry;
  const versionPool = [...new Set(entry.pool || [])].sort();
  const pool = scope === 'national' && entry.national?.pool?.length
    ? [...new Set(entry.national.pool)].sort()
    : versionPool;
  const abilities = scope === 'national' && entry.national?.abilities?.length ? entry.national.abilities : (entry.abilities || []);
  const reqItems = scope === 'national' && entry.national?.requiredItems?.length ? entry.national.requiredItems : (entry.requiredItems || []);
  return JSON.stringify({
    num: entry.num,
    base: entry.base || id,
    champions: Boolean(entry.champions),
    mega: Boolean(entry.mega),
    battleOnly: isBattleOnlyForm(snapshot, id, entry),
    types: national.types || entry.types,
    baseStats: national.baseStats || entry.baseStats,
    abilities,
    weightkg: national.weightkg ?? entry.weightkg,
    gender: (national.gender ?? entry.gender) || '',
    requiredItems: [...reqItems].sort(),
    versionPool,
    pool,
  });
}

const duplicateCache = new WeakMap();
export function duplicateSpeciesMap(snapshot, scope = 'champions') {
  if (!snapshot?.species) return new Map();
  let byScope = duplicateCache.get(snapshot);
  if (!byScope) duplicateCache.set(snapshot, byScope = new Map());
  const normalizedScope = scope === 'national' ? 'national' : 'champions';
  if (byScope.has(normalizedScope)) return byScope.get(normalizedScope);

  const entries = Object.entries(snapshot.species).sort(([idA, a], [idB, b]) =>
    (a.num - b.num) ||
    (Number(idB === b.base) - Number(idA === a.base)) ||
    a.name.localeCompare(b.name),
  );
  const bfMap = mergedBattleForms(snapshot);
  const seen = new Map();
  const representatives = new Map();

  for (const [id, entry] of entries) {
    const sig = speciesMechanicsSignature(snapshot, id, entry, normalizedScope);
    const existingId = seen.get(sig);
    if (existingId) {
      const key1 = toId(entry.name || id);
      const key2 = toId(snapshot.species[existingId].name || existingId);
      const src1 = bfMap[key1] || [];
      const src2 = bfMap[key2] || [];
      const shareBattleOrigin = src1.length > 0 && src1.some(origin => src2.includes(origin));
      if (!shareBattleOrigin) {
        representatives.set(id, existingId);
        continue;
      }
    } else {
      seen.set(sig, id);
    }
    representatives.set(id, id);
  }

  byScope.set(normalizedScope, representatives);
  return representatives;
}
