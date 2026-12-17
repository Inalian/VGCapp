import {scopedSpecies} from './investment.js';
import {championStatsSpecies, sameChampionSeason, statsId} from './battle-data.js';
import {battleFormSwitchTarget, duplicateSpeciesMap, switchBattleFormState} from './battle-forms.js';
import {usableChampionRanking} from './data-availability.js';
import {createCalculatorPokemon} from './pokemon-settings.js';
import {showdownContext} from './usage-cache.js';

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

function buildProbePokemon(calcApi, generation, {name = 'Pikachu', types = ['Normal'], ability = '', damaged = false} = {}) {
  const baseStats = {hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100};
  const mon = createCalculatorPokemon(calcApi, generation, 'Pikachu', {
    nature: 'Hardy',
    ability: ability || undefined,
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

const resolveAbilityName = (generation, id) => (id ? generation.abilities.get(id)?.name || '' : '');
const createProbeMove = (api, gen, id) => new api.Move(gen, gen.moves.get(id).name);

function computeDefenseProfile({calcApi, moveEffectiveness, generation, name, types: defTypes, abilityName}) {
  const allTypes = standardBattleTypes(generation);
  const chart = {};
  const defenseByType = {};
  const neutralAttacker = abilityName && calcApi
    ? buildProbePokemon(calcApi, generation, {name: 'Mew', types: ['Psychic'], damaged: true})
    : null;
  const baseline = neutralAttacker
    ? buildProbePokemon(calcApi, generation, {name, types: defTypes, damaged: true})
    : null;
  const regular = neutralAttacker
    ? buildProbePokemon(calcApi, generation, {name, types: defTypes, ability: abilityName, damaged: true})
    : null;

  for (const type of allTypes) {
    const pure = (chart[type] = pureTypeEffectiveness(generation, moveEffectiveness, type, defTypes));
    if (!regular) {
      defenseByType[type] = pure;
      continue;
    }
    // Only count protection that works on both sides of the physical/special split.
    const ratios = ['Physical', 'Special'].map(category => {
      const probeMove = new calcApi.Move(generation, 'Tackle', {
        overrides: {name: `${type} Probe`, type, category, basePower: 150, flags: {}},
      });
      const normal = maxResultDamage(calcApi.calculate(generation, neutralAttacker, baseline, probeMove));
      const value = maxResultDamage(calcApi.calculate(generation, neutralAttacker, regular, probeMove));
      if (!value) return 0;
      return normal ? pure * Math.round((value / normal) * 16) / 16 : pure;
    });
    defenseByType[type] = Math.max(...ratios);
  }
  return {chart, defenseByType};
}

/**
 * Compile one team member's offensive move probes and defensive per-type multipliers
 * based strictly on its types and ability via `@smogon/calc` (falling back to pure types
 * if an ability or move is not supported by the active engine).
 */
export function compileMemberCoverage({calcApi, moveEffectiveness, generation, snapshot, member, scope = 'champions'}) {
  const resolved = resolveTeamCoverageMember(snapshot, member, scope);
  const entry = scopedSpecies(snapshot, resolved.id, scope);
  if (!entry) return null;
  const abilityName = resolveAbilityName(generation, resolved.ability);
  const {attackMoves, unsupported} = probeAttacks({
    calcApi,
    generation,
    moveEffectiveness,
    snapshot,
    scope,
    entry,
    abilityName,
    moves: resolved.moves,
  });
  const {chart, defenseByType} = computeDefenseProfile({
    calcApi,
    moveEffectiveness,
    generation,
    name: entry.name,
    types: entry.types,
    abilityName,
  });
  const unknown = resolved.ability && !abilityName ? [resolved.ability] : [];
  return {
    id: resolved.id,
    baseId: member.id,
    ability: resolved.ability || '',
    num: entry.num,
    types: entry.types,
    attackMoves,
    defenseByType,
    chart,
    unsupported,
    unknown,
  };
}

function probeAttacks({calcApi, generation, moveEffectiveness, snapshot, scope, entry, abilityName, moves}) {
  const types = standardBattleTypes(generation);
  const attacker = buildProbePokemon(calcApi, generation, {
    name: entry.name,
    types: entry.types,
    ability: abilityName,
  });
  const normalDummy = buildProbePokemon(calcApi, generation, {name: 'Eevee', types: ['Normal']});
  const ghostDummy = buildProbePokemon(calcApi, generation, {name: 'Misdreavus', types: ['Ghost']});
  const flyingDummy = buildProbePokemon(calcApi, generation, {name: 'Tornadus', types: ['Flying']});

  const attackMoves = [];
  const unsupported = [];
  for (const rawMoveId of moves || []) {
    const moveId = statsId(rawMoveId);
    if (!moveId) continue;
    const moveData = snapshot[scope]?.moves?.[moveId] || snapshot.national?.moves?.[moveId];
    if (moveData?.category === 'Status') continue;
    if (!moveData) {
      unsupported.push(moveId);
      continue;
    }
    if (!moveData.type || moveData.type === '???' || moveData.type === 'Stellar') continue;

    if (!generation.moves.get(moveId)) {
      unsupported.push(moveId);
      const perType = {};
      for (const defType of types) {
        perType[defType] = pureTypeEffectiveness(generation, moveEffectiveness, moveData.type, [defType]);
      }
      attackMoves.push({id: moveId, type: moveData.type, perType});
      continue;
    }

    const baseRes = calcApi.calculate(generation, attacker.clone(), normalDummy.clone(), createProbeMove(calcApi, generation, moveId));
    const effectiveMove = baseRes.move;
    const effectiveType = effectiveMove.type;
    if (!effectiveType || effectiveType === '???' || effectiveType === 'Stellar') continue;

    let isGhostRevealed = false;
    if (effectiveType === 'Normal' || effectiveType === 'Fighting') {
      const ghostRes = calcApi.calculate(generation, attacker.clone(), ghostDummy.clone(), createProbeMove(calcApi, generation, moveId));
      isGhostRevealed = maxResultDamage(ghostRes) > 0;
    }
    let hitsFlying = false;
    if (effectiveType === 'Ground') {
      const flyingRes = calcApi.calculate(generation, attacker.clone(), flyingDummy.clone(), createProbeMove(calcApi, generation, moveId));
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

  return {attackMoves, unsupported};
}

/**
 * Enumerate canonical Pokédex species in `scope` (`'champions'` or `'national'`),
 * including Mega / item-gated forms while skipping cosmetic duplicates and transient non-item battle forms.
 */
export function coverageSpeciesPool(snapshot, scope = 'champions', battleMode) {
  const canonical = id => (snapshot.species[snapshot.species[id]?.group] ? snapshot.species[id].group : id);
  const representatives = duplicateSpeciesMap(snapshot, scope);
  const forms = snapshot.battleForms?.[scope] || {};
  return Object.entries(snapshot.species)
    .filter(([id, entry]) => {
      if (canonical(id) !== id || representatives.get(id) !== id) return false;
      if (scope !== 'national' && (!entry.champions || (battleMode && entry.legal?.[battleMode] === false))) return false;
      if (Object.hasOwn(forms, id) && !entry.mega && !entry.requiredItems?.length) return false;
      return true;
    })
    .map(([id]) => [id, scopedSpecies(snapshot, id, scope)])
    .sort(([, a], [, b]) => a.num - b.num || a.name.localeCompare(b.name));
}

/** Build a lookup `id -> usageScore` for the chosen `(scope, statsSource, mode)`. */
export function buildCoverageUsageMap({snapshot, championCache, scope = 'champions', statsSource = 'champions', mode = 'doubles'}) {
  const rates = new Map();
  const activeCache = championCache || snapshot?.championBattleData;
  if (scope !== 'national' && statsSource === 'champions') {
    const ranking = usableChampionRanking(snapshot, activeCache, mode);
    for (const row of ranking?.rankings || []) {
      if (row.id && row.rank > 0) rates.set(row.id, 1 / row.rank);
    }
    // Reciprocal rank is used only for ordering. Forms inherit the base ranking.
    return id => rates.get(id) ?? rates.get(championStatsSpecies(snapshot, id)) ?? null;
  }
  const {report} = showdownContext(snapshot, scope, mode);
  for (const [id, row] of Object.entries(report?.data || {})) {
    if (Number.isFinite(row.usage) && row.usage > 0) rates.set(id, row.usage * 100);
  }
  return id => rates.get(id) ?? null;
}

export function compareByUsage(left, right) {
  const uA = left.usage;
  const uB = right.usage;
  if ((uA == null) !== (uB == null)) return uA == null ? 1 : -1;
  if (uA != null && uB != null && uA !== uB) return uB - uA;
  const a = left.entry;
  const b = right.entry;
  if (Boolean(a?.mega) !== Boolean(b?.mega)) return a?.mega ? 1 : -1;
  return ((a?.num ?? 0) - (b?.num ?? 0)) || String(a?.name || '').localeCompare(String(b?.name || ''));
}

export function sortPokemonByUsage(rows, getUsage) {
  return rows
    .map(row => ({...row, usage: row.usage !== undefined ? row.usage : (getUsage?.(row.id) ?? null)}))
    .sort(compareByUsage);
}

const typeKey = types => [...types].sort().join('+');
const effectiveness = (move, types) => types.reduce((ratio, type) => ratio * (move.perType[type] ?? 1), 1);

function typeGroups(pool) {
  const groups = new Map();
  for (const [id, entry] of pool) {
    const key = typeKey(entry.types);
    if (!groups.has(key)) groups.set(key, {id: key, entry: {types: entry.types}, examples: []});
    groups.get(key).examples.push({id, entry});
  }
  return [...groups.values()];
}

export function analyzeTeamBlindSpots({
  calcApi, moveEffectiveness, generation, snapshot, teamMembers, scope = 'champions', attackThreshold = 2, battleMode,
}) {
  const compiledTeam = (teamMembers || [])
    .filter(Boolean)
    .map(member => compileMemberCoverage({calcApi, moveEffectiveness, generation, snapshot, member, scope}))
    .filter(Boolean);
  const results = [];
  const byId = new Map();
  const defense = [];
  if (!compiledTeam.length) return {compiledTeam, results, byId, defense};

  const pool = coverageSpeciesPool(snapshot, scope, battleMode);
  const groups = typeGroups(pool);

  for (const type of standardBattleTypes(generation)) {
    const examples = pool.filter(([, entry]) => entry.types.includes(type)).map(([id, entry]) => ({id, entry}));
    if (!examples.length) continue;
    const members = compiledTeam.map(member => ({member, mult: member.defenseByType[type]}));
    const weak = members.filter(row => row.mult > 1);
    const immune = members.filter(row => row.mult === 0);
    const resist = members.filter(row => row.mult > 0 && row.mult < 1);
    const isDefenseBlind = !immune.length && !resist.length;
    defense.push({
      id: type,
      entry: {types: [type]},
      examples,
      members,
      weak,
      resist,
      immune,
      isDefenseBlind,
      unresistedTypes: isDefenseBlind ? [type] : [],
      risk: weak.length * 2 + weak.filter(r => r.mult >= 4).length - resist.length - immune.length * 2,
    });
  }

  const gaps = new Set(defense.filter(row => row.isDefenseBlind).map(row => row.id));
  for (const group of groups) {
    const {types} = group.entry;
    const attacks = compiledTeam.flatMap(member => member.attackMoves.map(move => ({
      member,
      move,
      mult: effectiveness(move, types),
    }))).sort((a, b) => b.mult - a.mult);
    const bestAttack = attacks[0]?.mult ?? 0;
    const isAttackBlind = bestAttack < attackThreshold;
    const unresistedTypes = types.filter(type => gaps.has(type));
    const switches = compiledTeam.filter(member =>
      types.every(t => member.defenseByType[t] <= 1) && types.some(t => member.defenseByType[t] < 1));
    const isDefenseBlind = unresistedTypes.length > 0;
    const record = {
      ...group,
      attacks,
      bestAttack,
      isAttackBlind,
      unresistedTypes,
      isDefenseBlind,
      switches,
      risk: (isAttackBlind ? 4 : 0) + (switches.length ? 0 : 2) + (isDefenseBlind ? 1 : 0) - bestAttack,
    };
    results.push(record);
    for (const {id} of group.examples) byId.set(id, record);
  }
  return {compiledTeam, results, byId, defense};
}

// A group's leading representative determines its position. Summing rates double counts forms.
export function sortBlindSpotRecords(records, {sortBy = 'usage', order = -1, getUsage, typeLabel = t => t} = {}) {
  const list = records.map(record => {
    const examples = sortPokemonByUsage(record.examples, getUsage);
    return {...record, examples, usage: examples[0]?.usage ?? null};
  });
  return list.sort((a, b) => {
    if (sortBy === 'usage') {
      if ((a.usage == null) !== (b.usage == null)) return a.usage == null ? 1 : -1;
      if (a.usage !== b.usage) return (a.usage - b.usage) * order;
    }
    if (sortBy === 'risk' && a.bestAttack !== b.bestAttack) return (b.bestAttack - a.bestAttack) * order;
    if (sortBy !== 'type' && a.risk !== b.risk) return (a.risk - b.risk) * (sortBy === 'risk' ? order : -1);
    return a.entry.types.map(typeLabel).join('/').localeCompare(b.entry.types.map(typeLabel).join('/'), 'zh-CN') * (sortBy === 'type' ? order : 1);
  });
}

function memberMoveRates({snapshot, memberId, scope, battleMode, statsSource, championCache}) {
  const activeCache = championCache || snapshot?.championBattleData;
  if (statsSource === 'champions' && scope === 'champions') {
    const ranking = usableChampionRanking(snapshot, activeCache, battleMode);
    const details = ranking && activeCache?.[battleMode]?.details?.[championStatsSpecies(snapshot, memberId)];
    return details && sameChampionSeason(details, ranking) ? details.data?.moveRates : undefined;
  }
  const {report} = showdownContext(snapshot, scope, battleMode);
  return report?.data?.[memberId]?.moveRates;
}

export function recommendTeamMoves({
  calcApi,
  generation,
  moveEffectiveness,
  snapshot,
  teamMembers,
  scope = 'champions',
  selectedTargets,
  attackThreshold = 2,
  minMoveUsage = 0,
  battleMode = 'doubles',
  statsSource = 'champions',
  championCache,
  getUsage,
}) {
  if (!selectedTargets?.length) return [];
  const suggestions = [];
  for (const member of (teamMembers || []).filter(Boolean)) {
    const resolved = resolveTeamCoverageMember(snapshot, member, scope);
    const entry = scopedSpecies(snapshot, resolved.id, scope);
    const pool = scopedSpecies(snapshot, member.id, scope)?.pool || [];
    if (!entry) continue;
    const rates = memberMoveRates({snapshot, memberId: member.id, scope, battleMode, statsSource, championCache});
    const moves = pool.filter(id => {
      const move = snapshot[scope]?.moves?.[id] || snapshot.national?.moves?.[id];
      if (!move || member.moves?.includes(id)) return false;
      if (scope !== 'national' && !snapshot.champions?.moves?.[id]?.available) return false;
      if (!(move.basePower > 0) || move.category === 'Status' || move.isMax || move.isZ) return false;
      const rate = rates?.[id];
      if (minMoveUsage > 0 && !(Number.isFinite(rate) && rate >= minMoveUsage)) return false;
      return true;
    });
    if (!moves.length) continue;
    const {attackMoves} = probeAttacks({
      calcApi,
      generation,
      moveEffectiveness,
      snapshot,
      scope,
      entry,
      moves,
      abilityName: resolveAbilityName(generation, resolved.ability),
    });
    const memberUsage = getUsage ? getUsage(resolved.id) ?? getUsage(member.id) : null;
    for (const move of attackMoves) {
      const solved = selectedTargets.filter(row => effectiveness(move, row.entry.types) >= attackThreshold);
      if (!solved.length) continue;
      const moveMeta = snapshot[scope]?.moves?.[move.id] || snapshot.national?.moves?.[move.id] || {};
      const {flags, accuracy, basePower = 0} = moveMeta;
      const delayed = Boolean(flags?.charge || flags?.recharge || flags?.futuremove);
      const hitRate = Number.isFinite(accuracy) ? accuracy / 100 : 1;
      const rate = Number.isFinite(rates?.[move.id]) ? rates[move.id] : 0;
      suggestions.push({
        member,
        resolved,
        entry,
        move,
        solved,
        delayed,
        rate,
        usage: memberUsage,
        power: basePower * hitRate,
      });
    }
  }
  suggestions.sort((a, b) => {
    const solvedDiff = b.solved.length - a.solved.length;
    if (solvedDiff) return solvedDiff;
    const uDiff = compareByUsage(a, b);
    if (uDiff && (a.usage != null || b.usage != null) && a.member.id !== b.member.id) return uDiff;
    return b.rate - a.rate || Number(a.delayed) - Number(b.delayed) || b.power - a.power;
  });
  return suggestions;
}

/**
 * Recommend candidate Pokémon (including Mega Evolutions) for selected blind spots, sorted by solved count then usage.
 */
export function recommendBlindSpotPatches({
  calcApi,
  generation,
  moveEffectiveness,
  snapshot,
  mode,
  selectedTargets,
  checkedTeamMembers = [],
  battleMode,
  attackThreshold = 2,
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
  const pool = coverageSpeciesPool(snapshot, scope, battleMode);
  const defenseCache = new Map();
  const speciesDefense = entry => {
    const validAbilities = (entry.abilities || []).filter(id => resolveAbilityName(generation, id));
    // Only apply an ability automatically when the species deterministically has a single ability (e.g. Levitate on Rotom).
    const fixedAbility = validAbilities.length === 1 && (entry.abilities || []).length === 1
      ? resolveAbilityName(generation, validAbilities[0])
      : '';
    const key = `${typeKey(entry.types)}|${fixedAbility}`;
    if (!defenseCache.has(key)) {
      defenseCache.set(key, computeDefenseProfile({
        calcApi,
        moveEffectiveness,
        generation,
        name: entry.name,
        types: entry.types,
        abilityName: fixedAbility,
      }).defenseByType);
    }
    return defenseCache.get(key);
  };

  const recommendations = [];
  for (const [id, entry] of pool) {
    if (existingNums.has(entry.num)) continue;
    const solved = [];
    const defMap = mode === 'defense' ? speciesDefense(entry) : null;
    for (const target of selectedTargets) {
      const targetTypes = target.entry.types;
      if (mode === 'attack') {
        const hitsTarget = entry.types.some(
          stab => pureTypeEffectiveness(generation, moveEffectiveness, stab, targetTypes) >= attackThreshold,
        );
        if (hitsTarget) solved.push(target);
      } else {
        const needed = target.unresistedTypes?.length ? target.unresistedTypes : targetTypes;
        const resistsNeeded = needed.every(atkType => (defMap[atkType] ?? 1) < 1);
        const safeFromAll = resistsNeeded && targetTypes.every(atkType => (defMap[atkType] ?? 1) <= 1);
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

  recommendations.sort((left, right) => (right.solved.length - left.solved.length) || compareByUsage(left, right));
  return recommendations;
}

/**
 * Recommend single battle types to patch the selected blind spots:
 * - Returns type-level suggestions (`{id, type, entry, solved, moves, pokemon, usage}`).
 * - Attack mode attaches both qualifying learnable team moves (`rate >= minMoveUsage`) and usage-sorted Pokémon of that type.
 * - Defense mode attaches usage-sorted Pokémon of that type whose typing/fixed-ability resists the covered blind spots.
 */
export function recommendTypePatches({
  calcApi,
  generation,
  moveEffectiveness,
  snapshot,
  mode,
  selectedTargets,
  teamMembers = [],
  checkedTeamMembers = teamMembers,
  scope = 'champions',
  battleMode = 'doubles',
  attackThreshold = 2,
  minMoveUsage = 10,
  statsSource = 'champions',
  championCache,
  getUsage,
}) {
  if ((mode !== 'attack' && mode !== 'defense') || !selectedTargets?.length) return [];
  const existingNums = new Set(
    (checkedTeamMembers || [])
      .filter(Boolean)
      .map(member => snapshot.species[member.id]?.num)
      .filter(Number.isFinite),
  );
  const pool = coverageSpeciesPool(snapshot, scope, battleMode);
  const allTypes = standardBattleTypes(generation);

  if (mode === 'attack') {
    const teamMoves = recommendTeamMoves({
      calcApi,
      generation,
      moveEffectiveness,
      snapshot,
      teamMembers,
      scope,
      selectedTargets,
      attackThreshold,
      minMoveUsage,
      battleMode,
      statsSource,
      championCache,
      getUsage,
    });

    const suggestions = [];
    for (const type of allTypes) {
      const solved = selectedTargets.filter(
        target => pureTypeEffectiveness(generation, moveEffectiveness, type, target.entry.types) >= attackThreshold,
      );
      const moves = teamMoves.filter(item => item.move.type === type);
      if (!solved.length && !moves.length) continue;
      const effectiveSolved = solved.length
        ? solved
        : selectedTargets.filter(target => moves.some(m => m.solved.includes(target)));
      const pokemon = sortPokemonByUsage(
        pool
          .filter(([, entry]) => !existingNums.has(entry.num) && entry.types.includes(type))
          .map(([id, entry]) => ({id, entry})),
        getUsage,
      );
      suggestions.push({
        id: type,
        type,
        entry: {types: [type]},
        solved: effectiveSolved,
        moves,
        pokemon,
        usage: pokemon[0]?.usage ?? null,
      });
    }

    return suggestions.sort((a, b) =>
      (b.solved.length - a.solved.length) ||
      compareByUsage({usage: a.usage, entry: {num: 0, name: a.type}}, {usage: b.usage, entry: {num: 0, name: b.type}}));
  }

  // Defense mode: evaluate single types that resist/immune selected blind-spot types
  const defenseCache = new Map();
  const speciesDefense = entry => {
    const validAbilities = (entry.abilities || []).filter(id => resolveAbilityName(generation, id));
    const fixedAbility = validAbilities.length === 1 && (entry.abilities || []).length === 1
      ? resolveAbilityName(generation, validAbilities[0])
      : '';
    const key = `${typeKey(entry.types)}|${fixedAbility}`;
    if (!defenseCache.has(key)) {
      defenseCache.set(key, computeDefenseProfile({
        calcApi,
        moveEffectiveness,
        generation,
        name: entry.name,
        types: entry.types,
        abilityName: fixedAbility,
      }).defenseByType);
    }
    return defenseCache.get(key);
  };

  const suggestions = [];
  for (const type of allTypes) {
    const solved = selectedTargets.filter(target => {
      const needed = target.unresistedTypes?.length ? target.unresistedTypes : target.entry.types;
      return needed.every(atkType => pureTypeEffectiveness(generation, moveEffectiveness, atkType, [type]) < 1) &&
        target.entry.types.every(atkType => pureTypeEffectiveness(generation, moveEffectiveness, atkType, [type]) <= 1);
    });
    if (!solved.length) continue;

    const weakCount = selectedTargets.filter(target =>
      target.entry.types.some(atkType => pureTypeEffectiveness(generation, moveEffectiveness, atkType, [type]) > 1)).length;

    const pokemon = sortPokemonByUsage(
      pool
        .filter(([, entry]) => {
          if (existingNums.has(entry.num) || !entry.types.includes(type)) return false;
          const defMap = speciesDefense(entry);
          return solved.every(target => {
            const needed = target.unresistedTypes?.length ? target.unresistedTypes : target.entry.types;
            return needed.every(atkType => (defMap[atkType] ?? 1) < 1) &&
              target.entry.types.every(atkType => (defMap[atkType] ?? 1) <= 1);
          });
        })
        .map(([id, entry]) => ({id, entry})),
      getUsage,
    );

    suggestions.push({
      id: type,
      type,
      entry: {types: [type]},
      solved,
      weakCount,
      moves: [],
      pokemon,
      usage: pokemon[0]?.usage ?? null,
    });
  }

  return suggestions.sort((a, b) =>
    (b.solved.length - a.solved.length) ||
    (a.weakCount - b.weakCount) ||
    compareByUsage({usage: a.usage, entry: {num: 0, name: a.type}}, {usage: b.usage, entry: {num: 0, name: b.type}}));
}
