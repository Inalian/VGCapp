import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {championTeam,defaultTeamName,encodeTeamCode,exportShowdownTeam,parseShowdownTeam,resolveTeamCode,sameTeamMembers,startingTeamMember,teamMember} from '../src/teams.js';
import {exportChampionShowdownTeam,loadShowdownLadder,loadShowdownTeams,prepareShowdownTeam,readChampionShowdownBackup,showdownTeamSpecies} from '../src/showdown-teams.js';
import {loadChampionRankedFormats} from '../src/upstream.js';

const snapshot=JSON.parse(readFileSync(new URL('../public/snapshot.json',import.meta.url)));

test('team naming pads local date and time fields and comparison ignores editor bookkeeping',()=>{
  assert.equal(defaultTeamName(new Date(2026,0,2,3,4)), '队伍-260102-03-04');
  const original=teamMember(snapshot,'venusaur',{moves:['protect'],item:'leftovers'});
  assert.ok(sameTeamMembers([original],[{...original,updated:123,ivs:{hp:31},moves:['protect']} ]));
  assert.equal(sameTeamMembers([original],[{...original,item:'venusaurite'}]),false);
  assert.equal(sameTeamMembers([original],[{...original,points:{...original.points,hp:1}}]),false);
  assert.equal(sameTeamMembers([original],[]),false);
});

test('Showdown round trip retains sets, gender, nickname and national investment',()=>{
  const input='Flash (Pikachu) (F) @ Light Ball\nAbility: Static\nLevel: 50\nEVs: 252 SpA / 252 Spe / 4 HP\nTimid Nature\nIVs: 0 Atk\nTera Type: Electric\n- Thunderbolt\n- Protect';
  const config=parseShowdownTeam(snapshot,input);
  assert.equal(config[0].gender,'F');
  assert.equal(config[0].nickname,'Flash');
  assert.equal(config[0].evs.spa,252);
  assert.equal(config[0].points.spa,32);
  assert.equal(config[0].ivs.atk,0);
  assert.deepEqual(parseShowdownTeam(snapshot,exportShowdownTeam(snapshot,config)),config);
  assert.equal(championTeam(snapshot,config),false);
  assert.throws(()=>parseShowdownTeam(snapshot,Array(7).fill(input).join('\n\n')),/1–6/);
  assert.throws(()=>parseShowdownTeam(snapshot,input+'\n- Protect'),/不能重复/);
});

test('battle-only members return to their starting form with the required item',()=>{
  const mega=teamMember(snapshot,'venusaurmega',{ability:'thickfat',item:'leftovers',moves:['protect']});
  const {member,from}=startingTeamMember(snapshot,mega);
  assert.equal(from,'venusaurmega');
  assert.equal(member.id,'venusaur');
  assert.equal(member.ability,'overgrow');
  assert.equal(member.item,'venusaurite');
  assert.equal(championTeam(snapshot,[member]),true);
  assert.equal(championTeam(snapshot,[{...member,item:'rustedsword'}]),false);
  assert.equal(championTeam(snapshot,[member,member]),false);
  assert.equal(startingTeamMember(snapshot,teamMember(snapshot,'aegislashblade')).member.id,'aegislash');
  assert.throws(()=>startingTeamMember(snapshot,teamMember(snapshot,'necrozmaultra')),/多个可能/);
});

test('App share codes round trip the original public code and sharing name offline',async()=>{
  const payload={name:'队伍',showdown:'Pikachu\n- Protect',code:'9H3B4FM9RF',sharer:'艾娜莲'};
  assert.deepEqual(await resolveTeamCode(encodeTeamCode(payload.name,payload.showdown,payload)),payload);
  await assert.rejects(resolveTeamCode('9H3B4FM9RF',''),/授权/);
  await assert.rejects(resolveTeamCode('9H3B4FM9RF','http://example.com'),/HTTPS/);
});

test('readable Showdown backups preserve Champion formats and use the existing points parser',()=>{
  const format=snapshot.formats.doubles.id;
  const member=teamMember(snapshot,'venusaur',{item:'venusaurite',moves:['protect'],points:{hp:32,atk:0,def:0,spa:24,spd:0,spe:10}});
  const team={name:'Team / VGC',members:[member]};
  const config=exportChampionShowdownTeam(snapshot,team,format);
  assert.match(config,/^Venusaur @ Venusaurite/);
  assert.match(config,/EVs: 32 HP \/ 24 SpA \/ 10 Spe/);
  const readable=`=== [${format}] Team / VGC ===\r\n\r\n${config}`;
  const other='=== [gen9championsou] Other ===\r\n\r\nVenusaur\r\n- Protect';
  const invalid=`=== [${format}] Invalid ===\r\n\r\nPikachu\r\nEVs: 252 Spe\r\n- Protect`;
  const result=readChampionShowdownBackup(snapshot,[readable,other,invalid].join('\r\n\r\n'));
  assert.equal(result.skipped,1);
  assert.equal(result.rejected,1);
  assert.equal(result.teams.length,1);
  assert.equal(result.teams[0].showdown.format,format);
  assert.equal(result.teams[0].members[0].item,'venusaurite');
  assert.equal(result.teams[0].members[0].points.spe,10);
  assert.throws(()=>exportChampionShowdownTeam(snapshot,team,'gen9ou'),/冠军规则/);
  assert.throws(()=>exportChampionShowdownTeam(snapshot,{...team,members:[]},format),/冠军规则/);
});

test('public teams use the active in-game rules and retain uploader metadata and Champions stat points',async()=>{
  const history=[];
  const commit='a'.repeat(40);
  const packed='Flower|VenusaurMega|Venusaurite|ThickFat|Protect|Modest|12,,,32,,2|F||||';
  const row={teamid:17,ownerid:'teamcreator',title:'Venusaur Core',date:'2026-12-02T02:23:00.000Z',team:packed};
  const get=path=>{
    if (path==='showdown-head') return new Response(`003f${commit} HEAD\x00`);
    if (path.endsWith('aliases.ts')) return new Response('export const Aliases={ bss:"[Gen 9 Champions] BSS Reg M-D", vgc:"[Gen 9 Champions] VGC 2027 Reg M-D" };');
    if (path===`showdown/${commit}/config/formats.ts`) return new Response(`export const Formats=[
      {name:"[Gen 9 Champions] BSS Reg M-D",mod:"champions"},
      {name:"[Gen 9 Champions] VGC 2027 Reg M-D",mod:"champions",gameType:"doubles"},
      {name:"[Gen 9 Champions] VGC 2026 Reg M-C",mod:"championsregmc",searchShow:false},
      {name:"[Gen 9 Champions] OU",mod:"champions"},
    ];`);
    history.push(path);
    const format=path.split('/').at(-1).replace('.json','');
    if (path.startsWith('showdown-ladder/')) return Response.json({formatid:format,toplist:[{userid:'teamcreator',username:'Team Creator',elo:1765.7}]});
    return new Response(']'+JSON.stringify({result:[{...row,format},{...row,teamid:18,format,private:'withheld'},
      {...row,teamid:19,format:'gen9championsvgc2026regmc'},{...row,teamid:20,format,team:Array(7).fill(packed).join(']')}]}));
  };
  const active=await loadChampionRankedFormats(get);
  assert.equal(active.singles.id,'gen9championsbssregmd');
  const [teams,ladder]=await Promise.all([loadShowdownTeams(get,active.doubles.id),loadShowdownLadder(get,active.doubles.id)]);
  assert.deepEqual(history,['showdown-teams/gen9championsvgc2027regmd.json','showdown-ladder/gen9championsvgc2027regmd.json']);
  assert.equal(teams.length,1);
  assert.equal(teams[0].name,row.title);
  assert.equal(teams[0].author,row.ownerid);
  assert.equal(teams[0].uploaded,Date.parse(row.date));
  assert.deepEqual(ladder.get(row.ownerid),{username:'Team Creator',elo:1766,rank:1});
  assert.deepEqual([...showdownTeamSpecies(snapshot,teams[0])],['venusaurmega','venusaur']);
  const {members,changed}=prepareShowdownTeam(snapshot,teams[0]);
  assert.equal(changed,1);
  assert.equal(members[0].item,'venusaurite');
  assert.equal(members[0].points.spa,32);
  assert.equal(members[0].gender,'F');
  assert.equal(members[0].nickname,'Flower');
});
