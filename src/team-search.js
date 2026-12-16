import {showdownSession} from './showdown-session.js';
import {statsId} from './battle-data.js';
import {loadShowdownLadder,loadShowdownTeams,prepareShowdownTeam} from './showdown-teams.js';
import {teamNameLimit,teamSize} from './teams.js';

const batch=18;
const text=value=>typeof value==='string'?value.trim().slice(0,180):'';
const keyPattern=/^champions-[a-z0-9-]{1,60}$/;
const dateFormat=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function pasteTeams(data,key) {
  if (data?.key!==key || !Array.isArray(data.teams)) throw Error('队伍数据格式有误');
  return data.teams.flatMap(row=>{
    if (!text(row?.id) || !Array.isArray(row?.sets) || !row.sets.length || row.sets.length>teamSize ||
        !row.sets.every(s=>text(s?.species) && Array.isArray(s.moves))) return [];
    const author=text(row.owner) || text(row.player) || text(row.pasteAuthor);
    const code=text(row.replicaCode).toUpperCase();
    const date=/^\d{4}-\d{2}-\d{2}$/.test(row.date)?row.date:'';
    return [{
      id:key+'-'+text(row.id),sets:row.sets,author,date,player:text(row.player),event:text(row.event),
      name:(text(row.title) || text(row.event) || author || '公开队伍').slice(0,teamNameLimit),
      score:text(row.rank),code:/^[A-Z0-9]{10}$/.test(code)?code:'',
      uploaded:Date.parse(date),forms:Array.isArray(row.mons)?row.mons.map(text):[],
      incomplete:row.sets.some(s=>!s.nature || !s.evs),pasteAuthor:text(row.pasteAuthor),
    }];
  }).sort((a,b)=>b.date.localeCompare(a.date));
}

// Match both the starting roster and the battle forms listed by VGCPastes.
export function matchesTeam(row,selected,codesOnly,snapshot) {
  if (codesOnly && !row.code) return false;
  if (!selected.size) return true;
  const ids=new Set([...row.sets.map(s=>s.species),...(row.forms || [])].map(statsId));
  for (const id of ids) {
    const origins=snapshot.battleForms?.champions?.[id];
    if (origins?.length===1) ids.add(origins[0]);
  }
  for (const id of selected) if (!ids.has(id)) return false;
  return true;
}

export function createTeamSearch({root,data,escape,name,animate,card,showcase,toggleForm,save,findSaved,pick,beforeDetail}) {
  const selected=new Set();
  let mode='doubles',key='',regs=[],rows=[],detail,loading=false,error='',notice='',limit=batch;
  let cap=null;
  let codesOnly=false,controller,started=false,scroll=0,revision=0;
  const isPaste=()=>mode==='doubles' && key!=='showdown';
  const active=()=>root.querySelector('.public-search');
  const paint=()=>{if (active()) render();};
  const back='<button data-public-back>返回列表</button>';
  const button=(label,attr,on)=>`<button ${attr} aria-pressed="${on}">${escape(label)}</button>`;

  async function load(refresh=false) {
    controller?.abort();
    const request=controller=new AbortController();
    const timer=setTimeout(()=>request.abort(),30000);
    const get=path=>fetch('/upstream/'+path,{cache:'no-store',signal:request.signal});
    async function json(path) {
      const response=await get('vgcpastes/'+path+'.json');
      if (!response.ok) throw Error('读取失败');
      return response.json();
    }
    started=loading=true;
    error=notice='';
    if (!refresh) {rows=[];cap=null;}
    limit=batch;
    paint();
    try {
      if (isPaste()) {
        if (!regs.length || refresh) {
          const index=await json('index');
          if (controller!==request) return;
          regs=index.regs.filter(r=>typeof r?.key==='string' && keyPattern.test(r.key) && text(r.name));
          if (!regs.length) throw Error('无赛制');
          if (!regs.some(r=>r.key===key)) {key=regs[0].key;rows=[];}
          paint();
        }
        const result=await json('regs/'+key);
        if (controller!==request) return;
        rows=pasteTeams(result,key);
      } else {
        const format=data().formats?.[mode];
        if (!format) throw Error('赛制不可用');
        const ladder=format.ladder?loadShowdownLadder(get,format.id).catch(()=>null):null;
        const teams=await loadShowdownTeams(get,format.id,data(),{
          signal:request.signal,onLimit:n=>{if (controller===request) cap=n;},
        });
        if (controller!==request) return;
        rows=teams.map(row=>({...row,date:Number.isFinite(row.uploaded)?dateFormat.format(row.uploaded):''}));
        paint();
        const ratings=await ladder;
        if (controller!==request) return;
        for (const row of rows) {
          const rating=ratings?.get(row.author);
          if (rating) {
            row.author=rating.username;
            row.score=`#${rating.rank} · ${rating.elo} Elo`;
          }
        }
      }
    } catch {
      if (controller===request) error=rows.length?'刷新失败，仍显示上次结果。':'读取队伍失败，请检查网络后重试或切换来源。';
    } finally {
      clearTimeout(timer);
      if (controller===request) {loading=false;paint();}
    }
  }

  function list() {
    const paste=isPaste();
    const results=rows.filter(row=>matchesTeam(row,selected,paste && codesOnly,data()));
    const chips=[...selected].map(id=>`<button data-public-remove="${escape(id)}" aria-label="移除${escape(name(data().species[id]))}">${escape(name(data().species[id]))} ×</button>`);
    const tabs=regs.map(r=>button(r.name.replace(/^Champions /,''),`data-public-reg="${r.key}"`,key===r.key));
    if (!tabs.length) tabs.push(button('VGCPastes','data-public-reg="latest"',paste));
    const hint=paste?'VGCPastes · 公开日期与赛事成绩':`Showdown${cap?' · 上限 '+cap+' 支':''} · 上传者天梯分`;
    return `<section class="panel public-filters">
      <div class="speed-chips">${button('双打','data-public-mode="doubles"',mode==='doubles')}${button('单打','data-public-mode="singles"',mode==='singles')}
      ${paste?button('仅有队伍码','data-public-codes',codesOnly):''}
      <button class="public-refresh" data-public-refresh ${loading?'disabled':''}>${loading?'读取中…':error?'重试':'刷新'}</button></div>
      ${mode==='doubles'?`<div class="speed-chips public-regs">${tabs.join('')}${button('Showdown','data-public-reg="showdown"',!paste)}</div>`:''}
      <div class="speed-chips"><button data-public-pick ${selected.size>=teamSize?'disabled':''}>＋ 添加宝可梦</button>${chips.join('')}
      ${chips.length?'<button data-public-clear>清空</button>':''}</div>
      ${!paste && showdownSession.state.available && cap===20?'<div class="speed-chips"><button data-showdown-account>登录或管理 Showdown 账号</button><small>登录后最多 200 支</small></div>':''}
      <div class="public-count"><small>${hint}</small><strong>${selected.size>1?'同时包含 · ':''}${results.length} 支</strong></div>
      </section>
      <p class="subtle" role="status">${error || (!results.length?(loading?'正在读取公开队伍…':rows.length?'没有匹配队伍，请减少筛选条件或切换赛制。':'该赛制暂时没有公开队伍。'):'')}</p>
      <div class="team-browse-list">${results.slice(0,limit).map(row=>card(row,null,rows.indexOf(row))).join('')}</div>
      ${results.length>limit?`<button class="public-more" data-public-more>加载更多 · 剩余 ${results.length-limit} 支</button>`:''}`;
  }

  function open(row) {
    scroll=window.scrollY;
    beforeDetail();
    notice='';
    detail={row};
    try {
      const snapshot=data();
      const missing=[];
      const sets=row.sets.map(set=>{
        const id=statsId(set.ability);
        if (!isPaste() || !id || snapshot.champions.abilities[id] || snapshot.national.abilities[id]) return set;
        missing.push(set.species+'（'+set.ability+'）');
        return {...set,ability:''};
      });
      if (missing.length) detail.warning='无法识别特性，预览和导入将使用图鉴默认特性：'+missing.join('、');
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
    const meta=[isPaste()?'VGCPastes · '+key.replace('champions-','').toUpperCase():'Showdown',row.date,
      row.event,row.score || '暂无成绩',row.player?'选手 '+row.player:'','分享人 '+(row.author || '未知'),
      row.pasteAuthor?'配置上传 '+row.pasteAuthor:''].filter(Boolean);
    return `<section class="panel public-info"><div class="speed-chips">${back}
      <button class="public-save" data-public-save ${!team || saved?'disabled':''}>${saved?'已导入本地':'导入到本地'}</button></div>
      <h2>${escape(row.name)}</h2><div class="public-meta">${meta.map(v=>`<small>${escape(v)}</small>`).join('')}</div>
      <div class="public-code">队伍码 <strong>${escape(row.code || '未公开')}</strong>${row.code?'<button data-public-copy>复制</button>':''}</div>
      ${detail.warning?`<p class="notice">${escape(detail.warning)}</p>`:''}
      ${row.incomplete?'<p class="subtle">部分性格或能力点未公开，缺失项按无修正性格或 0 点预览和导入。</p>':''}
      <p class="subtle" role="status">${escape(notice || detail.error)}</p></section>
      ${team?showcase(team,false,true):`<section class="panel">${row.sets.map(s=>`<p>${escape([s.species,s.item,s.ability,...s.moves].filter(Boolean).join(' · '))}</p>`).join('')}</section>`}`;
  }

  function render() {
    root.innerHTML=`<div class="public-search">${detail?details():list()}</div>`;
    animate(root);
    if (!started) void load();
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
    limit=batch;
    paint();
  }
  function click(button) {
    const d=button.dataset;
    if (d.publicMode || d.publicReg) {
      if (d.publicMode===mode || d.publicReg===key) return;
      if (d.publicMode) mode=d.publicMode;
      else key=d.publicReg==='latest'?'':d.publicReg;
      void load();
    } else if ('publicRefresh' in d) void load(true);
    else if ('publicPick' in d) pick();
    else if (d.publicRemove) select(d.publicRemove);
    else if ('publicClear' in d) {selected.clear();limit=batch;render();}
    else if ('publicCodes' in d) {codesOnly=!codesOnly;limit=batch;render();}
    else if ('publicMore' in d) {limit+=batch;render();}
    else if ('publicRow' in d) open(rows[Number(d.publicRow)]);
    else if ('teamFormSwitch' in d && detail?.team) {toggleForm(Number(d.teamFormSwitch),false,detail.team);render();}
    else if ('publicSave' in d && detail?.team) {
      try {
        const {id,changed,...fields}=detail.team;
        save(fields,detail.row);
        notice=changed?`已导入本地队伍，已转换 ${changed} 个对战形态。`:'已导入，可在队伍管理中查看。';
      } catch {notice='保存失败，请检查本地存储空间。';}
      render();
    } else if ('publicCopy' in d) {
      const status=root.querySelector('[role="status"]');
      void Promise.resolve().then(()=>navigator.clipboard.writeText(detail.row.code)).then(()=>{
        status.textContent='已复制队伍码。';
      }).catch(()=>{status.textContent='请长按队伍码手动复制。';});
    }
  }
  showdownSession.subscribe(reason=>{
    if (reason!=='closed' || isPaste()) return;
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
