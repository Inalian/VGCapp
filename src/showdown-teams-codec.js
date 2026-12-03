import {statsId} from './battle-data.js';
import bundledDefaults from './showdown-teams-defaults.json' with {type:'json'};

const statAxes = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const statShortNames = {hp:'HP', atk:'Atk', def:'Def', spa:'SpA', spd:'SpD', spe:'Spe'};
const statAliases = {
  hitpoints:'hp',
  attack:'atk',
  defense:'def',
  specialattack:'spa', spatk:'spa', spattack:'spa', specialatk:'spa', special:'spa', spc:'spa',
  specialdefense:'spd', spdef:'spd', spdefense:'spd', specialdef:'spd',
  speed:'spe',
};

const toID = value => statsId(value);
const dexCache = new WeakMap();
const compiledFactories = new Map();
const teamsCache = new WeakMap();
const fallbackTarget = {};

function compileFactory(code) {
  let factory = compiledFactories.get(code);
  if (!factory) {
    factory = new Function('Dex', 'toID', `'use strict';\n${code}\nreturn Teams;`);
    compiledFactories.set(code, factory);
  }
  return factory;
}

function buildLookup(table, mapRow = row => ({exists:true, name:row.name})) {
  const byZh = new Map();
  for (const row of Object.values(table || {})) {
    if (row?.zh && !byZh.has(row.zh)) byZh.set(row.zh, row);
  }
  return {
    get(query) {
      const raw = String(query ?? '').trim();
      if (!raw) return {exists:false, name:'', abilities:{}};
      const id = toID(raw);
      const hit = table?.[id] || byZh.get(raw);
      return hit?.name ? mapRow(hit) : {exists:false, name:raw, abilities:{}};
    },
  };
}

export function createShowdownDex(snapshot) {
  if (snapshot && dexCache.has(snapshot)) return dexCache.get(snapshot);
  const items = snapshot ? {...snapshot.national?.items, ...snapshot.champions?.items} : {};
  const abilities = snapshot ? {...snapshot.national?.abilities, ...snapshot.champions?.abilities} : {};
  const moves = snapshot ? {...snapshot.national?.moves, ...snapshot.champions?.moves} : {};
  const abilityName = id => abilities[id]?.name || id || '';
  const species = buildLookup(snapshot?.species || {}, entry => ({
    exists:true,
    name:entry.name,
    abilities:{
      0:abilityName(entry.abilities?.[0]),
      1:entry.abilities?.[1] ? abilityName(entry.abilities[1]) : undefined,
      H:entry.abilities?.length > 1 ? abilityName(entry.abilities.at(-1)) : undefined,
    },
  }));
  const dex = {
    species,
    items:buildLookup(items),
    abilities:buildLookup(abilities),
    moves:buildLookup(moves),
    natures:buildLookup(snapshot?.natures || {}),
    getName:value => String(value ?? '').trim(),
    types:{isName:() => false, get:() => ({HPivs:{}})},
    stats:{
      ids:() => statAxes,
      shortNames:statShortNames,
      getID(name) {
        if (name === 'Spd') return 'spe';
        const key = toID(name);
        return statAliases[key] || (statAxes.includes(key) ? key : null);
      },
    },
  };
  if (snapshot) dexCache.set(snapshot, dex);
  return dex;
}

export function instantiateShowdownTeams(code, snapshot) {
  const teams = compileFactory(code)(createShowdownDex(snapshot), toID);
  if (!teams || typeof teams.import !== 'function' || typeof teams.export !== 'function' || typeof teams.unpack !== 'function') {
    throw new Error('Showdown 队伍模块接口不兼容');
  }
  return teams;
}

export function getShowdownTeams(snapshot) {
  const code = snapshot?.teamsCode || bundledDefaults.code;
  const cacheKey = snapshot || fallbackTarget;
  const cached = teamsCache.get(cacheKey);
  if (cached?.code === code) return cached.teams;
  const teams = instantiateShowdownTeams(code, snapshot);
  teamsCache.set(cacheKey, {code, teams});
  return teams;
}
