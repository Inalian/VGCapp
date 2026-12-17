import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSpeedRanges,defaultSpeedUsage,groupSpeedItemsByMultiplier,speedSignature,speedEntries,speedTierPresets,standardTiers,validSpeedRanges,restoreSpeedRanges,speedRangeChart} from '../src/speed-config.js';
import {championSpeedSpreads,speedStats} from '../src/speed-stats.js';

const presets=speedTierPresets({});
const labels=(base,ranges=defaultSpeedRanges)=>speedEntries(presets,new Set(),base,ranges,[],20).map(c=>c.label);

test('自适应区间包含端点，支持重叠、空档与不限上限',()=>{
  for (const [base,label] of [[0,'零速'],[1,'零速'],[39,'零速'],[40,'无修'],[70,'无修'],[71,'满速'],[89,'满速'],[90,'极速'],[300,'极速']]) {
    assert.deepEqual(labels(base),[label]);
  }
  const ranges={...defaultSpeedRanges,neutral:[70,110]};
  assert.ok(validSpeedRanges(ranges));
  assert.deepEqual(labels(70,ranges),['满速','无修']);
  assert.deepEqual(labels(110,ranges),['极速','满速']);
  assert.deepEqual(labels(89,{...ranges,neutral:[71,88]}),[]);
  for (const range of [[80,79],[-1,1],[1,2.5],[],['90',null]]) {
    assert.equal(validSpeedRanges({...ranges,max:range}),false);
  }
});

test('常用与标准档合并，保留占比，手动选择不受自适应影响',()=>{
  assert.deepEqual(defaultSpeedUsage,{showdown:20,champions:40});
  const tiers=new Set(['min','usage']);
  const spreads=[
    {points:32,percent:110,rate:20},{points:32,percent:100,rate:25},
    {points:4,percent:100,rate:30},{points:3,percent:110,rate:19.9},
  ];
  const auto=speedEntries(presets,tiers,100,defaultSpeedRanges,spreads,20);
  assert.deepEqual(auto.map(c=>[c.label,c.rate]),[['极速',20],['满速',25],['常用',30]]);
  assert.deepEqual(speedEntries(presets,tiers,100,null,spreads,40).map(c=>c.label),['零速']);
  const standard=standardTiers.map(key=>({...presets[key],rate:25}));
  assert.deepEqual(speedEntries(presets,new Set(['usage']),20,null,standard,20).map(c=>c.label),['极速','满速','无修','零速']);
});

test('实机只取前三种性格并合并修正，按点数总占比判断是否达到门槛',()=>{
  const natures={timid:{plus:'spe'},jolly:{plus:'spe'},serious:{},brave:{minus:'spe'}};
  const stats={natureRates:{Brave:10,Serious:20,Jolly:30,Timid:40},spreads:[
    {points:{spe:32},rate:15},{points:{spe:32},rate:25},{points:{spe:1},rate:39.9},
  ]};
  const spreads=championSpeedSpreads(stats,natures);
  const entries=speedEntries(presets,new Set(['usage']),100,null,spreads,40);
  assert.deepEqual(entries.map(c=>[c.label,c.rate,c.estimated]),[['极速',40,true],['满速',40,true]]);
  stats.natureRates.Brave=35;
  assert.deepEqual(championSpeedSpreads(stats,natures).filter(r=>r.points===32).map(r=>r.percent),[110,90]);
});

test('全国图鉴仅使用正作引擎全国月报，不影响冠军排名选项，缺失月报仍可本地计算',()=>{
  const national={format:'n',data:{newmon:{usage:1,speedSpreads:[{points:32,percent:100,rate:35}]}}};
  const data={formats:{doubles:{id:'d'}},usage:{doubles:{format:'d',data:{a:{usage:5}}}},
    nationalFormats:{singles:{id:'n'}},nationalUsage:{singles:national},
    championNationalFormats:{singles:{id:'cn'}},championNationalUsage:{singles:{format:'cn',data:{b:{usage:4}}}}};
  const cache={doubles:{ranking:{rankings:[{id:'c',rank:1}]}}};
  const read=()=>speedStats(data,cache,'national','doubles','champions');
  const stats=read();
  assert.deepEqual(stats.choices.map(c=>[c.source,c.mode]),[['showdown','singles']]);
  assert.equal(stats.source,'showdown');
  assert.equal(stats.mode,'singles');
  assert.equal(stats.rows,national.data);
  assert.equal(stats.ranks.get('newmon'),1);
  assert.equal(stats.hasTierUsage,true);
  national.format='old';
  const empty=read();
  assert.deepEqual(empty.choices,[]);
  assert.equal(empty.source,undefined);
  assert.equal(empty.scope,'national');
  assert.equal(empty.hasTierUsage,false);
  assert.equal(empty.ranks.size,0);
});

test('速度道具按引擎测算的速度倍率从高到低分组',()=>{
  const items=[
    ['iron',{id:'ironball',label:'黑色铁球',multiplier:0.5}],
    ['scarf',{id:'choicescarf',label:'讲究围巾',multiplier:1.5}],
    ['item:machobrace',{id:'machobrace',label:'强制锻炼器',multiplier:0.5}],
    ['item:quickpowder',{id:'quickpowder',label:'速度粉',multiplier:2}],
  ];
  const groups=groupSpeedItemsByMultiplier(items);
  assert.deepEqual(groups.map(g=>[g.label,g.items.map(([,o])=>o.id)]),[
    ['2×',['quickpowder']],
    ['1.5×',['choicescarf']],
    ['0.5×',['ironball','machobrace']],
  ]);
});

test('速度配置按实际道具倍率合并，保留不同倍率和特性',()=>{
  const key=(name,ratio,ability='A')=>speedSignature({
    base:80,config:{points:32,percent:100},stage:0,factors:[['ability',ability,2],['item',name,ratio]],
  });
  assert.equal(key('first',0.5),key('second',0.5));
  assert.notEqual(key('first',0.5),key('second',1.5));
  assert.notEqual(key('first',0.5),key('first',0.5,'B'));
});

test('零速下限固定为 0，旧区间保留上限，区间图独立展示重叠和不限上限',()=>{
  const saved={...defaultSpeedRanges,min:[5,55],neutral:[0,150]};
  assert.equal(validSpeedRanges(saved),false);
  const ranges=restoreSpeedRanges(saved);
  assert.deepEqual(ranges,{...saved,min:[0,55]});
  assert.deepEqual(labels(0,ranges),['满速','零速']);
  const {ticks,bars}=speedRangeChart(ranges);
  assert.equal(ticks[0],0);
  assert.ok(ticks.at(-1)>150);
  assert.equal(bars.length,4);
  assert.equal(bars[0].open,true);
  assert.equal(bars[0].end,100);
  assert.equal(bars[3].start,0);
  assert.ok(bars[3].end>bars[2].start);
  const normal=speedRangeChart(defaultSpeedRanges).bars;
  assert.equal(normal[3].end,normal[2].start);
  assert.equal(speedRangeChart({...ranges,min:[0,NaN]}).bars[3].start,undefined);
});
