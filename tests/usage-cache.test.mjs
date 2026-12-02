import assert from 'node:assert/strict';
import test from 'node:test';
import {currentChampionsFormats,syncSmogon,usageFor} from '../src/upstream.js';
import {mergeSavedUsage,usageForFormat} from '../src/usage-cache.js';

const format={id:'gen9nationaldex'};
const report=(month,id=format.id)=>({format:id,month,data:{pikachu:{usage:.1}}});
const index=(...months)=>new Response(months.map(month=>'<a href="'+month+'/">'+month+'</a>').join('\n'));

test('published rules advance independently of stale aliases and ladder visibility',()=>{
  const singles=(version,props={})=>({name:'[Gen 9 Champions] RankedCup '+version,mod:'champions',ruleset:['Shared Rules'],...props});
  const doubles=(version,props={})=>({name:'[Gen 9 Champions] BattleCup '+version,mod:'champions',gameType:'doubles',ruleset:['Shared Rules'],...props});
  const list=[singles('Series X-9',{searchShow:false}),doubles('2027 Stage Z'),
    doubles('2028 Stage AA (Bo3)'),doubles('2027 Stage AA'),
    singles('Series X-10',{searchShow:false}),singles('Series X-11',{team:'random'}),
    doubles('2027 Stage AB',{ruleset:['Other Rules']})];
  const aliases={bss:list[0].name,vgc:list[1].name};
  const formats=currentChampionsFormats(list,aliases);
  assert.equal(formats.singles.name,list[4].name);
  assert.equal(formats.singles.ladder,false);
  assert.equal(formats.doubles.name,list[3].name);
  assert.equal(formats.doubles.ladder,true);
  assert.deepEqual(currentChampionsFormats(list,{vgc:aliases.vgc}),{doubles:formats.doubles});
  assert.deepEqual(currentChampionsFormats(list,{},formats),formats);
});

test('APK startup keeps the newest compatible report for each scope',()=>{
  const snapshot={
    formats:{doubles:{id:'championship'}},
    usage:{doubles:report('2026-11','championship')},
    nationalFormats:{singles:format},
    nationalUsage:{singles:report('2026-10')},
    championNationalFormats:{singles:{id:'championshipnational'}},
  };
  mergeSavedUsage(snapshot,{
    usage:{doubles:report('2026-12','another-format')},
    nationalUsage:{singles:report('2026-11')},
    championNationalUsage:{singles:report('2026-12','championshipnational')},
  });
  assert.equal(snapshot.usage.doubles.format,'championship');
  assert.equal(snapshot.nationalUsage.singles.month,'2026-11');
  assert.equal(snapshot.championNationalUsage.singles.month,'2026-12');
});

test('a missing newest file cannot cause a cached report to downgrade',async()=>{
  const requested=[];
  const get=async path=>{
    requested.push(path);
    return path==='stats/'?index('2026-11','2026-10'):new Response(null,{status:404});
  };
  const previous={singles:report('2026-11')};
  const result=await usageFor(get,{singles:format},{},previous);
  assert.deepEqual(result.usage.singles,{...previous.singles,stale:true});
  assert.deepEqual(requested,['stats/','stats/2026-11/chaos/gen9nationaldex-1630.json']);
});

test('a rule change keeps the last report until a matching report parses successfully',async()=>{
  const previous={singles:report('2026-11','old-format')};
  const files=(body)=>async path=>path==='stats/'?index('2026-11'):Response.json(body);
  const formats={singles:format};
  const missing=await usageFor(files({info:{metagame:format.id,cutoff:1630},data:{Pikachu:{usage:'invalid'}}}),formats,{},previous);
  assert.deepEqual(missing.usage.singles,{...previous.singles,stale:true});
  assert.equal(usageForFormat(missing.usage.singles,format),undefined);
  assert.deepEqual((await usageFor(files({}),{}, {},previous)).usage,previous);

  const valid=await usageFor(files({info:{metagame:format.id,cutoff:1630},data:{Pikachu:{usage:.1}}}),formats,{},missing.usage);
  assert.equal(valid.usage.singles.format,format.id);
  assert.equal(valid.usage.singles.data.pikachu.usage,.1);
});

test('Smogon shares one index, isolates unavailable reports, and keeps the original update time',async()=>{
  let indexes=0;
  const nationalBody={info:{metagame:format.id,cutoff:1630},data:{Pikachu:{usage:.1}}};
  const get=async path=>{
    if (path==='stats/') {indexes++;return index('2027-01','2026-12');}
    if (!path.endsWith(format.id+'-1630.json')) return new Response(null,{status:404});
    return path.includes('2027-01')?Response.json({invalid:true}):Response.json(nationalBody);
  };
  const previous={formats:{singles:{id:'gen9championslatest'}},nationalFormats:{singles:format},natures:{},
    usage:{singles:report('2026-11','gen9championsprevious')}};
  const {snapshot,reports}=await syncSmogon(get,previous);
  assert.equal(indexes,1);
  assert.deepEqual(reports.map(row=>row.status),['missing','partial']);
  assert.equal(snapshot.usage.singles.format,'gen9championsprevious');
  const cached=snapshot.nationalUsage.singles;
  assert.equal(cached.month,'2026-12');
  const refreshed=await syncSmogon(get,snapshot);
  assert.equal(refreshed.snapshot.nationalUsage.singles,cached);
  assert.equal(refreshed.reports[1].updated,false);
});
