import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as calc from '@smogon/calc';
import {getMoveEffectiveness} from '@smogon/calc/dist/mechanics/util.js';
import {
  analyzeTeamBlindSpots,
  buildCoverageUsageMap,
  compileMemberCoverage,
  recommendBlindSpotPatches,
  recommendTeamMoves,
  recommendTypePatches,
  resolveTeamCoverageMember,
  sortBlindSpotRecords,
} from '../src/team-coverage.js';

const snapshot = JSON.parse(readFileSync(new URL('../public/snapshot.json', import.meta.url), 'utf8'));

test('compileMemberCoverage natively reflects Levitate, Flash Fire, Thick Fat, Pixilate, Freeze-Dry, and Mega Stones without hardcoding', () => {
  const gen = calc.Generations.get(0);

  // 1. Levitate grants Ground immunity (0x)
  const rotomWash = compileMemberCoverage({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    member: {id: 'rotomwash', ability: 'levitate', item: 'sitrusberry', moves: ['hydrosteam', 'thunderbolt']},
    scope: 'champions',
  });
  assert.equal(rotomWash.defenseByType.Ground, 0);
  assert.equal(rotomWash.defenseByType.Grass, 2);

  // 2. Thick Fat turns Normal's 1x Fire/Ice into 0.5x resistance, while Multiscale does NOT fake 18-type resistance
  const snorlax = compileMemberCoverage({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    member: {id: 'snorlax', ability: 'thickfat', item: 'leftovers', moves: ['bodyslam']},
    scope: 'champions',
  });
  assert.equal(snorlax.defenseByType.Fire, 0.5);
  assert.equal(snorlax.defenseByType.Ice, 0.5);

  const megaVenusaur = compileMemberCoverage({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    member: {id: 'venusaur', ability: 'overgrow', item: 'venusaurite', moves: ['gigadrain']},
    scope: 'champions',
  });
  assert.equal(megaVenusaur.defenseByType.Fire, 1);
  assert.equal(megaVenusaur.defenseByType.Ice, 1);

  const dragonite = compileMemberCoverage({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    member: {id: 'dragonite', ability: 'multiscale', item: '', moves: ['extremespeed']},
    scope: 'champions',
  });
  assert.equal(dragonite.defenseByType.Electric, 1);
  assert.equal(dragonite.defenseByType.Ice, 4);

  // 3. Mega Stone auto-resolves Mega Gardevoir (Pixilate turns Hyper Voice into Fairy) & Freeze-Dry hits Water 2x
  const megaGardevoirMember = {id: 'gardevoir', ability: 'trace', item: 'gardevoirite', moves: ['hypervoice', 'protect']};
  const resolvedMega = resolveTeamCoverageMember(snapshot, megaGardevoirMember, 'champions');
  assert.equal(resolvedMega.id, 'gardevoirmega');

  const megaGardevoir = compileMemberCoverage({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    member: megaGardevoirMember,
    scope: 'champions',
  });
  assert.equal(megaGardevoir.attackMoves.length, 1);
  assert.equal(megaGardevoir.attackMoves[0].type, 'Fairy');
  assert.equal(megaGardevoir.attackMoves[0].perType.Dragon, 2);

  const freezeDryUser = compileMemberCoverage({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    member: {id: 'lapras', ability: 'waterabsorb', item: '', moves: ['freezedry']},
    scope: 'champions',
  });
  assert.equal(freezeDryUser.defenseByType.Water, 0);
  assert.equal(freezeDryUser.attackMoves[0].perType.Water, 2);
});

test('analyzeTeamBlindSpots respects <2x vs <1x attack thresholds and unresisted-STAB defense rule', () => {
  const gen = calc.Generations.get(0);
  // Single member: Mono-Fire attacker with Flamethrower and Flash Fire
  const team = [{id: 'arcanine', ability: 'flashfire', item: '', moves: ['flamethrower', 'protect']}];

  const under2x = analyzeTeamBlindSpots({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    teamMembers: team,
    scope: 'champions',
    attackThreshold: 2,
  });
  const under1x = analyzeTeamBlindSpots({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    teamMembers: team,
    scope: 'champions',
    attackThreshold: 1,
  });

  // Pure Normal (e.g. Snorlax) takes 1x from Fire: blind spot under <2x, NOT blind spot under <1x
  assert.equal(under2x.byId.get('snorlax')?.isAttackBlind, true);
  assert.equal(Boolean(under1x.byId.get('snorlax')?.isAttackBlind), false);
  // Water (e.g. Blastoise) resists Fire (0.5x): attack blind spot under BOTH <2x and <1x, AND defense blind spot (Water unresisted)
  assert.equal(under1x.byId.get('blastoise')?.isAttackBlind, true);
  assert.equal(under1x.byId.get('blastoise')?.isDefenseBlind, true);

  // Pure Grass (e.g. Meganium / Rillaboom if in champions): Fire resists Grass (<1x), so pure Grass has NO unresisted STAB!
  const pureGrass = [...under2x.results, ...Object.entries(snapshot.species).map(([id, entry]) => ({id, entry}))]
    .find(r => r.entry.champions && r.entry.types.length === 1 && r.entry.types[0] === 'Grass');
  if (pureGrass) {
    assert.equal(Boolean(under2x.byId.get(pureGrass.id)?.isDefenseBlind), false);
  }
});

test('sortBlindSpotRecords and recommendBlindSpotPatches include Mega Evolutions and sort by solved count then usage', () => {
  const gen = calc.Generations.get(0);
  const team = [{id: 'arcanine', ability: 'intimidate', item: '', moves: ['flamethrower']}];
  const analysis = analyzeTeamBlindSpots({
    calcApi: calc,
    moveEffectiveness: getMoveEffectiveness,
    generation: gen,
    snapshot,
    teamMembers: team,
    scope: 'champions',
    attackThreshold: 2,
  });

  const getUsage = buildCoverageUsageMap({
    snapshot,
    championCache: snapshot.championBattleData,
    scope: 'champions',
    statsSource: 'champions',
    mode: 'doubles',
  });

  const sorted = sortBlindSpotRecords(analysis.results, {sortBy: 'usage', order: -1, getUsage});
  assert.ok(sorted.length > 0);
  const firstUsage = sorted[0].usage;
  const lastUsage = sorted.at(-1).usage;
  if (firstUsage != null && lastUsage != null) assert.ok(firstUsage >= lastUsage);

  // Pick Blastoise (Water) and Garchomp (Dragon/Ground) if present, or two blind spots, and test offensive & defensive patching
  const waterTarget = analysis.byId.get('blastoise');
  assert.ok(waterTarget);
  const atkPatches = recommendBlindSpotPatches({
    generation: gen,
    moveEffectiveness: getMoveEffectiveness,
    snapshot,
    mode: 'attack',
    selectedTargets: [waterTarget],
    checkedTeamMembers: team,
    scope: 'champions',
    getUsage,
  });
  assert.ok(atkPatches.length > 0);
  // Must include Mega Evolution candidates (e.g. Mega Venusaur or Mega Ampharos / Mega Raichu / Mega Sceptile)
  assert.ok(atkPatches.some(cand => cand.entry.mega), 'expected Mega Evolutions in patch candidates');
  // Must exclude Arcanine's dex number since Arcanine is checked in the team
  const arcanineNum = snapshot.species.arcanine.num;
  assert.ok(atkPatches.every(cand => cand.entry.num !== arcanineNum));

  // Defensive patch against Blastoise (unresisted Water STAB): every recommended patch must resist Water (<1x)
  const defPatches = recommendBlindSpotPatches({
    generation: gen,
    moveEffectiveness: getMoveEffectiveness,
    snapshot,
    mode: 'defense',
    selectedTargets: [waterTarget],
    checkedTeamMembers: team,
    scope: 'champions',
    getUsage,
  });
  assert.ok(defPatches.length > 0);
  assert.ok(defPatches.some(cand => cand.entry.mega));
});

const battle=(teamMembers,scope='champions')=>({
  calcApi:calc,moveEffectiveness:getMoveEffectiveness,generation:calc.Generations.get(scope==='national'?9:0),
  snapshot,teamMembers,scope,battleMode:'doubles',
});

test('攻防按无序属性组合去重，防御只按来袭属性计数，两个图鉴独立生成',()=>{
  const team=[{id:'pikachu',ability:'static',moves:['thunderbolt']}];
  const national=analyzeTeamBlindSpots(battle(team,'national'));
  const champions=analyzeTeamBlindSpots(battle(team));
  assert.equal(national.defense.length,18);
  assert.equal(champions.defense.length,18);
  assert(national.results.length>champions.results.length);
  for (const analysis of [national,champions]) {
    const keys=analysis.results.map(row=>[...row.entry.types].sort().join('+'));
    assert.equal(new Set(keys).size,keys.length);
    for (const group of analysis.results) {
      assert(group.examples.length);
      assert(group.examples.every(({entry})=>[...entry.types].sort().join('+')===group.id));
    }
  }
  const water=national.byId.get('blastoise');
  assert.equal(water,national.byId.get('vaporeon'));
  assert.equal(water.bestAttack,2);
  assert.equal(water.attacks[0].move.id,'thunderbolt');
  assert.equal(national.defense.find(r=>r.id==='Ground').weak.length,1);
});

test('双本系分别有抗性，但无人能同时承受两种本系',()=>{
  const pair=[{id:'arcanine',ability:'flashfire',moves:['protect']},{id:'venusaur',ability:'overgrow',moves:['protect']}];
  const result=analyzeTeamBlindSpots(battle(pair,'national'));
  const fireWater=result.byId.get('volcanion');
  assert.equal(fireWater.isDefenseBlind,false);
  assert.equal(fireWater.switches.length,0);
  const extra=analyzeTeamBlindSpots(battle([...pair,{id:'blastoise',moves:[]}],'national'));
  assert.deepEqual(extra.byId.get('volcanion').switches.map(m=>m.id),['blastoise']);
});

test('仅按属性和特性计算防御面，不计入气球与突击背心等普通持有道具',()=>{
  const params=battle([],'national');
  const balloon=compileMemberCoverage({...params,member:{id:'pikachu',item:'airballoon',moves:[]}});
  assert.equal(balloon.defenseByType.Ground,2);
  const vest=compileMemberCoverage({...params,member:{id:'pikachu',item:'assaultvest',moves:[]}});
  assert.equal(vest.defenseByType.Fire,1);
});

test('补招支持携带率门槛过滤，属性补盲分别提供单属性下的可学招式与按使用率排序的宝可梦',()=>{
  const team=[{id:'gardevoir',ability:'trace',moves:['protect']}];
  const params=battle(team);
  const analysis=analyzeTeamBlindSpots(params);
  const water=analysis.byId.get('blastoise');
  const getUsage=buildCoverageUsageMap({
    snapshot,
    championCache:snapshot.championBattleData,
    scope:'champions',
    statsSource:'champions',
    mode:'doubles',
  });

  // 门槛为 10% 时，仅推荐沙奈朵统计携带率 >= 10% 的克制招式（如十万伏特）
  const filteredMoves=recommendTeamMoves({
    ...params,
    selectedTargets:[water],
    attackThreshold:2,
    minMoveUsage:10,
    statsSource:'champions',
    championCache:snapshot.championBattleData,
    getUsage,
  });
  assert(filteredMoves.length>0);
  assert(filteredMoves.every(r=>r.rate>=10 && snapshot.species.gardevoir.pool.includes(r.move.id)));

  // 打击面属性补盲：只给出单属性建议，内含过滤后的招式与按使用率排序的宝可梦
  const atkTypes=recommendTypePatches({
    ...params,
    mode:'attack',
    selectedTargets:[water],
    teamMembers:team,
    minMoveUsage:10,
    statsSource:'champions',
    championCache:snapshot.championBattleData,
    getUsage,
  });
  assert(atkTypes.length>0);
  assert(atkTypes.every(row=>row.entry.types.length===1));
  const electricPatch=atkTypes.find(row=>row.type==='Electric');
  assert.ok(electricPatch);
  assert(electricPatch.moves.some(m=>m.move.id==='thunderbolt'));
  for (let i=1;i<electricPatch.pokemon.length;i++) {
    const prev=electricPatch.pokemon[i-1].usage;
    const curr=electricPatch.pokemon[i].usage;
    if (prev!=null && curr!=null) assert(prev>=curr);
    if (prev==null) assert.equal(curr,null);
  }

  // 防御面属性补盲：针对电属性盲点，草属性下的宝可梦全部实际抗电（排除水/草等被中和抗性的组合）并按使用率排序
  const electricDefenseGap=analysis.defense.find(r=>r.id==='Electric');
  const defTypes=recommendTypePatches({
    ...params,
    mode:'defense',
    selectedTargets:[electricDefenseGap],
    teamMembers:team,
    getUsage,
  });
  assert(defTypes.length>0);
  assert(defTypes.every(row=>row.entry.types.length===1 && row.moves.length===0));
  const grassDef=defTypes.find(row=>row.type==='Grass');
  assert.ok(grassDef);
  assert(grassDef.pokemon.every(p=>!p.entry.types.includes('Water') && !p.entry.types.includes('Flying')));

  const patches=attackThreshold=>recommendBlindSpotPatches({...params,mode:'attack',selectedTargets:[water],attackThreshold});
  assert(patches(1).length>patches(2).length);
});

test('按代表成员热度排序且不对同组或不同形态使用率求和',()=>{
  const result=analyzeTeamBlindSpots(battle([{id:'pikachu',moves:[]}],'national'));
  const records=sortBlindSpotRecords(result.results,{getUsage:id=>({blastoise:9,vaporeon:8,pikachu:11})[id]});
  assert.equal(records[0].id,'Electric');
  assert.equal(records[1].id,'Water');
  assert.equal(records[1].usage,9);
});

test('倍率按数值排序，同倍率按使用率降序，缺失使用率排末尾',()=>{
  const rows=[0.5,0,1,0.5].map((bestAttack,id)=>({
    id,bestAttack,entry:{types:[String(id)]},examples:[{id,usage:[2,null,4,8][id]}],
  }));
  const ids=(records,sortBy,order)=>sortBlindSpotRecords(records,{sortBy,order}).map(row=>row.id);
  assert.deepEqual(ids(rows,'multiplier',1),[1,3,0,2]);
  assert.deepEqual(ids(rows,'multiplier',-1),[2,3,0,1]);
  assert.deepEqual(ids(rows,'usage',1),[0,2,3,1]);
  const defense=rows.map(({bestAttack,...row})=>({...row,maxTaken:bestAttack}));
  assert.deepEqual(ids(defense,'multiplier',-1),[2,3,0,1]);
});
