import {sameChampionSeason,statsId} from './battle-data.js';
import {usableChampionRanking} from './data-availability.js';
import {usageForFormat} from './usage-cache.js';

// 实机只公布两个独立分布。先取前三种性格，再合并相同的速度修正，保留点数占比。
export function championSpeedSpreads(stats,natures={}) {
  const top=Object.entries(stats?.natureRates || {}).filter(([,rate])=>Number.isFinite(rate) && rate>0)
    .sort((a,b)=>b[1]-a[1]).slice(0,3);
  const modifiers=new Map();
  for (const [nature] of top) {
    const row=natures[statsId(nature)];
    if (!row) continue;
    const percent=row.plus===row.minus?100:row.plus==='spe'?110:row.minus==='spe'?90:100;
    if (!modifiers.has(percent)) modifiers.set(percent,nature);
  }
  if (!modifiers.size) return [];
  const rates=new Map();
  for (const {points,rate} of stats.spreads || []) {
    if (Number.isFinite(points?.spe) && Number.isFinite(rate) && rate>0) {
      rates.set(points.spe,(rates.get(points.spe) || 0)+rate);
    }
  }
  return [...rates].flatMap(([points,rate])=>[...modifiers].map(([percent,nature])=>
    ({points,rate:Math.min(100,Number(rate.toFixed(6))),nature,percent,estimated:true})));
}

export function speedStats(data,cache,scope,preferredMode,preferredSource) {
  const ranked={},national={};
  for (const mode of ['doubles','singles']) {
    ranked[mode]={
      showdown:usageForFormat(data.usage?.[mode],data.formats?.[mode]),
      champions:usableChampionRanking(data,cache,mode),
    };
    national[mode]={showdown:usageForFormat(data.championNationalUsage?.[mode],data.championNationalFormats?.[mode])};
  }
  const available=key=>key==='all' || key==='national' || Boolean(ranked[key]?.showdown || ranked[key]?.champions);
  if (!available(scope)) scope='all';
  const reports=scope==='national'?national:ranked;
  const mode=reports[scope]?scope:[preferredMode,'doubles','singles'].find(m=>Object.values(reports[m] || {}).some(Boolean)) || 'doubles';
  const sources=Object.keys(reports[mode]).filter(key=>reports[mode][key]);
  const source=sources.includes(preferredSource)?preferredSource:sources[0];
  const report=reports[mode][source];
  const ranks=new Map();
  const stats={};
  if (source==='champions') {
    for (const {id,rank} of report.rankings) ranks.set(id,rank);
    for (const [id,entry] of Object.entries(cache[mode].details || {})) {
      if (!sameChampionSeason(entry,report)) continue;
      const speedSpreads=championSpeedSpreads(entry.data,data.natures);
      if (speedSpreads.length) stats[id]={speedSpreads};
    }
  } else if (report) {
    Object.entries(report.data).filter(([,row])=>row.usage>0 && Number.isFinite(row.usage))
      .sort((a,b)=>b[1].usage-a[1].usage).forEach(([id],i)=>ranks.set(id,i+1));
  }
  const rows=source==='champions'?stats:report?.data || {};
  const hasTierUsage=Object.values(rows).some(row=>row.speedSpreads?.length || row.presets?.length);
  return {scope,mode,source,sources,available,hasTierUsage,ranks,rows};
}
