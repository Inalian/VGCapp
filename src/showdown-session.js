// The Android port accepts only an account-page action, status and public format IDs.
export function createShowdownSession() {
  let port,seq=0,epoch=0;
  const pending=new Map();
  const state={available:false,status:'unknown',name:'',limit:null};
  const listeners=new Set();
  const notify=reason=>listeners.forEach(fn=>fn(reason));
  function request(action,signal) {
    if (!port || signal?.aborted) return Promise.reject(Error('会话不可用'));
    return new Promise((resolve,reject)=>{
      const id=String(++seq);
      const fail=()=>finish(null);
      const timer=setTimeout(fail,16000);
      function finish(value) {
        clearTimeout(timer);
        signal?.removeEventListener('abort',fail);
        pending.delete(id);
        if (typeof value==='string') resolve(value);
        else reject(Error('Showdown 请求失败'));
      }
      pending.set(id,finish);
      signal?.addEventListener('abort',fail,{once:true});
      try {port.postMessage(id+':'+action);} catch {fail();}
    });
  }
  let checking;
  function check() {
    if (state.status!=='checking') checking=checkStatus();
    return checking;
  }
  async function checkStatus() {
    if (!port || state.status==='checking') return;
    const version=epoch;
    state.status='checking';
    notify('status');
    try {
      const raw=await request('status');
      if (version!==epoch) return;
      const match=/^\]([^,\r\n]{0,64}),[a-z]*$/i.exec(raw.trim());
      if (!match) throw Error('未知账号状态');
      if (state.name!==match[1] && (state.name || state.limit!==200)) state.limit=null;
      state.name=match[1];
      state.status=state.name?'signed':'guest';
      if (!state.name) state.limit=20;
    } catch {
      if (version!==epoch) return;
      state.status='offline';
      state.name='';
      state.limit=null;
    }
    notify('status');
  }
  function reset() {
    epoch++;
    for (const finish of pending.values()) finish(null);
    Object.assign(state,{status:'unknown',name:'',limit:null});
  }
  function connect(next) {
    port?.close();
    reset();
    port=next;
    state.available=true;
    port.onmessage=({data})=>{
      if (data==='closed') {
        reset();
        void check();
        notify('closed');
        return;
      }
      const sep=data.indexOf(':');
      const finish=pending.get(data.slice(0,sep));
      if (!finish) return;
      try {finish(JSON.parse(data.slice(sep+1)));} catch {finish(null);}
    };
    notify('connected');
  }
  async function search(format,signal) {
    if (!port || !/^gen[0-9]+champions[a-z0-9]*$/.test(format)) return null;
    const version=epoch;
    try {
      const raw=await request(format,signal);
      const result=JSON.parse(raw.replace(/^\]/,''));
      if (version!==epoch || !Array.isArray(result?.result) || ![20,200].includes(result.count)) return null;
      state.limit=result.count;
      if (result.count===20) {
        state.name='';
        state.status='guest';
      } else if (!state.name) state.status='signed';
      notify('limit');
      return result;
    } catch {return null;}
  }
  return {state,check,search,connect,open:()=>port?.postMessage('account'),subscribe:fn=>listeners.add(fn)};
}

export const showdownSession=createShowdownSession();
if (typeof window!=='undefined') window.addEventListener('message',event=>{
  if (event.source && event.source!==window || event.data!=='vgc-showdown' || !event.ports[0]) return;
  showdownSession.connect(event.ports[0]);
});
