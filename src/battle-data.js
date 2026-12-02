import {investmentLimits,validInvestment} from './investment.js';

export const statsSources = {showdown:'Showdown',champions:'冠军实机'};
export const modes = {doubles:'双打',singles:'单打'};
export const statsId = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g,'');
const axes=['hp','atk','def','spa','spd','spe'];
const pointFields=['hp_points','attack_points','defense_points','sp_atk_points','sp_def_points','speed_points'];
const apiMode = mode => mode==='singles'?'Singles':'Doubles';
const categories={move:'moveRates',held_item:'itemRates',ability:'abilityRates',teammate:'teammateRates'};

function rowRate(row) {
  const value=row.percentage_value;
  if (Number.isFinite(value) && value>=0 && value<=100) return value;
  const match=String(row.percentage ?? '').trim().match(/^(\d+(?:\.\d+)?)%$/);
  return match && Number(match[1])<=100?Number(match[1]):null;
}

export function normalizeChampionRows(rows, natures, limits=investmentLimits(null,'champions')) {
  const report={moveRates:{},itemRates:{},abilityRates:{},teammateRates:{},natureRates:{},spreads:[]};
  for (const row of [...rows].sort((a,b)=>a.rank-b.rank)) {
    const rate=rowRate(row);
    const id=statsId(row.name);
    const field=categories[row.category];
    if (field && id && id!=='other') {
      const key=field==='itemRates' && ['nothing','none','noitem'].includes(id)?'':id;
      report[field][key]=rate;
    } else if (rate!==null && row.category==='stat_alignment' && natures[id]) {
      report.natureRates[natures[id].name]=rate;
    } else if (rate!==null && row.category==='stat_points') {
      const values=pointFields.map(key=>row[key]);
      if (values.some(value=>String(value ?? '').trim()==='')) continue;
      const points=values.map(Number);
      if (validInvestment(points,limits)) report.spreads.push({points:Object.fromEntries(axes.map((axis,i)=>[axis,points[i]])),rate});
    }
  }
  report.spreads.sort((a,b)=>b.rate-a.rate);
  for (const field of ['moves','items','abilities']) {
    const rates=report[{moves:'moveRates',items:'itemRates',abilities:'abilityRates'}[field]];
    report[field]=Object.keys(rates).sort((a,b)=>(rates[b]??-1)-(rates[a]??-1));
  }
  return report;
}

export const defaultDexSpecies='gardevoir';
export const defaultCalcSpecies=['incineroar','rillaboom'];

export function championStatsSpecies(snapshot,id) {
  const mon=snapshot?.species[id];
  if (!mon?.mega) return id;
  return [mon.preMega,mon.base].find(value=>value && value!==id && snapshot.species[value]?.champions) || id;
}

export function championPresetIds(snapshot,mode,ranking,otherIds=[]) {
  const ranked=(ranking?.rankings || []).map(row=>row.id);
  return new Set([...ranked,...otherIds]
    .filter(Boolean).map(id=>championStatsSpecies(snapshot,id)).filter(id=>snapshot.species[id]?.champions && snapshot.species[id]?.legal?.[mode]));
}

export function sameChampionSeason(entry,ranking) {
  return Boolean(entry && ['season','regulation'].every(key=>!ranking?.[key] || ranking[key]===entry[key]));
}

export function sameChampionReport(entry,ranking) {
  return sameChampionSeason(entry,ranking) &&
    (!ranking?.dataVersion || ranking.dataVersion===entry.dataVersion) &&
    (!ranking?.generatedAt || ranking.generatedAt===entry.rankingGeneratedAt);
}

export async function championCacheEntry(request,mode,id,snapshot,ranking) {
  const {season,regulation,dataVersion}=ranking || {};
  const data=await championDetails(request,mode,id,snapshot.natures,investmentLimits(snapshot,'champions'),ranking);
  return {data,updated:Date.now(),season,regulation,dataVersion,rankingGeneratedAt:ranking?.generatedAt || null};
}

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const isNotFoundError=error=>error?.status===404 || /\b404\b/.test(String(error?.message || ''));
const isRateLimitError=error=>error?.status===429 || /\b429\b/.test(String(error?.message || ''));

export async function syncChampionDetails({request,mode,snapshot,ranking,cache,ids,force=false,concurrency=4,onProgress,onCheckpoint}) {
  const list=[...new Set(ids)].filter(id=>force || !sameChampionReport(cache.details?.[id],ranking));
  const total=list.length;
  const notFound=[];
  const failed=[];
  if (!total) return {total:0,fetched:0,skipped:ids.length,notFound,failed};
  let cursor=0, done=0, fetched=0;
  const workers=Array.from({length:Math.min(concurrency,total)},async()=>{
    while (cursor<total) {
      const id=list[cursor++];
      let saved=false;
      for (let attempt=0;attempt<3;attempt++) {
        try {
          const entry=await championCacheEntry(request,mode,id,snapshot,ranking);
          if (!sameChampionReport(entry,cache.ranking)) {saved=true;break;}
          cache.details[id]=entry;
          fetched++;
          saved=true;
          if (fetched%30===0) await onCheckpoint?.(cache);
          break;
        } catch (error) {
          if (isNotFoundError(error)) {notFound.push(id);saved=true;break;}
          if (attempt<2) await pause((isRateLimitError(error)?1200:500)*(attempt+1));
        }
      }
      if (!saved) failed.push(id);
      done++;
      onProgress?.({done,total,fetched,id});
    }
  });
  await Promise.all(workers);
  return {total,fetched,skipped:Math.max(0,ids.length-total),notFound,failed};
}

export function mergeChampionCache(cache,stored) {
  if (Array.isArray(stored?.ranking?.rankings)) {
    const newest=stored.ranking;
    const current=cache.ranking;
    const order=(newest.generatedAt || newest.updated)-(current?.generatedAt || current?.updated);
    const sameVersion=current && ['generatedAt','season','regulation','dataVersion'].every(key=>current[key]===newest[key]);
    const sameRanking=sameVersion && JSON.stringify(current.rankings)===JSON.stringify(newest.rankings);
    if (!current || !sameRanking && (order>0 || order===0 && newest.updated>current.updated)) cache.ranking=newest;
  }
  const score=value=>sameChampionReport(value,cache.ranking)?2:sameChampionSeason(value,cache.ranking)?1:0;
  for (const [id,entry] of Object.entries(stored?.details || {})) {
    if (!entry?.data) continue;
    const cached=cache.details[id];
    const order=score(entry)-score(cached) || entry.updated-(cached?.updated || 0);
    if (!cached || order>0) cache.details[id]=entry;
  }
}

export async function championRankings(request,mode) {
  const payload=await request(`/upstream/battle-data/rankings/${apiMode(mode)}`);
  if (!Array.isArray(payload.rankings) || payload.format && payload.format!==apiMode(mode)) throw new Error('冠军榜单格式有误');
  const rankings=payload.rankings.map(({showdownId,position,name})=>({id:statsId(showdownId),rank:Number(position),name}))
    .filter(row=>row.id && Number.isInteger(row.rank) && row.rank>0).sort((a,b)=>a.rank-b.rank);
  if (!rankings.length) throw new Error('冠军榜单为空');
  const regulation=String(payload.regulation ?? '').trim() || null;
  return {season:String(payload.season || 'Current'),regulation,rankings,updated:Date.now(),
    generatedAt:Date.parse(payload.generatedAt) || null,dataVersion:payload.dataVersion?String(payload.dataVersion):null};
}

export async function championDetails(request,mode,id,natures,limits,ranking) {
  const payload=await request(`/upstream/battle-data/battle/${apiMode(mode)}/${id}`);
  if (!Array.isArray(payload.rows) || !payload.rows.length || statsId(payload.showdownId || payload.pokemon)!==id ||
    payload.format && payload.format!==apiMode(mode)) throw new Error('冠军个体统计格式有误');
  if (['season','regulation','dataVersion'].some(key=>payload[key] && ranking?.[key] && String(payload[key]).trim()!==ranking[key])) {
    throw new Error('冠军个体统计版本与榜单不一致');
  }
  return {...normalizeChampionRows(payload.rows,natures,limits),generatedAt:Date.parse(payload.generatedAt) || null};
}
