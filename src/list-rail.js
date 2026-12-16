// A full-height list lets the thumb jump directly to rows that haven't been painted yet.
export function mountList(list,{rows,draw,height,scroller=window,visible}={}) {
  if (!list) return;
  const rail=document.createElement('vgc-list-rail');
  rail.hidden=true;
  rail.tabIndex=0;
  rail.setAttribute('role','slider');
  rail.setAttribute('aria-label','拖动定位列表');
  rail.setAttribute('aria-orientation','vertical');
  rail.innerHTML='<span class="speed-rail-track"></span><span class="speed-rail-thumb"></span><span class="speed-rail-tip"></span>';
  const page=scroller===window;
  const area=page?document.scrollingElement:scroller;
  const abort=new AbortController();
  const {signal}=abort;
  let frame=0,drag=null;
  const range=()=>Math.max(0,area.scrollHeight-area.clientHeight);
  function sync() {
    frame=0;
    const max=range();
    if (rail.hidden!==(max<24)) rail.hidden=max<24;
    if (!max) return;
    if (!page) {
      const box=area.getBoundingClientRect();
      const top=area.querySelector('.team-browse-header')?.offsetHeight || 0;
      rail.style.top=(box.top+top+4)+'px';
      rail.style.height=Math.max(0,box.height-top-10)+'px';
      rail.style.right=Math.max(0,innerWidth-box.right)+'px';
    }
    const pct=Math.round(Math.max(0,Math.min(1,area.scrollTop/max))*100);
    rail.style.setProperty('--speed-position',pct+'%');
    rail.setAttribute('aria-valuenow',pct);
    const tip=rail.lastElementChild;
    if (!tip.firstChild) tip.append(document.createTextNode(''));
    tip.firstChild.data=pct+'%';
  }
  const queue=()=>{if (!frame) frame=requestAnimationFrame(sync);};
  function move(e) {
    if (drag!==e.pointerId) return;
    const box=rail.firstElementChild.getBoundingClientRect();
    area.scrollTop=range()*Math.min(1,Math.max(0,(e.clientY-box.top)/box.height));
    queue();
  }
  rail.onpointerdown=e=>{
    if (e.button!==0 || drag!==null) return;
    drag=e.pointerId;
    rail.setPointerCapture(drag);
    rail.classList.add('speed-rail-active');
    move(e);
  };
  rail.onpointermove=move;
  rail.onlostpointercapture=()=>{drag=null;rail.classList.remove('speed-rail-active');};
  rail.onkeydown=e=>{
    const y=area.scrollTop,step=area.clientHeight*.85;
    const targets={Home:0,End:range(),ArrowUp:y-60,ArrowDown:y+60,PageUp:y-step,PageDown:y+step};
    if (!Object.hasOwn(targets,e.key)) return;
    e.preventDefault();
    area.scrollTop=targets[e.key];
  };
  scroller.addEventListener('scroll',queue,{passive:true,signal});
  window.addEventListener('resize',queue,{signal});
  if (!page) window.addEventListener('scroll',queue,{passive:true,signal});
  const resize=new ResizeObserver(queue);
  resize.observe(list);
  resize.observe(page?document.body:area);
  let observer;
  if (rows?.length) {
    list.innerHTML=rows.map((_,i)=>'<div class="pending-row" data-index="'+i+'" style="height:'+height+'"></div>').join('');
    observer=new IntersectionObserver(entries=>{
      for (const {target,isIntersecting} of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        observer.unobserve(target);
        const i=Number(target.dataset.index);
        target.insertAdjacentHTML('beforebegin',draw(rows[i],i));
        const item=target.previousElementSibling;
        target.remove();
        visible?.(rows[i],item,signal);
      }
    },{root:page?null:area,rootMargin:'360px 0px'});
    for (const child of list.children) observer.observe(child);
  }
  rail.dispose=()=>{
    abort.abort();
    resize.disconnect();
    observer?.disconnect();
    cancelAnimationFrame(frame);
  };
  list.append(rail);
  queue();
  return signal;
}

if (typeof customElements!=='undefined') {
  customElements.define('vgc-list-rail',class extends HTMLElement {
    disconnectedCallback() {this.dispose?.();}
  });
}
