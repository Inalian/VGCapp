import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dailyCache,searchKey,pasteTeams,matchesTeam,pasteRule,reportedScore,resultPeriod,sortTeams} from '../src/team-search.js';
import {fullStatPoints,teamHasStatPoints} from '../src/investment.js';
import {createTeamPage} from '../src/team-page.js';
import {clearProfiles,loadRating,prepareShowdownTeam,profileElo} from '../src/showdown-teams.js';

const snapshot=JSON.parse(readFileSync(new URL('../public/snapshot.json',import.meta.url)));
const key='champions-example';
const row={id:'A1',owner:'Sample',rank:'Top 8',date:'2026-12-01',replicaCode:'ab12345678',
  mons:['Charizard-Mega-X','Incineroar'],sets:[
    {species:'Charizard',moves:['Protect'],item:'Charizardite X',nature:'Timid',evs:{spe:32}},
    {species:'Incineroar',moves:['Fake Out']},
  ]};
test('search matches chosen species, in-battle forms and duplicate representatives purely from dex data, and filters uninvested teams',()=>{
  const [team]=pasteTeams({key,teams:[row]},key);
  assert.equal(team.code,'AB12345678');
  assert.equal(team.score,'Top 8');
  assert.equal('incomplete' in team,false);
  assert.equal('forms' in team,false);
  assert.equal(teamHasStatPoints(team.sets),true);
  assert.ok(matchesTeam(team,new Set(['charizardmegax','incineroar']),snapshot));
  assert.ok(matchesTeam(team,new Set(['charizard','incineroar']),snapshot));
  assert.ok(!matchesTeam(team,new Set(['charizardmegay','incineroar']),snapshot));
  assert.ok(matchesTeam(team,new Set(),snapshot,{hideUninvested:true}));

  const uninvested={sets:[
    {species:'Floette-Eternal',item:'Floettite',moves:['Moonblast'],evs:{hp:0,atk:0,def:0,spa:0,spd:0,spe:0}},
    {species:'Tatsugiri-Droopy',item:'Tatsugirinite',moves:['Draco Meteor']},
    {species:'Sinistcha-Masterpiece',moves:['Matcha Gotcha']},
  ]};
  assert.equal(teamHasStatPoints(uninvested.sets),false);
  assert.ok(matchesTeam(uninvested,new Set(['floettemega','tatsugiricurlymega','sinistcha']),snapshot));
  assert.ok(matchesTeam(uninvested,new Set(),snapshot,{hideUninvested:false}));
  assert.equal(matchesTeam(uninvested,new Set(),snapshot,{hideUninvested:true}),false);

  const local=prepareShowdownTeam(snapshot,team);
  assert.equal(local.members[0].points.spe,32);
  assert.equal(local.members[1].moves[0],'fakeout');
  assert.equal(local.members[1].nature,'Hardy');
  assert.deepEqual(Object.values(local.members[1].points),[0,0,0,0,0,0]);
  assert.equal(fullStatPoints(snapshot,local.members[0].points),false);
});
test('ignore empty rosters and unusable codes, order by public date',()=>{
  const teams=pasteTeams({key,teams:[null,{},row,{...row,date:'2026-12-02',replicaCode:'—'}]},key);
  assert.equal(teams.length,2);
  assert.equal(teams[0].date,'2026-12-02');
  assert.equal(teams[0].code,'');
  assert.ok(teams.every(t=>matchesTeam(t,new Set(),snapshot)));
  assert.throws(()=>pasteTeams({key:'other',teams:[]},key));
});

test('only the matching current regulation can supply VGCPastes teams',()=>{
  const regs=[{key:'champions-m-c'},{key:'champions-m-d'}];
  const format={name:'[Gen 9 Champions] VGC 2026 Reg M-D'};
  assert.equal(pasteRule({regs},format).key,'champions-m-d');
  assert.equal(pasteRule({regs:regs.slice(0,1)},format),null);
  assert.equal(pasteRule({regs},{name:'unknown'}),null);
});

test('reported ratings cannot override event results or use unqualified numbers',()=>{
  const score=text=>reportedScore({tweet:{text}});
  assert.equal(score('peaked 2098 (3rd)'),'2098 分');
  assert.equal(score('この構築で1800まで上げれたよ'),'1800 分');
  assert.equal(score('top 100 cart ladder'),'Top 100');
  for (const text of ['2026 Reg M-D','1029W2QWCQ','レート2000の目前','trying to hit 2100','https://example.com/2000']) {
    assert.equal(score(text),'');
  }
  assert.equal(pasteTeams({key,teams:[{...row,tweet:{text:'Reached 2100'}}]},key)[0].score,row.rank);
});

test('profile Elo requires matching format and cannot use another season or game type',()=>{
  const ratings={gen9championsbssregmd:{elo:1121.38},gen9championsbssregmc:{elo:1900}};
  assert.equal(profileElo(ratings,'gen9championsbssregmd'),1121);
  assert.equal(profileElo(ratings,'gen9championsvgc2026regmd'),null);
  assert.equal(profileElo({},'gen9championsbssregmd'),null);
});

test('date range covers the filtered results independent of sort order',()=>{
  const rows=[{date:'2026-12-15',uploaded:15},{date:'2026-12-02',uploaded:2},{date:'',uploaded:NaN}];
  assert.equal(resultPeriod(rows),'2026-12-02 至 2026-12-15');
  assert.equal(resultPeriod(rows.slice(0,1)),'2026-12-15');
  assert.equal(resultPeriod([]),'—');
  assert.deepEqual(sortTeams(rows,false,true),[rows[1],rows[0],rows[2]]);
  assert.deepEqual(sortTeams(rows,false,false),rows);
});
test('score order respects rank, Elo and missing data in both directions',()=>{
  const first={placement:1},top8={placement:8},high={points:1800},low={points:1200},unknown={};
  const rows=[unknown,low,top8,high,first];
  assert.deepEqual(sortTeams(rows,true,false),[first,top8,high,low,unknown]);
  assert.deepEqual(sortTeams(rows,true,true),[top8,first,low,high,unknown]);
});
test('only author-reported results receive the marker',()=>{
  const tweet={text:'reached 2098'};
  const [event,self,missing]=pasteTeams({key,teams:[{...row,tweet},{...row,rank:'',tweet},{...row,rank:''}]},key);
  assert.equal(event.selfReported,false);
  assert.equal(event.placement,8);
  assert.equal(self.selfReported,true);
  assert.equal(self.points,2098);
  assert.equal(self.score,'2098 分');
  assert.equal(missing.selfReported,false);
});

test('same-day Showdown results retain their time range',()=>{
  const format='gen9championsbssregmd';
  const rows=[12,9].map(hour=>({format,uploaded:new Date(2026,11,8,hour,15).getTime()}));
  assert.match(resultPeriod(rows),/09:15 至 12:15$/);
});

test('公开卡片复用成员布局，只有带队伍码的 VGCPastes 队伍显示码标',()=>{
  const target={addEventListener(){}};
  const pikachu={name:'皮卡丘',types:['电']};
  const {memberIdentity,searchTools}=createTeamPage({
    root:target,dialog:target,sortDialog:target,data:()=>({species:{pikachu}}),
    escape:String,name:p=>p.name,types:p=>p.types.join(''),
  });
  const team={name:'示例',author:'Alice',event:'决赛',code:'AB12345678',score:'Top 8',sets:[{species:'Pikachu'}]};
  const card=searchTools.card(team,0);
  assert.ok(card.includes(memberIdentity(pikachu)));
  assert.match(card,/示例.*Top 8/);
  assert.match(card,/Alice · 决赛.*>码<\/span><time>/);
  assert.doesNotMatch(searchTools.card({...team,code:''},1),/>码</);
  const showdown=searchTools.card({...team,format:'champions',score:'#5 · 1800 Elo'},2);
  assert.doesNotMatch(showdown,/>码<|Elo/);
  assert.match(showdown,/#5 · 1800/);
  assert.match(showdown,/Alice · Showdown/);
});

test('能力点数未满提示仅在本地队伍一览时间栏最右侧和本地详情信息下方展示',()=>{
  const store=new Map();
  const prevStorage=globalThis.localStorage;
  globalThis.localStorage={
    getItem:k=>store.get(k) ?? null,
    setItem:(k,v)=>store.set(k,String(v)),
  };
  try {
    const partialTeam={
      id:'t-partial',name:'未满队',updated:1700000000000,
      members:[
        {id:'pikachu',nature:'Timid',points:{hp:0,atk:0,def:0,spa:32,spd:0,spe:32},moves:['thunderbolt','','','']},
        {id:'incineroar',nature:'Careful',points:{hp:32,atk:2,def:0,spa:0,spd:32,spe:0},moves:['fakeout','','','']},
      ],
    };
    const fullTeam={
      id:'t-full',name:'满配队',updated:1700000001000,
      members:[
        {id:'incineroar',nature:'Careful',points:{hp:32,atk:2,def:0,spa:0,spd:32,spe:0},moves:['fakeout','','','']},
      ],
    };
    store.set('vgc-teams-v1',JSON.stringify([fullTeam,partialTeam]));
    const root={innerHTML:'',addEventListener(){},querySelector:()=>null};
    const dialog={addEventListener(){}};
    const page=createTeamPage({
      root,dialog,sortDialog:dialog,data:()=>snapshot,
      escape:String,name:p=>p.zh || p.name,term:(row,fb)=>row?.zh || row?.name || fb || '',
      types:()=>'',badge:s=>`<span>${s}</span>`,stats:()=>({}),gender:()=>'',animate(){},
    });
    page.render();
    const cards=root.innerHTML.split('<article class="panel team-card">').slice(1);
    assert.equal(cards.length,2);
    assert.doesNotMatch(cards[0],/能力点数未满/);
    assert.match(cards[1],/<div class="team-card-footer"><small class="team-updated">[^<]+<\/small><span class="badge warn team-points-badge" title="能力点数分配未满：皮卡丘">能力点数未满<\/span><\/div>/);

    page.openTeam('t-partial');
    assert.match(root.innerHTML,/team-showcase-heading[\s\S]*?<p class="subtle team-points-note">能力点数分配未满：皮卡丘<\/p>\s*<div class="team-showcase-roster">/);

    const multiple=page.searchTools.showcase({...partialTeam,members:partialTeam.members.map(member=>({...member,points:{hp:1}}))});
    const list=multiple.match(/team-points-note">.*?<ul class="detail-rows">(.*?)<\/ul>/)?.[1];
    assert.equal(list?.match(/<li>/g)?.length,2);

    page.openTeam('t-full');
    assert.doesNotMatch(root.innerHTML,/能力点数分配未满/);

    const searchDetail=page.searchTools.showcase(partialTeam,true);
    assert.doesNotMatch(searchDetail,/能力点数分配未满/);
    const local=page.searchTools.showcase(fullTeam);
    assert.doesNotMatch(local,/public-meta/);
    const origin={source:'VGCPastes',mode:'doubles',date:'2026-11-21',author:'Alice',pasteAuthor:'B',player:'C',score:'Top 4',event:'决赛'};
    page.searchTools.save({name:fullTeam.name,members:fullTeam.members,origin},{id:'abc'});
    const imported=JSON.parse(store.get('vgc-teams-v1'))[0];
    page.openTeam(imported.id);
    assert.deepEqual(imported.origin,origin);
    assert.ok(root.innerHTML.endsWith(local));
    const meta=root.innerHTML.slice(0,-local.length);
    assert.doesNotMatch(meta,/满配队/);
    for (const field of ['VGCPastes · 双打','2026-11-21','Alice','Top 4','决赛']) assert.ok(meta.includes(field));
    const legacy=page.searchTools.showcase({...fullTeam,showdown:{author:'旧账号',uploaded:1700000000000}});
    assert.match(legacy,/Showdown.*旧账号/);
  } finally {
    globalThis.localStorage=prevStorage;
  }
});

test('搜索结果与积分跨重启复用，隔离单双打和账号权限，跨日和刷新跳过缓存',async()=>{
  const db=new Map();
  const store=async(value,key)=>value?db.set(key,structuredClone(value)):structuredClone(db.get(key));
  const key=searchKey('Showdown','singles',200);
  const data={rows:[{points:1601,score:'1601 Elo'}]};
  await dailyCache(store).write(key,'day1',data);
  const cache=dailyCache(store);
  assert.deepEqual(await cache.read(key,'day1'),data);
  assert.equal(await cache.read(key,'day2'),undefined);
  assert.equal(await cache.read(key,'day1',true),undefined);
  assert.equal(await cache.read(searchKey('Showdown','doubles',200),'day1'),undefined);
  assert.equal(await cache.read(searchKey('Showdown','singles',20),'day1'),undefined);
  assert.equal(await cache.read(searchKey('VGCPastes','doubles',20),'day1'),undefined);
  await cache.write(key,'day2',{rows:[]});
  assert.deepEqual(await cache.read(key,'day2'),{rows:[]});
  assert.equal(db.size,1);
});

test('同一上传者共享当天的查分请求，刷新后重新查分',async t=>{
  clearProfiles();
  t.after(clearProfiles);
  let calls=0;
  const team={author:'sample',format:'champions'};
  t.mock.method(globalThis,'fetch',async()=>Response.json({
    userid:'sample',ratings:{champions:{elo:1500+(++calls)}},
  }));
  const {signal}=new AbortController();
  const scores=await Promise.all([loadRating({...team},signal),loadRating({...team},signal)]);
  assert.deepEqual(scores,[1501,1501]);
  assert.equal(await loadRating({...team},signal),1501);
  clearProfiles();
  assert.equal(await loadRating({...team},signal),1502);
});
