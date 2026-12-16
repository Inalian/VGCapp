import {sameChampionSeason,statsId} from './battle-data.js';
import {usableChampionRanking} from './data-availability.js';
import {usageForFormat} from './usage-cache.js';

// 实机分别发布性格和点数，只统计速度点数的占比，按最常用性格估算速度。
export function championSpeedSpreads(stats,natures) {
  const nature=Object.entries(stats?.natureRates || {}).filter(([,rate])=>rate>0).sort((a,b)=>b[1]-a[1])[0]?.[0];
  const row=nature && natures[statsId(nature)];
  if (!row) return [];
  const percent=row.plus===row.minus?100:row.plus==='spe'?110:row.minus==='spe'?90:100;
  const rates=new Map();
  for (const {points,rate} of stats.spreads || []) {
    if (Number.isFinite(points?.spe) && Number.isFinite(rate) && rate>0) {
      rates.set(points.spe,(rates.get(points.spe) || 0)+rate);
    }
  }
  return [...rates].map(([points,rate])=>({points,rate:Math.min(100,Number(rate.toFixed(6))),nature,percent,estimated:true}));
}

export function speedStats(data,cache,scope,preferredMode,preferredSource) {
  const reports={};
  for (const mode of ['doubles','singles']) {
    reports[mode]={
      showdown:usageForFormat(data.usage?.[mode],data.formats?.[mode]),
      champions:usableChampionRanking(data,cache,mode),
    };
  }
  const available=mode=>Boolean(reports[mode].showdown || reports[mode].champions);
  if (!reports[scope] || !available(scope)) scope='all';
  const mode=scope==='all'?[preferredMode,'doubles','singles'].find(m=>reports[m] && available(m)) || 'doubles':scope;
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
  return {scope,source,sources,available,hasTierUsage,ranks,rows};
}
