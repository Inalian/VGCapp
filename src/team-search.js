import {teamOrigin,publicTeamMeta} from './team-origin.js';
import {showdownSession} from './showdown-session.js';
import {statsId} from './battle-data.js';
import {battleFormSwitchTarget,duplicateSpeciesMap} from './battle-forms.js';
import {cleanFormatLabel} from './data-availability.js';
import {teamHasStatPoints} from './investment.js';
import {clearProfiles,loadShowdownLadder,loadShowdownTeams,loadRating,watchRating,prepareShowdownTeam} from './showdown-teams.js';
import {dexResource,teamNameLimit,teamSize} from './teams.js';
import {mountList} from './list-rail.js';
const text=value=>typeof value==='string'?value.trim().slice(0,180):'';
const keyPattern=/^champions-[a-z0-9-]{1,60}$/;
const dateFormat=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function pasteRule(index,format) {
  const regulation=/\breg(?:ulation)?\.?\s+([a-z0-9-]+)/i.exec(format?.name || '')?.[1];
  if (!regulation) return null;
  return index?.regs?.find(r=>keyPattern.test(r?.key) &&
    statsId(r.key)===statsId('champions-'+regulation)) || null;
}

export function reportedScore(row) {
  // Avoid inferring an account from social handles or interpreting years, codes or goals as ratings.
  const source=[row.pasteTitle,row.pasteNotes,row.tweet?.text].filter(Boolean).join('\n').replace(/https?:\/\/\S+/g,'');
  if (/(?:almost|nearly|trying to|want to|didn.t|couldn.t|failed to|aiming to)\s+(?:reach|hit|achieve)|目標|を目指/.test(source.toLowerCase())) return '';
  const rating=/(?:\b(?:peaked|reached|hit|hitting|achieved)(?: at)?\s+|\b(?:elo|rating)[:： ]+|レート[:： ]*)([12]\d{3})(?![a-z0-9]|の目前|を目指|目標|未満|まであと)|(?:^|[^a-z0-9])([12]\d{3})(?:\s*elo\b|に到達|まで上げ[たれ]|達成)/i.exec(source);
  const value=rating?.[1] || rating?.[2];
  if (value) return value+' 分';
  const placement=/\btop\s+(\d{1,4})\s+(?:cart |showdown )?ladder\b/i.exec(source);
  return placement?'Top '+placement[1]:'';
}

export function pasteTeams(data,key) {
  if (data?.key!==key || !Array.isArray(data.teams)) throw Error('队伍数据格式有误');
  return data.teams.flatMap(row=>{
    if (!text(row?.id) || !Array.isArray(row?.sets) || !row.sets.length || row.sets.length>teamSize ||
        !row.sets.every(s=>text(s?.species) && Array.isArray(s.moves))) return [];
    const author=text(row.owner) || text(row.player) || text(row.pasteAuthor);
    const code=text(row.replicaCode).toUpperCase();
    const date=/^\d{4}-\d{2}-\d{2}$/.test(row.date)?row.date:'';
    const rank=text(row.rank);
    const score=rank || reportedScore(row);
    const placement=Number(score.match(/\d+/)?.[0] || row.rankN);
    const points=score.endsWith(' 分')?placement:null;
    return [{
      id:key+'-'+text(row.id),sets:row.sets,author,date,player:text(row.player),event:text(row.event),
      name:(text(row.title) || text(row.event) || author || '公开队伍').slice(0,teamNameLimit),
      score,selfReported:!rank && !!score,points,placement:!points && placement>0?placement:null,
      code:/^[A-Z0-9]{10}$/.test(code)?code:'',
      uploaded:Date.parse(date),pasteAuthor:text(row.pasteAuthor),
    }];
  }).sort((a,b)=>b.date.localeCompare(a.date));
}

// Match starting forms, reachable in-battle forms, and duplicate representative forms from dex data.
export function matchesTeam(row,selected,snapshot,{hideUninvested=false}={}) {
  if (hideUninvested && !teamHasStatPoints(row?.sets)) return false;
  if (!selected.size) return true;
  const forms=snapshot.battleForms?.champions;
  const requirements=snapshot.battleFormRequirements?.champions;
  const reps=duplicateSpeciesMap(snapshot,'champions');
  const ids=new Set();
  const add=id=>{
    if (!id) return;
    ids.add(id);
    const rep=reps.get(id);
    if (rep) ids.add(rep);
  };
  for (const set of row.sets) {
    const startId=statsId(set.species);
    add(startId);
    const origins=forms?.[startId];
    if (origins?.length===1) add(origins[0]);
    const species=snapshot.species?.[startId];
    if (!species || !forms) continue;
    const slot={0:species.abilities?.[0],1:species.abilities?.[1],H:species.abilities?.at(-1)};
    const rawAbility=Object.hasOwn(slot,set.ability)?slot[set.ability]:set.ability;
    const base={id:startId,item:statsId(set.item),ability:statsId(rawAbility),moves:(set.moves || []).map(statsId)};
    const origin=origins?.length===1?{id:origins[0],ability:base.ability}:undefined;
    let current=base;
    const seen=new Set([startId]);
    while (true) {
      const next=battleFormSwitchTarget({
        forms,requirements,species:snapshot.species,current,origin,
        available:id=>Boolean(snapshot.species[id]?.champions),
        itemAvailable:id=>Boolean(snapshot.champions?.items?.[id]?.available),
      });
      if (!next || seen.has(next)) break;
      seen.add(next);
      add(next);
      current={...current,id:next};
    }
  }
  for (const id of selected) if (!ids.has(id)) return false;
  return true;
}

export function resultPeriod(rows) {
  const available=rows.filter(row=>row.format?Number.isFinite(row.uploaded):row.date);
  if (!available.length) return '—';
  if (available[0].format) {
    const times=available.map(row=>row.uploaded);
    const first=dateFormat.format(Math.min(...times)),last=dateFormat.format(Math.max(...times));
    if (first===last) return first;
    return first+' 至 '+(first.slice(0,10)===last.slice(0,10)?last.slice(-5):last);
  }
  const dates=available.map(row=>row.date).sort();
  return dates[0]===dates.at(-1)?dates[0]:dates[0]+' 至 '+dates.at(-1);
}

// Placements and points use different scales. Keep them in separate groups.
export function sortTeams(rows,byScore,ascending) {
  const direction=ascending?1:-1;
  return [...rows].sort((a,b)=>{
    if (byScore) {
      const group=row=>Number.isFinite(row.placement)?0:Number.isFinite(row.points)?1:2;
      const order=group(a)-group(b);
      if (order) return order;
      const delta=group(a)===0?b.placement-a.placement:a.points-b.points;
      if (delta) return direction*delta;
    }
    const known=Number.isFinite(b.uploaded)-Number.isFinite(a.uploaded);
    return known || (a.uploaded-b.uploaded)*(byScore?-1:direction) || 0;
  });
}

// IndexedDB uses stable keys so a new local day replaces yesterday's data.
export function dailyCache(stored) {
  const memory=new Map();
  return {
    async read(key,day,refresh=false) {
      if (refresh) return;
      const entry=memory.get(key) || await stored(null,'search/'+key).catch(()=>null);
      if (entry?.day===day) return entry.value;
    },
    write(key,day,value) {
      const entry={day,value};
      memory.set(key,entry);
      return stored(entry,'search/'+key).catch(()=>{});
    },
  };
}

export function searchKey(source,mode,limit) {
  return source==='VGCPastes'?source:source+'/'+mode+'/'+limit;
}

export function createTeamSearch({root,stored,data,escape,name,filterButton,animate,card,showcase,toggleForm,save,findSaved,scrollText,notify,pick,beforeDetail,hideUninvested=()=>false}) {
  const selected=new Set();
  let source='VGCPastes',mode='doubles',rows=[],detail,loading=false,error='';
  let cap=null,format,results=[];
  let byScore=false,ascending=false,controller,started=false,scroll=0,revision=0;
  const isPaste=()=>source==='VGCPastes';
  const active=()=>root.querySelector('.public-search');
  const paint=()=>{if (active()) render();};
  const back='<button data-public-back>返回</button>';
  const ruleName=()=>cleanFormatLabel(format) || '暂无已公布规则';
  const modeName=()=>mode==='singles'?'单打':'双打';

  const cache=dailyCache(stored);
  const today=()=>new Date().toDateString();
  const access=()=>showdownSession.state.status==='signed'?200:20;
  let dataset,loadedDay,saveTimer,saveRatings;
  function flushRatings() {
    clearTimeout(saveTimer);
    saveRatings?.();
    saveRatings=null;
  }
  function ratingUpdated() {
    if (saveRatings || !dataset || dataset.rows!==rows) return;
    const current=dataset;
    saveRatings=()=>cache.write(current.key,current.day,current);
    saveTimer=setTimeout(flushRatings,800);
  }
  async function load(refresh=false) {
    flushRatings();
    dataset=null;
    controller?.abort();
    const request=controller=new AbortController();
    const day=loadedDay=today();
    const timer=setTimeout(()=>request.abort(),50000);
    const get=path=>fetch('/upstream/'+path,{cache:'no-store',signal:request.signal});
    async function json(path) {
      const response=await get('vgcpastes/'+path+'.json');
      if (!response.ok) throw Error('读取失败');
      return response.json();
    }
    started=loading=true;
    error='';
    rows=[];cap=null;
    format=data()?.formats?.[mode];
    paint();
    let previous;
    try {
      if (!format?.id) {error='暂时无法确认冠军实机规则，请在设置中更新数据。';return;}
      if (!isPaste() && showdownSession.state.available && ['unknown','checking','offline'].includes(showdownSession.state.status)) {
        await showdownSession.check();
        if (controller!==request) return;
      }
      const key=searchKey(source,mode,access());
      const saved=await cache.read(key,day);
      if (controller!==request) return;
      if (saved?.format===format.id && Array.isArray(saved.rows)) previous=saved;
      if (!refresh && previous) {
        dataset=previous;
        ({rows,cap}=previous);
        return;
      }
      paint();
      if (isPaste()) {
        const index=await json('index');
        if (controller!==request) return;
        const reg=pasteRule(index,format);
        if (!reg) {rows=[];error='VGCPastes 尚未收录该赛制。';return;}
        const result=await json('regs/'+reg.key);
        if (controller!==request) return;
        rows=pasteTeams(result,reg.key);
      } else {
        if (refresh) clearProfiles();
        const [teams,ratings]=await Promise.all([
          loadShowdownTeams(get,format.id,data(),{signal:request.signal,onLimit:n=>{if (controller===request) cap=n;}}),
          loadShowdownLadder(get,format.id).catch(()=>null),
        ]);
        if (controller!==request) return;
        rows=teams.map(row=>{
          const rating=ratings?.get(row.author);
          return {...row,date:Number.isFinite(row.uploaded)?dateFormat.format(row.uploaded):'',
            author:rating?.username || row.author,points:rating?.elo,score:rating?'#'+rating.rank+' · '+rating.elo+' Elo':''};
        });
      }
      dataset={key:searchKey(source,mode,cap),day,format:format.id,rows,cap,updatedAt:Date.now()};
      cache.write(dataset.key,day,dataset);
    } catch {
      if (controller===request) {
        if (previous) {
          dataset=previous;
          ({rows,cap}=previous);
          notify('刷新失败，保留今天的搜索结果。',true);
        } else error='读取队伍失败，请检查网络后刷新。';
      }
    } finally {
      clearTimeout(timer);
      if (controller===request) {loading=false;paint();}
    }
  }

  function list() {
    const paste=isPaste();
    const uninvestedHidden=hideUninvested();
    const matches=rows.filter(row=>matchesTeam(row,selected,data(),{hideUninvested:uninvestedHidden}));
    results=sortTeams(matches,byScore,ascending);
    const chips=[...selected].map(id=>{
      const label=name(data().species[id]);
      return `<button class="speed-pin" data-public-remove="${escape(id)}" aria-label="移除${escape(label)}">${scrollText(label)}<span aria-hidden="true">×</span></button>`;
    });
    const direction=ascending?'升序':'降序';
    const login=!paste && showdownSession.state.available && showdownSession.state.status!=='signed' && (cap===20 || showdownSession.state.status==='guest');
    const emptyText=rows.length?(selected.size?'没有匹配队伍，请减少筛选条件。':'没有包含能力点数配置的公开队伍。'):'该赛制暂时没有公开队伍。';
    return `<section class="panel public-filters">
      <div class="public-toolbar">
        <div class="filter-bar" role="group" aria-label="队伍搜索筛选">
          ${filterButton('数据来源',source,'data-public-source')}
          ${filterButton('对战类型',modeName(),paste?'data-public-mode title="VGCPastes 仅支持双打"':'data-public-mode',paste)}
        </div>
        <div class="public-rule">
          ${scrollText(ruleName())}
          <div class="public-updated"><span>更新 ${dataset?.updatedAt?dateFormat.format(dataset.updatedAt).slice(-5):'--:--'}</span>
            <button type="button" data-public-refresh aria-label="刷新队伍" ${loading?'disabled':''}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M20 15a8.5 8.5 0 0 1-14 3l-3-4"/></svg>
            </button>
          </div>
        </div>
      </div>
      <div class="public-actions">
        <button data-public-pick ${selected.size>=teamSize?'disabled':''}>添加宝可梦</button>
        <button data-public-clear ${selected.size?'':'disabled'}>清空宝可梦</button>
        <button data-public-sort aria-label="切换排序，当前按${byScore?'成绩':'日期'}">${byScore?'成绩':'日期'}</button>
        <button data-public-direction aria-label="切换排序方向，当前${direction}" title="${direction}">${ascending?'↑':'↓'}</button>
      </div>
      ${chips.length?`<div class="public-pins">${chips.join('')}</div>`:''}
      <div class="public-count"><small>${scrollText(resultPeriod(results))}</small><strong>${loading?'读取中…':results.length+' 支'}</strong></div>
      </section>
      ${login?`<section class="panel public-login"><small>未登录只能查看前 20 支队伍<br>登录后最多可查看 200 支队伍</small><button data-showdown-account>登录</button></section>`:''}
      <p class="subtle" role="status">${error || (!results.length && !loading?emptyText:'')}</p>
      <div class="team-browse-list"></div>`;
  }

  // Sorting by Elo needs the off-screen players too. Resolve once per dataset
  // and update the ordering together so cards don't move on every response.
  function completeScores(signal) {
    if (!byScore || isPaste() || !results.length) return;
    const missing=results.filter(row=>!row.score && !row.ratingChecked);
    if (!missing.length) return;
    const count=root.querySelector('.public-count strong');
    let done=0;
    count.textContent='查分 0/'+missing.length;
    Promise.all(missing.map(async row=>{
      await loadRating(row,controller.signal);
      if (row.ratingChecked) ratingUpdated();
      if (signal.aborted) return;
      row.ratingChecked=true;
      count.firstChild.data='查分 '+(++done)+'/'+missing.length;
    })).then(()=>{
      if (!signal.aborted && active() && !detail && byScore) render();
    });
  }

  function open(row) {
    scroll=window.scrollY;
    beforeDetail();
    detail={row};
    try {
      const snapshot=data();
      const missing=[];
      const sets=row.sets.map(set=>{
        const id=statsId(set.ability);
        if (!isPaste() || !id || dexResource(snapshot,'abilities',id)) return set;
        missing.push(set.species+'（'+set.ability+'）');
        return {...set,ability:''};
      });
      if (missing.length) detail.missingAbilities=missing;
      const team=prepareShowdownTeam(snapshot,{...row,sets});
      detail.team={...team,id:'search-'+(++revision),...(isPaste()?{code:row.code,sharer:row.author}:
        {showdown:{id:row.id,author:row.author,format:row.format,uploaded:row.uploaded}})};
    } catch (e) {detail.error=e.message;}
    render();
    window.scrollTo(0,0);
  }

  function details() {
    const {row,team}=detail;
    const saved=findSaved(row);
    const meta=publicTeamMeta(teamOrigin(row,source,mode),scrollText);
    const code=isPaste() && row.code?`<button class="public-code" data-public-copy title="点击复制队伍码" aria-label="复制队伍码 ${escape(row.code)}">${escape(row.code)}</button>`:'';

    return `<section class="panel public-info"><div class="public-detail-actions">${back}${code}
      <button class="public-save" data-public-save ${!team || saved?'disabled':''}>${saved?'已导入':'导入'}</button></div>
      <h2>${scrollText(row.name)}</h2>${meta}
      ${detail.missingAbilities?`<div class="subtle">以下特性无法识别，预览和导入时使用图鉴默认特性<ul class="detail-rows">${detail.missingAbilities.map(label=>`<li>${scrollText(label)}</li>`).join('')}</ul></div>`:''}
      ${detail.error?`<div class="subtle">${escape(detail.error)}</div>`:''}</section>
      ${team?showcase(team,true):`<section class="panel">${row.sets.map(s=>`<details><summary>${escape(s.species)}</summary><ul class="detail-rows">${[s.item,s.ability,...s.moves].filter(Boolean).map(value=>`<li>${escape(value)}</li>`).join('')}</ul></details>`).join('')}</section>`}`;
  }

  function render() {
    const expired=loadedDay!==today() || (!isPaste() && cap && cap!==access() && !active());
    root.innerHTML=`<div class="public-search">${detail?details():list()}</div>`;
    if (!detail && (!started || (!loading && expired))) {
      void load();
      return;
    }
    if (detail && !isPaste()) watchRating(detail.row,root.querySelector('.public-info'),controller.signal,ratingUpdated);
    if (!detail) {
      const list=root.querySelector('.team-browse-list');
      list.innerHTML=results.map((row,i)=>card(row,i)).join('');
      const signal=mountList(list);
      if (!isPaste() && !byScore) results.forEach((row,i)=>watchRating(row,list.children[i],controller.signal,ratingUpdated));
      completeScores(signal);
    }
    animate(root);
  }
  function close() {
    if (!detail) return false;
    detail=null;
    render();
    window.scrollTo(0,scroll);
    return true;
  }
  function select(id) {
    if (selected.has(id)) selected.delete(id);
    else if (selected.size<teamSize) selected.add(id);
    paint();
  }
  function click(button) {
    const d=button.dataset;
    if ('publicSource' in d || 'publicMode' in d) {
      if ('publicSource' in d) {
        source=isPaste()?'Showdown':'VGCPastes';
        if (isPaste()) mode='doubles';
      } else if (!isPaste()) mode=mode==='singles'?'doubles':'singles';
      void load();
    } else if ('publicRefresh' in d) {void load(true);}
    else if ('publicSort' in d) {byScore=!byScore;render();}
    else if ('publicDirection' in d) {ascending=!ascending;render();}
    else if ('publicPick' in d) pick();
    else if (d.publicRemove) select(d.publicRemove);
    else if ('publicClear' in d) {selected.clear();render();}
    else if ('publicRow' in d) open(results[Number(d.publicRow)]);
    else if ('teamFormSwitch' in d && detail?.team) {toggleForm(Number(d.teamFormSwitch),detail.team);render();}
    else if ('publicSave' in d && detail?.team) {
      try {
        const {id,changed,...fields}=detail.team;
        save({...fields,origin:teamOrigin(detail.row,source,mode)},detail.row);
        button.textContent='已导入';
        button.disabled=true;
        if (changed) button.title=`已转换 ${changed} 个对战形态`;
      } catch {notify('保存失败，请检查本地存储空间。',true);}
    } else if ('publicCopy' in d) {
      const code=detail.row.code;
      void Promise.resolve().then(()=>navigator.clipboard.writeText(code)).then(()=>notify('已复制队伍码')).catch(()=>{
        if (button.isConnected) notify('请长按队伍码手动复制。',true);
      });
    }
  }
  function refreshDay() {
    if (active() && !detail && !loading && loadedDay!==today()) void load();
  }
  function scheduleMidnight() {
    const midnight=new Date();
    midnight.setHours(24,0,0,0);
    setTimeout(()=>{refreshDay();scheduleMidnight();},Math.max(1000,midnight-Date.now()));
  }
  scheduleMidnight();
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) flushRatings();
    else refreshDay();
  });
  showdownSession.subscribe(reason=>{
    if ((reason!=='closed' && reason!=='connected') || isPaste()) return;
    flushRatings();
    controller?.abort();
    controller=null;
    started=false;
    detail=null;
    rows=[];
    cap=null;
    paint();
  });
  return {render,select,selected,click,close,hasDetail:()=>Boolean(detail)};
}
