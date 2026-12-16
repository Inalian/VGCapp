import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pasteTeams,matchesTeam} from '../src/team-search.js';
import {prepareShowdownTeam} from '../src/showdown-teams.js';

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
