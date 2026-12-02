import {statsId} from './battle-data.js';
import {investmentLimits,validInvestment} from './investment.js';
import {championConfiguration,moveSlotCount} from './pokemon-settings.js';

export const teamSize = 6;
export const teamNameLimit = 64;
export const teamAxes = ['hp','atk','def','spa','spd','spe'];
const statNames = ['HP','Atk','Def','SpA','SpD','Spe'];
const zeros = () => Object.fromEntries(teamAxes.map(axis=>[axis,0]));

export function defaultTeamName(date = new Date(), existingNames = []) {
  const two = number => String(number).padStart(2,'0');
  const base = `队伍 ${date.getFullYear()}-${two(date.getMonth()+1)}-${two(date.getDate())}`;
  const used = new Set(existingNames.map(name => String(name || '').trim()).filter(Boolean));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base} (${index})`)) index++;
  return `${base} (${index})`;
}

export function sameTeamMembers(left,right) {
  const values=(stats,fallback)=>teamAxes.map(axis=>stats?.[axis] ?? fallback);
  const configuration=member=>[member.id,member.gender || '',member.ability || '',member.item || '',
    statsId(member.nature || 'Hardy'),member.level ?? 50,member.moves.filter(Boolean),values(member.points,0),
    member.evs?values(member.evs,0):null,values(member.ivs,31),statsId(member.teraType),member.extras || []];
  return JSON.stringify(left.filter(Boolean).map(configuration))===JSON.stringify(right.filter(Boolean).map(configuration));
}

export function teamMember(snapshot,id,fields={}) {
  const entry=snapshot.species[id];
  if (!entry) throw Error('图鉴中没有找到该宝可梦');
  return {id,ability:entry.abilities[0] || entry.national?.abilities[0] || '',item:entry.requiredItems[0] || '',
    nature:'Hardy',level:50,points:zeros(),...fields,
    moves:Array.from({length:moveSlotCount},(_,index)=>fields.moves?.[index] || '')};
}

export function startingTeamMember(snapshot,member) {
  const start=member.id;
  let current=member;
  const visited=new Set();
  const forms=snapshot.battleForms || {};
  while (!visited.has(current.id)) {
    visited.add(current.id);
    const entry=snapshot.species[current.id];
    const sources=(entry.champions?forms.champions:forms.national)?.[current.id];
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
        member.evs || member.teraType || member.level!==50 || Object.values(member.ivs || {}).some(iv=>iv!==31) ||
        !validInvestment(teamAxes.map(axis=>member.points[axis]),investmentLimits(snapshot,'champions')) || !championConfiguration(snapshot,member)) return false;
    species.add(family);
    if (member.item) items.add(member.item);
    return true;
  });
}

function importedStats(text,defaults,maximum) {
  const stats={...defaults};
  const seen=new Set();
  for (const part of text.split('/')) {
    const match=/^\s*(\d{1,3})\s+(HP|Atk|Def|SpA|SpD|Spe)\s*$/i.exec(part);
    const axis=match && teamAxes[statNames.findIndex(name=>name.toLowerCase()===match[2].toLowerCase())];
    if (!axis || seen.has(axis) || +match[1]>maximum) throw Error(`无法识别能力值：${part.trim()}`);
    stats[axis]=+match[1];
    seen.add(axis);
  }
  return stats;
}

export function parseShowdownTeam(snapshot,text) {
  const blocks=text.trim().replace(/^=== [^\r\n]+ ===\s*/, '').split(/\r?\n\s*\r?\n/).filter(Boolean);
  if (!blocks.length || blocks.length>teamSize) throw Error('请粘贴包含 1–6 只宝可梦的 Showdown 配置。');
  const lookup=(value,table,label)=>{
    const id=statsId(value);
    if (Object.hasOwn(table,id)) return id;
    const localized=Object.keys(table).find(key=>table[key]?.zh===value);
    if (localized) return localized;
    throw Error(`无法识别${label}：${value}`);
  };
  const dex=Object.fromEntries(['items','abilities','moves'].map(key=>[key,{...snapshot.national[key],...snapshot.champions[key]}]));
  return blocks.map(block=>{
    const [header,...lines]=block.split(/\r?\n/).map(line=>line.trim());
    const [description,item='']=header.split(/\s+@\s+/);
    const gender=/\s+\(([MF])\)$/.exec(description);
    const namedSet=description.slice(0,gender?.index ?? description.length);
    const nickname=/^(.*?)\s+\(([^()]+)\)$/.exec(namedSet);
    const id=lookup(nickname?.[2] || namedSet,snapshot.species,'宝可梦');
    const member=teamMember(snapshot,id,{gender:gender?.[1],item:item?lookup(item,dex.items,'道具'):'',extras:[]});
    const moves=[];
    let investment, usingPoints;
    for (const line of lines) {
      if (/^[-~]\s*/.test(line)) moves.push(lookup(line.replace(/^[-~]\s*/,''),dex.moves,'招式'));
      else if (/^Ability:/i.test(line)) member.ability=lookup(line.slice(8).trim(),dex.abilities,'特性');
      else if (/^Level:/i.test(line)) {
        const level=Number(line.slice(6).trim());
        if (!Number.isInteger(level) || level<1 || level>100) throw Error(`等级无效：${line}`);
        member.level=level;
      } else if (/^(?:EVs|SPs):/i.test(line)) {
        usingPoints=/^SPs:/i.test(line);
        investment=importedStats(line.slice(4),zeros(),usingPoints?32:252);
      } else if (/^IVs:/i.test(line)) member.ivs=importedStats(line.slice(4),Object.fromEntries(teamAxes.map(axis=>[axis,31])),31);
      else if (/^Tera Type:/i.test(line)) member.teraType=line.slice(10).trim();
      else if (/ Nature$/i.test(line)) member.nature=snapshot.natures[lookup(line.slice(0,-7).trim(),snapshot.natures,'性格')].name;
      else if (line) member.extras.push(line);
    }
    if (moves.length>moveSlotCount || new Set(moves).size!==moves.length) throw Error('每只宝可梦最多 4 个招式，且招式不能重复。');
    member.moves=Array.from({length:moveSlotCount},(_,i)=>moves[i] || '');
    if (investment) {
      if (validInvestment(Object.values(investment),investmentLimits(snapshot,'champions')) &&
          (usingPoints || !member.teraType && !member.ivs)) member.points=investment;
      else {
        if (usingPoints || !validInvestment(Object.values(investment),investmentLimits(snapshot,'gen9'))) throw Error('队伍能力值超过上限。');
        member.evs=investment;
        let room=investmentLimits(snapshot,'champions').total;
        for (const axis of [...teamAxes].sort((a,b)=>investment[b]-investment[a])) {
          const points=Math.min(room,investmentLimits(snapshot,'champions').perStat,Math.floor((investment[axis]+4)/8));
          member.points[axis]=points;
          room-=points;
        }
      }
    }
    return member;
  });
}

export function exportShowdownTeam(snapshot,members) {
  const name=(table,id)=>snapshot.champions[table][id]?.name || snapshot.national[table][id]?.name || id;
  const stats=(values,base)=>teamAxes.flatMap((axis,index)=>values?.[axis]!==undefined && values[axis]!==base?[`${values[axis]} ${statNames[index]}`]:[]).join(' / ');
  return members.map(member=>{
    const species=snapshot.species[member.id]?.name || member.id;
    const header=species+
      (/^[MF]$/.test(member.gender)?` (${member.gender})`:'')+(member.item?` @ ${name('items',member.item)}`:'');
    const evs=stats(member.evs || member.points,0), ivs=stats(member.ivs,31);
    return [header,member.ability && `Ability: ${name('abilities',member.ability)}`,`Level: ${member.level || 50}`,
      member.teraType && `Tera Type: ${member.teraType}`,evs && `EVs: ${evs}`,member.nature && `${member.nature} Nature`,ivs && `IVs: ${ivs}`,
      ...(member.extras || []),...member.moves.filter(Boolean).map(id=>`- ${name('moves',id)}`)].filter(Boolean).join('\n');
  }).join('\n\n');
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
