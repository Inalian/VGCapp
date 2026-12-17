import {investmentLimits} from './investment.js';

export const speedTiers={
  max:{label:'极速',percent:110,natureLabel:'性格加速'},
  neutral:{label:'满速',percent:100,natureLabel:'性格不变'},
  uninvested:{label:'无修',points:0,percent:100,natureLabel:'性格不变'},
  min:{label:'零速',points:0,percent:90,natureLabel:'性格减速'},
  usage:{label:'常用'},
};

export const defaultSpeedRanges={max:[90,null],neutral:[71,89],uninvested:[40,70],min:[1,39]};
export const standardTiers=Object.keys(defaultSpeedRanges);
export const defaultSpeedUsage={showdown:20,champions:40};

export function validSpeedRange(range) {
  if (!Array.isArray(range) || range.length!==2) return false;
  const [min,max]=range;
  return Number.isSafeInteger(min) && min>=1 && (max===null || Number.isSafeInteger(max) && max>=min);
}

export const validSpeedRanges=ranges=>standardTiers.every(key=>validSpeedRange(ranges?.[key]));

export function speedTierPresets(data) {
  const points=investmentLimits(data,'champions').perStat;
  return {...speedTiers,max:{...speedTiers.max,points},neutral:{...speedTiers.neutral,points}};
}

export function speedEntries(presets,tiers,base,ranges,spreads,minUsage) {
  const entries=standardTiers.filter(key=>{
    if (!ranges) return tiers.has(key);
    const [min,max]=ranges[key];
    return base>=min && (max===null || base<=max);
  }).map(key=>presets[key]);
  if (!tiers.has('usage')) return entries;
  for (const spread of spreads) {
    if (!(spread.rate>0 && spread.rate>=minUsage)) continue;
    const matches=tier=>tier.points===spread.points && tier.percent===spread.percent;
    const standard=standardTiers.find(key=>matches(presets[key]));
    const config=standard?{...presets[standard],...spread}:{
      ...spread,label:speedTiers.usage.label,
      natureLabel:({110:'性格加速',100:'性格不变',90:'性格减速'})[spread.percent],
    };
    const index=entries.findIndex(matches);
    if (index<0) entries.push(config);
    else entries[index]=config;
  }
  return entries;
}

export const speedSignature=row=>JSON.stringify([row.base,row.config.points,row.config.percent,row.stage,row.factors.map(([kind,name,ratio])=>[kind,kind==='item'?ratio:name])]);

export function groupSpeedItemsByMultiplier(items) {
  const groups=new Map();
  for (const entry of items || []) {
    const [,option]=entry;
    const mult=Number.isFinite(option?.multiplier)?Number(option.multiplier.toFixed(4)):1;
    if (!groups.has(mult)) groups.set(mult,[]);
    groups.get(mult).push(entry);
  }
  return [...groups.entries()]
    .sort((a,b)=>b[0]-a[0])
    .map(([multiplier,entries])=>({
      key:`item:multiplier:${multiplier}`,
      multiplier,
      label:`${multiplier}×`,
      items:entries,
    }));
}
