import {showdownSession} from './showdown-session.js';
import {statsId} from './battle-data.js';
import {investmentLimits,validInvestment} from './investment.js';
import {startingTeamMember,teamAxes,teamMember,teamNameLimit,teamSize} from './teams.js';
import {getShowdownTeams} from './showdown-teams-codec.js';
import {moveSlotCount} from './pokemon-settings.js';

const championsFormat=/^gen[0-9]+champions[a-z0-9]*$/;

export async function loadShowdownTeams(get,format,snapshot,{signal,onLimit,session=showdownSession}={}) {
  if (!championsFormat.test(format)) throw Error('无法识别冠军赛制。');
  let result=session.state.available?await session.search(format,signal):null;
  signal?.throwIfAborted();
  const limit=result?.count || 20;
  if (!result) {
    const response=await get(`showdown-teams/${format}.json`);
    if (!response.ok) throw Error('Showdown 公开队伍暂时无法读取。');
    result=JSON.parse((await response.text()).replace(/^\]/,''));
  }
  onLimit?.(limit);
  if (!Array.isArray(result?.result)) throw Error('Showdown 队伍列表格式有误。');
  const showdownTeams=getShowdownTeams(snapshot);
  const teams=new Map();
  for (const row of result.result) {
    if (row?.format!==format || row.private || !/^\d+$/.test(String(row.teamid))) continue;
    if (typeof row.team!=='string' || !row.team || row.team.length>30000) continue;
    const sets=showdownTeams.unpack(row.team);
    if (!sets?.length || sets.length>teamSize) continue;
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
      level:set.level ?? 50,
      points:Object.fromEntries(teamAxes.map((axis,index)=>[axis,values[index]])),ivs:set.ivs,teraType:set.teraType});
    if (ability) member.ability=ability;
    return startingTeamMember(snapshot,member);
  });
  return {name:team.name,members:normalized.map(row=>row.member),changed:normalized.filter(row=>row.from).length};
}

// The public ladder contains only the first 500 accounts. Look up other authors
// in a bounded queue, using the exact same format.
const profiles=new Map();
let profileDay;
export function clearProfiles() {profiles.clear();}
const queue=[];
let active=0;
function pump() {
  while (active<3 && queue.length) {
    const {userid,resolve,signal}=queue.shift();
    if (signal.aborted) {
      if (profiles.get(userid)?.signal===signal) profiles.delete(userid);
      resolve(null);
      continue;
    }
    active++;
    fetch('/upstream/showdown-user/'+userid+'.json',{cache:'no-store',signal:AbortSignal.timeout(10000)})
      .then(response=>response.ok?response.json():null)
      .then(data=>{
        if (data?.userid!==userid && profiles.get(userid)?.signal===signal) profiles.delete(userid);
        resolve(data?.userid===userid?data.ratings:null);
      }).catch(()=>{if (profiles.get(userid)?.signal===signal) profiles.delete(userid);resolve(null);})
      .finally(()=>{active--;pump();});
  }
}

export function profileElo(ratings,format) {
  const elo=ratings?.[format]?.elo;
  return Number.isFinite(elo) && elo>0?Math.round(elo):null;
}

export async function loadRating(row,signal) {
  if (!row.format || row.score || row.ratingChecked || !/^[a-z0-9]{1,30}$/.test(row.author)) return;
  const userid=row.author;
  const day=new Date().toDateString();
  if (day!==profileDay) {clearProfiles();profileDay=day;}
  let cached=profiles.get(userid);
  if (!cached || (cached.signal.aborted && !cached.done)) {
    cached={signal};
    cached.request=new Promise(resolve=>queue.push({userid,resolve,signal}));
    cached.request.then(()=>{cached.done=true;});
    profiles.set(userid,cached);
    pump();
  }
  const ratings=await cached.request;
  if (signal.aborted || !ratings) return;
  row.ratingChecked=true;
  const elo=profileElo(ratings,row.format);
  if (!elo) return;
  row.points=elo;
  row.score=elo+' Elo';
  return elo;
}

export function watchRating(row,item,signal,updated) {
  if (!row.format || row.score || row.ratingChecked) return;
  loadRating(row,signal).then(elo=>{
    if (row.ratingChecked) updated?.();
    if (!elo || !item.isConnected) return;
    const label=item.querySelector('.team-browse-rank,.public-elo dd');
    const track=label?.querySelector('.result-name > :first-child');
    const score=item.hasAttribute('data-public-row')?String(elo):row.score;
    if (track) {
      // Avoid remeasuring the entire roster for every individual score.
      if (track.firstChild?.nodeType===3) track.firstChild.data=score;
      else track.textContent=score;
      track.parentElement.title=score;
    } else if (label) label.textContent=score;
  });
}
