import {duplicateSpeciesMap} from './battle-forms.js';
import {engine} from './engine.js';
import {defaultSpeedRanges,defaultSpeedUsage,speedEntries,speedTierPresets,speedTiers} from './speed-config.js';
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
export function speedEffectCatalog(data,national=false) {
  const scope=national?'national':'champions';
  const cached=catalogCache.get(data);
  if (cached?.engine===engine && cached[scope]) return cached[scope];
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
    const entry=data[scope].abilities[id];
    if (!entry || (!national && !entry.available)) continue;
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
    const entry=data[scope].items[id];
    if (entry && (national || entry.available) && champions.items.get(id)) measure('item',id,entry.zh || entry.name,{item});
  }
  const tailwind=data.champions.moves.tailwind;
  if (tailwind?.available && controls.inputs.Side.isTailwind) measure('field','tailwind',tailwind.zh || tailwind.name,{},
    new Field({attackerSide:{isTailwind:true}}));
  if (pokemonInputs.status?.values.includes('par')) measure('status','par',speedModifiers.paralysis.label,{status:'par'});
  catalogCache.set(data,{...(cached?.engine===engine?cached:{}),engine,[scope]:catalog});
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

export function speedGroups(data, {scope, topOnly, stats, tiers, adaptive=false, ranges=defaultSpeedRanges, modifiers, stages, selected=new Set(), onlyAdded=false, top=50, minUsage=defaultSpeedUsage[stats.source]}) {
  const {Generations,Pokemon,Stats}=engine.api;
  const champions=Generations.get(0);
  const national=scope==='national';
  const catalog=speedEffectCatalog(data,national);
  const presets=speedTierPresets(data);
  const {ranks,rows,source}=stats;
  const representatives=duplicateSpeciesMap(data,national?'national':'champions');
  const groups = new Map();
  for (const [id,entry] of Object.entries(data.species)) {
    const added=selected.has(id);
    if (!added && (representatives.get(id)!==id || (!national && !entry.champions) || onlyAdded || !scope)) continue;
    const statsId=source==='champions'?championStatsSpecies(data,id):id;
    const rank=ranks.get(id) ?? ranks.get(statsId);
    if (!added && topOnly && ranks.size && (!(rank<=top) || (!national && !entry.legal[stats.mode]))) continue;
    const rowStats=rows[statsId];
    const spreads=rowStats?.speedSpreads || (rowStats?.presets || []).map(p=>({
      points:p.points.spe,percent:speedNaturePercent(champions,p.nature),rate:p.rate,nature:p.nature,
    }));
    const entries=speedEntries(presets,tiers,entry.baseStats.spe,adaptive?ranges:null,spreads,minUsage);
    if (!entries.length && added && !adaptive) entries.push(speedTiers.uninvested);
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
