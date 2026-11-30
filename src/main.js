import {activateEngine, engine, latestEngine, newerEngine, prepareEngine} from './engine.js';
import {investmentLimits,validInvestment} from './investment.js';
import {abilityEnvironment, calculationSettings, createBattleField, globalEffects, sideEffects} from './calc-state.js';
import {championDetails,championRankings,modes,statsId,statsSources} from './battle-data.js';
import {speedConfiguration, speedEffectCatalog, speedGroups, speedModifiers, speedSignature, speedTierPresets, speedTiers} from './speed.js';
import {normalizeSpeciesName} from './localization.js';
import maleIcon from './gender-icons/m.png?inline';
import femaleIcon from './gender-icons/f.png?inline';
import './style.css';

const app = document.querySelector('#app');
const syncSummary = document.querySelector('#sync-summary');
const syncState = {running:false,pending:'',message:'',failed:false,results:{}};
const syncSources={showdown:['Pokémon Showdown','规则与图鉴'],smogon:['Smogon','Showdown 天梯统计'],
  champions:['Pokémon Champions Battle Data','实机排位统计'],pokeapi:['PokéAPI','补充译名与游戏说明'],engine:['Smogon 伤害引擎','计算机制与环境控件']};
const axes = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const labels = ['HP', '攻击', '防御', '特攻', '特防', '速度'];
const typeNames = {Normal:'一般',Fire:'火',Water:'水',Electric:'电',Grass:'草',Ice:'冰',Fighting:'格斗',Poison:'毒',Ground:'地面',Flying:'飞行',Psychic:'超能力',Bug:'虫',Rock:'岩石',Ghost:'幽灵',Dragon:'龙',Dark:'恶',Steel:'钢',Fairy:'妖精',Stellar:'星晶'};
const typeShort = {Normal:'普',Fire:'火',Water:'水',Electric:'电',Grass:'草',Ice:'冰',Fighting:'斗',Poison:'毒',Ground:'地',Flying:'飞',Psychic:'超',Bug:'虫',Rock:'岩',Ghost:'幽',Dragon:'龙',Dark:'恶',Steel:'钢',Fairy:'妖',Stellar:'星'};
const typeIds = {Normal:1,Fighting:2,Flying:3,Poison:4,Ground:5,Rock:6,Bug:7,Ghost:8,Steel:9,Fire:10,Water:11,Grass:12,Electric:13,Psychic:14,Ice:15,Dragon:16,Dark:17,Fairy:18,Stellar:19};
const typeImages=import.meta.glob('./type-icons/**/*.png',{eager:true,import:'default',query:'?inline'});
const categories = {Physical:'物理', Special:'特殊', Status:'变化'};
const emptyPoints = () => Object.fromEntries(axes.map(axis => [axis, 0]));
let generation = engine.api.Generations.get(0);
let {abilityControls,fieldInputs,hazardFields,pokemonInputs,screenFields,sideInputs,spikeLayers,supportedField,supportedSide,environmentSources,disabledEnvironment}=calculationSettings(0);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const state = {page:'dex', rule:'champions', scope:'champions', mode:'doubles', statsSource:'champions', preferredStats:'champions', critical:false, sides:[], field:{weather:'',terrain:'',isGravity:false,sides:[{},{}]}, dexId:'',dexQuery:'',dexSearching:false,dexStats:false,dexNationalMoves:false,dexContext:{source:'showdown',mode:'doubles'},board:{source:'showdown',mode:'doubles'}};
const calcChoices={rule:{champions:'冠军',gen9:'Gen9'},scope:{champions:'冠军',national:'全国'},mode:modes,preferredStats:statsSources};
const calcChoiceLabels={rule:'规则引擎',scope:'图鉴范围',mode:'对战类型',preferredStats:'统计数据'};
const resourceKinds={move:{label:'招式',table:'moves'},item:{label:'道具',table:'items'},ability:{label:'特性',table:'abilities'}};
const resourceState={kind:'move',scope:'champions'};
const cycleIcon='<span class="cycle-icon" aria-hidden="true">↻</span>';
const isChampionCalculator=()=>state.rule==='champions' && state.scope==='champions';
function refreshEngineContext() {
  const num=state.rule==='gen9'?9:0;
  generation=engine.api.Generations.get(num);
  ({abilityControls,fieldInputs,hazardFields,pokemonInputs,screenFields,sideInputs,spikeLayers,supportedField,supportedSide,environmentSources,disabledEnvironment}=calculationSettings(num,data,state.scope,state.mode));
  state.statsSource=isChampionCalculator()?state.preferredStats:'showdown';
}
const championCache={doubles:{details:{}},singles:{details:{}}};
const championPending=new Map();
const championErrors=new Map();
const cacheAge=12*60*60*1000;
const themes = {green:'松绿', blue:'深蓝', violet:'紫罗兰', ember:'赭红', amber:'琥珀', pokeball:'精灵球'};
const settings = {theme:'green',showNational:false,minUsage:1,typeIcons:false,stellarIcons:true,hideStatusMoves:true,speedTop:50,speedMinUsage:80,daily:{},syncTimes:{},syncAttempts:{}};
const usageThreshold=value=>Math.min(100,Math.max(0,Number(value)||0));
const positiveInteger=(value,max)=>Math.min(max,Math.max(1,Math.trunc(Number(value)||1)));
try {
  const saved = JSON.parse(localStorage.getItem('vgc-settings'));
  if (Object.hasOwn(themes,saved?.theme)) settings.theme=saved.theme;
  settings.showNational=saved?.showNational===true;
  settings.typeIcons=saved?.typeIcons===true;
  settings.stellarIcons=saved?.stellarIcons!==false;
  settings.hideStatusMoves=saved?.hideStatusMoves!==false;
  if (Number.isFinite(saved?.speedTop)) settings.speedTop=positiveInteger(saved.speedTop,2000);
  if (Number.isFinite(saved?.speedMinUsage)) settings.speedMinUsage=usageThreshold(saved.speedMinUsage);
  if (typeof saved?.minUsage==='number') settings.minUsage=usageThreshold(saved.minUsage);
  for (const key of Object.keys(syncSources)) {
    settings.daily[key]=saved?.daily?.[key]===true;
    if (typeof saved?.syncTimes?.[key]==='number') settings.syncTimes[key]=saved.syncTimes[key];
    if (typeof saved?.syncAttempts?.[key]==='string') settings.syncAttempts[key]=saved.syncAttempts[key];
  }
} catch { /* Keep the default theme and roster. */ }
document.documentElement.dataset.theme=settings.theme;
const editor = document.querySelector('#calc-editor');
const editorContent = document.querySelector('#editor-content');
const effectPicker = document.querySelector('#effect-picker');
const effectSearch = document.querySelector('#effect-search');
const effectChoices = document.querySelector('#effect-choices');
const dexResourceDetail=document.querySelector('#dex-resource-detail');
dexResourceDetail.addEventListener('click',event=>{
  if (event.target!==dexResourceDetail) return;
  const {left,right,top,bottom}=dexResourceDetail.getBoundingClientRect();
  if (event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom) dexResourceDetail.close();
});
const effectLabels = {ability:'特性',item:'道具',nature:'性格',condition:'状态',weather:'天气',terrain:'场地',rooms:'空间',ruin:'灾祸'};
// These groups control presentation. Each option retains its own field flag.
const fieldEffectGroups = {
  rooms:{isMagicRoom:'场上宝可梦的道具失效。',isWonderRoom:'交换场上宝可梦的防御和特防。'},
  ruin:{isBeadsOfRuin:'降低其他宝可梦的特防。',isTabletsOfRuin:'降低其他宝可梦的攻击。',isSwordOfRuin:'降低其他宝可梦的防御。',isVesselOfRuin:'降低其他宝可梦的特攻。'},
};
const englishSettingName = key => key.replace(/^is(?=[A-Z])/,'').replace(/([a-z])([A-Z])/g,'$1 $2');
const fieldEffectName = key => globalEffects[key] || environmentSources[key]?.name || englishSettingName(key);

function fieldGroupSummary(group) {
  return Object.keys(fieldEffectGroups[group]).filter(key=>supportedField.has(key) && !disabledEnvironment.has(key) && state.field[key]).map(fieldEffectName).join('、') || '无';
}

function resolvedEnvironment(key) {
  const f=state.field;
  const manual=f.manualEnvironment?.[key] ?? Boolean(f[key]);
  if (manual || !data) return f[key] || '';
  const first=f.environmentPriority?.[key] ?? 1;
  for (const index of [first,1-first]) {
    const value=environmentForSide(key,state.sides[index]);
    if (value) return value;
  }
  return f[key] || '';
}

function environmentForSide(key,side) {
  const entry=data.species[side?.id];
  return entry?abilityEnvironment(key,calcDex(entry).abilities[side.ability]?.name || generation.abilities.get(side.ability)?.name,generation.num):undefined;
}

function updateAutomaticEnvironment(i) {
  const f=state.field;
  for (const key of Object.keys(environments)) {
    if (!environmentForSide(key,state.sides[i])) continue;
    (f.environmentPriority ||= {})[key]=i;
    (f.manualEnvironment ||= {})[key]=false;
  }
}

function resolvedBattleField(i) {
  return createBattleField({...state.field,weather:resolvedEnvironment('weather'),terrain:resolvedEnvironment('terrain')},state.mode,i,generation.num,
    {sideFields:supportedSide,globalFields:supportedField,disabled:disabledEnvironment});
}
const environments = {
  weather:{
    '':{name:'无天气'},
    Sun:{name:'晴天',desc:'通常强化火属性、削弱水属性招式。'},
    Rain:{name:'雨天',desc:'通常强化水属性、削弱火属性招式。'},
    Sand:{name:'沙暴',desc:'提高岩石属性的特防，并可能造成回合伤害。'},
    Hail:{name:'冰雹'},
    Snow:{name:'下雪',desc:'提高冰属性宝可梦的防御。'},
    'Harsh Sunshine':{name:'终结之地',short:'日照',desc:'强化火属性招式，使水属性攻击失效。'},
    'Heavy Rain':{name:'始源之海',short:'大雨',desc:'强化水属性招式，使火属性攻击失效。'},
    'Strong Winds':{name:'德尔塔气流',short:'乱流',desc:'消除飞行属性本身的弱点。'},
  },
  terrain:{
    '':{name:'无场地'},
    Electric:{name:'电气场地',desc:'接地时防止睡眠，强化电属性招式。'},
    Grassy:{name:'青草场地',desc:'接地时回复 HP、强化草属性招式，并减轻地震等伤害。'},
    Misty:{name:'薄雾场地',desc:'接地时防止异常和混乱，减轻龙属性招式伤害。'},
    Psychic:{name:'精神场地',desc:'接地时强化超能力属性招式，防止对手的先制招式。'},
  },
};
const conditions = {
  '':{name:'无'},
  brn:{name:'灼伤',desc:'通常会降低物理招式造成的伤害，每回合结束时损失最大 HP 的 1/16。'},
  par:{name:'麻痹',desc:'通常速度减半，行动时有 1/8 的概率无法使出招式。'},
  psn:{name:'中毒',desc:'每回合结束时损失最大 HP 的 1/8。'},
  tox:{name:'剧毒',desc:'每回合结束时受到伤害，伤害从最大 HP 的 1/16 开始逐回合增加。换下时重置递增计数。'},
  slp:{name:'睡眠',desc:'醒来前通常无法使用招式，打鼾和梦话等可以在睡眠中使用。'},
  frz:{name:'冰冻',desc:'解冻前通常无法使用招式。部分招式可以解除自身的冰冻状态。'},
};
let effectTarget;
let editorTab='0';
try {
  const saved = JSON.parse(localStorage.getItem('vgc-calculator'));
  if (saved?.sides?.length === 2 && saved.field?.sides?.length === 2) {
    state.mode = saved.mode === 'singles' ? 'singles' : 'doubles';
    state.rule = saved.rule==='gen9'?'gen9':'champions';
    state.scope = saved.scope==='national'?'national':'champions';
    state.preferredStats = saved.preferredStats==='showdown'?'showdown':'champions';
    state.critical = saved.critical === true;
    state.sides = saved.sides.map(({crit,...side})=>side);
    state.field = saved.field;
    delete state.field.moveEffects;
    for (const key of ['isFairyAura','isDarkAura','isAuraBreak']) delete state.field[key];
    for (const side of state.field.sides) if (!sideInputs.isSwitching.values.includes(side.isSwitching)) delete side.isSwitching;
  }
} catch { /* A fresh session can start without local storage. */ }
let data;
let ordered = [];
refreshEngineContext();

const name = entry => entry.zh || entry.name || `图鉴编号 ${entry.num}`;
const term = (row, fallback = '名称待补充') => row?.zh || row?.name || fallback;
const natureName = value => term(data.natures[value.toLowerCase()],value);
const fold = value => value.normalize('NFKC').trim().toLowerCase();
const types = (entry,tera=false) => entry.types.map(type => {
  const label=typeNames[type] || type;
  const folder=tera && type!=='Stellar'?'tera/':'';
  const icon=(type==='Stellar'?settings.stellarIcons:settings.typeIcons) && typeImages[`./type-icons/${folder}${typeIds[type]}.png`];
  return `<span class="type type-icon${icon?' type-symbol':''}" data-type="${escape(type)}" title="${label}" role="img" aria-label="${label}">${icon?`<img src="${icon}" alt="" draggable="false">`:typeShort[type] || '？'}</span>`;
}).join('');
const typeColumn = entry => `<span class="aligned-types">${entry?types(entry):''}</span>`;
const format = () => (state.rule==='gen9'?data.nationalFormats:data.formats)?.[state.mode];
const formatLabel = () => format()?.name.replace('[Gen 9 Champions] ', '') || 'Gen9';
const reportFor = (source,mode) => source==='showdown'?data.usage?.[mode]:championCache[mode].ranking;
function championSpecies(id) {
  const mon=data?.species[id];
  if (!mon?.mega) return id;
  return [mon.preMega,mon.base].find(value=>value && value!==id && data.species[value]?.champions) || id;
}
const statsFor = (source,mode,id) => source==='showdown'?data.usage?.[mode]?.data[id]:championCache[mode].details[championSpecies(id)]?.data;
const calcStats = side => state.rule==='gen9'?data.nationalUsage?.[state.mode]?.data[side.id]:data.species[side.id]?.legal[state.mode]?statsFor(state.statsSource,state.mode,side.id):null;
const moveContext = () => state.rule==='champions' && state.scope==='champions'?`${state.statsSource}/${state.mode}`:`${state.rule}/${state.scope}/${state.statsSource}/${state.mode}`;
const rateLabel = value => Number.isFinite(value)?`${value.toFixed(1)}%`:'';
const total = points => axes.reduce((sum, axis) => sum + (points[axis] || 0), 0);
const dexFor = entry => entry.champions ? data.champions : data.historical?.[entry.poolSource] || data.national;
const calcDex = entry => state.rule==='gen9'?data.national:dexFor(entry);
const allowedCalcForm = entry => !!entry && (state.scope==='national' ||
  (entry.champions && (state.rule!=='gen9' || !!entry.national || !!generation.species.get(statsId(entry.name)))));
const calcEntry = id => {
  const entry=data.species[id];
  let result=entry;
  if (state.rule==='gen9') result={...entry,...(entry.national || generation.species.get(id)),poolSource:'national'};
  else if (!entry.champions && entry.national?.pool.length) result={...entry,pool:entry.national.pool,poolMethods:entry.national.poolMethods,poolSource:'national'};
  const abilities=Array.isArray(result.abilities)?result.abilities:Object.values(result.abilities || {}).map(statsId);
  return {...result,abilities:abilities.filter(ability=>generation.abilities.get(ability))};
};
const genderLabels={M:[maleIcon,'雄性'],F:[femaleIcon,'雌性'],N:[null,'无性别']};
function lockedGender(entry) {
  const modern=engine.api.Generations.get(9);
  const id=statsId(entry.name);
  const exact=entry.gender || generation.species.get(id)?.gender || modern.species.get(id)?.gender;
  const base=data.species[entry.base];
  const inherited=base?.gender || generation.species.get(entry.base)?.gender || modern.species.get(entry.base)?.gender;
  const gender=exact || inherited;
  return Object.hasOwn(genderLabels,gender)?gender:undefined;
}
const pokemonGender=(entry,gender)=>lockedGender(entry) || (gender==='F'?'F':'M');
const calcMoveData = (entry,id) => {
  const move=generation.moves.get(id);
  const localized=calcDex(entry).moves[id] || data.national.moves[id];
  return move?{...localized,...move}:undefined;
};
const versions = {champions:['冠军','宝可梦冠军'],sv:['朱紫','宝可梦 朱／紫'],
  bdsp:['晶钻','宝可梦 晶灿钻石／明亮珍珠'],swsh:['剑盾','宝可梦 剑／盾'],
  usum:['究日','精灵宝可梦 究极之日／究极之月'],
  oras:['宝石','宝可梦 欧米伽红宝石／阿尔法蓝宝石'],b2w2:['黑白2','宝可梦 黑2／白2'],hgss:['心魂','宝可梦 心金／魂银'],
  national:['全国','全国图鉴学习记录'],none:['暂无','暂无对应版本数据']};
const canonical = id => data.species[data.species[id]?.group] ? data.species[id].group : id;
const speedLevels=Array.from({length:13},(_,i)=>i-6);
const speedState = {scope:'doubles',tiers:new Set(Object.keys(speedTiers)),modifiers:new Set(['ability','scarf']),stages:new Set([0]),added:new Set(),imports:{},onlyAdded:false,ascending:false,expanded:false};
try {
  const saved = JSON.parse(localStorage.getItem('vgc-speed'));
  if (['doubles','singles','all',null].includes(saved?.scope)) speedState.scope=saved.scope;
  if (Array.isArray(saved?.tiers)) speedState.tiers=new Set(saved.tiers.filter(value=>Object.hasOwn(speedTiers,value)));
  if (Array.isArray(saved?.stages)) {
    speedState.stages=new Set([0,...saved.stages.filter(value=>speedLevels.includes(value))]);
    if (saved.version===2 && Array.isArray(saved.modifiers)) speedState.modifiers=new Set(saved.modifiers.filter(value=>Object.hasOwn(speedModifiers,value)));
  }
  if (Array.isArray(saved?.added)) speedState.added=new Set(saved.added.filter(id=>typeof id==='string'));
  if (saved?.imports && typeof saved.imports==='object') speedState.imports=saved.imports;
  speedState.ascending=saved?.ascending===true;
} catch { /* The speed page can use the default filters. */ }

function badge(label,title,kind) {
  return `<span class="badge game-badge ${kind}" role="img" aria-label="${escape(title)}" title="${escape(title)}">${escape(label)}</span>`;
}

function sourceBadge(entry, ranked=false) {
  if (!entry.champions) return versionBadge(entry.poolSource || entry.dataSource);
  if (ranked && !entry.legal[state.mode]) return badge('禁用','当前排位规则不可用','warn');
  return versionBadge('champions');
}

function versionBadge(key) {
  const [name,title]=versions[key] || versions.none;
  return badge(name,title,`game-${versions[key]?key:'none'}`);
}

function validSnapshot(next) {
  return next?.schema===2 && next.natures && next.formats?.doubles?.id && next.formats?.singles?.id &&
    ['champions','national'].every(key=>['moves','items','abilities'].every(table=>next[key]?.[table])) &&
    Object.keys(next.species || {}).length>=1000 && Object.values(next.species).every(entry=>
      typeof entry?.name==='string' && Array.isArray(entry.types) && Array.isArray(entry.pool) && entry.legal &&
      axes.every(axis=>Number.isFinite(entry.baseStats?.[axis])));
}

function updateData(next) {
  if (!validSnapshot(next)) throw new Error('数据包格式错误');
  const previous={data,ordered,dexId:state.dexId,sides:state.sides};
  try {
    data = next;
    refreshEngineContext();
    ordered = Object.entries(data.species).sort(([,a],[,b]) => a.num - b.num || a.name.localeCompare(b.name));
    for (const [id,entry] of ordered) entry.zh=normalizeSpeciesName(id,entry,entry.zh);
    if (!data.species[state.dexId]) state.dexId = data.species.incineroar ? 'incineroar' : ordered[0][0];
    reconcileSides();
    render();
    renderSyncStatus();
    if (effectPicker.open && effectTarget) renderEffectChoices();
  } catch (error) {
    ({data,ordered}=previous);
    Object.assign(state,{dexId:previous.dexId,sides:previous.sides});
    refreshEngineContext();
    if (data) render();
    throw error;
  }
}

function reconcileSides() {
  state.sides = [0, 1].map(i => {
    const saved = state.sides[i];
    if (saved && allowedCalcForm(data.species[saved.id])) {
      const previous=data.species[saved.id];
      const picked=canonical(saved.mega && !previous.mega ? megaFormId(saved) || saved.id : saved.id);
      const entry = calcEntry(picked);
      const {hits,zMoves,...stored}=saved;
      const maxOn=stored.maxOn ?? Boolean(stored.maxMode && !data.legacyMechanics?.crystals?.[stored.item]);
      const side={...stored,id:picked,ability:entry.abilities.includes(saved.ability)?saved.ability:entry.abilities[0] || '',
        gender:pokemonGender(entry,saved.gender),
        maxOn,teraOn:stored.teraOn ?? Boolean(stored.teraType && !maxOn),zOn:stored.zOn ?? Boolean(zMoves?.some(Boolean)),
        hitCount:stored.hitCount ?? hits?.find(count=>Number.isInteger(count) && count>0) ?? 0,
        item:entry.mega && !entry.requiredItems.includes(saved.item)?entry.requiredItems.find(calcItem) || '':saved.item,
        points:clampInvestment(saved.points,'champions'),evs:clampInvestment(saved.evs,'gen9')};
      if (side.ability!==saved.ability) resetAbilityState(side);
      delete side.mega;
      if (!side.moveOverrides) {
        const listed=commonMoves(side);
        side.moveOverrides={[moveContext()]:Object.fromEntries((saved.moves || []).flatMap((move,i)=>move && entry.pool.includes(move) && move!==listed[i]?[[i,move]]:[]))};
      }
      refreshMoves(side);
      return side;
    }
    const preferred = ['incineroar', 'rillaboom'][i];
    return newSide(allowedCalcForm(data.species[preferred]) ? preferred : ordered.find(([,p]) => allowedCalcForm(p))[0]);
  });
}

function newSide(id, preset = true) {
  const entry = calcEntry(id);
  const stats = calcStats({id});
  const {natures,spreads,joint}=calcPresets(stats);
  const side={id, ability:stats?.abilities?.find(a=>entry.abilities.includes(a)) || entry.abilities[0] || '',
    gender:pokemonGender(entry),
    item:entry.mega ? entry.requiredItems.find(calcItem) || '' : sortedRates(stats?.itemRates).find(([item])=>item==='' || calcItem(item))?.[0] ?? '',
    nature:preset ? joint[0]?.nature || natures[0]?.[0] || 'Hardy' : 'Hardy',
    points:preset && state.rule==='champions' ? {...(joint[0]?.points || (state.statsSource==='champions'?spreads[0]?.points:undefined) || emptyPoints())} : emptyPoints(),
    evs:preset && state.rule==='gen9'?{...(joint[0]?.points || emptyPoints())}:emptyPoints(),
    moves:[],moveOverrides:{},hitCount:0,teraOn:false,maxOn:false,zOn:false,boosts:{},hp:100,condition:''};
  refreshMoves(side);
  return side;
}

function commonMoves(side) {
  const entry=calcEntry(side.id);
  const stats=calcStats(side);
  const preset=(stats?.moves || []).filter(id=>entry.pool.includes(id) && generation.moves.get(id) && (!stats.moveRates || visibleRate(stats.moveRates[id])));
  if (preset.length) return preset.slice(0,8);
  return entry.pool.filter(id=>generation.moves.get(id)?.basePower>0)
    .sort((a,b)=>Number(!!entry.poolMethods?.[b]?.includes('level'))-Number(!!entry.poolMethods?.[a]?.includes('level'))).slice(0,8);
}

function refreshMoves(side) {
  const recommended=commonMoves(side);
  const overrides=side.moveOverrides?.[moveContext()] || {};
  const entry=calcEntry(side.id);
  const reserved=new Set();
  const explicit=Array.from({length:8},(_,i)=>{
    if (!Object.hasOwn(overrides,i)) return;
    const move=overrides[i];
    if (move==='') return '';
    if (!reserved.has(move) && entry.pool.includes(move) && generation.moves.get(move)) {
      reserved.add(move);
      return move;
    }
  });
  const moves=explicit.map((move,i)=>{
    if (move!==undefined) return move;
    const choice=recommended[i] && !reserved.has(recommended[i])?recommended[i]:recommended.find(id=>!reserved.has(id));
    if (choice) reserved.add(choice);
    return choice || '';
  });
  side.moves=moves;
}

function dexName(entry) {
  const text=name(entry);
  const start=text.search(/[（(]/u);
  if (start<0) return `<span>${escape(text)}</span>`;
  const expected=[];
  for (let i=start;i<text.length;i++) {
    const char=text[i];
    if (char==='(' || char==='（') expected.push(char==='('?')':'）');
    else if (char===expected.at(-1)) {
      expected.pop();
      if (!expected.length) {
        const main=(text.slice(0,start)+text.slice(i+1)).trim();
        const suffix=text.slice(start+1,i).trim();
        return `<span>${escape(main)}</span>${suffix?`<small class="dex-name-suffix" title="${escape(suffix)}">${escape(suffix)}</small>`:''}`;
      }
    }
  }
  return `<span>${escape(text)}</span>`;
}

function dexDetail() {
  const entry = data.species[state.dexId];
  const source = dexFor(entry);
  const pool=state.dexNationalMoves?entry.national?.pool || []:entry.pool;
  const head=`<div class="detail-head"><small>#${entry.num}</small><div class="dex-title-row"><h2 class="dex-display-name">${dexName(entry)}</h2><button data-dex-stats>${state.dexStats?'图鉴数据':'冠军数据'}</button></div><div class="tokens">${types(entry)}${sourceBadge(entry)}</div></div>`;
  if (state.dexStats) return head + `<div id="dex-statistics">${dexStatistics()}</div>`;
  return head+`
    <h3>种族值 <small>${total(entry.baseStats)}</small></h3>
    <div class="bars">${axes.map((axis,i) => `<div><span>${labels[i]}</span><meter min="0" max="255" value="${entry.baseStats[axis]}"></meter><strong>${entry.baseStats[axis]}</strong></div>`).join('')}</div>
    <h3>特性</h3><ul class="abilities">${entry.abilities.map(id => `<li>${dexResourceLink('ability',id,term(source.abilities[id]))}${effectDetail(description(source.abilities[id]))}</li>`).join('') || '<li><small>该版本无特性数据。</small></li>'}</ul>
    <div class="pool-heading"><div class="source-heading"><h3>招式池 <small data-pool-count>${pool.length}</small></h3><div class="pool-switch" role="group" aria-label="招式池版本">${[['version',entry.poolSource],['national','national']].map(([choice,key])=>{
      const [label,title]=versions[key] || ['正作','正作'];
      return `<button class="game-badge" data-dex-pool="${choice}" title="${title}" aria-pressed="${state.dexNationalMoves===(choice==='national')}">${label}</button>`;
    }).join('')}</div></div></div>${movePoolHeader(pool.length)}<div id="pool">${moveTable(entry, '')}</div>
    <div class="actions"><button data-send="0">设为我方</button><button data-send="1">设为对手</button></div>`;
}

const learnMethods={L:'升级',M:'招式机',E:'遗传',T:'教学',S:'配信',R:'特殊习得',D:'梦境世界',V:'跨版本传送'};

function moveLearningSources(entry,id,national) {
  const pool=national?entry.national:entry;
  const byGeneration=new Map();
  const priorities=Object.keys(learnMethods);
  for (const source of pool?.poolSources?.[id] || []) {
    const code=/^(\d+)([A-Z])/.exec(source);
    if (!code || code[2]==='C') continue;
    const generation=Number(code[1]);
    const method=priorities.includes(code[2])?code[2]:null;
    if (!byGeneration.has(generation) || (method && (!byGeneration.get(generation) ||
      priorities.indexOf(method)<priorities.indexOf(byGeneration.get(generation))))) byGeneration.set(generation,method);
  }
  const rows=[...byGeneration].sort(([a],[b])=>a-b).map(([generation,method])=>[
    national?`第${generation}世代`:versions[entry.poolSource]?.[0] || `第${generation}世代`,
    learnMethods[method] || '其他方式',
  ]);
  if (!rows.length && pool?.poolMethods?.[id]?.includes('sketch')) rows.push(['','写生']);
  return `<section class="move-learning"><h3>学习来源</h3>${rows.length?
    `<ul>${rows.map(([label,method])=>`<li>${label?`<span>${escape(label)}</span>`:''}<strong>${method}</strong></li>`).join('')}</ul>`:
    '<small class="subtle">暂无本招式的学习来源</small>'}</section>`;
}

const moveSortFields={
  type:{label:'属性',value:move=>typeNames[move.type] || move.type},
  category:{label:'类别',value:move=>categories[move.category] || move.category},
  power:{label:'威力',value:move=>move.basePower>0?move.basePower:null},
  accuracy:{label:'命中',value:move=>Number.isFinite(move.accuracy)?move.accuracy:null},
};
let moveSortKey='';
let moveSortOrder=0;
const moveSortDirection=key=>key===moveSortKey?moveSortOrder:0;

function movePoolHeader(count) {
  const sort=key=>`<button type="button" data-pool-sort="${key}" data-order="${moveSortDirection(key)}" aria-pressed="${Boolean(moveSortDirection(key))}" aria-controls="pool" title="${moveSortFields[key].label}排序">${moveSortFields[key].label}</button>`;
  return `<div class="move-title pool-move-header">${sort('type')}<input id="pool-filter" type="search" aria-label="按招式名称搜索" placeholder="按招式名称搜索" ${count?'':'disabled'}>${sort('category')}${sort('power')}${sort('accuracy')}</div>`;
}

function moveTable(entry, query) {
  const national=state.dexNationalMoves;
  const moves = national?data.national.moves:dexFor(entry).moves;
  if (national) entry=entry.national || {pool:[]};
  if (!entry.pool.length) return '<p>暂无对应版本的招式池数据。</p>';
  const needle=fold(query);
  const rows = entry.pool.map(id => [id,moves[id]]).filter(([,move]) => move && fold(`${term(move)} ${move.name}`).includes(needle));
  const field=moveSortFields[moveSortKey];
  rows.sort(([,a],[,b])=>{
    if (field && moveSortOrder) {
      const left=field.value(a), right=field.value(b);
      if ((left==null)!==(right==null)) return left==null?1:-1;
      if (left!=null && right!=null) {
        const order=typeof left==='number'?left-right:left.localeCompare(right,'zh-CN');
        if (order) return order*moveSortOrder;
      }
    }
    return term(a).localeCompare(term(b),'zh-CN');
  });
  if (!rows.length) return '<p>没有匹配的招式。</p>';
  return `<div class="dex-moves">${rows.map(([id,move])=>
    `<button class="effect-option" data-dex-move="${escape(id)}" aria-haspopup="dialog">${moveSummary(move)}</button>`).join('')}</div>`;
}

function renderDex() {
  app.innerHTML = `<section class="panel dex-lookup" aria-label="宝可梦图鉴"><div class="dex-lookup-bar"><input id="dex-search" type="search" aria-label="搜索宝可梦" aria-controls="dex-search-results" placeholder="搜索宝可梦" value="${escape(state.dexQuery)}"><button data-dex-national>${dexScopeLabel()}</button></div><div id="dex-search-results" ${state.dexSearching?'':'hidden'}></div></section><section class="panel detail" id="dex-detail">${dexDetail()}</section>`;
  renderDexSearch();
}

const dexScopeLabel=()=>calcChoices.scope[settings.showNational?'national':'champions'];

function renderResourceDex() {
  const {kind,scope}=resourceState;
  const {label,table}=resourceKinds[kind];
  const rows=Object.entries(data[scope][table]).filter(([,row])=>scope==='national' || row.available)
    .sort(([,a],[,b])=>term(a).localeCompare(term(b),'zh-CN'));
  app.innerHTML=`<section class="panel resource-dex" aria-label="招式、道具和特性图鉴"><div class="resource-toolbar" role="group" aria-label="图鉴类别与范围">${Object.entries(resourceKinds).map(([key,{label}])=>
    `<button data-resource-kind="${key}" aria-pressed="${kind===key}">${label}</button>`).join('')}<button data-resource-scope aria-label="图鉴范围 ${calcChoices.scope[scope]}">${calcChoices.scope[scope]}</button></div>
    <div class="resource-list" aria-label="${label}列表">${rows.map(([id,row])=>
      `<button class="effect-option" data-dex-${kind}="${escape(id)}" aria-haspopup="dialog">${kind==='move'?moveSummary(row):`<strong>${escape(term(row))}</strong>`}</button>`).join('') || '<p>暂无图鉴数据。</p>'}</div></section>`;
}

function statsRule(source,mode,report) {
  const name=data.formats[mode].name?.replace(/^\[Gen \d+ Champions\]\s*/i,'');
  if (source==='showdown') return name || '';
  return report?.regulation?`规则 ${report.regulation}`:'';
}

function statsContextInfo({source,mode},target) {
  const modern=target==='calc' && state.rule==='gen9';
  const report=modern?data.nationalUsage?.[mode]:reportFor(source,mode);
  const detail=source==='champions' && target==='dex'?championCache[mode].details[championSpecies(state.dexId)]:null;
  const updated=detail?.data?.generatedAt || report?.generatedAt || detail?.updated || report?.updated ||
    (source==='showdown' && report && !report.stale?settings.syncTimes.smogon:0);
  const date=updated?syncTime(updated):source==='showdown' && report?.month || '暂无';
  const rule=modern?formatLabel():statsRule(source,mode,report);
  const weighting=source==='showdown'?' · 1630 加权档':'';
  const [sourceLabel,modeLabel,dateLabel]=target==='calc'?['数据源','游戏模式','更新时间']:['来源','模式','更新'];
  const lines=[`${sourceLabel}：${statsSources[source]}${weighting}`,`${modeLabel}：${modes[mode]}${rule?` · ${rule}`:''}`,
    `${dateLabel}：${date}${report?.stale?'（缓存）':''}`];
  return lines.map((line,i)=>`<span${i===0?' class="stats-source-line"':''} title="${escape(line)}">${escape(line)}</span>`).join('');
}

function championStatsControls(target) {
  const context=target==='dex'?state.dexContext:state.board;
  const group=`${target}-stats`;
  return `<div class="choice-toolbar champion-stats-toolbar">${calcChoiceButton(group,'mode')}${calcChoiceButton(group,'source')}<small class="stats-context-info">${statsContextInfo(context,target)}</small></div>`;
}

const isRate = value => typeof value==='number' && Number.isFinite(value);
const nonzeroRate = value => isRate(value) && Number(value.toFixed(1))>0;
const visibleRate = value => nonzeroRate(value) && value>settings.minUsage;
const sortedRates = (rates,keepRankOnly=false) => Object.entries(rates || {})
  .filter(([,rate])=>visibleRate(rate) || (keepRankOnly && rate===null)).sort(([,a],[,b])=>(b??-1)-(a??-1));
const pointsGrid = points => `<span class="preset-points">${axes.map((axis,i)=>`<span><small>${labels[i]}</small><b>${points[axis] || 0}</b></span>`).join('')}</span>`;
const showRate = (rate,unfiltered=false) => (unfiltered?nonzeroRate(rate):visibleRate(rate))?`<small class="usage-rate">${rateLabel(rate)}</small>`:'';
const collapsedStats=new Set();

function statSection(title,rows) {
  return `<details class="stat-section" data-stat-section="${title}" ${collapsedStats.has(title)?'':'open'}><summary>${title}</summary><div class="stat-rows">${rows.join('') || '<p class="subtle">暂无符合条件的记录</p>'}</div></details>`;
}

function statRow(content,rate,unfiltered=false) {
  return `<div class="stat-row"><div>${content}</div>${showRate(rate,unfiltered)}</div>`;
}

function natureModifiers(nature,short=false) {
  if (!nature?.plus || !nature.minus || nature.plus===nature.minus) return short?'':'能力无修正';
  const stat=axis=>labels[axes.indexOf(axis)] || '';
  const mods=short?[`+${stat(nature.plus)}`, `-${stat(nature.minus)}`]:
    [`${stat(nature.plus)} +10%`, `${stat(nature.minus)} −10%`];
  return mods.map(mod=>`<span>${escape(mod)}</span>`).join(' ');
}

function natureStat(value) {
  return `${escape(natureName(value))} <small class="nature-mod">${natureModifiers(data.natures[statsId(value)])}</small>`;
}

function statSpreadTable(stats,includeNature) {
  const rows=(stats.spreads || stats.presets || []).filter(p=>visibleRate(p.rate));
  if (!rows.length) return [];
  const heading=[...(includeNature?['性格']:[]),...labels,'使用率'];
  return [`<table class="dex-spread-table" aria-label="能力点数使用率"><thead><tr>${heading.map((text,i)=>`<th scope="col"${includeNature && i===0?' class="spread-nature"':''}>${text}</th>`).join('')}</tr></thead><tbody>${rows.map(p=>`<tr>${includeNature?`<th scope="row">${p.nature?escape(natureName(p.nature)):'—'}</th>`:''}${axes.map(axis=>`<td>${p.points[axis] || 0}</td>`).join('')}<td>${rateLabel(p.rate)}</td></tr>`).join('')}</tbody></table>`];
}

function statMoveTable(stats,dex) {
  const rows=sortedRates(stats.moveRates).filter(([id])=>dex.moves[id]?.name);
  if (!rows.length) return [];
  const headings=['属性','招式','类别','威力','命中','使用率'];
  return [`<table class="dex-move-table" aria-label="招式使用率"><thead><tr>${headings.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.map(([id,rate])=>{
    const move=dex.moves[id];
    const values=[categories[move.category] || '—',move.basePower || '—',Number.isFinite(move.accuracy)?`${move.accuracy}%`:'—',rateLabel(rate)];
    return `<tr><td>${types({types:[move.type]})}</td><th scope="row"><button data-dex-move="${escape(id)}" aria-haspopup="dialog">${escape(term(move))}</button></th>${values.map(value=>`<td>${escape(value)}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table>`];
}

function showStatsStatus(mode,key) {
  if (championPending.has(`${mode}/${key}`)) return '<p class="subtle" role="status">正在获取冠军统计…</p>';
  const error=championErrors.get(`${mode}/${key}`);
  if (error) return `<p class="subtle" role="status">${escape(error)} <button data-retry-stats>重试</button></p>`;
  return '<p class="subtle">暂无此模式的统计数据。</p>';
}

function dexStatistics() {
  const {source,mode}=state.dexContext;
  const stats=statsFor(source,mode,state.dexId);
  const header=championStatsControls('dex');
  const championId=championSpecies(state.dexId);
  if (!stats) return header+(source==='champions' && data.species[state.dexId].champions?showStatsStatus(mode,championId):'<p class="subtle">该宝可梦暂无所选来源的统计数据。</p>');
  const combined=source==='champions' && championId!==state.dexId?`<p class="subtle">沿用${escape(name(data.species[championId]))}的统计。</p>`:'';
  const entry=data.species[state.dexId];
  const dex=dexFor(entry);
  const sections=[
    statSection('特性',Object.entries(stats.abilityRates || {}).sort((a,b)=>(b[1]??-1)-(a[1]??-1)).map(([id,rate])=>statRow(dexResourceLink('ability',id,term(dex.abilities[id] || data.national.abilities[id],id)),rate,true))),
    ...(source==='champions'?[statSection('性格',sortedRates(stats.natureRates).map(([value,rate])=>statRow(natureStat(value),rate)))]:[]),
    statSection(source==='champions'?'能力点数':'性格与能力点数',statSpreadTable(stats,source==='showdown')),
    statSection('招式',statMoveTable(stats,dex)),
    statSection('道具',sortedRates(stats.itemRates).map(([id,rate])=>statRow(dexResourceLink('item',id,id?term(dex.items[id] || data.national.items[id],id):'无道具'),rate))),
    statSection('同行宝可梦',sortedRates(stats.teammateRates,source==='champions').slice(0,10).map(([id,rate],i)=>{
      const mon=data.species[id];
      const cells=`<small class="stat-rank">${i+1}</small><span class="picker-name">${mon?dexName(mon):escape(id)}</span>${typeColumn(mon)}<span class="teammate-rate">${showRate(rate)}</span>`;
      return mon?`<button class="teammate-row" data-open-stats="${escape(id)}">${cells}</button>`:`<div class="teammate-row">${cells}</div>`;
    })),
  ];
  const legacy=source==='showdown' && !stats.moveRates?'<p class="subtle">在设置中更新 Smogon 即可补全招式、特性和同行统计。</p>':'';
  return header+combined+legacy+`<div class="stats-grid">${sections.join('')}</div>`;
}

function renderUsageBoard() {
  const {source,mode}=state.board;
  const report=reportFor(source,mode);
  const rankings=source==='champions'?report?.rankings:Object.entries(report?.data || {}).filter(([,row])=>visibleRate(row.usage*100))
    .sort(([,a],[,b])=>b.usage-a.usage).map(([id,row],i)=>({id,rank:i+1,rate:row.usage*100}));
  const rows=rankings?.map(({id,rank,rate,name:english})=>{
    const mon=data.species[id];
    const contents=`<small class="stat-rank">${rank}</small><span class="picker-name">${mon?dexName(mon):escape(english || id)}</span>${typeColumn(mon)}${showRate(rate)}`;
    return mon?`<button class="usage-board-row" data-open-stats="${escape(id)}">${contents}</button>`:`<div class="usage-board-row">${contents}</div>`;
  }).join('');
  const empty=source==='champions'?showStatsStatus(mode,'ranking'):report?'<p class="subtle">暂无符合使用率条件的宝可梦。</p>':'<p class="subtle">暂无所选规则的 Smogon 报告。</p>';
  app.innerHTML=`<section class="panel usage-board"><h2>冠军使用率榜</h2>${championStatsControls('board')}${rows || empty}</section>`;
}

function renderSettings() {
  app.innerHTML=`<div class="section-title"><h1>设置</h1></div><div class="settings-grid">
    <section class="panel settings-panel"><h2>外观</h2><div class="theme-options" role="group" aria-label="主题色">${Object.entries(themes).map(([key,label])=>
      `<button data-theme-option="${key}" aria-pressed="${key===settings.theme}"><span class="swatch swatch-${key}" aria-hidden="true"></span>${label}</button>`).join('')}</div>
      <label class="toggle"><input id="type-icons" type="checkbox" ${settings.typeIcons?'checked':''}>用图标显示属性</label>
      <label class="toggle"><input id="stellar-icons" type="checkbox" ${settings.stellarIcons?'checked':''}>用图标显示星晶</label></section>
    <section class="panel settings-panel"><h2>图鉴与统计</h2><div class="display-settings">
      <label class="toggle"><input data-national type="checkbox" ${settings.showNational?'checked':''}>默认显示全国图鉴</label>
      <label class="usage-threshold">使用率下限 <input id="min-usage" type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${settings.minUsage}"> %</label></div></section>
    <section class="panel settings-panel"><h2>伤害计算器</h2><label class="toggle"><input id="hide-status-moves" type="checkbox" ${settings.hideStatusMoves?'checked':''}>隐藏无直接伤害的招式结果</label></section>
    <section class="panel settings-panel"><h2>冠军速度线</h2><div class="display-settings">
      <label class="usage-threshold">排名上限 <input id="speed-top" type="number" min="1" max="2000" step="1" inputmode="numeric" value="${settings.speedTop}"></label>
      <label class="usage-threshold">常用配置使用率下限 <input id="speed-min-usage" type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${settings.speedMinUsage}"> %</label></div></section>
    <section class="panel settings-panel sync-panel"><div class="sync-panel-head"><h2>数据同步</h2><button data-sync="all">同步全部数据</button></div><div id="sync-diagnostics"></div><p id="sync-detail" class="subtle" role="status"></p></section>
  </div>`;
  renderSyncStatus();
}

const localDay = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const syncTime = stamp => {
  const date=new Date(stamp);
  return stamp?`${localDay(date)} ${date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})}`:'暂无';
};

function renderSyncStatus() {
  const championUpdate=Math.max(...Object.values(championCache).map(cache=>cache.ranking?.updated || 0));
  const lastUpdate=Math.max(championUpdate,...Object.values(settings.syncTimes));
  syncSummary.textContent=syncState.running?'同步中…':syncState.failed?(lastUpdate?'同步有异常 · 本地数据':'同步失败'):lastUpdate?`同步 ${syncTime(lastUpdate).slice(5)}`:'暂无同步数据';
  const diagnostics=document.querySelector('#sync-diagnostics');
  if (!diagnostics) return;
  const focused=document.activeElement?.dataset;
  document.querySelector('[data-sync="all"]').disabled=syncState.running;
  const ladder=mode=>{
    const report=data?.usage?.[mode];
    return report?`${report.month}${report.stale?'（缓存）':''}`:'暂无统计';
  };
  const championStatus=mode=>{
    const date=championCache[mode].ranking?.updated;
    return date?localDay(new Date(date)).slice(0,7):'暂无统计';
  };
  const statusLines={
    showdown:[data?.commit?.slice(0,7) || '暂无数据'],
    smogon:[`单打 ${ladder('singles')}`,`双打 ${ladder('doubles')}`],
    champions:[`单打 ${championStatus('singles')}`,`双打 ${championStatus('doubles')}`],
    pokeapi:[],engine:[`v${engine.version}`],
  };
  diagnostics.innerHTML=Object.entries(syncSources).map(([key,[label,description]])=>{
    const updated=Math.max(settings.syncTimes[key] || 0,key==='champions'?championUpdate:0);
    const lines=[...statusLines[key],`最后更新时间 ${syncTime(updated)}`];
    if (syncState.results[key]) lines.push(syncState.results[key]);
    return `<div class="sync-source"><div><strong>${label}</strong><small>${description}</small>${lines.map(line=>`<small>${escape(line)}</small>`).join('')}</div><div class="sync-source-actions"><button data-sync="${key}" aria-label="更新 ${label}" ${syncState.running?'disabled':''}>${syncState.pending===key?'更新中…':'更新'}</button><label class="toggle"><input data-daily="${key}" type="checkbox" aria-label="${label}每日更新" ${settings.daily[key]?'checked':''}>每日更新</label></div></div>`;
  }).join('');
  if (focused?.sync && !syncState.running) diagnostics.querySelector(`[data-sync="${focused.sync}"]`)?.focus({preventScroll:true});
  if (focused?.daily) diagnostics.querySelector(`[data-daily="${focused.daily}"]`)?.focus({preventScroll:true});
  const detail=document.querySelector('#sync-detail');
  detail.textContent=syncState.message;
  detail.hidden=!syncState.message;
}

function saveSettings() {
  try {localStorage.setItem('vgc-settings',JSON.stringify(settings));} catch { /* Settings still apply in this session. */ }
}

function applySettings() {
  document.documentElement.dataset.theme=settings.theme;
  updateThemeBackground();
  saveSettings();
  document.querySelectorAll('[data-national]').forEach(input=>{input.checked=settings.showNational;});
  const dexToggle=document.querySelector('[data-dex-national]');
  if (dexToggle) {
    dexToggle.textContent=dexScopeLabel();
    renderDexSearch();
  }
  if (picker.open) pickerList(pickerSearch.value);
}

function updateThemeBackground() {
  const canvas=getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
  if (canvas) document.querySelector('meta[name="theme-color"]').content=canvas;
}

updateThemeBackground();
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',updateThemeBackground);

function pokemon(i) {
  const side = state.sides[i];
  const entry = activeForm(side);
  const dex = calcDex(entry);
  const ability=dex.abilities[side.ability]?.name || generation.abilities.get(side.ability)?.name;
  const max=dynamaxMode(side,entry);
  const args = {overrides:{name:entry.name, types:entry.types, baseStats:entry.baseStats, weightkg:entry.weightkg,
    abilities:{0:dex.abilities[entry.abilities[0]]?.name}, baseSpecies:data.species[entry.base]?.name},
    level:generation.num===0?50:side.level || 50, nature:side.nature, gender:pokemonGender(entry,side.gender), ability, ...pokemonAbilityState(side),
    item:calcItem(side.item)?.name, evs:investment(side), ivs:generation.num===0?undefined:side.ivs,
    isDynamaxed:max || undefined,
    teraType:generation.num===9 && side.teraOn && !max?side.teraType || undefined:undefined, boosts:side.boosts, status:side.condition};
  const full = new engine.api.Pokemon(generation, entry.name, args);
  return new engine.api.Pokemon(generation, entry.name, {...args, curHP:Math.max(1, Math.round(full.maxHP(true) * side.hp / 100))});
}

function investment(side) {return generation.num===0?side.points:side.evs ||= emptyPoints();}
const maxPoint = () => investmentLimits(data,state.rule).perStat;
const pointBudget = () => investmentLimits(data,state.rule).total;
function clampInvestment(points,rule) {
  const limits=investmentLimits(data,rule);
  let remaining=limits.total;
  return Object.fromEntries(axes.map(axis=>{
    const value=Math.min(limits.perStat,remaining,Math.max(0,Math.trunc(Number(points?.[axis])||0)));
    remaining-=value;
    return [axis,value];
  }));
}
function setInvestment(side,axis,value) {
  const points=investment(side);
  const limit=Math.min(maxPoint(),Math.max(0,pointBudget()-total(points)+(points[axis] || 0)));
  points[axis]=Math.min(limit,Math.max(0,Math.trunc(Number(value)||0)));
  return points[axis];
}

function setIV(side,axis,value) {
  return (side.ivs ||= {})[axis]=Math.min(31,Math.max(0,Math.trunc(Number(value)||0)));
}

function resetAbilityState(side) {
  for (const key of Object.keys(abilityControls)) delete side[key];
}

function pokemonAbilityState(side) {
  const result = {};
  if (abilityControls.abilityOn.has(side.ability)) result.abilityOn=Boolean(side.abilityOn);
  if (abilityControls.alliesFainted.has(side.ability)) result.alliesFainted=Math.min(5,Math.max(0,Math.trunc(Number(side.alliesFainted) || 0)));
  if (abilityControls.boostedStat.has(side.ability)) result.boostedStat=['',...axes.slice(1)].includes(side.boostedStat)?side.boostedStat || 'auto':'auto';
  return result;
}

function abilityInputs(side,i) {
  const values = pokemonAbilityState(side);
  const attribute = key=>`data-ability-state="${key}" data-side="${i}"`;
  const inputs = [];
  if ('abilityOn' in values) inputs.push(fieldCheckbox(selectedEffect(side,'ability'),attribute('abilityOn'),values.abilityOn));
  if ('alliesFainted' in values) inputs.push(calcChoiceButton('ability','alliesFainted',{i,compact:true}));
  if ('boostedStat' in values) inputs.push(calcChoiceButton('ability','boostedStat',{i,compact:true}));
  return inputs.join('');
}

function megaFormId(side) {
  if (!championItem(side.item)) return undefined;
  const entry = data.species[side.id];
  return ordered.find(([,p]) => p.mega && p.base === entry.base && p.requiredItems.includes(side.item) && p.champions)?.[0];
}

function activeForm(side) { return calcEntry(side.id); }

function championItem(id) {
  const item = data.champions.items[id];
  return item?.available && generation.items.get(id) ? item : undefined;
}

function calcItem(id) {
  if (generation.num===0) return championItem(id);
  const item=generation.items.get(id);
  return item?{...item,...data.national.items[id]}:undefined;
}

const legacyMechanicsEnabled=()=>generation.num===9 && state.scope==='national';
const maxNames={max:'极巨化',gmax:'超极巨化'};
const canUseMax=entry=>legacyMechanicsEnabled() && !entry.mega;

function gigantamaxMove(entry) {
  const name=generation.species.get(statsId(entry.name))?.canGigantamax;
  return name && generation.moves.get(statsId(name))?name:undefined;
}

function configuredMax(side,entry) {
  if (!canUseMax(entry)) return '';
  if (side.maxMode==='gmax') return gigantamaxMove(entry)?'gmax':'';
  return side.maxMode==='max'?'max':'';
}

function dynamaxMode(side,entry) {
  if (!side.maxOn || side.zOn || side.teraOn) return false;
  const mode=configuredMax(side,entry);
  return mode==='gmax'?'gmax':mode==='max';
}

function configuredMove(side,entry,slot) {
  const id=side.moves[slot];
  const base=generation.moves.get(id);
  if (!base) return {};
  const useMax=dynamaxMode(side,entry);
  const item=calcItem(side.item)?.name;
  const ability=calcDex(entry).abilities[side.ability]?.name || generation.abilities.get(side.ability)?.name;
  const range=moveHitRange(base);
  const hits=side.hitCount && range?Math.min(range[1],Math.max(range[0],side.hitCount)):undefined;
  const args={item,ability,isCrit:state.critical,hits};
  const make=conversion=>new engine.api.Move(generation,base.name,{...args,...conversion});
  let active,z;
  if (useMax && base.maxMove) {
    try {active=make({useMax,overrideMove:useMax==='gmax'?gigantamaxMove(entry):undefined});}
    catch { /* A release may be missing the converted move. */ }
  }
  const crystal=legacyMechanicsEnabled() && data.legacyMechanics?.crystals?.[side.item];
  if (item && base.zMove?.basePower && crystal &&
    (crystal.type===base.type || crystal.from===base.name && (!crystal.users?.length || crystal.users.includes(entry.name)))) {
    try {
      const converted=make({useZ:true});
      if (converted.name!==base.name && (typeof crystal.move!=='string' || crystal.move===converted.name)) z=converted;
    } catch { /* A release may be missing the converted move. */ }
  }
  active ||= (side.zOn?z:undefined) || make({});
  const local=calcMoveData(entry,id);
  const summary=active.name===base.name?local:{...data.national.moves[statsId(active.name)],name:active.name,
    type:active.type,category:active.category,basePower:active.bp};
  return {summary,active,z,hits:active.name===base.name?range:null};
}

function resultMoveOptions(side) {
  const entry=activeForm(side);
  return side.moves.map((id,slot)=>{
    try {return configuredMove(side,entry,slot);}
    catch {return {summary:calcMoveData(entry,id),failed:true};}
  });
}

function resultControls(side,entry,moves,i) {
  const controls=[];
  const pill=(key,label,pressed)=>`<button type="button" class="mechanic-pill" data-use-mechanic="${key}" data-side="${i}" aria-pressed="${Boolean(pressed)}">${escape(label)}</button>`;
  if (generation.num===9 && side.teraType) controls.push(pill('tera',`太晶 · ${typeNames[side.teraType] || side.teraType}`,side.teraOn));
  const max=configuredMax(side,entry);
  if (max) controls.push(pill('max',maxNames[max],dynamaxMode(side,entry)));
  controls.push(abilityInputs(side,i));
  if (moves.some(move=>move.z)) controls.push(fieldCheckbox('Z 招式',`data-use-mechanic="z" data-side="${i}"`,side.zOn && !dynamaxMode(side,entry)));
  if (moves.some(move=>move.hits)) controls.push(calcChoiceButton('hits','hits',{i,compact:true}));
  const content=controls.join('');
  return content?`<div class="actions compact field-effects result-controls">${content}</div>`:'';
}

function description(row={}) {
  const chinese=row.gameDesc?.zh || row.zhDesc;
  if (chinese) return {text:chinese};
  const english=row.gameDesc?.en || row.desc;
  return english ? {text:english,english:true} : null;
}

function effectDetail(info) {
  if (!info?.text) return '';
  return `<small class="effect-detail"${info.english?' lang="en"':''}>${escape(info.text)}</small>`;
}

function moveSummary(move,showStats=true,rate) {
  if (!move) return '<span class="move-title"><span class="move-type"></span><strong>选择招式</strong></span>';
  const accuracy=showStats && Number.isFinite(move.accuracy)?`${move.accuracy}%`:'—';
  const metric=(key,label,value)=>`<span class="move-metric move-${key}"><small>${label}</small><b>${escape(value)}</b></span>`;
  return `<span class="move-title${isRate(rate)?' with-rate':''}"><span class="move-type">${types({types:[move.type || '未知']})}</span><strong>${escape(term(move))}</strong>${metric('category','类别',showStats?categories[move.category] || '—':'—')}${metric('power','威力',showStats?move.basePower || '—':'—')}${metric('accuracy','命中',accuracy)}${isRate(rate)?metric('rate','使用率',rateLabel(rate)):''}</span>`;
}

function moveButton(side,slot,move) {
  return `<button class="effect-option move-button" data-calc-move="${slot}" data-side="${side}" aria-haspopup="dialog" aria-label="更换${side?'对手':'我方'}招式 ${slot+1}${move?` · ${escape(term(move))}`:''}">${moveSummary(move)}</button>`;
}

const stageLabel = value => value>0?`+${value}`:String(value).replace('-','−');

function selectedEffect(side,key) {
  const entry = activeForm(side);
  if (key==='ability') return term(calcDex(entry).abilities[side.ability] || generation.abilities.get(side.ability),'无特性');
  if (key==='item') return side.item ? term(calcItem(side.item) || data.national.items[side.item],side.item) : '无道具';
  if (key==='nature') return natureName(side.nature);
  return conditions[side.condition]?.name || side.condition || conditions[''].name;
}

function effectOptions(side,key) {
  const stats=calcStats(side);
  if (key==='condition') return ['',...pokemonInputs.status.values.filter(Boolean)].map(value=>({value,label:conditions[value]?.name || value,info:{text:conditions[value]?.desc || ''}}));
  if (key==='nature') {
    const natureOrder=(row,key)=>row.plus && row.minus && row.plus!==row.minus?axes.indexOf(row[key]):axes.length;
    return Object.values(data.natures).sort((a,b)=>natureOrder(a,'plus')-natureOrder(b,'plus') || natureOrder(a,'minus')-natureOrder(b,'minus') || term(a).localeCompare(term(b),'zh-CN'))
      .map(row=>({value:row.name,label:term(row),nature:row,rate:stats?.natureRates?.[row.name]}));
  }
  if (key==='ability') {
    const entry=activeForm(side);
    const table=calcDex(entry).abilities;
    return entry.abilities.map(value=>({value,label:term(table[value] || generation.abilities.get(value),value),info:description(table[value] || {})}));
  }
  const entry=activeForm(side);
  const valid=(generation.num===0?Object.entries(data.champions.items):[...generation.items].map(item=>[item.id,calcItem(item.id)]))
    .filter(([id])=>calcItem(id) && (!entry.mega || entry.requiredItems.includes(id)));
  const toOption=([value,row],disabled=false)=>({value,label:term(row),englishName:row.name,info:description(row),disabled,rate:stats?.itemRates?.[value]});
  const rows=[...(entry.mega?[]:[{value:'',label:'无道具',rate:stats?.itemRates?.['']}]),...valid.map(row=>toOption(row))];
  if (!entry.mega && side.item && !calcItem(side.item) && !rows.some(row=>row.value===side.item)) rows.push(toOption([side.item,data.national.items[side.item] || {name:side.item}],true));
  const order=option=>visibleRate(option.rate)?option.rate:-1;
  rows.sort((a,b)=>order(b)-order(a) || Number(b.value==='')-Number(a.value==='') || Number(Boolean(a.disabled))-Number(Boolean(b.disabled)) || a.label.localeCompare(b.label,'zh-CN'));
  return rows;
}

function renderMoveChoices(i,slot) {
  const side=state.sides[i];
  const entry=calcEntry(side.id);
  const preferred=commonMoves(side);
  const moves=[...new Set([...preferred.filter(id=>entry.pool.includes(id)),...entry.pool])];
  const query=fold(effectSearch.value);
  const rows=moves.map(id=>[id,calcMoveData(entry,id)]).filter(([,move])=>move && (!query || fold(`${term(move)} ${move.name}`).includes(query)));
  const empty=query?'':`<button class="effect-option move-option" data-move-choice="" aria-pressed="${!side.moves[slot]}"><strong>清空此招式</strong></button>`;
  effectChoices.innerHTML=empty+(rows.length?rows.map(([id,move])=>`<button class="effect-option move-option" data-move-choice="${escape(id)}" aria-pressed="${side.moves[slot]===id}">${moveSummary(move)}${effectDetail(description(move))}</button>`).join(''):'<p class="effect-empty">没有符合条件的招式。</p>');
}

function renderBoostChoices(i,axis) {
  const current=state.sides[i].boosts[axis] || 0;
  const choices=group=>`<div class="stage-track">${group.map(value=>`<button data-stage-choice="${value}" aria-pressed="${value===current}" data-direction="${Math.sign(value)}">${stageLabel(value)}</button>`).join('')}</div>`;
  effectChoices.innerHTML=`<div class="stage-axis" role="group" aria-label="能力等级 −6 至 +6">${choices([-1,-2,-3,-4,-5,-6])}${choices([1,2,3,4,5,6])}</div>`;
}

function moveHitRange(move) {
  return Array.isArray(move?.multihit)?move.multihit:move?.multiaccuracy && move.multihit?[1,move.multihit]:null;
}

function calcChoice(group,key,i) {
  const side=state.sides[i];
  if (group==='dex-stats' || group==='board-stats') {
    const context=group==='dex-stats'?state.dexContext:state.board;
    return {label:key==='mode'?calcChoiceLabels.mode:calcChoiceLabels.preferredStats,
      value:context[key],choices:Object.entries(key==='mode'?modes:statsSources),apply:value=>{context[key]=value;}};
  }
  if (group==='config') {
    const stats=key==='preferredStats';
    const choices=stats && !isChampionCalculator()?[['showdown',statsSources.showdown]]:Object.entries(calcChoices[key]);
    return {label:calcChoiceLabels[key],value:stats?state.statsSource:state[key],choices,disabled:choices.length===1,apply:value=>{
      state[key]=value;
      refreshEngineContext();
      reconcileSides();
    }};
  }
  if (group==='side-field' || group==='global-field') {
    const perSide=group==='side-field';
    const values=perSide?state.field.sides[i]:state.field;
    const spec=(perSide?sideInputs:fieldInputs)[key];
    const label=perSide?sideEffectName(key):fieldEffectName(key);
    const choices=key==='spikes'?spikeLayers.map(n=>[n,n?`${n} 层`:'无']):
      [['',key==='isSwitching'?'正常':'无'],...(spec?.values || []).filter(Boolean).map(value=>[value,key==='isSwitching'?({out:'换出',in:'换入'}[value] || value):value])];
    return {label,value:values[key] ?? choices[0][0],choices,disabled:!spec || disabledEnvironment.has(key),apply:value=>{values[key]=value;}};
  }
  if (group==='ability') {
    if (key==='alliesFainted') return {label:'已倒下队友',value:pokemonAbilityState(side).alliesFainted,
      choices:Array.from({length:6},(_,n)=>[n,n]),apply:value=>{side.alliesFainted=value;}};
    return {label:'特性强化能力',value:side.boostedStat || '',choices:[['','自动'],...axes.slice(1).map((axis,j)=>[axis,labels[j+1]])],
      apply:value=>{side.boostedStat=value;}};
  }
  if (group==='hits') {
    const counts=[...new Set(resultMoveOptions(side).flatMap(({hits})=>hits?
      Array.from({length:hits[1]-hits[0]+1},(_,j)=>hits[0]+j):[]))].sort((a,b)=>a-b);
    const value=side.hitCount && counts.length?Math.min(counts.at(-1),Math.max(counts[0],side.hitCount)):0;
    return {label:'连击次数',value,choices:[[0,'默认'],...counts.map(count=>[count,count])],
      disabled:!counts.length,apply:value=>{side.hitCount=value;}};
  }
  const entry=activeForm(side);
  if (key==='teraType') return {label:'太晶属性',value:side.teraType || '',
    choices:[['','不可用'],...[...generation.types].filter(type=>type.name!=='???').map(type=>[type.name,typeNames[type.name] || type.name,undefined,type.name])],
    apply:value=>{side.teraType=value;if (!value) side.teraOn=false;}};
  const gmax=gigantamaxMove(entry);
  const dataRow=gmax && data.national.moves[statsId(gmax)];
  return {label:'极巨化',value:configuredMax(side,entry),
    choices:[['','不可用'],['max',maxNames.max],...(gmax?[['gmax',maxNames.gmax,dataRow?description(dataRow):undefined]]:[])],
    apply:value=>{side.maxMode=value;if (!value) side.maxOn=false;}};
}

function calcChoiceButton(group,key,{i,compact=false}={}) {
  const choice=calcChoice(group,key,i);
  const selected=choice.choices.find(([value])=>value===choice.value) || choice.choices[0];
  const [,value,,type]=selected;
  const numberBox=key==='spikes' || key==='hits' || key==='alliesFainted';
  const fieldBox=numberBox || key==='isSwitching';
  const cycle=group==='config' || group==='dex-stats' || group==='board-stats';
  const content=fieldBox?`<strong class="field-choice-value">${escape(numberBox?(choice.value ?? 0):value)}</strong><span>${escape(choice.label)}</span>`:
    `<small>${escape(choice.label)}${cycle?cycleIcon:''}</small><strong${type?' class="tokens"':''}>${type?types({types:[type]},key==='teraType'):''}${escape(value)}</strong>`;
  return `<button type="button" class="calc-choice${compact?' compact-choice':''}${fieldBox?' field-choice':''}" data-choice-group="${group}" data-choice-key="${key}" ${i===undefined?'':`data-side="${i}"`} ${cycle?'data-cycle-choice':'aria-haspopup="dialog"'} ${choice.disabled?'disabled':''}${fieldBox?` aria-label="${escape(choice.label)} ${escape(value)}"`:''}>${content}</button>`;
}

function renderEffectChoices() {
  const {i,key,slot,axis}=effectTarget;
  if (effectTarget.group) {
    const choice=calcChoice(effectTarget.group,key,i);
    effectChoices.innerHTML=choice.choices.map(([value,label,info,type])=>
      `<button class="effect-option" data-calc-choice="${escape(value)}" aria-pressed="${value===choice.value}" ${choice.disabled?'disabled':''}><span class="effect-name">${type?types({types:[type]},key==='teraType'):''}<strong>${escape(label)}</strong></span>${effectDetail(info)}</button>`).join('');
    return;
  }
  if (key==='move') {renderMoveChoices(i,slot);return;}
  if (key==='boost') {renderBoostChoices(i,axis);return;}
  if (environments[key]) {
    const selected=resolvedEnvironment(key);
    effectChoices.innerHTML=['',...fieldInputs[key].values].map(value=>{
      const row=environments[key][value];
      return `<button class="effect-option" data-env-choice="${escape(value)}" aria-pressed="${selected===value}"><strong>${escape(row?.name || value)}</strong>${row?.desc?effectDetail({text:row.desc}):''}</button>`;
    }).join('');
    return;
  }
  if (fieldEffectGroups[key]) {
    effectChoices.innerHTML=Object.entries(fieldEffectGroups[key]).filter(([value])=>fieldInputs[value] && supportedField.has(value)).map(([value,desc])=>{
      const disabled=disabledEnvironment.has(value);
      return `<button class="effect-option" data-env-effect="${value}" aria-pressed="${!disabled && Boolean(state.field[value])}" ${disabled?`disabled title="${escape(disabledEnvironment.get(value))}"`:''}><strong>${escape(fieldEffectName(value))}</strong>${effectDetail({text:desc})}</button>`;
    }).join('');
    return;
  }
  const side=state.sides[i];
  const picked=side[key];
  const query=fold(effectSearch.value);
  const options=effectOptions(side,key).filter(row=>!query || fold(`${row.label} ${row.englishName || ''}`).includes(query));
  effectChoices.innerHTML=options.map(({value,label,info,nature,disabled,rate})=>{
    const detail=nature?`<span class="nature-mod">${natureModifiers(nature,true)}</span>`:effectDetail(info);
    return `<button class="effect-option${nature?' nature-option':''}" data-effect-choice="${escape(value)}" aria-pressed="${value===picked}" ${disabled?'disabled':''}><span class="effect-name"><strong>${escape(label)}</strong>${showRate(rate)}${disabled?badge('禁用','冠军不可用，仅查看','warn'):''}</span>${detail}</button>`;
  }).join('') || '<p class="effect-empty">没有匹配的选项。</p>';
}

function dexResourceLink(kind,id,label) {
  return `<button class="dex-resource-link" data-dex-${kind}="${escape(id)}" aria-haspopup="dialog">${escape(label)}</button>`;
}

function openDexResource(kind,id) {
  const {label,table}=resourceKinds[kind];
  const fromCatalog=state.page==='resources';
  const entry=data.species[state.dexId];
  const national=kind==='move' && !state.dexStats && state.dexNationalMoves;
  const dex=fromCatalog?data[resourceState.scope]:national?data.national:dexFor(entry);
  const row=kind==='item' && !id?{zh:'无道具'}:
    dex[table][id] || (!fromCatalog && kind!=='move'?data.national[table][id]:undefined);
  const title=`${label}详情`;
  const content=kind==='move' && row?moveSummary(row):`<strong>${escape(term(row,title))}</strong>`;
  document.querySelector('#dex-resource-content').innerHTML=content+effectDetail(description(row))+
    (!fromCatalog && kind==='move'?moveLearningSources(entry,id,national):'');
  dexResourceDetail.setAttribute('aria-label',title);
  dexResourceDetail.showModal();
}

function openEffectPicker(target,title) {
  effectTarget=target;
  const item=!target.group && target.key==='item';
  const search=item || target.key==='move';
  document.querySelector('#effect-picker-title').textContent=title;
  document.querySelector('#zero-stage').hidden=target.key!=='boost';
  document.querySelector('#effect-search-label').textContent=item?'搜索道具':'搜索招式';
  document.querySelector('#effect-search-row').hidden=!search;
  effectSearch.value='';
  renderEffectChoices();
  effectChoices.scrollTop=0;
  effectPicker.showModal();
}

function sidePanel(i) {
  const side = state.sides[i];
  const entry = activeForm(side);
  const points = investment(side);
  const pointLabel=generation.num===0?'能力点数':'努力值';
  const modern=generation.num===9;
  const showMax=canUseMax(entry);
  const natureMods=natureModifiers(data.natures[statsId(side.nature)],true);
  const locked=lockedGender(entry);
  const gender=pokemonGender(entry,side.gender);
  const [genderImage,genderLabel]=genderLabels[gender];
  const genderContent=genderImage?`<img src="${genderImage}" alt="" draggable="false">`:'–';
  const genderBadge=locked?`<span class="gender-icon gender-${gender}" role="img" aria-label="${genderLabel}" title="${genderLabel}">${genderContent}</span>`:
    `<button type="button" class="gender-icon gender-${gender}" data-gender-side="${i}" aria-label="${genderLabel}，点击切换性别" title="${genderLabel}，点击切换性别">${genderContent}</button>`;
  const weight=Number.isFinite(entry.weightkg) && entry.weightkg>0?`${entry.weightkg} kg`:'—';
  const speciesName=escape(name(entry));
  const scopeBadge=versionBadge(modern || !entry.champions?'national':'champions');
  const legalityBadge=!modern && entry.champions && !entry.legal[state.mode]?sourceBadge(entry,true):'';
  return `<section class="panel side side-${i}"><div class="side-head"><button class="species-picker-button" data-picker="${i}" aria-haspopup="dialog" title="${speciesName}">${speciesName}</button>${genderBadge}</div>
    <div class="tokens side-tokens">${types(entry)}<small class="species-weight" aria-label="体重 ${weight}">${weight}</small><label class="side-level"${modern?'':' title="冠军规则固定为 50 级"'}>等级<input type="number" inputmode="numeric" min="1" max="100" data-side="${i}" data-level value="${modern?side.level || 50:50}" ${modern?'':'readonly'}></label>${legalityBadge}<span class="side-source">${scopeBadge}</span></div>
    <div class="form-grid effect-controls">${['ability','item','nature','condition'].map(key=>`<button data-effect-picker="${key}" data-side="${i}" aria-haspopup="dialog"><small>${effectLabels[key]}</small><span class="tokens"><strong>${escape(selectedEffect(side,key))}</strong>${key==='nature' && natureMods?`<small class="nature-mod">${natureMods}</small>`:''}${key==='item' && side.item && !calcItem(side.item)?badge('禁用','当前引擎不可用，按无道具计算','warn'):''}</span></button>`).join('')}${modern?calcChoiceButton('mechanic','teraType',{i}):''}${showMax?calcChoiceButton('mechanic','maxMode',{i}):''}</div>
    <label class="hp">剩余 HP <input data-side="${i}" data-key="hp" type="range" min="1" max="100" value="${side.hp}"><output id="hp-${i}">${side.hp}%</output></label>
    <h3>${pointLabel} <small id="total-${i}">${total(points)} / ${pointBudget()}</small></h3>
    <div class="presets">${renderPresets(side,i)}</div>
    ${statEditor(side,i,points,pointLabel,modern)}
    <h3 class="source-heading">招式 ${versionBadge(entry.poolSource)}</h3><div class="move-controls">${side.moves.map((_,j) =>
      `<div class="move-editor-row">${moveButton(i,j,configuredMove(side,entry,j).summary)}</div>`).join('')}</div></section>`;
}

function statEditor(side,i,points,pointLabel,modern) {
  const headings=['能力',...(modern?['个体值']:[]),pointLabel,'实数','等级'];
  const rows=axes.map((axis,j)=>{
    const label=labels[j];
    const stage=stageLabel(side.boosts[axis] || 0);
    const shortcuts=(kind,limit,label)=>[[limit,'置满'],[0,'置零']].map(([value,text])=>
      `<button class="max-point" data-side="${i}" data-set-${kind}="${axis}" data-point-value="${value}" aria-label="${label}${text}">${text}</button>`).join('');
    return `<div class="stat-control"><label class="${statModifier(side,axis)}" for="point-${i}-${axis}">${label}</label>
      ${modern?`<div class="point-editor"><input id="iv-${i}-${axis}" aria-label="${label}个体值" type="number" inputmode="numeric" min="0" max="31" data-side="${i}" data-iv="${axis}" value="${side.ivs?.[axis] ?? 31}">${shortcuts('iv',31,`${label}个体值`)}</div>`:''}
      <div class="point-editor"><input id="point-${i}-${axis}" aria-label="${label}${pointLabel}" data-side="${i}" data-point="${axis}" type="number" inputmode="numeric" min="0" max="${maxPoint()}" value="${points[axis] || 0}">${shortcuts('point',maxPoint(),label)}</div>
      <b id="stat-${i}-${axis}">—</b>
      ${j?`<button class="stage-button" aria-label="${label}能力等级 ${stage}" aria-haspopup="dialog" data-side="${i}" data-boost-picker="${axis}">${stage}</button>`:'<span></span>'}</div>`;
  });
  return `<div class="stat-controls with-max${modern?' has-ivs':''}"><div class="stat-control stat-heading" aria-hidden="true">${headings.map(heading=>`<span>${heading}</span>`).join('')}</div>${rows.join('')}</div>`;
}

function statModifier(side,axis) {
  const nature=data.natures[statsId(side.nature)];
  if (nature?.plus===nature?.minus) return '';
  return nature?.plus===axis?'nature-up':nature?.minus===axis?'nature-down':'';
}

function calcPresets(stats) {
  const limits=investmentLimits(data,state.rule);
  const usable=p=>visibleRate(p.rate) && validInvestment(axes.map(axis=>p.points?.[axis]),limits);
  return {
    natures:sortedRates(stats?.natureRates).slice(0,3),
    spreads:(stats?.spreads || []).filter(usable).slice(0,3),
    joint:(stats?.presets || []).filter(usable),
  };
}

function renderPresets(side,i) {
  const stats=calcStats(side);
  const {natures,spreads,joint}=calcPresets(stats);
  const button=(kind,index,picked,content)=>`<button data-preset-kind="${kind}" data-preset="${index}" data-side="${i}" aria-pressed="${picked}">${content}</button>`;
  const spreadRow=p=>pointsGrid(p.points)+showRate(p.rate);
  if (state.statsSource==='champions' && stats) {
    if (natures.length || spreads.length) return `<div class="split-presets"><small>性格</small><small>能力点数</small>${Array.from({length:Math.max(natures.length,spreads.length)},(_,j)=>{
      const n=natures[j],p=spreads[j];
      return (n?button('nature',j,side.nature===n[0],`<b>${escape(natureName(n[0]))}</b>${showRate(n[1])}`):'<span></span>')+
        (p?button('points',j,matchesPreset(side,p),spreadRow(p)):'<span></span>');
    }).join('')}</div>`;
  }
  if (joint.length) return joint.map((p,j)=>button('joint',j,matchesPreset(side,p),`<b>${escape(natureName(p.nature))}</b>${spreadRow(p)}`)).join('');
  if (!stats && state.statsSource==='champions' && data.species[side.id].legal[state.mode]) return showStatsStatus(state.mode,championSpecies(side.id));
  return '';
}

function matchesPreset(side,preset) {
  return !!preset && (!preset.nature || side.nature===preset.nature) && axes.every(axis=>investment(side)[axis]===preset.points[axis]);
}

function sideEffectCategory(key) {
  if (hazardFields.has(key)) return '入场伤害';
  if (screenFields.has(key)) return '墙幕';
  if (environmentSources[key]?.kind==='move') return '招式';
  if (environmentSources[key]?.kind==='ability') return '队友特性';
  return '其他';
}

function sideEffectName(key) {
  const source=environmentSources[key];
  const dex=generation.num===0?data.champions:data.national;
  return sideEffects[key] || (key==='isSwitching'?'行动状态':source?
    term(dex[source.kind==='move'?'moves':'abilities'][statsId(source.name)],source.name):englishSettingName(key));
}

function fieldCheckbox(label,attribute,value,disabled) {
  const title=disabled?` title="${escape(disabled)}"`:'';
  return `<label class="toggle${disabled?' unavailable-effect':''}"${title}><input type="checkbox" ${attribute}${value?' checked':''}${disabled?' disabled':''}>${escape(label)}</label>`;
}

function fieldPanel() {
  const f = state.field;
  const control = (label,attribute,value,spec,disabled)=>{
    const title=disabled?` title="${escape(disabled)}"`:'';
    if (spec.kind==='boolean') return fieldCheckbox(label,attribute,!disabled && value,disabled);
    return `<label class="battle-select"${title}>${escape(label)}<input type="number" step="1" ${attribute} value="${escape(value ?? 0)}" ${disabled?'disabled':''}></label>`;
  };
  const groupedKeys=new Set(Object.values(fieldEffectGroups).flatMap(group=>Object.keys(group)));
  const global = Object.entries(fieldInputs).filter(([key])=>supportedField.has(key) && !groupedKeys.has(key) && !['weather','terrain','gameType'].includes(key)).map(([key,spec])=>
    spec.kind==='choice'?calcChoiceButton('global-field',key,{compact:true}):
      control(fieldEffectName(key),`data-field="${key}"`,f[key] ?? (key==='isGravity'?f.gravity:undefined),spec,disabledEnvironment.get(key)));
  const groups=Object.keys(fieldEffectGroups).filter(key=>Object.keys(fieldEffectGroups[key]).some(value=>fieldInputs[value] && supportedField.has(value)));
  const pickers = [...Object.keys(environments),...groups].map(key=>{
    const active=environments[key]?resolvedEnvironment(key):null;
    const value=environments[key] ? environments[key][active]?.name || active : fieldGroupSummary(key);
    return `<button data-env-picker="${key}" aria-haspopup="dialog"><small>${effectLabels[key]}</small><strong>${escape(value)}</strong></button>`;
  }).join('');
  const sides = f.sides.map((values,i)=>{
    const groups = {'入场伤害':[], '墙幕':[], '招式':[], '队友特性':[], '其他':[]};
    for (const [key,spec] of Object.entries(sideInputs)) {
      if (!supportedSide.has(key)) continue;
      const attr=`data-effect="${key}" data-side="${i}"`;
      const input=spec.kind==='choice' || key==='spikes' && spikeLayers.length>1
        ? calcChoiceButton('side-field',key,{i,compact:true})
        : control(sideEffectName(key),attr,values[key],spec,disabledEnvironment.get(key));
      groups[sideEffectCategory(key)].push(input);
    }
    const sections=Object.entries(groups).filter(([,controls])=>controls.length).map(([label,controls])=>
      `<div class="field-effect-group" role="group" aria-label="${label}"><small>${label}</small><div class="actions compact field-effects">${controls.join('')}</div></div>`);
    return `<fieldset><legend>${i?'对手':'我方'}</legend>${sections.join('')}</fieldset>`;
  });
  return `<section class="panel field"><fieldset><legend>全场</legend><div class="form-grid effect-controls field-pickers">${pickers}</div><div class="actions compact field-effects">${global.join('')}</div></fieldset>${sides.join('')}</section>`;
}

function environmentSummary() {
  const field=state.field;
  const names=Object.entries(environments).map(([key,choices])=>{
    const active=resolvedEnvironment(key);
    const option=active && choices[active];
    return option?(option.short || option.name.slice(0,2)):active || '无';
  });
  if ([...supportedField].some(key=>!disabledEnvironment.has(key) && (field[key] ?? (key==='isGravity' && field.gravity))) ||
      field.sides.some(side=>[...supportedSide].some(key=>!disabledEnvironment.has(key) && side[key]))) names.push('特殊');
  return names.join('·');
}

function calcTabs(selected) {
  const mainTabs=selected===undefined;
  const tabs = state.sides.map((side,i)=>{
    const entry=activeForm(side);
    return [String(i),i?'对手':'我方',name(entry),mainTabs?sourceBadge(entry):''];
  });
  tabs.push(['environment','环境',environmentSummary(),'']);
  return `<div class="calc-tabs" role="group" aria-label="对战配置">${tabs.map(([key,label,summary,source])=>`<button data-editor="${key}" aria-pressed="${selected===key}"${mainTabs?' aria-haspopup="dialog"':''}${source?' class="combatant-tab"':''}><span>${label}</span>${source}<strong>${escape(summary)}</strong></button>`).join('')}</div>`;
}

function renderEditor(reset=false) {
  const scroll = reset ? 0 : editorContent.scrollTop;
  document.querySelector('#editor-tabs').innerHTML=calcTabs(editorTab);
  editorContent.innerHTML=editorTab==='environment'?fieldPanel():sidePanel(Number(editorTab));
  editorContent.scrollTop=scroll;
}

function renderCalc() {
  const moves=state.sides.map(resultMoveOptions);
  const controls=Object.keys(calcChoices).map(key=>calcChoiceButton('config',key)).join('');
  app.innerHTML = `<div class="panel choice-toolbar calc-settings">${controls}</div><div id="calc-main-tabs">${calcTabs()}</div><section class="panel" id="results" aria-live="polite"></section><footer class="calc-rules"><small>${escape(formatLabel())} · Smogon ${escape(engine.version)}</small></footer>`;
  if (editor.open) renderEditor();
  renderResults(moves);
}

function speedField(mons,i) {
  const field=resolvedBattleField(i);
  mons.forEach(mon=>engine.speed.checkAirLock(mon,field));
  return field;
}

function resultRow(attacker, defender, j, move) {
  const {summary,active:m,failed}=move;
  const select=moveButton(0,j,summary);
  try {
    if (failed) throw new Error('招式转换失败');
    if (!m) return `<li class="result-move">${select}</li>`;
    if (m.category==='Status') return settings.hideStatusMoves?'':`<li class="result-move">${select}<small>无直接伤害</small></li>`;
    const result = engine.api.calculate(generation,attacker,defender,m,resolvedBattleField(0));
    const [low, high] = result.range();
    const hp = defender.maxHP();
    const ko = high > 0 ? result.kochance() : null;
    const koLabel = ko?.chance > 0 ? `${ko.n} 次攻击击倒概率 ${(ko.chance*100).toFixed(1)}%` : ko?.n > 0 ? `预计 ${ko.n} 次攻击击倒` : '';
    const notes=[high && result.rawDesc.isCritical?'击中要害':'',koLabel || (high?'':'无伤害')].filter(Boolean).join(' · ');
    return `<li class="result-move">${select}<div class="damage-summary"><b>${low}–${high} <small>(${(100*low/hp).toFixed(1)}–${(100*high/hp).toFixed(1)}%)</small></b><small>${escape(notes)}</small><meter min="0" max="100" value="${Math.min(100, 100*high/hp)}"></meter></div></li>`;
  } catch (err) {
    console.warn(state.sides[0].moves[j], err);
    return `<li class="result-move">${select}<small>引擎暂不能计算此组合</small></li>`;
  }
}

function renderResults(moves=state.sides.map(resultMoveOptions)) {
  const sides = state.sides;
  document.querySelectorAll('[data-editor="environment"] strong').forEach(summary=>{summary.textContent=environmentSummary();});
  const contextInfo=app.querySelector('.stats-context-info');
  if (contextInfo) contextInfo.innerHTML=statsContextInfo({source:state.statsSource,mode:state.mode},'calc');
  try {localStorage.setItem('vgc-calculator',JSON.stringify({rule:state.rule,scope:state.scope,mode:state.mode,preferredStats:state.preferredStats,critical:state.critical,sides,field:state.field}));} catch { /* Calculation is still available. */ }
  sides.forEach((side,i) => {
    const pointCount = document.querySelector(`#total-${i}`);
    const hp = document.querySelector(`#hp-${i}`);
    if (pointCount) pointCount.textContent = `${total(investment(side))} / ${pointBudget()}`;
    if (hp) hp.textContent = `${side.hp}%`;
    const {natures,spreads,joint}=calcPresets(calcStats(side));
    document.querySelectorAll(`[data-side="${i}"][data-preset]`).forEach(button => {
      const {preset,presetKind}=button.dataset;
      const picked=presetKind==='nature'?side.nature===natures[preset]?.[0]:matchesPreset(side,(presetKind==='points'?spreads:joint)[preset]);
      button.setAttribute('aria-pressed',String(picked));
    });
  });
  const target = document.querySelector('#results');
  const mons = sides.map((_,i) => pokemon(i));
  mons.forEach((p,i) => axes.forEach(axis => {const stat=document.querySelector(`#stat-${i}-${axis}`);if(stat)stat.textContent=axis==='hp'?p.maxHP():p.rawStats[axis];}));
  const speedProbe=engine.api.calculate(generation,mons[0],mons[1],new engine.api.Move(generation,'Protect'),resolvedBattleField(0));
  const speeds=[speedProbe.attacker.stats.spe,speedProbe.defender.stats.spe];
  const participants=sides.map((side,i)=>{
    const entry=activeForm(side);
    const speciesName=escape(name(entry));
    return `<div class="result-combatant-group" data-result-side="${i}"><div class="result-speed"><span class="result-combatant"><span>${i?'对手':'我方'}</span><strong title="${speciesName}">${speciesName}</strong></span><span class="result-speed-value">速度 ${speeds[i]}</span></div>${resultControls(side,entry,moves[i],i)}</div>`;
  }).join('');
  const results=moves[0].map((move,j)=>resultRow(mons[0],mons[1],j,move)).join('');
  target.innerHTML = `<div class="results-head"><h2>伤害结果</h2><div class="results-actions"><label class="toggle" title="关闭时按招式和特性自动判定"><input id="critical-switch" type="checkbox" ${state.critical?'checked':''}>击中要害</label><button data-swap>交换双方</button></div></div>${participants}${results?`<ul class="results">${results}</ul>`:'<p class="subtle">当前招式均无直接伤害。</p>'}`;
}

function setResultMechanic(i,key,value) {
  const side=state.sides[i];
  side[`${key}On`]=value;
  if (value) {
    if (key==='max') {side.teraOn=false;side.zOn=false;}
    else side.maxOn=false;
  }
  renderResults();
  app.querySelector(`[data-use-mechanic="${key}"][data-side="${i}"]`)?.focus({preventScroll:true});
}

function renderSpeed() {
  const chip = (action,key,label,pressed) => `<button data-speed-${action}="${escape(key)}" aria-pressed="${pressed}">${escape(label)}</button>`;
  const catalog=speedEffectCatalog(data);
  const modifierButtons=Object.entries(speedModifiers).map(([key,{category,id,label}])=>{
    const name=category?catalog[category][id]?.name:label;
    return name?chip('modifier',key,name,speedState.modifiers.has(key)):'';
  }).join('');
  const scopes = {all:'全冠军图鉴',doubles:`双打前${settings.speedTop}`,singles:`单打前${settings.speedTop}`};
  const tiers=Object.entries(speedTierPresets(data)).map(([key,tier])=>`<button data-speed-tier="${key}" aria-pressed="${speedState.tiers.has(key)}"><strong>${tier.label}</strong><small>${key==='usage'?'Showdown':tier.natureLabel}<br><span id="${key==='usage'?'speed-usage-caption':`speed-${key}-caption`}">${key==='usage'?`${settings.speedMinUsage}%以上`:`${tier.points}速度`}</span></small></button>`).join('');
  app.innerHTML=`<section class="panel speed-controls"><div class="speed-filter"><h3>宝可梦范围</h3><div class="speed-chips speed-scope-options">${Object.entries(scopes).map(([key,label])=>chip('scope',key,label,speedState.scope===key)).join('')}<input id="speed-top" type="number" min="1" max="2000" step="1" inputmode="numeric" aria-label="单双打排名上限" value="${settings.speedTop}"></div></div>
    <div class="speed-filter"><h3>性格与能力点数</h3><div class="speed-tier-options">${tiers}<input id="speed-min-usage" type="number" min="0" max="100" step="0.1" inputmode="decimal" aria-label="Showdown 常用配置使用率下限" value="${settings.speedMinUsage}"></div></div>
    <div class="speed-filter"><h3>速度修正</h3><div class="speed-chips">${modifierButtons}</div><div class="speed-stage-axis" role="group" aria-label="速度等级">${speedLevels.map(level=>`<button data-speed-stage="${level}" aria-pressed="${speedState.stages.has(level)}" ${level===0?'aria-disabled="true"':''}>${stageLabel(level)}</button>`).join('')}</div></div>
    </section><section class="panel speed-added-panel"><div class="speed-chips speed-actions"><button data-picker="speed">添加宝可梦</button><button data-speed-clear>清空宝可梦</button><button data-speed-import ${isChampionCalculator()?'':'disabled'}>计算器导入</button></div><div id="speed-added"></div></section>
    <section class="panel speed-report"><div class="speed-list-header"><label class="toggle"><input id="speed-only-added" type="checkbox" ${speedState.onlyAdded?'checked':''}>仅显示添加宝可梦</label><button data-speed-sort><span aria-hidden="true">${speedState.ascending?'↑':'↓'}</span> ${speedState.ascending?'升序':'降序'}</button></div><div id="speed-results"></div>
    <div id="speed-rail" role="slider" tabindex="0" aria-label="按速度定位" aria-orientation="vertical" hidden><span class="speed-rail-track"></span><span class="speed-rail-thumb"></span><span class="speed-rail-tip" aria-hidden="true"></span></div></section>`;
  renderSpeedList();
}

const speedRoles={own:'我方',opponent:'对手'};
const speedRowId=(id,value)=>`speed-${id}-${value}`;
let speedRailValues=[];
let speedRailGroups=[];
let speedRailPointer=null;
let speedRailFrame=0;
let speedRailTipTimer;

function speedRailPosition(rail,value) {
  const first=speedRailValues[0],last=speedRailValues.at(-1);
  const position=first===last?0:(value-first)/(last-first);
  rail.style.setProperty('--speed-position',`${Math.min(1,Math.max(0,position))*100}%`);
  rail.setAttribute('aria-valuemin',String(Math.min(first,last)));
  rail.setAttribute('aria-valuemax',String(Math.max(first,last)));
  rail.setAttribute('aria-valuenow',String(value));
  rail.querySelector('.speed-rail-tip').textContent=value;
}

function syncSpeedRail() {
  const rail=document.querySelector('#speed-rail');
  if (!rail || speedRailPointer!==null) return;
  const bounds=rail.parentElement.getBoundingClientRect();
  const header=document.querySelector('.app-header').getBoundingClientRect().bottom;
  rail.hidden=speedRailValues.length<2 || bounds.top>=innerHeight-48 || bounds.bottom<=header+60;
  if (rail.hidden) return;
  let low=0,high=speedRailGroups.length-1;
  while (low<high) {
    const mid=Math.floor((low+high)/2);
    if (speedRailGroups[mid].getBoundingClientRect().bottom<=header+16) low=mid+1;
    else high=mid;
  }
  speedRailPosition(rail,Number(speedRailGroups[low].dataset.speedValue));
}

function scrubSpeedRail(rail,value) {
  const first=speedRailValues[0],last=speedRailValues.at(-1);
  if (first===undefined) return;
  const speed=Math.min(Math.max(first,last),Math.max(Math.min(first,last),value));
  const index=speedRailValues.reduce((best,current,i)=>Math.abs(current-speed)<Math.abs(speedRailValues[best]-speed)?i:best,0);
  if (!speedRailGroups[index]) {
    speedState.expanded=true;
    renderSpeedList();
  }
  speedRailGroups[index]?.scrollIntoView({block:'start',behavior:'instant'});
  speedRailPosition(rail,speed);
  rail.classList.add('speed-rail-active');
}

function speedRailPointerMove(rail,event) {
  const track=rail.querySelector('.speed-rail-track').getBoundingClientRect();
  const fraction=Math.min(1,Math.max(0,(event.clientY-track.top)/track.height));
  scrubSpeedRail(rail,Math.round(speedRailValues[0]+fraction*(speedRailValues.at(-1)-speedRailValues[0])));
}

function releaseSpeedRail(rail) {
  speedRailPointer=null;
  clearTimeout(speedRailTipTimer);
  speedRailTipTimer=setTimeout(()=>{
    rail.classList.remove('speed-rail-active');
    syncSpeedRail();
  },420);
}

function queueSpeedRailSync() {
  if (speedRailFrame || speedRailPointer!==null) return;
  speedRailFrame=requestAnimationFrame(()=>{
    speedRailFrame=0;
    if (!document.querySelector('.speed-rail-active')) syncSpeedRail();
  });
}

window.addEventListener('scroll',queueSpeedRailSync,{passive:true});
window.addEventListener('resize',queueSpeedRailSync);
app.addEventListener('pointerdown',event=>{
  const rail=event.target.closest('#speed-rail');
  if (!rail || event.button!==0 || speedRailPointer!==null) return;
  clearTimeout(speedRailTipTimer);
  speedRailPointer=event.pointerId;
  rail.setPointerCapture(event.pointerId);
  rail.focus({preventScroll:true});
  speedRailPointerMove(rail,event);
});
app.addEventListener('pointermove',event=>{
  if (event.pointerId===speedRailPointer && event.target.id==='speed-rail') speedRailPointerMove(event.target,event);
});
app.addEventListener('lostpointercapture',event=>{
  if (event.pointerId===speedRailPointer && event.target.id==='speed-rail') releaseSpeedRail(event.target);
});
app.addEventListener('keydown',event=>{
  const rail=event.target;
  if (rail.id!=='speed-rail') return;
  const current=Number(rail.getAttribute('aria-valuenow'));
  const directions={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1,PageUp:10,PageDown:-10};
  const next=event.key==='Home'?Math.min(...speedRailValues):event.key==='End'?Math.max(...speedRailValues):current+directions[event.key];
  if (!Number.isFinite(next)) return;
  event.preventDefault();
  scrubSpeedRail(rail,next);
  releaseSpeedRail(rail);
});

function importSpeedSides() {
  const mons=state.sides.map((_,i)=>pokemon(i));
  state.sides.forEach((side,i)=>{
    const entry=activeForm(side);
    const nature=data.natures[statsId(side.nature)];
    const percent=nature?.plus==='spe' && nature.minus!=='spe'?110:nature?.minus==='spe' && nature.plus!=='spe'?90:100;
    const field=speedField(mons,i);
    const config={points:side.points.spe || 0,percent,nature:side.nature};
    const role=i?'opponent':'own';
    speedState.imports[role]={id:side.id,...speedConfiguration(mons[i],field,config,entry.baseStats.spe)};
    speedState.added.add(side.id);
  });
}

function speedFactorName(kind,key) {
  const table=kind==='item'?data.champions.items:kind==='ability'?data.champions.abilities:null;
  return table?term(table[statsId(key)],key):key;
}

const speedFactorOrder={ability:0,item:1,field:2,status:3};
const orderedSpeedFactors=factors=>[...factors].sort(([a],[b])=>speedFactorOrder[a]-speedFactorOrder[b]);

function speedFormula(row) {
  const {config,base,stage,factors}=row;
  const pill=(label,title='')=>`<span class="formula-pill"${title?` title="${escape(title)}"`:''}>${escape(label)}</span>`;
  const multiply='<span aria-hidden="true">×</span>';
  const baseSpeed=row.baseSpeed ?? base+20+config.points;
  const capsules=[pill(String(baseSpeed),`速度种族值 ${base}，能力点数 ${config.points}，性格修正前由引擎计算`)];
  if (config.percent!==100) capsules.push(pill(`性格 ${config.percent/100}`,'乘性格后向下取整'));
  for (const [kind,key,multiplier] of orderedSpeedFactors(factors)) {
    const name=speedFactorName(kind,key);
    capsules.push(pill(multiplier===undefined?name:`${name} ${multiplier}`));
  }
  if (stage) {
    const ratio=stage>0?`${2+stage}/2`:`2/${2-stage}`;
    capsules.push(pill(`${stageLabel(stage)}速 ${ratio}`,'应用速度等级后向下取整'));
  }
  return capsules.join(multiply);
}

function speedConfigChip(label,{config,factors,stage}) {
  const text=[label,...orderedSpeedFactors(factors).map(([kind,key])=>speedFactorName(kind,key)),stage?stageLabel(stage):''].filter(Boolean).join('·');
  return `<span class="speed-chip-slot"><small class="speed-config-chip">${escape(text)}</small>${nonzeroRate(config.rate)?`<small class="speed-usage">${rateLabel(config.rate)}</small>`:''}</span>`;
}

function renderSpeedList(focusKey) {
  const target=document.querySelector('#speed-results');
  if (!target) return;
  const added=[...speedState.added].filter(id=>data.species[id]);
  const imports=Object.keys(speedRoles).map(role=>[role,speedState.imports[role]]).filter(([,row])=>data.species[row?.id]);
  const rows=speedGroups(data,{...speedState,selected:new Set(added),mode:state.mode,top:settings.speedTop,minUsage:settings.speedMinUsage});
  const byValue=new Map(rows.map(row=>[row.value,row]));
  for (const [role,imported] of imports) {
    const {id,value}=imported;
    if (!byValue.has(value)) byValue.set(value,{value,forms:[]});
    const {forms}=byValue.get(value);
    let form=forms.find(row=>row.id===id);
    if (!form) {form={id,entry:data.species[id],configs:[]};forms.push(form);}
    const signature=speedSignature(imported);
    const matching=form.configs.find(row=>speedSignature(row)===signature);
    if (matching) {
      (matching.roles ||= []).push(role);
      (matching.importedNatures ||= {})[role]=imported.config.nature;
    } else form.configs.push({...imported,roles:[role],importedNatures:{[role]:imported.config.nature}});
  }
  const sorted=[...byValue.values()].sort((a,b)=>speedState.ascending?a.value-b.value:b.value-a.value);
  const fastest=new Map();
  for (const {value,forms} of rows) for (const form of forms) {
    if (added.includes(form.id)) fastest.set(form.id,Math.max(value,fastest.get(form.id)??-1));
  }
  const pins=[...imports.map(([role,row])=>[role,`${speedRoles[role]}·${name(data.species[row.id])}·${row.value}`,true]),
    ...added.map(id=>[id,name(data.species[id]),false])];
  document.querySelector('#speed-added').innerHTML=pins.map(([key,label,imported])=>{
    const row=imported?speedState.imports[key]:null;
    const species=escape(name(data.species[row?.id || key]));
    return `<div class="speed-pin${imported?' speed-pin-imported':''}"><button data-speed-jump="${escape(key)}">${row?`${speedRoles[key]}·`:''}<strong class="speed-highlight">${species}</strong>${row?`·${row.value}`:''}</button><button data-speed-remove="${escape(key)}" aria-label="删除${escape(label)}">×</button></div>`;
  }).join('');
  document.querySelector('[data-speed-clear]').disabled=!pins.length;
  document.querySelector('[data-speed-sort]').innerHTML=`<span aria-hidden="true">${speedState.ascending?'↑':'↓'}</span> ${speedState.ascending?'升序':'降序'}`;
  const jump=speedState.imports[focusKey];
  const focusId=jump?speedRowId(jump.id,jump.value):fastest.has(focusKey)?speedRowId(focusKey,fastest.get(focusKey)):null;
  const index=focusId?sorted.findIndex(({value,forms})=>forms.some(({id})=>speedRowId(id,value)===focusId)):-1;
  const limit=Math.max(speedState.expanded?sorted.length:64,index+1);
  target.innerHTML=sorted.slice(0,limit).map(({value,forms})=>`<div class="speed-group" data-speed-value="${value}">${forms.map(({id,entry,configs},i)=>{
    const imported=configs.some(row=>row.roles?.length);
    const highlighted=imported || speedState.added.has(id);
    const split=configs.flatMap(row=>{
      const roles=row.roles || [];
      const label=[row.config.label,...roles.map(role=>speedRoles[role])].filter(Boolean).join(' / ');
      const names=[...new Set(Object.values(row.importedNatures || {}))];
      return names.length>1?roles.map(role=>[ [row.config.label,speedRoles[role]].filter(Boolean).join(' / '),{...row,config:{...row.config,nature:row.importedNatures[role]}} ]):
        [[label,names.length===1?{...row,config:{...row.config,nature:names[0]}}:row]];
    });
    const species=escape(name(entry));
    return `<div class="speed-line" id="${speedRowId(id,value)}"><details class="speed-entry${imported?' speed-imported':''}"><summary><strong class="speed-species${highlighted?' speed-highlight':''}" title="${species}">${species}</strong><span class="speed-entry-chips">${split.map(([label,row])=>speedConfigChip(label,row)).join('')}</span>${i===0?`<b class="speed-number">${value}</b>`:''}</summary><div class="speed-configs">${split.map(([label,row])=>`<div class="speed-config"><strong>${escape(label)}</strong><div class="speed-formula">${speedFormula(row)}</div></div>`).join('')}</div></details></div>`;
  }).join('')}</div>`).join('')+(limit<sorted.length?'<button data-speed-expand>显示剩余项目</button>':'') || '<p class="subtle">暂无符合条件的宝可梦。</p>';
  speedRailValues=sorted.map(row=>row.value);
  speedRailGroups=[...target.querySelectorAll('[data-speed-value]')];
  syncSpeedRail();
  try {localStorage.setItem('vgc-speed',JSON.stringify({...speedState,version:2,added,tiers:[...speedState.tiers],modifiers:[...speedState.modifiers],stages:[...speedState.stages]}));} catch { /* Filters still work in memory. */ }
  if (focusId) {
    const row=document.getElementById(focusId);
    row?.scrollIntoView({block:'center'});
    row?.querySelector('summary')?.focus({preventScroll:true});
  }
}

function render() {
  document.documentElement.classList.toggle('speed-page',state.page==='speed');
  document.querySelectorAll('[data-page]').forEach(button => button.setAttribute('aria-current',button.dataset.page===state.page?'page':'false'));
  if (state.page === 'dex') renderDex();
  else if (state.page === 'calc') renderCalc();
  else if (state.page === 'speed') renderSpeed();
  else if (state.page === 'usage') renderUsageBoard();
  else if (state.page === 'resources') renderResourceDex();
  else renderSettings();
}

let pickerTarget = 0;
const picker = document.querySelector('#picker');
const pickerSearch = document.querySelector('#picker-search');
function speciesRows(query, target) {
  const q = fold(query);
  const hits = new Set();
  for (const [id,entry] of ordered) {
    const number = /^#?\d+$/.test(q) && Number(q.replace('#','')) === entry.num;
    if (!q || number || fold(`${name(entry)} ${entry.name}`).includes(q)) hits.add(canonical(id));
  }
  const result = ordered.filter(([id,entry]) => hits.has(id) && (typeof target==='number'?allowedCalcForm(entry):settings.showNational || entry.champions));
  const inDex = target === 'dex';
  if (!inDex) result.sort(([,a],[,b]) => Number(b.champions)-Number(a.champions));
  const selected = inDex ? state.dexId : state.sides[target]?.id;
  const pickAttribute = inDex ? 'data-dex-pick' : 'data-picked';
  return result.map(([id,entry]) => `<button class="dex-row picker-row" ${pickAttribute}="${escape(id)}" aria-pressed="${target==='speed'?speedState.added.has(id):selected===id}"><small>${String(entry.num).padStart(4,'0')}</small><span class="picker-name">${inDex ? dexName(entry) : escape(name(entry))}</span>${typeColumn(entry)}${sourceBadge(entry,!inDex)}</button>`).join('') || '<p>没有匹配的宝可梦。</p>';
}

function pickerList(query) {
  const results=document.querySelector('#picker-results');
  results.innerHTML=speciesRows(query,pickerTarget);
  results.scrollTop=0;
}

function renderDexSearch() {
  const results = document.querySelector('#dex-search-results');
  if (!results) return;
  results.hidden = !state.dexSearching;
  if (!results.hidden) {
    results.innerHTML = speciesRows(state.dexQuery, 'dex');
    results.scrollTop = 0;
  }
}

function selectDex(id) {
  if (id!==state.dexId) collapsedStats.clear();
  state.dexId = id;
  state.dexQuery = '';
  state.dexSearching = false;
  const search = document.querySelector('#dex-search');
  search.value = '';
  search.blur();
  document.querySelector('#dex-detail').innerHTML = dexDetail();
  renderDexSearch();
  loadVisibleStats();
}

function openDexStats(id,context) {
  if (id!==state.dexId) collapsedStats.clear();
  state.dexId=id;
  state.dexStats=true;
  state.dexContext={...context};
  state.dexQuery='';
  state.dexSearching=false;
  state.page='dex';
  render();
  window.scrollTo(0,0);
  loadVisibleStats();
}

function paintVisibleStats() {
  if (state.page==='usage' && state.board.source==='champions') renderUsageBoard();
  if (state.page==='dex' && state.dexStats && state.dexContext.source==='champions') {
    const container=document.querySelector('#dex-statistics');
    if (container) container.innerHTML=dexStatistics();
  }
  if (state.page==='calc' && state.statsSource==='champions') {
    state.sides.forEach(refreshMoves);
    const focused=document.activeElement;
    // Keep the active input intact while a background request finishes.
    if (editor.open && !focused?.matches('input, select') && !effectPicker.open) renderEditor();
    renderResults();
  }
  renderSyncStatus();
}

function loadChampion(mode,key='ranking',force=false) {
  const cache=championCache[mode];
  const ranking=key==='ranking';
  const storedEntry=ranking?cache.ranking:cache.details[key];
  const token=`${mode}/${key}`;
  if (!force && storedEntry && Date.now()-storedEntry.updated<cacheAge) return Promise.resolve();
  if (championPending.has(token)) return championPending.get(token);
  if (!force && championErrors.has(token)) return Promise.resolve();
  championErrors.delete(token);
  const task=(async()=>{
    try {
      if (ranking) {
        const next=await championRankings(request,mode);
        if (cache.ranking && (next.season!==cache.ranking.season ||
          next.dataVersion && next.dataVersion!==cache.ranking.dataVersion)) cache.details={};
        cache.ranking=next;
      } else {
        const details=await championDetails(request,mode,key,data.natures,investmentLimits(data,'champions'));
        cache.details[key]={data:details,updated:Date.now()};
      }
      await stored(cache,`champions/${mode}`).catch(()=>{});
    } catch (err) {
      championErrors.set(token,err.message==='HTTP 404'?'本赛季暂无该宝可梦的冠军统计。':`冠军数据获取失败（${err.message}）`);
      throw err;
    } finally {
      championPending.delete(token);
      paintVisibleStats();
    }
  })();
  championPending.set(token,task);
  return task;
}

function loadVisibleStats(force=false) {
  const page=state.page;
  const context=page==='usage'?state.board:page==='dex' && state.dexStats?state.dexContext:page==='calc'?{source:state.statsSource,mode:state.mode}:null;
  if (context?.source!=='champions') return;
  const {mode}=context;
  const ids=(page==='dex'?[state.dexId].filter(id=>data.species[id].champions):page==='calc'?state.sides.map(side=>side.id).filter(id=>data.species[id].legal[mode]):[]).map(championSpecies);
  const ranking=loadChampion(mode,'ranking',force);
  if (ids.length) ranking.catch(()=>{}).then(()=>{
    for (const id of new Set(ids)) loadChampion(mode,id,force).catch(()=>{});
    paintVisibleStats();
  });
  paintVisibleStats();
}

document.addEventListener('click', event => {
  if (state.page==='dex' && state.dexSearching && !event.target.closest('.dex-lookup')) {
    state.dexSearching=false;
    document.querySelector('#dex-search')?.blur();
    renderDexSearch();
  }
  const button = event.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if (d.page) {
    state.page=d.page;
    if (data || state.page==='settings') render();
    if (data) loadVisibleStats();
    window.scrollTo(0,0);
    return;
  }
  if (d.sync) {void syncData(d.sync==='all'?Object.keys(syncSources):[d.sync]);return;}
  if (!data) return;
  if (d.useMechanic) {
    setResultMechanic(d.side,d.useMechanic,button.getAttribute('aria-pressed')!=='true');
    return;
  }
  if (d.resourceKind || d.resourceScope!==undefined) {
    if (d.resourceKind) resourceState.kind=d.resourceKind;
    else resourceState.scope=resourceState.scope==='champions'?'national':'champions';
    renderResourceDex();
    app.querySelector(d.resourceKind?`[data-resource-kind="${d.resourceKind}"]`:'[data-resource-scope]').focus({preventScroll:true});
    return;
  }
  if (d.choiceGroup && !button.disabled) {
    const {choiceGroup:group,choiceKey:key}=d;
    if (d.cycleChoice!==undefined) {
      const {choices,value,apply}=calcChoice(group,key);
      const index=choices.findIndex(([current])=>current===value);
      apply(choices[(index+1)%choices.length][0]);
      if (group==='dex-stats') document.querySelector('#dex-statistics').innerHTML=dexStatistics();
      else if (group==='board-stats') renderUsageBoard();
      else renderCalc();
      loadVisibleStats();
      app.querySelector(`[data-choice-group="${group}"][data-choice-key="${key}"]`)?.focus({preventScroll:true});
      return;
    }
    const target={group,key,i:d.side===undefined?undefined:Number(d.side),fromResults:Boolean(button.closest('#results'))};
    const {label}=calcChoice(target.group,target.key,target.i);
    openEffectPicker(target,`选择${label}`);
    return;
  }
  if (d.calcChoice!==undefined && effectTarget?.group) {
    const {group,key,i,fromResults}=effectTarget;
    const choice=calcChoice(group,key,i);
    const selected=choice.choices.find(([value])=>String(value)===d.calcChoice);
    if (!selected || choice.disabled) return;
    choice.apply(selected[0]);
    effectPicker.close();
    renderCalc();
    const root=fromResults?document.querySelector('#results'):editorContent;
    const selector=`[data-choice-group="${group}"][data-choice-key="${key}"]${i===undefined?'':`[data-side="${i}"]`}`;
    root?.querySelector(selector)?.focus({preventScroll:true});
    return;
  }
  if (d.dexNational!==undefined) {
    settings.showNational = !settings.showNational;
    applySettings();
    return;
  }
  if (d.dexPick) {selectDex(d.dexPick);return;}
  if (d.poolSort) {
    const key=d.poolSort;
    moveSortOrder=moveSortKey!==key?1:moveSortOrder===1?-1:moveSortOrder===-1?0:1;
    moveSortKey=key;
    for (const control of document.querySelectorAll('[data-pool-sort]')) {
      const direction=moveSortDirection(control.dataset.poolSort);
      control.dataset.order=direction;
      control.setAttribute('aria-pressed',String(Boolean(direction)));
    }
    document.querySelector('#pool').innerHTML=moveTable(data.species[state.dexId],document.querySelector('#pool-filter').value);
    return;
  }
  if (d.dexPool!==undefined) {
    state.dexNationalMoves=d.dexPool==='national';
    const entry=data.species[state.dexId];
    const count=(state.dexNationalMoves?entry.national?.pool:entry.pool)?.length || 0;
    const filter=document.querySelector('#pool-filter');
    filter.disabled=!count;
    document.querySelector('[data-pool-count]').textContent=count;
    for (const option of document.querySelectorAll('[data-dex-pool]')) option.setAttribute('aria-pressed',String(option===button));
    document.querySelector('#pool').innerHTML=moveTable(entry,filter.value);
    return;
  }
  if (d.dexStats!==undefined) {
    state.dexStats=!state.dexStats;
    document.querySelector('#dex-detail').innerHTML=dexDetail();
    document.querySelector('[data-dex-stats]').focus({preventScroll:true});
    loadVisibleStats();
    return;
  }
  if (d.openStats) {openDexStats(d.openStats,state.page==='usage'?state.board:state.dexContext);return;}
  if (d.retryStats!==undefined) {loadVisibleStats(true);return;}
  if (d.themeOption) {settings.theme=d.themeOption;applySettings();renderSettings();document.querySelector(`[data-theme-option="${d.themeOption}"]`)?.focus();}
  if (d.send !== undefined) {
    const i=Number(d.send);
    if (!allowedCalcForm(data.species[state.dexId])) {state.scope='national';refreshEngineContext();}
    if (!allowedCalcForm(data.species[state.dexId])) return;
    state.sides[i]=newSide(state.dexId);
    updateAutomaticEnvironment(i);
    state.page='calc'; render(); loadVisibleStats(); window.scrollTo(0,0);
  }
  if (d.swap !== undefined) {
    state.sides.reverse();
    state.field.sides.reverse();
    const priority=state.field.environmentPriority ||= {};
    for (const key of Object.keys(environments)) priority[key]=1-(priority[key] ?? 1);
    renderCalc();
  }
  if (d.editor !== undefined) {
    editorTab=d.editor;
    renderEditor(true);
    if (!editor.open) editor.showModal();
    document.querySelector(`#editor-tabs [data-editor="${editorTab}"]`).focus({preventScroll:true});
    renderResults();
  }
  if (d.effectPicker) {
    openEffectPicker({i:Number(d.side),key:d.effectPicker},`选择${effectLabels[d.effectPicker]}`);
  }
  if (d.dexMove) openDexResource('move',d.dexMove);
  if (d.dexItem!==undefined) openDexResource('item',d.dexItem);
  if (d.dexAbility) openDexResource('ability',d.dexAbility);
  if (d.genderSide!==undefined) {
    const side=state.sides[d.genderSide];
    const entry=activeForm(side);
    if (lockedGender(entry)) return;
    side.gender=pokemonGender(entry,side.gender)==='M'?'F':'M';
    renderEditor();
    renderResults();
    editorContent.querySelector(`[data-gender-side="${d.genderSide}"]`)?.focus({preventScroll:true});
    return;
  }
  if (d.calcMove!==undefined) openEffectPicker({key:'move',i:Number(d.side),slot:Number(d.calcMove),fromResults:Boolean(button.closest('#results'))},'选择招式');
  if (d.boostPicker) openEffectPicker({key:'boost',i:Number(d.side),axis:d.boostPicker},`${labels[axes.indexOf(d.boostPicker)]}能力等级`);
  if (d.envPicker) openEffectPicker({key:d.envPicker},`选择${effectLabels[d.envPicker]}`);
  if (d.envEffect && fieldEffectGroups[effectTarget?.key] && !button.disabled) {
    const {key}=effectTarget;
    state.field[d.envEffect]=!state.field[d.envEffect];
    button.setAttribute('aria-pressed',String(state.field[d.envEffect]));
    editorContent.querySelector(`[data-env-picker="${key}"] strong`).textContent=fieldGroupSummary(key);
    renderResults();
    return;
  }
  if (d.envChoice!==undefined && environments[effectTarget?.key]) {
    const {key}=effectTarget;
    state.field[key]=d.envChoice;
    (state.field.manualEnvironment ||= {})[key]=true;
    effectPicker.close();
    renderEditor();
    renderResults();
    document.querySelector(`[data-env-picker="${key}"]`)?.focus({preventScroll:true});
  }
  if (d.moveChoice!==undefined && effectTarget?.key==='move') {
    const {i,slot,fromResults}=effectTarget;
    const side=state.sides[i];
    const overrides=side.moveOverrides[moveContext()] ||= {};
    const matching=d.moveChoice?side.moves.indexOf(d.moveChoice):-1;
    if (matching!==-1 && matching!==slot) overrides[matching]=side.moves[slot];
    overrides[slot]=d.moveChoice;
    refreshMoves(side);
    effectPicker.close();
    renderCalc();
    document.querySelector(`${fromResults?'#results':'#editor-content'} [data-side="${i}"][data-calc-move="${slot}"]`)?.focus({preventScroll:true});
  }
  if (d.stageChoice!==undefined && effectTarget?.key==='boost') {
    const {i,axis}=effectTarget;
    state.sides[i].boosts[axis]=Number(d.stageChoice);
    effectPicker.close();
    renderEditor();
    renderResults();
    document.querySelector(`[data-side="${i}"][data-boost-picker="${axis}"]`)?.focus({preventScroll:true});
  }
  if (d.effectChoice !== undefined && effectTarget && !button.disabled) {
    const {i,key}=effectTarget;
    const side=state.sides[i];
    const abilityChanged=key==='ability' && side.ability!==d.effectChoice;
    if (abilityChanged) resetAbilityState(side);
    if (key==='item' && side.item!==d.effectChoice) side.zOn=false;
    side[key]=d.effectChoice;
    if (abilityChanged) updateAutomaticEnvironment(i);
    effectPicker.close();
    renderCalc();
    document.querySelector(`[data-side="${i}"][data-effect-picker="${key}"]`)?.focus({preventScroll:true});
  }
  if (d.picker !== undefined) {
    pickerTarget=d.picker==='speed'?'speed':Number(d.picker);
    pickerSearch.value='';
    document.querySelector('#show-national').checked=settings.showNational;
    document.querySelector('#show-national').closest('label').hidden=pickerTarget!=='speed';
    pickerList('');
    picker.showModal();
    pickerSearch.focus();
  }
  if (d.picked) {
    picker.close();
    if (pickerTarget==='speed') {speedState.added.add(d.picked);renderSpeedList();return;}
    state.sides[pickerTarget]=newSide(d.picked);
    updateAutomaticEnvironment(pickerTarget);
    renderCalc();
    loadVisibleStats();
    document.querySelector(`[data-picker="${pickerTarget}"]`)?.focus({preventScroll:true});
  }
  if (d.preset !== undefined) {
    const side=state.sides[d.side];
    const {natures,spreads,joint}=calcPresets(calcStats(side));
    if (d.presetKind==='nature') side.nature=natures[d.preset][0];
    else {
      const preset=(d.presetKind==='points'?spreads:joint)[d.preset];
      side[generation.num===0?'points':'evs']={...preset.points};
      if (preset.nature) side.nature=preset.nature;
    }
    renderEditor();renderResults();
    document.querySelector(`[data-side="${d.side}"][data-preset-kind="${d.presetKind}"][data-preset="${d.preset}"]`)?.focus({preventScroll:true});
  }
  if (d.setPoint) {
    const value=setInvestment(state.sides[d.side],d.setPoint,d.pointValue);
    document.querySelector(`#point-${d.side}-${d.setPoint}`).value=value;
    renderResults();
  }
  if (d.setIv) {
    const value=setIV(state.sides[d.side],d.setIv,d.pointValue);
    document.querySelector(`#iv-${d.side}-${d.setIv}`).value=value;
    renderResults();
  }
  if (d.speedScope) {
    speedState.scope=speedState.scope===d.speedScope?null:d.speedScope;
    document.querySelectorAll('[data-speed-scope]').forEach(chip=>chip.setAttribute('aria-pressed',String(chip.dataset.speedScope===speedState.scope)));
    speedState.expanded=false;
    renderSpeedList();
  }
  if (d.speedTier || d.speedModifier) {
    const key=d.speedTier || d.speedModifier;
    const selection=d.speedTier ? speedState.tiers : speedState.modifiers;
    if (selection.has(key)) selection.delete(key); else selection.add(key);
    button.setAttribute('aria-pressed',String(selection.has(key)));
    speedState.expanded=false;
    renderSpeedList();
  }
  if (d.speedStage!==undefined) {
    const level=Number(d.speedStage);
    if (level===0) return;
    if (speedState.stages.has(level)) speedState.stages.delete(level);
    else speedState.stages.add(level);
    button.setAttribute('aria-pressed',String(speedState.stages.has(level)));
    speedState.expanded=false;
    renderSpeedList();
  }
  if (d.speedImport!==undefined && isChampionCalculator()) {importSpeedSides();renderSpeedList();}
  if (d.speedJump) renderSpeedList(d.speedJump);
  if (d.speedRemove) {
    if (Object.hasOwn(speedRoles,d.speedRemove)) delete speedState.imports[d.speedRemove];
    else speedState.added.delete(d.speedRemove);
    renderSpeedList();
  }
  if (d.speedClear!==undefined) document.querySelector('#speed-clear-dialog').showModal();
  if (d.speedConfirmClear!==undefined) {
    document.querySelector('#speed-clear-dialog').close();
    speedState.added.clear();
    speedState.imports={};
    speedState.onlyAdded=false;
    speedState.expanded=false;
    renderSpeed();
  }
  if (d.speedSort!==undefined) {speedState.ascending=!speedState.ascending;renderSpeedList();}
  if (d.speedExpand!==undefined) {speedState.expanded=true;renderSpeedList();}
});

document.addEventListener('toggle',event=>{
  const title=event.target.dataset?.statSection;
  if (!title || !event.target.isConnected) return;
  if (event.target.open) collapsedStats.delete(title);
  else collapsedStats.add(title);
},true);
document.addEventListener('contextmenu',event=>event.preventDefault());
document.addEventListener('copy',event=>event.preventDefault());

document.addEventListener('focusin', event => {
  if (!data || event.target.id!=='dex-search' || state.dexSearching) return;
  state.dexSearching = true;
  renderDexSearch();
});

document.addEventListener('keydown', event => {
  if (event.target.id!=='dex-search' || !state.dexSearching || event.isComposing) return;
  if (event.key==='Escape') {
    event.preventDefault();
    state.dexSearching = false;
    renderDexSearch();
    event.target.blur();
  }
  if (event.key==='Enter') {
    const first = document.querySelector('#dex-search-results [data-dex-pick]');
    if (first) {
      event.preventDefault();
      selectDex(first.dataset.dexPick);
    }
  }
});

document.addEventListener('input', event => {
  if (!data) return;
  const e=event.target;
  if (e.id==='dex-search') {
    state.dexQuery = e.value;
    state.dexSearching = true;
    renderDexSearch();
  }
  if (e.id==='pool-filter') document.querySelector('#pool').innerHTML=moveTable(data.species[state.dexId],e.value);
  if (e.id==='picker-search') pickerList(e.value);
  if (e===effectSearch) {renderEffectChoices();effectChoices.scrollTop=0;}
  if (e.dataset.key==='hp') {state.sides[e.dataset.side].hp=Number(e.value); renderResults();}
  if ((e.dataset.point || e.dataset.iv) && /^\d{4,}$/.test(e.value)) e.value=e.value.slice(0,3);
  if (e.dataset.point) {setInvestment(state.sides[e.dataset.side],e.dataset.point,e.value);renderResults();}
});

document.addEventListener('change', event => {
  const e=event.target;
  if (e.id==='min-usage') {
    settings.minUsage=e.value.trim()===''?settings.minUsage:usageThreshold(e.value);
    e.value=settings.minUsage;
    if (data) state.sides.forEach(refreshMoves);
    applySettings();
    return;
  }
  if (e.id==='type-icons') {settings.typeIcons=e.checked;applySettings();return;}
  if (e.id==='stellar-icons') {settings.stellarIcons=e.checked;applySettings();return;}
  if (e.id==='hide-status-moves') {settings.hideStatusMoves=e.checked;saveSettings();return;}
  if (e.id==='speed-top' || e.id==='speed-min-usage') {
    const key=e.id==='speed-top'?'speedTop':'speedMinUsage';
    if (e.value!=='') settings[key]=key==='speedTop'?positiveInteger(e.value,Number(e.max)):usageThreshold(e.value);
    e.value=settings[key];
    saveSettings();
    if (state.page!=='speed') return;
    document.querySelector('[data-speed-scope="doubles"]').textContent=`双打前${settings.speedTop}`;
    document.querySelector('[data-speed-scope="singles"]').textContent=`单打前${settings.speedTop}`;
    document.querySelector('#speed-usage-caption').textContent=`${settings.speedMinUsage}%以上`;
    speedState.expanded=false;
    renderSpeedList();
    return;
  }
  if (e.dataset.daily) {settings.daily[e.dataset.daily]=e.checked;saveSettings();return;}
  if (e.hasAttribute('data-national')) {settings.showNational=e.checked;applySettings();return;}
  if (!data) return;
  if (e.id==='speed-only-added') {speedState.onlyAdded=e.checked;speedState.expanded=false;renderSpeedList();return;}
  if (e.id==='critical-switch') {state.critical=e.checked;renderResults();document.querySelector('#critical-switch')?.focus({preventScroll:true});return;}
  const d=e.dataset;
  const side=state.sides[d.side];
  const value=e.type==='checkbox' ? e.checked : e.value;
  if (d.abilityState && abilityControls[d.abilityState]?.has(side?.ability)) {
    side[d.abilityState]=value;
    renderResults();
    app.querySelector(`[data-ability-state="${d.abilityState}"][data-side="${d.side}"]`)?.focus({preventScroll:true});
    return;
  }
  if (d.useMechanic) {
    setResultMechanic(d.side,d.useMechanic,value);
    return;
  }
  if (d.effect && sideInputs[d.effect]) {
    state.field.sides[d.side][d.effect]=sideInputs[d.effect].kind==='number'?Number(value):value;
  } else if (d.field && fieldInputs[d.field]) {
    state.field[d.field]=fieldInputs[d.field].kind==='number'?Number(value):value;
  }
  else if (d.point) e.value=investment(side)[d.point];
  else if (d.level!==undefined && generation.num===9) e.value=side.level=value.trim()?positiveInteger(value,100):50;
  else if (d.iv) e.value=setIV(side,d.iv,value);
  else return;
  renderResults();
});

editor.addEventListener('close',()=>document.querySelector(`#calc-main-tabs [data-editor="${editorTab}"]`)?.focus({preventScroll:true}));

function database() {
  return new Promise((resolve,reject) => {
    const req=indexedDB.open('vgc-data',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('snapshots');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

async function stored(snapshot,key='active') {
  const db=await database();
  try {
    return await new Promise((resolve,reject) => {
      const transaction=db.transaction('snapshots',snapshot?'readwrite':'readonly');
      const store=transaction.objectStore('snapshots');
      const req=snapshot?store.put(snapshot,key):store.get(key);
      transaction.oncomplete=()=>resolve(req.result);
      transaction.onerror=()=>reject(transaction.error);
    });
  } finally {db.close();}
}

async function request(url, options) {
  const response=await fetch(url,{cache:'no-store',...options});
  if (!response.ok) {
    const problem=await response.json().catch(()=>null);
    throw new Error(problem?.error || `HTTP ${response.status}`);
  }
  return response.json();
}

async function syncSource(source) {
  const label=syncSources[source][0];
  syncState.pending=source;
  syncState.message=`正在更新 ${label}…`;
  delete syncState.results[source];
  settings.syncAttempts[source]=localDay(new Date());
  saveSettings();
  renderSyncStatus();
  try {
    if (source==='engine') {
      const record=await latestEngine();
      if (record) {
        const candidate=await prepareEngine(record,{refreshEnvironment:true});
        const previous=engine;
        try {
          activateEngine(candidate);
          refreshEngineContext();
          if (data) {reconcileSides();render();}
          await stored({...record,defaults:candidate.defaults,environmentControls:candidate.environmentControls},'calc-engine');
        } catch (failure) {
          activateEngine(previous);
          refreshEngineContext();
          if (data) {reconcileSides();render();}
          throw failure;
        }
      }
    } else if (source==='champions') {
      const results=await Promise.allSettled(Object.keys(modes).map(async mode=>{
        await loadChampion(mode,'ranking',true);
        const ids=new Set([state.dexId,...state.sides.map(side=>side.id)].filter(Boolean).map(championSpecies));
        for (const id of ids) {
          if (data?.species[id]?.legal[mode]) await loadChampion(mode,id,true).catch(()=>{});
        }
      }));
      if (results.every(result=>result.status==='rejected')) throw results[0].reason;
      if (results.some(result=>result.status==='rejected')) syncState.results[source]='部分模式更新失败';
    } else {
      const get=path=>fetch(`/upstream/${path}`,{cache:'no-store'});
      const {syncUpstream,usageFor,syncPokeApi}=await import('./upstream.js');
      if (!data && source!=='showdown') throw new Error('请先更新 Pokémon Showdown 图鉴');
      let next;
      if (source==='smogon') {
        const [stats,national]=await Promise.all([usageFor(get,data.formats,data.natures,data.usage,data.investmentLimits),usageFor(get,data.nationalFormats || {},data.natures,data.nationalUsage,data.investmentLimits)]);
        if (![...Object.values(stats.usage),...Object.values(national.usage)].some(report=>report && !report.stale)) throw new Error('暂无当前规则的 Smogon 月报，或下载失败');
        next={...data,...stats,nationalUsage:national.usage,updated:new Date().toISOString()};
        if (Object.values(stats.usage).some(report=>!report || report.stale)) syncState.results[source]='部分模式暂无最新月报';
      } else if (source==='pokeapi') next=await syncPokeApi(get,data);
      else next=await syncUpstream(get,data,text=>{syncState.message=text;renderSyncStatus();},'showdown');
      updateData(next);
      await stored(next).catch(()=>{syncState.results[source]='离线缓存失败';});
    }
    settings.syncTimes[source]=Date.now();
    saveSettings();
  } catch (err) {
    syncState.failed=true;
    syncState.results[source]=`更新失败 · ${err.message}`;
  }
}

async function syncData(sources) {
  if (syncState.running || !sources.length) return;
  syncState.running=true;
  syncState.failed=false;
  try {
    for (const source of sources) await syncSource(source);
  } finally {
    Object.assign(syncState,{running:false,pending:'',message:''});
    renderSyncStatus();
  }
}

try {
  const savedEngine=await stored(null,'calc-engine').catch(()=>null);
  if (savedEngine && newerEngine(savedEngine.version)) {
    try {activateEngine(await prepareEngine(savedEngine));refreshEngineContext();}
    catch { /* Fall back to the bundled engine. */ }
  }
  let [cached,bundled]=await Promise.all([
    stored().catch(()=>null),request('/snapshot.json').catch(()=>null),
    ...Object.keys(modes).map(async mode=>Object.assign(championCache[mode],await stored(null,`champions/${mode}`).catch(()=>null))),
  ]);
  if (!validSnapshot(cached)) cached=null;
  if (!validSnapshot(bundled)) bundled=null;
  const bundledEdition=bundled?.editionData || 0;
  if (cached && bundled && (cached.editionData || 0)<bundledEdition && cached.commit===bundled.commit) {
    cached.editionData=bundled.editionData;
    cached.species=bundled.species;
    cached.historical=bundled.historical;
    cached.nationalFormats=bundled.nationalFormats;
    cached.nationalUsage=bundled.nationalUsage;
    cached.fieldRules=bundled.fieldRules;
    cached.legacyMechanics=bundled.legacyMechanics;
    cached.investmentLimits=bundled.investmentLimits;
    for (const dex of ['champions','national']) for (const table of ['moves','abilities']) {
      for (const [id,row] of Object.entries(bundled[dex][table])) {
        if (row.nonstandard && cached[dex]?.[table]?.[id]) cached[dex][table][id].nonstandard=row.nonstandard;
      }
    }
  }
  const useCache=Boolean(cached && (!bundled || (cached.editionData || 0)>=bundledEdition && cached.updated>bundled.updated));
  const active=useCache?cached:bundled;
  const baseline=Date.parse((bundled || active)?.updated) || 0;
  if (baseline) {
    if (active?.commit) settings.syncTimes.showdown ||= baseline;
    if (Object.values(active?.usage || {}).some(Boolean)) settings.syncTimes.smogon ||= baseline;
    if (active?.sources?.pokeapi?.loaded) settings.syncTimes.pokeapi ||= baseline;
  }
  const alternate=useCache?bundled:cached;
  if (active && alternate) {
    for (const [mode,report] of Object.entries(alternate.usage || {})) {
      const current=active.usage?.[mode];
      if (report?.format===active.formats?.[mode]?.id && (!current || report.month>current.month || (report.month===current.month && (current.speedDistribution || 0)<(report.speedDistribution || 0)))) {
        (active.usage ||= {})[mode]=report;
      }
    }
  }
  try {updateData(active);}
  catch (error) {
    if (!alternate) throw error;
    updateData(alternate);
  }
} catch {
  if (state.page==='settings') renderSettings();
  else app.innerHTML='<p>图鉴数据尚未就绪，请在设置中同步 Pokémon Showdown。</p>';
  renderSyncStatus();
}
const today=localDay(new Date());
void syncData(Object.keys(syncSources).filter(source=>settings.daily[source] && settings.syncAttempts[source]!==today));
