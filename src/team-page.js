import {mountList} from './list-rail.js';
import {battleFormSwitchTarget, switchBattleFormState} from './battle-forms.js';
import {publicTeamMeta,localTeamOrigin} from './team-origin.js';
import {usableChampionRanking} from './data-availability.js';
import {showdownContext} from './usage-cache.js';
import {fullStatPoints,scopedSpecies} from './investment.js';
import {
  analyzeTeamBlindSpots,
  buildCoverageUsageMap,
  recommendTypePatches,
  resolveTeamCoverageMember,
  sortBlindSpotRecords,
} from './team-coverage.js';
import {normalizeTeam, teamScope, defaultTeamName, dexResource, duplicateTeamName, exportShowdownTeam, incompleteStatPointMembers, parseTeamText, sameTeamMembers, startingTeamMember, teamAxes, teamNameLimit, teamSize} from './teams.js';
import {statsId} from './battle-data.js';

const storageKey='vgc-teams-v1';
const updatedTime=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short'});
const statLabels=['HP','攻击','防御','特攻','特防','速度'];
const coverageModeLabels={attack:'打击面',defense:'防御面'};
const coverageModeOrder=['attack','defense'];
const coverageSortLabels={usage:'使用率',multiplier:'倍率',type:'属性'};
const coveragePatchTabs={moves:'招式',pokemon:'宝可梦'};
const icon=(paths)=>`<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const searchIcon=icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>');
const editIcon=icon('<path d="M12 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h8M11 16l.7-4.3 6.7-6.7a1.4 1.4 0 0 1 2 2l-6.7 6.7L11 16Z"/>');
const exportIcon=icon('<path d="M12 15V3m-4 4 4-4 4 4M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>');
const copyIcon=icon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>');
const deleteIcon=icon('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/>');

export function createTeamPage({root, dialog, sortDialog, data, calcEngine, championCache, typeLabel, escape, name, term, types, badge, stats, gender, editMember, notify, animate, onChange, patchMoveMinUsage=()=>10}) {
  let teams=[];
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved)) teams=saved.filter(team=>typeof team?.id==='string' && typeof team.name==='string' && Array.isArray(team.members));
  } catch { /* The page can still open without a previous saved roster. */ }
  let screen='list', activeId='';
  let draft, pendingActionTeam, coverageState;
  const showcaseForms=new Map();
  const active=()=>teams.find(team=>team.id===activeId);
  const dex=()=>data();
  const entry=member=>dex().species[member.id];
  const label=member=>entry(member)?name(entry(member)):member.id;
  const source=team=>badge(teamScope(dex(),team));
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
    const next=normalizeTeam(dex(),{...team,...fields,updated:Date.now()});
    if (previous && fields.members && !sameTeamMembers(previous.members,fields.members)) {
      delete next.code;
      delete next.sharer;
      delete next.publicId;
      delete next.showdown;
      delete next.origin;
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
    return teamScope(dex(),team);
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

  function showcase(team,search=false) {
    const scope=showcaseScope(team);
    const keyPrefix=team.id;
    const local=!search;
    const cards=[],unfilled=[];
    for (const [slot,baseMember] of team.members.entries()) {
      if (!baseMember) continue;
      const member=showcaseForms.get(`${keyPrefix}:${slot}`) || baseMember;
      if (local && !fullStatPoints(dex(),member.points)) unfilled.push(label(member));
      const targetId=showcaseFormTarget(member,scope);
      const nature=dex().natures[String(member.nature).toLowerCase()];
      const numbers=entry(member)?stats(member,scope):{};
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
    const origin=local && localTeamOrigin(team,dex().formats);
    const metadata=origin?`<section class="panel public-info team-origin" aria-label="队伍来源">${publicTeamMeta(origin,scrollText,team.code)}</section>`:'';
    const hasMembers=team.members.some(Boolean);
    const actions=search?'':
      `<div class="team-showcase-actions">${back}<div class="team-showcase-tools"><button type="button" data-team-export ${hasMembers?'':'disabled'}>导出</button><button type="button" data-team-delete>删除</button></div></div>`;
    const pointsNote=unfilled.length===1?`<p class="subtle team-points-note">能力点数分配未满：${escape(unfilled[0])}</p>`:
      unfilled.length?`<div class="subtle team-points-note">能力点数分配未满<ul class="detail-rows">${unfilled.map(mon=>`<li>${scrollText(mon)}</li>`).join('')}</ul></div>`:'';
    return `${metadata}<section class="panel team-showcase">${search?'':`<div class="team-card-heading team-showcase-heading"><h2>${scrollText(team.name)}</h2><div class="team-heading-actions">${source(team)}</div></div>`}${pointsNote}
      <div class="team-showcase-roster">${cards.join('') || '<p class="subtle">队伍暂时没有成员。</p>'}</div>${actions}</section>`;
  }

  const title=text=>`<div class="editor-bar dialog-heading"><h2 id="team-workflow-title" tabindex="-1">${text}</h2>
    <button type="button" data-team-dialog-close>关闭</button></div>`;
  function showDialog(content,focus='#team-workflow-title') {
    dialog.classList.add('option-dialog');
    dialog.innerHTML=content;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
    dialog.querySelector(focus)?.focus({preventScroll:true});
    animate(dialog);
  }

  function openAddMenu() {
    showDialog(`${title('新增队伍')}<div class="option-body team-add-options">
      <button type="button" data-team-new>新建队伍</button><button type="button" data-team-text>导入配置文本</button>
      </div>`, '[data-team-new]');
  }

  function openTextImport() {
    showDialog(`${title('导入配置文本')}<form id="team-text-import" class="option-body">
      <fieldset><legend>图鉴范围</legend><div class="option-row">
        <label><input type="radio" name="scope" value="auto" checked>自动识别</label>
        <label><input type="radio" name="scope" value="national">全国图鉴</label>
      </div></fieldset>
      <small>按 50 级和能力点数导入，不保留特殊个体值。全国队伍识别有误时可手动指定图鉴。</small>
      <textarea aria-label="Showdown 配置" name="input" rows="8" maxlength="30000" placeholder="支持 Showdown 格式的队伍配置" required></textarea>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions"><button type="submit">导入</button></div></form>`, 'textarea');
  }

  function browseCard(team,index) {
    const roster=Array.from({length:teamSize},(_,slot)=>{
      const set=team.sets[slot];
      if (!set) return '<span class="team-browse-slot team-browse-empty" aria-hidden="true">—</span>';
      const pokemon=dex().species[statsId(set.species)];
      return `<span class="team-browse-slot">${memberIdentity(pokemon,set.species)}</span>`;
    }).join('');
    const author=team.author || '未知上传者';
    const score=(team.format?team.score?.replace(/ Elo$/,''):team.score) || '—';
    const rating=`<small class="team-browse-rank">${scrollText(score)}${team.selfReported?'<sup aria-label="自报">*</sup>':''}</small>`;
    const date=`<time>${escape(team.date || '时间未知')}</time>`;
    const origin=team.format?'Showdown':team.event || team.player || 'VGCPastes';
    const code=!team.format && team.code?'<span class="badge ok" aria-label="有队伍码">码</span>':'';
    const heading=`${scrollText(team.name,'strong')}${rating}
        <small class="public-byline">${scrollText(author===origin?author:author+' · '+origin)}${code}${date}</small>`;
    return `<button type="button" class="team-browse-card" data-public-row="${index}">
      <span class="team-browse-heading">${heading}</span>
      <span class="team-browse-roster">${roster}</span></button>`;
  }

  function importTeam(team) {
    newTeam(team.name,{scope:team.scope,members:team.members});
    dialog.close();
    showList();
  }

  function confirmTeamAction(action,team) {
    pendingActionTeam=team;
    const exporting=action==='export';
    const warning=showcaseScope(team)==='national'?'全国配置可能不符合正作赛制。':'';
    showDialog(`${title(exporting?'导出队伍':'删除队伍')}<div class="option-body">
      <span>${exporting?'将队伍配置复制到剪贴板？'+warning:`确定删除「${escape(team.name)}」？`}</span>
      <p class="team-dialog-status" role="status"></p><div class="team-dialog-actions">
      <button type="button" data-team-${action}-confirm>${exporting?'复制':'删除'}</button></div></div>`, '[data-team-dialog-close]');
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
    if (!team.code && !team.sharer && !team.origin && !team.showdown) {proceed();return;}
    const dialog=document.createElement('dialog');
    dialog.className='team-shared-edit option-dialog';
    dialog.setAttribute('aria-label','编辑带分享信息的队伍');
    dialog.innerHTML=`<div class="editor-bar dialog-heading"><h2>编辑已分享队伍</h2>
      <form method="dialog"><button value="cancel" autofocus>关闭</button></form></div>
      <form method="dialog" class="option-body">修改成员或配置后，队伍来源信息将被移除。仅改名会保留来源信息。
        <div class="team-dialog-actions"><button value="edit">继续编辑</button></div></form>`;
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if (dialog.returnValue==='edit') proceed();
    },{once:true});
    root.append(dialog);
    dialog.showModal();
  }

  function editSlot(team,slot) {
    if (!Number.isInteger(slot) || slot<0 || slot>=teamSize) return;
    editMember(team.members[slot],showcaseScope(team),(member,scope)=>{
      try {
        const normalized=startingTeamMember(dex(),member,scope);
        const previous=teams.find(row=>row.id===team.id);
        const members=[...(previous?.members || [])];
        members[slot]=normalized.member;
        const saved=update(previous || {
          id:team.id,
          name:team.name.trim().slice(0,teamNameLimit) || defaultTeamName(new Date(),teams.map(row=>row.name)),
        },{members,scope});
        if (draft?.id===saved.id) {
          draft.scope=saved.scope;
          draft.members[slot]=normalized.member;
          draft.badge=source(draft);
        }
        return normalized.from?`已将${name(dex().species[normalized.from])}保存为${label(normalized.member)}${normalized.member.item?`，携带${term(resource('items',normalized.member.item))}`:''}`:true;
      } catch(error) {notify(error.message,true);return false;}
    });
  }

  function toggleShowcaseForm(slot,external) {
    const team=external || active();
    const baseMember=team?.members?.[slot];
    if (!team || !baseMember) return;
    const scope=showcaseScope(team);
    const cacheKey=`${team.id}:${slot}`;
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
    render();
    root.querySelector(`[data-team-form-switch="${slot}"]`)?.focus({preventScroll:true});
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
          const fields={members,scope:showcaseScope(draft)};
          newTeam(copyName,fields);
          draft=undefined;
          render();
        }
      }
      else if (d.teamDelete!==undefined) {
        const target=actionTarget();
        if (target) confirmTeamAction('delete',target);
      }
      else if (d.teamFormSwitch!==undefined && screen==='show') toggleShowcaseForm(Number(d.teamFormSwitch));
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

  function coverageSources() {
    const {scope,battleMode}=coverageState;
    const available=mode=>[
      ...(scope==='champions' && usableChampionRanking(dex(),championCache?.(),mode)?.rankings.some(r=>r.rank>0)?['champions']:[]),
      ...(showdownContext(dex(),scope,mode).report?['showdown']:[]),
    ];
    const sources=available(battleMode);
    if (!sources.includes(coverageState.statsSource)) coverageState.statsSource=sources[0];
    const fallback=!sources.length && coverageState.preferredSort==='usage';
    coverageState.sortBy=fallback?'multiplier':coverageState.preferredSort;
    coverageState.sortOrder=fallback?(coverageState.mode==='attack'?1:-1):coverageState.preferredOrder;
    return sources;
  }

  function getCoverageContext(team) {
    coverageState.scope=showcaseScope(team);
    coverageSources();
    const {generationFor,calcApi,moveEffectiveness}=calcEngine();
    const d=dex();
    const currentScope=coverageState.scope;
    const generation=generationFor(currentScope);
    const slotsKey=[...coverageState.checkedSlots].sort((a,b)=>a-b).join(',');
    const nextKey=`${team.id}|${team.updated}|${slotsKey}|${currentScope}|${coverageState.attackThreshold}|${coverageState.battleMode}|${generation.num}`;
    if (coverageState.cacheKey!==nextKey || coverageState.snapshot!==d || coverageState.api!==calcApi) {
      coverageState.snapshot=d;
      coverageState.api=calcApi;
      const checkedMembers=[...coverageState.checkedSlots].sort((a,b)=>a-b).map(slot=>team.members[slot]).filter(Boolean);
      coverageState.cachedAnalysis=analyzeTeamBlindSpots({
        calcApi,
        moveEffectiveness,
        generation,
        snapshot:d,
        teamMembers:checkedMembers,
        scope:currentScope,
        battleMode:coverageState.battleMode,
        attackThreshold:coverageState.attackThreshold,
      });
      coverageState.cacheKey=nextKey;
    }
    const getUsage=!coverageState.statsSource?()=>null:buildCoverageUsageMap({
      snapshot:d,
      championCache:championCache?.(),
      scope:currentScope,
      statsSource:coverageState.statsSource,
      mode:coverageState.battleMode,
    });
    const {results,defense,compiledTeam}=coverageState.cachedAnalysis;
    const rows=coverageState.mode==='defense'?defense:results;
    const blind=row=>coverageState.mode==='defense'?row.isDefenseBlind:row.isAttackBlind;
    const gaps=compiledTeam.length?rows.filter(blind):[];
    const rawList=coverageState.showAll?rows:gaps;
    const validIds=new Set(gaps.map(row=>row.id));
    for (const id of coverageState.selectedTargets) {
      if (!validIds.has(id)) coverageState.selectedTargets.delete(id);
    }
    const sorted=sortBlindSpotRecords(rawList,{
      sortBy:coverageState.sortBy,
      order:coverageState.sortOrder,
      getUsage,
      typeLabel,
    });
    return {d,teamScope:currentScope,calcApi,generation,moveEffectiveness,sorted,getUsage,gaps,blind,total:rows.length,compiledTeam};
  }

  function coverageSubtitleText() {
    const scopeText=coverageState.scope==='national'?'全国图鉴':'冠军图鉴';
    const sourceText=coverageState.statsSource==='showdown'?'Showdown':coverageState.statsSource?'实机排名':'无统计';
    const battleText=coverageState.battleMode==='singles'?'单打':'双打';
    return scopeText+' · '+battleText+' · '+sourceText;
  }

  const typeText=row=>row.entry.types.map(type=>typeLabel(type)).join(' / ');
  const usageLabel=value=>value==null?'—':coverageState.statsSource==='champions'?'#'+Math.round(1/value):value.toFixed(1)+'%';

  function renderPokemonList(rows) {
    if (!rows.length) return '<small>当前范围内暂无对应宝可梦。</small>';
    return `<div class="coverage-mon-list">${rows.map(({id,entry:mon,usage})=>`<div class="coverage-mon-row">${memberIdentity(mon,id)}<small class="usage-rate">${escape(usageLabel(usage))}</small></div>`).join('')}</div>`;
  }

  function coverageRow(row,blind) {
    const {mode,selectedTargets,scope}=coverageState;
    const isGap=blind(row);
    const defense=mode==='defense';
    const lead=row.attacks?.[0];
    const d=dex();
    const describe=m=>escape(name(scopedSpecies(d,m.id,scope)));
    const moveName=move=>escape(term(d[scope]?.moves?.[move.id] || d.national?.moves?.[move.id],move.id));
    const abilityLabel=id=>escape(term(d[scope]?.abilities?.[id] || d.national?.abilities?.[id],id || '特性'));
    const mult=n=>n+'×';
    const check=isGap
      ?`<button type="button" class="coverage-check" data-coverage-target="${escape(row.id)}" aria-pressed="${selectedTargets.has(row.id)}" aria-label="选择${escape(typeText(row))}补盲">✓</button>`
      :(coverageState.showAll?'<span class="coverage-check-spacer" aria-hidden="true"></span>':'');
    const summary=defense
      ?`弱 ${row.weak.length} 抗 ${row.resist.length} 免 ${row.immune.length} · ${mult(row.maxTaken)}`
      :(!lead?'无输出招式':mult(row.bestAttack));
    const lines=[];
    if (defense) {
      for (const {member,mult:ratio} of [...row.members].sort((a,b)=>a.mult-b.mult)) {
        const chart=member.chart[row.id];
        const detail=chart!==ratio?`（${abilityLabel(member.ability)}，纯属性 ${mult(chart)}）`:'';
        lines.push(`<span>${describe(member)} ${mult(ratio)}${detail}</span>`);
      }
    } else {
      for (const {member,move,mult:ratio} of row.attacks.filter((a,i,all)=>all.findIndex(b=>b.member===a.member)===i)) {
        lines.push(`<span>${describe(member)} · ${moveName(move)} ${mult(ratio)}</span>`);
      }
    }
    return `<div class="coverage-match ${isGap?'is-gap':''}">${check}<details>
      <summary><span class="coverage-type-title">${types(row.entry)}<b>${escape(typeText(row))}</b></span><span class="coverage-ratio">${summary}</span></summary>
      <div class="coverage-breakdown">
        ${lines.length?`<div class="coverage-member-lines">${lines.join('')}</div>`:''}
        ${renderPokemonList(row.examples)}
      </div>
      </details></div>`;
  }

  function renderCoverageDialog({focus,preserveScroll=false}={}) {
    const team=coverageTeam();
    if (!team) {dialog.close();return;}
    const prevList=dialog.querySelector('.coverage-scroll-body');
    const scrollPos=preserveScroll && prevList?prevList.scrollTop:0;
    const {d,teamScope,calcApi,generation,moveEffectiveness,sorted,getUsage,gaps,blind,total,compiledTeam}=getCoverageContext(team);
    dialog.classList.add('is-coverage-dialog');

    if (coverageState.view==='patch') {
      const checkedMembers=[...coverageState.checkedSlots].sort((a,b)=>a-b).map(slot=>team.members[slot]).filter(Boolean);
      const selectedRecords=sortBlindSpotRecords(gaps.filter(row=>coverageState.selectedTargets.has(row.id)),{
        sortBy:coverageState.sortBy,order:coverageState.sortOrder,getUsage,typeLabel,
      });
      const attack=coverageState.mode==='attack';
      const patchTab=attack?coverageState.patchTab:'pokemon';
      const minUsage=Number(patchMoveMinUsage()) || 0;
      const typeSuggestions=recommendTypePatches({
        calcApi,
        generation,
        moveEffectiveness,
        snapshot:d,
        mode:coverageState.mode,
        selectedTargets:selectedRecords,
        teamMembers:checkedMembers,
        checkedTeamMembers:team.members,
        scope:teamScope,
        battleMode:coverageState.battleMode,
        attackThreshold:coverageState.attackThreshold,
        minMoveUsage:minUsage,
        statsSource:coverageState.statsSource,
        championCache:championCache?.(),
        getUsage,
      });
      const orderedSuggestions=patchTab==='moves'
        ?[...typeSuggestions].sort((a,b)=>(b.solved.length-a.solved.length) || (Number(b.moves.length>0)-Number(a.moves.length>0)))
        :typeSuggestions;
      const scopeText=teamScope==='national'?'全国图鉴':'冠军图鉴';
      const modeText=attack?'打击面补盲':'防御面补盲';
      const chips=solved=>`<div class="coverage-patch-solved">${solved.map(t=>`<span class="coverage-solved-chip">${escape(typeText(t))}</span>`).join('')}</div>`;
      const count=solved=>`<span class="badge ok">覆盖 ${solved.length}/${selectedRecords.length}</span>`;
      const renderMoveList=moves=>{
        if (!moves.length) {
          return `<small>${coverageState.statsSource?`队内宝可梦暂无携带率 ≥ ${minUsage}% 的可学招式。`:'当前无统计数据，无法按携带率筛选招式。'}</small>`;
        }
        return `<div class="coverage-mon-list">${moves.map(({entry:mon,move,rate,usage,delayed})=>{
          const moveTitle=term(d[teamScope]?.moves?.[move.id] || d.national?.moves?.[move.id],move.id);
          const monUsage=usage!=null?` (${usageLabel(usage)})`:'';
          return `<div class="coverage-mon-row coverage-move-row">
            <span class="coverage-move-main">${scrollText(name(mon),'strong')}<small>${escape(monUsage)}</small><span class="coverage-move-title${delayed?' warn-text':''}">${scrollText(moveTitle+(delayed?'（蓄力/僵直/延迟）':''))}</span></span>
            <small class="usage-rate">${rate>0?escape(rate.toFixed(1)+'%'):'—'}</small>
          </div>`;
        }).join('')}</div>`;
      };
      const cards=orderedSuggestions.map(cand=>{
        const sub=patchTab==='moves'
          ?(cand.moves.length?`可学 ${cand.moves.length} 招`:'队内无可学')
          :`${cand.pokemon.length} 只宝可梦`;
        const detailBody=patchTab==='moves'?renderMoveList(cand.moves):renderPokemonList(cand.pokemon);
        return `<details class="coverage-patch-card">
          <summary><span class="coverage-type-title">${types(cand.entry)}<b>${escape(typeText(cand))}</b></span><small class="coverage-patch-sub">${escape(sub)}</small>${count(cand.solved)}</summary>
          <div class="coverage-breakdown">${chips(cand.solved)}${detailBody}</div>
        </details>`;
      }).join('') || '<p class="subtle coverage-empty">当前图鉴中没有符合条件的补盲属性。</p>';

      const tabBar=attack?`<div class="coverage-toolbar coverage-modes cols-2">${Object.entries(coveragePatchTabs).map(([key,lbl])=>`<button type="button" data-coverage-patch-tab="${key}" aria-pressed="${patchTab===key}">${lbl}</button>`).join('')}</div>`:'';
      const hint=patchTab==='moves' && minUsage>0?`<small>招式携带率 ≥ ${minUsage}%</small>`:'';

      dialog.innerHTML=`<div class="coverage-fixed-top">
        <div class="coverage-dialog-head">
          <div class="coverage-title-group">
            <h2 id="team-workflow-title" tabindex="-1">${modeText}建议</h2>
            <small class="coverage-subtitle">${escape(`${scopeText} · 已选 ${selectedRecords.length} 个盲点`)}</small>
          </div>
          <button type="button" data-coverage-patch-back>返回</button>
        </div>
        ${tabBar}
      </div>
      <div class="coverage-scroll-body coverage-patch-list">
        ${hint}${cards}</div>`;
      if (!dialog.open) dialog.showModal();
      const nextBody=dialog.querySelector('.coverage-scroll-body');
      nextBody.scrollTop=scrollPos;
      if (focus) dialog.querySelector(focus)?.focus({preventScroll:true});
      animate(dialog);
      return;
    }

    const memberBoxes=Array.from({length:teamSize},(_,slot)=>{
      const member=team.members[slot];
      if (!member) return '<span class="loaded-team-item coverage-team-empty" aria-hidden="true">—</span>';
      const resolved=resolveTeamCoverageMember(d,member,teamScope);
      const mon=scopedSpecies(d,resolved.id,teamScope) || entry(member);
      const monName=mon?name(mon):resolved.id;
      const checked=coverageState.checkedSlots.has(slot);
      return `<button type="button" class="loaded-team-item coverage-team-slot" data-coverage-slot="${slot}" aria-pressed="${checked}" title="${escape(monName)}">${memberIdentity(mon,monName)}</button>`;
    }).join('');

    const arrow=coverageState.sortOrder===1?'↑':'↓';
    const sortBtnLabel=`排序 · ${coverageSortLabels[coverageState.sortBy]}${arrow}`;
    const selCount=coverageState.selectedTargets.size;
    const canPatch=selCount>0 && coverageState.checkedSlots.size>0;
    const patchLabel=selCount>0?`补盲 (${selCount})`:'补盲';

    const allSelected=gaps.length>0 && selCount===gaps.length;
    const thresholdChip=coverageState.mode==='defense'?'':`<button type="button" class="coverage-inline-chip" data-coverage-threshold>最高 &lt; ${coverageState.attackThreshold}×</button>`;
    const selectAllChip=`<button type="button" class="coverage-inline-chip" data-coverage-select-all ${gaps.length?'':'disabled'}>${allSelected?'取消全选':'全选'}</button>`;
    const statusLeft=`<span>盲点 ${gaps.length} / ${total}${selCount?' · 已选 '+selCount:''}</span>`;
    const missing=[...new Set(compiledTeam.flatMap(m=>m.unknown))].map(id=>{
      const table=d[teamScope];
      return escape(term(table.abilities[id] || d.national.abilities[id],id));
    });
    const gridBody=!compiledTeam.length?'<p class="subtle coverage-empty">请至少勾选 1 只我方宝可梦。</p>':
      `${missing.length?`<div class="coverage-notes"><span class="warn">以下特性暂按纯属性计算</span><ul class="detail-rows">${missing.map(label=>`<li>${label}</li>`).join('')}</ul></div>`:''}
      ${sorted.map(row=>coverageRow(row,blind)).join('') || '<p class="subtle coverage-empty">当前条件下没有盲点。</p>'}`;

    dialog.innerHTML=`<div class="coverage-fixed-top">
      <div class="coverage-dialog-head">
        <div class="coverage-title-group">
          <h2 id="team-workflow-title" tabindex="-1">${scrollText(team.name)}</h2>
          <small class="coverage-subtitle">${escape(coverageSubtitleText())}</small>
        </div>
        <button type="button" data-team-dialog-close>关闭</button>
      </div>
      <div class="loaded-team-grid coverage-team-grid" role="group" aria-label="参与盲点计算的我方宝可梦">${memberBoxes}</div>
      <div class="coverage-toolbar coverage-modes cols-2">${coverageModeOrder.map(mode=>`<button type="button" data-coverage-mode="${mode}" aria-pressed="${mode===coverageState.mode}">${coverageModeLabels[mode]}</button>`).join('')}</div>
      <div class="coverage-toolbar">
        <button type="button" data-coverage-open-sort aria-haspopup="dialog">${escape(sortBtnLabel)}</button>
        <button type="button" data-coverage-all aria-pressed="${coverageState.showAll}">${coverageState.showAll?'显示全部':'仅看盲点'}</button>
        <button type="button" data-coverage-open-patch ${canPatch?'':'disabled'}>${escape(patchLabel)}</button>
      </div>
      <div class="coverage-meta-bar">${statusLeft}<span class="coverage-meta-chips">${thresholdChip}${selectAllChip}</span></div>
    </div>
    <div class="coverage-scroll-body">${gridBody}</div>`;
    if (!dialog.open) dialog.showModal();
    const nextBody=dialog.querySelector('.coverage-scroll-body');
    nextBody.scrollTop=scrollPos;
    if (focus) dialog.querySelector(focus)?.focus({preventScroll:true});
    animate(dialog);
  }

  function updateCoverageTargetUI(sortedLength) {
    const selCount=coverageState.selectedTargets.size;
    const patchBtn=dialog.querySelector('[data-coverage-open-patch]');
    if (patchBtn) {
      patchBtn.disabled=selCount===0 || coverageState.checkedSlots.size===0;
      patchBtn.textContent=selCount>0?`补盲 (${selCount})`:'补盲';
    }
    const statusText=dialog.querySelector('.coverage-meta-bar>span:first-child');
    if (statusText) {
      statusText.textContent=`盲点 ${sortedLength} / ${coverageState.mode==='defense'?coverageState.cachedAnalysis.defense.length:coverageState.cachedAnalysis.results.length}${selCount?` · 已选 ${selCount}`:''}`;
    }
    const selectAllBtn=dialog.querySelector('[data-coverage-select-all]');
    if (selectAllBtn) {
      selectAllBtn.textContent=(sortedLength>0 && selCount>=sortedLength)?'取消全选':'全选';
    }
  }

  function openCoverage(team) {
    const nonEmpty=team.members.map((m,i)=>m?i:-1).filter(i=>i>=0);
    const scope=showcaseScope(team);
    coverageState={
      teamId:team.id,
      view:'blindspots',
      patchTab:'moves',
      checkedSlots:new Set(nonEmpty),
      mode:'attack',
      attackThreshold:2,
      preferredSort:'usage',
      showAll:false,
      preferredOrder:-1,
      scope,
      statsSource:scope==='national'?'showdown':'champions',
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
    const sources=coverageSources();
    const effectiveSource=coverageState.statsSource;
    const sortButtons=Object.entries(coverageSortLabels).map(([key,lbl])=>{
      const active=coverageState.sortBy===key;
      const dir=active?(coverageState.sortOrder===1?' ↑':' ↓'):'';
      return `<button type="button" data-coverage-sort-by="${key}" ${key==='usage' && !sources.length?'disabled':''} aria-pressed="${active}">${lbl}${dir}</button>`;
    }).join('');
    sortDialog.innerHTML=`<div class="editor-bar dialog-heading">
        <h2 id="team-coverage-sort-title">排序与筛选</h2>
        <button type="button" data-coverage-sort-close>关闭</button>
      </div>
      <div class="option-body">
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">排序方式（再次点击切换升降序）</span>
          <div class="option-row cols-3">${sortButtons}</div>
        </div>
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">使用率来源</span>
          <div class="option-row">
            <button type="button" data-coverage-source="champions" aria-pressed="${effectiveSource==='champions'}" ${sources.includes('champions')?'':'disabled'}>冠军实机</button>
            <button type="button" data-coverage-source="showdown" ${sources.includes('showdown')?'':'disabled'} aria-pressed="${effectiveSource==='showdown'}">Showdown</button>
          </div>
        </div>
        <div class="coverage-sort-group">
          <span class="coverage-sort-label">对战类型</span>
          <div class="option-row">
            <button type="button" data-coverage-battle="doubles" aria-pressed="${coverageState.battleMode==='doubles'}">双打</button>
            <button type="button" data-coverage-battle="singles" aria-pressed="${coverageState.battleMode==='singles'}">单打</button>
          </div>
        </div>
        ${coverageState.mode==='attack'?`<div class="coverage-sort-group">
          <span class="coverage-sort-label">打击盲点标准</span>
          <div class="option-row">
            <button type="button" data-coverage-atk-limit="2" aria-pressed="${coverageState.attackThreshold===2}">无拔群 (&lt;2×)</button>
            <button type="button" data-coverage-atk-limit="1" aria-pressed="${coverageState.attackThreshold===1}">被抵抗 (&lt;1×)</button>
          </div>
        </div>`:''}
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

  dialog.addEventListener('close',()=>{
    if (dialog.open) return;
    if (sortDialog?.open) sortDialog.close();
    pendingActionTeam=undefined;
    coverageState=undefined;
    dialog.classList.remove('is-coverage-dialog','option-dialog');
    dialog.replaceChildren();
  });

  dialog.addEventListener('toggle',event=>{
    if (coverageState && event.target.matches('details[open]')) animate(event.target);
  },true);

  if (sortDialog) {
    sortDialog.addEventListener('click',event=>{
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
        coverageState.preferredSort=key;
        coverageState.preferredOrder=coverageState.sortBy===key?-coverageState.sortOrder:
          (key==='type' || key==='multiplier' && coverageState.mode==='attack'?1:-1);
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
      void copyTeam(button,()=>{
        const text=exportShowdownTeam(dex(),target.members.filter(Boolean));
        return showcaseScope(target)==='national'?'=== [nationaldex] '+target.name+' ===\n\n'+text:text;
      },true);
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
    else if (coverageState) {
      if (d.coverageSlot!==undefined) {
        const slot=Number(d.coverageSlot);
        if (coverageState.checkedSlots.has(slot)) coverageState.checkedSlots.delete(slot);
        else coverageState.checkedSlots.add(slot);
        renderCoverageDialog({focus:`[data-coverage-slot="${slot}"]`,preserveScroll:false});
      } else if (d.coverageOpenSort!==undefined) {
        renderCoverageSortDialog();
      } else if (d.coverageMode!==undefined) {
        if (coverageState.mode===d.coverageMode) return;
        coverageState.mode=d.coverageMode;
        coverageState.selectedTargets.clear();
        renderCoverageDialog({focus:'[data-coverage-mode][aria-pressed=true]'});
      } else if (d.coverageAll!==undefined) {
        coverageState.showAll=!coverageState.showAll;
        renderCoverageDialog({focus:'[data-coverage-all]'});
      } else if (d.coverageThreshold!==undefined) {
        coverageState.attackThreshold=coverageState.attackThreshold===2?1:2;
        renderCoverageDialog({focus:'[data-coverage-threshold]',preserveScroll:false});
      } else if (d.coverageTarget) {
        const id=d.coverageTarget;
        if (coverageState.selectedTargets.has(id)) coverageState.selectedTargets.delete(id);
        else coverageState.selectedTargets.add(id);
        button.setAttribute('aria-pressed',String(coverageState.selectedTargets.has(id)));
        const team=coverageTeam();
        const sortedLength=team?getCoverageContext(team).gaps.length:0;
        updateCoverageTargetUI(sortedLength);
      } else if (d.coverageSelectAll!==undefined) {
        const team=coverageTeam();
        if (!team) return;
        const {gaps:sorted}=getCoverageContext(team);
        const allSelected=sorted.length>0 && sorted.every(row=>coverageState.selectedTargets.has(row.id));
        if (allSelected) coverageState.selectedTargets.clear();
        else for (const row of sorted) coverageState.selectedTargets.add(row.id);
        for (const item of dialog.querySelectorAll('[data-coverage-target]')) {
          item.setAttribute('aria-pressed',String(coverageState.selectedTargets.has(item.dataset.coverageTarget)));
        }
        updateCoverageTargetUI(sorted.length);
      } else if (d.coverageOpenPatch!==undefined && coverageState.selectedTargets.size>0) {
        coverageState.savedScroll=dialog.querySelector('.coverage-scroll-body')?.scrollTop || 0;
        coverageState.view='patch';
        coverageState.patchTab=coverageState.mode==='attack'?'moves':'pokemon';
        renderCoverageDialog({focus:'#team-workflow-title',preserveScroll:false});
      } else if (d.coveragePatchTab && coverageState.view==='patch') {
        coverageState.patchTab=d.coveragePatchTab;
        renderCoverageDialog({focus:`[data-coverage-patch-tab="${d.coveragePatchTab}"]`,preserveScroll:false});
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
      const {members,scope}=parseTeamText(dex(),input,new FormData(form).get('scope')==='national');
      const normalized=members.map(member=>startingTeamMember(dex(),member,scope));
      importTeam({scope,name:name || defaultTeamName(new Date(),teams.map(team=>team.name)),members:normalized.map(row=>row.member),changed:normalized.filter(row=>row.from).length});
    } catch(error) {notify(error.message,true);}
  });

  function handleBack() {
    if (sortDialog?.open) {sortDialog.close();return true;}
    const sharedDialog=root.querySelector('.team-shared-edit[open]');
    if (sharedDialog) {sharedDialog.close('cancel');return true;}
    if (dialog.open) {
      if (coverageState?.view==='patch') return exitCoveragePatch();
      dialog.close();
      return true;
    }
    if (screen==='show' && active()) {showList();return true;}
    if (draft) {draft=undefined;render();return true;}
    return false;
  }

  function migrateTeams() {
    if (!teams.some(team=>!team.scope || team.members.some(m=>m && (m.evs || m.ivs || m.level!==50)))) return;
    const next=teams.map(team=>normalizeTeam(dex(),team));
    try {
      const backup=storageKey+'-before-points';
      if (!localStorage.getItem(backup)) localStorage.setItem(backup,JSON.stringify(teams));
      localStorage.setItem(storageKey,JSON.stringify(next));
    } catch {notify('队伍已在当前会话转换，存储空间不足，未覆盖旧数据。',true);}
    teams=next;
  }

  return {migrateTeams,memberIdentity,searchTools:{card:browseCard,showcase,toggleForm:toggleShowcaseForm,
      save:({name,...fields},row)=>newTeam(name,{...fields,publicId:row.id}),
      findSaved:row=>teams.some(team=>team.publicId===row.id || (row.format && team.showdown?.id===row.id))},
    render,showList,click,setView,handleBack,isShowcase:()=>screen==='show' && Boolean(active()),
    isEditing:()=>Boolean(draft),viewTeamId:()=>screen==='show' && active()?active().id:'',
    getTeams:()=>[...teams].sort((a,b)=>b.updated-a.updated),getTeam:id=>teams.find(team=>team.id===id),openTeam:id=>nav('show',id)};
}
