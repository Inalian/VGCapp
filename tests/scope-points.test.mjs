import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as calc from '@smogon/calc';
import {mechanicsByGeneration} from '../src/engine-metadata.js';
import {investmentAxes,investmentValues,statPointsToEVs,evToPoint,validInvestment} from '../src/investment.js';
import {parseTeamText,normalizeTeam,teamScope,exportShowdownTeam} from '../src/teams.js';
import {nationalFormatsFor,rankUsage} from '../src/upstream.js';
import {normalizeUsage} from '../src/usage-cache.js';
import {speedStats} from '../src/speed-stats.js';

const data=JSON.parse(readFileSync(new URL('../public/snapshot.json',import.meta.url)));

test('逐项换算保留两套规则下所有点数和性格的 50 级能力值',()=>{
  const [champions,mainline]=[0,9].map(i=>calc.Generations.get(i));
  for (let points=0;points<=32;points++) {
    const ev=statPointsToEVs(points);
    assert.equal(evToPoint(ev),points);
    for (const axis of investmentAxes) for (const nature of champions.natures) {
      const stat=(gen,value)=>calc.Stats.calcStat(gen,axis,97,31,value,50,nature.name);
      assert.equal(stat(champions,points),stat(mainline,ev));
    }
  }
});

test('全国队伍即使每个成员都可用于冠军也保留图鉴归属，旧队伍只换算一次',()=>{
  const source='=== [gen9nationaldex] My team ===\n\nPikachu\nAbility: Static\nEVs: 4 Spe\n- Protect';
  const team=normalizeTeam(data,parseTeamText(data,source));
  assert.equal(team.scope,'national');
  assert.equal(team.members[0].points.spe,1);
  assert.equal(teamScope(data,{members:team.members}),'champions');
  assert.equal(teamScope(data,{...team,members:[]}), 'national');
  const legacy=normalizeTeam(data,{members:[{...team.members[0],level:100,ivs:{atk:0},evs:{spe:252}}]});
  assert.equal(legacy.scope,'national');
  assert.equal(legacy.members[0].points.spe,32);
  assert.equal(legacy.members[0].level,50);
  assert.deepEqual(normalizeTeam(data,legacy),legacy);
  assert.doesNotMatch(JSON.stringify(legacy),/"(?:evs|ivs)"/);
  const text=exportShowdownTeam(data,legacy.members);
  assert.equal(parseTeamText(data,text,true).members[0].points.spe,32);
});

test('同队正作小额分配按整队判断，显式 SPs 保持不变',()=>{
  const {scope,members}=parseTeamText(data,'Pikachu\nEVs: 4 Spe\n\nVenusaur\nEVs: 252 SpA\n\nBlastoise\nSPs: 4 Spe');
  assert.equal(scope,'national');
  assert.deepEqual(members.map(m=>m.points.spe),[1,0,4]);
  assert.equal(members[1].points.spa,32);
});

test('全国月报合并换算后相同的配置，速度占比独立合并',()=>{
  const raw={data:{Pikachu:{usage:0.1,Spreads:{
    'Timid:0/0/0/0/0/244':2,'Timid:0/0/0/0/0/248':3,'Timid:4/0/0/0/0/244':5,
  }}}};
  const row=rankUsage(raw,data.natures,false).pikachu;
  assert.equal(row.presets.length,2);
  assert.equal(row.presets[0].rate,50);
  assert.deepEqual(row.speedSpreads,[{nature:'Timid',points:31,percent:110,rate:100}]);
});

test('离线全国统计支持单双打且不重复换算，不混用其他世代的月报',()=>{
  const snapshot=normalizeUsage(structuredClone(data),9);
  const stats=speedStats(snapshot,{},'national','doubles','champions');
  assert.deepEqual(stats.choices.map(c=>[c.mode,c.source]),[['doubles','showdown'],['singles','showdown']]);
  for (const {report} of stats.choices) for (const row of Object.values(report.data)) {
    for (const spread of row.spreads) assert(validInvestment(investmentValues(spread.points),snapshot.investmentLimits.champions));
    for (const speed of row.speedSpreads) assert(speed.points>=0 && speed.points<=32);
  }
  const before=JSON.stringify(snapshot.nationalUsage);
  normalizeUsage(snapshot,9);
  assert.equal(JSON.stringify(snapshot.nationalUsage),before);
  normalizeUsage(snapshot,10);
  assert.equal(speedStats(snapshot,{},'national','doubles','showdown').choices.length,0);
});

test('根据上游机制分发表和对应世代的全国赛制选择数据',()=>{
  const modules=mechanicsByGeneration("import {champ} from './mechanics/champions'; import {next} from './mechanics/new'; const MECHANICS=[champ,next,next];");
  assert.deepEqual(modules,['mechanics/champions','mechanics/new','mechanics/new']);
  const formats=nationalFormatsFor([
    {name:'[Gen 9] National Dex',mod:'gen9'},
    {name:'[Gen 10 Champions] National Dex',mod:'champions'},
    {name:'[Gen 10] National Dex Doubles',mod:'gen10',gameType:'doubles'},
  ],10);
  assert.equal(formats.singles,undefined);
  assert.equal(formats.doubles.id,'gen10nationaldexdoubles');
});

test('没有指定等级的冠军文本不受上游默认等级 100 影响',()=>{
  const source='Pikachu\nAbility: Static\nSPs: 32 Spe / 32 SpA / 2 HP\n- Protect';
  assert.equal(normalizeTeam(data,parseTeamText(data,source)).scope,'champions');
  assert.equal(normalizeTeam(data,parseTeamText(data,source+'\nLevel: 100')).scope,'national');
});
