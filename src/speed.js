import {duplicateSpeciesMap} from './battle-forms.js';
import {engine,generationFor} from './engine.js';
import {scopedSpecies,statPointsToEVs} from './investment.js';
import {defaultSpeedRanges,defaultSpeedUsage,groupSpeedItemsByMultiplier,speedEntries,speedSignature,speedTierPresets,speedTiers} from './speed-config.js';
import {championStatsSpecies} from './battle-data.js';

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
    {category:'item',id,label:entry.name,multiplier:entry.multiplier},
  ]);
  return {
    ability:{label:'特性'},
    ...(catalog?.field?.tailwind?{tailwind:{category:'field',id:'tailwind',label:catalog.field.tailwind.name}}:{}),
    ...(catalog?.status?.par?{paralysis:{category:'status',id:'par',label:catalog.status.par.name}}:{}),
    ...Object.fromEntries(items),
  };
}

const speedInvestment=(gen,points)=>gen.num?statPointsToEVs(points):points;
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
  const baseSpeed=engine.api.Stats.calcStat(pokemon.gen,'spe',base,31,speedInvestment(pokemon.gen,config.points),pokemon.level,'Serious');
  return {config,base,baseSpeed,stage,raw,modified:getModifiedStat(raw,stage,pokemon.gen),factors,value};
}

const catalogCache=new WeakMap();
export function speedEffectCatalog(data,national=false) {
  const scope=national?'national':'champions';
  const cached=catalogCache.get(data);
  if (cached?.engine===engine && cached[scope]) return cached[scope];
  const {Pokemon,Field}=engine.api;
  const gen=generationFor(scope), controls=engine.controls[gen.num];
  const catalog={ability:{},item:{},field:{},status:{}};
  const neutral=new Pokemon(gen,'Pikachu',{level:50});
  neutral.rawStats.spe=128;
  const normal=new Field();
  const speed=battleSpeed(neutral,normal);
  const {Field:fieldInputs,Pokemon:pokemonInputs}=controls.inputs;
  const candidates=[{}, {abilityOn:true},
    ...(pokemonInputs.status?.values || []).filter(status=>status!=='par').map(status=>({status})),
    ...fieldInputs.weather.values.map(weather=>({weather})),
    ...fieldInputs.terrain.values.map(terrain=>({terrain}))];
  function measure(category,id,name,changes,field=normal,subject=neutral,species) {
    const baseSpeed=subject===neutral?speed:battleSpeed(subject,normal);
    const result=battleSpeed(withChanges(subject,changes),field);
    if (result===baseSpeed) return false;
    catalog[category][id]={name,multiplier:result/baseSpeed,category,changes,...(species?{species}:{})};
    return true;
  }
  for (const ability of controls.speedAbilities) {
    const id=idOf(ability);
    const entry=data[scope].abilities[id];
    if (!entry || !gen.abilities.get(id) || (!national && !entry.available)) continue;
    const boostedStat=controls.boostedStat.includes(ability)?'spe':undefined;
    for (const {weather,terrain,...candidate} of [...candidates,...(boostedStat?[{boostedStat}]:[])]) {
      const scenario={ability,...candidate};
      if (measure('ability',id,entry.zh || entry.name,scenario,new Field({weather,terrain}))) {
        catalog.ability[id].changes={...scenario,weather,terrain};
        break;
      }
    }
  }
  const itemSubjects=(controls.speedItemSpecies || []).flatMap(species=>{
    if (!gen.species.get(idOf(species))) return [];
    const mon=new Pokemon(gen,species,{level:50});
    mon.rawStats.spe=128;
    return [[species,mon]];
  });
  for (const item of controls.speedItems) {
    const id=idOf(item);
    const entry=data[scope].items[id];
    if (!entry || (!national && !entry.available) || !gen.items.get(id)) continue;
    const label=entry.zh || entry.name;
    if (!measure('item',id,label,{item})) {
      for (const [species,subject] of itemSubjects) {
        if (measure('item',id,label,{item},normal,subject,species)) break;
      }
    }
  }
  const tailwind=data[scope].moves.tailwind;
  if (tailwind?.available && controls.inputs.Side.isTailwind) measure('field','tailwind',tailwind.zh || tailwind.name,{},
    new Field({attackerSide:{isTailwind:true}}));
  if (pokemonInputs.status?.values.includes('par')) measure('status','par',speedModifiers.paralysis.label,{status:'par'});
  catalogCache.set(data,{...(cached?.engine===engine?cached:{}),engine,[scope]:catalog});
  return catalog;
}

function speedScenarios(entry, catalog, modifiers, selectedItems) {
  const {Field}=engine.api;
  const items=entry.mega || entry.requiredItems.length
    ? [undefined]
    : selectedItems.filter(row=>!row?.species || row.species===entry.name).map(row=>row?.item);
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

export function speedGroups(data, {scope, topOnly, stats, tiers, adaptive=false, ranges=defaultSpeedRanges, modifiers, stages, selected=new Set(), onlyAdded=false, top=50, minUsage=defaultSpeedUsage[stats.source]}) {
  const {Pokemon,Stats}=engine.api;
  const gen=generationFor(scope);
  const national=scope==='national';
  const catalog=speedEffectCatalog(data,national);
  const selectedItems=[undefined];
  const items=Object.entries(speedModifierOptions(catalog)).filter(([,option])=>option.category==='item');
  for (const group of groupSpeedItemsByMultiplier(items)) {
    if (!modifiers.has(group.key)) continue;
    for (const [,option] of group.items) {
      const itemEntry=catalog.item[option.id];
      selectedItems.push({item:itemEntry.changes.item,species:itemEntry.species});
    }
  }
  const presets=speedTierPresets(data);
  const {ranks,rows,source}=stats;
  const representatives=duplicateSpeciesMap(data,national?'national':'champions');
  const groups = new Map();
  for (const id of Object.keys(data.species)) {
    const entry=scopedSpecies(data,id,scope);
    const added=selected.has(id);
    if ((!national && !entry.champions) || !added && (representatives.get(id)!==id || onlyAdded || !scope)) continue;
    const statsId=source==='champions'?championStatsSpecies(data,id):id;
    const rank=ranks.get(id) ?? ranks.get(statsId);
    if (!added && topOnly && ranks.size && (!(rank<=top) || (!national && !entry.legal[stats.mode]))) continue;
    const rowStats=rows[statsId];
    const spreads=rowStats?.speedSpreads || (rowStats?.presets || []).map(p=>({
      points:p.points.spe,percent:speedNaturePercent(gen,p.nature),rate:p.rate,nature:p.nature,
    }));
    const entries=speedEntries(presets,tiers,entry.baseStats.spe,adaptive?ranges:null,spreads,minUsage);
    if (!entries.length && added && !adaptive) entries.push(speedTiers.uninvested);
    if (!entries.length) continue;
    const subject = new Pokemon(gen,entry.name,{level:50,overrides:{name:entry.name,types:entry.types,baseStats:entry.baseStats,weightkg:entry.weightkg}});
    const computed = entries.map(config=>({config,raw:Stats.calcStat(gen,'spe',entry.baseStats.spe,31,speedInvestment(gen,config.points),50,natureByPercent[config.percent])}));
    for (const {field,...scenario} of speedScenarios(entry,catalog,modifiers,selectedItems)) {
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
