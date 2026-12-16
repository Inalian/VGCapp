// Keep the published fields at import time without copying the roster or account data.
export function teamOrigin({date,author,pasteAuthor,player,event,score,selfReported},source,mode) {
  return {source,mode,date,author,pasteAuthor,player,event,score,selfReported};
}

export function localTeamOrigin(team,formats) {
  if (team.origin) return team.origin;
  if (team.showdown) {
    const {uploaded,author,format}=team.showdown;
    const mode=Object.keys(formats || {}).find(key=>formats[key]?.id===format);
    const date=Number.isFinite(uploaded)?new Date(uploaded).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'}):'';
    return {source:'Showdown',author,date,mode};
  }
  if (team.publicId || team.sharer || team.code) return {source:'VGCPastes',mode:'doubles',author:team.sharer};
}

export function publicTeamMeta(row,scrollText,code) {
  const field=(label,value,cls='')=>`<div class="${cls}"><dt>${label}</dt><dd>${scrollText(value || '—')}</dd></div>`;
  const mode={singles:'单打',doubles:'双打'}[row.mode];
  const score=row.score?row.score+(row.selfReported?'（自报）':''):'未提供';
  const paste=row.source==='VGCPastes';
  const fields=[
    field('来源',[row.source,mode].filter(Boolean).join(' · ')),field('日期',row.date),
    field('分享',row.author),paste?field('上传',row.pasteAuthor):field('积分',score,'public-elo'),
    ...(paste?[field('选手',row.player),field('成绩',score),field('赛事',row.event,'wide')]:[]),
  ];
  if (code) fields.push(field('队伍码',code,'wide'));
  return `<dl class="public-meta">${fields.join('')}</dl>`;
}
