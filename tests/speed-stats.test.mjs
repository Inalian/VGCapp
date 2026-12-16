import test from 'node:test';
import assert from 'node:assert/strict';
import {championSpeedSpreads,speedStats} from '../src/speed-stats.js';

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
  const sd=speedStats(data,cache,'doubles','singles','showdown');
  const consoleStats=speedStats(data,cache,'doubles','singles','champions');
  assert.equal(sd.sources.length,2);
  assert.equal(sd.ranks.get('a'),2);
  assert.equal(consoleStats.ranks.get('a'),1);
  assert.equal(consoleStats.hasTierUsage,true);
  assert.equal(consoleStats.rows.b,undefined);
  assert.deepEqual(consoleStats.rows.a.speedSpreads[0],{points:32,percent:110,nature:'Jolly',estimated:true,rate:80});
  assert.deepEqual(championSpeedSpreads({...stats,natureRates:{}},data.natures),[]);
});

test('仅有单一来源时自动切换，无排名时保留冠军图鉴',()=>{
  const singles=speedStats(data,cache,'singles','doubles','showdown');
  assert.deepEqual(singles.sources,['champions']);
  assert.equal(singles.source,'champions');
  const dex=speedStats(data,{},'all','singles','champions');
  assert.equal(dex.source,'showdown');
  assert.equal(dex.available('singles'),false);
  const empty=speedStats({}, {},'doubles','doubles','champions');
  assert.equal(empty.scope,'all');
  assert.equal(empty.sources.length,0);
  assert.equal(empty.hasTierUsage,false);
});
