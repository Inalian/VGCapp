import test from 'node:test';
import assert from 'node:assert/strict';
import {readPolicies,syncPlan,syncStamp} from '../src/sync-plan.js';

const day=86400000;
const jan=new Date(2026,0,31,9,5).getTime();
const keys=['a','b','c','d'];
const settings={
  syncPolicies:{a:'off',b:'weekly',c:'monthly',d:'adaptive'},
  syncChecks:Object.fromEntries(keys.map(key=>[key,jan])),
  syncFailures:{},
};

test('旧全局开关迁移，独立策略只接受已知值',()=>{
  assert.deepEqual(readPolicies(['a','b'],{weeklySync:true}),{a:'weekly',b:'weekly'});
  assert.deepEqual(readPolicies(['a','b'],{syncPolicies:{b:'monthly',a:'invalid'}}),{a:'off',b:'monthly'});
  assert.equal(syncPlan({...settings,syncPolicies:readPolicies(keys)},{}).next,null);
});

test('过时、不可用及失败的数据每日重试，健康数据每周检查',()=>{
  const ok={d:{status:'ok'}};
  assert.deepEqual(syncPlan(settings,ok,jan+day),{pending:[],next:jan+7*day});
  for (const status of ['outdated','unavailable']) {
    const bySource={d:{status}};
    assert.deepEqual(syncPlan(settings,bySource,jan+day-1),{pending:[],next:jan+day});
    assert.deepEqual(syncPlan(settings,bySource,jan+day).pending,['d']);
  }
  assert.deepEqual(syncPlan({...settings,syncFailures:{d:true}},ok,jan+day).pending,['d']);
  assert.deepEqual(syncPlan(settings,ok,jan+7*day).pending,['b','d']);
});

test('每月使用本地日期并限制在下个月末，显示固定到分钟',()=>{
  const monthly={...settings,syncPolicies:{c:'monthly'}};
  const feb=new Date(2026,1,28,9,5).getTime();
  assert.deepEqual(syncPlan(monthly,{},jan),{pending:[],next:feb});
  assert.deepEqual(syncPlan(monthly,{},feb).pending,['c']);
  assert.equal(syncStamp(feb),'2026-02-28 09:05');
  assert.equal(syncStamp(0).length,16);
});
