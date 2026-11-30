import assert from 'node:assert/strict';
import test from 'node:test';
import {usageFor} from '../src/upstream.js';
import {mergeSavedUsage,usageForFormat} from '../src/usage-cache.js';

const format={id:'gen9nationaldex'};
const report=(month,id=format.id)=>({format:id,month,data:{pikachu:{usage:.1}}});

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
    return path==='stats/'?new Response('2026-11 2026-10'):new Response(null,{status:404});
  };
  const previous={singles:report('2026-11')};
  const result=await usageFor(get,{singles:format},{},previous);
  assert.deepEqual(result.usage.singles,{...previous.singles,stale:true});
  assert.deepEqual(requested,['stats/','stats/2026-11/chaos/gen9nationaldex-1630.json']);
});

test('a rule change keeps the last report until a matching report parses successfully',async()=>{
  const previous={singles:report('2026-11','old-format')};
  const files=(body)=>async path=>path==='stats/'?new Response('2026-11'):Response.json(body);
  const formats={singles:format};
  const missing=await usageFor(files({info:{metagame:format.id,cutoff:1630},data:{Pikachu:{usage:'invalid'}}}),formats,{},previous);
  assert.deepEqual(missing.usage.singles,{...previous.singles,stale:true});
  assert.equal(usageForFormat(missing.usage.singles,format),undefined);
  assert.deepEqual((await usageFor(files({}),{}, {},previous)).usage,previous);

  const valid=await usageFor(files({info:{metagame:format.id,cutoff:1630},data:{Pikachu:{usage:.1}}}),formats,{},missing.usage);
  assert.equal(valid.usage.singles.format,format.id);
  assert.equal(valid.usage.singles.data.pikachu.usage,.1);
});
