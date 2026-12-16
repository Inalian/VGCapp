import {statsId} from './battle-data.js';
import {fullStatPoints,investmentAxes,investmentLimits,investmentValues,normalizeMember,pointsFromEVs,validInvestment} from './investment.js';
import {championConfiguration,moveSlotCount} from './pokemon-settings.js';
import {getShowdownTeams} from './showdown-teams-codec.js';

export const teamSize = 6;
export const teamNameLimit = 64;
export const teamAxes = investmentAxes;
export const dexResource = (snapshot,table,id) => snapshot?.champions?.[table]?.[id] || snapshot?.national?.[table]?.[id];
export const incompleteStatPointMembers = (snapshot,members) =>
  (members || []).filter(member=>member && !fullStatPoints(snapshot,member.points));
const zeros = () => Object.fromEntries(teamAxes.map(axis=>[axis,0]));

function numberedTeamName(base, existingNames = [], alwaysNumber = false) {
  const trimmed = String(base || '').trim().slice(0, teamNameLimit) || '队伍';
  const used = new Set(existingNames.map(name => String(name || '').trim()).filter(Boolean));
  if (!alwaysNumber && !used.has(trimmed)) return trimmed;
  let index = 2;
  while (true) {
    const suffix = ` (${index})`;
    const candidate = `${trimmed.slice(0, teamNameLimit - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
    index++;
  }
}

export function defaultTeamName(date = new Date(), existingNames = []) {
  const two = number => String(number).padStart(2,'0');
  return numberedTeamName(`队伍 ${date.getFullYear()}-${two(date.getMonth()+1)}-${two(date.getDate())}`, existingNames);
}

export function duplicateTeamName(sourceName, existingNames = []) {
  const stem = String(sourceName || '').trim().replace(/\s+\(\d+\)$/, '');
  return numberedTeamName(stem, existingNames, true);
}

export function sameTeamMembers(left,right) {
  const values=(stats,fallback)=>teamAxes.map(axis=>stats?.[axis] ?? fallback);
  const configuration=member=>[member.id,member.gender || '',member.ability || '',member.item || '',
    statsId(member.nature || 'Hardy'),member.level ?? 50,member.moves.filter(Boolean),values(member.points,0),
    statsId(member.teraType),member.extras || []];
  return JSON.stringify(left.filter(Boolean).map(configuration))===JSON.stringify(right.filter(Boolean).map(configuration));
}

export function teamMember(snapshot,id,fields={}) {
  const entry=snapshot.species[id];
  if (!entry) throw Error('图鉴中没有找到该宝可梦');
  return {id,ability:entry.abilities[0] || entry.national?.abilities[0] || '',item:entry.requiredItems[0] || '',
    nature:'Hardy',points:zeros(),...fields,level:50,
    moves:Array.from({length:moveSlotCount},(_,index)=>fields.moves?.[index] || '')};
}

export function startingTeamMember(snapshot,member,scope) {
  const start=member.id;
  let current=member;
  const visited=new Set();
  const forms=snapshot.battleForms || {};
  while (!visited.has(current.id)) {
    visited.add(current.id);
    const entry=snapshot.species[current.id];
    const sources=(scope?forms[scope]:entry.champions?forms.champions:forms.national)?.[current.id];
    if (!sources) return {member:current,from:current.id===start?undefined:start};
    const item=entry.requiredItems.includes(current.item)?current.item:entry.requiredItems[0] || current.item;
    const candidates=sources.filter(id=>snapshot.species[id] && !visited.has(id));
    const natural=candidates.filter(id=>{
      const source=snapshot.species[id];
      const moves=new Set([...source.pool,...(source.national?.pool || [])]);
      return (!source.requiredItems.length || source.requiredItems.includes(item)) && current.moves.every(move=>!move || moves.has(move));
    });
    const id=candidates.includes(current.formOrigin?.id)?current.formOrigin.id:
      candidates.length===1?candidates[0]:natural.length===1?natural[0]:null;
    if (!id) throw Error(`「${entry.zh || entry.name}」有多个可能的起始形态，请先在编辑器中选择起始形态。`);
    const source=snapshot.species[id];
    const abilities=new Set([...source.abilities,...(source.national?.abilities || [])]);
    current={...current,id,item,ability:abilities.has(current.ability)?current.ability:source.abilities[0] || source.national?.abilities[0] || ''};
    delete current.formOrigin;
  }
  throw Error('无法确定这只宝可梦的起始形态');
}

export function championTeam(snapshot,members) {
  const species=new Set(), items=new Set();
  return members.every(member=>{
    if (!member) return true;
    const entry=snapshot.species[member.id];
    const family=entry?.base || member.id;
    if (!entry || species.has(family) || member.item && items.has(member.item) ||
        (snapshot.battleForms?.champions?.[member.id] || snapshot.battleForms?.national?.[member.id]) ||
        member.teraType ||
        !validInvestment(investmentValues(member.points),investmentLimits(snapshot,'champions')) || !championConfiguration(snapshot,member)) return false;
    species.add(family);
    if (member.item) items.add(member.item);
    return true;
  });
}

export function teamScope(snapshot,team) {
  if (team.scope==='national' || team.members.some(m=>m && (m.evs || m.level && m.level!==50 ||
      Object.values(m.ivs || {}).some(iv=>iv!==31)))) return 'national';
  return championTeam(snapshot,team.members)?'champions':'national';
}

export function normalizeTeam(snapshot,team) {
  const scope=teamScope(snapshot,team);
  return {...team,scope,members:team.members.map(member=>member && normalizeMember(member))};
}

function nationalText(snapshot,text,sets,pointsBlocks) {
  const format=statsId(/^===\s*\[([^\]]+)\]/i.exec(text)?.[1] || '');
  if (format.includes('nationaldex') || /^gen\d+(?!\d|champions)/.test(format)) return true;
  const limits=investmentLimits(snapshot,'champions');
  // Showdown fills in level 100 even when the pasted text has no Level field.
  const explicitLevel=/^\s*Level:\s*(?!50\b)\d/im.test(text);
  return explicitLevel || sets.some((set,i)=>set.teraType ||
    Object.values(set.ivs || {}).some(iv=>iv!==31) ||
    !pointsBlocks[i] && !validInvestment(investmentValues(set.evs),limits));
}

function blockPointFlags(text) {
  const flags=[];
  let inBlock=false;
  for (const raw of text.split(/\r?\n/)) {
    const line=raw.trim();
    if (!line || line==='---') inBlock=false;
    else if (line.startsWith('===')) continue;
    else if (!inBlock) {inBlock=true;flags.push(/^SPs:/i.test(line));}
    else if (/^SPs:/i.test(line)) flags[flags.length-1]=true;
  }
  return flags;
}

export function parseShowdownTeam(snapshot,text) {
  return parseTeamText(snapshot,text).members;
}

export function parseTeamText(snapshot,text,forceNational=false) {
  const source=String(text || '').trim();
  const pointsBlocks=blockPointFlags(source);
  const normalized=source.replace(/^===[^\r\n]*===\s*/,'').replace(/^(\s*)SPs:/gmi,'$1EVs:');
  const sets=source?getShowdownTeams(snapshot).import(normalized):null;
  if (!sets?.length || sets.length>teamSize) throw Error('请粘贴包含 1–6 只宝可梦的 Showdown 配置。');
  const national=forceNational || nationalText(snapshot,source,sets,pointsBlocks);
  const lookup=(value,table,label)=>{
    const key=statsId(value);
    if (Object.hasOwn(table,key)) return key;
    const raw=String(value ?? '').trim();
    const localized=Object.keys(table).find(entry=>table[entry]?.zh===raw);
    if (localized) return localized;
    throw Error(`无法识别${label}：${value}`);
  };
  const dex=Object.fromEntries(['items','abilities','moves'].map(key=>[key,{...snapshot.national[key],...snapshot.champions[key]}]));
  const members=sets.map((set,index)=>{
    const id=lookup(set.species || set.name,snapshot.species,'宝可梦');
    const level=set.level ?? 50;
    if (!Number.isInteger(level) || level<1 || level>100) throw Error(`等级无效：${set.level}`);
    const member=teamMember(snapshot,id,{
      ...(set.gender?{gender:set.gender}:{}),
      item:set.item?lookup(set.item,dex.items,'道具'):'',
      level,
      ...(set.teraType?{teraType:set.teraType}:{}),
      ...(set.shiny?{shiny:true}:{}),
      ...(set.happiness!==undefined?{happiness:set.happiness}:{}),
      ...(set.pokeball?{pokeball:set.pokeball}:{}),
      ...(set.hpType?{hpType:set.hpType}:{}),
      ...(set.dynamaxLevel!==undefined?{dynamaxLevel:set.dynamaxLevel}:{}),
      ...(set.gigantamax?{gigantamax:true}:{}),
      extras:[],
    });
    if (set.ability) member.ability=lookup(set.ability,dex.abilities,'特性');
    if (set.nature) member.nature=snapshot.natures[lookup(set.nature,snapshot.natures,'性格')].name;
    if (set.moves.length>moveSlotCount) throw Error('每只宝可梦最多 4 个招式，且招式不能重复。');
    const moves=set.moves.filter(Boolean).map(move=>lookup(move,dex.moves,'招式'));
    if (new Set(moves).size!==moves.length) throw Error('每只宝可梦最多 4 个招式，且招式不能重复。');
    member.moves=Array.from({length:moveSlotCount},(_,i)=>moves[i] || '');
    const values=investmentValues(set.evs);
    if (values.some(value=>!Number.isInteger(value) || value<0)) throw Error('无法识别能力值。');
    if (values.some(value=>value>0)) {
      const investment=Object.fromEntries(teamAxes.map((axis,i)=>[axis,values[i]]));
      const usingPoints=Boolean(pointsBlocks[index]);
      if (usingPoints || !national) {
        if (!validInvestment(values,investmentLimits(snapshot,'champions'))) throw Error('队伍能力点数超过上限。');
        member.points=investment;
      } else {
        if (!validInvestment(values,investmentLimits(snapshot,'gen9'))) throw Error('队伍能力值超过上限。');
        member.points=pointsFromEVs(investment);
      }
    }
    return member;
  });
  return {members,scope:national?'national':undefined};
}

export function exportShowdownTeam(snapshot,members) {
  const effectName=(table,id)=>dexResource(snapshot,table,id)?.name || id;
  const teams=getShowdownTeams(snapshot);
  const sets=members.map(member=>({
    name:'',
    species:snapshot.species[member.id]?.name || member.id,
    item:member.item?effectName('items',member.item):'',
    ability:member.ability?effectName('abilities',member.ability):'',
    moves:(member.moves || []).filter(Boolean).map(id=>effectName('moves',id)),
    nature:member.nature || '',
    gender:/^[MF]$/.test(member.gender)?member.gender:'',
    evs:member.points,
    level:50,
    teraType:member.teraType,
    shiny:member.shiny,
    happiness:member.happiness,
    pokeball:member.pokeball,
    hpType:member.hpType,
    dynamaxLevel:member.dynamaxLevel,
    gigantamax:member.gigantamax,
  }));
  return teams.export(sets,{removeNicknames:true}).replace(/^EVs:/gm,'SPs:').replace(/ +$/gm,'').trim();
}

export function encodeTeamCode(name,showdown,metadata={}) {
  const bytes = new TextEncoder().encode(JSON.stringify({name,showdown,...metadata}));
  return 'VGC1-'+btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

export async function resolveTeamCode(code,resolver) {
  if (/^VGC1-[a-z0-9_-]{4,30000}$/i.test(code)) {
    const json=new TextDecoder().decode(Uint8Array.from(atob(code.slice(5).replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)));
    return JSON.parse(json);
  }
  if (!/^[A-Z0-9]{10}$/i.test(code)) throw Error('请输入十位公开队伍码或 VGC1 分享码。');
  if (!resolver) throw Error('查询游戏公开队伍码需要配置有授权的 HTTPS 查询服务。你也可以直接粘贴 Showdown 配置。');
  const url=new URL(resolver);
  if (url.protocol!=='https:' || url.username || url.password) throw Error('请输入有效的 HTTPS 查询服务地址。');
  url.searchParams.set('code',code.toUpperCase());
  const response=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error(`公开队伍码查询失败（${response.status}）`);
  return response.json();
}
