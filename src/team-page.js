import {mountList} from './list-rail.js';
import {battleFormSwitchTarget, switchBattleFormState} from './battle-forms.js';
import {cleanFormatLabel} from './data-availability.js';
import {fullStatPoints, teamHasStatPoints} from './investment.js';
import {
  analyzeTeamBlindSpots,
  buildCoverageUsageMap,
  recommendBlindSpotPatches,
  resolveTeamCoverageMember,
  sortBlindSpotRecords,
} from './team-coverage.js';
import {championTeam, defaultTeamName, dexResource, duplicateTeamName, exportShowdownTeam, incompleteStatPointMembers, parseShowdownTeam, sameTeamMembers, startingTeamMember, teamAxes, teamNameLimit, teamSize} from './teams.js';
import {statsId} from './battle-data.js';
import {watchRating,loadShowdownLadder, loadShowdownTeams, prepareShowdownTeam} from './showdown-teams.js';

const storageKey='vgc-teams-v1';
const updatedTime=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short'});
const uploadTime=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const statLabels=['HP','攻击','防御','特攻','特防','速度'];
const coverageModeLabels={attack:'打击',defense:'防御',both:'双向'};
const coverageModeOrder=['attack','defense','both'];
const coverageSortLabels={usage:'使用率',num:'ID',type:'属性'};
const icon=(paths)=>`<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const searchIcon=icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
const editIcon=icon('<path d="M12 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h8M11 16l.7-4.3 6.7-6.7a1.4 1.4 0 0 1 2 2l-6.7 6.7L11 16Z"/>');
const exportIcon=icon('<path d="M12 15V3m-4 4 4-4 4 4M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>');
const copyIcon=icon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>');
const deleteIcon=icon('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/>');

export function createTeamPage({root, dialog, sortDialog, data, calcEngine, championCache, typeLabel, escape, name, term, types, badge, stats, gender, editMember, notify, animate, onChange, hideUninvested=()=>false}) {
  let teams=[];
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved)) teams=saved.filter(team=>typeof team?.id==='string' && typeof team.name==='string' && Array.isArray(team.members));
  } catch { /* The page can still open without a previous saved roster. */ }
  let screen='list', activeId='';
  let draft, browseRequest, browseResults, preview, pendingActionTeam, coverageState;
  let browseMode='doubles';
  const showcaseForms=new Map();
  const active=()=>teams.find(team=>team.id===activeId);
  const dex=()=>data();
  const entry=member=>dex().species[member.id];
  const label=member=>entry(member)?name(entry(member)):member.id;
  const source=team=>badge(championTeam(dex(),team.members)?'champions':'national');
  const resource=(table,id)=>dexResource(dex(),table,id);
  const scrollText=(text,tag='span',title=text)=>`<span class="team-overflow result-name" title="${escape(title)}"><${tag}>${escape(text)}</${tag}></span>`;
  const back='<button type="button" data-team-back>返回</button>';

  function save(next) {
    localStorage.setItem(storageKey,JSON.stringify(next));
    teams=next;
    onChange?.();
  }

  function update(team,fields) {
    const previous=teams.find(row=>row.id===team.id);
    const next={...team,...fields,updated:Date.now()};
    if (previous && fields.members && !sameTeamMembers(previous.members,fields.members)) {
      delete next.code;
      delete next.sharer;
      delete next.publicId;
      delete next.showdown;
    }
    save(previous?teams.map(row=>row.id===team.id?next:row):[next,...teams]);
    return next;
  }

  function newTeam(teamName,fields={}) {
    return update({id:crypto.randomUUID(),name:teamName,members:[]},fields);
  }

  function setView(view,id='') {
    draft=undefined;
    screen=view;
    activeId=id;
    showcaseForms.clear();
  }

  function nav(view,id=activeId) {
    setView(view,id);
    render();
  }

  function addMemberButton(team,slot) {
    return `<button type="button" class="team-empty-slot team-add-slot" data-team-add="${slot}" data-team-id="${escape(team.id)}" aria-label="添加第 ${slot+1} 只宝可梦">+</button>`;
  }

  function memberIdentity(pokemon,fallback) {
    return `<span class="team-member-identity">${scrollText(pokemon?name(pokemon):fallback,'strong')}<span class="team-member-types">${pokemon?types(pokemon):''}</span></span>`;
  }

  function memberGrid(team,editing) {
    const slots=Array.from({length:teamSize},(_,slot)=>{
      const member=team.members[slot];
      if (!member) return addMemberButton(team,slot);
      return `<div class="team-member-tile"><button type="button" data-team-member="${slot}" data-team-id="${escape(team.id)}">${memberIdentity(entry(member),member.id)}</button>${editing?`<button type="button" class="team-remove-member" data-team-remove-member="${slot}" aria-label="移除${escape(label(member))}">×</button>`:''}</div>`;
    });
    return `<div class="team-grid${editing?' is-editing':''}">${slots.join('')}</div>`;
  }

  function list() {
    const sorted=[...teams].sort((a,b)=>b.updated-a.updated);
    if (draft && !sorted.some(team=>team.id===draft.id)) sorted.unshift(draft);
    return `<button type="button" class="team-add-bar" data-team-add-menu aria-haspopup="dialog"><span aria-hidden="true">＋</span> 新增队伍</button>
      <div class="team-list">${sorted.map(team=>{
        const editing=team.id===draft?.id;
        const saved=editing && teams.some(row=>row.id===team.id);
        const hasMembers=team.members.some(Boolean);
        const actions=editing?'<button type="button" data-team-cancel>取消</button><button type="submit" form="team-name-form">保存</button>':
          `<button type="button" class="team-card-icon" data-team-coverage="${escape(team.id)}" aria-label="分析${escape(team.name)}盲点" title="打击与防御盲点" ${hasMembers?'':'disabled'}>${searchIcon}</button><button type="button" class="team-card-icon" data-team-edit="${escape(team.id)}" aria-label="编辑${escape(team.name)}" title="编辑">${editIcon}</button>`;
        const tools=saved?`<div class="team-card-tools">
          <button type="button" class="team-card-icon" data-team-export aria-label="导出队伍" title="导出队伍" ${draft.members.some(Boolean)?'':'disabled'}>${exportIcon}</button>
          <button type="button" class="team-card-icon" data-team-duplicate aria-label="复制队伍" title="复制队伍">${copyIcon}</button>
          <button type="button" class="team-card-icon" data-team-delete aria-label="删除队伍" title="删除队伍">${deleteIcon}</button>
          </div>`:'';
        const current=editing?draft:team;
        const unfilled=incompleteStatPointMembers(dex(),current.members);
        const pointsBadge=unfilled.length?`<span class="badge warn team-points-badge" title="${escape(`能力点数分配未满：${unfilled.map(label).join('、')}`)}">能力点数未满</span>`:'';
        return `<article class="panel team-card">
        <div class="team-card-heading">${editing?`<form id="team-name-form"><input name="name" aria-label="队伍名称" maxlength="${teamNameLimit}" value="${escape(draft.name)}" required></form>`:
          `<button type="button" class="team-title" data-team-open="${escape(team.id)}">${scrollText(team.name,'strong')}</button>`}
          <div class="team-heading-actions">${editing?draft.badge:source(team)}${actions}</div>
        </div>${memberGrid(current,editing)}<div class="team-card-footer"><small class="team-updated">最后编辑 ${escape(updatedTime.format(team.updated))}</small>${tools}${pointsBadge}</div></article>`;
      }).join('') || '<p class="subtle">还没有队伍。</p>'}</div>`;
  }

  function showcaseScope(team) {
    return championTeam(dex(),team.members)?'champions':'national';
  }

  function showcaseOrigin(member,scope) {
    const origin=member.formOrigin;
    return origin && dex().battleForms?.[scope]?.[member.id]?.includes(origin.id)?origin:undefined;
  }

  function showcaseFormTarget(viewMember,scope) {
    const d=dex();
    const origin=showcaseOrigin(viewMember,scope);
    return battleFormSwitchTarget({
      forms:d.battleForms?.[scope],
      requirements:d.battleFormRequirements?.[scope],
      species:d.species,
      current:viewMember,
      origin,
      available:id=>Boolean(d.species[id] && (scope==='national' || d.species[id].champions)),
      itemAvailable:id=>Boolean(id && (scope==='champions'?d.champions.items[id]?.available:d.national.items[id])),
    });
  }

  function showcase(team,online=false,search=false) {
    const scope=showcaseScope(team);
    const keyPrefix=online?'preview':team.id;
    const local=!online && !search;
    const cards=[],unfilled=[];
    for (const [slot,baseMember] of team.members.entries()) {
      if (!baseMember) continue;
      const member=showcaseForms.get(`${keyPrefix}:${slot}`) || baseMember;
      if (local && !fullStatPoints(dex(),member.points)) unfilled.push(label(member));
      const targetId=showcaseFormTarget(member,scope);
      const nature=dex().natures[String(member.nature).toLowerCase()];
      const numbers=entry(member)?stats(member):{};
      const ability=term(resource('abilities',member.ability),'无特性');
      const item=term(resource('items',member.item),'无道具');
      const box=targetId?'span':'div';
      const moves=member.moves.map(id=>{
        const move=resource('moves',id);
        return `<${box}>${move?types({types:[move.type]}):''}${scrollText(term(move,id || '—'))}</${box}>`;
      });
      const values=teamAxes.map((axis,i)=>{
        const color=nature?.plus===axis?'nature-up':nature?.minus===axis?'nature-down':'';
        const points=member.points[axis] || 0;
        return `<${box} class="team-stat"><span class="${color}">${statLabels[i]}</span><b>${numbers[axis] ?? '—'}</b><meter min="0" max="32" value="${points}" aria-label="${statLabels[i]}能力点数"></meter><small>${points}</small></${box}>`;
      });
      const inner=`<${box} class="team-member-summary">
        ${memberIdentity(entry(member),member.id)}
        <${box} class="team-member-effects">${gender(member,entry(member))}${scrollText(ability,'span',ability)}${scrollText(item)}</${box}></${box}>
        <${box} class="team-member-details"><${box} class="team-move-grid" aria-label="招式">${moves.join('')}</${box}><${box} class="team-stat-grid" aria-label="能力">${values.join('')}</${box}></${box}>`;
      if (targetId) {
        const hint=escape(`点击切换形态为${name(dex().species[targetId])}`);
        cards.push(`<button type="button" class="team-showcase-member team-form-switchable" data-team-form-switch="${slot}" aria-label="${escape(`切换${label(member)}形态为${name(dex().species[targetId])}`)}" title="${hint}">${inner}</button>`);
      } else {
        cards.push(`<article class="team-showcase-member">${inner}</article>`);
      }
    }
    const metadata=team.code || team.sharer?`<div class="team-share-meta"><small>${scrollText(`代码 ${team.code || '—'}`)}</small><small>${scrollText(`分享 ${team.sharer || '—'}`)}</small></div>`:
      team.showdown?.author?`<div class="team-share-meta"><small>${scrollText(`分享 ${team.showdown.author}`)}</small>${Number.isFinite(team.showdown.uploaded)?`<small>${scrollText(`日期 ${updatedTime.format(team.showdown.uploaded)}`)}</small>`:''}</div>`:'';
    const hasMembers=team.members.some(Boolean);
    const actions=search?'':online?'<div class="team-dialog-actions"><button type="button" data-team-browse-back>取消</button><button type="button" data-team-browse-save>导入</button></div>':
      `<div class="team-showcase-actions">${back}<div class="team-showcase-tools"><button type="button" data-team-export ${hasMembers?'':'disabled'}>导出</button><button type="button" data-team-delete>删除</button></div></div>`;
    const pointsNote=local && unfilled.length?`<p class="subtle team-points-note">能力点数分配未满：${escape(unfilled.join('、'))}</p>`:'';
    return `<section class="panel team-showcase">${search?'':`<div class="team-card-heading team-showcase-heading"><div class="team-showcase-title"><h2${online?' id="team-workflow-title" tabindex="-1"':''}>${scrollText(team.name)}</h2>${metadata}</div><div class="team-heading-actions">${source(team)}</div></div>`}${pointsNote}
      <div class="team-showcase-roster">${cards.join('') || '<p class="subtle">队伍暂时没有成员。</p>'}</div>${actions}</section>`;
  }

  const closeButton='<button type="button" data-team-dialog-close>取消</button>';
  const title=text=>`<h2 id="team-workflow-title" tabindex="-1">${text}</h2>`;
  function showDialog(content,focus='#team-workflow-title') {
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
      </div><div class="team-dialog-actions">${closeButton}</div>`, '[data-team-new]');
  }

  function openTextImport() {
    showDialog(`${title('使用配置文本导入队伍')}<form id="team-text-import">
      <textarea aria-label="Showdown 配置" name="input" rows="8" maxlength="30000" placeholder="支持 Showdown 格式的队伍配置" required></textarea>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions">${closeButton}<button type="submit">确认</button></div></form>`, 'textarea');
  }

  function showBrowseList(focus='[data-team-browse-mode]',scroll=0) {
    showDialog(`<div class="team-browse-header"><div class="team-browse-bar">
      <div class="team-browse-summary"><span id="team-workflow-title" class="team-browse-note">最新公开队伍</span><span class="team-browse-rule" data-team-browse-rule></span></div>
      <button type="button" data-team-browse-mode></button><button type="button" data-team-dialog-close>关闭</button>
      </div></div>

      <div class="team-browse-list"></div>`, focus);
    paintBrowseList();
    dialog.scrollTop=scroll;
    if (focus) dialog.querySelector(focus)?.focus({preventScroll:true});
  }

  function browseCard(team,ranking,index) {
    const roster=Array.from({length:teamSize},(_,slot)=>{
      const set=team.sets[slot];
      if (!set) return '<span class="team-browse-slot team-browse-empty" aria-hidden="true">—</span>';
      const pokemon=dex().species[statsId(set.species)];
      return `<span class="team-browse-slot">${memberIdentity(pokemon,set.species)}</span>`;
    }).join('');
    const author=ranking?.username || team.author || (index!==undefined?'未知上传者':'');
    const score=(index!==undefined && team.format?team.score?.replace(/ Elo$/,''):team.score) || (ranking?`#${ranking.rank} · ${ranking.elo} Elo`:'—');
    const rating=`<small class="team-browse-rank">${scrollText(score)}${team.selfReported?'<sup aria-label="自报">*</sup>':''}</small>`;
    const date=index!==undefined?`<time>${escape(team.date || '时间未知')}</time>`:Number.isFinite(team.uploaded)?`<time datetime="${new Date(team.uploaded).toISOString()}" title="${escape(updatedTime.format(team.uploaded))}">${escape(uploadTime.format(team.uploaded))}</time>`:'';
    const origin=team.format?'Showdown':team.event || team.player || 'VGCPastes';
    const code=!team.format && team.code?'<span class="badge ok" aria-label="有队伍码">码</span>':'';
    const heading=index===undefined
      ?`${scrollText(team.name,'strong')}<small>${author?scrollText(author):''}</small>${rating}${date}`
      :`${scrollText(team.name,'strong')}${rating}
        <small class="public-byline">${scrollText(author===origin?author:author+' · '+origin)}${code}${date}</small>`;
    return `<button type="button" class="team-browse-card" ${index===undefined?`data-team-browse-row="${team.id}"`:`data-public-row="${index}"`}>
      <span class="team-browse-heading">${heading}</span>
      <span class="team-browse-roster">${roster}</span></button>`;
  }

  function paintBrowseList() {
    const otherMode=browseMode==='doubles'?'singles':'doubles';
    if (!browseResults?.[browseMode]?.format && browseResults?.[otherMode]?.format) browseMode=otherMode;
    const mode=browseMode==='doubles'?'双打':'单打';
    const toggle=dialog.querySelector('[data-team-browse-mode]');
    toggle.textContent=mode;
    toggle.disabled=!browseResults?.[browseMode==='doubles'?'singles':'doubles']?.format;
    toggle.setAttribute('aria-label',`当前${mode}，切换到${browseMode==='doubles'?'单打':'双打'}`);
    const {format,teams:allTeams=[],rankings,failed,cap}=browseResults[browseMode] || {};
    const teams=hideUninvested()?allTeams.filter(team=>teamHasStatPoints(team.sets)):allTeams;
    dialog.querySelector('.team-browse-note').textContent=cap?`最近 ${teams.length} 支 · 上限 ${cap}`:'最新公开队伍';
    const ruleText=format?cleanFormatLabel(format)+(failed?' · 读取失败':''):'暂无已公布规则';
    dialog.querySelector('[data-team-browse-rule]').innerHTML=scrollText(ruleText);
    const list=dialog.querySelector('.team-browse-list');
    const scroll=dialog.scrollTop;
    list.innerHTML=teams.length || failed?'':`<p class="subtle">${allTeams.length?'没有包含能力点数配置的公开队伍。':`当前实机${mode}赛制暂无公开队伍。`}</p>`;
    if (teams.length) list.innerHTML=teams.map(team=>browseCard(team,rankings?.get(team.author))).join('');
    const signal=mountList(list,{scroller:dialog});
    teams.forEach((team,i)=>{
      if (!rankings?.has(team.author)) watchRating(team,list.children[i],signal);
    });
    list.insertAdjacentHTML('beforeend',`<div class="team-browse-end"><button type="button" data-team-browse>${failed?'重试':'刷新'}</button></div>`);
    dialog.scrollTop=scroll;
    animate(dialog);
  }

  async function browse() {
    const controller=new AbortController();
    browseRequest?.abort();
    browseRequest=controller;
    const timeout=setTimeout(()=>controller.abort(),30000);
    showDialog(`<p id="team-workflow-title" class="subtle" role="status" tabindex="-1">正在读取 Showdown 最新公开队伍……</p><div class="team-dialog-actions">${closeButton}</div>`);
    try {
      const get=path=>fetch(`/upstream/${path}`,{cache:'no-store',signal:controller.signal});
      const formats=Object.entries(dex()?.formats || {}).filter(([,format])=>format?.id);
      if (!formats.length) throw Error('暂无已公布规则');
      const ladders=Promise.allSettled(formats.map(([,format])=>loadShowdownLadder(get,format.id)));
      const caps={};
      const teams=await Promise.allSettled(formats.map(([mode,format])=>loadShowdownTeams(get,format.id,dex(),
        {signal:controller.signal,onLimit:limit=>{caps[mode]=limit;}})));
      if (browseRequest!==controller || !dialog.open) return;
      browseResults=Object.fromEntries(formats.map(([mode,format],index)=>[mode,{format,
        cap:caps[mode],teams:teams[index].value,failed:teams[index].status==='rejected'}]));
      showBrowseList();
      const rankings=await ladders;
      if (browseRequest!==controller || !dialog.open) return;
      for (const [index,[mode]] of formats.entries()) browseResults[mode].rankings=rankings[index].value;
      if (dialog.querySelector('.team-browse-list')) paintBrowseList();
    } catch {
      if (browseRequest!==controller || !dialog.open) return;
      showDialog(`<p id="team-workflow-title" class="team-dialog-status" role="status" tabindex="-1">读取队伍失败，请检查网络后重试。</p>
        <div class="team-dialog-actions">${closeButton}<button type="button" data-team-browse>重试</button></div>`, '[data-team-browse]');
    } finally {
      clearTimeout(timeout);
      if (browseRequest===controller) browseRequest=undefined;
    }
  }

  function importTeam(team) {
    newTeam(team.name,{members:team.members,showdown:team.showdown});
    dialog.close();
    showList();
  }

  function confirmTeamAction(action,team) {
    pendingActionTeam=team;
    const exporting=action==='export';
    showDialog(`${title(exporting?'导出队伍':'删除队伍')}
      <p>${exporting?'将当前配置以 Showdown 格式复制到剪贴板？':`确定删除「${escape(team.name)}」？`}</p>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions">${closeButton}
      <button type="button" data-team-${action}-confirm>${exporting?'复制':'删除'}</button></div>`, '[data-team-dialog-close]');
  }

  async function copyTeam(button,getText,close=false) {
    button.disabled=true;
    try {
      const text=getText();
      try {await navigator.clipboard.writeText(text);}
      catch {
        if (!dialog.open || !button.isConnected) return;
        const field=document.createElement('textarea');
        field.style.cssText='position:fixed;opacity:0;inset:0;pointer-events:none';
        field.readOnly=true;
        field.value=text;
        dialog.append(field);
        try {
          field.focus({preventScroll:true});
          field.select();
          if (!document.execCommand('copy')) throw Error('复制失败，请允许访问剪贴板后重试。');
        } finally {field.remove();}
      }
      if (close && dialog.open && button.isConnected) dialog.close();
    } catch (error) {notify(error.message,true);}
    finally {button.disabled=false;}
  }

  function render() {
    const team=active();
    root.innerHTML=screen==='show' && team?showcase(team):list();
    mountList(root.querySelector('.team-list'));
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
    if (!Number.isInteger(slot) || slot<0 || slot>=teamSize) return;
    editMember(team.members[slot],member=>{
      try {
        const normalized=startingTeamMember(dex(),member);
        const previous=teams.find(row=>row.id===team.id);
        const members=[...(previous?.members || [])];
        members[slot]=normalized.member;
        const saved=update(previous || {
          id:team.id,
          name:team.name.trim().slice(0,teamNameLimit) || defaultTeamName(new Date(),teams.map(row=>row.name)),
        },{members});
        if (draft?.id===saved.id) {
          draft.members[slot]=normalized.member;
          draft.badge=source(draft);
        }
        return normalized.from?`已将${name(dex().species[normalized.from])}保存为${label(normalized.member)}${normalized.member.item?`，携带${term(resource('items',normalized.member.item))}`:''}`:true;
      } catch(error) {notify(error.message,true);return false;}
    });
  }

  function toggleShowcaseForm(slot,online=false,external) {
    const team=external || (online?preview?.team:active());
    const baseMember=team?.members?.[slot];
    if (!team || !baseMember) return;
    const scope=showcaseScope(team);
    const keyPrefix=online?'preview':team.id;
    const cacheKey=`${keyPrefix}:${slot}`;
    const viewMember=showcaseForms.get(cacheKey) || baseMember;
    const targetId=showcaseFormTarget(viewMember,scope);
    if (!targetId) return;
    const origin=showcaseOrigin(viewMember,scope);
    const d=dex();
    const next=switchBattleFormState({
      forms:d.battleForms?.[scope],
      current:viewMember,
      origin,
      targetId,
      abilitiesFor:id=>{
        const targetEntry=d.species[id];
        return [...(targetEntry?.abilities || []),...((scope==='national' && targetEntry?.national?.abilities) || [])];
      },
    });
    if (next.id===baseMember.id && !next.formOrigin) showcaseForms.delete(cacheKey);
    else showcaseForms.set(cacheKey,{...baseMember,...next});
    if (external) return;
    if (online) {
      const scroll=dialog.scrollTop;
      showDialog(showcase(preview.team,true),`[data-team-form-switch="${slot}"]`);
      dialog.scrollTop=scroll;
    } else {
      render();
      root.querySelector(`[data-team-form-switch="${slot}"]`)?.focus({preventScroll:true});
    }
  }

  function click(button) {
    const d=button.dataset;
    try {
      if (draft && (d.teamAddMenu!==undefined || d.teamOpen || d.teamEdit || d.teamCoverage)) {
        notify('请先保存或取消当前队伍的编辑');
        return true;
      }
      const actionTarget=()=>draft || (screen==='show'?active():undefined);
      if (d.teamBack!==undefined) showList();
      else if (d.teamAddMenu!==undefined) openAddMenu();
      else if (d.teamOpen) nav('show',d.teamOpen);
      else if (d.teamCoverage) {
        const team=teams.find(row=>row.id===d.teamCoverage);
        if (team?.members.some(Boolean)) openCoverage(team);
      }
      else if (d.teamEdit) {
        const team=teams.find(team=>team.id===d.teamEdit);
        confirmSharedEdit(team,()=>startEditing(team));
      }
      else if (d.teamCancel!==undefined) {draft=undefined;render();}
      else if (d.teamExport!==undefined) {
        const target=actionTarget();
        if (target?.members.some(Boolean)) confirmTeamAction('export',target);
      }
      else if (d.teamDuplicate!==undefined && draft) {
        const sourceTeam=teams.find(row=>row.id===draft.id);
        if (sourceTeam) {
          const members=structuredClone(draft.members.filter(Boolean));
          const copyName=duplicateTeamName(draft.name.trim() || sourceTeam.name,teams.map(row=>row.name));
          const fields={members,...(sourceTeam.showdown?{showdown:structuredClone(sourceTeam.showdown)}:{})};
          newTeam(copyName,fields);
          draft=undefined;
          render();
        }
      }
      else if (d.teamDelete!==undefined) {
        const target=actionTarget();
        if (target) confirmTeamAction('delete',target);
      }
      else if (d.teamFormSwitch!==undefined && screen==='show') toggleShowcaseForm(Number(d.teamFormSwitch),false);
      else if (d.teamAdd!==undefined) {
        const slot=Number(d.teamAdd);
        const team=draft?.id===d.teamId?draft:teams.find(row=>row.id===d.teamId);
        if (team && !team.members[slot]) {
          if (team===draft) editSlot(team,slot);
          else confirmSharedEdit(team,()=>editSlot(team,slot));
        }
      }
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
      const previous=teams.find(row=>row.id===team.id);
      update(previous || team,{name:requestedName,members:team.members.filter(Boolean)});
      draft=undefined;
      render();
    } catch(error) {notify(error.message,true);}
  });

  function coverageTeam() {
    return coverageState && teams.find(row=>row.id===coverageState.teamId);
  }

  function getCoverageContext(team) {
    const {calcApi,moveEffectiveness}=calcEngine();
    const d=dex();
    const teamScope=showcaseScope(team);
    const generation=calcApi.Generations.get(coverageState.scope==='national' || teamScope==='national'?9:0);
    const slotsKey=[...coverageState.checkedSlots].sort((a,b)=>a-b).join(',');
    const nextKey=`${team.id}|${team.updated}|${slotsKey}|${coverageState.scope}|${coverageState.attackThreshold}`;
    if (coverageState.cacheKey!==nextKey) {
      const checkedMembers=[...coverageState.checkedSlots].sort((a,b)=>a-b).map(slot=>team.members[slot]).filter(Boolean);
      coverageState.cachedAnalysis=analyzeTeamBlindSpots({
        calcApi,
        moveEffectiveness,
        generation,
        snapshot:d,
        teamMembers:checkedMembers,
        scope:coverageState.scope,
        attackThreshold:coverageState.attackThreshold,
      });
      coverageState.cacheKey=nextKey;
    }
    const getUsage=buildCoverageUsageMap({
      snapshot:d,
      championCache:championCache?.(),
      scope:coverageState.scope,
      statsSource:coverageState.statsSource,
      mode:coverageState.battleMode,
    });
    const rawList=coverageState.cachedAnalysis.results.filter(row=>
      coverageState.mode==='attack'?row.isAttackBlind:
      coverageState.mode==='defense'?row.isDefenseBlind:
      (row.isAttackBlind || row.isDefenseBlind));
    const validIds=new Set(rawList.map(row=>row.id));
    for (const id of coverageState.selectedTargets) {
      if (!validIds.has(id)) coverageState.selectedTargets.delete(id);
    }
    const sorted=sortBlindSpotRecords(rawList,{
      sortBy:coverageState.sortBy,
      order:coverageState.sortOrder,
      getUsage,
      typeLabel,
    });
    return {d,teamScope,generation,moveEffectiveness,sorted,getUsage};
  }

  function coverageSubtitleText() {
    const scopeText=coverageState.scope==='national'?'全国图鉴':'冠军图鉴';
    const sourceText=(coverageState.scope==='national' || coverageState.statsSource==='showdown')?'Showdown':'实机';
    const battleText=coverageState.battleMode==='singles'?'单打':'双打';
    if (coverageState.sortBy==='usage') return `${scopeText} · ${sourceText}${battleText}`;
    const arrow=coverageState.sortOrder===1?'升序':'降序';
    return `${scopeText} · 按${coverageSortLabels[coverageState.sortBy]}${arrow}`;
  }

  function renderCoverageDialog({focus,preserveScroll=false}={}) {
    const team=coverageTeam();
    if (!team) {dialog.close();return;}
    const prevList=dialog.querySelector('.coverage-scroll-body');
    const scrollPos=preserveScroll && prevList?prevList.scrollTop:0;
    const {d,teamScope,generation,moveEffectiveness,sorted,getUsage}=getCoverageContext(team);
    dialog.classList.add('is-coverage-dialog');

    if (coverageState.view==='patch') {
      const checkedMembers=[...coverageState.checkedSlots].sort((a,b)=>a-b).map(slot=>team.members[slot]).filter(Boolean);
      const selectedRecords=sorted.filter(row=>coverageState.selectedTargets.has(row.id));
      const patches=recommendBlindSpotPatches({
        generation,
        moveEffectiveness,
        snapshot:d,
        mode:coverageState.mode,
        selectedTargets:selectedRecords,
        checkedTeamMembers:checkedMembers,
        scope:coverageState.scope,
        getUsage,
      });
      const scopeText=coverageState.scope==='national'?'全国图鉴':'冠军图鉴';
      const modeText=coverageState.mode==='attack'?'打击补盲':'防御补盲';
      const drawPatch=cand=>{
          const monName=name(cand.entry);
          const rateText=cand.usage!=null?`<small class="coverage-patch-rate">${cand.usage.toFixed(1)}%</small>`:'';
          const solvedChips=cand.solved.map(t=>`<span class="coverage-solved-chip">${escape(name(t.entry))}</span>`).join('');
          return `<article class="coverage-patch-card">
            <div class="coverage-patch-head">
              <div class="coverage-patch-identity">${scrollText(monName,'strong')}<span class="coverage-blind-types">${types(cand.entry)}</span></div>
              <div class="coverage-patch-meta">${rateText}<span class="badge game-badge ok">解决 ${cand.solved.length}/${selectedRecords.length}</span></div>
            </div>
            <div class="coverage-patch-solved" aria-label="可解决的盲点宝可梦">${solvedChips}</div>
          </article>`;
      };
      const cards=patches.length?'':'<p class="subtle coverage-empty">当前图鉴范围内没有仅靠本系属性即可解决所选盲点的候选宝可梦。</p>';

      dialog.innerHTML=`<div class="coverage-fixed-top">
        <div class="coverage-dialog-head">
          <div class="coverage-title-group">
            <h2 id="team-workflow-title" tabindex="-1">${modeText}建议</h2>
            <small class="coverage-subtitle">${escape(`${scopeText} · 已选 ${selectedRecords.length} 个盲点 · 含超级进化`)}</small>
          </div>
          <button type="button" data-coverage-patch-back>返回</button>
        </div>
      </div>
      <div class="coverage-scroll-body coverage-patch-list">${cards}</div>`;
      if (!dialog.open) dialog.showModal();
      const nextBody=dialog.querySelector('.coverage-scroll-body');
      mountList(nextBody,{rows:patches,draw:drawPatch,height:'5.25rem',scroller:nextBody});
      nextBody.scrollTop=scrollPos;
      if (focus) dialog.querySelector(focus)?.focus({preventScroll:true});
      animate(dialog);
      return;
    }

    const memberBoxes=Array.from({length:teamSize},(_,slot)=>{
      const member=team.members[slot];
      if (!member) return '<span class="loaded-team-item coverage-team-empty" aria-hidden="true">—</span>';
      const resolved=resolveTeamCoverageMember(d,member,teamScope);
      const mon=entry(resolved) || entry(member);
      const monName=mon?name(mon):resolved.id;
      const checked=coverageState.checkedSlots.has(slot);
      return `<button type="button" class="loaded-team-item coverage-team-slot" data-coverage-slot="${slot}" aria-pressed="${checked}" title="${escape(monName)}">${memberIdentity(mon,monName)}</button>`;
    }).join('');

    const arrow=coverageState.sortOrder===1?'↑':'↓';
    const sortBtnLabel=`排序 · ${coverageSortLabels[coverageState.sortBy]}${arrow}`;
    const modeBtnLabel=coverageModeLabels[coverageState.mode];
    const selCount=coverageState.selectedTargets.size;
    const canPatch=coverageState.mode!=='both' && selCount>0 && coverageState.checkedSlots.size>0;
    const patchLabel=coverageState.mode!=='both' && selCount>0?`补盲 (${selCount})`:'补盲';

    const allSelected=sorted.length>0 && sorted.every(row=>coverageState.selectedTargets.has(row.id));
    const thresholdChip=(coverageState.mode==='attack' || coverageState.mode==='both')
      ? `<button type="button" class="coverage-inline-chip" data-coverage-threshold title="切换打击盲点判定标准">${coverageState.attackThreshold===2?'无拔群 <2×':'被抵抗 <1×'}</button>`
      : '';
    const selectAllChip=(coverageState.mode!=='both' && sorted.length>0)
      ? `<button type="button" class="coverage-inline-chip" data-coverage-select-all>${allSelected?'取消全选':'全选'}</button>`
      : '';
    const statusLeft=coverageState.mode==='both'
      ? `<span class="coverage-legend"><b class="legend-attack">打击</b> · <b class="legend-defense">防御</b> · <b class="legend-both">双盲</b>（${sorted.length}）</span>`
      : `<span>${modeBtnLabel}盲点 ${sorted.length}${selCount?` · 已选 ${selCount}`:''}</span>`;

    let gridBody,drawTarget;
    if (!coverageState.checkedSlots.size) {
      gridBody='<p class="subtle coverage-empty">请至少勾选 1 只我方宝可梦。</p>';
    } else if (!sorted.length) {
      gridBody=`<p class="subtle coverage-empty">当前筛选条件下没有${modeBtnLabel}盲点宝可梦。</p>`;
    } else {
      drawTarget=row=>{
        const monName=name(row.entry);
        const typeCount=row.entry.types.length;
        if (coverageState.mode==='both') {
          const kindClass=row.isAttackBlind && row.isDefenseBlind?'is-blind-both':row.isAttackBlind?'is-blind-attack':'is-blind-defense';
          const kindText=row.isAttackBlind && row.isDefenseBlind?'打击+防御双盲点':row.isAttackBlind?'打击盲点':'防御盲点';
          return `<div class="coverage-blind-item ${kindClass}" data-type-count="${typeCount}" title="${escape(`${monName}（${kindText}）`)}"><span class="result-name coverage-blind-name"><strong>${escape(monName)}</strong></span><span class="coverage-blind-types">${types(row.entry)}</span></div>`;
        }
        const pressed=coverageState.selectedTargets.has(row.id);
        return `<button type="button" class="coverage-blind-item is-selectable" data-coverage-target="${escape(row.id)}" data-type-count="${typeCount}" aria-pressed="${pressed}" title="${escape(monName)}"><span class="result-name coverage-blind-name"><strong>${escape(monName)}</strong></span><span class="coverage-blind-types">${types(row.entry)}</span></button>`;
      };
      gridBody='<div class="coverage-blind-grid"></div>';
    }

    dialog.innerHTML=`<div class="coverage-fixed-top">
      <div class="coverage-dialog-head">
        <div class="coverage-title-group">
          <h2 id="team-workflow-title" tabindex="-1">${scrollText(team.name)}</h2>
          <small class="coverage-subtitle">${escape(coverageSubtitleText())}</small>
        </div>
        <button type="button" data-team-dialog-close>关闭</button>
      </div>
      <div class="loaded-team-grid coverage-team-grid" role="group" aria-label="参与盲点计算的我方宝可梦">${memberBoxes}</div>
      <div class="coverage-toolbar">
        <button type="button" data-coverage-open-sort aria-haspopup="dialog">${escape(sortBtnLabel)}</button>
        <button type="button" data-coverage-mode aria-label="当前${modeBtnLabel}模式，点击切换打击、防御或双向">${modeBtnLabel}</button>
        <button type="button" data-coverage-open-patch ${canPatch?'':'disabled'}>${escape(patchLabel)}</button>
      </div>
      <div class="coverage-meta-bar">${statusLeft}<span class="coverage-meta-chips">${thresholdChip}${selectAllChip}</span></div>
    </div>
    <div class="coverage-scroll-body">${gridBody}</div>`;
    if (!dialog.open) dialog.showModal();
    const nextBody=dialog.querySelector('.coverage-scroll-body');
    if (drawTarget) mountList(nextBody.firstElementChild,{rows:sorted,draw:drawTarget,height:'2.05rem',scroller:nextBody});
    nextBody.scrollTop=scrollPos;
    if (focus) dialog.querySelector(focus)?.focus({preventScroll:true});
    animate(dialog);
  }

  function updateCoverageTargetUI(sortedLength) {
    const selCount=coverageState.selectedTargets.size;
    const patchBtn=dialog.querySelector('[data-coverage-open-patch]');
    if (patchBtn) {
      patchBtn.disabled=coverageState.mode==='both' || selCount===0 || coverageState.checkedSlots.size===0;
      patchBtn.textContent=coverageState.mode!=='both' && selCount>0?`补盲 (${selCount})`:'补盲';
    }
    const statusText=dialog.querySelector('.coverage-meta-bar>span:first-child');
    if (statusText && coverageState.mode!=='both') {
      const modeBtnLabel=coverageModeLabels[coverageState.mode];
      statusText.textContent=`${modeBtnLabel}盲点 ${sortedLength}${selCount?` · 已选 ${selCount}`:''}`;
    }
    const selectAllBtn=dialog.querySelector('[data-coverage-select-all]');
    if (selectAllBtn) {
      selectAllBtn.textContent=(sortedLength>0 && selCount>=sortedLength)?'取消全选':'全选';
    }
  }

  function openCoverage(team) {
    resetBrowse();
    const nonEmpty=team.members.map((m,i)=>m?i:-1).filter(i=>i>=0);
    coverageState={
      teamId:team.id,
      view:'blindspots',
      checkedSlots:new Set(nonEmpty),
      mode:'attack',
      attackThreshold:2,
      sortBy:'usage',
      sortOrder:-1,
      scope:'champions',
      statsSource:'champions',
      battleMode:'doubles',
      selectedTargets:new Set(),
      cacheKey:'',
      cachedAnalysis:null,
      savedScroll:0,
    };
    renderCoverageDialog({focus:'#team-workflow-title'});
  }

  function renderCoverageSortDialog() {
    if (!sortDialog || !coverageState) return;
    const isNational=coverageState.scope==='national';
    const effectiveSource=isNational?'showdown':coverageState.statsSource;
    const sortButtons=Object.entries(coverageSortLabels).map(([key,lbl])=>{
      const active=coverageState.sortBy===key;
      const dir=active?(coverageState.sortOrder===1?' ↑':' ↓'):'';
      return `<button type="button" data-coverage-sort-by="${key}" aria-pressed="${active}">${lbl}${dir}</button>`;
    }).join('');
    sortDialog.innerHTML=`<div class="coverage-sort-head">
        <h2 id="team-coverage-sort-title">排序与筛选</h2>
        <button type="button" data-coverage-sort-close>关闭</button>
      </div>
      <div class="coverage-sort-body">
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">排序方式（再次点击切换升降序）</span>
          <div class="coverage-sort-row cols-3">${sortButtons}</div>
        </div>
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">图鉴范围</span>
          <div class="coverage-sort-row cols-2">
            <button type="button" data-coverage-scope="champions" aria-pressed="${!isNational}">冠军图鉴</button>
            <button type="button" data-coverage-scope="national" aria-pressed="${isNational}">全国图鉴</button>
          </div>
        </div>
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">使用率来源</span>
          <div class="coverage-sort-row cols-2">
            <button type="button" data-coverage-source="champions" aria-pressed="${effectiveSource==='champions'}" ${isNational?'disabled title="全国图鉴仅支持 Showdown 统计"':''}>冠军实机</button>
            <button type="button" data-coverage-source="showdown" aria-pressed="${effectiveSource==='showdown'}">Showdown</button>
          </div>
        </div>
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">使用率赛制</span>
          <div class="coverage-sort-row cols-2">
            <button type="button" data-coverage-battle="doubles" aria-pressed="${coverageState.battleMode==='doubles'}">双打</button>
            <button type="button" data-coverage-battle="singles" aria-pressed="${coverageState.battleMode==='singles'}">单打</button>
          </div>
        </div>
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">打击盲点标准</span>
          <div class="coverage-sort-row cols-2">
            <button type="button" data-coverage-atk-limit="2" aria-pressed="${coverageState.attackThreshold===2}">无拔群 (&lt;2×)</button>
            <button type="button" data-coverage-atk-limit="1" aria-pressed="${coverageState.attackThreshold===1}">被抵抗 (&lt;1×)</button>
          </div>
        </div>
      </div>`;
    if (!sortDialog.open) sortDialog.showModal();
  }

  function exitCoveragePatch() {
    if (!coverageState || coverageState.view!=='patch') return false;
    coverageState.view='blindspots';
    const saved=coverageState.savedScroll || 0;
    renderCoverageDialog({focus:'[data-coverage-open-patch]'});
    const body=dialog.querySelector('.coverage-scroll-body');
    if (body) body.scrollTop=saved;
    return true;
  }

  function resetBrowse() {
    browseRequest?.abort();
    browseRequest=browseResults=preview=undefined;
    browseMode='doubles';
    for (const key of showcaseForms.keys()) {
      if (key.startsWith('preview:')) showcaseForms.delete(key);
    }
  }

  dialog.addEventListener('close',()=>{
    if (dialog.open) return;
    if (sortDialog?.open) sortDialog.close();
    pendingActionTeam=undefined;
    coverageState=undefined;
    dialog.classList.remove('is-coverage-dialog');
    resetBrowse();
    dialog.replaceChildren();
  });

  if (sortDialog) {
    let sortBackdropPressed=false;
    sortDialog.addEventListener('pointerdown',event=>{
      sortBackdropPressed=event.target===sortDialog;
    });
    sortDialog.addEventListener('click',event=>{
      if (event.target===sortDialog) {
        event.preventDefault();
        if (sortBackdropPressed) sortDialog.close();
        return;
      }
      const button=event.target.closest('button');
      if (!button || button.disabled || !coverageState) return;
      const d=button.dataset;
      if (d.coverageSortClose!==undefined) {
        sortDialog.close();
        dialog.querySelector('[data-coverage-open-sort]')?.focus({preventScroll:true});
        return;
      }
      if (d.coverageSortBy) {
        const key=d.coverageSortBy;
        if (coverageState.sortBy===key) coverageState.sortOrder=-coverageState.sortOrder;
        else {
          coverageState.sortBy=key;
          coverageState.sortOrder=key==='num'?1:-1;
        }
      } else if (d.coverageScope) {
        coverageState.scope=d.coverageScope;
        if (d.coverageScope==='national') coverageState.statsSource='showdown';
      } else if (d.coverageSource) {
        if (coverageState.scope!=='national') coverageState.statsSource=d.coverageSource;
      } else if (d.coverageBattle) {
        coverageState.battleMode=d.coverageBattle;
      } else if (d.coverageAtkLimit) {
        coverageState.attackThreshold=Number(d.coverageAtkLimit);
      } else return;
      renderCoverageSortDialog();
      renderCoverageDialog({preserveScroll:false});
    });
  }

  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button || button.disabled) return;
    const d=button.dataset;
    if (d.teamDialogClose!==undefined) dialog.close();
    else if (d.teamNew!==undefined) {
      dialog.close();
      const now=new Date();
      startEditing({id:crypto.randomUUID(),name:defaultTeamName(now,teams.map(team=>team.name)),members:[],updated:now.getTime()},{selectName:true});
    } else if (d.teamText!==undefined) openTextImport();
    else if (d.teamExportConfirm!==undefined && pendingActionTeam) {
      const target=pendingActionTeam;
      void copyTeam(button,()=>exportShowdownTeam(dex(),target.members.filter(Boolean)),true);
    }
    else if (d.teamDeleteConfirm!==undefined && pendingActionTeam) {
      try {
        const targetId=pendingActionTeam.id;
        const deletingDraft=draft?.id===targetId;
        save(teams.filter(team=>team.id!==targetId));
        if (deletingDraft) draft=undefined;
        dialog.close();
        showList();
      } catch(error) {notify(error.message,true);}
    }
    else if (d.teamFormSwitch!==undefined && preview) toggleShowcaseForm(Number(d.teamFormSwitch),true);
    else if (d.teamBrowse!==undefined) void browse();
    else if (d.teamBrowseMode!==undefined) {
      browseMode=browseMode==='doubles'?'singles':'doubles';
      dialog.scrollTop=0;
      paintBrowseList();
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
        notify(error.message,true);
      }
    } else if (d.teamBrowseBack!==undefined && preview) {
      const {id,scroll}=preview;
      preview=undefined;
      showBrowseList(`[data-team-browse-row="${id}"]`,scroll);
    } else if (d.teamBrowseSave!==undefined && preview) {
      try {importTeam(preview.team);}
      catch(error) {notify(error.message,true);}
    } else if (coverageState) {
      if (d.coverageSlot!==undefined) {
        const slot=Number(d.coverageSlot);
        if (coverageState.checkedSlots.has(slot)) coverageState.checkedSlots.delete(slot);
        else coverageState.checkedSlots.add(slot);
        renderCoverageDialog({focus:`[data-coverage-slot="${slot}"]`,preserveScroll:false});
      } else if (d.coverageOpenSort!==undefined) {
        renderCoverageSortDialog();
      } else if (d.coverageMode!==undefined) {
        const idx=coverageModeOrder.indexOf(coverageState.mode);
        coverageState.mode=coverageModeOrder[(idx+1)%coverageModeOrder.length];
        coverageState.selectedTargets.clear();
        renderCoverageDialog({focus:'[data-coverage-mode]',preserveScroll:false});
      } else if (d.coverageThreshold!==undefined) {
        coverageState.attackThreshold=coverageState.attackThreshold===2?1:2;
        renderCoverageDialog({focus:'[data-coverage-threshold]',preserveScroll:false});
      } else if (d.coverageTarget) {
        const id=d.coverageTarget;
        if (coverageState.selectedTargets.has(id)) coverageState.selectedTargets.delete(id);
        else coverageState.selectedTargets.add(id);
        button.setAttribute('aria-pressed',String(coverageState.selectedTargets.has(id)));
        const team=coverageTeam();
        const sortedLength=team?getCoverageContext(team).sorted.length:0;
        updateCoverageTargetUI(sortedLength);
      } else if (d.coverageSelectAll!==undefined) {
        const team=coverageTeam();
        if (!team) return;
        const {sorted}=getCoverageContext(team);
        const allSelected=sorted.length>0 && sorted.every(row=>coverageState.selectedTargets.has(row.id));
        if (allSelected) coverageState.selectedTargets.clear();
        else for (const row of sorted) coverageState.selectedTargets.add(row.id);
        for (const item of dialog.querySelectorAll('[data-coverage-target]')) {
          item.setAttribute('aria-pressed',String(coverageState.selectedTargets.has(item.dataset.coverageTarget)));
        }
        updateCoverageTargetUI(sorted.length);
      } else if (d.coverageOpenPatch!==undefined && coverageState.mode!=='both' && coverageState.selectedTargets.size>0) {
        coverageState.savedScroll=dialog.querySelector('.coverage-scroll-body')?.scrollTop || 0;
        coverageState.view='patch';
        renderCoverageDialog({focus:'#team-workflow-title',preserveScroll:false});
      } else if (d.coveragePatchBack!==undefined) {
        exitCoveragePatch();
      }
    }
  });

  dialog.addEventListener('submit',event=>{
    const form=event.target;
    if (form.id!=='team-text-import') return;
    event.preventDefault();
    try {
      const input=String(new FormData(form).get('input')).trim();
      const name=/^=== (?:\[[^\]\r\n]+\]\s+)?([^\r\n]+?) ===/.exec(input)?.[1]?.trim().slice(0,teamNameLimit);
      const normalized=parseShowdownTeam(dex(),input).map(member=>startingTeamMember(dex(),member));
      importTeam({name:name || defaultTeamName(new Date(),teams.map(team=>team.name)),members:normalized.map(row=>row.member),changed:normalized.filter(row=>row.from).length});
    } catch(error) {notify(error.message,true);}
  });

  function handleBack() {
    if (sortDialog?.open) {sortDialog.close();return true;}
    const sharedDialog=root.querySelector('.team-shared-edit[open]');
    if (sharedDialog) {sharedDialog.close('cancel');return true;}
    if (dialog.open) {
      if (coverageState?.view==='patch') return exitCoveragePatch();
      if (preview) {
        const {id,scroll}=preview;
        preview=undefined;
        for (const key of showcaseForms.keys()) {
          if (key.startsWith('preview:')) showcaseForms.delete(key);
        }
        showBrowseList(`[data-team-browse-row="${id}"]`,scroll);
        return true;
      }
      dialog.close();
      return true;
    }
    if (screen==='show' && active()) {showList();return true;}
    if (draft) {draft=undefined;render();return true;}
    return false;
  }

  return {memberIdentity,searchTools:{card:browseCard,showcase,toggleForm:toggleShowcaseForm,
      save:({name,...fields},row)=>newTeam(name,{...fields,publicId:row.id}),
      findSaved:row=>teams.some(team=>team.publicId===row.id || (row.format && team.showdown?.id===row.id))},
    render,showList,click,setView,handleBack,isShowcase:()=>screen==='show' && Boolean(active()),
    isEditing:()=>Boolean(draft),viewTeamId:()=>screen==='show' && active()?active().id:'',
    getTeams:()=>[...teams].sort((a,b)=>b.updated-a.updated),getTeam:id=>teams.find(team=>team.id===id),openTeam:id=>nav('show',id)};
}
