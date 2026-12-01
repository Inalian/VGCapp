import {championTeam, defaultTeamName, exportShowdownTeam, parseShowdownTeam, sameTeamMembers, startingTeamMember, teamAxes, teamNameLimit, teamSize} from './teams.js';
import {statsId} from './battle-data.js';
import {exportChampionShowdownTeam, loadShowdownLadder, loadShowdownTeams, prepareShowdownTeam, readChampionShowdownBackup, showdownTeamsSearch, showdownTeamSpecies, showdownTeambuilder} from './showdown-teams.js';

const storageKey='vgc-teams-v1';
const updatedTime=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short'});
const uploadTime=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const statLabels=['HP','攻击','防御','特攻','特防','速度'];
const browsePageSize=6;
const icon=(paths)=>`<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const editIcon=icon('<path d="M12 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h8M11 16l.7-4.3 6.7-6.7a1.4 1.4 0 0 1 2 2l-6.7 6.7L11 16Z"/>');
const exportIcon=icon('<path d="M12 15V3m-4 4 4-4 4 4M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>');
const deleteIcon=icon('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/>');

export function createTeamPage({root, dialog, data, escape, name, term, types, badge, stats, gender, editMember, notify, animate}) {
  let teams=[];
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved)) teams=saved.filter(team=>typeof team?.id==='string' && typeof team.name==='string' && Array.isArray(team.members));
  } catch { /* The page can still open without a previous saved roster. */ }
  let screen='list', activeId='';
  let draft, browseRequest, browseResults, preview, upload;
  let browseMode='doubles';
  let browseLimit=browsePageSize;
  const browseSpecies=new Set();
  const browseObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    if (entries.some(row=>row.isIntersecting && row.target.isConnected)) loadMoreTeams();
  },{root:dialog,rootMargin:'0px 0px 48px 0px'}):null;
  const active=()=>teams.find(team=>team.id===activeId);
  const dex=()=>data();
  const entry=member=>dex().species[member.id];
  const label=member=>member.nickname || (entry(member)?name(entry(member)):member.id);
  const source=team=>badge(championTeam(dex(),team.members)?'champions':'national');
  const resource=(table,id)=>dex().champions[table][id] || dex().national[table][id];
  const scrollText=(text,tag='span',title=text)=>`<span class="team-overflow result-name" title="${escape(title)}"><${tag}>${escape(text)}</${tag}></span>`;
  const back='<button type="button" data-team-back>返回</button>';

  function save(next) {
    localStorage.setItem(storageKey,JSON.stringify(next));
    teams=next;
  }

  function update(team,fields) {
    const previous=teams.find(row=>row.id===team.id);
    const next={...team,...fields,updated:Date.now()};
    if (previous && fields.members && !sameTeamMembers(previous.members,fields.members)) {
      delete next.code;
      delete next.sharer;
      delete next.showdown;
    }
    save(previous?teams.map(row=>row.id===team.id?next:row):[next,...teams]);
    return next;
  }

  function newTeam(teamName,fields={}) {
    return update({id:crypto.randomUUID(),name:teamName,members:[]},fields);
  }

  function nav(view,id=activeId) {
    draft=undefined;
    screen=view;
    activeId=id;
    render();
  }

  function memberGrid(team,editing) {
    const slots=Array.from({length:teamSize},(_,slot)=>{
      const member=team.members[slot];
      if (!member) return editing?`<button type="button" class="team-empty-slot team-add-slot" data-team-add="${slot}" aria-label="添加第 ${slot+1} 只宝可梦">+</button>`:
        '<div class="team-empty-slot" aria-hidden="true">—</div>';
      return `<div class="team-member-tile"><button type="button" data-team-member="${slot}" data-team-id="${escape(team.id)}">${scrollText(label(member), 'strong')}<span class="team-member-types">${entry(member)?types(entry(member)):''}</span></button>${editing?`<button type="button" class="team-remove-member" data-team-remove-member="${slot}" aria-label="移除${escape(label(member))}">×</button>`:''}</div>`;
    });
    return `<div class="team-grid">${slots.join('')}</div>`;
  }

  function list() {
    const sorted=[...teams].sort((a,b)=>b.updated-a.updated);
    if (draft && !sorted.some(team=>team.id===draft.id)) sorted.unshift(draft);
    return `<button type="button" class="team-add-bar" data-team-add-menu aria-haspopup="dialog"><span aria-hidden="true">＋</span> 新增队伍</button>
      <div class="team-list">${sorted.map(team=>{
        const editing=team.id===draft?.id;
        const saved=editing && teams.some(row=>row.id===team.id);
        const actions=editing?'<button type="button" data-team-cancel>取消</button><button type="submit" form="team-name-form">保存</button>':
          `<button type="button" class="team-card-icon" data-team-edit="${escape(team.id)}" aria-label="编辑${escape(team.name)}" title="编辑">${editIcon}</button>`;
        const tools=saved?`<div class="team-card-tools">
          <button type="button" class="team-card-icon" data-team-export aria-label="导出队伍" title="导出队伍" ${draft.members.some(Boolean)?'':'disabled'}>${exportIcon}</button>
          <button type="button" class="team-card-icon" data-team-delete aria-label="删除队伍" title="删除队伍">${deleteIcon}</button>
          </div>`:'';
        return `<article class="panel team-card">
        <div class="team-card-heading">${editing?`<form id="team-name-form"><input name="name" aria-label="队伍名称" maxlength="${teamNameLimit}" value="${escape(draft.name)}" required></form>`:
          `<button type="button" class="team-title" data-team-open="${escape(team.id)}">${scrollText(team.name,'strong')}</button>`}
          <div class="team-heading-actions">${editing?draft.badge:source(team)}${actions}</div>
        </div>${memberGrid(editing?draft:team,editing)}<div class="team-card-footer"><small class="team-updated">最后编辑 ${escape(updatedTime.format(team.updated))}</small>${tools}</div></article>`;
      }).join('') || '<p class="subtle">还没有队伍。</p>'}</div>`;
  }

  function showcase(team,online=false) {
    const cards=team.members.map(member=>{
      const nature=dex().natures[String(member.nature).toLowerCase()];
      const numbers=entry(member)?stats(member):{};
      const ability=term(resource('abilities',member.ability),'无特性');
      const abilityCharacters=[...ability];
      const abilityLabel=abilityCharacters.length>6?`${abilityCharacters.slice(0,5).join('')}…`:ability;
      const item=term(resource('items',member.item),'无道具');
      const moves=member.moves.map(id=>{
        const move=resource('moves',id);
        return `<div>${move?types({types:[move.type]}):''}${scrollText(term(move,id || '—'))}</div>`;
      });
      const values=teamAxes.map((axis,i)=>{
        const color=nature?.plus===axis?'nature-up':nature?.minus===axis?'nature-down':'';
        const points=member.points[axis] || 0;
        return `<div class="team-stat"><span class="${color}">${statLabels[i]}</span><b>${numbers[axis] ?? '—'}</b><meter min="0" max="32" value="${points}" aria-label="${statLabels[i]}能力点数"></meter><small>${points}</small></div>`;
      });
      return `<article class="team-showcase-member"><div class="team-member-summary">
        <div class="team-member-identity">${scrollText(label(member),'strong')}<span class="team-member-types">${entry(member)?types(entry(member)):''}</span></div>
        <div class="team-member-effects">${gender(member,entry(member))}${scrollText(abilityLabel,'span',ability)}${scrollText(item)}</div></div>
        <div class="team-member-details"><div class="team-move-grid" aria-label="招式">${moves.join('')}</div><div class="team-stat-grid" aria-label="能力">${values.join('')}</div></div></article>`;
    });
    const metadata=team.code || team.sharer?`<div class="team-share-meta"><small>${scrollText(`队伍码 ${team.code || '—'}`)}</small><small>${scrollText(`分享人 ${team.sharer || '—'}`)}</small></div>`:
      team.showdown?.author?`<div class="team-share-meta"><small>${scrollText(`上传者 ${team.showdown.author}`)}</small>${Number.isFinite(team.showdown.uploaded)?`<small>${scrollText(`上传 ${updatedTime.format(team.showdown.uploaded)}`)}</small>`:''}</div>`:'';
    const canUpload=team.members.length && championTeam(dex(),team.members);
    const actions=online?'<div class="team-dialog-actions"><button type="button" data-team-browse-back>取消</button><button type="button" data-team-browse-save>导入</button></div>':
      `<div class="team-showcase-actions">${back}${canUpload?'<button type="button" data-team-upload aria-haspopup="dialog">上传到 Showdown</button>':''}</div>`;
    return `<section class="panel team-showcase"><div class="team-card-heading team-showcase-heading"><div class="team-showcase-title"><h2${online?' id="team-workflow-title" tabindex="-1"':''}>${scrollText(team.name)}</h2>${metadata}</div><div class="team-heading-actions">${source(team)}</div></div>
      <div class="team-showcase-roster">${cards.join('') || '<p class="subtle">队伍暂时没有成员。</p>'}</div>${actions}</section>`;
  }

  const closeButton='<button type="button" data-team-dialog-close>取消</button>';
  const title=text=>`<h2 id="team-workflow-title" tabindex="-1">${text}</h2>`;
  const externalLink=(url,text)=>`<a class="team-showdown-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  function showDialog(content,focus='#team-workflow-title') {
    browseObserver?.disconnect();
    dialog.innerHTML=content;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
    dialog.querySelector(focus)?.focus({preventScroll:true});
    animate(dialog);
  }

  function openAddMenu() {
    resetBrowse();
    showDialog(`${title('新增队伍')}<div class="team-add-options">
      <button type="button" data-team-new>新建队伍</button><button type="button" data-team-text>使用配置文本导入队伍</button>
      <button type="button" disabled>使用队伍码导入队伍 <small>暂不可用</small></button><button type="button" data-team-browse>浏览Showdown队伍</button>
      <button type="button" data-team-my-showdown>导入我的 Showdown 队伍</button>
      </div><div class="team-dialog-actions">${closeButton}</div>`, '[data-team-new]');
  }

  function openTextImport() {
    showDialog(`${title('使用配置文本导入队伍')}<form id="team-text-import">
      <textarea aria-label="Showdown 配置" name="input" rows="8" maxlength="30000" placeholder="支持 Showdown 格式的队伍配置" required></textarea>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions">${closeButton}<button type="submit">确认</button></div></form>`, 'textarea');
  }

  function openShowdownBackup() {
    showDialog(`${title('导入我的 Showdown 队伍')}
      <p>在 Showdown 队伍编辑器导出可读备份（Readable），复制后粘贴到这里。只导入冠军实机赛制的队伍。</p>
      <p>${externalLink(showdownTeambuilder,'打开 Showdown 队伍编辑器')}</p>
      <form id="team-showdown-backup"><textarea aria-label="Showdown 可读备份" name="input" rows="7" maxlength="500000" placeholder="=== [赛制 ID] 队伍名称 ===" required></textarea>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions">${closeButton}<button type="submit">导入</button></div></form>`);
  }

  function importShowdownBackup(form) {
    const status=form.querySelector('[role="status"]');
    try {
      const {teams:entries,skipped,rejected}=readChampionShowdownBackup(dex(),String(new FormData(form).get('input')));
      const additions=[];
      const updated=Date.now();
      for (const {name,members,showdown} of entries) {
        const duplicate=[...teams,...additions].some(team=>team.name===name && sameTeamMembers(team.members,members));
        if (!duplicate) additions.push({id:crypto.randomUUID(),name,members,showdown,updated});
      }
      const report=[skipped?`跳过 ${skipped} 支其他赛制队伍`:'',rejected?`${rejected} 支配置无法导入`:'',
        entries.length>additions.length?`跳过 ${entries.length-additions.length} 支重复队伍`:''].filter(Boolean);
      if (!additions.length) {status.textContent=['暂无可导入的队伍',...report].join('，');return;}
      save([...additions,...teams]);
      dialog.close();
      showList();
      notify([`已导入 ${additions.length} 支冠军队伍`,...report].join('，'));
    } catch(error) {status.textContent=error.message;}
  }

  async function openUpload(team) {
    upload=undefined;
    showDialog(`${title('上传到 Showdown')}<p data-team-upload-loading role="status">正在读取当前冠军赛制……</p>
      <div class="team-dialog-actions">${closeButton}</div>`);
    const loading=dialog.querySelector('[data-team-upload-loading]');
    try {
      const {loadChampionRankedFormats}=await import('./upstream.js');
      const signal=AbortSignal.timeout(15000);
      const formats=await loadChampionRankedFormats(path=>fetch(`/upstream/${path}`,{cache:'no-store',signal}));
      if (!dialog.open || !loading.isConnected) return;
      const savedFormat=team.showdown?.format;
      const mode=savedFormat===formats.singles.id || savedFormat?.includes('championsbss')?'singles':'doubles';
      upload={team,formats,mode};
      showUpload();
    } catch {
      if (!dialog.open || !loading.isConnected) return;
      showDialog(`${title('上传到 Showdown')}<p role="status">读取当前冠军赛制失败。</p>
        <div class="team-dialog-actions">${closeButton}<button type="button" data-team-upload-retry>重试</button></div>`);
    }
  }

  function showUpload(focus) {
    const modes=Object.entries(upload.formats).map(([key,{id}])=>
      `<button type="button" data-team-upload-mode="${key}" aria-pressed="${key===upload.mode}">${escape(formatLabel(id))}</button>`).join('');
    showDialog(`${title('上传到 Showdown')}
      <p>复制配置后，在 Showdown 新建队伍并选择相同赛制。粘贴到该队伍的导入区，再选择「Account」保存到账户。</p>
      <div class="team-upload-modes" role="group" aria-label="冠军赛制">${modes}</div>
      <p class="team-dialog-status" role="status"></p>
      <div class="team-dialog-actions">${closeButton}${externalLink(showdownTeambuilder,'打开 Showdown')}<button type="button" data-team-copy-upload>复制配置</button></div>`,focus);
  }

  function formatLabel(format) {
    const rule=format.replace(/^gen[0-9]+champions/,'');
    const regulation=/^(?:vgc(\d{4})|bss)reg(m)([a-z]+)$/.exec(rule);
    if (!regulation) return `冠军 ${rule.toUpperCase()}`.trim();
    const [,year,series,version]=regulation;
    return `${year?`双打 VGC ${year}`:'单打 BSS'} · 规则 ${series.toUpperCase()}-${version.toUpperCase()}`;
  }

  function showBrowseList(focus,scroll=0) {
    showDialog(`<div class="team-browse-header"><div class="team-browse-title">${title('Showdown 公开队伍')}<button type="button" data-team-dialog-close>关闭</button></div>
      <div class="team-browse-filter"><input type="search" id="team-browse-search" aria-label="搜索并添加宝可梦" placeholder="搜索并添加宝可梦" autocomplete="off">
      <button type="button" data-team-browse-mode></button></div>
      <div class="team-browse-species"></div><div class="team-browse-matches" hidden></div></div>
      <p class="team-dialog-status subtle" data-team-browse-status role="status"></p>
      <div class="team-browse-list"></div>`);
    paintBrowseList();
    dialog.scrollTop=scroll;
    if (focus) dialog.querySelector(focus)?.focus({preventScroll:true});
  }

  function browseCard(team,ranking) {
    const roster=Array.from({length:teamSize},(_,slot)=>{
      const set=team.sets[slot];
      if (!set) return '<span class="team-browse-slot team-browse-empty" aria-hidden="true">—</span>';
      const pokemon=dex().species[statsId(set.species)];
      return `<span class="team-browse-slot">${scrollText(pokemon?name(pokemon):set.species)}<span class="team-member-types">${pokemon?types(pokemon):''}</span></span>`;
    }).join('');
    const author=ranking?.username || team.author;
    const rating=ranking?`<small class="team-browse-rank" title="上传者的当前 Showdown 天梯排名与积分">#${ranking.rank} · ${ranking.elo} Elo</small>`:'';
    const date=Number.isFinite(team.uploaded)?`<time datetime="${new Date(team.uploaded).toISOString()}" title="${escape(updatedTime.format(team.uploaded))}">${escape(uploadTime.format(team.uploaded))}</time>`:'';
    return `<button type="button" class="team-browse-card" data-team-browse-row="${team.id}">
      <span class="team-browse-heading">${scrollText(team.name,'strong')}<small>${author?scrollText(author):''}</small>${rating}${date}</span>
      <span class="team-browse-roster">${roster}</span></button>`;
  }

  function paintBrowseList() {
    const selected=[...browseSpecies];
    const mode=browseMode==='doubles'?'双打':'单打';
    const toggle=dialog.querySelector('[data-team-browse-mode]');
    toggle.textContent=mode;
    toggle.setAttribute('aria-label',`当前${mode}，切换到${browseMode==='doubles'?'单打':'双打'}`);
    dialog.querySelector('.team-browse-species').innerHTML=selected.map(id=>{
      const species=escape(name(dex().species[id]));
      return `<span class="speed-pin"><strong>${species}</strong><button type="button" data-team-browse-remove="${escape(id)}" aria-label="移除${species}">×</button></span>`;
    }).join('');
    const status=dialog.querySelector('[data-team-browse-status]');
    const {format,teams=[],rankings,failed}=browseResults[browseMode];
    status.textContent=failed?`${formatLabel(format.id)} · 读取失败`:(status.dataset.previewError || formatLabel(format.id));
    const matching=teams.filter(team=>{
      const roster=showdownTeamSpecies(dex(),team);
      return selected.every(id=>roster.has(id));
    });
    const rows=matching.slice(0,browseLimit).map(team=>browseCard(team,rankings?.get(team.author)));
    const empty=teams.length?'没有同时包含已选宝可梦的队伍。':`当前实机${mode}赛制暂无公开队伍。`;
    const more=matching.length>browseLimit;
    const footer=more?'<button type="button" data-team-browse-more>加载更多</button>':
      `<div class="team-browse-end">${teams.length>=20?'<small>Showdown 匿名浏览最多返回最新 20 支</small>':''}${externalLink(showdownTeamsSearch(format.id),'在 Showdown 查看更多')}<button type="button" data-team-browse>${failed?'重试':'刷新'}</button></div>`;
    const list=dialog.querySelector('.team-browse-list');
    browseObserver?.disconnect();
    list.innerHTML=(rows.join('') || (failed?'':`<p class="subtle">${empty}</p>`))+footer;
    if (more) browseObserver?.observe(list.querySelector('[data-team-browse-more]'));
    animate(dialog);
  }

  function loadMoreTeams() {
    if (!dialog.open || !dialog.querySelector('[data-team-browse-more]')) return;
    const scroll=dialog.scrollTop;
    browseLimit+=browsePageSize;
    paintBrowseList();
    dialog.scrollTop=scroll;
  }

  function paintBrowseMatches(input) {
    const query=input.value.normalize('NFKC').trim().toLowerCase();
    const matches=dialog.querySelector('.team-browse-matches');
    matches.hidden=!query;
    if (!query) {matches.replaceChildren();return;}
    const candidates=Object.entries(dex().species).filter(([id,entry])=>entry.champions && !browseSpecies.has(id) &&
      (`${name(entry)} ${entry.name}`.toLowerCase().includes(query) || /^#?\d+$/.test(query) && Number(query.replace('#',''))===entry.num));
    matches.innerHTML=candidates.slice(0,20).map(([id,entry])=>
      `<button type="button" data-team-browse-pick="${escape(id)}"><span>${escape(name(entry))}</span><span class="team-member-types">${types(entry)}</span></button>`
    ).join('') || '<p class="subtle">没有可添加的宝可梦。</p>';
  }

  async function browse() {
    const controller=new AbortController();
    browseRequest?.abort();
    browseRequest=controller;
    const timeout=setTimeout(()=>controller.abort(),30000);
    browseLimit=browsePageSize;
    showDialog(`${title('Showdown 公开队伍')}<p class="subtle" role="status">正在读取队伍……</p><div class="team-dialog-actions">${closeButton}</div>`);
    try {
      const get=path=>fetch(`/upstream/${path}`,{cache:'no-store',signal:controller.signal});
      const {loadChampionRankedFormats}=await import('./upstream.js');
      const formats=Object.entries(await loadChampionRankedFormats(get));
      const ladders=Promise.allSettled(formats.map(([,format])=>loadShowdownLadder(get,format.id)));
      const teams=await Promise.allSettled(formats.map(([,format])=>loadShowdownTeams(get,format.id)));
      if (browseRequest!==controller || !dialog.open) return;
      browseResults=Object.fromEntries(formats.map(([mode,format],index)=>[mode,{format,
        teams:teams[index].value,failed:teams[index].status==='rejected'}]));
      showBrowseList();
      const rankings=await ladders;
      if (browseRequest!==controller || !dialog.open) return;
      for (const [index,[mode]] of formats.entries()) browseResults[mode].rankings=rankings[index].value;
      if (dialog.querySelector('.team-browse-list')) paintBrowseList();
    } catch {
      if (browseRequest!==controller || !dialog.open) return;
      showDialog(`${title('Showdown 公开队伍')}<p class="team-dialog-status" role="status">读取队伍失败，请检查网络后重试。</p>
        <div class="team-dialog-actions">${closeButton}<button type="button" data-team-browse>重试</button></div>`);
    } finally {
      clearTimeout(timeout);
      if (browseRequest===controller) browseRequest=undefined;
    }
  }

  function importTeam(team) {
    newTeam(team.name,{members:team.members,showdown:team.showdown});
    dialog.close();
    showList();
    notify(team.changed?`已导入队伍，已转换 ${team.changed} 个对战形态`:'已导入队伍');
  }

  function confirmTeamAction(action) {
    const exporting=action==='export';
    showDialog(`${title(exporting?'导出队伍':'删除队伍')}
      <p>${exporting?'将当前配置以 Showdown 格式复制到剪贴板？':`确定删除「${escape(draft.name)}」？`}</p>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions">${closeButton}
      <button type="button" data-team-${action}-confirm>${exporting?'复制':'删除'}</button></div>`, '[data-team-dialog-close]');
  }

  async function copyTeam(button,getText,close=false) {
    const status=dialog.querySelector('[role="status"]');
    button.disabled=true;
    try {
      const text=getText();
      try {await navigator.clipboard.writeText(text);}
      catch {
        if (!dialog.open || !button.isConnected) return;
        let field=dialog.querySelector('.team-export-field');
        if (!field) {
          field=document.createElement('textarea');
          field.className='team-export-field';
          field.readOnly=true;
          field.rows=6;
          field.setAttribute('aria-label','Showdown 队伍配置');
          status.before(field);
        }
        field.value=text;
        field.focus({preventScroll:true});
        field.select();
        if (!document.execCommand('copy')) throw Error('无法自动复制，请手动复制已选中的配置。');
      }
      if (dialog.open && button.isConnected) {
        if (close) {dialog.close();notify('已复制 Showdown 队伍配置');}
        else status.textContent='已复制配置，可在 Showdown 队伍编辑器粘贴导入。';
      }
    } catch (error) {status.textContent=error.message;}
    finally {button.disabled=false;}
  }

  function render() {
    const team=active();
    root.innerHTML=screen==='show' && team?showcase(team):list();
    animate(root);
  }

  function showList() {nav('list','');}

  function confirmSharedEdit(team,proceed) {
    if (!team.code && !team.sharer) {proceed();return;}
    const dialog=document.createElement('dialog');
    dialog.className='team-shared-edit';
    dialog.setAttribute('aria-label','编辑带分享信息的队伍');
    dialog.innerHTML='<h2>编辑已分享队伍</h2><p>保存宝可梦配置或成员变更后，将移除原队伍码和分享人。仅修改队伍名称会保留这两项信息。</p><form method="dialog"><button value="cancel" autofocus>取消</button><button value="edit">继续编辑</button></form>';
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if (dialog.returnValue==='edit') proceed();
    },{once:true});
    root.append(dialog);
    dialog.showModal();
  }

  function editSlot(team,slot) {
    editMember(team.members[slot],member=>{
      if (!Number.isInteger(slot) || slot<0 || slot>=teamSize) return false;
      try {
        const normalized=startingTeamMember(dex(),member);
        const members=[...team.members];
        members[slot]=normalized.member;
        if (team===draft) draft.members=members;
        else update(team,{members});
        return normalized.from?`已将${name(dex().species[normalized.from])}保存为${label(normalized.member)}${normalized.member.item?`，携带${term(resource('items',normalized.member.item))}`:''}`:'已保存宝可梦';
      } catch(error) {notify(error.message,true);return false;}
    });
  }

  function click(button) {
    const d=button.dataset;
    try {
      if (draft && (d.teamAddMenu!==undefined || d.teamOpen || d.teamEdit)) {
        notify('请先保存或取消当前队伍的编辑');
        return true;
      }
      if (d.teamBack!==undefined) showList();
      else if (d.teamAddMenu!==undefined) openAddMenu();
      else if (d.teamOpen) nav('show',d.teamOpen);
      else if (d.teamUpload!==undefined && active()) void openUpload(active());
      else if (d.teamEdit) {
        const team=teams.find(team=>team.id===d.teamEdit);
        confirmSharedEdit(team,()=>startEditing(team));
      }
      else if (d.teamCancel!==undefined) {draft=undefined;render();}
      else if (d.teamExport!==undefined && draft?.members.some(Boolean)) confirmTeamAction('export');
      else if (d.teamDelete!==undefined && draft) confirmTeamAction('delete');
      else if (d.teamAdd!==undefined && draft && !draft.members[Number(d.teamAdd)]) editSlot(draft,Number(d.teamAdd));
      else if (d.teamMember!==undefined) {
        if (screen!=='list') return true;
        const team=draft?.id===d.teamId?draft:teams.find(row=>row.id===d.teamId);
        if (team===draft) editSlot(team,Number(d.teamMember));
        else confirmSharedEdit(team,()=>editSlot(team,Number(d.teamMember)));
      } else if (d.teamRemoveMember!==undefined && draft) {
        draft.members[Number(d.teamRemoveMember)]=null;
        render();
      } else return false;
    } catch(error) {notify(error.message,true);}
    return true;
  }

  function startEditing(team,{selectName=false}={}) {
    screen='list';
    draft={...team,members:[...team.members],badge:source(team)};
    render();
    const input=root.querySelector('#team-name-form input');
    input.focus({preventScroll:true});
    if (selectName) input.select();
    else input.setSelectionRange(input.value.length,input.value.length);
  }

  root.addEventListener('input',event=>{
    if (draft && event.target.form?.id==='team-name-form') draft.name=event.target.value;
  });

  root.addEventListener('submit',event=>{
    const form=event.target;
    if (form.id!=='team-name-form') return;
    event.preventDefault();
    const requestedName=String(new FormData(form).get('name')).trim().slice(0,teamNameLimit);
    if (!draft || !requestedName) {notify('请输入队伍名称',true);return;}
    try {
      const {badge,...team}=draft;
      update(team,{name:requestedName,members:team.members.filter(Boolean)});
      draft=undefined;
      render();notify('已保存队伍');
    } catch(error) {notify(error.message,true);}
  });

  function resetBrowse() {
    browseObserver?.disconnect();
    browseRequest?.abort();
    browseRequest=browseResults=preview=undefined;
    upload=undefined;
    browseMode='doubles';
    browseLimit=browsePageSize;
    browseSpecies.clear();
  }

  dialog.addEventListener('close',()=>{
    if (dialog.open) return;
    resetBrowse();
    dialog.replaceChildren();
  });

  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button || button.disabled) return;
    const d=button.dataset;
    if (d.teamDialogClose!==undefined) dialog.close();
    else if (d.teamNew!==undefined) {
      dialog.close();
      const now=new Date();
      startEditing({id:crypto.randomUUID(),name:defaultTeamName(now),members:[],updated:now.getTime()},{selectName:true});
    } else if (d.teamText!==undefined) openTextImport();
    else if (d.teamMyShowdown!==undefined) openShowdownBackup();
    else if (d.teamUploadRetry!==undefined && active()) void openUpload(active());
    else if (d.teamUploadMode && upload) {
      upload.mode=d.teamUploadMode;
      showUpload(`[data-team-upload-mode="${upload.mode}"]`);
    } else if (d.teamCopyUpload!==undefined && upload) {
      const {team,formats,mode}=upload;
      void copyTeam(button,()=>exportChampionShowdownTeam(dex(),team,formats[mode].id));
    }
    else if (d.teamExportConfirm!==undefined && draft) void copyTeam(button,()=>exportShowdownTeam(dex(),draft.members.filter(Boolean)),true);
    else if (d.teamDeleteConfirm!==undefined && draft) {
      try {
        save(teams.filter(team=>team.id!==draft.id));
        dialog.close();
        showList();
        notify('已删除队伍');
      } catch(error) {dialog.querySelector('[role="status"]').textContent=error.message;}
    }
    else if (d.teamBrowse!==undefined) void browse();
    else if (d.teamBrowseMode!==undefined) {
      browseMode=browseMode==='doubles'?'singles':'doubles';
      browseLimit=browsePageSize;
      dialog.querySelector('[data-team-browse-status]').dataset.previewError='';
      paintBrowseList();
    } else if (d.teamBrowseMore!==undefined) {
      loadMoreTeams();
    } else if (d.teamBrowsePick || d.teamBrowseRemove) {
      const search=dialog.querySelector('#team-browse-search');
      if (d.teamBrowsePick) {
        browseSpecies.add(d.teamBrowsePick);
        search.value='';
      } else browseSpecies.delete(d.teamBrowseRemove);
      browseLimit=browsePageSize;
      dialog.querySelector('[data-team-browse-status]').dataset.previewError='';
      paintBrowseList();
      paintBrowseMatches(search);
      search.focus({preventScroll:true});
    }
    else if (d.teamBrowseRow!==undefined) {
      try {
        const {teams,rankings}=browseResults[browseMode];
        const team=teams.find(row=>row.id===d.teamBrowseRow);
        const {id,format,author,uploaded}=team;
        preview={id,scroll:dialog.scrollTop,team:{...prepareShowdownTeam(dex(),team),
          showdown:{id,format,author:rankings?.get(author)?.username || author,uploaded}}};
        showDialog(showcase(preview.team,true));
      } catch(error) {
        const status=dialog.querySelector('[data-team-browse-status]');
        status.dataset.previewError=status.textContent=error.message;
      }
    } else if (d.teamBrowseBack!==undefined && preview) {
      const {id,scroll}=preview;
      preview=undefined;
      showBrowseList(`[data-team-browse-row="${id}"]`,scroll);
    } else if (d.teamBrowseSave!==undefined && preview) {
      try {importTeam(preview.team);}
      catch(error) {notify(error.message,true);}
    }
  });

  dialog.addEventListener('input',event=>{
    if (event.target.id==='team-browse-search') paintBrowseMatches(event.target);
  });

  dialog.addEventListener('keydown',event=>{
    if (event.target.id!=='team-browse-search' || event.key!=='Enter' || event.isComposing) return;
    event.preventDefault();
    dialog.querySelector('[data-team-browse-pick]')?.click();
  });

  dialog.addEventListener('submit',event=>{
    const form=event.target;
    if (form.id==='team-showdown-backup') {
      event.preventDefault();
      importShowdownBackup(form);
      return;
    }
    if (form.id!=='team-text-import') return;
    event.preventDefault();
    try {
      const input=String(new FormData(form).get('input')).trim();
      const name=/^=== (?:\[[^\]\r\n]+\]\s+)?([^\r\n]+?) ===/.exec(input)?.[1]?.trim().slice(0,teamNameLimit);
      const normalized=parseShowdownTeam(dex(),input).map(member=>startingTeamMember(dex(),member));
      importTeam({name:name || defaultTeamName(),members:normalized.map(row=>row.member),changed:normalized.filter(row=>row.from).length});
    } catch(error) {form.querySelector('[role="status"]').textContent=error.message;}
  });

  return {render,showList,click};
}
