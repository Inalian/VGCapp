import {championStatsSpecies} from './battle-data.js';
import {statPointsToEVs,validInvestment} from './investment.js';

const axes = ['hp','atk','def','spa','spd','spe'];

export function championRecommendationSpecies(snapshot, mode, id) {
  const sources = snapshot.battleForms?.champions?.[id];
  const species = championStatsSpecies(snapshot, sources?.length===1?sources[0]:id);
  if (snapshot.species[species]?.legal[mode]) return species;
}

export function createChampionRecommendations({snapshot, read, load}) {
  const species = (mode,id) => championRecommendationSpecies(snapshot(),mode,id);
  return {
    species,
    read(mode,id) {
      const key = species(mode,id);
      return key ? read(mode,key)?.data : undefined;
    },
    ensure(mode,id) {
      const key = species(mode,id);
      if (key && !read(mode,key)) return load(mode,key);
    },
  };
}

function gen9Spread(spread, limits) {
  const points = Object.fromEntries(axes.map(axis => [axis,Math.min(limits.perStat,statPointsToEVs(spread.points[axis]))]));
  let excess = Object.values(points).reduce((sum,value)=>sum+value,0) - Math.floor(limits.total/4)*4;
  for (const axis of [...axes].sort((a,b)=>points[a]-points[b])) {
    if (excess <= 0) break;
    const reduction = Math.min(points[axis],excess);
    points[axis] -= reduction;
    excess -= reduction;
  }
  return {...spread,points};
}

export function pokemonPresets(stats, {limits, visibleRate, sortedRates, convertChampion = false}) {
  const usable = preset => visibleRate(preset.rate) && validInvestment(axes.map(axis=>preset.points?.[axis]),limits);
  const spreads = stats?.spreads || [];
  return {
    natures:sortedRates(stats?.natureRates).slice(0,3),
    spreads:(convertChampion?spreads.map(spread=>gen9Spread(spread,limits)):spreads).filter(usable).slice(0,3),
    joint:(stats?.presets || []).filter(usable),
  };
}

export function hasPokemonPresets(preset) {
  return Boolean(preset && (preset.natures?.length || preset.spreads?.length || preset.joint?.length));
}

export function matchesPokemonPreset(nature, points, preset) {
  return Boolean(preset && (!preset.nature || nature===preset.nature) && axes.every(axis=>points[axis]===preset.points[axis]));
}

export function renderPokemonRecommendations({slot, source, preset, nature, points, pointLabel, natureLabel, pointsGrid, showRate, loading}) {
  const {natures,spreads,joint} = preset;
  const button = (kind,index,picked,content) => `<button type="button" data-preset-kind="${kind}" data-preset="${index}" data-side="${slot}" aria-pressed="${picked}">${content}</button>`;
  const spreadRow = row => pointsGrid(row.points)+showRate(row.rate);
  const selected = row => matchesPokemonPreset(nature,points,row);
  if (source==='champions' && (natures.length || spreads.length)) {
    return `<div class="split-presets" aria-label="性格与${pointLabel}">${Array.from({length:Math.max(natures.length,spreads.length)},(_,index)=>{
      const alignment=natures[index], spread=spreads[index];
      const alignmentButton=alignment?button('nature',index,nature===alignment[0],`<b>${natureLabel(alignment[0])}</b>${showRate(alignment[1])}`):'<span></span>';
      const spreadButton=spread?button('points',index,selected(spread),spreadRow(spread)):'<span></span>';
      return alignmentButton+spreadButton;
    }).join('')}</div>`;
  }
  if (joint.length) return joint.map((row,index)=>button('joint',index,selected(row),`<b>${natureLabel(row.nature)}</b>${spreadRow(row)}`)).join('');
  return loading?'<p class="subtle" role="status">正在获取实机推荐配置…</p>':'';
}
