import test from 'node:test';
import assert from 'node:assert/strict';
import {createShowdownSession} from '../src/showdown-session.js';
import {loadShowdownTeams} from '../src/showdown-teams.js';

const format='gen9championsbssregmd';
function fixture() {
  const session=createShowdownSession();
  const sent=[];
  const port={postMessage:message=>sent.push(message),close(){}};
  session.connect(port);
  const receive=data=>port.onmessage({data});
  const reply=(value,index=sent.length-1)=>receive(sent[index].split(':')[0]+':'+JSON.stringify(value));
  return {session,sent,receive,reply};
}
test('official account page closes, status is rechecked and session expiry clears identity',async()=>{
  const {session,sent,receive,reply}=fixture();
  session.open();
  assert.equal(sent[0],'account');
  receive('closed');
  assert.equal(sent[1],'1:status');
  reply(']Team Creator,');
  await Promise.resolve();
  assert.equal(session.state.name,'Team Creator');
  assert.equal(session.state.limit,null);
  const query=session.search(format);
  reply(']{"result":[],"count":20}');
  await query;
  assert.equal(session.state.name,'');
  assert.equal(session.state.status,'guest');
  assert.equal(session.state.limit,20);
});
test('authenticated cap and independent responses for concurrent roster queries',async()=>{
  const {session,reply}=fixture();
  let cap;
  const teams=loadShowdownTeams(()=>assert.fail('unexpected guest fallback'),format,null,{session,onLimit:n=>cap=n});
  const other=session.search('gen9championsvgc2026regmd');
  reply(']{"result":[],"count":200}',1);
  reply(']'+JSON.stringify({result:Array.from({length:200},(_,teamid)=>({teamid,format,
    team:'Incineroar|||Intimidate|FakeOut|Adamant||||||',title:'team '+teamid})),count:200}),0);
  assert.equal((await other).count,200);
  assert.equal((await teams).length,200);
  assert.equal(cap,200);
});
test('malformed documents use guest fallback, cancelled requests never retry',async()=>{
  const {session,reply,sent}=fixture();
  let calls=0;
  const get=()=>{calls++;return new Response(']{"result":[]}');};
  const teams=loadShowdownTeams(get,format,null,{session});
  reply('not a response');
  assert.deepEqual(await teams,[]);
  const ctrl=new AbortController();
  const cancelled=loadShowdownTeams(get,format,null,{session,signal:ctrl.signal});
  ctrl.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  assert.equal(calls,1);
  assert.equal(await session.search('../account'),null);
  assert.equal(sent.length,2);
});

test('队伍搜索等待账号页关闭后的状态确认，不重复发起请求',async()=>{
  const {session,sent,receive,reply}=fixture();
  receive('closed');
  const pending=session.check();
  assert.deepEqual(sent,['1:status']);
  reply(']Team Creator,');
  await pending;
  assert.equal(session.state.status,'signed');
});
