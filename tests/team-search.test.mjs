import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pasteTeams,matchesTeam,pasteRule,reportedScore} from '../src/team-search.js';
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
  assert.ok(matchesTeam(team,new Set(['charizardmegax','incineroar']),true,snapshot));
  assert.ok(matchesTeam(team,new Set(['charizard','incineroar']),false,snapshot));
  assert.ok(!matchesTeam(team,new Set(['charizardmegay','incineroar']),false,snapshot));
  const local=prepareShowdownTeam(snapshot,team);
  assert.equal(local.members[0].points.spe,32);
  assert.equal(local.members[1].moves[0],'fakeout');
});
test('ignore empty rosters and unusable codes, order by public date',()=>{
  const teams=pasteTeams({key,teams:[null,{},row,{...row,date:'2026-12-02',replicaCode:'—'}]},key);
  assert.equal(teams.length,2);
  assert.equal(teams[0].date,'2026-12-02');
  assert.equal(teams.filter(t=>matchesTeam(t,new Set(),true,snapshot)).length,1);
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
  assert.equal(score('peaked 2098 (3rd)'),'自报 2098 分');
  assert.equal(score('この構築で1800まで上げれたよ'),'自报 1800 分');
  assert.equal(score('top 100 cart ladder'),'自报 Top 100');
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
