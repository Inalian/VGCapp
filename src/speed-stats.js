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

// Older versions encoded both the ranking filter and the battle mode in scope.
export function readSpeedFilters(saved,calculatorMode='doubles') {
  const oldMode=['singles','doubles'].includes(saved?.scope)?saved.scope:null;
  const defaultMode=saved?.scope==='all' || saved?.scope==='national'?calculatorMode:'doubles';
  return {
    scope:saved?.scope==='national'?'national':'champions',
    topOnly:typeof saved?.topOnly==='boolean'?saved.topOnly:!['all','national'].includes(saved?.scope),
    mode:['singles','doubles'].includes(saved?.mode)?saved.mode:oldMode || defaultMode,
    source:saved?.source==='champions'?'champions':'showdown',
  };
}

export function speedStats(data,cache,scope,preferredMode,preferredSource) {
  const choices=[];
  const national=scope==='national';
  for (const mode of ['doubles','singles']) {
    const showdown=national
      ?usageForFormat(data.championNationalUsage?.[mode],data.championNationalFormats?.[mode])
      :usageForFormat(data.usage?.[mode],data.formats?.[mode]);
    if (showdown && Object.values(showdown.data).some(row=>Number.isFinite(row?.usage) && row.usage>0)) {
      choices.push({source:'showdown',mode,report:showdown});
    }
    const ranking=national?null:usableChampionRanking(data,cache,mode);
    if (ranking?.rankings.some(row=>row?.id && Number.isFinite(row.rank) && row.rank>0)) {
      choices.push({source:'champions',mode,report:ranking});
    }
  }
  const {mode,source,report}=choices.find(c=>c.source===preferredSource && c.mode===preferredMode)
    || choices.find(c=>c.mode===preferredMode) || choices.find(c=>c.source===preferredSource) || choices[0] || {};
  const ranks=new Map();
  const stats={};
  if (source==='champions') {
    for (const {id,rank} of report.rankings) if (id && Number.isFinite(rank) && rank>0) ranks.set(id,rank);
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
  return {scope,mode,source,choices,hasTierUsage,ranks,rows};
}
