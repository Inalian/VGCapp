export const syncPolicies={off:'仅手动',weekly:'每周',monthly:'每月',adaptive:'每周检查，异常时每天重试'};

export function readPolicies(keys,saved) {
  const fallback=saved?.weeklySync===true?'weekly':'off';
  return Object.fromEntries(keys.map(key=>{
    const value=saved?.syncPolicies?.[key];
    return [key,Object.hasOwn(syncPolicies,value)?value:fallback];
  }));
}

function nextMonth(stamp) {
  const date=new Date(stamp);
  const day=date.getDate();
  date.setMonth(date.getMonth()+1,1);
  const last=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
  date.setDate(Math.min(day,last));
  return date.getTime();
}

export function syncPlan(settings,bySource,now=Date.now()) {
  const pending=[];
  let next=Infinity;
  for (const [key,policy] of Object.entries(settings.syncPolicies)) {
    if (policy==='off') continue;
    const checked=settings.syncChecks[key] || 0;
    const retry=policy==='adaptive' && (bySource[key]?.status!=='ok' || settings.syncFailures[key]);
    const due=policy==='monthly'?nextMonth(checked):checked+(retry?1:7)*86400000;
    if (due<=now) pending.push(key);
    next=Math.min(next,due);
  }
  return {pending,next:Number.isFinite(next)?next:null};
}

export function syncStamp(stamp) {
  if (!stamp) return '----/--/-- --:--';
  const date=new Date(stamp);
  const pad=n=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
