import assert from 'node:assert/strict';
import test from 'node:test';
import {championCacheEntry, championPresetIds, mergeChampionCache, sameChampionReport, syncChampionDetails} from '../src/battle-data.js';

const snapshot = {
  natures: {adamant: {name: 'Adamant', plus: 'atk', minus: 'spa'}},
  investmentLimits: {champions: {perStat: 32, total: 66}},
  species: {
    incineroar: {champions: true, legal: {doubles: true, singles: true}},
    rillaboom: {champions: true, legal: {doubles: true, singles: true}},
    venusaur: {champions: true, legal: {doubles: true, singles: true}},
    venusaurmega: {champions: true, mega: true, preMega: 'venusaur', legal: {doubles: true, singles: true}},
    illegalmon: {champions: true, legal: {doubles: false, singles: false}},
  },
};

test('championPresetIds returns all ranked legal species rather than truncating at top 12', () => {
  const rankings = Array.from({length: 20}, (_, i) => ({id: i === 0 ? 'incineroar' : i === 15 ? 'rillaboom' : 'venusaurmega', rank: i + 1}));
  rankings.push({id: 'illegalmon', rank: 21});
  const ids = championPresetIds(snapshot, 'doubles', {rankings});
  assert.deepEqual([...ids], ['incineroar', 'venusaur', 'rillaboom']);
});

test('sameChampionReport checks season, regulation, dataVersion, and rankingGeneratedAt', () => {
  const ranking = {season: 'Current', regulation: 'M-A', dataVersion: '20261202', generatedAt: 2000};
  assert.equal(sameChampionReport({season: 'Current', regulation: 'M-A', dataVersion: '20261202', rankingGeneratedAt: 2000}, ranking), true);
  assert.equal(sameChampionReport({season: 'Current', regulation: 'M-A', dataVersion: '20261201', rankingGeneratedAt: 2000}, ranking), false);
  assert.equal(sameChampionReport({season: 'Current', regulation: 'M-A', dataVersion: '20261202', rankingGeneratedAt: 1000}, ranking), false);
  assert.equal(sameChampionReport(undefined, ranking), false);
  assert.equal(sameChampionReport({season:ranking.season,regulation:ranking.regulation,dataVersion:ranking.dataVersion},ranking),false);
});

test('merging offline details prefers the active season over a later cache timestamp',async()=>{
  const ranking={season:'New Season',generatedAt:2000,updated:2500,rankings:[{id:'incineroar'}]};
  const current={data:{},season:ranking.season,rankingGeneratedAt:2000,updated:2500};
  const old={data:{},season:'Previous Season',rankingGeneratedAt:1000,updated:3000};
  const cache={ranking,details:{incineroar:current}};
  mergeChampionCache(cache,{ranking:{...ranking,generatedAt:1000,updated:3000},details:{incineroar:old}});
  assert.equal(cache.ranking,ranking);
  assert.equal(cache.details.incineroar,current);
  await assert.rejects(championCacheEntry(async()=>({
    showdownId:'incineroar',format:'Doubles',season:old.season,rows:[{category:'move',name:'Protect',percentage_value:50}],
  }),'doubles','incineroar',snapshot,ranking),/版本与榜单不一致/);
});

test('syncChampionDetails skips up-to-date cache, retries 429, and ignores 404 without blocking others', async () => {
  const ranking = {season: 'Current', regulation: 'M-A', dataVersion: '20261202', generatedAt: 2000};
  const cache = {
    ranking,
    details: {
      incineroar: {data: {moves: ['fakeout']}, updated: 1000, ...ranking, rankingGeneratedAt: 2000},
      rillaboom: {data: {moves: ['fakeout']}, updated: 900, season: 'Current', regulation: 'M-A', dataVersion: 'old', rankingGeneratedAt: 1000},
    },
  };
  let rillaboomAttempts = 0;
  const calls = [];
  const request = async path => {
    const id = path.split('/').at(-1);
    calls.push(id);
    if (id === 'rillaboom') {
      rillaboomAttempts++;
      if (rillaboomAttempts === 1) {
        const err = new Error('HTTP 429');
        err.status = 429;
        throw err;
      }
    }
    if (id === 'venusaur') {
      const err = new Error('HTTP 404');
      err.status = 404;
      throw err;
    }
    return {
      showdownId: id,
      generatedAt: '2026-12-02T00:00:00Z',
      rows: [{rank: 1, category: 'move', name: 'Protect', percentage_value: 50}],
    };
  };

  const result = await syncChampionDetails({
    request,
    mode: 'doubles',
    snapshot,
    ranking,
    cache,
    ids: ['incineroar', 'rillaboom', 'venusaur'],
    concurrency: 2,
  });

  assert.equal(result.skipped, 1);
  assert.equal(result.fetched, 1);
  assert.deepEqual(result.notFound, ['venusaur']);
  assert.deepEqual(result.failed, []);
  assert.equal(calls.includes('incineroar'), false);
  assert.equal(cache.details.rillaboom.dataVersion, '20261202');
  assert.deepEqual(cache.details.rillaboom.data.moves, ['protect']);
});
