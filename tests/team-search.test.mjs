import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pasteTeams,matchesTeam,pasteRule,reportedScore,resultPeriod,sortTeams} from '../src/team-search.js';
import {createTeamPage} from '../src/team-page.js';
import {prepareShowdownTeam,profileElo} from '../src/showdown-teams.js';

const snapshot=JSON.parse(readFileSync(new URL('../public/snapshot.json',import.meta.url)));
const key='champions-example';
const row={id:'A1',owner:'Sample',rank:'Top 8',date:'2026-12-01',replicaCode:'ab12345678',
  mons:['Charizard-Mega-X','Incineroar'],sets:[
    {species:'Charizard',moves:['Protect'],item:'Charizardite X',nature:'Timid',evs:{spe:32}},
    {species:'Incineroar',moves:['Fake Out']},
  ]};
test('search matches all chosen species, including listed Mega and starting forms',()=>{
  const [team]=pasteTeams({key,teams:[row]},key);
  assert.equal(team.code,'AB12345678');
  assert.equal(team.score,'Top 8');
  assert.equal(team.incomplete,true);
  assert.ok(matchesTeam(team,new Set(['charizardmegax','incineroar']),snapshot));
  assert.ok(matchesTeam(team,new Set(['charizard','incineroar']),snapshot));
  assert.ok(!matchesTeam(team,new Set(['charizardmegay','incineroar']),snapshot));
  const local=prepareShowdownTeam(snapshot,team);
  assert.equal(local.members[0].points.spe,32);
  assert.equal(local.members[1].moves[0],'fakeout');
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
  const card=searchTools.card(team,null,0);
  assert.ok(card.includes(memberIdentity(pikachu)));
  assert.match(card,/示例.*>码<.*Top 8/);
  assert.match(card,/Alice · 决赛.*<time>/);
  assert.doesNotMatch(searchTools.card({...team,code:''},null,1),/>码</);
  const showdown=searchTools.card({...team,format:'champions'},null,2);
  assert.doesNotMatch(showdown,/>码</);
  assert.match(showdown,/Alice · Showdown/);
});
