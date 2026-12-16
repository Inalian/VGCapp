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

function buildProbePokemon(calcApi, generation, {name = 'Pikachu', types = ['Normal'], ability = '', item = '', teraType, damaged = false} = {}) {
  const baseStats = {hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100};
  const mon = createCalculatorPokemon(calcApi, generation, 'Pikachu', {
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

const resolveAbilityName=(generation,id)=>generation.abilities.get(id)?.name || '';
const resolveItemName=(generation,id)=>generation.items.get(id)?.name || '';
const createProbeMove=(api,gen,id)=>new api.Move(gen,gen.moves.get(id).name);

/**
 * Compile one team member's offensive move probes and defensive per-type multipliers
 * using `@smogon/calc` directly so abilities (Levitate, Flash Fire, Pixilate, Scrappy, Thick Fat, etc.)
 * are evaluated natively by the engine without any local hardcoded ability tables.
 */
export function compileMemberCoverage({calcApi, moveEffectiveness, generation, snapshot, member, scope = 'champions'}) {
  const resolved = resolveTeamCoverageMember(snapshot, member, scope);
  const entry = scopedSpecies(snapshot,resolved.id,scope);
  if (!entry) return null;
  const types = standardBattleTypes(generation);
  const abilityName = resolveAbilityName(generation, resolved.ability);
  const itemName = resolveItemName(generation, resolved.item);

  const {attackMoves,unsupported}=probeAttacks({calcApi,generation,moveEffectiveness,snapshot,scope,entry,abilityName,itemName,moves:resolved.moves});
  const neutralAttacker=buildProbePokemon(calcApi,generation,{name:'Mew',types:['Psychic'],damaged:true});
  const defender=(ability,item)=>buildProbePokemon(calcApi,generation,{name:entry.name,types:entry.types,ability,item,damaged:true});
  const baseline=defender();
  const regular=defender(abilityName);
  const equipped=itemName?defender(abilityName,itemName):regular;
  const defenseByType={},itemChanges={},chart={};
  const unknown=[resolved.ability && !abilityName && resolved.ability,resolved.item && !itemName && resolved.item].filter(Boolean);
  for (const type of types) {
    const pure=chart[type]=pureTypeEffectiveness(generation,moveEffectiveness,type,entry.types);
    // Only count protection that works on both sides of the physical/special split.
    const ratios=['Physical','Special'].map(category=>{
      const damage=target=>maxResultDamage(calcApi.calculate(generation,neutralAttacker,target,
        new calcApi.Move(generation,'Tackle',{overrides:{name:type+' Probe',type,category,basePower:150,flags:{}}})));
      const normal=damage(baseline);
      const measure=target=>{
        const value=damage(target);
        if (!value) return 0;
        return normal?pure*Math.round(value/normal*16)/16:1;
      };
      const bare=measure(regular);
      return [bare,itemName?measure(equipped):bare];
    });
    const without=Math.max(...ratios.map(pair=>pair[0]));
    const withItem=Math.max(...ratios.map(pair=>pair[1]));
    if (withItem!==without) itemChanges[type]=withItem;
    // Losing a consumable must not turn a team weakness into a permanent resistance.
    defenseByType[type]=Math.max(without,withItem);
  }
  return {id:resolved.id,baseId:member.id,num:entry.num,types:entry.types,attackMoves,defenseByType,itemChanges,chart,unsupported,unknown};
}

function probeAttacks({calcApi,generation,moveEffectiveness,snapshot,scope,entry,abilityName,itemName,moves}) {
  const types=standardBattleTypes(generation);
  const attacker = buildProbePokemon(calcApi, generation, {
    name: entry.name,
    types: entry.types,
    ability: abilityName,
    item: itemName,
  });
  const normalDummy = buildProbePokemon(calcApi, generation, {name: 'Eevee', types: ['Normal']});
  const ghostDummy = buildProbePokemon(calcApi, generation, {name: 'Misdreavus', types: ['Ghost']});
  const flyingDummy = buildProbePokemon(calcApi, generation, {name: 'Tornadus', types: ['Flying']});

  const attackMoves = [],unsupported=[];
  for (const rawMoveId of moves || []) {
    const moveId = statsId(rawMoveId);
    if (!moveId) continue;
    const moveData = snapshot[scope]?.moves?.[moveId] || snapshot.national?.moves?.[moveId];
    if (moveData?.category==='Status') continue;
    if (!moveData || !generation.moves.get(moveId)) {unsupported.push(moveId);continue;}
    if (!moveData.type || moveData.type === '???') continue;

    const baseRes = calcApi.calculate(generation, attacker.clone(), normalDummy.clone(), createProbeMove(calcApi,generation,moveId));
    const effectiveMove = baseRes.move;
    const effectiveType = effectiveMove.type;
    if (!effectiveType || effectiveType === '???' || effectiveType === 'Stellar') continue;

    let isGhostRevealed = false;
    if (effectiveType === 'Normal' || effectiveType === 'Fighting') {
      const ghostRes = calcApi.calculate(generation, attacker.clone(), ghostDummy.clone(), createProbeMove(calcApi,generation,moveId));
      isGhostRevealed = maxResultDamage(ghostRes) > 0;
    }
    let hitsFlying = false;
    if (effectiveType === 'Ground') {
      const flyingRes = calcApi.calculate(generation, attacker.clone(), flyingDummy.clone(), createProbeMove(calcApi,generation,moveId));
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

  return {attackMoves,unsupported};
}

/**
 * Enumerate canonical Pokédex species in `scope` (`'champions'` or `'national'`),
 * including Mega / item-gated forms while skipping cosmetic duplicates and transient non-item battle forms.
 */
export function coverageSpeciesPool(snapshot, scope = 'champions', battleMode) {
  const canonical = id => (snapshot.species[snapshot.species[id]?.group] ? snapshot.species[id].group : id);
  const representatives = duplicateSpeciesMap(snapshot, scope);
  const forms = snapshot.battleForms?.[scope] || {};
  const entries = Object.entries(snapshot.species)
    .filter(([id, entry]) => {
      if (canonical(id) !== id || representatives.get(id) !== id) return false;
      if (scope !== 'national' && (!entry.champions || battleMode && entry.legal?.[battleMode]===false)) return false;
      if (Object.hasOwn(forms, id) && !entry.mega && !entry.requiredItems?.length) return false;
      return true;
    })
    .map(([id])=>[id,scopedSpecies(snapshot,id,scope)])
    .sort(([, a], [, b]) => a.num - b.num || a.name.localeCompare(b.name));
  return entries;
}

/** Build a lookup `id -> usagePercentage` (0..100) for the chosen `(scope, statsSource, mode)`. */
export function buildCoverageUsageMap({snapshot, championCache, scope = 'champions', statsSource = 'champions', mode = 'doubles'}) {
  const rates = new Map();
  if (scope!=='national' && statsSource==='champions') {
    const ranking=usableChampionRanking(snapshot,championCache,mode);
    for (const row of ranking?.rankings || []) {
      if (row.id && row.rank>0) rates.set(row.id,1/row.rank);
    }
    // Reciprocal rank is used only for ordering. Forms inherit the base ranking.
    return id=>rates.get(id) ?? rates.get(championStatsSpecies(snapshot,id)) ?? null;
  }
  const {report}=showdownContext(snapshot,scope,mode);
  for (const [id,row] of Object.entries(report?.data || {})) {
    if (Number.isFinite(row.usage) && row.usage>0) rates.set(id,row.usage*100);
  }
  return id=>rates.get(id) ?? null;
}

const typeKey=types=>[...types].sort().join('+');
const effectiveness=(move,types)=>types.reduce((ratio,type)=>ratio*(move.perType[type] ?? 1),1);

function typeGroups(pool) {
  const groups=new Map();
  for (const [id,entry] of pool) {
    const key=typeKey(entry.types);
    if (!groups.has(key)) groups.set(key,{id:key,entry:{types:entry.types},examples:[]});
    groups.get(key).examples.push({id,entry});
  }
  return [...groups.values()];
}

export function analyzeTeamBlindSpots({
  calcApi,moveEffectiveness,generation,snapshot,teamMembers,scope='champions',attackThreshold=2,battleMode,
}) {
  const compiledTeam=(teamMembers || []).filter(Boolean)
    .map(member=>compileMemberCoverage({calcApi,moveEffectiveness,generation,snapshot,member,scope})).filter(Boolean);
  const results=[],byId=new Map(),defense=[];
  if (!compiledTeam.length) return {compiledTeam,results,byId,defense};
  const pool=coverageSpeciesPool(snapshot,scope,battleMode);
  const groups=typeGroups(pool);
  for (const type of standardBattleTypes(generation)) {
    const examples=pool.filter(([,entry])=>entry.types.includes(type)).map(([id,entry])=>({id,entry}));
    if (!examples.length) continue;
    const members=compiledTeam.map(member=>({member,mult:member.defenseByType[type]}));
    const weak=members.filter(row=>row.mult>1);
    const immune=members.filter(row=>row.mult===0);
    const resist=members.filter(row=>row.mult>0 && row.mult<1);
    const isDefenseBlind=!immune.length && !resist.length;
    defense.push({id:type,entry:{types:[type]},examples,members,weak,resist,immune,isDefenseBlind,
      unresistedTypes:isDefenseBlind?[type]:[],risk:weak.length*2+weak.filter(r=>r.mult>=4).length-resist.length-immune.length*2});
  }
  const gaps=new Set(defense.filter(row=>row.isDefenseBlind).map(row=>row.id));
  for (const group of groups) {
    const {types}=group.entry;
    const attacks=compiledTeam.flatMap(member=>member.attackMoves.map(move=>({
      member,move,mult:effectiveness(move,types),
    }))).sort((a,b)=>b.mult-a.mult);
    const bestAttack=attacks[0]?.mult ?? 0;
    const isAttackBlind=bestAttack<attackThreshold;
    const unresistedTypes=types.filter(type=>gaps.has(type));
    // Two different teammates may resist each STAB while neither can switch into both.
    const switches=compiledTeam.filter(member=>types.every(t=>member.defenseByType[t]<=1) &&
      types.some(t=>member.defenseByType[t]<1));
    const isDefenseBlind=unresistedTypes.length>0;
    const record={...group,attacks,bestAttack,isAttackBlind,unresistedTypes,isDefenseBlind,switches,
      risk:(isAttackBlind?4:0)+(switches.length?0:2)+(isDefenseBlind?1:0)-bestAttack};
    results.push(record);
    for (const {id} of group.examples) byId.set(id,record);
  }
  return {compiledTeam,results,byId,defense};
}

// A group's leading representative determines its position. Summing rates double counts forms.
export function sortBlindSpotRecords(records,{sortBy='usage',order=-1,getUsage,typeLabel=t=>t}={}) {
  const list=records.map(record=>{
    const examples=record.examples.map(row=>({...row,usage:getUsage?.(row.id) ?? null}))
      .sort((a,b)=>(b.usage ?? -1)-(a.usage ?? -1) || a.entry.num-b.entry.num);
    return {...record,examples,usage:examples[0]?.usage ?? null};
  });
  return list.sort((a,b)=>{
    if (sortBy==='usage') {
      if ((a.usage==null)!==(b.usage==null)) return a.usage==null?1:-1;
      if (a.usage!==b.usage) return (a.usage-b.usage)*order;
    }
    if (sortBy==='risk' && a.bestAttack!==b.bestAttack) return (b.bestAttack-a.bestAttack)*order;
    if (sortBy!=='type' && a.risk!==b.risk) return (a.risk-b.risk)*(sortBy==='risk'?order:-1);
    return a.entry.types.map(typeLabel).join('/').localeCompare(b.entry.types.map(typeLabel).join('/'),'zh-CN')*(sortBy==='type'?order:1);
  });
}

export function recommendTeamMoves({calcApi,generation,moveEffectiveness,snapshot,teamMembers,scope,selectedTargets,
  attackThreshold=2,battleMode='doubles',statsSource,championCache}) {
  const ranking=statsSource==='champions' && scope==='champions'?usableChampionRanking(snapshot,championCache,battleMode):null;
  const report=statsSource==='showdown'?showdownContext(snapshot,scope,battleMode).report:null;
  const suggestions=[];
  for (const member of teamMembers) {
    const resolved=resolveTeamCoverageMember(snapshot,member,scope);
    const entry=scopedSpecies(snapshot,resolved.id,scope);
    const pool=scopedSpecies(snapshot,member.id,scope)?.pool || [];
    if (!entry) continue;
    const details=ranking && championCache[battleMode].details?.[championStatsSpecies(snapshot,member.id)];
    const rates=details && sameChampionSeason(details,ranking)?details.data?.moveRates:report?.data[member.id]?.moveRates;
    const moves=pool.filter(id=>{
      const move=snapshot[scope].moves[id];
      return !member.moves.includes(id) && (scope==='national' || move?.available) &&
        move?.basePower>0 && move.category!=='Status' && !move.isMax && !move.isZ && generation.moves.get(id);
    });
    const {attackMoves}=probeAttacks({calcApi,generation,moveEffectiveness,snapshot,scope,entry,moves,
      abilityName:resolveAbilityName(generation,resolved.ability),
      itemName:resolveItemName(generation,resolved.item)});
    for (const move of attackMoves) {
      const solved=selectedTargets.filter(row=>effectiveness(move,row.entry.types)>=attackThreshold);
      if (!solved.length) continue;
      const {flags,accuracy,basePower}=snapshot[scope].moves[move.id];
      const delayed=Boolean(flags?.charge || flags?.recharge || flags?.futuremove);
      const hitRate=Number.isFinite(accuracy)?accuracy/100:1;
      suggestions.push({member,move,solved,delayed,rate:rates?.[move.id] || 0,power:basePower*hitRate});
    }
  }
  suggestions.sort((a,b)=>b.solved.length-a.solved.length || b.rate-a.rate ||
    Number(a.delayed)-Number(b.delayed) || b.power-a.power);
  const seen=new Set();
  return suggestions.filter(({member,move})=>{
    const key=member.id+'/'+move.type;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Recommend pure-type patch Pokémon (including Mega Evolutions) for the user-selected blind-spot targets.
 * - Attack uses the same multiplier threshold as the selected gaps.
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
  battleMode,attackThreshold=2,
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
  const pool = coverageSpeciesPool(snapshot, scope,battleMode);
  const recommendations = [];

  for (const [id, entry] of pool) {
    if (existingNums.has(entry.num)) continue;
    const solved = [];
    for (const target of selectedTargets) {
      const targetTypes = target.entry.types;
      if (mode === 'attack') {
        const hitsSuperEffective = entry.types.some(
          stab => pureTypeEffectiveness(generation, moveEffectiveness, stab, targetTypes) >= attackThreshold,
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
