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

export function championPresetIds(snapshot,mode,ranking,otherIds=[defaultDexSpecies]) {
  const ranked=ranking.rankings.slice(0,12).map(row=>row.id);
  return new Set([...defaultCalcSpecies,...otherIds,...ranked]
    .filter(Boolean).map(id=>championStatsSpecies(snapshot,id)).filter(id=>snapshot.species[id]?.legal[mode]));
}

export async function championCacheEntry(request,mode,id,snapshot,ranking) {
  const {season,regulation,dataVersion}=ranking || {};
  const data=await championDetails(request,mode,id,snapshot.natures,investmentLimits(snapshot,'champions'));
  return {data,updated:Date.now(),season,regulation,dataVersion};
}

export function mergeChampionCache(cache,stored) {
  if (Array.isArray(stored?.ranking?.rankings)) {
    const stamp=ranking=>ranking.generatedAt || ranking.updated;
    if (!cache.ranking || stamp(stored.ranking)>stamp(cache.ranking)) cache.ranking=stored.ranking;
  }
  for (const [id,entry] of Object.entries(stored?.details || {})) {
    if (entry?.data && entry.updated>(cache.details[id]?.updated || 0)) cache.details[id]=entry;
  }
}

export async function championRankings(request,mode) {
  const payload=await request(`/upstream/battle-data/rankings/${apiMode(mode)}`);
  if (!Array.isArray(payload.rankings)) throw new Error('冠军榜单格式有误');
  const rankings=payload.rankings.map(({showdownId,position,name})=>({id:statsId(showdownId),rank:Number(position),name}))
    .filter(row=>row.id && Number.isInteger(row.rank) && row.rank>0).sort((a,b)=>a.rank-b.rank);
  if (!rankings.length) throw new Error('冠军榜单为空');
  const rule=String(payload.regulation || '').match(/\bM[-‑– ]([A-Z])\b/i);
  const regulation=rule?`M-${rule[1].toUpperCase()}`:null;
  return {season:String(payload.season || 'Current'),regulation,rankings,updated:Date.now(),
    generatedAt:Date.parse(payload.generatedAt) || null,dataVersion:payload.dataVersion?String(payload.dataVersion):null};
}

export async function championDetails(request,mode,id,natures,limits) {
  const payload=await request(`/upstream/battle-data/battle/${apiMode(mode)}/${id}`);
  if (!Array.isArray(payload.rows) || statsId(payload.showdownId || payload.pokemon)!==id) throw new Error('冠军个体统计格式有误');
  return {...normalizeChampionRows(payload.rows,natures,limits),generatedAt:Date.parse(payload.generatedAt) || null};
}
