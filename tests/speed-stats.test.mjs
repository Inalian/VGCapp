import test from 'node:test';
import assert from 'node:assert/strict';
import {championSpeedSpreads,readSpeedFilters,speedStats} from '../src/speed-stats.js';

const data={
  formats:{doubles:{id:'d'},singles:{id:'s'}},
  usage:{doubles:{format:'d',data:{a:{usage:1},b:{usage:2}}}},
  natures:{jolly:{plus:'spe'},adamant:{plus:'atk'}},
};
const stats={natureRates:{Adamant:20,Jolly:70},spreads:[
  {points:{spe:32},rate:41.3},{points:{spe:32},rate:38.7},{points:{spe:8},rate:5},
]};
const mode={ranking:{season:2,rankings:[{id:'a',rank:1},{id:'b',rank:2}]},
  details:{a:{season:2,data:stats},b:{season:1,data:stats}}};
const cache={doubles:mode,singles:mode};

test('速度线按数据源实际排名筛选，排除过期的实机配置',()=>{
  const sd=speedStats(data,cache,'champions','doubles','showdown');
  const consoleStats=speedStats(data,cache,'champions','doubles','champions');
  assert.deepEqual(sd.choices.map(c=>[c.source,c.mode]),[
    ['showdown','doubles'],['champions','doubles'],['champions','singles'],
  ]);
  assert.equal(sd.ranks.get('a'),2);
  assert.equal(consoleStats.ranks.get('a'),1);
  assert.equal(consoleStats.hasTierUsage,true);
  assert.equal(consoleStats.rows.b,undefined);
  assert.deepEqual(consoleStats.rows.a.speedSpreads[0],{points:32,percent:110,nature:'Jolly',estimated:true,rate:80});
  assert.deepEqual(championSpeedSpreads({...stats,natureRates:{}},data.natures),[]);
});

test('仅有单一来源时自动切换，无排名时保留冠军图鉴',()=>{
  const singles=speedStats(data,cache,'champions','singles','showdown');
  assert.equal(singles.source,'champions');
  assert.equal(singles.mode,'singles');
  const dex=speedStats(data,{},'champions','singles','champions');
  assert.equal(dex.source,'showdown');
  assert.equal(dex.mode,'doubles');
  assert.equal(dex.choices.length,1);
  const empty=speedStats({}, {},'champions','doubles','champions');
  assert.equal(empty.scope,'champions');
  assert.equal(empty.choices.length,0);
  assert.equal(empty.hasTierUsage,false);
});

test('旧范围拆为图鉴、排名和对战类型，重新打开保留全国前 X 和独立单双打选择',()=>{
  assert.deepEqual(readSpeedFilters({scope:'singles',source:'champions'}),{
    scope:'champions',topOnly:true,mode:'singles',source:'champions',
  });
  assert.equal(readSpeedFilters({scope:'all'}).topOnly,false);
  assert.equal(readSpeedFilters({scope:'national'}).topOnly,false);
  const next={scope:'national',topOnly:true,mode:'singles',source:'showdown'};
  assert.deepEqual(readSpeedFilters(next,'doubles'),next);
});

test('不将空排名或零使用率作为可选统计，新增冠军全国双打可自动选取',()=>{
  const noStats={...data,usage:{doubles:{format:'d',data:{a:{usage:0}}}}};
  assert.equal(speedStats(noStats,{},'champions','doubles','showdown').choices.length,0);
  const national={championNationalFormats:data.formats,championNationalUsage:data.usage};
  const result=speedStats(national,cache,'national','singles','champions');
  assert.deepEqual(result.choices.map(c=>[c.source,c.mode]),[['showdown','doubles']]);
  assert.equal(result.ranks.get('b'),1);
});
