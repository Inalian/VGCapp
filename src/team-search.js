import {showdownSession} from './showdown-session.js';
import {statsId} from './battle-data.js';
import {loadShowdownLadder,loadShowdownTeams,watchRating,prepareShowdownTeam} from './showdown-teams.js';
import {teamNameLimit,teamSize} from './teams.js';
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
  if (value) return '自报 '+value+' 分';
  const placement=/\btop\s+(\d{1,4})\s+(?:cart |showdown )?ladder\b/i.exec(source);
  return placement?'自报 Top '+placement[1]:'';
}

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
      score:text(row.rank) || reportedScore(row),code:/^[A-Z0-9]{10}$/.test(code)?code:'',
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

export function createTeamSearch({root,data,escape,name,animate,card,showcase,toggleForm,save,findSaved,scrollText,notify,pick,beforeDetail}) {
  const selected=new Set();
  let source='VGCPastes',mode='doubles',rows=[],detail,loading=false,error='';
  let cap=null,format,formats,checked=0,results=[],snapshotFormats,offlineRule=false;
  let codesOnly=false,controller,started=false,scroll=0,revision=0;
  const isPaste=()=>source==='VGCPastes';
  const active=()=>root.querySelector('.public-search');
  const paint=()=>{if (active()) render();};
  const back='<button data-public-back>返回列表</button>';
  const ruleName=()=>format?.name?.replace(/^\[[^\]]+\]\s*/,'') || '正在获取规则';
  const modeName=()=>mode==='singles'?'单打':'双打';

  async function load(refresh=false) {
    controller?.abort();
    const request=controller=new AbortController();
    const timer=setTimeout(()=>request.abort(),40000);
    const get=path=>fetch('/upstream/'+path,{cache:'no-store',signal:request.signal});
    async function json(path) {
      const response=await get('vgcpastes/'+path+'.json');
      if (!response.ok) throw Error('读取失败');
      return response.json();
    }
    started=loading=true;
    error='';
    if (!refresh) {rows=[];cap=null;}
    const previous=format;
    snapshotFormats=data().formats;
    format=formats?.[mode] || snapshotFormats?.[mode];
    paint();
    try {
      if (refresh || !formats || Date.now()-checked>900000) {
        const {loadChampionRankedFormats}=await import('./upstream.js');
        const timeout=AbortSignal.timeout(10000);
        const fresh=await loadChampionRankedFormats(path=>fetch('/upstream/'+path,{
          cache:'no-store',signal:AbortSignal.any([request.signal,timeout])
        }),snapshotFormats).catch(()=>null);
        if (controller!==request) return;
        offlineRule=!fresh;
        if (fresh) {formats=fresh;checked=Date.now();}
        else formats=formats || snapshotFormats;
      }
      if (controller!==request) return;
      format=formats?.[mode];
      if (!format || format.id!==previous?.id) {rows=[];cap=null;}
      if (!format) {error='暂时无法确认冠军实机规则，请刷新。';return;}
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
        const [teams,ratings]=await Promise.all([
          loadShowdownTeams(get,format.id,data(),{signal:request.signal,onLimit:n=>{if (controller===request) cap=n;}}),
          loadShowdownLadder(get,format.id).catch(()=>null),
        ]);
        if (controller!==request) return;
        rows=teams.map(row=>{
          const rating=ratings?.get(row.author);
          return {...row,date:Number.isFinite(row.uploaded)?dateFormat.format(row.uploaded):'',
            author:rating?.username || row.author,score:rating?'#'+rating.rank+' · '+rating.elo+' Elo':''};
        });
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
    results=rows.filter(row=>matchesTeam(row,selected,paste && codesOnly,data()));
    const chips=[...selected].map(id=>`<button data-public-remove="${escape(id)}" aria-label="移除${escape(name(data().species[id]))}">${escape(name(data().species[id]))} ×</button>`);
    const hint=offlineRule?'使用最近同步的规则':paste?'赛事成绩 / 作者自报':`上传者 Elo${cap?' · 上限 '+cap+' 支':''}`;
    return `<section class="panel public-filters">
      <div class="public-toolbar">
        <button data-public-source aria-label="切换数据源，当前${source}">${source}</button>
        <button data-public-mode aria-label="切换单双打，当前${modeName()}" ${paste?'disabled title="VGCPastes 仅支持双打"':''}>${modeName()}</button>
        <button data-public-refresh ${loading?'disabled':''}>刷新</button>
        <div class="public-rule">${scrollText(ruleName())}${scrollText(source+' · '+modeName())}</div>
      </div>
      <div class="speed-chips"><button data-public-pick ${selected.size>=teamSize?'disabled':''}>＋ 添加宝可梦</button>
      ${paste?`<button data-public-codes aria-pressed="${codesOnly}">仅有队伍码</button>`:showdownSession.state.available && cap===20?'<button data-showdown-account>登录 Showdown</button>':''}
      ${chips.length?'<button data-public-clear>清空</button>':''}${chips.join('')}</div>
      <div class="public-count"><small>${hint}</small><strong>${loading?'读取中…':(selected.size>1?'同时包含 · ':'')+results.length+' 支'}</strong></div>
      </section>
      <p class="subtle" role="status">${error || (!results.length && !loading?(rows.length?'没有匹配队伍，请减少筛选条件。':'该赛制暂时没有公开队伍。'):'')}</p>
      <div class="team-browse-list"></div>`;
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
    const field=(label,value,wide=false)=>`<div class="${wide?'wide':label==='上传者 Elo'?'public-elo':''}"><dt>${label}</dt><dd>${scrollText(value || '—')}</dd></div>`;
    const meta=[
      field('赛制',ruleName()),field('来源',source+' · '+modeName()),
      field('日期',row.date),field(isPaste()?'成绩':'上传者 Elo',row.score || '未提供'),
      field('分享人',row.author),isPaste()?field('选手',row.player):'',
      isPaste()?field('赛事',row.event,true):'',
      isPaste()?field('配置上传',row.pasteAuthor,true):'',
    ];
    const warnings=[detail.warning,row.incomplete?'部分性格或能力点未公开，缺失项按无修正性格或 0 点预览和导入。':'',detail.error].filter(Boolean);
    return `<section class="panel public-info"><div class="speed-chips">${back}
      <button class="public-save" data-public-save ${!team || saved?'disabled':''}>${saved?'已导入本地':'导入到本地'}</button></div>
      <h2>${scrollText(row.name)}</h2><dl class="public-meta">${meta.join('')}</dl>
      <div class="public-code">队伍码 <strong>${escape(row.code || '未公开')}</strong>${row.code?'<button data-public-copy>复制</button>':''}</div>
      ${warnings.map(w=>`<div class="subtle">${scrollText(w)}</div>`).join('')}</section>
      ${team?showcase(team,false,true):`<section class="panel">${row.sets.map(s=>scrollText([s.species,s.item,s.ability,...s.moves].filter(Boolean).join(' · '))).join('')}</section>`}`;
  }

  function render() {
    const entering=!active();
    root.innerHTML=`<div class="public-search">${detail?details():list()}</div>`;
    if (!detail && (!started || (entering && !loading && (snapshotFormats!==data().formats || Date.now()-checked>900000)))) {
      if (snapshotFormats!==data().formats) formats=null;
      void load();
      return;
    }
    if (detail && !isPaste()) watchRating(detail.row,root.querySelector('.public-info'),controller.signal);
    if (!detail) mountList(root.querySelector('.team-browse-list'),{
      rows:results,height:'9.25rem',draw:(row,i)=>card(row,null,i),visible:watchRating,
    });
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
    } else if ('publicRefresh' in d) void load(true);
    else if ('publicPick' in d) pick();
    else if (d.publicRemove) select(d.publicRemove);
    else if ('publicClear' in d) {selected.clear();render();}
    else if ('publicCodes' in d) {codesOnly=!codesOnly;render();}
    else if ('publicRow' in d) open(results[Number(d.publicRow)]);
    else if ('teamFormSwitch' in d && detail?.team) {toggleForm(Number(d.teamFormSwitch),false,detail.team);render();}
    else if ('publicSave' in d && detail?.team) {
      try {
        const {id,changed,...fields}=detail.team;
        save(fields,detail.row);
        button.textContent='已导入本地';
        button.disabled=true;
        if (changed) button.title=`已转换 ${changed} 个对战形态`;
      } catch {notify('保存失败，请检查本地存储空间。',true);}
    } else if ('publicCopy' in d) {
      const code=detail.row.code;
      void Promise.resolve().then(()=>navigator.clipboard.writeText(code)).catch(()=>{
        if (button.isConnected) notify('请长按队伍码手动复制。',true);
      });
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
