import {championStatsSpecies, statsId} from './battle-data.js';
import {battleFormSwitchTarget, duplicateSpeciesMap, switchBattleFormState} from './battle-forms.js';
import {usableChampionRanking} from './data-availability.js';
import {createCalculatorPokemon} from './pokemon-settings.js';
import {usageForFormat} from './usage-cache.js';

function maxResultDamage(result) {
  const dmg = result?.damage;
  if (typeof dmg === 'number') return dmg;
  if (!Array.isArray(dmg) || !dmg.length) return 0;
  if (Array.isArray(dmg[0])) return dmg.reduce((sum, part) => sum + Math.max(...part), 0);
  return Math.max(...dmg);
}

/** Return standard battle types in the active generation (excluding placeholder and Stellar). */
export function standardBattleTypes(generation) {
  return [...generation.types].map(type => type.name).filter(name => name !== '???' && name !== 'Stellar');
}

/** Pure type-chart multiplier of a single attacking `attackType` against `defenderTypes`. */
export function pureTypeEffectiveness(generation, moveEffectiveness, attackType, defenderTypes) {
  const probe = {type: attackType, named: () => false, hasType: (...names) => names.includes(attackType)};
  return defenderTypes.reduce((mult, defType) => mult * (
    moveEffectiveness ? moveEffectiveness(generation, probe, defType, false, false, false) :
      (generation.types.get(statsId(attackType))?.effectiveness?.[defType] ?? 1)
  ), 1);
}

/**
 * If a team member holds a required item that deterministically transforms it in battle
 * (such as Mega Stones, Primal Orbs, or Rusted Sword/Shield), resolve that active battle form.
 */
export function resolveTeamCoverageMember(snapshot, member, scope = 'champions') {
  if (!member || !snapshot?.species?.[member.id]) return member;
  const forms = snapshot.battleForms?.[scope];
  const requirements = snapshot.battleFormRequirements?.[scope];
  const targetId = battleFormSwitchTarget({
    forms,
    requirements,
    species: snapshot.species,
    current: member,
    origin: member.formOrigin,
    available: id => Boolean(snapshot.species[id] && (scope === 'national' || snapshot.species[id].champions)),
    itemAvailable: id => Boolean(id && (scope === 'champions' ? snapshot.champions.items[id]?.available : snapshot.national.items[id])),
  });
  const targetEntry = targetId && snapshot.species[targetId];
  if (!targetEntry?.requiredItems?.length || !targetEntry.requiredItems.includes(member.item)) return member;
  const next = switchBattleFormState({
    forms,
    current: member,
    origin: member.formOrigin,
    targetId,
    abilitiesFor: id => {
      const sp = snapshot.species[id];
      return [...(sp?.abilities || []), ...((scope === 'national' && sp?.national?.abilities) || [])];
    },
  });
  return {...member, ...next};
}

function buildProbePokemon(calcApi, generation, {name = 'Pikachu', types = ['Normal'], ability = '', item = '', teraType, damaged = false} = {}) {
  const baseStats = {hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100};
  const mon = createCalculatorPokemon(calcApi, generation, 'Pikachu', {
    level: 100,
    nature: 'Hardy',
    ability: ability || undefined,
    item: item || undefined,
    teraType: teraType || undefined,
    overrides: {
      name,
      types,
      baseStats,
      weightkg: 50,
      abilities: {0: ability || 'Illuminate'},
    },
  });
  if (damaged && mon.maxHP() > 1) mon.originalCurHP = mon.maxHP() - 1;
  return mon;
}

function resolveAbilityName(snapshot, generation, abilityId) {
  if (!abilityId) return '';
  return generation.abilities.get(abilityId)?.name ||
    snapshot.champions?.abilities?.[abilityId]?.name ||
    snapshot.national?.abilities?.[abilityId]?.name || '';
}

function resolveItemName(snapshot, generation, itemId) {
  if (!itemId) return '';
  return generation.items.get(itemId)?.name ||
    snapshot.champions?.items?.[itemId]?.name ||
    snapshot.national?.items?.[itemId]?.name || '';
}

function createProbeMove(calcApi, generation, moveData) {
  const known = generation.moves.get(statsId(moveData.name));
  if (known) return new calcApi.Move(generation, known.name);
  return new calcApi.Move(generation, 'Tackle', {
    overrides: {
      name: moveData.name,
      type: moveData.type,
      category: moveData.category,
      basePower: moveData.basePower || 80,
      flags: {},
    },
  });
}

/**
 * Compile one team member's offensive move probes and defensive per-type multipliers
 * using `@smogon/calc` directly so abilities (Levitate, Flash Fire, Pixilate, Scrappy, Thick Fat, etc.)
 * are evaluated natively by the engine without any local hardcoded ability tables.
 */
export function compileMemberCoverage({calcApi, moveEffectiveness, generation, snapshot, member, scope = 'champions'}) {
  const resolved = resolveTeamCoverageMember(snapshot, member, scope);
  const entry = snapshot.species[resolved.id];
  if (!entry) return null;
  const types = standardBattleTypes(generation);
  const abilityName = resolveAbilityName(snapshot, generation, resolved.ability);
  const itemName = resolveItemName(snapshot, generation, resolved.item);

  // 1. Offensive probes for each configured damaging move
  const attacker = buildProbePokemon(calcApi, generation, {
    name: entry.name,
    types: entry.types,
    ability: abilityName,
    item: itemName,
    teraType: resolved.teraType,
  });
  const normalDummy = buildProbePokemon(calcApi, generation, {name: 'Eevee', types: ['Normal']});
  const ghostDummy = buildProbePokemon(calcApi, generation, {name: 'Misdreavus', types: ['Ghost']});
  const flyingDummy = buildProbePokemon(calcApi, generation, {name: 'Tornadus', types: ['Flying']});

  const attackMoves = [];
  for (const rawMoveId of resolved.moves || []) {
    const moveId = statsId(rawMoveId);
    if (!moveId) continue;
    const moveData = snapshot.champions?.moves?.[moveId] || snapshot.national?.moves?.[moveId];
    if (!moveData || !moveData.category || moveData.category === 'Status') continue;
    if (!moveData.type || moveData.type === '???') continue;

    const baseRes = calcApi.calculate(generation, attacker.clone(), normalDummy.clone(), createProbeMove(calcApi, generation, moveData));
    const effectiveMove = baseRes.move;
    const effectiveType = effectiveMove.type;
    if (!effectiveType || effectiveType === '???' || effectiveType === 'Stellar') continue;

    let isGhostRevealed = false;
    if (effectiveType === 'Normal' || effectiveType === 'Fighting') {
      const ghostRes = calcApi.calculate(generation, attacker.clone(), ghostDummy.clone(), createProbeMove(calcApi, generation, moveData));
      isGhostRevealed = maxResultDamage(ghostRes) > 0;
    }
    let hitsFlying = false;
    if (effectiveType === 'Ground') {
      const flyingRes = calcApi.calculate(generation, attacker.clone(), flyingDummy.clone(), createProbeMove(calcApi, generation, moveData));
      hitsFlying = maxResultDamage(flyingRes) > 0;
    }

    const perType = {};
    for (const defType of types) {
      perType[defType] = hitsFlying && defType === 'Flying'
        ? 1
        : moveEffectiveness(generation, effectiveMove, defType, isGhostRevealed, false, false);
    }
    attackMoves.push({id: moveId, type: effectiveType, perType});
  }

  // 2. Defensive multipliers against each standard attacking type (damaged=true avoids one-shot full-HP shields like Multiscale)
  const neutralAttacker = buildProbePokemon(calcApi, generation, {name: 'Mew', types: ['Psychic'], damaged: true});
  const defenderWithAbility = buildProbePokemon(calcApi, generation, {
    name: entry.name,
    types: entry.types,
    ability: abilityName,
    damaged: true,
  });
  const defenderNoAbility = buildProbePokemon(calcApi, generation, {
    name: entry.name,
    types: entry.types,
    ability: '',
    damaged: true,
  });

  const defenseByType = {};
  for (const atkType of types) {
    const pure = pureTypeEffectiveness(generation, moveEffectiveness, atkType, entry.types);
    if (pure === 0) {
      defenseByType[atkType] = 0;
      continue;
    }
    const makeTypeMove = () => new calcApi.Move(generation, 'Tackle', {
      overrides: {name: `${atkType} Probe`, type: atkType, category: 'Special', basePower: 1000, flags: {}},
    });
    const withAbilRes = calcApi.calculate(generation, neutralAttacker.clone(), defenderWithAbility.clone(), makeTypeMove());
    const dmgWith = maxResultDamage(withAbilRes);
    if (dmgWith === 0) {
      defenseByType[atkType] = 0;
      continue;
    }
    if (!abilityName) {
      defenseByType[atkType] = pure;
      continue;
    }
    const noAbilRes = calcApi.calculate(generation, neutralAttacker.clone(), defenderNoAbility.clone(), makeTypeMove());
    const dmgWithout = maxResultDamage(noAbilRes);
    const ratio = dmgWithout > 0 ? Math.round((dmgWith / dmgWithout) * 16) / 16 : 1;
    defenseByType[atkType] = pure * ratio;
  }

  return {id: resolved.id, baseId: member.id, num: entry.num, types: entry.types, attackMoves, defenseByType};
}

/**
 * Enumerate canonical Pokédex species in `scope` (`'champions'` or `'national'`),
 * including Mega / item-gated forms while skipping cosmetic duplicates and transient non-item battle forms.
 */
export function coverageSpeciesPool(snapshot, scope = 'champions') {
  const canonical = id => (snapshot.species[snapshot.species[id]?.group] ? snapshot.species[id].group : id);
  const representatives = duplicateSpeciesMap(snapshot, scope);
  const forms = snapshot.battleForms?.[scope] || {};
  const entries = Object.entries(snapshot.species)
    .filter(([id, entry]) => {
      if (canonical(id) !== id || representatives.get(id) !== id) return false;
      if (scope !== 'national' && !entry.champions) return false;
      if (Object.hasOwn(forms, id) && !entry.mega && !entry.requiredItems?.length) return false;
      return true;
    })
    .sort(([, a], [, b]) => a.num - b.num || a.name.localeCompare(b.name));
  return entries;
}

/** Build a lookup `id -> usagePercentage` (0..100) for the chosen `(scope, statsSource, mode)`. */
export function buildCoverageUsageMap({snapshot, championCache, scope = 'champions', statsSource = 'champions', mode = 'doubles'}) {
  const rates = new Map();
  const effectiveSource = scope === 'national' ? 'showdown' : statsSource;
  if (effectiveSource === 'champions') {
    const ranking = usableChampionRanking(snapshot, championCache, mode) ||
      championCache?.[mode]?.ranking || snapshot?.championBattleData?.[mode]?.ranking;
    const rows = ranking?.rankings || [];
    for (const row of rows) {
      if (row?.id && Number.isFinite(row.rate)) rates.set(row.id, row.rate);
    }
    return id => {
      if (rates.has(id)) return rates.get(id);
      const baseId = championStatsSpecies(snapshot, id);
      if (baseId !== id && rates.has(baseId)) {
        const entry = snapshot.species[id];
        const detail = championCache?.[mode]?.details?.[baseId]?.data || snapshot?.championBattleData?.[mode]?.details?.[baseId]?.data;
        const reqItem = entry?.requiredItems?.[0];
        const itemRate = reqItem && detail?.itemRates?.[reqItem];
        if (Number.isFinite(itemRate)) return (rates.get(baseId) * itemRate) / 100;
        return rates.get(baseId);
      }
      return null;
    };
  }
  const pairs = scope === 'national'
    ? [['championNationalFormats', 'championNationalUsage'], ['nationalFormats', 'nationalUsage']]
    : [['formats', 'usage']];
  for (const [formatsKey, usageKey] of pairs) {
    const report = usageForFormat(snapshot?.[usageKey]?.[mode], snapshot?.[formatsKey]?.[mode]);
    if (report?.data && Object.keys(report.data).length) {
      for (const [id, row] of Object.entries(report.data)) {
        if (Number.isFinite(row?.usage)) rates.set(id, row.usage * 100);
      }
      break;
    }
  }
  return id => (rates.has(id) ? rates.get(id) : null);
}

/**
 * Analyze a team's offensive and defensive blind spots across the selected Pokédex pool.
 * - Attack blind spot: max effectiveness of all checked team damaging moves against target's pure types < `attackLimit` (2 or 1).
 * - Defense blind spot: target has at least one STAB type that NO checked team member resists/immunes (`< 1`).
 */
export function analyzeTeamBlindSpots({
  calcApi,
  moveEffectiveness,
  generation,
  snapshot,
  teamMembers,
  scope = 'champions',
  attackThreshold = 2,
}) {
  const compiledTeam = (teamMembers || [])
    .filter(Boolean)
    .map(member => compileMemberCoverage({calcApi, moveEffectiveness, generation, snapshot, member, scope}))
    .filter(Boolean);

  if (!compiledTeam.length) {
    return {compiledTeam, results: [], byId: new Map()};
  }

  const allMoves = compiledTeam.flatMap(member => member.attackMoves);
  const unresistedTypeCache = new Map();
  for (const type of standardBattleTypes(generation)) {
    const someoneResists = compiledTeam.some(member => (member.defenseByType[type] ?? 1) < 1);
    unresistedTypeCache.set(type, !someoneResists);
  }

  const pool = coverageSpeciesPool(snapshot, scope);
  const results = [];
  const byId = new Map();

  for (const [id, entry] of pool) {
    let bestAttack = 0;
    if (allMoves.length) {
      bestAttack = 0;
      for (const move of allMoves) {
        const mult = entry.types.reduce((acc, defType) => acc * (move.perType[defType] ?? 1), 1);
        if (mult > bestAttack) bestAttack = mult;
      }
    }
    const isAttackBlind = !allMoves.length || bestAttack < attackThreshold;
    const unresistedTypes = entry.types.filter(type => unresistedTypeCache.get(type));
    const isDefenseBlind = unresistedTypes.length > 0;

    if (isAttackBlind || isDefenseBlind) {
      const record = {id, entry, bestAttack, unresistedTypes, isAttackBlind, isDefenseBlind};
      results.push(record);
      byId.set(id, record);
    }
  }

  return {compiledTeam, results, byId};
}

/** Sort blind-spot records by `'usage'`, `'num'`, or `'type'`. */
export function sortBlindSpotRecords(records, {sortBy = 'usage', order = -1, getUsage, typeLabel = t => t} = {}) {
  const list = [...records];
  list.sort((left, right) => {
    const a = left.entry;
    const b = right.entry;
    if (sortBy === 'usage') {
      const uA = getUsage ? getUsage(left.id) : null;
      const uB = getUsage ? getUsage(right.id) : null;
      if ((uA == null) !== (uB == null)) return uA == null ? 1 : -1;
      if (uA != null && uB != null && uA !== uB) return (uA - uB) * order;
      if (Boolean(a.mega) !== Boolean(b.mega)) return a.mega ? 1 : -1;
    } else if (sortBy === 'num') {
      const diff = (a.num - b.num) * order;
      if (diff) return diff;
    } else if (sortBy === 'type') {
      const primary = typeLabel(a.types[0]).localeCompare(typeLabel(b.types[0]), 'zh-CN') * order;
      if (primary) return primary;
      const secondary = (a.types[1] ? typeLabel(a.types[1]) : '').localeCompare(b.types[1] ? typeLabel(b.types[1]) : '', 'zh-CN') * order;
      if (secondary) return secondary;
    }
    return (a.num - b.num) || a.name.localeCompare(b.name);
  });
  return list;
}

/**
 * Recommend pure-type patch Pokémon (including Mega Evolutions) for the user-selected blind-spot targets.
 * - `mode === 'attack'`: candidate has at least one STAB type hitting target for `>= 2x`.
 * - `mode === 'defense'`: candidate resists/immunes (`< 1x`) ALL of target's currently unresisted STAB types
 *   AND takes `<= 1x` from all of target's STAB types.
 */
export function recommendBlindSpotPatches({
  generation,
  moveEffectiveness,
  snapshot,
  mode,
  selectedTargets,
  checkedTeamMembers = [],
  scope = 'champions',
  getUsage,
}) {
  if ((mode !== 'attack' && mode !== 'defense') || !selectedTargets?.length) return [];
  const existingNums = new Set(
    checkedTeamMembers
      .filter(Boolean)
      .map(member => snapshot.species[member.id]?.num)
      .filter(Number.isFinite),
  );
  const pool = coverageSpeciesPool(snapshot, scope);
  const recommendations = [];

  for (const [id, entry] of pool) {
    if (existingNums.has(entry.num)) continue;
    const solved = [];
    for (const target of selectedTargets) {
      const targetTypes = target.entry.types;
      if (mode === 'attack') {
        const hitsSuperEffective = entry.types.some(
          stab => pureTypeEffectiveness(generation, moveEffectiveness, stab, targetTypes) >= 2,
        );
        if (hitsSuperEffective) solved.push(target);
      } else {
        const needed = target.unresistedTypes?.length ? target.unresistedTypes : targetTypes;
        const resistsNeeded = needed.every(
          atkType => pureTypeEffectiveness(generation, moveEffectiveness, atkType, entry.types) < 1,
        );
        const safeFromAll = resistsNeeded && targetTypes.every(
          atkType => pureTypeEffectiveness(generation, moveEffectiveness, atkType, entry.types) <= 1,
        );
        if (safeFromAll) solved.push(target);
      }
    }
    if (solved.length) {
      recommendations.push({
        id,
        entry,
        solved,
        usage: getUsage ? getUsage(id) : null,
      });
    }
  }

  recommendations.sort((left, right) => {
    const countDiff = right.solved.length - left.solved.length;
    if (countDiff) return countDiff;
    const uA = left.usage;
    const uB = right.usage;
    if ((uA == null) !== (uB == null)) return uA == null ? 1 : -1;
    if (uA != null && uB != null && uA !== uB) return uB - uA;
    if (Boolean(left.entry.mega) !== Boolean(right.entry.mega)) return left.entry.mega ? 1 : -1;
    return (left.entry.num - right.entry.num) || left.entry.name.localeCompare(right.entry.name);
  });

  return recommendations;
}
