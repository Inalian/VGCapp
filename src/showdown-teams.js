import {statsId} from './battle-data.js';
import {investmentLimits,validInvestment} from './investment.js';
import {championTeam,exportShowdownTeam,parseShowdownTeam,startingTeamMember,teamAxes,teamMember,teamNameLimit,teamSize} from './teams.js';
import {moveSlotCount} from './pokemon-settings.js';

const championsFormat=/^gen[0-9]+champions[a-z0-9]*$/;
const championRankedFormat=/^gen[0-9]+champions(?:bss|vgc[0-9]{4})reg[a-z][a-z0-9]{0,3}(?:bo3)?$/;
export const showdownTeambuilder='https://play.pokemonshowdown.com/teambuilder';
export const showdownTeamsSearch=format=>`https://teams.pokemonshowdown.com/search/?format=${encodeURIComponent(format)}&count=200`;

export function readChampionShowdownBackup(snapshot,text) {
  const blocks=[...text.matchAll(/^===[ \t]+(?:\[([^\]\r\n]+)\][ \t]+)?(.+?)[ \t]+===[ \t]*\r?$/gm)];
  if (!blocks.length) throw Error('请从 Showdown 队伍编辑器复制包含赛制标题的可读备份。');
  const teams=[];
  let skipped=0, rejected=0;
  for (const [index,header] of blocks.entries()) {
    const [,format,title]=header;
    if (!championRankedFormat.test(format)) {skipped++;continue;}
    try {
      const normalized=parseShowdownTeam(snapshot,text.slice(header.index+header[0].length,blocks[index+1]?.index)).map(member=>startingTeamMember(snapshot,member));
      const members=normalized.map(row=>row.member);
      if (!championTeam(snapshot,members)) throw Error('队伍配置不符合冠军规则。');
      teams.push({name:title.trim().slice(0,teamNameLimit),members,showdown:{format},changed:normalized.filter(row=>row.from).length});
    } catch {rejected++;}
  }
  return {teams,skipped,rejected};
}

export function exportChampionShowdownTeam(snapshot,team,format) {
  if (!championRankedFormat.test(format) || !team.members.length || !championTeam(snapshot,team.members)) {
    throw Error('只有冠军规则队伍可以生成上传配置。');
  }
  return exportShowdownTeam(snapshot,team.members);
}

function packedStats(field,defaultValue) {
  const values=field.split(',');
  return Object.fromEntries(teamAxes.map((axis,index)=>[axis,values[index]?Number(values[index]):defaultValue]));
}

function unpackTeam(packed) {
  if (typeof packed!=='string' || !packed || packed.length>30000) return [];
  const members=packed.split(']');
  if (members.length>teamSize || members.some(member=>member.split('|').length!==12)) return [];
  return members.map(member=>{
    const [name,species,item,ability,moves,nature,evs,gender,ivs,,level,misc]=member.split('|');
    return {name,species:species || name,item,ability,moves:moves?moves.split(','):[],nature:nature || 'Serious',
      evs:packedStats(evs,0),gender,ivs:ivs?packedStats(ivs,31):undefined,level:level?Number(level):50,
      teraType:misc.split(',')[5] || undefined};
  });
}

export async function loadShowdownTeams(get,format) {
  if (!championsFormat.test(format)) throw Error('无法识别冠军赛制。');
  const response=await get(`showdown-teams/${format}.json`);
  if (!response.ok) throw Error('Showdown 公开队伍暂时无法读取。');
  // Showdown prefixes the response with a bracket to prevent cross-site JSON interpretation.
  const result=JSON.parse((await response.text()).replace(/^\]/,''));
  if (!Array.isArray(result?.result)) throw Error('Showdown 队伍列表格式有误。');
  const teams=new Map();
  for (const row of result.result) {
    if (row?.format!==format || row.private || !/^\d+$/.test(String(row.teamid))) continue;
    const sets=unpackTeam(row.team);
    if (!sets.length) continue;
    const id=String(row.teamid);
    const name=(typeof row.title==='string' && row.title.trim() || `未命名队伍 ${id}`).slice(0,teamNameLimit);
    teams.set(id,{id,format,sets,name,author:statsId(row.ownerid),uploaded:typeof row.date==='string'?Date.parse(row.date):NaN});
  }
  return [...teams.values()];
}

export async function loadShowdownLadder(get,format) {
  if (!championsFormat.test(format)) throw Error('无法识别冠军赛制。');
  const response=await get(`showdown-ladder/${format}.json`);
  if (!response.ok) throw Error('Showdown 天梯暂时无法读取。');
  const result=await response.json();
  if (result?.formatid!==format || !Array.isArray(result.toplist)) throw Error('Showdown 天梯列表格式有误。');
  return new Map(result.toplist.flatMap(({userid,username,elo},index)=>
    userid && Number.isFinite(elo)?[[userid,{username,elo:Math.round(elo),rank:index+1}]]:[]));
}

export function showdownTeamSpecies(snapshot,team) {
  return new Set(team.sets.flatMap(set=>{
    const id=statsId(set?.species);
    return [id,...(snapshot.battleForms?.champions?.[id] || snapshot.battleForms?.national?.[id] || [])];
  }));
}

export function prepareShowdownTeam(snapshot,team) {
  const limit=investmentLimits(snapshot,'champions');
  const lookup=(value,table,label)=>{
    if (!value) return '';
    const id=statsId(value);
    if (Object.hasOwn(snapshot.champions[table],id) || Object.hasOwn(snapshot.national[table],id)) return id;
    throw Error(`图鉴中没有找到${label}「${value}」。`);
  };
  const normalized=team.sets.map(set=>{
    const id=statsId(set?.species);
    const species=snapshot.species[id];
    if (!species) throw Error(`图鉴中没有找到宝可梦「${set?.species || '未知'}」。`);
    if (!Array.isArray(set.moves) || set.moves.length>moveSlotCount) throw Error('公开队伍中的招式配置无效。');
    const moves=set.moves.map(move=>lookup(move,'moves','招式'));
    const slot={0:species.abilities[0],1:species.abilities[1],H:species.abilities.at(-1)};
    const ability=lookup(Object.hasOwn(slot,set.ability)?slot[set.ability]:set.ability,'abilities','特性');
    const item=lookup(set.item,'items','道具');
    const values=teamAxes.map(axis=>set.evs?.[axis] ?? 0);
    if (!validInvestment(values,limit)) throw Error('公开队伍的能力点数超出了当前冠军规则范围。');
    if (set.level!==undefined && (!Number.isInteger(set.level) || set.level<1 || set.level>100)) throw Error('公开队伍的等级配置无效。');
    if (set.nature && !snapshot.natures[statsId(set.nature)]) throw Error(`图鉴中没有找到性格「${set.nature}」。`);
    const member=teamMember(snapshot,id,{item,moves,gender:/^[MFN]$/.test(set.gender)?set.gender:undefined,
      nature:snapshot.natures[statsId(set.nature)]?.name || 'Hardy',
      nickname:set.name && statsId(set.name)!==id?String(set.name):undefined,level:set.level ?? 50,
      points:Object.fromEntries(teamAxes.map((axis,index)=>[axis,values[index]])),ivs:set.ivs,teraType:set.teraType});
    if (ability) member.ability=ability;
    return startingTeamMember(snapshot,member);
  });
  return {name:team.name,members:normalized.map(row=>row.member),changed:normalized.filter(row=>row.from).length};
}
