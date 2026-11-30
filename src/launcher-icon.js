import atlasUrl from './icon-balls.webp?url';
import launcherColors from './launcher-colors.json';

// TamarinFrog, All Poke Balls - Free Icons (DeviantArt 368996730).
const names = [
  '精灵球','纪念球','超级球','高级球','大师球','狩猎球',
  '等级球','诱饵球','月亮球','友友球','甜蜜球','沉重球',
  '速度球','竞赛球','重复球','计时球','巢穴球','捕网球',
  '潜水球','豪华球','治愈球','先机球','黑暗球','贵重球',
  '公园球','梦境球','线稿',
];
const columns=6, rows=5, cell=160, size=256, diameter=184;
const storageKey='vgc-launcher-icon';
const dialog=document.querySelector('#launcher-icon-editor');
const colorDialog=document.querySelector('#launcher-color-editor');
const preview=dialog.querySelector('canvas');
const colorButton=dialog.querySelector('[data-icon-color]');
const status=dialog.querySelector('[data-icon-status]');
const apply=dialog.querySelector('[data-icon-apply]');
const palette=dialog.querySelector('[data-icon-palette]');
const swatchPalette=colorDialog.querySelector('[data-color-swatches]');
const colors=new Map(Object.values(launcherColors).flat().map(color=>[color.hex,color]));
const atlas=new Image();
let choice={whole:names.indexOf('月亮球'),background:launcherColors.light[0].hex};
let port, loaded=false, applying=false;
try {
  const saved=JSON.parse(localStorage.getItem(storageKey));
  if (Number.isInteger(saved?.whole) && saved.whole>=0 && saved.whole<names.length) choice.whole=saved.whole;
  if (typeof saved?.background==='string' && colors.has(saved.background.toLowerCase())) choice.background=saved.background.toLowerCase();
} catch { /* Default icon remains available. */ }

function paletteStyle(index) {
  return `background-position:${(index%columns)*100/(columns-1)}% ${Math.floor(index/columns)*100/(rows-1)}%`;
}

palette.style.setProperty('--ball-atlas',`url("${atlasUrl}")`);
palette.innerHTML=names.map((name,index)=>
  `<button type="button" data-icon-ball="${index}"><span aria-hidden="true" style="${paletteStyle(index)}"></span><small>${name}</small></button>`).join('');
swatchPalette.innerHTML=[['浅色',launcherColors.light],['中间色',launcherColors.medium],['深色',launcherColors.dark],['其他',launcherColors.other]].map(([title,options])=>
  `<section><h3>${title}</h3><div class="launcher-color-swatches" role="group" aria-label="${title}">${options.map(({name,hex})=>
    `<button type="button" data-swatch="${hex}" style="--icon-background:${hex}"><span aria-hidden="true"></span><small>${name}</small></button>`).join('')}</div></section>`).join('');

function render() {
  const color=colors.get(choice.background);
  colorButton.style.setProperty('--icon-background',color.hex);
  colorButton.querySelector('span').classList.toggle('icon-transparency',color.id==='transparent');
  preview.classList.toggle('icon-transparency',color.id==='transparent');
  for (const ball of palette.querySelectorAll('[data-icon-ball]')) {
    ball.setAttribute('aria-pressed',String(Number(ball.dataset.iconBall)===choice.whole));
  }
  for (const swatch of swatchPalette.querySelectorAll('[data-swatch]')) {
    swatch.setAttribute('aria-pressed',String(swatch.dataset.swatch===choice.background));
  }
  apply.disabled=!loaded || !port || applying;
  const context=preview.getContext('2d');
  context.clearRect(0,0,size,size);
  if (color.id!=='transparent') {
    context.fillStyle=color.hex;
    context.fillRect(0,0,size,size);
  }
  if (loaded) {
    const offset=(size-diameter)/2;
    context.drawImage(atlas,choice.whole%columns*cell,Math.floor(choice.whole/columns)*cell,cell,cell,
      offset,offset,diameter,diameter);
  }
}

function saveChoice() {
  try {localStorage.setItem(storageKey,JSON.stringify(choice));}
  catch { /* The preview is usable without storage. */ }
  status.textContent='';
  render();
}

document.addEventListener('click',event=>{
  if (!event.target.closest('[data-open-launcher-icon]')) return;
  status.textContent='';
  if (!atlas.src) atlas.src=atlasUrl;
  render();
  dialog.showModal();
});

palette.addEventListener('click',event=>{
  const ball=event.target.closest('[data-icon-ball]');
  if (!ball) return;
  choice.whole=Number(ball.dataset.iconBall);
  saveChoice();
});
colorButton.addEventListener('click',()=>colorDialog.showModal());
swatchPalette.addEventListener('click',event=>{
  const swatch=event.target.closest('[data-swatch]');
  if (!swatch) return;
  choice.background=swatch.dataset.swatch;
  colorDialog.close();
  saveChoice();
});

apply.addEventListener('click',()=>{
  if (!loaded || !port || applying) return;
  applying=true;
  render();
  status.textContent='正在应用图标…';
  port.postMessage(`preset:${choice.whole}:${colors.get(choice.background).id}`);
});

window.addEventListener('message',event=>{
  if (event.source && event.source!==window || event.data!=='vgc-launcher-icon' || !event.ports[0]) return;
  port?.close();
  port=event.ports[0];
  applying=false;
  render();
  port.onmessage=({data})=>{
    status.textContent=data==='presetApplied'?'应用图标已切换，等待启动器刷新。':'应用图标设置失败，请稍后重试。';
    applying=false;
    render();
  };
});

atlas.onload=()=>{loaded=true;if (dialog.open) render();};
atlas.onerror=()=>{status.textContent='精灵球素材加载失败。';};
