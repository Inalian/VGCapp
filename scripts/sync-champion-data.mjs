import {championPresetIds,championRankings,mergeChampionCache,modes,syncChampionDetails} from '../src/battle-data.js';

async function request(path) {
  const route=path.slice('/upstream/battle-data/'.length);
  const url=route.startsWith('rankings/')?'rankings?format='+route.split('/').at(-1):route;
  const response=await fetch('https://championsbattledata.com/api/'+url,{signal:AbortSignal.timeout(30000)});
  if (!response.ok) {
    const error=new Error('HTTP '+response.status);
    error.status=response.status;
    throw error;
  }
  return response.json();
}

export async function syncChampionSnapshot(snapshot) {
  const previous=snapshot.championBattleData || {};
  const entries=[];
  for (const mode of Object.keys(modes)) {
    const cache={details:{}};
    mergeChampionCache(cache,previous[mode]);
    try {
      mergeChampionCache(cache,{ranking:await championRankings(request,mode)});
      const {ranking}=cache;
      const ids=[...championPresetIds(snapshot,mode,ranking)];
      const result=await syncChampionDetails({request,mode,snapshot,ranking,cache,ids,concurrency:4});
      console.log('冠军实机',modes[mode],ranking.rankings.length,'个排名',Object.keys(cache.details).length,'个配置',
        `(本次拉取 ${result.fetched}，复用 ${result.skipped}${result.notFound.length?`，无详情 ${result.notFound.length}`:''}${result.failed.length?`，失败 ${result.failed.length}`:''})`);
    } catch (error) {
      console.warn('冠军实机缓存',mode,error.message);
    }
    entries.push([mode,cache]);
  }
  snapshot.championBattleData=Object.fromEntries(entries);
}
