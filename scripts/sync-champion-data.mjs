import {championCacheEntry,championPresetIds,championRankings,mergeChampionCache,modes} from '../src/battle-data.js';

async function request(path) {
  const route=path.slice('/upstream/battle-data/'.length);
  const url=route.startsWith('rankings/')?'rankings?format='+route.split('/').at(-1):route;
  const response=await fetch('https://championsbattledata.com/api/'+url,{signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('HTTP '+response.status);
  return response.json();
}

export async function syncChampionSnapshot(snapshot) {
  const previous=snapshot.championBattleData || {};
  snapshot.championBattleData=Object.fromEntries(await Promise.all(Object.keys(modes).map(async mode=>{
    const cache={details:{}};
    mergeChampionCache(cache,previous[mode]);
    try {
      const ranking=await championRankings(request,mode);
      mergeChampionCache(cache,{ranking});
      for (const id of championPresetIds(snapshot,mode,ranking)) {
        try {
          cache.details[id]=await championCacheEntry(request,mode,id,snapshot,ranking);
        } catch (error) {
          console.warn('冠军实机缓存',mode,id,error.message);
        }
      }
      console.log('冠军实机',modes[mode],ranking.rankings.length,'个排名',Object.keys(cache.details).length,'个配置');
    } catch (error) {
      console.warn('冠军实机缓存',mode,error.message);
    }
    return [mode,cache];
  })));
}
