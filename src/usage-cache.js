import {evToPoint,pointsFromEVs,investmentValues} from './investment.js';

export function mergeSpreads(rows,speed=false) {
  const merged=new Map();
  for (const row of rows) {
    const key=speed?`${row.percent}/${row.points}`:`${row.nature}/${investmentValues(row.points).join('/')}`;
    const previous=merged.get(key);
    if (!previous) merged.set(key,{...row});
    else {
      previous.rate+=row.rate;
      if (row.weight) previous.weight+=row.weight;
    }
  }
  return [...merged.values()].sort((a,b)=>b.rate-a.rate);
}

// Pre-migration monthly reports stored mainline EVs in fields named "points".
export function normalizeUsage(snapshot,mainline) {
  // Never present a previous generation's report under a new calculator.
  for (const [mode,format] of Object.entries(snapshot.nationalFormats || {})) {
    if (mainline && format?.id!==`gen${mainline}nationaldex${mode==='doubles'?'doubles':''}`) delete snapshot.nationalFormats[mode];
  }
  delete snapshot.championNationalFormats;
  delete snapshot.championNationalUsage;
  for (const report of Object.values(snapshot.nationalUsage || {})) {
    if (!report?.data || report.statPoints) continue;
    for (const row of Object.values(report.data)) {
      const spreads=row.spreads?.length?row.spreads:row.presets;
      if (spreads) {
        row.spreads=mergeSpreads(spreads.map(p=>({...p,points:pointsFromEVs(p.points)})));
        row.presets=row.spreads.slice(0,3);
      }
      if (row.speedSpreads) row.speedSpreads=mergeSpreads(row.speedSpreads.map(p=>({...p,points:evToPoint(p.points)})),true);
    }
    report.statPoints=true;
  }
  return snapshot;
}

const sources=[
  ['formats','usage'],
  ['nationalFormats','nationalUsage'],
];

export function usageForFormat(report, format) {
  if (format?.id && report?.format===format.id && report.data && Object.keys(report.data).length) return report;
}

export function showdownContext(data,scope,mode) {
  const national=scope==='national';
  const format=(national?data?.nationalFormats:data?.formats)?.[mode];
  const report=usageForFormat((national?data?.nationalUsage:data?.usage)?.[mode],format);
  return {format,report};
}

export function validUsage(report) {
  return Boolean(report?.format && report.month && report.data && Object.keys(report.data).length);
}

function newerUsage(candidate, current) {
  if (candidate.month!==current.month) return candidate.month>current.month;
  const version=(candidate.speedDistribution || 0)-(current.speedDistribution || 0);
  if (version) return version>0;
  if (Boolean(candidate.stale)!==Boolean(current.stale)) return !candidate.stale;
  return (candidate.updated || 0)>(current.updated || 0);
}

export function mergeSavedUsage(snapshot, alternate) {
  if (!alternate) return;
  for (const [formats,reports] of sources) {
    for (const [mode,candidate] of Object.entries(alternate[reports] || {})) {
      if (!validUsage(candidate)) continue;
      const format=snapshot[formats]?.[mode];
      const current=snapshot[reports]?.[mode];
      const candidateMatches=Boolean(usageForFormat(candidate,format));
      const currentMatches=validUsage(current) && Boolean(usageForFormat(current,format));
      if (!validUsage(current) || (candidateMatches===currentMatches?newerUsage(candidate,current):candidateMatches)) {
        (snapshot[reports] ||= {})[mode]=candidate;
      }
    }
  }
}
