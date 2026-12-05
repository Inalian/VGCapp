import {duplicateSpeciesMap} from './battle-forms.js';
import {engine} from './engine.js';
import {investmentLimits} from './investment.js';
import {usageForFormat} from './usage-cache.js';

export const speedTiers = {
  max:{label:'极速',percent:110,natureLabel:'性格加速'}, neutral:{label:'满速',percent:100,natureLabel:'性格不变'},
  uninvested:{label:'无修',points:0,percent:100,natureLabel:'性格不变'}, min:{label:'零速',points:0,percent:90,natureLabel:'性格减速'},
  usage:{label:'常用'},
};

export function speedTierPresets(data) {
  const points=investmentLimits(data,'champions').perStat;
  return {...speedTiers,max:{...speedTiers.max,points},neutral:{...speedTiers.neutral,points}};
}

export const speedModifiers = {
  ability:{label:'特性'},
  tailwind:{category:'field',id:'tailwind'},
  paralysis:{category:'status',id:'par',label:'麻痹'},
  scarf:{category:'item',id:'choicescarf'},
  iron:{category:'item',id:'ironball'},
};

const itemModifierKeys = {choicescarf:'scarf',ironball:'iron'};
export function speedModifierOptions(catalog) {
  const items = Object.entries(catalog?.item || {}).map(([id,entry])=>[
    itemModifierKeys[id] || `item:${id}`,
    {category:'item',id,label:entry.name},
  ]);
  return {
    ability:{label:'特性'},
    ...(catalog?.field?.tailwind?{tailwind:{category:'field',id:'tailwind',label:catalog.field.tailwind.name}}:{}),
    ...(catalog?.status?.par?{paralysis:{category:'status',id:'par',label:catalog.status.par.name}}:{}),
    ...Object.fromEntries(items),
  };
}

const natureByPercent = {90:'Brave',100:'Serious',110:'Timid'};
const idOf=name=>name.toLowerCase().replace(/[^a-z0-9]/g,'');

const withChanges=(pokemon,changes)=>Object.assign(Object.create(pokemon),changes);

export function speedNaturePercent(gen, nature) {
  const row=nature?gen.natures.get(idOf(nature)):null;
  if (!row || row.plus===row.minus) return 100;
  return row.plus==='spe'?110:row.minus==='spe'?90:100;
}

export function battleSpeed(pokemon,field,side=field.attackerSide) {
  const active=withChanges(pokemon,{});
  engine.speed.checkItem(active,field.isMagicRoom);
  return engine.speed.getFinalSpeed(pokemon.gen,active,field,side);
}

export function speedConfiguration(pokemon,field,config,base) {
  const {checkItem,getFinalSpeed,getModifiedStat,getQPBoostedStat,isQPActive}=engine.speed;
  const stage=pokemon.boosts.spe || 0;
  const value=battleSpeed(pokemon,field);
  // Compare at an exact common speed so rounding a real stat cannot hide a modifier.
  const active=withChanges(pokemon,{});
  checkItem(active,field.isMagicRoom);
  const probe=withChanges(active,{
    rawStats:{...pokemon.rawStats,spe:128},boosts:{...pokemon.boosts,spe:0},
    boostedStat:isQPActive(active,field)?getQPBoostedStat(active,pokemon.gen):undefined,
  });
  const unpenalized=probe.status==='par'?withChanges(probe,{status:'brn'}):probe;
  const side=field.attackerSide;
  const measure=(subject,conditions=side)=>getFinalSpeed(pokemon.gen,subject,field,conditions);
  const reference=measure(unpenalized);
  const factors=[];
  const record=(kind,label,applied,baseline)=>{
    if (label && applied!==baseline && baseline) factors.push([kind,label,applied/baseline]);
  };
  if (side.isTailwind) record('field','顺风',reference,measure(unpenalized,{...side,isTailwind:false}));
  if (unpenalized.ability || unpenalized.item) {
    const noItem=withChanges(unpenalized,{item:undefined});
    const withoutItem=measure(noItem);
    if (unpenalized.ability) record('ability',unpenalized.ability,withoutItem,
      measure(withChanges(noItem,{ability:undefined,abilityOn:false,boostedStat:undefined})));
    if (unpenalized.item) record('item',unpenalized.item,reference,withoutItem);
  }
  if (probe.status==='par') record('status','麻痹',measure(probe),reference);
  const raw=pokemon.rawStats.spe;
  const baseSpeed=engine.api.Stats.calcStat(pokemon.gen,'spe',base,31,config.points,pokemon.level,'Serious');
  return {config,base,baseSpeed,stage,raw,modified:getModifiedStat(raw,stage,pokemon.gen),factors,value};
}

export const speedSignature=row=>JSON.stringify([row.base,row.config.points,row.config.percent,row.stage,row.factors.map(([kind,name])=>[kind,name])]);

const catalogCache=new WeakMap();
export function speedEffectCatalog(data) {
  const cached=catalogCache.get(data);
  if (cached?.engine===engine) return cached.catalog;
  const {Generations,Pokemon,Field}=engine.api;
  const champions=Generations.get(0), controls=engine.controls[0];
  const catalog={ability:{},item:{},field:{},status:{}};
  const neutral=new Pokemon(champions,'Pikachu',{level:50});
  neutral.rawStats.spe=128;
  const normal=new Field();
  const speed=battleSpeed(neutral,normal);
  const {Field:fieldInputs,Pokemon:pokemonInputs}=controls.inputs;
  const candidates=[{}, {abilityOn:true},
    ...(pokemonInputs.status?.values || []).filter(status=>status!=='par').map(status=>({status})),
    ...fieldInputs.weather.values.map(weather=>({weather})),
    ...fieldInputs.terrain.values.map(terrain=>({terrain}))];
  function measure(category,id,name,changes,field=normal) {
    const result=battleSpeed(withChanges(neutral,changes),field);
    if (result===speed) return false;
    catalog[category][id]={name,multiplier:result/speed,category,changes};
    return true;
  }
  for (const ability of controls.speedAbilities) {
    const id=idOf(ability);
    const entry=data.champions.abilities[id];
    if (!entry?.available) continue;
    const boostedStat=controls.boostedStat.includes(ability)?'spe':undefined;
    for (const {weather,terrain,...candidate} of [...candidates,...(boostedStat?[{boostedStat}]:[])]) {
      const scenario={ability,...candidate};
      if (measure('ability',id,entry.zh || entry.name,scenario,new Field({weather,terrain}))) {
        catalog.ability[id].changes={...scenario,weather,terrain};
        break;
      }
    }
  }
  for (const item of controls.speedItems) {
    const id=idOf(item);
    const entry=data.champions.items[id];
    if (entry?.available && champions.items.get(id)) measure('item',id,entry.zh || entry.name,{item});
  }
  const tailwind=data.champions.moves.tailwind;
  if (tailwind?.available && controls.inputs.Side.isTailwind) measure('field','tailwind',tailwind.zh || tailwind.name,{},
    new Field({attackerSide:{isTailwind:true}}));
  if (pokemonInputs.status?.values.includes('par')) measure('status','par',speedModifiers.paralysis.label,{status:'par'});
  catalogCache.set(data,{engine,catalog});
  return catalog;
}

function speedScenarios(entry, catalog, modifiers) {
  const {Field}=engine.api;
  const items=[undefined];
  if (!entry.mega && !entry.requiredItems.length) for (const [key,{id,category}] of Object.entries(speedModifierOptions(catalog))) {
    const item=category==='item' && catalog.item[id];
    if (item && modifiers.has(key)) items.push(item.changes.item);
  }
  const effects=modifiers.has('ability')?entry.abilities.flatMap(id=>catalog.ability[id]?[catalog.ability[id].changes]:[]):[];
  const result=[];
  for (const {weather,terrain,status,ability,abilityOn=false,boostedStat} of [{},...effects]) {
    for (const tailwind of catalog.field.tailwind && modifiers.has('tailwind')?[false,true]:[false]) {
      const field=new Field({weather,terrain,attackerSide:{isTailwind:tailwind}});
      for (const item of items) {
        for (const paralysis of catalog.status.par && modifiers.has('paralysis')?[false,true]:[false]) {
          result.push({field,item,status:paralysis?'par':status || '',ability,abilityOn,boostedStat});
        }
      }
    }
  }
  return result;
}

function commonSpeeds(stats, gen, minUsage, tiers) {
  const spreads=stats?.speedSpreads || (stats?.presets || []).map(p=>{
    return {points:p.points.spe,percent:speedNaturePercent(gen,p.nature),rate:p.rate,nature:p.nature};
  });
  return spreads.filter(spread=>spread.rate>0 && spread.rate>=minUsage).map(spread=>{
    const standard=Object.values(tiers).find(tier=>tier.points===spread.points && tier.percent===spread.percent);
    return {...spread,label:standard?.label || speedTiers.usage.label,
      natureLabel:standard?.natureLabel || ({110:'性格加速',100:'性格不变',90:'性格减速'})[spread.percent]};
  });
}

export function speedUsageReport(data, scope, preferredMode = 'doubles') {
  if (!data) return undefined;
  if (scope === 'doubles' || scope === 'singles') {
    return usageForFormat(data.usage?.[scope], data.formats?.[scope]);
  }
  return usageForFormat(data.usage?.[preferredMode], data.formats?.[preferredMode]) ||
    ['doubles', 'singles'].map(mode => usageForFormat(data.usage?.[mode], data.formats?.[mode])).find(Boolean);
}

export function speedGroups(data, {scope, mode, tiers, modifiers, stages, selected=new Set(), onlyAdded=false, top=50, minUsage=80}) {
  const {Generations,Pokemon,Stats}=engine.api;
  const champions=Generations.get(0);
  const catalog=speedEffectCatalog(data);
  const presets=speedTierPresets(data);
  const rankedMode = scope === 'all' ? mode : scope;
  const report = speedUsageReport(data, scope, mode);
  const ranked = Object.entries(report?.data || {}).filter(([,row])=>Number.isFinite(row.usage) && row.usage>0).sort((a,b)=>b[1].usage-a[1].usage);
  const ranks = new Map(ranked.map(([id],i)=>[id,i+1]));
  const representatives = duplicateSpeciesMap(data, 'champions');
  const groups = new Map();
  for (const [id,entry] of Object.entries(data.species)) {
    const added=selected.has(id);
    if (!added && (representatives.get(id) !== id || !entry.champions || onlyAdded || !scope)) continue;
    const rank=ranks.get(id);
    if (!added && scope!=='all' && (!entry.legal[rankedMode] || !(rank<=top))) continue;
    const entries = Object.entries(presets).filter(([key])=>key !== 'usage' && tiers.has(key)).map(([,tier])=>tier);
    if (tiers.has('usage')) {
      for (const common of commonSpeeds(report?.data[id],champions,minUsage,presets)) {
        const index=entries.findIndex(entry=>entry.points===common.points && entry.percent===common.percent);
        if (index<0) entries.push(common);
        else entries[index]={...entries[index],nature:common.nature,rate:common.rate};
      }
    }
    if (!entries.length && added) entries.push(speedTiers.uninvested);
    if (!entries.length) continue;
    const subject = new Pokemon(champions,entry.name,{level:50,overrides:{name:entry.name,types:entry.types,baseStats:entry.baseStats,weightkg:entry.weightkg}});
    const computed = entries.map(config=>({config,raw:Stats.calcStat(champions,'spe',entry.baseStats.spe,31,config.points,50,natureByPercent[config.percent])}));
    for (const {field,...scenario} of speedScenarios(entry,catalog,modifiers)) {
      Object.assign(subject,scenario);
      for (const stage of stages || [0]) for (const {config,raw} of computed) {
        subject.rawStats.spe=raw;
        subject.boosts.spe=stage;
        const detail=speedConfiguration(subject,field,config,entry.baseStats.spe);
        const {value}=detail;
        if (!groups.has(value)) groups.set(value,new Map());
        const row = groups.get(value);
        if (!row.has(id)) row.set(id,{id,entry,rank,configs:[]});
        const configs=row.get(id).configs;
        const signature=speedSignature(detail);
        if (!configs.some(item=>speedSignature(item)===signature)) configs.push(detail);
      }
    }
  }
  return [...groups.entries()].map(([value,forms])=>({value,forms:[...forms.values()].sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity) || (a.entry.zh||a.entry.name).localeCompare(b.entry.zh||b.entry.name,'zh-CN'))}));
}
