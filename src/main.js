import {readPolicies,syncPlan,syncPolicies,syncStamp} from './sync-plan.js';
import {mountList} from './list-rail.js';
import {activateEngine, engine, generationFor, latestEngine, newerEngine, prepareEngine} from './engine.js';
import {investmentLimits,normalizeMember,scopedSpecies} from './investment.js';
import {resourceCatalog} from './resource-dex.js';
import showdownOptionDefaults from './showdown-option-defaults.json';
import {abilityEnvironment, calculationSettings, createBattleField, environmentValues, globalEffects, sideEffects} from './calc-state.js';
import {championCacheEntry,championPresetIds,championRankings,championStatsSpecies,defaultCalcSpecies,defaultDexSpecies,mergeChampionCache,modes,sameChampionReport,sameChampionSeason,statsId,statsSources,syncChampionDetails} from './battle-data.js';
import {cleanFormatLabel,evaluateChampionMode,evaluateDataAvailability,evaluateSmogonSlot,hasChampionDetails,syncSourcesForIssues,usableChampionRanking} from './data-availability.js';
import {availableBattleForms, battleFormSwitchTarget, duplicateSpeciesMap, isBattleOnlyForm, mergedBattleForms, nextBattleForm, switchBattleFormState} from './battle-forms.js';
import {championConfiguration,createCalculatorPokemon,fillMoveSlots,highestUsage,moveSlotCount,pokemonSettingsOptions,rankMoveChoices,renderPokemonSettings,renderStatControls} from './pokemon-settings.js';
import {createChampionRecommendations,hasPokemonPresets,matchesPokemonPreset,pokemonPresets,renderPokemonRecommendations} from './pokemon-recommendations.js';
import {showdownSession} from './showdown-session.js';
import {createTeamSearch} from './team-search.js';
import {createTeamPage} from './team-page.js';
import {teamScope,startingTeamMember,teamMember} from './teams.js';
import {speedConfiguration, speedEffectCatalog, speedGroups, speedModifierOptions, speedModifiers, speedNaturePercent} from './speed.js';
import {defaultSpeedRanges,defaultSpeedUsage,groupSpeedItemsByMultiplier,speedSignature,speedTierPresets,speedTiers,standardTiers,validSpeedRange,restoreSpeedRanges,speedRangeChart} from './speed-config.js';
import {readSpeedFilters,speedStats} from './speed-stats.js';
import {normalizeSpeciesName} from './localization.js';
import {mergeSavedUsage,normalizeUsage,showdownContext} from './usage-cache.js';
import {typeMatchups} from './type-matchups.js';
import {dexKindIcon} from './dex-icons.js';
import {matchRelevance, nextSortOrder, sortMoveEntries, sortOwnerSpecies} from './dex-sort.js';
import './launcher-icon.js';
import './style.css';

const app = document.querySelector('#app');
const syncSummary = document.querySelector('#sync-summary');
const headerTeamAction = document.querySelector('#header-team-action');
const headerTeamDropdown = document.querySelector('#header-team-dropdown');
const headerTeamTrigger = document.querySelector('#header-team-trigger');
const headerTeamMenu = document.querySelector('#header-team-menu');
const dataUpdateDialog = document.querySelector('#data-update-dialog');
const dataAvailabilityDialog = document.querySelector('#data-availability-dialog');
const availabilityDialogState = {synced:false};
const syncState = {running:false,pending:'',message:'',sources:[],completed:0,issues:{},results:{}};
const syncSources={showdown:'Pokémon Showdown',smogon:'Smogon',champions:'Pokémon Champions Battle Data',
  pokeapi:'PokéAPI',engine:'Smogon 伤害引擎'};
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
let state = {page:'dex', scope:'champions', mode:'doubles', preferredStats:'champions', critical:false, sides:[], field:{weather:'',terrain:'',isGravity:false,sides:[{},{}]}, dexId:defaultDexSpecies,dexQuery:'',dexSearching:false,dexStats:false,dexNationalMoves:false,dexContext:{source:'champions',mode:'doubles'},board:{scope:'champions',source:'champions',mode:'doubles'}};
let teamMemberEditor;
const headerTeamState = {selectedId:'', loaded:{calc:'', speed:''}, calcSelectedSlot:null};
const calcChoices={scope:{champions:'冠军',national:'全国'},mode:modes,preferredStats:statsSources};
const calcChoiceLabels={scope:'图鉴范围',mode:'对战类型',preferredStats:'统计数据'};
const resourceKinds={move:{label:'招式',table:'moves'},ability:{label:'特性',table:'abilities'},item:{label:'道具',table:'items'}};
const dexKinds={all:'全部',pokemon:'宝可梦',...Object.fromEntries(Object.entries(resourceKinds).map(([kind,{label}])=>[kind,label]))};
const resourceState={kind:'pokemon'};
const isChampionCalculator=()=>state.scope==='champions';
function loadedScope(page) {
  if (page==='calc') return teamMemberEditor?teamMemberEditor.lockedScope:null;
  const team=teamPage.getTeam(headerTeamState.loaded[page]);
  return team && teamScope(data,team);
}

function setCalcScope(scope) {
  const bound=loadedScope('calc');
  if (bound && bound!==scope) return;
  if (scope===state.scope) return;
  state.scope=scope;
  refreshEngineContext();
  if (!teamMemberEditor) reconcileSides();
}

function refreshEngineContext() {
  generation=generationFor(state.scope);
  const num=generation.num;
  ({abilityControls,fieldInputs,hazardFields,pokemonInputs,screenFields,sideInputs,spikeLayers,supportedField,supportedSide,environmentSources,disabledEnvironment}=calculationSettings(num,data,state.scope,state.mode));
}
const championCache={doubles:{details:{}},singles:{details:{}}};
const championPending=new Map();
const championErrors=new Map();

const themes = {green:'松绿', blue:'深蓝', violet:'紫罗兰', ember:'赭红', amber:'琥珀', pokeball:'精灵球'};
const defaultDexModes = {last:'上一次', random:'随机', fixed:'指定'};
const settings = {theme:'green',nightMode:true,showNational:false,hideBattleForms:false,hideDuplicateSpecies:true,minUsage:1,patchMoveMinUsage:10,typeIcons:false,stellarIcons:true,hideStatusMoves:false,
  hideUninvestedTeams:false,defaultDexMode:'last',defaultDexId:defaultDexSpecies,lastDexId:'',
  speedTop:50,speedMinUsage:{...defaultSpeedUsage},initialized:false,syncPolicies:readPolicies(Object.keys(syncSources)),syncFailures:{},syncTimes:{},syncChecks:{},dismissedDataIssues:[]};
const usageThreshold=value=>Math.min(100,Math.max(0,Number(value)||0));
const positiveInteger=(value,max)=>Math.min(max,Math.max(1,Math.trunc(Number(value)||1)));
try {
  const saved = JSON.parse(localStorage.getItem('vgc-settings'));
  settings.initialized=saved?.initialized ?? Boolean(saved);
  if (Object.hasOwn(themes,saved?.theme)) settings.theme=saved.theme;
  settings.nightMode=saved?.nightMode!==false;
  settings.syncPolicies=readPolicies(Object.keys(syncSources),saved);
  settings.showNational=saved?.showNational===true;
  settings.hideBattleForms=saved?.hideBattleForms===true;
  settings.hideDuplicateSpecies=saved?.hideDuplicateSpecies!==false;
  settings.typeIcons=saved?.typeIcons===true;
  settings.stellarIcons=saved?.stellarIcons!==false;
  settings.hideStatusMoves=saved?.hideStatusMoves===true;
  settings.hideUninvestedTeams=saved?.hideUninvestedTeams===true;
  if (Object.hasOwn(defaultDexModes,saved?.defaultDexMode)) settings.defaultDexMode=saved.defaultDexMode;
  if (typeof saved?.defaultDexId==='string' && saved.defaultDexId) settings.defaultDexId=saved.defaultDexId;
  if (typeof saved?.lastDexId==='string') settings.lastDexId=saved.lastDexId;
  if (Number.isFinite(saved?.speedTop)) settings.speedTop=positiveInteger(saved.speedTop,2000);
  for (const key of Object.keys(defaultSpeedUsage)) {
    const threshold=saved?.speedMinUsage?.[key];
    if (Number.isFinite(threshold)) settings.speedMinUsage[key]=usageThreshold(threshold);
  }
  if (typeof saved?.minUsage==='number') settings.minUsage=usageThreshold(saved.minUsage);
  if (typeof saved?.patchMoveMinUsage==='number') settings.patchMoveMinUsage=usageThreshold(saved.patchMoveMinUsage);
  if (Array.isArray(saved?.dismissedDataIssues)) settings.dismissedDataIssues=saved.dismissedDataIssues.filter(id=>typeof id==='string');
  for (const key of Object.keys(syncSources)) {
    if (saved?.syncFailures?.[key]) settings.syncFailures[key]=true;
    if (typeof saved?.syncTimes?.[key]==='number') settings.syncTimes[key]=saved.syncTimes[key];
    if (typeof saved?.syncChecks?.[key]==='number') settings.syncChecks[key]=saved.syncChecks[key];
  }
} catch { /* Keep the default theme and roster. */ }
applyAppearance();
const editor = document.querySelector('#calc-editor');
const editorContent = document.querySelector('#editor-content');
const effectPicker = document.querySelector('#effect-picker');
const effectSearch = document.querySelector('#effect-search');
const effectChoices = document.querySelector('#effect-choices');
const dexKindPicker=document.querySelector('#dex-kind-picker');
const dexResourceDetail=document.querySelector('#dex-resource-detail');
// Keep the modal in place through pointerup. Closing on pointerdown can send
// the rest of a tap to the page underneath in Android WebView.
function backdropTarget(event) {
  const dialog=event.target;
  if (!dialog.matches?.('dialog[open]:is(.option-dialog,#dex-kind-picker,#dex-resource-detail,#help-dialog,#about-dialog,#app-update-dialog)')) return null;
  if (dialog===dexResourceDetail) return dialog; // Full-screen transparent wrapper.
  const rect=dialog.getBoundingClientRect();
  return event.clientX<rect.left || event.clientX>=rect.right || event.clientY<rect.top || event.clientY>=rect.bottom ? dialog : null;
}
let pressedBackdrop;
document.addEventListener('pointerdown',event=>{pressedBackdrop=backdropTarget(event);},true);
document.addEventListener('pointercancel',()=>{pressedBackdrop=null;},true);
document.addEventListener('click',event=>{
  const dialog=backdropTarget(event);
  if (!dialog) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (dialog===pressedBackdrop) dialog.close();
  pressedBackdrop=null;
},true);
dexKindPicker.addEventListener('close',()=>{
  if (!dexKindPicker.open && state.page==='dex') app.querySelector('#dex-kind')?.focus({preventScroll:true});
});
const effectLabels = {ability:'特性',item:'道具',nature:'性格',condition:'状态',weather:'天气',terrain:'场地',rooms:'空间',auras:'已有气场',ruin:'灾祸'};
const fieldGroupOrder=['rooms','auras','ruin'];
const fieldGroupKeys=group=>Object.keys(fieldInputs).filter(key=>supportedField.has(key) && environmentSources[key]?.group===group);
const englishSettingName = key => key.replace(/^is(?=[A-Z])/,'').replace(/([a-z])([A-Z])/g,'$1 $2');
function environmentEntry(key) {
  const source=environmentSources[key];
  const dex=generation.num===0?data?.champions:data?.national;
  return source && dex?.[source.kind==='ability'?'abilities':'moves']?.[statsId(source.name)];
}

function fieldEffectName(key) {
  return environmentEntry(key)?.zh || globalEffects[key] || environmentSources[key]?.name || englishSettingName(key);
}

function fieldUnavailable(key) {
  const disabled=disabledEnvironment.get(key);
  if (disabled) return disabled;
  const controls=engine.controls[generation.num];
  const requires=controls.effectPrerequisites[key];
  if (requires && !requires.some(effect=>
    (supportedField.has(effect) && state.field[effect] && !disabledEnvironment.has(effect)) ||
    state.sides.some(side=>controls.effectSources[effect]?.some(ability=>statsId(ability)===side.ability)))) return '当前缺少前置效果';
}

function fieldGroupSummary(group) {
  return fieldGroupKeys(group).filter(key=>!fieldUnavailable(key) && state.field[key]).map(fieldEffectName).join('、') || '无';
}

function resolvedEnvironment(key) {
  const f=state.field;
  const manual=f.manualEnvironment?.[key] ?? Boolean(f[key]);
  if (!data || manual && (!f[key] || environmentValues(key,generation.num,state.mode).includes(f[key]))) return f[key] || '';
  const first=f.environmentPriority?.[key] ?? 1;
  for (const index of [first,1-first]) {
    const value=environmentForSide(key,state.sides[index]);
    if (value) return value;
  }
  return '';
}

function environmentForSide(key,side) {
  const entry=data.species[side?.id];
  if (!entry) return;
  const value=abilityEnvironment(key,generation.abilities.get(side.ability)?.name,generation.num);
  return environmentValues(key,generation.num,state.mode).includes(value)?value:undefined;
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
  const disabled=new Map(disabledEnvironment);
  for (const key of supportedField) {
    const reason=fieldUnavailable(key);
    if (reason) disabled.set(key,reason);
  }
  return createBattleField({...state.field,weather:resolvedEnvironment('weather'),terrain:resolvedEnvironment('terrain')},state.mode,i,generation.num,
    {sideFields:supportedSide,globalFields:supportedField,disabled});
}
const environments = {
  weather:{
    '':{name:'无'},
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
    '':{name:'无'},
    Electric:{name:'电气场地',desc:'接地时防止睡眠，强化电属性招式。'},
    Grassy:{name:'青草场地',desc:'接地时回复 HP、强化草属性招式，并减轻地震等伤害。'},
    Misty:{name:'薄雾场地',desc:'接地时防止异常和混乱，减轻龙属性招式伤害。'},
    Psychic:{name:'精神场地',desc:'接地时强化超能力属性招式，防止对手的先制招式。'},
  },
};
const conditions = {
  '':{name:'无'},
  brn:{name:'灼伤'},par:{name:'麻痹'},psn:{name:'中毒'},tox:{name:'剧毒'},slp:{name:'睡眠'},frz:{name:'冰冻'},
};
const engineOptions = key => engine.options?.[generation.num]?.[key] || [];
const statusChoices = () => engineOptions('status').filter(row=>pokemonInputs.status.values.includes(row.value));
const statusValue = side => statusChoices().some(row=>row.value===side.condition)?side.condition:'';
let effectTarget;
let editorTab='0';
try {
  const saved = JSON.parse(localStorage.getItem('vgc-calculator'));
  if (saved?.sides?.length === 2 && saved.field?.sides?.length === 2) {
    state.mode = saved.mode === 'singles' ? 'singles' : 'doubles';
    state.scope = saved.scope==='national'?'national':'champions';
    state.preferredStats = saved.preferredStats==='showdown'?'showdown':'champions';
    state.critical = saved.critical === true;
    state.sides = saved.sides.map(({crit,...side})=>normalizeMember(side,saved.rule==='gen9'));
    state.field = saved.field;
    delete state.field.moveEffects;
    for (const side of state.field.sides) if (!sideInputs.isSwitching.values.includes(side.isSwitching)) delete side.isSwitching;
  }
} catch { /* A fresh session can start without local storage. */ }
let data;
let ordered = [];
refreshEngineContext();

const name = entry => entry.zh || entry.name || `图鉴编号 ${entry.num}`;
const term = (row, fallback = '名称待补充') => row?.zh || row?.name || fallback;
const scrollName = (html, className='', title='') =>
  `<span class="result-name${className?` ${className}`:''}"${title?` title="${escape(title)}"`:''}><span class="result-name-track">${html}</span></span>`;
const scrollText = (text, className='', tag='span') =>
  `<span class="result-name${className?` ${className}`:''}" title="${escape(text)}"><${tag} class="result-name-track">${escape(text)}</${tag}></span>`;
const natureName = value => term(data.natures[value.toLowerCase()],value);
const fold = value => value.normalize('NFKC').trim().toLowerCase();
const types = (entry,tera=false) => entry.types.map(type => {
  const label=typeNames[type] || type;
  const folder=tera && type!=='Stellar'?'tera/':'';
  const icon=(type==='Stellar'?settings.stellarIcons:settings.typeIcons) && typeImages[`./type-icons/${folder}${typeIds[type]}.png`];
  return `<span class="type type-icon${icon?' type-symbol':''}${icon && (tera || type==='Stellar')?' type-symbol-crystal':''}" data-type="${escape(type)}" title="${escape(label)}" role="img" aria-label="${escape(label)}">${icon?`<img src="${icon}" alt="" draggable="false">`:escape(typeShort[type] || label)}</span>`;
}).join('');
const typeColumn = entry => `<span class="aligned-types">${entry?types(entry):''}</span>`;
const calcShowdownContext=()=>showdownContext(data,state.scope,state.mode);
const reportFor = (source,mode,scope=state.board.scope) => source==='showdown'?showdownContext(data,scope,mode).report:
  scope==='champions'?usableChampionRanking(data,championCache,mode):undefined;
const championSpecies=id=>championStatsSpecies(data,id);
function championStatsEntry(mode,id) {
  const ranking=usableChampionRanking(data,championCache,mode);
  if (!ranking) return undefined;
  const entry=championCache[mode].details[championSpecies(id)];
  return sameChampionSeason(entry,ranking)?entry:undefined;
}
const dexStatsScope=()=>state.dexStats && state.dexContext.scope || dexScope();
const statsFor = (source,mode,id) => source==='showdown'?reportFor(source,mode,dexStatsScope())?.data[id]:
  dexStatsScope()==='champions'?championStatsEntry(mode,id)?.data:undefined;
const isBoardSourceAvailable = (source,mode,scope) => Boolean(reportFor(source,mode,scope));
const boardAvailable = scope => ['doubles','singles'].some(mode=>isBoardSourceAvailable('champions',mode,scope) || isBoardSourceAvailable('showdown',mode,scope));
const anyUsageBoardAvailable = () => Boolean(data && Object.keys(calcChoices.scope).some(boardAvailable));
const championRecommendations=createChampionRecommendations({snapshot:()=>data,read:championStatsEntry,
  load:(mode,id)=>loadChampion(mode,id,false,true)});
const localChampionStats = side => championRecommendations.read(state.mode,moveSetSpecies(side));
const localShowdownStats = side => calcShowdownContext().report?.data[side.id];
const isChampionCalcAvailable = () => isChampionCalculator() && hasChampionDetails(data,championCache,state.mode);
const isShowdownCalcAvailable = () => Boolean(calcShowdownContext().report);
const availableCalcStatSources = () => ['champions','showdown'].filter(source=>source==='champions'?isChampionCalcAvailable():isShowdownCalcAvailable());
function effectivePreferredStats() {
  if (!isChampionCalculator()) return 'showdown';
  const available=availableCalcStatSources();
  return available.includes(state.preferredStats)?state.preferredStats:(available[0] || state.preferredStats);
}
const calcStats = side => isChampionCalculator() && effectivePreferredStats()==='champions'
  ?localChampionStats(side) || localShowdownStats(side):localShowdownStats(side);
const statsForCalcSource = (side,source) => source==='champions'?localChampionStats(side):localShowdownStats(side);
const recommendationStats = side => statsForCalcSource(side,effectivePreferredStats());
const moveContext = () => `${state.scope}/${state.mode}`;

function currentMoveOverrides(side) {
  const groups=side.moveOverrides ||= {};
  const context=moveContext();
  if (!Object.hasOwn(groups,context)) {
    const legacy=isChampionCalculator()?[state.preferredStats,state.preferredStats==='champions'?'showdown':'champions']:
      ['showdown','none'];
    const prefix=isChampionCalculator()?'':`${state.scope}/`;
    groups[context]={...legacy.map(source=>groups[`${prefix}${source}/${state.mode}`]).find(Boolean)};
  }
  return groups[context];
}
const rateLabel = value => Number.isFinite(value)?`${value.toFixed(1)}%`:'';
const total = points => axes.reduce((sum, axis) => sum + (points[axis] || 0), 0);
const dexFor = entry => entry.champions ? data.champions : data.historical?.[entry.poolSource] || data.national;
const calcDex = entry => !isChampionCalculator()?data.national:dexFor(entry);
const showdownOptions = () => data?.battleOptions || (data?.commit===showdownOptionDefaults.commit?showdownOptionDefaults:undefined);
const allowedCalcForm = (entry,scope=state.scope) => !!entry && (scope==='national' || entry.champions);
const calcEntry = id => {
  return {...scopedSpecies(data,id,state.scope),poolSource:state.scope};
};
const genderLabels={M:['♂︎','雄性'],F:['♀︎','雌性'],N:['–','无性别']};
function lockedGender(entry) {
  const modern=generationFor('national');
  const id=statsId(entry.name);
  const exact=entry.gender || generation.species.get(id)?.gender || modern.species.get(id)?.gender;
  const base=data.species[entry.base];
  const inherited=base?.gender || generation.species.get(entry.base)?.gender || modern.species.get(entry.base)?.gender;
  const gender=exact || inherited;
  return Object.hasOwn(genderLabels,gender)?gender:undefined;
}
const pokemonGender=(entry,gender)=>lockedGender(entry) || (gender==='F'?'F':'M');
const calcMoveData = (entry,id) => {
  const localized=(teamMemberEditor && resourceCatalog(data,state.scope).moves[id]) ||
    calcDex(entry).moves[id] || data.national.moves[id] || data.champions.moves[id];
  const move=teamMemberEditor?undefined:generation.moves.get(id);
  return move?{...localized,...move}:localized;
};
const sourceLabels = {champions:'冠军',national:'全国'};
const poolVersions = {sv:'朱紫',bdsp:'晶钻',swsh:'剑盾',usum:'究日',oras:'宝石',b2w2:'黑白2',hgss:'心魂',...sourceLabels};
const canonical = id => data.species[data.species[id]?.group] ? data.species[id].group : id;
const deduplicateId = (id,scope='champions') => duplicateSpeciesMap(data,scope).get(id) || id;
const dexRepresentativeId = (id,scope=dexScope()) => settings.hideDuplicateSpecies ? deduplicateId(id,scope) : id;
const speedLevels=Array.from({length:13},(_,i)=>i-6);
const speedState = {...readSpeedFilters(),adaptive:false,ranges:defaultSpeedRanges,tiers:new Set(Object.keys(speedTiers)),modifiers:new Set(['ability','scarf']),stages:new Set([0]),added:new Set(),imports:{},onlyAdded:false,ascending:false,expanded:false};
try {
  const saved = JSON.parse(localStorage.getItem('vgc-speed'));
  Object.assign(speedState,readSpeedFilters(saved,state.mode));
  speedState.adaptive=saved?.adaptive===true;
  speedState.ranges=restoreSpeedRanges(saved?.ranges);
  if (Array.isArray(saved?.tiers)) speedState.tiers=new Set(saved.tiers.filter(value=>Object.hasOwn(speedTiers,value)));
  if (Array.isArray(saved?.stages)) {
    speedState.stages=new Set([0,...saved.stages.filter(value=>speedLevels.includes(value))]);
    if (saved.version===2 && Array.isArray(saved.modifiers)) speedState.modifiers=new Set(saved.modifiers.filter(value=>Object.hasOwn(speedModifiers,value) || typeof value==='string' && value.startsWith('item:')));
  }
  if (Array.isArray(saved?.added)) speedState.added=new Set(saved.added.filter(id=>typeof id==='string'));
  if (saved?.imports && typeof saved.imports==='object') speedState.imports=saved.imports;
  speedState.ascending=saved?.ascending===true;
} catch { /* The speed page can use the default filters. */ }

function badge(label,title,kind) {
  return `<span class="badge game-badge ${kind}" role="img" aria-label="${escape(title)}" title="${escape(title)}">${escape(label)}</span>`;
}

function sourceBadge(scope, entry, unavailable=false) {
  if (scope==='unsupported') return badge('暂不支持',`当前 ${isChampionCalculator()?'冠军':'Gen'+generation.num} 引擎暂不支持`,'warn');
  const forms=data.battleForms?.[scope];
  const battleOnly=entry && (forms?Object.hasOwn(forms,statsId(entry.name)):entry.mega);
  const label=sourceLabels[scope];
  const title=[label,battleOnly?'仅对战形态':'',unavailable?'当前排位规则不可用':''].filter(Boolean).join(' · ');
  return badge(label,title,`game-${scope}${battleOnly?' battle-only-badge':''}${unavailable?' ranked-unavailable':''}`);
}

function calcSpeciesBadge(entry, showRankedStatus=false) {
  const scope=isChampionCalculator() && entry.champions?'champions':'national';
  return sourceBadge(scope,entry,showRankedStatus && scope==='champions' && !entry.legal[state.mode]);
}

function validSnapshot(next) {
  return next?.schema===2 && next.natures && (next.formats?.doubles?.id || next.formats?.singles?.id) &&
    ['champions','national'].every(key=>['moves','items','abilities'].every(table=>next[key]?.[table])) &&
    Object.keys(next.species || {}).length>=1000 && Object.values(next.species).every(entry=>
      typeof entry?.name==='string' && Array.isArray(entry.types) && Array.isArray(entry.pool) && entry.legal &&
      axes.every(axis=>Number.isFinite(entry.baseStats?.[axis])));
}

function pickInitialDexId() {
  if (settings.defaultDexMode==='fixed' && data.species[settings.defaultDexId]) return settings.defaultDexId;
  if (settings.defaultDexMode==='random') {
    const scope=dexScope();
    const pool=ordered.filter(([id,entry])=>(scope==='national' || entry.champions) &&
      dexRepresentativeId(id,scope)===id && (!settings.hideBattleForms || !isBattleOnlyForm(data,id,entry)));
    const list=pool.length?pool:ordered;
    return list[Math.floor(Math.random()*list.length)][0];
  }
  if (settings.lastDexId && data.species[settings.lastDexId]) return settings.lastDexId;
  return data.species[defaultDexSpecies]?defaultDexSpecies:ordered.find(([,entry])=>entry.champions)?.[0] || ordered[0][0];
}

function rememberDexSpecies(id) {
  if (!id || settings.lastDexId===id) return;
  settings.lastDexId=id;
  saveSettings();
}

function updateData(next) {
  if (!validSnapshot(next)) throw new Error('数据包格式错误');
  const previous={data,ordered,dexId:state.dexId,sides:state.sides};
  try {
    data = normalizeUsage(next,engine.mainline);
    if (!previous.data) teamPage.migrateTeams();
    refreshEngineContext();
    ordered = Object.entries(data.species).sort(([,a],[,b]) => a.num - b.num || a.name.localeCompare(b.name));
    for (const [id,entry] of ordered) entry.zh=normalizeSpeciesName(id,entry,entry.zh);
    if (!previous.data) state.dexId = pickInitialDexId();
    if (!data.species[state.dexId]) {
      dexFormOrigin = undefined;
      state.dexId = data.species.gardevoir ? 'gardevoir' : ordered.find(([,entry])=>entry.champions)?.[0] || ordered[0][0];
    } else if (dexFormOrigin && !data.species[dexFormOrigin]) dexFormOrigin = undefined;
    if (!teamMemberEditor) reconcileSides();
    render();
    if (teamMemberEditor && editor.open) renderEditor();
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
    let saved = state.sides[i];
    if (saved?.formOrigin && !allowedCalcForm(data.species[saved.id]) && allowedCalcForm(data.species[saved.formOrigin.id])) {
      const {formOrigin,...inputs}=saved;
      saved={...inputs,id:formOrigin.id,ability:formOrigin.ability};
    }
    if (saved && data.species[saved.id]) {
      const previous=data.species[saved.id];
      const picked=canonical(saved.mega && !previous.mega ? megaFormId(saved) || saved.id : saved.id);
      const entry = calcEntry(picked);
      const {zMoves,...stored}=saved;
      const maxOn=stored.maxOn ?? Boolean(stored.maxMode && !data.legacyMechanics?.crystals?.[stored.item]);
      const ability=knownSpeciesOptions(picked,'abilities',entry).includes(saved.ability)?saved.ability:
        availablePokemonAbilities(picked,entry)[0] || entry.abilities[0] || '';
      const side={...stored,id:picked,ability,
        gender:pokemonGender(entry,saved.gender),
        maxOn,teraOn:stored.teraOn ?? Boolean(stored.teraType && !maxOn),zOn:stored.zOn ?? Boolean(zMoves?.some(Boolean)),
        item:saved.item || '',
        points:clampInvestment(saved.points)};
      if (side.ability!==saved.ability) resetAbilityState(side);
      if (!battleFormOrigin(side)) delete side.formOrigin;
      delete side.mega;
      delete side.hits;
      delete side.hitCount;
      const ctx=moveContext();
      const overrides=side.moveOverrides ||= {};
      const priorKey=(isChampionCalculator()?'champions':'gen'+generation.num)+'/'+ctx;
      if (!overrides[ctx] && overrides[priorKey]) overrides[ctx]=overrides[priorKey];
      if (!Object.hasOwn(overrides,ctx) || (!Object.keys(overrides[ctx]).length && saved.moves?.length)) {
        const known=new Set(knownSpeciesOptions(moveSetSpecies(side),'pool',calcEntry(moveSetSpecies(side))));
        overrides[ctx]=Object.fromEntries(Array.from({length:moveSlotCount},(_,slot)=>[slot,saved.moves?.[slot] && known.has(saved.moves[slot])?saved.moves[slot]:'']));
      }
      refreshMoves(side);
      if (side.teraOn && configuredTeraType(side,entry)) side.maxOn=side.zOn=false;
      else if (side.zOn) side.maxOn=false;
      return side;
    }
    const preferred = defaultCalcSpecies[i];
    return newSide(allowedCalcForm(data.species[preferred]) ? preferred : ordered.find(([,p]) => allowedCalcForm(p))[0]);
  });
}

function newSide(id, preset = true) {
  const entry = calcEntry(id);
  const stats = calcStats({id});
  const {natures,spreads,joint}=calcPresets(stats);
  const side={id,...defaultPokemonEffects(id),
    gender:pokemonGender(entry),
    nature:preset ? joint[0]?.nature || natures[0]?.[0] || 'Hardy' : 'Hardy',
    points:preset ? {...(joint[0]?.points || spreads[0]?.points || emptyPoints())} : emptyPoints(),
    moves:[],moveOverrides:{},teraOn:false,maxOn:false,zOn:false,boosts:{},hp:100,condition:''};
  refreshMoves(side,{fillEmpty:true});
  return side;
}

function defaultPokemonEffects(id) {
  const entry=calcEntry(id);
  const stats=calcStats({id});
  const abilities=availablePokemonAbilities(id,entry);
  return {
    ability:highestUsage(stats?.abilityRates,value=>abilities.includes(value)) ?? abilities[0] ?? entry.abilities[0] ?? '',
    item:highestUsage(stats?.itemRates,value=>
      (!entry.requiredItems.length || entry.requiredItems.includes(value)) && (!value || itemAvailableInScope(value))) ?? entry.requiredItems[0] ?? '',
  };
}

function knownSpeciesOptions(id,field,entry=data.species[id]) {
  const species=data.species[id];
  return [...new Set([...(entry[field] || []),...species[field],...(species.national?.[field] || [])])];
}

function speciesOptions(id,field,entry=calcEntry(id)) {
  if (state.scope==='national') return knownSpeciesOptions(id,field,entry);
  const species=data.species[id];
  const table=field==='pool'?'moves':field;
  return species.champions?species[field].filter(value=>data.champions[table][value]?.available):[];
}

function commonMoves(side,includeUnavailable=false) {
  const id=moveSetSpecies(side);
  const entry=calcEntry(id);
  const stats=calcStats({id});
  const pool=speciesOptions(id,'pool',entry);
  if (includeUnavailable && !teamMemberEditor) for (const move of side.moves) if (move && !pool.includes(move)) pool.push(move);
  const moves=pool.flatMap(move=>{
    if (!includeUnavailable && !teamMemberEditor && !generation.moves.get(move)) return [];
    const row=calcMoveData(entry,move);
    return row?[[move,row]]:[];
  });
  return rankMoveChoices(moves,activeForm(side).types,stats?.moveRates,stats?.moves);
}

function refreshMoves(side, {retain=false,preserveUnavailable=false,fillEmpty=false}={}) {
  const recommended=commonMoves(side);
  if (teamMemberEditor) {
    side.moves=fillMoveSlots(side.moves,recommended,preserveUnavailable,fillEmpty);
    return;
  }
  const overrides=currentMoveOverrides(side);
  if (retain) for (let i=0;i<moveSlotCount;i++) overrides[i]=side.moves[i] || '';
  const known=new Set(knownSpeciesOptions(moveSetSpecies(side),'pool'));
  const selected=Array.from({length:moveSlotCount},(_,slot)=>known.has(overrides[slot])?overrides[slot]:'');
  side.moves=fillMoveSlots(selected,recommended,true,fillEmpty);
  if (fillEmpty) for (let i=0;i<moveSlotCount;i++) overrides[i]=side.moves[i] || '';
  if (side.zOn && !resultMoveOptions(side).some(move=>move.z)) side.zOn=false;
}

function dexNameParts(entry) {
  const text=name(entry);
  const start=text.search(/[（(]/u);
  if (start<0) return {text,main:text,suffix:''};
  const expected=[];
  for (let i=start;i<text.length;i++) {
    const char=text[i];
    if (char==='(' || char==='（') expected.push(char==='('?')':'）');
    else if (char===expected.at(-1)) {
      expected.pop();
      if (!expected.length) {
        const main=(text.slice(0,start)+text.slice(i+1)).trim();
        const suffix=text.slice(start+1,i).trim();
        return {text,main,suffix};
      }
    }
  }
  return {text,main:text,suffix:''};
}

function dexName(entry, block=false) {
  const {text,main,suffix}=dexNameParts(entry);
  if (block) {
    return `${scrollName(escape(main),'dex-name-main',main)}${suffix?`<small class="dex-name-suffix result-name" title="${escape(suffix)}"><span class="result-name-track">${escape(suffix)}</span></small>`:''}`;
  }
  const inner=`<span>${escape(main)}</span>${suffix?`<small class="dex-name-suffix">${escape(suffix)}</small>`:''}`;
  return scrollName(inner,'',text);
}

function hasDexSpeciesStats(id,source,mode) {
  if (!data?.species?.[id] || !isBoardSourceAvailable(source,mode,dexStatsScope())) return false;
  if (source==='showdown') return Boolean(statsFor('showdown',mode,id));
  if (statsFor('champions',mode,id)) return true;
  const target=championSpecies(id);
  return Boolean(usableChampionRanking(data,championCache,mode)?.rankings?.some(row=>championSpecies(row.id)===target));
}

function canOpenDexStats(id) {
  return ['doubles','singles'].some(mode=>['champions','showdown'].some(source=>hasDexSpeciesStats(id,source,mode)));
}

function reconcileStatsContext(target) {
  const context=target==='dex'?state.dexContext:state.board;
  const valid=(source,mode)=>target==='dex'?hasDexSpeciesStats(state.dexId,source,mode):isBoardSourceAvailable(source,mode);
  if (valid(context.source,context.mode)) return;
  const altSource=context.source==='champions'?'showdown':'champions';
  if (valid(altSource,context.mode)) {context.source=altSource;return;}
  const altMode=context.mode==='doubles'?'singles':'doubles';
  if (valid(context.source,altMode)) {context.mode=altMode;return;}
  if (valid(altSource,altMode)) {context.mode=altMode;context.source=altSource;}
}

function dexMatchupCells(entry) {
  const gen=generationFor(dexScope());
  return typeMatchups(gen,entry.types,engine.speed.getMoveEffectiveness).map(([type,multiplier])=>{
    const marker=multiplier===0?'immune':multiplier>1?'up':multiplier<1?'down':'neutral';
    const indicator=marker==='immune'?'×':marker==='neutral'?'–':'<i></i>'.repeat(multiplier>=4 || multiplier<=0.25?2:1);
    const label=`${typeNames[type] || type} · ${multiplier} 倍`;
    return `<li class="matchup-cell" title="${escape(label)}" aria-label="${escape(label)}">
      <span aria-hidden="true">${types({types:[type]})}</span><span class="matchup-indicator" data-effectiveness="${marker}" aria-hidden="true">${indicator}</span>
    </li>`;
  }).join('');
}

function dexMatchupSection(entry) {
  return `<section class="dex-matchups" aria-labelledby="dex-matchup-title">
    <h3 id="dex-matchup-title">属性相克</h3>
    <ul class="dex-matchup-grid" id="dex-matchup-grid" role="list" aria-label="受到各属性攻击的倍率">${dexMatchupCells(entry)}</ul>
  </section>`;
}

function dexPoolChoice(entry) {
  const version=poolVersions[entry.poolSource] || '正作';
  const national=sourceLabels.national;
  const [current,next]=state.dexNationalMoves?[national,version]:[version,national];
  return {current,label:`招式池 ${current}，切换为${next}`};
}

let dexFormOrigin;
function dexNextForm() {
  const forms=mergedBattleForms(data);
  const sources=forms[state.dexId];
  const origin=dexFormOrigin && sources?.includes(dexFormOrigin)?dexFormOrigin:sources?.find(id=>data.species[id]);
  return nextBattleForm(forms,state.dexId,origin,id=>Boolean(data.species[id]),()=>true);
}

function switchDexForm(targetId) {
  if (!data?.species?.[targetId]) return;
  const forms=mergedBattleForms(data);
  if (Object.hasOwn(forms,targetId)) {
    const sources=forms[targetId];
    if (!dexFormOrigin || !sources.includes(dexFormOrigin)) {
      dexFormOrigin=sources.includes(state.dexId)?state.dexId:sources.find(id=>data.species[id]);
    }
  } else {
    dexFormOrigin=undefined;
  }
  if (targetId!==state.dexId) {
    pushNavHistory();
    collapsedStats.clear();
    moveSort['dex-stat-moves']={key:'',order:0};
  }
  state.dexId=targetId;
  rememberDexSpecies(targetId);
  document.querySelector('#dex-detail').innerHTML=dexDetail();
  if (state.dexStats) requestVisibleStats();
  (document.querySelector('[data-dex-form-switch]') || document.querySelector('[data-dex-stats]'))?.focus({preventScroll:true});
}

function dexDetail() {
  const entry = state.dexStats?scopedSpecies(data,state.dexId,dexStatsScope()):data.species[state.dexId];
  const source = dexFor(entry);
  const pool=state.dexNationalMoves?entry.national?.pool || []:entry.pool;
  const statsAvailable=canOpenDexStats(state.dexId);
  if (!statsAvailable && state.dexStats) state.dexStats=false;
  const nextFormId=dexNextForm();
  const switchHint=nextFormId?`切换形态为${name(data.species[nextFormId])}`:'';
  const formBtn=nextFormId?`<button type="button" data-dex-form-switch="${escape(nextFormId)}" aria-label="${escape(switchHint)}" title="${escape(switchHint)}">切换形态</button>`:'';
  const head=`<div class="detail-head"><small>#${entry.num}</small><div class="dex-title-row"><h2 class="dex-display-name">${dexName(entry,true)}</h2><div class="dex-title-actions">${formBtn}<button type="button" data-dex-stats ${statsAvailable?'':'disabled'}>${state.dexStats?'图鉴数据':'统计数据'}</button></div></div><div class="tokens">${types(entry)}${sourceBadge(entry.champions?'champions':'national',entry)}</div></div>`;
  if (state.dexStats) return head + `<div id="dex-statistics">${dexStatistics()}</div>`;
  const poolChoice=dexPoolChoice(entry);
  return head+`
    <h3>种族值 <small>${total(entry.baseStats)}</small></h3>
    <div class="bars">${axes.map((axis,i) => `<div><span>${labels[i]}</span><meter min="0" max="255" value="${entry.baseStats[axis]}"></meter><strong>${entry.baseStats[axis]}</strong></div>`).join('')}</div>
    <h3>特性</h3><ul class="abilities">${entry.abilities.map(id => `<li>${dexResourceLink('ability',id,term(source.abilities[id]))}${effectDetail(description(source.abilities[id]))}</li>`).join('') || '<li><small>该版本无特性数据。</small></li>'}</ul>
    ${dexMatchupSection(entry)}
    <div class="pool-heading dex-section-heading"><h3>招式池 <small data-pool-count>${pool.length}</small></h3>
      <button type="button" data-dex-pool aria-label="${escape(poolChoice.label)}">${escape(poolChoice.current)}</button>
    </div>${movePoolHeader(pool.length)}<div id="pool">${moveTable(entry, '')}</div>`;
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
    national?`第${generation}世代`:sourceLabels[entry.champions?'champions':'national'],
    learnMethods[method] || '其他方式',
  ]);
  if (!rows.length && pool?.poolMethods?.[id]?.includes('sketch')) rows.push(['','写生']);
  return `<section class="move-learning"><h3>学习来源</h3>${rows.length?
    `<ul>${rows.map(([label,method])=>`<li>${label?`<span>${escape(label)}</span>`:''}<strong>${method}</strong></li>`).join('')}</ul>`:
    '<small class="subtle">暂无本招式的学习来源</small>'}</section>`;
}

const moveSortFields={
  type:{label:'属性'},
  category:{label:'类别'},
  power:{label:'威力'},
  accuracy:{label:'命中'},
  version:{label:'版本'},
  usage:{label:'使用率'},
};
const moveSort={pool:{key:'',order:0},'resource-list':{key:'',order:0},'effect-choices':{key:'',order:0},'dex-stat-moves':{key:'',order:0}};
const moveSortDirection=(target,key)=>key===moveSort[target].key?moveSort[target].order:0;
const moveSortOptions=(preserveOrder=false)=>({
  typeLabel:type=>typeNames[type] || type,
  categoryLabel:category=>categories[category] || category,
  termLabel:move=>term(move),
  scopeOf:id=>resourceScope('moves',id),
  preserveOrder,
});

function moveListHeader(target,center) {
  const sort=key=>`<button type="button" data-pool-sort="${key}" data-sort-target="${target}" data-order="${moveSortDirection(target,key)}" aria-pressed="${Boolean(moveSortDirection(target,key))}" aria-controls="${target}" title="${moveSortFields[key].label}排序">${moveSortFields[key].label}</button>`;
  return `<div class="move-title with-version pool-move-header">${sort('type')}${center}${sort('category')}${sort('power')}${sort('accuracy')}${sort('version')}</div>`;
}

function movePoolHeader(count) {
  return moveListHeader('pool',`<input id="pool-filter" type="search" aria-label="搜索招式" placeholder="搜索招式" ${count?'':'disabled'}>`);
}

function resourceMatches(row,query) {
  return row && fold(`${term(row)} ${row.name}`).includes(query);
}

const resourceScope=(table,id)=>(!id && table==='items') || Object.hasOwn(resourceCatalog(data,'champions')[table],id)?'champions':'national';

function moveRows(rows,target) {
  const sorted=sortMoveEntries(rows,moveSort[target],moveSortOptions());
  if (!sorted.length) return '<p>没有匹配的招式。</p>';
  return `<div class="dex-moves">${sorted.map(([id,move])=>
    `<button class="effect-option" data-dex-move="${escape(id)}" aria-haspopup="dialog">${moveSummary(move,true,undefined,resourceScope('moves',id))}</button>`).join('')}</div>`;
}

function moveTable(entry, query) {
  const national=state.dexNationalMoves;
  const moves=national?data.national.moves:dexFor(entry).moves;
  const pool=national?entry.national?.pool:entry.pool;
  if (!pool?.length) return '<p>暂无对应版本的招式池数据。</p>';
  const needle=fold(query);
  return moveRows(pool.map(id=>[id,moves[id]]).filter(([,move])=>resourceMatches(move,needle)),'pool');
}

const dexScope=()=>settings.showNational?'national':'champions';
const otherDexScope=scope=>scope==='champions'?'national':'champions';
const scopeToggleLabel=scope=>`当前${calcChoices.scope[scope]}图鉴，切换到${calcChoices.scope[otherDexScope(scope)]}图鉴`;

function renderDex() {
  const {kind}=resourceState;
  const pokemon=kind==='pokemon';
  const label=dexKinds[kind];
  const placeholder=kind==='all'?'搜索宝可梦、招式、特性或道具':`搜索${label}`;
  app.innerHTML=`<section class="panel dex-lookup" aria-label="${label}图鉴"><div class="dex-lookup-bar">
    <button type="button" id="dex-kind" aria-label="图鉴类别 · ${label}" title="图鉴类别 · ${label}" aria-haspopup="dialog" aria-controls="dex-kind-picker">
      ${dexKindIcon(kind)}<svg class="dex-kind-arrow" width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg>
    </button>
    <input id="${pokemon?'dex-search':'resource-search'}" type="search" aria-label="${placeholder}" aria-controls="${pokemon?'dex-search-results':'resource-list'}" placeholder="${placeholder}" value="${escape(state.dexQuery)}">
    <button type="button" class="search-scope-toggle" data-dex-national aria-label="${scopeToggleLabel(dexScope())}">${calcChoices.scope[dexScope()]}</button></div>
    ${pokemon?`<div id="dex-search-results" class="species-results" ${state.dexSearching?'':'hidden'}></div>`:''}</section>
    ${pokemon?`<section class="panel detail" id="dex-detail">${dexDetail()}</section>`:`<section class="panel resource-dex" aria-label="${label}图鉴结果">
      ${kind==='move'?moveListHeader('resource-list','<span class="resource-move-name">招式</span>'):''}
      <div id="resource-list" class="resource-list" aria-label="${label}列表"></div></section>`}`;
  if (pokemon) renderDexSearch();
  else paintResourceList();
}

function resourceRows() {
  const {kind}=resourceState;
  const needle=fold(state.dexQuery);
  const {label,table}=resourceKinds[kind];
  const rows=Object.entries(resourceCatalog(data,dexScope())[table]).filter(([,row])=>resourceMatches(row,needle));
  if (kind==='move') return moveRows(rows,'resource-list');
  return rows.sort(([,a],[,b])=>term(a).localeCompare(term(b),'zh-CN')).map(([id,row])=>
    `<button class="effect-option resource-effect-row" data-dex-${kind}="${escape(id)}" aria-haspopup="dialog">${scrollText(term(row),'','strong')}${sourceBadge(resourceScope(table,id))}</button>`).join('') || `<p>没有匹配的${label}。</p>`;
}

function paintResourceList() {
  const list=document.querySelector('#resource-list');
  if (!list) return;
  if (resourceState.kind!=='all') {
    list.innerHTML=resourceRows();
    mountList(list);
    return;
  }
  list.replaceChildren();

  const scope=dexScope();
  const catalog=resourceCatalog(data,scope);
  const needle=fold(state.dexQuery);
  const speciesHits=new Map();
  for (const [id,entry] of ordered) {
    if (scope!=='national' && !entry.champions) continue;
    if (settings.hideBattleForms && isBattleOnlyForm(data,id,entry)) continue;
    const key=dexRepresentativeId(id,scope);
    const targetEntry=data.species[key] || entry;
    if (scope!=='national' && !targetEntry.champions) continue;
    if (settings.hideBattleForms && isBattleOnlyForm(data,key,targetEntry)) continue;
    const numMatch=/^#?\d+$/.test(needle) && Number(needle.replace('#',''))===entry.num;
    const relevance=needle?(numMatch?0:matchRelevance(name(entry),entry.name,needle)):0;
    if (relevance<0) continue;
    const prev=speciesHits.get(key);
    if (!prev || relevance<prev.relevance) speciesHits.set(key,{id:key,entry:targetEntry,relevance});
  }
  if (!needle) {
    return list.innerHTML=`<p class="subtle all-dex-hint"><span>输入关键词搜索全部${calcChoices.scope[dexScope()]}图鉴内容</span><span>宝可梦 ${speciesHits.size} · 招式 ${Object.keys(catalog.moves).length} · 特性 ${Object.keys(catalog.abilities).length} · 道具 ${Object.keys(catalog.items).length}</span></p>`;
  }
  const matches=[];
  for (const {id,entry,relevance} of speciesHits.values()) {
    matches.push({kind:'pokemon',order:0,champions:Boolean(entry.champions),relevance,id,row:entry});
  }
  const kindOrder={move:1,ability:2,item:3};
  for (const [kind,{table}] of Object.entries(resourceKinds)) {
    for (const [id,row] of Object.entries(catalog[table])) {
      const relevance=matchRelevance(term(row),row.name,needle);
      if (relevance>=0) matches.push({kind,order:kindOrder[kind],champions:resourceScope(table,id)==='champions',relevance,id,row});
    }
  }
  matches.sort((a,b)=>a.order-b.order || Number(b.champions)-Number(a.champions) || a.relevance-b.relevance ||
    (a.kind==='pokemon'?a.row.num-b.row.num || a.row.name.localeCompare(b.row.name):term(a.row).localeCompare(term(b.row),'zh-CN')));
  if (!matches.length) return list.innerHTML='<p>没有匹配的结果。</p>';
  list.innerHTML='<div class="all-dex-list"></div>';
  mountList(list.firstElementChild,{rows:matches,height:'2.55rem',draw:({kind,id,row})=>{
    const tag=`<span class="dex-kind-tag" data-kind="${kind}">${dexKinds[kind]}</span>`;
    if (kind==='pokemon') {
      const scopeBadge=sourceBadge(row.champions?'champions':'national',row);
      return `<button type="button" class="effect-option all-dex-row all-dex-pokemon" data-all-species="${escape(id)}">${tag}<span class="all-dex-body"><small class="all-dex-num">${String(row.num).padStart(4,'0')}</small><span class="all-dex-name">${dexName(row)}</span>${typeColumn(row)}</span>${scopeBadge}</button>`;
    }
    const {table}=resourceKinds[kind];
    const scopeBadge=sourceBadge(resourceScope(table,id));
    if (kind==='move') {
      const accuracy=Number.isFinite(row.accuracy)?`${row.accuracy}%`:'—';
      return `<button type="button" class="effect-option all-dex-row all-dex-move" data-dex-move="${escape(id)}" aria-haspopup="dialog">${tag}<span class="all-dex-body"><span class="move-type">${types({types:[row.type || '未知']})}</span>${scrollText(term(row),'all-dex-name','strong')}<span class="all-dex-col">${escape(categories[row.category] || '—')}</span><span class="all-dex-col">${escape(row.basePower || '—')}</span><span class="all-dex-col">${escape(accuracy)}</span></span>${scopeBadge}</button>`;
    }
    return `<button type="button" class="effect-option all-dex-row all-dex-${kind}" data-dex-${kind}="${escape(id)}" aria-haspopup="dialog">${tag}<span class="all-dex-body">${scrollText(term(row),'all-dex-name','strong')}</span>${scopeBadge}</button>`;
  }});
}

function statsRule(source,mode,report,scope) {
  if (source==='showdown') return cleanFormatLabel(showdownContext(data,scope,mode).format);
  return report?.regulation || '';
}

function statsContextInfo({source,mode},target) {
  const scope=target==='dex'?dexStatsScope():state.board.scope;
  const report=reportFor(source,mode,scope);
  const detail=source==='champions' && target==='dex'?championStatsEntry(mode,state.dexId):null;
  const updated=detail?.data?.generatedAt || detail?.updated || report?.generatedAt || report?.updated ||
    (source==='showdown' && report && !report.stale?settings.syncTimes.smogon:0);
  const date=updated?syncTime(updated):source==='showdown' && report?.month || '暂无';
  const rule=statsRule(source,mode,report,scope);
  const weighting=source==='showdown'?' · 1630 加权档':'';
  const cached=Boolean(report?.stale || (detail && report && !sameChampionReport(detail,report)));
  const lines=[`来源：${statsSources[source]}${weighting}`,`模式：${modes[mode]}${rule?` · ${rule}`:''}`,
    `更新：${date}${cached?'（缓存）':''}`];
  return lines.map(line=>`<span title="${escape(line)}">${escape(line)}</span>`).join('');
}

function dexStatsControls() {
  return `<div class="filter-bar champion-stats-toolbar" role="group" aria-label="图鉴统计筛选">
    ${battleFilterButton('dex-stats','mode')}${battleFilterButton('dex-stats','source')}
    <small class="stats-context-info">${statsContextInfo(state.dexContext,'dex')}</small>
  </div>`;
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
  const rawRows=sortedRates(stats.moveRates).filter(([id])=>dex.moves[id]?.name).map(([id,rate])=>[id,dex.moves[id],rate]);
  if (!rawRows.length) return [];
  const rows=sortMoveEntries(rawRows,moveSort['dex-stat-moves'],moveSortOptions(true));
  const heading=(key,label)=>{
    if (!key) return `<th scope="col">${label}</th>`;
    const dir=moveSortDirection('dex-stat-moves',key);
    return `<th scope="col"><button type="button" class="table-sort-btn" data-pool-sort="${key}" data-sort-target="dex-stat-moves" data-order="${dir}" aria-pressed="${Boolean(dir)}" title="${label}排序">${label}</button></th>`;
  };
  const headings=[['type','属性'],[null,'招式'],['category','类别'],['power','威力'],['accuracy','命中'],['usage','使用率']];
  return [`<table class="dex-move-table" aria-label="招式使用率"><thead><tr>${headings.map(([key,label])=>heading(key,label)).join('')}</tr></thead><tbody>${rows.map(([id,move,rate])=>{
    const values=[categories[move.category] || '—',move.basePower || '—',Number.isFinite(move.accuracy)?`${move.accuracy}%`:'—',rateLabel(rate)];
    return `<tr><td>${types({types:[move.type]})}</td><th scope="row"><button type="button" data-dex-move="${escape(id)}" aria-haspopup="dialog">${scrollText(term(move))}</button></th>${values.map(value=>`<td>${escape(value)}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table>`];
}

function showStatsStatus(mode,key) {
  if (championPending.has(`${mode}/${key}`)) return '<p class="subtle" role="status">正在获取冠军统计…</p>';
  const error=championErrors.get(`${mode}/${key}`);
  if (error) return `<p class="subtle" role="status">${escape(error)} <button type="button" data-retry-stats>重试</button></p>`;
  return '<p class="subtle">暂无此模式的统计数据。 <button type="button" data-retry-stats>获取统计</button></p>';
}

function dexStatistics() {
  reconcileStatsContext('dex');
  const {source,mode}=state.dexContext;
  const stats=statsFor(source,mode,state.dexId);
  const header=dexStatsControls();
  const championId=championSpecies(state.dexId);
  if (!stats) return header+(source==='champions' && data.species[state.dexId].champions?showStatsStatus(mode,championId):'<p class="subtle">该宝可梦暂无所选来源的统计数据。</p>');
  const combined=source==='champions' && championId!==state.dexId?`<p class="subtle">沿用${escape(name(data.species[championId]))}的统计。</p>`:'';
  const entry=data.species[state.dexId];
  const dex=data[dexStatsScope()];
  const sections=[
    statSection('特性',Object.entries(stats.abilityRates || {}).sort((a,b)=>(b[1]??-1)-(a[1]??-1)).map(([id,rate])=>statRow(dexResourceLink('ability',id,term(dex.abilities[id] || data.national.abilities[id],id)),rate,true))),
    ...(source==='champions'?[statSection('性格',sortedRates(stats.natureRates).map(([value,rate])=>statRow(natureStat(value),rate)))]:[]),
    statSection(source==='champions'?'能力点数':'性格与能力点数',statSpreadTable(stats,source==='showdown')),
    statSection('招式',statMoveTable(stats,dex)),
    statSection('道具',sortedRates(stats.itemRates).map(([id,rate])=>statRow(dexResourceLink('item',id,id?term(dex.items[id] || data.national.items[id],id):'无道具'),rate))),
    statSection('同行宝可梦',sortedRates(stats.teammateRates,source==='champions').slice(0,10).map(([id,rate],i)=>{
      const mon=data.species[id];
      const cells=`<small class="stat-rank">${i+1}</small><span class="picker-name">${mon?dexName(mon):scrollText(id)}</span>${typeColumn(mon)}<span class="teammate-rate">${showRate(rate)}</span>`;
      return mon?`<button type="button" class="teammate-row" data-open-stats="${escape(id)}">${cells}</button>`:`<div class="teammate-row">${cells}</div>`;
    })),
  ];
  const legacy=source==='showdown' && !stats.moveRates?'<p class="subtle">在设置中更新 Smogon 即可补全招式、特性和同行统计。</p>':'';
  return header+combined+legacy+`<div class="stats-grid">${sections.join('')}</div>`;
}

function renderUsageBoard() {
  if (!boardAvailable(state.board.scope)) state.board.scope=otherDexScope(state.board.scope);
  reconcileStatsContext('board');
  const {source,mode}=state.board;
  const report=reportFor(source,mode);
  const rankings=source==='champions'?report?.rankings:Object.entries(report?.data || {}).filter(([,row])=>visibleRate(row.usage*100))
    .sort(([,a],[,b])=>b.usage-a.usage).map(([id,row],i)=>({id,rank:i+1,rate:row.usage*100}));
  const rows=rankings?.map(({id,rank,rate,name:english})=>{
    const mon=scopedSpecies(data,id,state.board.scope);
    const contents=`<small class="stat-rank">${rank}</small><span class="picker-name">${mon?dexName(mon):scrollText(english || id)}</span>${typeColumn(mon)}${showRate(rate)}`;
    return mon?`<button type="button" class="usage-board-row" data-open-stats="${escape(id)}">${contents}</button>`:`<div class="usage-board-row">${contents}</div>`;
  }).join('');
  const empty=source==='champions'?showStatsStatus(mode,'ranking'):report?'<p class="subtle">暂无符合使用率条件的宝可梦。</p>':'<p class="subtle">暂无所选规则的 Smogon 报告。</p>';
  app.innerHTML=`${battleFilterBar('board-stats')}
    <section class="panel usage-board">
      <div class="usage-heading"><h2>使用率榜</h2><small class="stats-context-info">${statsContextInfo(state.board,'board')}</small></div>
      ${rows || empty}
    </section>`;
  mountList(app.querySelector('.usage-board'));
}

function renderShowdownAccount() {
  const panel=app.querySelector('[data-showdown-panel]');
  if (!panel) return;
  const {available,status,name}=showdownSession.state;
  panel.hidden=!available;
  if (!available) return;
  const label={unknown:'待检查',checking:'正在检查…',guest:'未登录',offline:'无法确认，请检查网络',signed:name || '已登录'}[status];
  panel.innerHTML=`<div class="sync-panel-head"><h2>Showdown 账号</h2>
    <div class="account-actions"><button data-showdown-check ${status==='checking'?'disabled':''}>刷新</button>
    <button data-showdown-account>管理</button></div></div>
    <div class="setting-row" role="status"><span>登录状态</span><strong>${escape(label)}</strong></div>`;
}
showdownSession.subscribe(reason=>{
  renderShowdownAccount();
  if (reason==='connected' && state.page==='settings') void showdownSession.check();
});

function renderSettings() {
  app.innerHTML=`<div class="settings-grid" role="region" aria-label="设置">
    <section class="panel settings-panel"><h2>外观</h2>
      <div class="theme-options" role="group" aria-label="主题色">${Object.entries(themes).map(([key,label])=>
        `<button data-theme-option="${key}" aria-pressed="${key===settings.theme}"><span class="swatch swatch-${key}" aria-hidden="true"></span>${label}</button>`).join('')}</div>
      <label class="setting-row"><span>深色模式</span><input id="night-mode" type="checkbox" ${settings.nightMode?'checked':''}></label>
      <label class="setting-row"><span>用图标显示属性</span><input id="type-icons" type="checkbox" ${settings.typeIcons?'checked':''}></label>
      <label class="setting-row"><span>用图标显示星晶</span><input id="stellar-icons" type="checkbox" ${settings.stellarIcons?'checked':''}></label>
      <button class="setting-link" type="button" data-open-launcher-icon aria-haspopup="dialog">应用图标</button>
    </section>
    <section class="panel settings-panel"><h2>图鉴与统计</h2>
      <label class="setting-row"><span>默认显示全国图鉴</span><input data-national type="checkbox" ${settings.showNational?'checked':''}></label>
      <label class="setting-row"><span>隐藏仅对战形态</span><input id="hide-battle-forms" type="checkbox" ${settings.hideBattleForms?'checked':''}></label>
      <label class="setting-row"><span>隐藏重复形态宝可梦</span><input id="hide-duplicate-species" type="checkbox" ${settings.hideDuplicateSpecies?'checked':''}></label>
      <div class="setting-default-dex">
        <span class="setting-row-title">图鉴首页默认展示宝可梦</span>
        <div class="setting-mode-options" role="group" aria-label="图鉴首页默认展示宝可梦">${Object.entries(defaultDexModes).map(([mode,label])=>
          `<button type="button" data-default-dex-mode="${mode}" aria-pressed="${settings.defaultDexMode===mode}">${label}</button>`).join('')}</div>
      </div>
      ${settings.defaultDexMode==='fixed'?`<button class="setting-link" type="button" data-pick-default-dex aria-haspopup="dialog"><span>指定宝可梦</span><span class="setting-link-value">${escape(data?.species[settings.defaultDexId]?name(data.species[settings.defaultDexId]):'未选择')}</span></button>`:''}
      <label class="setting-row"><span>统计显示门槛</span><span class="setting-value"><input id="min-usage" type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${settings.minUsage}"> %</span></label>
    </section>
    <section class="panel settings-panel"><h2>伤害计算器</h2>
      <label class="setting-row"><span>隐藏无直接伤害的招式结果</span><input id="hide-status-moves" type="checkbox" ${settings.hideStatusMoves?'checked':''}></label></section>
    <section class="panel settings-panel settings-speed-panel"><h2>速度线</h2>
      <label class="setting-row"><span>使用率排名上限</span><span class="setting-value"><input id="speed-top" type="number" min="1" max="2000" step="1" inputmode="numeric" value="${settings.speedTop}"> 名</span></label>
      ${Object.entries(statsSources).map(([key,label])=>
        `<label class="setting-row"><span>${label} 常用速度配置门槛</span><span class="setting-value"><input id="speed-min-${key}" data-speed-min="${key}" type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${settings.speedMinUsage[key]}"> %</span></label>`).join('')}
    </section>
    <section class="panel settings-panel"><h2>队伍与搜索</h2>
      <label class="setting-row"><span>打击补盲招式携带率门槛</span><span class="setting-value"><input id="patch-move-min-usage" type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${settings.patchMoveMinUsage}"> %</span></label>
      <label class="setting-row"><span>隐藏无能力点数配置的队伍</span><input id="hide-uninvested-teams" type="checkbox" ${settings.hideUninvestedTeams?'checked':''}></label></section>
    <section class="panel settings-panel settings-account-panel" data-showdown-panel hidden></section>
    <section class="panel settings-panel sync-panel"><div class="sync-panel-head"><h2>数据更新</h2><button data-sync="all" aria-haspopup="dialog">更新全部数据</button></div>
      <div id="sync-diagnostics"></div></section>
    <button class="panel setting-link settings-shortcut" type="button" data-check-update aria-haspopup="dialog" aria-controls="app-update-dialog">更新</button>
    <button class="panel setting-link settings-shortcut" type="button" data-open-help aria-haspopup="dialog" aria-controls="help-dialog">帮助</button>
    <button class="panel setting-link settings-shortcut" type="button" data-open-about aria-haspopup="dialog" aria-controls="about-dialog">关于</button>
  </div>`;
  renderShowdownAccount();
  if (showdownSession.state.status==='unknown' ||
      (showdownSession.state.status==='signed' && !showdownSession.state.name)) void showdownSession.check();
  renderSyncStatus();
}

const localDay = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const syncTime = stamp => {
  return stamp?syncStamp(stamp):'暂无';
};

function smogonUpdateLines(snapshot) {
  const groups=[
    ['冠军','formats','usage'],
    ['全国','nationalFormats','nationalUsage'],
  ];
  return groups.flatMap(([scope,formats,reports])=>['singles','doubles'].flatMap(mode=>{
    const slot=evaluateSmogonSlot(snapshot,formats,reports,mode);
    if (!slot) return [];
    const prefix=`${scope}${modes[mode]} · `;
    if (slot.status==='ok') return `${prefix}${slot.report.month}`;
    if (slot.status==='outdated') {
      return `${prefix}${slot.saved?.month || '旧规则'}（已过时）`;
    }
    return `${prefix}数据不可用`;
  }));
}

function syncSourceListHtml() {
  const {sources,completed,pending,issues,results}=syncState;
  return sources.map((key,i)=>{
    const state=issues[key] || (key===pending?'working':i<completed?'done':'waiting');
    const label={failed:'更新失败',partial:'有未更新数据',working:'更新中',done:'已完成',waiting:'等待更新'}[state];
    const detail=results[key]?.replace(/^更新失败 · /,'');
    return `<li data-update-source="${key}"><div><strong>${syncSources[key]}</strong>${detail?`<small>${escape(detail)}</small>`:''}</div><span data-state="${state}">${label}</span></li>`;
  }).join('');
}

function syncStatusSummaryText() {
  const {sources,running,pending,message,issues}=syncState;
  const issueCount=Object.keys(issues).length;
  return running?message || (pending?`正在更新 ${syncSources[pending]}…`:'正在准备更新…'):
    issueCount?Object.values(issues).filter(state=>state==='failed').length===sources.length?'数据更新失败。':'部分数据未能完整更新。':'数据更新完成。';
}

function renderDataAvailabilityDialog() {
  if (!dataAvailabilityDialog?.open) return;
  const {issues}=evaluateDataAvailability({snapshot:data,championCache,engine});
  const list=dataAvailabilityDialog.querySelector('[data-availability-items]');
  list.innerHTML=issues.length?issues.map(issue=>{
    const state=issue.kind==='outdated'?'partial':'failed';
    const label=issue.kind==='outdated'?'数据过时':'不可用';
    return `<li data-availability-issue="${escape(issue.id)}"><div><strong>${escape(syncSources[issue.source])} · ${escape(issue.label)}</strong><small>${escape(issue.detail)}</small></div><span data-state="${state}">${label}</span></li>`;
  }).join(''):'<li><div><strong>全部数据已就绪</strong><small>所有规则与统计数据均已恢复最新可用状态。</small></div><span data-state="done">正常</span></li>';
  const syncBox=dataAvailabilityDialog.querySelector('[data-availability-sync]');
  const showSync=availabilityDialogState.synced || syncState.running;
  syncBox.hidden=!showSync;
  if (showSync && syncState.sources.length) {
    const progress=syncBox.querySelector('progress');
    progress.max=syncState.sources.length;
    progress.value=syncState.completed;
    syncBox.querySelector('[data-availability-count]').textContent=`${syncState.completed} / ${syncState.sources.length}`;
    const summary=syncBox.querySelector('[data-availability-status]');
    const issueCount=Object.keys(syncState.issues).length;
    summary.textContent=syncStatusSummaryText();
    summary.classList.toggle('data-update-warning',!syncState.running && issueCount>0);
    syncBox.querySelector('[data-availability-sync-sources]').innerHTML=syncSourceListHtml();
  }
  const resyncBtn=dataAvailabilityDialog.querySelector('[data-availability-resync]');
  resyncBtn.disabled=syncState.running || !issues.length;
  resyncBtn.textContent=syncState.running?'同步中…':'重新同步';
}

function applyDismissedAvailability(checked) {
  const {issues}=evaluateDataAvailability({snapshot:data,championCache,engine});
  const currentIds=issues.map(issue=>issue.id);
  if (!currentIds.length) return;
  const set=new Set(settings.dismissedDataIssues);
  for (const id of currentIds) {
    if (checked) set.add(id);
    else set.delete(id);
  }
  settings.dismissedDataIssues=[...set];
  saveSettings();
}

function checkStartupDataAvailability() {
  if (!dataAvailabilityDialog) return;
  const {issues}=evaluateDataAvailability({snapshot:data,championCache,engine});
  if (!issues.length) {
    if (settings.dismissedDataIssues.length) {
      settings.dismissedDataIssues=[];
      saveSettings();
    }
    return;
  }
  const dismissed=new Set(settings.dismissedDataIssues);
  if (issues.every(issue=>dismissed.has(issue.id))) return;
  availabilityDialogState.synced=false;
  const checkbox=dataAvailabilityDialog.querySelector('#data-availability-dismiss');
  if (checkbox) checkbox.checked=false;
  dataAvailabilityDialog.showModal();
  renderDataAvailabilityDialog();
}

function renderDataUpdate() {
  reportProgress();
  if (!dataUpdateDialog.open) return;
  const {sources,completed,running,issues}=syncState;
  const progress=dataUpdateDialog.querySelector('progress');
  progress.max=sources.length;
  progress.value=completed;
  dataUpdateDialog.querySelector('[data-update-count]').textContent=completed+' / '+sources.length;
  const summary=dataUpdateDialog.querySelector('[data-data-update-status]');
  const issueCount=Object.keys(issues).length;
  summary.textContent=syncStatusSummaryText();
  summary.classList.toggle('data-update-warning',!running && issueCount>0);
  dataUpdateDialog.querySelector('.data-update-sources').innerHTML=syncSourceListHtml();
  dataUpdateDialog.querySelector('form button').textContent=running?'后台更新':'关闭';
}

const syncPolicyDialog=document.querySelector('#sync-policy-dialog');
function openSyncPolicy(key) {
  syncPolicyDialog.dataset.source=key;
  syncPolicyDialog.querySelector('#sync-policy-source').textContent=syncSources[key];
  syncPolicyDialog.querySelector('.option-row').innerHTML=Object.entries(syncPolicies).map(([value,label])=>
    `<button type="button" data-policy="${value}" aria-pressed="${settings.syncPolicies[key]===value}">${label}</button>`).join('');
  syncPolicyDialog.showModal();
}

function renderSyncStatus() {
  renderDataUpdate();
  renderDataAvailabilityDialog();
  const availability=evaluateDataAvailability({snapshot:data,championCache,engine});
  const championUpdate=Math.max(...Object.values(championCache).map(cache=>cache.ranking?.updated || 0));
  const lastUpdate=Math.max(championUpdate,...Object.values(settings.syncTimes));
  if (syncSummary) syncSummary.textContent=syncState.running?'同步中…':Object.keys(syncState.issues).length?(lastUpdate?'同步有异常 · 本地数据':'同步失败'):lastUpdate?`同步 ${syncTime(lastUpdate).slice(5)}`:'暂无同步数据';
  const diagnostics=document.querySelector('#sync-diagnostics');
  if (!diagnostics) return;
  const focused=document.activeElement?.dataset;
  document.querySelector('[data-sync="all"]').disabled=syncState.running;
  const championStatus=mode=>{
    const check=evaluateChampionMode(data,championCache,mode);
    if (check.status==='unavailable') return '数据不可用';
    if (check.status==='outdated') return '数据过时';
    const {ranking,details}=championCache[mode];
    const date=ranking.generatedAt || ranking.updated;
    const ids=data?championPresetIds(data,mode,ranking):new Set();
    const count=[...ids].filter(id=>sameChampionReport(details[id],ranking)).length;
    return `${localDay(new Date(date))} · ${count}/${ids.size}`;
  };
  const statusLines={
    showdown:[data?.commit?.slice(0,7) || '数据不可用',...Object.entries(data?.formats || {}).map(([mode,format])=>
      `${modes[mode]} ${format.name}${format.ladder===false?' · 天梯未开放':''}`)],
    smogon:smogonUpdateLines(data),
    champions:[`单打 ${championStatus('singles')}`,`双打 ${championStatus('doubles')}`],
    pokeapi:[data?.sources?.pokeapi?.ready?data.sources.pokeapi.revision?.slice(0,7):'数据不可用'].filter(Boolean),
    engine:[engine?.api?`v${engine.version}`:'数据不可用'],
  };
  diagnostics.innerHTML=Object.entries(syncSources).map(([key,label])=>{
    const sourceState=availability.bySource[key]?.status || 'ok';
    const stateBadge=sourceState==='outdated'?badge('数据过时','非当前最新规则的数据','warn'):
      sourceState==='unavailable'?badge('不可用','无法获取或解析数据','warn'):'';
    const updated=Math.max(settings.syncTimes[key] || 0,key==='champions'?championUpdate:0);
    const lines=[...statusLines[key]];
    if (syncState.results[key]) lines.push(syncState.results[key]);
    const policy=syncPolicies[settings.syncPolicies[key]];
    return `<div class="sync-source">
      <div><span class="sync-source-title"><strong>${label}</strong>${stateBadge}</span>${lines.map(line=>`<small>${escape(line)}</small>`).join('')}</div>
      <div class="sync-times"><span>更新时间 <time>${syncStamp(updated)}</time></span><span>最后检查 <time>${syncStamp(settings.syncChecks[key])}</time></span></div>
      <div class="sync-source-actions">
        <span>自动更新</span>
        <button type="button" data-auto-sync="${key}" aria-haspopup="dialog" aria-controls="sync-policy-dialog" aria-label="${label} 自动更新，${policy}">${policy}</button>
        <button type="button" data-sync="${key}" aria-haspopup="dialog" aria-label="更新 ${label}" ${syncState.running?'disabled':''}>${syncState.pending===key?'更新中':'更新'}</button>
      </div></div>`;
  }).join('');
  if (focused?.sync && !syncState.running) diagnostics.querySelector(`[data-sync="${focused.sync}"]`)?.focus({preventScroll:true});
  if (focused?.autoSync) diagnostics.querySelector(`[data-auto-sync="${focused.autoSync}"]`)?.focus({preventScroll:true});
}

function saveSettings() {
  try {localStorage.setItem('vgc-settings',JSON.stringify(settings));} catch { /* Settings still apply in this session. */ }
}

function applySettings() {
  applyAppearance();
  saveSettings();
  document.querySelectorAll('[data-national]').forEach(input=>{input.checked=settings.showNational;});
  const dexToggle=document.querySelector('[data-dex-national]');
  if (dexToggle) {
    dexToggle.textContent=calcChoices.scope[dexScope()];
    dexToggle.setAttribute('aria-label',scopeToggleLabel(dexScope()));
    renderDexSearch();
    paintResourceList();
  }
  if (dexResourceDetail.open && activeOwnerContext) {
    const {table,resource,kind}=activeOwnerContext;
    const catalog=resourceCatalog(data,dexScope());
    activeOwnerContext.catalog=catalog;
    const section=dexResourceDetail.querySelector('.resource-owners');
    if (section) section.outerHTML=resourceOwners(catalog,table,resource,kind);
  }
  if (picker.open) pickerList(pickerSearch.value);
}

function applyAppearance() {
  const root=document.documentElement;
  root.dataset.theme=settings.theme;
  root.dataset.colorMode=settings.nightMode?'dark':'light';
  const canvas=getComputedStyle(root).getPropertyValue('--canvas').trim();
  if (canvas) document.querySelector('meta[name="theme-color"]').content=canvas;
}

function pokemon(i) {
  const side = state.sides[i];
  const entry = activeForm(side);
  const dex = calcDex(entry);
  const ability=generation.abilities.get(side.ability)?.name;
  const max=dynamaxMode(side,entry);
  const args = {overrides:{name:entry.name, types:entry.types, baseStats:entry.baseStats, weightkg:entry.weightkg,
    abilities:{0:dex.abilities[entry.abilities[0]]?.name}, baseSpecies:data.species[entry.base]?.name},
    nature:side.nature, gender:pokemonGender(entry,side.gender), ability, ...pokemonAbilityState(side),
    item:calcItem(side.item)?.name, points:side.points,
    isDynamaxed:max || undefined,
    teraType:activeTeraType(side,entry), boosts:Object.fromEntries(axes.slice(1).map(axis=>[axis,battleStage(side,axis)])), status:statusValue(side),
    ...counterValues(side,'Pokemon')};
  const full = createCalculatorPokemon(engine.api, generation, entry.name, args);
  return createCalculatorPokemon(engine.api, generation, entry.name, {...args, curHP:Math.max(1, Math.round(full.maxHP(true) * side.hp / 100))});
}

const investment=side=>side.points;
const calculatorInvestmentLimits=()=>investmentLimits(data,'champions');
const maxPoint = () => calculatorInvestmentLimits().perStat;
const pointBudget = () => calculatorInvestmentLimits().total;
function clampInvestment(points) {
  const limits=calculatorInvestmentLimits();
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

function resetAbilityState(side) {
  for (const key of Object.keys(abilityControls)) delete side[key];
}

function pokemonAbilityState(side) {
  const result = {};
  if (abilityControls.abilityOn.has(side.ability)) result.abilityOn=Boolean(side.abilityOn);
  for (const key of ['alliesFainted','boostedStat']) {
    const options=engineOptions(key);
    if (options.length && abilityControls[key].has(side.ability)) {
      result[key]=options.some(option=>option.value===side[key])?side[key]:options[0].value;
    }
  }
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

function activeCounters(side,kind) {
  const controls=engine.controls[generation.num];
  return Object.entries(engine.counters?.[generation.num]?.[kind] || {}).filter(([key,spec])=>
    controls.inputs[kind]?.[key]?.kind==='number' && spec.values.length &&
    (kind==='Pokemon'?spec.status===statusValue(side):controls.moveCounterItems[key]?.includes(calcItem(side.item)?.name)));
}

function counterValues(side,kind,moveId) {
  const values=kind==='Move'?side.moveCounters?.[moveId]:side;
  return Object.fromEntries(activeCounters(side,kind).map(([key,{values:options}])=>
    [key,options.includes(values?.[key])?values[key]:options[0]]));
}

function megaFormId(side) {
  if (!championItem(side.item)) return undefined;
  const entry = data.species[side.id];
  return ordered.find(([,p]) => p.mega && p.base === entry.base && p.requiredItems.includes(side.item) && p.champions)?.[0];
}

function activeForm(side) { return calcEntry(side.id); }

const battleFormScope = id => isChampionCalculator() && data.species[id]?.champions?'champions':'national';

function battleFormOrigin(side) {
  const origin=side.formOrigin;
  if (!origin || !allowedCalcForm(data.species[origin.id])) return;
  const forms=data.battleForms?.[battleFormScope(origin.id)];
  if (forms?.[side.id]?.includes(origin.id)) return origin;
}

const moveSetSpecies = side => battleFormOrigin(side)?.id || side.id;

function resultFormSwitch(side) {
  const origin=battleFormOrigin(side);
  const scope=battleFormScope(origin?.id || side.id);
  return battleFormSwitchTarget({
    forms:data.battleForms?.[scope],
    requirements:data.battleFormRequirements?.[scope],
    species:data.species,
    current:side,
    origin,
    available:id=>allowedCalcForm(data.species[id]),
    itemAvailable:id=>Boolean(calcItem(id)),
  });
}

function switchResultForm(i, id) {
  const side=state.sides[i];
  const origin=battleFormOrigin(side);
  const scope=battleFormScope(origin?.id || side.id);
  const target=calcEntry(id);
  const known=knownSpeciesOptions(id,'abilities',target);
  const available=availablePokemonAbilities(id,target);
  const previousAbility=(origin?.id===id && origin.ability) || side.ability;
  const next=switchBattleFormState({
    forms:data.battleForms?.[scope],
    current:side,
    origin,
    targetId:id,
    abilitiesFor:()=>[...(known.includes(previousAbility)?[previousAbility]:[]),...(available.length?available:target.abilities)],
  });
  side.id=next.id;
  if (next.formOrigin) side.formOrigin=next.formOrigin;
  else delete side.formOrigin;
  side.ability=next.ability;
  renderCalc();
  app.querySelector(`[data-switch-result-form="${i}"]`)?.focus({preventScroll:true});
}

function championItem(id) {
  const item = data.champions.items[id];
  return item?.available && generation.items.get(id) ? item : undefined;
}

function calcItem(id) {
  const localized=resourceCatalog(data,state.scope).items[id] || data.national.items[id];
  if (teamMemberEditor) return localized;
  const item=generation.items.get(id);
  return item?{...localized,...item}:undefined;
}

function itemAvailableInScope(id) {
  return (state.scope==='national' || data.champions.items[id]?.available) && Boolean(calcItem(id));
}

function availablePokemonAbilities(id,entry=calcEntry(id)) {
  return speciesOptions(id,'abilities',entry).filter(value=>teamMemberEditor || generation.abilities.get(value));
}

const maxNames={max:'极巨化',gmax:'超极巨化'};
const canUseMax=entry=>!isChampionCalculator() && !entry.mega && !showdownOptions()?.cannotDynamax?.includes(statsId(entry.name));

function gigantamaxMove(entry) {
  const name=generation.species.get(statsId(entry.name))?.canGigantamax;
  return name && generation.moves.get(statsId(name))?name:undefined;
}

function configuredMax(side,entry) {
  if (!canUseMax(entry)) return '';
  return side.maxMode==='gmax' && gigantamaxMove(entry)?'gmax':'max';
}

function dynamaxMode(side,entry) {
  if (!side.maxOn || side.zOn || side.teraOn) return false;
  const mode=configuredMax(side,entry);
  return mode==='gmax'?'gmax':mode==='max';
}

function configuredTeraType(side,entry) {
  if (isChampionCalculator()) return '';
  const type=showdownOptions()?.teraTypes?.[statsId(entry.name)] || side.teraType;
  return type && type!=='???' && generation.types.get(statsId(type))?type:'';
}

function activeTeraType(side,entry) {
  return side.teraOn?configuredTeraType(side,entry) || undefined:undefined;
}

function configuredMove(side,entry,slot) {
  const id=side.moves[slot];
  const base=generation.moves.get(id);
  const local=calcMoveData(calcEntry(moveSetSpecies(side)),id);
  if (!base) return local?{summary:local,unsupported:true}:{};
  const useMax=dynamaxMode(side,entry);
  const item=calcItem(side.item)?.name;
  const ability=generation.abilities.get(side.ability)?.name;
  const range=moveHitRange(base);
  const hits=range?moveHitCount(side,id,range):undefined;
  const args={item,ability,isCrit:state.critical,hits,isStellarFirstUse:activeTeraType(side,entry)==='Stellar',...counterValues(side,'Move',id)};
  const make=conversion=>new engine.api.Move(generation,base.name,{...args,...conversion});
  let active,z;
  if (useMax && base.maxMove) {
    try {active=make({useMax,overrideMove:useMax==='gmax'?gigantamaxMove(entry):undefined});}
    catch { /* A release may be missing the converted move. */ }
  }
  const crystal=!isChampionCalculator() && data.legacyMechanics?.crystals?.[side.item];
  if (item && base.zMove?.basePower && crystal &&
    (crystal.type===base.type || crystal.from===base.name && (!crystal.users?.length || crystal.users.includes(entry.name)))) {
    try {
      const converted=make({useZ:true});
      if (converted.name!==base.name && (typeof crystal.move!=='string' || crystal.move===converted.name)) z=converted;
    } catch { /* A release may be missing the converted move. */ }
  }
  active ||= (side.zOn && !side.teraOn?z:undefined) || make({});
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
  const tera=configuredTeraType(side,entry);
  if (tera) controls.push(pill('tera',`太晶 · ${typeNames[tera] || tera}`,side.teraOn));
  const max=configuredMax(side,entry);
  if (max) controls.push(pill('max',maxNames[max],dynamaxMode(side,entry)));
  if (moves.some(move=>move.z)) controls.push(pill('z','Z 招式',side.zOn && !side.teraOn));
  controls.push(abilityInputs(side,i));
  for (const [key] of activeCounters(side,'Pokemon')) controls.push(calcChoiceButton('counter',key,{i,compact:true}));
  moves.forEach((move,slot)=>{
    if (move.hits) controls.push(calcChoiceButton('hits','hits',{i,slot,compact:true}));
  });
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

const priorityLabel = value => Number.isFinite(value)?(value>0?`+${value}`:String(value).replace('-','−')):'—';

function moveSummary(move,showStats=true,rate,version,showPriority=false) {
  if (!move) return '<span class="move-title"><span class="move-type"></span><strong>选择招式</strong></span>';
  const accuracy=showStats && Number.isFinite(move.accuracy)?`${move.accuracy}%`:'—';
  const metric=(key,label,value)=>`<span class="move-metric move-${key}"><small>${label}</small><b>${escape(value)}</b></span>`;
  const priority=showPriority?metric('priority','先制',showStats?priorityLabel(move.priority):'—'):'';
  return `<span class="move-title${showPriority?' with-priority':''}${isRate(rate)?' with-rate':''}${version?' with-version':''}"><span class="move-type">${types({types:[move.type || '未知']})}</span>${scrollText(term(move),'move-name','strong')}${priority}${metric('category','类别',showStats?categories[move.category] || '—':'—')}${metric('power','威力',showStats?move.basePower || '—':'—')}${metric('accuracy','命中',accuracy)}${version?sourceBadge(version):isRate(rate)?metric('rate','使用率',rateLabel(rate)):''}</span>`;
}

function moveButton(side,slot,move,unsupported=false) {
  return `<button class="effect-option move-button" data-calc-move="${slot}" data-side="${side}" aria-haspopup="dialog" aria-label="更换${side?'对手':'我方'}招式 ${slot+1}${move?` · ${escape(term(move))}`:''}">${moveSummary(move,true,undefined,unsupported?'unsupported':undefined)}</button>`;
}

const stageLabel = value => value>0?`+${value}`:String(value).replace('-','−');

function calculationResourceScope(table,id) {
  return id && !teamMemberEditor && !generation[table].get(id)?'unsupported':resourceScope(table,id);
}

function configurationEffectBadge(table,id) {
  const scope=calculationResourceScope(table,id);
  return scope==='unsupported'?badge('无效',`当前 ${isChampionCalculator()?'冠军':'Gen'+generation.num} 引擎无法计算此${table==='items'?'道具':'特性'}`,'warn'):sourceBadge(scope);
}

function configurationAbility(entry,id) {
  return calcDex(entry).abilities[id] || data.national.abilities[id] || data.champions.abilities[id] ||
    (teamMemberEditor?undefined:generation.abilities.get(id));
}

function selectedEffect(side,key) {
  const entry = activeForm(side);
  if (key==='ability') return term(configurationAbility(entry,side.ability),side.ability || '无特性');
  if (key==='item') return side.item ? term(calcItem(side.item) || data.champions.items[side.item] || data.national.items[side.item],side.item) : '无道具';
  if (key==='nature') return natureName(side.nature);
  const value=statusValue(side);
  return conditions[value]?.name || statusChoices().find(row=>row.value===value)?.label || value;
}

function effectOptions(side,key) {
  const stats=calcStats(side);
  if (key==='condition') return statusChoices().map(({value,label})=>({value,label:conditions[value]?.name || label}));
  if (key==='nature') {
    const natureOrder=(row,key)=>row.plus && row.minus && row.plus!==row.minus?axes.indexOf(row[key]):axes.length;
    return Object.values(data.natures).sort((a,b)=>natureOrder(a,'plus')-natureOrder(b,'plus') || natureOrder(a,'minus')-natureOrder(b,'minus') || term(a).localeCompare(term(b),'zh-CN'))
      .map(row=>({value:row.name,label:term(row),nature:row,rate:stats?.natureRates?.[row.name]}));
  }
  if (key==='ability') {
    const entry=activeForm(side);
    const values=speciesOptions(side.id,'abilities',entry);
    if (!teamMemberEditor) {
      for (const id of knownSpeciesOptions(side.id,'abilities',entry)) {
        if (!values.includes(id) && !generation.abilities.get(id)) values.push(id);
      }
      if (side.ability && !values.includes(side.ability)) values.push(side.ability);
    }
    return values.map(value=>{
      const row=configurationAbility(entry,value);
      return {value,label:term(row,value),englishName:row?.name,info:description(row),
        disabled:calculationResourceScope('abilities',value)==='unsupported',rate:stats?.abilityRates?.[value]};
    }).sort((a,b)=>Number(a.disabled)-Number(b.disabled) || (b.rate ?? -1)-(a.rate ?? -1));
  }
  const entry=activeForm(side);
  const requiresItem=entry.requiredItems.length>0;
  const champions=resourceCatalog(data,'champions').items;
  const items=state.scope==='national'
    ? {...Object.fromEntries(teamMemberEditor?[]:[...generation.items].map(item=>[item.id,item])),
      ...resourceCatalog(data,'national').items,...champions}
    : champions;
  const ids=requiresItem?entry.requiredItems.filter(id=>!teamMemberEditor || Object.hasOwn(items,id)):Object.keys(items);
  if (!teamMemberEditor && side.item && !ids.includes(side.item)) ids.push(side.item);
  const rows=ids.map(value=>{
    const row=items[value] || data.champions.items[value] || data.national.items[value] || generation.items.get(value);
    return {value,label:term(row,value),englishName:row?.name,info:description(row),
      disabled:calculationResourceScope('items',value)==='unsupported' || requiresItem && !entry.requiredItems.includes(value),
      rate:stats?.itemRates?.[value]};
  });
  if (!requiresItem) rows.push({value:'',label:'无道具',rate:stats?.itemRates?.['']});
  const order=option=>nonzeroRate(option.rate)?option.rate:-1;
  rows.sort((a,b)=>Number(Boolean(a.disabled))-Number(Boolean(b.disabled)) || order(b)-order(a) || Number(b.value==='')-Number(a.value==='') || a.label.localeCompare(b.label,'zh-CN'));
  return rows;
}

function renderMoveChoices(i,slot) {
  const side=state.sides[i];
  const entry=calcEntry(moveSetSpecies(side));
  const moves=commonMoves(side,true);
  const query=fold(effectSearch.value);
  const filtered=moves.map(id=>[id,calcMoveData(entry,id)]).filter(([,move])=>move && (!query || fold(`${term(move)} ${move.name}`).includes(query)));
  const rows=sortMoveEntries(filtered,moveSort['effect-choices'],moveSortOptions(true));
  effectChoices.innerHTML=rows.length?rows.map(([id,move])=>{
    const scope=calculationResourceScope('moves',id);
    return `<button class="effect-option move-option" data-move-choice="${escape(id)}" aria-pressed="${side.moves[slot]===id}" ${scope==='unsupported'?'disabled':''}>${moveSummary(move,true,undefined,scope)}${effectDetail(description(move))}</button>`;
  }).join(''):'<p class="effect-empty">没有符合条件的招式。</p>';
  mountList(effectChoices,{scroller:effectChoices});
}

function renderBoostChoices(i,axis) {
  const current=battleStage(state.sides[i],axis);
  const stages=engine.controls[generation.num].boostStages;
  const choices=group=>`<div class="stage-track">${group.map(value=>`<button data-stage-choice="${value}" aria-pressed="${value===current}" data-direction="${Math.sign(value)}">${stageLabel(value)}</button>`).join('')}</div>`;
  effectChoices.innerHTML=`<div class="stage-axis" role="group" aria-label="能力等级">${choices(stages.filter(value=>value<0).reverse())}${choices(stages.filter(value=>value>0))}</div>`;
}

function battleStage(side,axis) {
  const value=side.boosts?.[axis];
  return engine.controls[generation.num].boostStages.includes(value)?value:0;
}

function moveHitRange(move) {
  return Array.isArray(move?.multihit)?move.multihit:move?.multiaccuracy && move.multihit?[1,move.multihit]:null;
}

function moveHitCount(side,id,[min,max]) {
  const chosen=side.moveCounters?.[id]?.hits;
  return Number.isInteger(chosen) && chosen>=min && chosen<=max?chosen:max;
}

function calcChoice(group,key,i,slot) {
  const side=state.sides[i];
  if (group==='dex-stats' || group==='board-stats') {
    if (key==='scope') return {label:calcChoiceLabels.scope,value:state.board.scope,choices:Object.entries(calcChoices.scope),
      disabled:!boardAvailable(otherDexScope(state.board.scope)),apply:value=>{state.board.scope=value;}};
    const isDex=group==='dex-stats';
    const context=isDex?state.dexContext:state.board;
    const valid=(source,mode)=>isDex?hasDexSpeciesStats(state.dexId,source,mode):isBoardSourceAvailable(source,mode);
    if (key==='mode') {
      const otherMode=context.mode==='doubles'?'singles':'doubles';
      const otherAvailable=['champions','showdown'].some(source=>valid(source,otherMode));
      return {label:calcChoiceLabels.mode,value:context.mode,choices:Object.entries(modes),disabled:!otherAvailable,apply:value=>{
        context.mode=value;
        if (!valid(context.source,value)) {
          const fallback=['champions','showdown'].find(source=>valid(source,value));
          if (fallback) context.source=fallback;
        }
      }};
    }
    const otherSource=context.source==='champions'?'showdown':'champions';
    return {label:calcChoiceLabels.preferredStats,value:context.source,choices:Object.entries(statsSources),
      disabled:!valid(otherSource,context.mode),apply:value=>{if (valid(value,context.mode)) context.source=value;}};
  }
  if (group==='config') {
    if (key==='preferredStats') {
      const available=availableCalcStatSources();
      return {label:calcChoiceLabels.preferredStats,value:effectivePreferredStats(),
        choices:available.map(source=>[source,statsSources[source]]),disabled:available.length<=1,
        apply:value=>{if (available.includes(value)) state.preferredStats=value;}};
    }
    return {label:calcChoiceLabels[key],value:state[key],choices:Object.entries(calcChoices[key]),
      disabled:key==='scope' && Boolean(loadedScope('calc')),apply:value=>{
        if (key==='scope') return setCalcScope(value);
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
    return {label,value:choices.some(([value])=>value===values[key])?values[key]:choices[0][0],
      choices,disabled:!spec || disabledEnvironment.has(key),apply:value=>{values[key]=value;}};
  }
  if (group==='ability') {
    const count=key==='alliesFainted';
    const choices=engineOptions(key).map(({value})=>[value,count?value:
      value==='auto'?'自动':value===''?'未触发':labels[axes.indexOf(value)] || value]);
    return {label:count?'已倒下队友':'特性强化能力',value:pokemonAbilityState(side)[key],
      choices,apply:value=>{side[key]=value;}};
  }
  if (group==='counter') {
    const kind=slot===undefined?'Pokemon':'Move';
    const spec=activeCounters(side,kind).find(([id])=>id===key)?.[1];
    const moveId=side.moves[slot];
    const label=({toxicCounter:'剧毒计数',timesUsedWithMetronome:'节拍器次数'})[key] ||
      key.replace(/([a-z])([A-Z])/g,'$1 $2');
    return {label,value:counterValues(side,kind,moveId)[key],choices:(spec?.values || []).map(n=>[n,n]),
      disabled:!spec,apply:value=>{
        const counters=kind==='Pokemon'?side:((side.moveCounters ||= {})[moveId] ||= {});
        counters[key]=value;
      }};
  }
  if (group==='hits') {
    const id=side.moves[slot];
    const move=configuredMove(side,activeForm(side),slot);
    const range=move.hits;
    const counts=range?Array.from({length:range[1]-range[0]+1},(_,j)=>range[0]+j):[];
    const moveName=term(move.summary);
    return {label:`${moveName}的连击次数`,moveName,value:range?moveHitCount(side,id,range):undefined,choices:counts.map(count=>[count,count]),
      disabled:!counts.length,apply:value=>{((side.moveCounters ||= {})[id] ||= {}).hits=value;}};
  }
  const entry=activeForm(side);
  if (key==='teraType') {
    const required=showdownOptions()?.teraTypes?.[statsId(entry.name)];
    const choices=[...generation.types].filter(type=>type.name!=='???' && (!required || required===type.name))
      .map(type=>[type.name,typeNames[type.name] || type.name,undefined,type.name]);
    return {label:'太晶属性',value:configuredTeraType(side,entry),
      choices:required && choices.length?choices:[['','不可用'],...choices],disabled:Boolean(required),
      apply:value=>{side.teraType=value;if (!value) side.teraOn=false;}};
  }
  const gmax=gigantamaxMove(entry);
  const dataRow=gmax && data.national.moves[statsId(gmax)];
  return {label:'极巨化',value:configuredMax(side,entry),
    choices:[['max',maxNames.max],...(gmax?[['gmax',maxNames.gmax,dataRow?description(dataRow):undefined]]:[])],
    disabled:!gmax,apply:value=>{side.maxMode=value;}};
}

function filterButton(label,value,attributes,disabled) {
  return `<button type="button" ${attributes} ${disabled?'disabled':''}>
    ${scrollText(label,'filter-label')}${scrollText(value,'filter-value','strong')}
  </button>`;
}

function battleFilterButton(group,key) {
  const choice=calcChoice(group,key);
  const value=choice.choices.find(([id])=>id===choice.value)?.[1] || '无可用数据';
  return filterButton(choice.label,value,`data-choice-group="${group}" data-choice-key="${key}" data-cycle-choice`,choice.disabled);
}

function battleFilterBar(group) {
  const board=group==='board-stats';
  const keys=['scope','mode',board?'source':'preferredStats'];
  return `<div class="panel filter-bar ${board?'usage-filters':'calc-settings'}" role="group" aria-label="${board?'使用率榜':'伤害计算'}筛选">
    ${keys.map(key=>battleFilterButton(group,key)).join('')}
  </div>`;
}

function calcChoiceButton(group,key,{i,slot,compact=false}={}) {
  const choice=calcChoice(group,key,i,slot);
  const selected=choice.choices.find(([value])=>value===choice.value) || choice.choices[0];
  const [,value,,type]=selected;
  const numberBox=key==='spikes' || key==='hits' || key==='alliesFainted' || group==='counter';
  const fieldBox=numberBox || key==='isSwitching';
  const box=fieldBox?`<strong class="field-choice-value">${escape(numberBox?(choice.value ?? 0):value)}</strong>`:'';
  const content=group==='hits'?`<span>${escape(choice.moveName)}</span>${box}<span>连击</span>`:
    fieldBox?`${box}<span>${escape(choice.label)}</span>`:
    `<small>${escape(choice.label)}</small><strong${type?' class="tokens"':''}>${type?types({types:[type]},key==='teraType'):''}${escape(value)}</strong>`;
  return `<button type="button" class="calc-choice${compact?' compact-choice':''}${fieldBox?' field-choice':''}" data-choice-group="${group}" data-choice-key="${key}" ${i===undefined?'':`data-side="${i}"`} ${slot===undefined?'':`data-slot="${slot}"`} aria-haspopup="dialog" ${choice.disabled?'disabled':''}${fieldBox?` aria-label="${escape(choice.label)} ${escape(value)}"`:''}>${content}</button>`;
}

function renderEffectChoices() {
  const {i,key,slot,axis}=effectTarget;
  if (effectTarget.group) {
    const choice=calcChoice(effectTarget.group,key,i,slot);
    effectChoices.innerHTML=choice.choices.map(([value,label,info,type])=>
      `<button class="effect-option" data-calc-choice="${escape(value)}" aria-pressed="${value===choice.value}" ${choice.disabled?'disabled':''}><span class="effect-name">${type?types({types:[type]},key==='teraType'):''}${scrollText(label,'','strong')}</span>${effectDetail(info)}</button>`).join('');
    return;
  }
  if (key==='move') {renderMoveChoices(i,slot);return;}
  if (key==='boost') {renderBoostChoices(i,axis);return;}
  if (environments[key]) {
    const selected=resolvedEnvironment(key);
    effectChoices.innerHTML=['',...environmentValues(key,generation.num,state.mode).filter(Boolean)].map(value=>{
      const row=environments[key][value];
      return `<button class="effect-option" data-env-choice="${escape(value)}" aria-pressed="${selected===value}">${scrollText(row?.name || value,'','strong')}${row?.desc?effectDetail({text:row.desc}):''}</button>`;
    }).join('');
    return;
  }
  if (fieldGroupOrder.includes(key)) {
    effectChoices.innerHTML=fieldGroupKeys(key).map(value=>{
      const disabled=fieldUnavailable(value);
      const info=description(environmentEntry(value));
      return `<button class="effect-option" data-env-effect="${value}" aria-pressed="${!disabled && Boolean(state.field[value])}" ${disabled?`disabled title="${escape(disabled)}"`:''}>${scrollText(fieldEffectName(value),'','strong')}${effectDetail(info)}</button>`;
    }).join('');
    return;
  }
  const side=state.sides[i];
  const picked=side[key];
  const table=key==='item'?'items':key==='ability'?'abilities':null;
  const query=fold(effectSearch.value);
  const options=effectOptions(side,key).filter(row=>!query || fold(`${row.label} ${row.englishName || ''}`).includes(query));
  effectChoices.innerHTML=options.map(({value,label,info,nature,disabled,rate})=>{
    const detail=nature?`<span class="nature-mod">${natureModifiers(nature,true)}</span>`:effectDetail(info);
    const version=table?`<span class="pokemon-option-version">${configurationEffectBadge(table,value)}</span>`:'';
    return `<button class="effect-option${nature?' nature-option':''}" data-effect-choice="${escape(value)}" aria-pressed="${value===picked}" ${disabled?'disabled':''}><span class="effect-name">${scrollText(label,'','strong')}${showRate(rate,Boolean(table))}${version}</span>${detail}</button>`;
  }).join('') || '<p class="effect-empty">没有匹配的选项。</p>';
  mountList(effectChoices,{scroller:effectChoices});
}

function dexResourceLink(kind,id,label) {
  return `<button type="button" class="dex-resource-link" data-dex-${kind}="${escape(id)}" aria-haspopup="dialog">${scrollText(label)}</button>`;
}

let activeOwnerContext=null;
let ownerFilter='';
const ownerSort={key:'',order:0};
const ownerStatButtons=[
  ['bst','总和',-1],['hp','HP',-1],['atk','攻击',-1],['def','防御',-1],
  ['spa','特攻',-1],['spd','特防',-1],['spe','速度',-1],
];

function openDexResource(kind,id) {
  const {label,table}=resourceKinds[kind];
  const fromCatalog=state.page==='dex' && resourceState.kind!=='pokemon';
  const entry=data.species[state.dexId];
  const national=kind==='move' && !state.dexStats && state.dexNationalMoves;
  const dex=fromCatalog?resourceCatalog(data,dexScope()):national?data.national:dexFor(entry);
  const row=kind==='item' && !id?{zh:'无道具'}:
    dex[table][id] || (!fromCatalog && kind!=='move'?data.national[table][id]:undefined);
  ownerSort.key='';
  ownerSort.order=0;
  ownerFilter='';
  activeOwnerContext=fromCatalog && (kind==='move' || kind==='ability')?{catalog:dex,table,resource:id,kind}:null;
  const title=`${label}详情`;
  const content=kind==='move' && row?moveSummary(row,true,undefined,undefined,true):scrollText(term(row,title),'','strong');
  const details=activeOwnerContext?resourceOwners(dex,table,id,kind):
    !fromCatalog && kind==='move'?moveLearningSources(entry,id,national):'';
  document.querySelector('#dex-resource-content').innerHTML=`<div class="resource-detail-heading">${content}${sourceBadge(resourceScope(table,id))}</div>${effectDetail(description(row))}${details}`;
  dexResourceDetail.setAttribute('aria-label',title);
  dexResourceDetail.showModal();
}

function ownerSortButton(key,label,def) {
  const dir=ownerSort.key===key?ownerSort.order:0;
  return `<button type="button" data-owner-sort="${key}" data-default-order="${def}" data-order="${dir}" aria-pressed="${Boolean(dir)}" aria-controls="owner-results" title="${label}排序">${label}</button>`;
}

function filteredResourceOwners(catalog,table,resource) {
  const rawOwners=new Set(catalog.owners[table].get(resource));
  if (!rawOwners.size) return [];
  const scope=dexScope();
  const forms=mergedBattleForms(data);
  return ordered.filter(([id,entry])=>{
    if (!rawOwners.has(id)) return false;
    if (settings.hideDuplicateSpecies) {
      const rep=deduplicateId(id,scope);
      if (rep!==id && rawOwners.has(rep)) return false;
    }
    if (settings.hideBattleForms && isBattleOnlyForm(data,id,entry)) {
      const key=statsId(entry.name || id);
      if ((forms[key] || []).some(origin=>rawOwners.has(origin))) return false;
    }
    return true;
  });
}

function resourceOwnerRows(catalog,table,resource) {
  const baseList=filteredResourceOwners(catalog,table,resource);
  const champions=resourceCatalog(data,'champions');
  const championOwners=new Set(champions[table][resource] && champions.owners[table].get(resource));
  const q=fold(ownerFilter);
  const filtered=baseList.filter(([,entry])=>{
    if (!q) return true;
    const number=/^#?\d+$/.test(q) && Number(q.replace('#',''))===entry.num;
    return number || fold(`${name(entry)} ${entry.name}`).includes(q);
  });
  const entries=sortOwnerSpecies(filtered,ownerSort,{
    championIds:championOwners,
    typeLabel:type=>typeNames[type] || type,
    totalStats:total,
  });
  if (!entries.length) return '<p>没有匹配的宝可梦。</p>';
  const showStat=ownerSort.order && (ownerSort.key==='bst' || axes.includes(ownerSort.key));
  return entries.map(([id,entry])=>speciesRow(id,entry,{pickAttribute:'data-resource-species',
    label:sourceBadge(championOwners.has(id)?'champions':'national',entry),
    statValue:showStat?(ownerSort.key==='bst'?total(entry.baseStats):entry.baseStats[ownerSort.key]):undefined})).join('');
}

function resourceOwners(catalog,table,resource,kind) {
  const count=filteredResourceOwners(catalog,table,resource).length;
  const title=kind==='move'?'可学习的宝可梦':'拥有该特性的宝可梦';
  if (!count) return `<section class="resource-owners"><h3>${title}</h3><p>当前范围暂无对应宝可梦</p></section>`;
  const statBar=`<div class="owner-stat-sort" role="group" aria-label="按种族值排序">${ownerStatButtons.map(([key,label,def])=>ownerSortButton(key,label,def)).join('')}</div>`;
  const header=`<div class="picker-row owner-list-header">${ownerSortButton('num','编号',1)}<input id="owner-filter" type="search" aria-label="搜索宝可梦" placeholder="搜索宝可梦" value="${escape(ownerFilter)}">${ownerSortButton('type','属性',-1)}${ownerSortButton('version','版本',-1)}</div>`;
  return `<section class="resource-owners"><h3>${title} <small>${count}</small></h3><div class="owner-table"><div class="owner-controls">${statBar}${header}</div><div class="species-results" id="owner-results">${resourceOwnerRows(catalog,table,resource)}</div></div></section>`;
}

function openEffectPicker(target,title) {
  effectTarget=target;
  const item=!target.group && target.key==='item';
  const isMove=!target.group && target.key==='move';
  const search=item || isMove;
  const moveSortBar=document.querySelector('#effect-move-sort');
  if (isMove) {
    moveSort['effect-choices']={key:'',order:0};
    moveSortBar.innerHTML=moveListHeader('effect-choices','<span class="resource-move-name">招式</span>');
    moveSortBar.hidden=false;
  } else {
    moveSortBar.hidden=true;
    moveSortBar.replaceChildren();
  }
  effectPicker.classList.toggle('has-move-sort',isMove);
  document.querySelector('#effect-picker-title').textContent=title;
  document.querySelector('#clear-move').hidden=!isMove;
  document.querySelector('#zero-stage').hidden=target.key!=='boost';
  const searchLabel=item?'搜索道具':'搜索招式';
  effectSearch.placeholder=searchLabel;
  effectSearch.setAttribute('aria-label',searchLabel);
  document.querySelector('#effect-search-row').hidden=!search;
  effectSearch.value='';
  renderEffectChoices();
  effectChoices.scrollTop=0;
  effectPicker.showModal();
}

function configurationBadge(side, entry=activeForm(side)) {
  const supported=isChampionCalculator() && championConfiguration(data,side,moveSetSpecies(side));
  return sourceBadge(supported?'champions':'national',entry);
}

const collapsedCalcPresets = new Set();
const collapsedTeamPresets = new Set();
const collapsedPresets = () => teamMemberEditor?collapsedTeamPresets:collapsedCalcPresets;

function pokemonSettingsPanel(i) {
  const side = state.sides[i];
  const entry = activeForm(side);
  const points = investment(side);
  const options = pokemonSettingsOptions({
    scope:state.scope,
    isTeamEditor: Boolean(teamMemberEditor),
    showMax: canUseMax(entry),
    hasBoostStages: engine.controls[generation.num].boostStages.length > 0,
  });
  const natureMods=natureModifiers(data.natures[statsId(side.nature)],true);
  const locked=lockedGender(entry);
  const gender=pokemonGender(entry,side.gender);
  const [genderContent,genderLabel]=genderLabels[gender];
  const genderBadge=locked?`<span class="gender-icon gender-${gender}" role="img" aria-label="${genderLabel}" title="${genderLabel}">${genderContent}</span>`:
    `<button type="button" class="gender-icon gender-${gender}" data-gender-side="${i}" aria-label="${genderLabel}，点击切换性别" title="${genderLabel}，点击切换性别">${genderContent}</button>`;
  const weight=Number.isFinite(entry.weightkg) && entry.weightkg>0?`${entry.weightkg} kg`:'—';
  const legalityBadge=isChampionCalculator() && entry.champions && !entry.legal[state.mode]?badge('禁用','当前排位规则不可用','warn'):'';
  const effectKeys=['ability','item','nature',...(options.showCondition?['condition']:[])];
  const effects=effectKeys.map(key=>{
    const table=key==='item'?'items':key==='ability'?'abilities':null;
    const version=table && side[key]?configurationEffectBadge(table,side[key]):'';
    return `<button type="button" data-effect-picker="${key}" data-side="${i}" aria-haspopup="dialog"><small>${effectLabels[key]}</small><span class="tokens">${scrollText(selectedEffect(side,key),'','strong')}${key==='nature' && natureMods?`<small class="nature-mod">${natureMods}</small>`:''}${version}</span></button>`;
  });
  if (options.showTera) effects.push(calcChoiceButton('mechanic','teraType',{i}));
  if (options.showMax) effects.push(calcChoiceButton('mechanic','maxMode',{i}));
  const scope=`<button type="button" data-pokemon-scope ${loadedScope('calc')?'disabled':''} aria-label="切换图鉴范围，当前${sourceLabels[state.scope]}图鉴">${sourceLabels[state.scope]}图鉴</button>`;
  const statTable=renderStatControls({
    slot:i,axes,labels,baseStats:entry.baseStats,points,
    maxPoint:maxPoint(),pointLabel:options.pointLabel,
    showBaseStats:options.showBaseStats,showStages:options.showStages,
    statModifier:axis=>statModifier(side,axis),
    stageLabel:axis=>stageLabel(battleStage(side,axis)),
  });
  const recState=resolveSideRecommendations(side);
  return renderPokemonSettings({slot:i,name:escape(name(entry)),nameHtml:scrollText(name(entry),'','strong'),gender:genderBadge,scope,types:types(entry),weight,
    source:configurationBadge(side,entry),warning:legalityBadge,
    effects:effects.join(''),
    hp:options.showHP?`<label class="hp">剩余 HP <input data-side="${i}" data-key="hp" type="range" min="1" max="100" value="${side.hp}"><output id="hp-${i}">${side.hp}%</output></label>`:'',
    recommendations:{open:!collapsedPresets().has(i),disabled:recState.disabled,content:pokemonRecommendationsContent(side,i,recState),
      source:`<button type="button" class="recommendation-source" data-choice-group="config" data-choice-key="preferredStats" data-cycle-choice aria-label="切换推荐配置来源，当前${statsSources[recState.source]}" ${recState.canSwitchSource?'':'disabled'}>${scrollText(statsSources[recState.source])}</button>`},
    investment:`<div class="side-section"><h3>${options.sectionLabel} <small id="total-${i}">${total(points)} / ${pointBudget()}</small></h3>${statTable}</div>`,
    moves:{source:sourceBadge(entry.poolSource==='champions'?'champions':'national'),
      slots:teamMemberEditor?side.moves.map((id,j)=>moveButton(i,j,calcMoveData(entry,id))):resultMoveOptions(side).map(({summary,unsupported},j)=>moveButton(i,j,summary,unsupported))},
  });
}

function statModifier(side,axis) {
  const nature=data.natures[statsId(side.nature)];
  if (nature?.plus===nature?.minus) return '';
  return nature?.plus===axis?'nature-up':nature?.minus===axis?'nature-down':'';
}

function calcPresets(stats) {
  return pokemonPresets(stats,{limits:calculatorInvestmentLimits(),visibleRate,sortedRates});
}

function resolveSideRecommendations(side) {
  const available=availableCalcStatSources();
  const preferred=effectivePreferredStats();
  const orderedSources=[preferred,...available.filter(source=>source!==preferred)];
  const withPresets=[];
  let fallbackPreset={natures:[],spreads:[],joint:[]};
  for (const source of orderedSources) {
    if (!available.includes(source)) continue;
    const preset=calcPresets(statsForCalcSource(side,source));
    if (hasPokemonPresets(preset)) withPresets.push([source,preset]);
    else if (!withPresets.length) fallbackPreset=preset;
  }
  const activeSource=withPresets[0]?.[0] || preferred;
  const preset=withPresets[0]?.[1] || fallbackPreset;
  const species=championRecommendations.species(state.mode,moveSetSpecies(side));
  const loading=activeSource==='champions' && Boolean(species && championPending.has(`${state.mode}/${species}`));
  return {
    source:activeSource,
    preset,
    canSwitchSource:withPresets.length>1,
    disabled:!withPresets.length && !loading,
    loading,
  };
}

const selectedPokemonPresets = side => resolveSideRecommendations(side).preset;

function pokemonRecommendationsContent(side,i,resolved=resolveSideRecommendations(side)) {
  return renderPokemonRecommendations({slot:i,source:resolved.source,preset:resolved.preset,
    nature:side.nature,points:investment(side),pointLabel:'能力点数',
    natureLabel:nature=>escape(natureName(nature)),pointsGrid,showRate,
    loading:resolved.loading});
}

function preparePokemonRecommendations() {
  // 冠军实机推荐配置仅使用本地缓存数据，除非用户点击更新否则不自动加载在线数据
}

function sideEffectCategory(key) {
  if (environmentSources[key]?.gigantamax) return '超极巨招式效果';
  if (hazardFields.has(key)) return '入场伤害';
  if (screenFields.has(key)) return '墙幕';
  if (environmentSources[key]?.kind==='move') return '招式';
  if (environmentSources[key]?.kind==='ability') return '队友特性';
  return '其他';
}

function sideEffectName(key) {
  const source=environmentSources[key];
  return key==='isSwitching'?'行动状态':environmentEntry(key)?.zh || sideEffects[key] || source?.name || englishSettingName(key);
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
  const groups=fieldGroupOrder.filter(group=>fieldGroupKeys(group).length);
  const groupedKeys=new Set(groups.flatMap(fieldGroupKeys));
  const global = Object.entries(fieldInputs).filter(([key])=>supportedField.has(key) && !groupedKeys.has(key) && !['weather','terrain','gameType'].includes(key)).map(([key,spec])=>
    spec.kind==='choice'?calcChoiceButton('global-field',key,{compact:true}):
      control(fieldEffectName(key),`data-field="${key}"`,f[key] ?? (key==='isGravity'?f.gravity:undefined),spec,fieldUnavailable(key)));
  const pickers = [...Object.keys(environments),...groups].map(key=>{
    const active=environments[key]?resolvedEnvironment(key):null;
    const value=environments[key] ? environments[key][active]?.name || active : fieldGroupSummary(key);
    return `<button data-env-picker="${key}" aria-haspopup="dialog"><small>${effectLabels[key]}</small><strong>${escape(value)}</strong></button>`;
  }).join('');
  const sides = f.sides.map((values,i)=>{
    const groups = {'入场伤害':[], '墙幕':[], '超极巨招式效果':[], '招式':[], '队友特性':[], '其他':[]};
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
  if ([...supportedField].some(key=>!fieldUnavailable(key) && (field[key] ?? (key==='isGravity' && field.gravity))) ||
      field.sides.some(side=>[...supportedSide].some(key=>!disabledEnvironment.has(key) && side[key] &&
        (sideInputs[key].kind!=='choice' || sideInputs[key].values.includes(side[key]))))) names.push('特殊');
  return names.join('·');
}

function unsupportedCalcMemberIssues(member,includeMoves=true) {
  if (!member || !data) return [];
  const entry=data.species[member.id];
  const issues=[];
  if (!entry || !allowedCalcForm(entry)) {
    issues.push(`${entry?name(entry):member.id}（非冠军图鉴）`);
  }
  if (member.item && !generation.items.get(member.item)) {
    issues.push(term(data.champions.items[member.item] || data.national.items[member.item],member.item));
  }
  if (member.ability && !generation.abilities.get(member.ability)) {
    issues.push(term(data.champions.abilities[member.ability] || data.national.abilities[member.ability],member.ability));
  }
  if (includeMoves) {
    for (const moveId of member.moves || []) {
      if (moveId && !generation.moves.get(moveId)) {
        issues.push(term(data.champions.moves[moveId] || data.national.moves[moveId],moveId));
      }
    }
  }
  return issues;
}

function calcTabs(selected) {
  const mainTabs=selected===undefined;
  const highlighting=mainTabs && headerTeamState.calcSelectedSlot!==null && Boolean(teamPage.getTeam(headerTeamState.loaded.calc));
  const tabs = state.sides.map((side,i)=>{
    const entry=activeForm(side);
    const unsupported=mainTabs?unsupportedCalcMemberIssues(side,true):[];
    const hint=unsupported.length?escape(`当前图鉴或引擎不支持：${unsupported.join('、')}（可手动切换图鉴范围）`):'';
    const warning=hint?`<span class="calc-tab-warning" role="img" aria-label="${hint}" title="${hint}">!</span>`:'';
    const source=mainTabs?`<span class="calc-tab-badges">${warning}${calcSpeciesBadge(entry)}</span>`:'';
    return [String(i),i?'对手':'我方',name(entry),source];
  });
  tabs.push(['environment','环境',environmentSummary(),'']);
  return `<div class="calc-tabs" role="group" aria-label="对战配置">${tabs.map(([key,label,summary,source])=>{
    const classes=[source?'combatant-tab':'',highlighting && key!=='environment'?'team-load-target':''].filter(Boolean).join(' ');
    const summaryHtml=scrollText(summary,'calc-tab-value','strong');
    return `<button type="button" data-editor="${key}" aria-pressed="${selected===key}"${mainTabs?' aria-haspopup="dialog"':''}${classes?` class="${classes}"`:''}><span>${label}</span>${source}${summaryHtml}</button>`;
  }).join('')}</div>`;
}

function renderEditor(reset=false) {
  const scroll = reset ? 0 : editorContent.scrollTop;
  editor.querySelector('[data-team-save-member]').hidden=!teamMemberEditor || !state.sides.length;
  document.querySelector('#editor-tabs').innerHTML=teamMemberEditor?'':calcTabs(editorTab);
  editorContent.innerHTML=teamMemberEditor && !state.sides.length?'':editorTab==='environment'?fieldPanel():pokemonSettingsPanel(Number(editorTab));
  editorContent.scrollTop=scroll;
}

const teamBoxTime=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short'});
const teamDropdownTime=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

function loadedTeamBox(team,kind) {
  if (!team) return '';
  const items=team.members.slice(0,6).map((member,slot)=>{
    if (!member) return '';
    const entry=data?.species?.[member.id];
    const monName=entry?name(entry):member.id;
    const issues=kind==='calc'?unsupportedCalcMemberIssues(member,true):[];
    const issueText=issues.length?`当前图鉴或引擎不支持：${issues.join('、')}（可手动切换图鉴范围）`:'';
    const fullTitle=escape(issueText?`${monName} · ${issueText}`:monName);
    const warning=issues.length?`<span class="calc-tab-warning loaded-team-warning" role="img" aria-label="${escape(issueText)}" title="${escape(issueText)}">!</span>`:'';
    const pressed=kind==='calc'?headerTeamState.calcSelectedSlot===slot:Boolean(speedState.imports[`team:${team.id}:${slot}`]);
    const attr=kind==='calc'?`data-calc-team-member="${slot}"`:`data-speed-team-member="${slot}"`;
    return `<button type="button" class="loaded-team-item${warning?' has-warning':''}" ${attr} aria-pressed="${pressed}" title="${fullTitle}">${teamPage.memberIdentity(entry,member.id)}${warning}</button>`;
  }).filter(Boolean).join('');
  return `<section class="panel loaded-team-box" aria-label="已加载队伍 ${escape(team.name)}"><div class="loaded-team-header"><span class="result-name loaded-team-title" title="${escape(team.name)}"><strong>${escape(team.name)}</strong></span><small class="loaded-team-time">${escape(teamBoxTime.format(team.updated))}</small></div>${items?`<div class="loaded-team-grid">${items}</div>`:'<p class="subtle">当前队伍暂无宝可梦。</p>'}</section>`;
}

function updateCalcTeamSelection() {
  const team=teamPage.getTeam(headerTeamState.loaded.calc);
  if (!team) headerTeamState.calcSelectedSlot=null;
  const active=headerTeamState.calcSelectedSlot!==null;
  for (const pill of app.querySelectorAll('[data-calc-team-member]')) {
    pill.setAttribute('aria-pressed',String(Number(pill.dataset.calcTeamMember)===headerTeamState.calcSelectedSlot));
  }
  for (const key of ['0','1']) {
    app.querySelector(`#calc-main-tabs [data-editor="${key}"]`)?.classList.toggle('team-load-target',active);
  }
}

function loadTeamMemberIntoCalc(member,target) {
  const entry=data?.species?.[member?.id];
  if (!entry) {teamNotice('图鉴中暂未找到该宝可梦',true);return;}
  const abilities=availablePokemonAbilities(member.id);
  const points=clampInvestment(member.points);
  const side={
    id:member.id,
    ability:member.ability || abilities[0] || entry.abilities[0] || '',
    item:member.item || '',
    gender:pokemonGender(entry,member.gender),
    nature:member.nature || 'Hardy',
    points,
    ...(member.teraType?{teraType:member.teraType}:{}),
    ...(member.formOrigin?{formOrigin:structuredClone(member.formOrigin)}:{}),
    moves:[...(member.moves || [])],
    moveOverrides:{},
    teraOn:false,maxOn:false,zOn:false,boosts:{},hp:100,condition:'',
  };
  refreshMoves(side,{retain:true});
  state.sides[target]=side;
  updateAutomaticEnvironment(target);
  headerTeamState.calcSelectedSlot=null;
  renderCalc();
  teamNotice(`已将${name(entry)}加载到${target?'对手':'我方'}`);
}

function renderCalc() {
  if (teamMemberEditor) {renderEditor();renderResults();return;}
  const loadedTeam=teamPage.getTeam(headerTeamState.loaded.calc);
  if (!loadedTeam) {headerTeamState.loaded.calc='';headerTeamState.calcSelectedSlot=null;}
  const moves=state.sides.map(resultMoveOptions);
  app.innerHTML = `${battleFilterBar('config')}<div id="calc-main-tabs">${calcTabs()}</div>${loadedTeam?loadedTeamBox(loadedTeam,'calc'):''}
    <section class="panel" id="results" aria-live="polite"></section><footer class="calc-rules"><small>${isChampionCalculator()?'冠军':'全国 · Gen'+generation.num} · ${modes[state.mode]} · Lv.50</small></footer>`;
  if (editor.open) renderEditor();
  renderResults(moves);
}


function speedField(mons,i) {
  const field=resolvedBattleField(i);
  mons.forEach(mon=>engine.speed.checkAirLock(mon,field));
  return field;
}

function resultRow(attacker, defender, j, move) {
  const {summary,active:m,failed,unsupported}=move;
  const select=moveButton(0,j,summary,unsupported);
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
    const counters=m.isZ?'':activeCounters(state.sides[0],'Move').map(([key])=>calcChoiceButton('counter',key,{i:0,slot:j,compact:true})).join('');
    return `<li class="result-move">${select}<div class="damage-summary"><b>${low}–${high} <small>(${(100*low/hp).toFixed(1)}–${(100*high/hp).toFixed(1)}%)</small></b><small>${escape(notes)}</small><meter min="0" max="100" value="${Math.min(100, 100*high/hp)}"></meter></div>${counters?`<div class="move-counters">${counters}</div>`:''}</li>`;
  } catch (err) {
    console.warn(state.sides[0].moves[j], err);
    return `<li class="result-move">${select}<small>引擎暂不能计算此组合</small></li>`;
  }
}

const teamWorkflow=document.querySelector('#team-workflow');
let nameSyncFrame=0;
function updateResultNames(container=document) {
  const viewports=container.querySelectorAll('.result-name');
  const measurements=[];
  for (const viewport of viewports) {
    const track=viewport.firstElementChild;
    if (!track) continue;
    const width=viewport.clientWidth;
    if (width<=0) continue;
    measurements.push([viewport,Math.ceil(track.offsetWidth-width)]);
  }
  for (const [viewport,overflow] of measurements) {
    const active=overflow>1;
    viewport.classList.toggle('is-overflowing',active);
    if (active) {
      viewport.style.setProperty('--name-overflow',`${overflow}px`);
      viewport.style.setProperty('--name-duration',`${Math.max(2,1+overflow/26).toFixed(2)}s`);
      if (!viewport.closest('button,label,summary,a')) viewport.tabIndex=0;
    } else {
      viewport.style.removeProperty('--name-overflow');
      viewport.style.removeProperty('--name-duration');
      viewport.removeAttribute('tabindex');
    }
  }
}

function scheduleResultNamesUpdate() {
  if (nameSyncFrame) return;
  nameSyncFrame=requestAnimationFrame(()=>{
    nameSyncFrame=0;
    updateResultNames(document);
  });
}
if (typeof MutationObserver==='function') {
  new MutationObserver(scheduleResultNamesUpdate).observe(document.body,{
    subtree:true,
    childList:true,
    attributes:true,
    attributeFilter:['open','hidden'],
  });
}
if (typeof ResizeObserver==='function') {
  const nameObserver=new ResizeObserver(scheduleResultNamesUpdate);
  nameObserver.observe(document.body);
  nameObserver.observe(app);
  nameObserver.observe(teamWorkflow);
} else window.addEventListener('resize',scheduleResultNamesUpdate);

function unsupportedBattleEffects(side) {
  return unsupportedCalcMemberIssues(side,false);
}

function renderResults(moves) {
  if (teamMemberEditor) {
    const side=state.sides[0];
    if (!side) return;
    const points=document.querySelector('#total-0');
    const source=document.querySelector('[data-config-source="0"]');
    if (points) points.textContent=`${total(side.points)} / ${pointBudget()}`;
    if (source) source.innerHTML=configurationBadge(side);
    const numbers=teamStats(side);
    for (const axis of axes) {
      const output=document.querySelector(`#stat-0-${axis}`);
      if (output) output.textContent=numbers[axis];
    }
    const {natures,spreads,joint}=selectedPokemonPresets(side);
    for (const button of editorContent.querySelectorAll('[data-preset]')) {
      const {preset,presetKind}=button.dataset;
      const picked=presetKind==='nature'?side.nature===natures[preset]?.[0]:matchesPokemonPreset(side.nature,side.points,(presetKind==='points'?spreads:joint)[preset]);
      button.setAttribute('aria-pressed',String(picked));
    }
    return;
  }
  moves ||= state.sides.map(resultMoveOptions);
  const sides = state.sides;
  const environment=environmentSummary();
  document.querySelectorAll('[data-editor="environment"] .calc-tab-value').forEach(summary=>{
    summary.title=environment;
    summary.firstElementChild.textContent=environment;
  });
  try {localStorage.setItem('vgc-calculator',JSON.stringify({scope:state.scope,mode:state.mode,preferredStats:state.preferredStats,critical:state.critical,sides,field:state.field}));} catch { /* Calculation is still available. */ }
  sides.forEach((side,i) => {
    const pointCount = document.querySelector(`#total-${i}`);
    const hp = document.querySelector(`#hp-${i}`);
    const source=editorContent.querySelector(`[data-config-source="${i}"]`);
    if (pointCount) pointCount.textContent = `${total(investment(side))} / ${pointBudget()}`;
    if (hp) hp.textContent = `${side.hp}%`;
    if (source) source.innerHTML=configurationBadge(side);
    const {natures,spreads,joint}=selectedPokemonPresets(side);
    document.querySelectorAll(`[data-side="${i}"][data-preset]`).forEach(button => {
      const {preset,presetKind}=button.dataset;
      const picked=presetKind==='nature'?side.nature===natures[preset]?.[0]:matchesPokemonPreset(side.nature,investment(side),(presetKind==='points'?spreads:joint)[preset]);
      button.setAttribute('aria-pressed',String(picked));
    });
  });
  const target = document.querySelector('#results');
  const unsupported=sides.flatMap((side,i)=>unsupportedBattleEffects(side).map(label=>`${i?'对手':'我方'} · ${label}`));
  const mons = sides.map((_,i) => pokemon(i));
  mons.forEach((p,i) => axes.forEach(axis => {const stat=document.querySelector(`#stat-${i}-${axis}`);if(stat)stat.textContent=axis==='hp'?p.maxHP():p.rawStats[axis];}));
  const speedProbe=unsupported.length?null:engine.api.calculate(generation,mons[0],mons[1],new engine.api.Move(generation,'Protect'),resolvedBattleField(0));
  const speeds=speedProbe?[speedProbe.attacker.stats.spe,speedProbe.defender.stats.spe]:[];
  const participants=sides.map((side,i)=>{
    const entry=activeForm(side);
    const speciesName=escape(name(entry));
    const role=i?'对手':'我方';
    const targetId=resultFormSwitch(side);
    const hint=targetId?escape(`切换${role}形态为${name(data.species[targetId])}`):'';
    const control=targetId?`<button type="button" class="result-form-switch" data-switch-result-form="${i}" aria-label="${hint}" title="${hint}">切换形态</button>`:'';
    return `<div class="result-combatant-group" data-result-side="${i}"><div class="result-speed"><span class="result-role">${role}</span><span class="result-name" title="${speciesName}"><strong>${speciesName}</strong></span>${control}${speedProbe?`<span class="result-speed-value">${speeds[i]}速</span>`:''}</div>${resultControls(side,entry,moves[i],i)}</div>`;
  }).join('');
  const results=unsupported.length?'':moves[0].map((move,j)=>resultRow(mons[0],mons[1],j,move)).join('');
  const resultContent=unsupported.length
    ? `<div class="subtle">当前图鉴或引擎暂不支持以下配置，请切换图鉴范围或更换配置。<ul class="detail-rows">${unsupported.map(issue=>`<li>${escape(issue)}</li>`).join('')}</ul></div>`
    : results?`<ul class="results">${results}</ul>`:'<p class="subtle">当前招式均无直接伤害。</p>';
  target.innerHTML = `<div class="results-head"><h2>伤害结果</h2><div class="results-actions"><label class="toggle" title="关闭时按招式和特性自动判定"><input id="critical-switch" type="checkbox" ${state.critical?'checked':''}>击中要害</label><button data-swap>交换双方</button></div></div>${participants}${resultContent}`;
  updateResultNames();
}

function setResultMechanic(i,key,value) {
  const side=state.sides[i];
  if (value) for (const mechanic of ['maxOn','teraOn','zOn']) side[mechanic]=false;
  side[`${key}On`]=value;
  renderResults();
  app.querySelector(`[data-use-mechanic="${key}"][data-side="${i}"]`)?.focus({preventScroll:true});
}

const rangeDialog=document.querySelector('#speed-range-dialog');
const rangeForm=rangeDialog.querySelector('#speed-range-form');
function readSpeedRanges() {
  const inputs=rangeForm.elements;
  return Object.fromEntries(standardTiers.map(key=>{
    const lower=inputs[key+'-min'],upper=inputs[key+'-max'];
    return [key,[key==='min'?0:lower.valueAsNumber,upper.value==='' && !upper.validity.badInput?null:upper.valueAsNumber]];
  }));
}

function drawSpeedRanges(ranges) {
  const {ticks,bars}=speedRangeChart(ranges);
  rangeDialog.querySelector('#speed-range-chart').innerHTML=`
    <div class="speed-axis">${ticks.map(tick=>`<span>${tick}</span>`).join('')}</div>
    ${bars.map(({key,start,end,open})=>`
      <span>${speedTiers[key].label}</span>
      <div class="speed-track" data-tier="${key}">${start===undefined?'':`
        <i class="${open?'open-end':''}" style="left:${start}%;width:${end-start}%"></i>`}</div>`).join('')}`;
}

function fillSpeedRanges(ranges) {
  drawSpeedRanges(ranges);
  const presets=speedTierPresets(data);
  rangeDialog.querySelector('#speed-ranges').innerHTML=standardTiers.map(key=>{
    const {label,natureLabel,points}=presets[key];
    const [min,max]=ranges[key];
    return `<div class="speed-range-row" data-tier="${key}">
      <span><strong>${label}</strong><small>${natureLabel} · ${points} 点</small></span>
      <input name="${key}-min" aria-label="${label}种族值下限" type="number" inputmode="numeric" min="0" step="1" ${key==='min'?'readonly':'required'} value="${min}">
      <span>至</span>
      <input name="${key}-max" aria-label="${label}种族值上限" type="number" inputmode="numeric" min="0" step="1" placeholder="不限" value="${max ?? ''}">
    </div>`;
  }).join('');
}

function refreshSpeedControls(selector) {
  speedState.expanded=false;
  renderSpeed();
  app.querySelector(selector)?.focus({preventScroll:true});
}

rangeDialog.addEventListener('input',event=>{
  for (const input of event.target.closest('.speed-range-row').querySelectorAll('input')) input.setCustomValidity('');
  drawSpeedRanges(readSpeedRanges());
});
rangeForm.addEventListener('submit',event=>{
  event.preventDefault();
  const ranges=readSpeedRanges();
  for (const key of standardTiers) {
    const [min,max]=ranges[key];
    if (!validSpeedRange([min,max])) {
      const target=rangeForm.elements[key+(Number.isSafeInteger(min)?'-max':'-min')];
      target.setCustomValidity('请输入有效的整数，上限不能小于下限。');
      target.reportValidity();
      return;
    }
  }
  speedState.ranges=ranges;
  rangeDialog.close();
  refreshSpeedControls('[data-speed-ranges]');
});

const speedItemsDialog=document.querySelector('#speed-items-dialog');
let speedItems=[];
function speedItemsLabel() {
  const count=speedItems.filter(({key})=>speedState.modifiers.has(key)).length;
  return `道具 ${count}/${speedItems.length}`;
}

function renderSpeedItems() {
  speedItemsDialog.querySelector('#speed-items-title').textContent=speedItemsLabel();
  speedItemsDialog.querySelector('#speed-item-options').innerHTML=speedItems.map(({key,label,items})=>
    `<div class="speed-item-group">
      <label class="setting-row"><span>速度 ${escape(label)}</span><input type="checkbox" value="${escape(key)}" ${speedState.modifiers.has(key)?'checked':''}></label>
      <details><summary>查看道具（${items.length}）</summary><ul class="detail-rows">${items.map(([,item])=>`<li>${escape(item.label)}</li>`).join('')}</ul></details>
    </div>`).join('');
}

speedItemsDialog.addEventListener('change',event=>{
  const {value,checked}=event.target;
  if (checked) speedState.modifiers.add(value);
  else speedState.modifiers.delete(value);
  speedItemsDialog.querySelector('#speed-items-title').textContent=speedItemsLabel();
  app.querySelector('[data-speed-items]').textContent=speedItemsLabel();
  speedState.expanded=false;
  renderSpeedList();
});

const speedStatsDialog=document.querySelector('#speed-stats-dialog');
const speedGear=document.querySelector('header [data-page="settings"] svg').outerHTML;
let currentSpeedStats;

function updateSpeedStatsDialog() {
  const {choices,source,mode}=currentSpeedStats;
  for (const button of speedStatsDialog.querySelectorAll('[data-speed-source]')) {
    const key=button.dataset.speedSource;
    button.disabled=!choices.some(c=>c.source===key);
    button.setAttribute('aria-pressed',String(key===source));
  }
  for (const button of speedStatsDialog.querySelectorAll('[data-speed-mode]')) {
    const key=button.dataset.speedMode;
    button.disabled=!choices.some(c=>c.source===source && c.mode===key);
    button.setAttribute('aria-pressed',String(key===mode));
  }
}
speedStatsDialog.addEventListener('close',()=>{
  if (!speedStatsDialog.open) app.querySelector('[data-speed-stats]')?.focus({preventScroll:true});
});

function renderSpeed() {
  const bound=loadedScope('speed');
  if (bound) speedState.scope=bound;
  speedPickerScope=speedState.scope;
  currentSpeedStats=speedStats(data,championCache,speedState.scope,speedState.mode,speedState.source);
  const {source,scope,mode,hasTierUsage}=currentSpeedStats;
  if (speedStatsDialog.open) updateSpeedStatsDialog();
  const {adaptive,ranges}=speedState;
  const chip = (action,key,label,pressed,disabled=false) => `<button type="button" data-speed-${action}="${escape(key)}" aria-pressed="${!disabled && pressed}" ${disabled?'disabled':''}>${escape(label)}</button>`;
  const loadedTeam=teamPage.getTeam(headerTeamState.loaded.speed);
  if (!loadedTeam) headerTeamState.loaded.speed='';
  for (const [key,row] of Object.entries(speedState.imports)) {
    if (!row?.scope || key.startsWith('team:') && (!loadedTeam || !key.startsWith('team:'+loadedTeam.id+':') || row.updated!==loadedTeam.updated)) delete speedState.imports[key];
  }
  const catalog=speedEffectCatalog(data,scope==='national');
  const options=Object.entries(speedModifierOptions(catalog));
  speedItems=groupSpeedItemsByMultiplier(options.filter(([,option])=>option.category==='item'));
  // Convert saved individual selections using the current engine catalog.
  for (const group of speedItems) {
    for (const [key] of group.items) {
      if (speedState.modifiers.delete(key)) speedState.modifiers.add(group.key);
    }
  }
  if (speedItemsDialog.open) renderSpeedItems();
  const modifierButtons=options.filter(([,option])=>option.category!=='item').map(([key,{label}])=>
    chip('modifier',key,label,speedState.modifiers.has(key))).join('')+
    `<button type="button" data-speed-items aria-haspopup="dialog" aria-controls="speed-items-dialog" ${speedItems.length?'':'disabled'}>${speedItemsLabel()}</button>`;
  const usageLabel=source && speedState.topOnly?`前${settings.speedTop}使用`:'全宝可梦';
  const statsLabel=source?(source==='champions'?'冠军':statsSources[source])+modes[mode]:'无可用数据';
  const tiers=Object.entries(speedTierPresets(data)).map(([key,tier])=>{
    const usage=key==='usage';
    const disabled=usage?!hasTierUsage:adaptive;
    const caption=usage?(source==='champions'?'点数占比':source?'组合占比':'暂无统计'):tier.natureLabel;
    const [min,max]=ranges[key] || [];
    const range=max===null?`${min} 以上`:`${min}–${max}`;
    const detail=usage?(hasTierUsage?`${settings.speedMinUsage[source]}%以上`:'不可用'):
      adaptive?range:`${tier.points}速度`;
    return `<button type="button" data-speed-tier="${key}" aria-pressed="${!disabled && speedState.tiers.has(key)}" ${disabled?'disabled':''}><strong>${tier.label}</strong><small>${!usage && adaptive?'速度种族值':caption}<br>${detail}</small></button>`;
  }).join('');
  app.innerHTML=`<div class="panel filter-bar speed-selectors" role="group" aria-label="速度线筛选">
      ${filterButton('图鉴范围',sourceLabels[scope],'data-speed-scope',bound)}
      ${filterButton('使用率筛选',usageLabel,'data-speed-usage',!source)}
      ${filterButton('统计数据',statsLabel,'data-speed-stats aria-haspopup="dialog" aria-controls="speed-stats-dialog"',!source)}
    </div>
    <section class="panel speed-controls">
    <div class="speed-filter"><div class="speed-tier-heading"><h3>性格与能力点数</h3>
      <button type="button" data-speed-adaptive aria-pressed="${adaptive}">自适应速度配置</button>
      <button type="button" data-speed-ranges aria-label="设置自适应速度范围" aria-haspopup="dialog" aria-controls="speed-range-dialog">${speedGear}</button></div>
      <div class="speed-tier-options">${tiers}</div></div>
    <div class="speed-filter"><h3>速度修正</h3><div class="speed-chips speed-modifier-options">${modifierButtons}</div><div class="speed-stage-axis" role="group" aria-label="速度等级">${speedLevels.map(level=>`<button type="button" data-speed-stage="${level}" aria-pressed="${speedState.stages.has(level)}" ${level===0?'aria-disabled="true"':''}>${stageLabel(level)}</button>`).join('')}</div></div>
    </section>${loadedTeam?loadedTeamBox(loadedTeam,'speed'):''}<section class="panel speed-added-panel"><div class="speed-chips speed-actions"><button type="button" data-picker="speed">添加宝可梦</button><button type="button" data-speed-clear>清空宝可梦</button><button type="button" data-speed-import ${bound && bound!==state.scope?'disabled':''}>计算器导入</button></div><div id="speed-added"></div></section>
    <section class="panel speed-report"><div class="speed-list-header"><label class="toggle"><input id="speed-only-added" type="checkbox" ${speedState.onlyAdded?'checked':''}>仅显示添加宝可梦</label><button type="button" data-speed-sort><span aria-hidden="true">${speedState.ascending?'↑':'↓'}</span> ${speedState.ascending?'升序':'降序'}</button></div><div id="speed-results"></div>
    <div id="speed-rail" role="slider" tabindex="0" aria-label="按速度定位" aria-orientation="vertical" hidden><span class="speed-rail-track"></span><span class="speed-rail-thumb"></span><span class="speed-rail-tip" aria-hidden="true"></span></div></section>`;
  renderSpeedList();
  scheduleResultNamesUpdate();
}

const speedRoles={team:'队伍',own:'我方',opponent:'对手'};
const speedRoleOrder={team:0,own:1,opponent:2};
const speedRowId=(id,value)=>`speed-${id}-${value}`;
const speedTail=new IntersectionObserver(entries=>{
  if (state.page!=='speed' || speedState.expanded || !entries.some(e=>e.isIntersecting && e.target.isConnected)) return;
  speedState.expanded=true;
  renderSpeedList();
},{rootMargin:'480px 0px'});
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

function addSpeedSpecies(id,scope='champions') {
  if (!data?.species?.[id]) return;
  speedState.added.add(id);
  for (const formId of availableBattleForms(data,id,scope)) speedState.added.add(formId);
}

function importSpeedSides() {
  if (loadedScope('speed') && loadedScope('speed')!==state.scope) return;
  if (state.sides.some(side=>unsupportedBattleEffects(side).length)) {
    teamNotice('当前引擎暂不支持所选道具或特性，无法导入速度',true);
    return;
  }
  speedState.scope=state.scope;
  const mons=state.sides.map((_,i)=>pokemon(i));
  state.sides.forEach((side,i)=>{
    const entry=activeForm(side);
    const percent=speedNaturePercent(generation,side.nature);
    const field=speedField(mons,i);
    const config={points:side.points.spe || 0,percent,nature:side.nature};
    const role=i?'opponent':'own';
    speedState.imports[role]={scope:state.scope,id:side.id,...speedConfiguration(mons[i],field,config,entry.baseStats.spe)};
    addSpeedSpecies(side.id,state.scope);
  });
}

function toggleSpeedTeamMember(team,slot) {
  const key=`team:${team.id}:${slot}`;
  if (Object.hasOwn(speedState.imports,key)) {
    delete speedState.imports[key];
    renderSpeedList();
    return;
  }
  const member=team?.members?.[slot];
  const scope=teamScope(data,team);
  const entry=member && scopedSpecies(data,member.id,scope);
  if (!entry || scope!==speedState.scope) return;
  const gen=generationFor(scope);
  const dex=data[scope];
  const ability=gen.abilities.get(member.ability)?.name;
  const item=gen.items.get(member.item)?.name;
  if (member.ability && !ability || member.item && !item) {
    teamNotice('当前引擎暂不支持该成员的特性或道具，无法导入速度',true);
    return;
  }
  const mon=createCalculatorPokemon(engine.api,gen,entry.name,{
    overrides:{
      name:entry.name,types:entry.types,baseStats:entry.baseStats,weightkg:entry.weightkg,
      abilities:{0:dex.abilities[entry.abilities[0]]?.name},baseSpecies:data.species[entry.base]?.name,
    },
    nature:member.nature || 'Hardy',
    gender:pokemonGender(entry,member.gender),
    ability,
    item,
    points:member.points || emptyPoints(),
  });
  const field=new engine.api.Field();
  engine.speed.checkAirLock(mon,field);
  const percent=speedNaturePercent(gen,member.nature);
  const config={points:member.points?.spe || 0,percent,nature:member.nature || 'Hardy'};
  speedState.imports[key]={id:member.id,scope,updated:team.updated,role:'team',...speedConfiguration(mon,field,config,entry.baseStats.spe)};
  renderSpeedList();
}

function updateSpeedTeamBoxStates() {
  const team=teamPage.getTeam(headerTeamState.loaded.speed);
  if (!team) return;
  for (const pill of app.querySelectorAll('[data-speed-team-member]')) {
    const slot=Number(pill.dataset.speedTeamMember);
    pill.setAttribute('aria-pressed',String(Boolean(speedState.imports[`team:${team.id}:${slot}`])));
  }
}

function speedFactorName(kind,key) {
  if (kind==='item') return '道具';
  if (kind!=='ability') return key;
  const id=statsId(key);
  return term(data.champions.abilities[id] || data.national.abilities[id],key);
}

const speedFactorOrder={ability:0,item:1,field:2,status:3};
const orderedSpeedFactors=factors=>[...factors].sort(([a],[b])=>speedFactorOrder[a]-speedFactorOrder[b]);

function speedFormula(row) {
  const {config,base,stage,factors}=row;
  const pill=(label,title='')=>`<span class="formula-pill"${title?` title="${escape(title)}"`:''}>${escape(label)}</span>`;
  const multiply='<span aria-hidden="true">×</span>';
  const baseSpeed=row.baseSpeed ?? base+20+config.points;
  const capsules=[pill(String(baseSpeed),`速度种族值 ${base}，能力点数 ${config.points}，性格修正前由引擎计算`)];
  if (config.estimated) capsules.unshift(pill('性格估算', '占比仅表示速度点数的使用率'));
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
  const modifiers=orderedSpeedFactors(factors).map(([kind,key,multiplier])=>
    kind==='item' && Number.isFinite(multiplier)?`道具x${multiplier}`:speedFactorName(kind,key));
  const text=[label,...modifiers,stage?stageLabel(stage):''].filter(Boolean).join('·');
  return `<span class="speed-chip-slot"><small class="speed-config-chip">${escape(text)}</small>${nonzeroRate(config.rate)?`<small class="speed-usage">${config.estimated?'点数 ':''}${rateLabel(config.rate)}</small>`:''}</span>`;
}

function renderSpeedList(focusKey) {
  const target=document.querySelector('#speed-results');
  if (!target) return;
  const added=[...speedState.added].filter(id=>allowedCalcForm(data.species[id],speedState.scope));
  const importRole=(key,row)=>Object.hasOwn(speedRoles,key)?key:(row?.role==='team' || key.startsWith('team:'))?'team':'';
  const imports=Object.entries(speedState.imports)
    .map(([key,row])=>[key,importRole(key,row),row])
    .filter(([key,role,row])=>role && data.species[row?.id] && row.scope===speedState.scope &&
      (role!=='team' || key.startsWith(`team:${headerTeamState.loaded.speed}:`)))
    .sort(([,a],[,b])=>speedRoleOrder[a]-speedRoleOrder[b]);
  const rows=speedGroups(data,{...speedState,selected:new Set(added),stats:currentSpeedStats,top:settings.speedTop,minUsage:settings.speedMinUsage[currentSpeedStats.source]});
  const byValue=new Map(rows.map(row=>[row.value,row]));
  for (const [,role,imported] of imports) {
    const {id,value}=imported;
    if (!byValue.has(value)) byValue.set(value,{value,forms:[]});
    const {forms}=byValue.get(value);
    let form=forms.find(row=>row.id===id);
    if (!form) {form={id,entry:scopedSpecies(data,id,speedState.scope),configs:[]};forms.push(form);}
    const signature=speedSignature(imported);
    const matching=form.configs.find(row=>speedSignature(row)===signature);
    if (matching) {
      (matching.roles ||= []).push(role);
      (matching.roleEntries ||= []).push([role,imported.config.nature]);
    } else form.configs.push({...imported,roles:[role],roleEntries:[[role,imported.config.nature]]});
  }
  const sorted=[...byValue.values()].sort((a,b)=>speedState.ascending?a.value-b.value:b.value-a.value);
  const fastest=new Map();
  for (const {value,forms} of rows) for (const form of forms) {
    if (added.includes(form.id)) fastest.set(form.id,Math.max(value,fastest.get(form.id)??-1));
  }
  const pins=[...imports.map(([key,role,row])=>[key,`${speedRoles[role]}·${name(data.species[row.id])}·${row.value}`,role]),
    ...added.map(id=>[id,name(data.species[id]),''])];
  document.querySelector('#speed-added').innerHTML=pins.map(([key,label,role])=>{
    const row=role?speedState.imports[key]:null;
    const species=escape(name(data.species[row?.id || key]));
    return `<div class="speed-pin${role?' speed-pin-imported':''}"><button data-speed-jump="${escape(key)}">${role?`${speedRoles[role]}·`:''}<strong class="speed-highlight">${species}</strong>${row?`·${row.value}`:''}</button><button data-speed-remove="${escape(key)}" aria-label="删除${escape(label)}">×</button></div>`;
  }).join('');
  updateSpeedTeamBoxStates();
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
      const roleEntries=row.roleEntries || (row.roles || []).map(role=>[role,row.importedNatures?.[role]]);
      const labels=roleEntries.map(([role])=>speedRoles[role]).filter(Boolean);
      const label=[row.config.label,...labels].filter(Boolean).join(' / ');
      const names=[...new Set(roleEntries.map(([,nature])=>nature).filter(Boolean))];
      return names.length>1?roleEntries.map(([role,nature])=>[[row.config.label,speedRoles[role]].filter(Boolean).join(' / '),{...row,config:{...row.config,nature}}]):
        [[label,names.length===1?{...row,config:{...row.config,nature:names[0]}}:row]];
    });
    const speciesText=name(entry);
    const speciesHtml=scrollText(speciesText,`speed-species${highlighted?' speed-highlight':''}`,'strong');
    return `<div class="speed-line" id="${speedRowId(id,value)}"><details class="speed-entry${imported?' speed-imported':''}"><summary>${speciesHtml}<span class="speed-entry-chips">${split.map(([label,row])=>speedConfigChip(label,row)).join('')}</span>${i===0?`<b class="speed-number">${value}</b>`:''}</summary><div class="speed-configs">${split.map(([label,row])=>`<div class="speed-config"><strong>${escape(label)}</strong><div class="speed-formula">${speedFormula(row)}</div></div>`).join('')}</div></details></div>`;
  }).join('')}</div>`).join('') || '<p class="subtle">暂无符合条件的宝可梦。</p>';
  speedTail.disconnect();
  if (limit<sorted.length) speedTail.observe(target.lastElementChild);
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

function teamStats(member,scope=state.scope) {
  const entry=scopedSpecies(data,member.id,scope);
  return createCalculatorPokemon(engine.api,generationFor(scope),entry.name,{nature:member.nature,points:member.points,
    overrides:{name:entry.name,baseStats:entry.baseStats,types:entry.types,weightkg:entry.weightkg}}).rawStats;
}

let toastTimer;
function teamNotice(message,error=false) {
  const toast=document.querySelector('#team-notice');
  clearTimeout(toastTimer);
  toast.textContent=message;
  toast.classList.toggle('warn',error);
  toast.hidden=false;
  if (toast.showPopover && !toast.matches(':popover-open')) toast.showPopover();
  toastTimer=setTimeout(()=>{toast.hidePopover?.();toast.hidden=true;},4200);
}

function openTeamMember(member,scope,save) {
  teamMemberEditor={previous:state,tab:editorTab,save,snapshot:data,lockedScope:scope==='national'?scope:null};
  state={...state,scope,mode:'doubles',preferredStats:'champions',sides:member?[structuredClone(member)]:[],
    field:{weather:'',terrain:'',isGravity:false,sides:[{},{}]}};
  editorTab='0';
  document.querySelector('#calc-editor-title').textContent='编辑宝可梦';
  editor.classList.add('team-member-editor');
  refreshEngineContext();
  if (!member) {openPokemonPicker(0);return;}
  refreshMoves(state.sides[0],{preserveUnavailable:true});
  renderEditor(true);
  editor.showModal();
  renderResults([]);
  preparePokemonRecommendations(0);
}

const headerTeamIcons={
  view:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.8"/></svg>',
  load:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10m-4-4 4 4 4-4M4.5 14.5v4A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-4"/></svg>',
  remove:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="m9.5 9.5 5 5m0-5-5 5"/></svg>',
};
const headerTeamActionMeta={
  view:{label:'查看当前队伍',pressed:'false'},
  load:{label:'加载当前队伍',pressed:'false'},
  remove:{label:'移除已加载队伍',pressed:'true'},
};

function closeHeaderTeamMenu() {
  if (!headerTeamMenu || headerTeamMenu.hidden) return;
  headerTeamMenu.hidden=true;
  headerTeamTrigger?.setAttribute('aria-expanded','false');
}

function renderHeaderTeamBar() {
  if (!headerTeamTrigger || !headerTeamMenu || !headerTeamAction) return;
  const teams=teamPage.getTeams();
  if (headerTeamState.selectedId && !teams.some(team=>team.id===headerTeamState.selectedId)) headerTeamState.selectedId='';
  for (const key of ['calc','speed']) {
    if (headerTeamState.loaded[key] && !teams.some(team=>team.id===headerTeamState.loaded[key])) {
      headerTeamState.loaded[key]='';
      if (key==='calc') headerTeamState.calcSelectedSlot=null;
    }
  }
  const selected=teams.find(team=>team.id===headerTeamState.selectedId);
  const labelTrack=headerTeamTrigger.querySelector('.team-dropdown-label>span') || headerTeamTrigger.querySelector('.team-dropdown-label');
  if (labelTrack) labelTrack.textContent=selected?selected.name:'选择当前队伍';
  headerTeamTrigger.title=selected?selected.name:'选择当前队伍';
  const clearOption=selected?'<button type="button" class="team-dropdown-option team-dropdown-clear" role="option" data-header-team-option="" aria-selected="false"><span class="team-dropdown-option-name">移除当前队伍</span><small class="team-dropdown-option-time">清空</small></button>':'';
  const teamOptions=teams.map(team=>`<button type="button" class="team-dropdown-option" role="option" data-header-team-option="${escape(team.id)}" aria-selected="${team.id===headerTeamState.selectedId}">
    ${scrollText(team.name,'team-dropdown-option-name')}
    <small class="team-dropdown-option-time">${escape(teamDropdownTime.format(team.updated))}</small>
  </button>`).join('');
  headerTeamMenu.innerHTML=teams.length?`${clearOption}${teamOptions}`:'<p class="subtle team-dropdown-empty">暂无队伍</p>';
  const usageBtn=document.querySelector('header [data-page="usage"]');
  if (usageBtn) usageBtn.disabled=Boolean(data && !anyUsageBoardAvailable());
  if (!selected) {
    headerTeamAction.hidden=true;
    delete headerTeamAction.dataset.headerTeamAction;
    return;
  }
  const supportsLoad=state.page==='calc' || state.page==='speed';
  const action=!supportsLoad?'view':headerTeamState.loaded[state.page]===selected.id?'remove':'load';
  const meta=headerTeamActionMeta[action];
  headerTeamAction.hidden=false;
  headerTeamAction.dataset.headerTeamAction=action;
  headerTeamAction.innerHTML=headerTeamIcons[action];
  headerTeamAction.setAttribute('aria-label',meta.label);
  headerTeamAction.title=meta.label;
  headerTeamAction.setAttribute('aria-pressed',meta.pressed);
}

const teamCoverageSort=document.querySelector('#team-coverage-sort');
const teamPage=createTeamPage({root:app,dialog:teamWorkflow,sortDialog:teamCoverageSort,data:()=>data,
  calcEngine:()=>({generationFor,calcApi:engine.api,moveEffectiveness:engine.speed.getMoveEffectiveness}),
  championCache:()=>championCache,typeLabel:type=>typeNames[type] || type,
  escape,name,term,types,badge:sourceBadge,
  stats:teamStats,gender:(member,entry)=>{
    const sex=member.gender || (entry && lockedGender(entry));
    const [glyph,label]=genderLabels[sex] || ['—','性别未指定'];
    return `<span class="team-gender-glyph${sex==='M' || sex==='F'?` team-gender-${sex}`:''}" role="img" aria-label="${label}" title="${label}">${glyph}</span>`;
  },editMember:openTeamMember,notify:teamNotice,animate:updateResultNames,onChange:renderHeaderTeamBar,
  patchMoveMinUsage:()=>settings.patchMoveMinUsage});

renderHeaderTeamBar();

const navHistory=[];
const maxNavHistory=40;
const teamSearch=createTeamSearch({root:app,stored,data:()=>data,escape,name,filterButton,animate:updateResultNames,
  ...teamPage.searchTools,scrollText,notify:teamNotice,pick:()=>openPokemonPicker('search'),beforeDetail:()=>pushNavHistory(),
  hideUninvested:()=>settings.hideUninvestedTeams});
const isAndroidShell=/VGCCompanion\//.test(navigator.userAgent);
function viewSnapshot() {
  return {
    page:state.page,
    resourceKind:resourceState.kind,
    dexId:state.dexId,
    dexStats:Boolean(state.dexStats),
    dexNationalMoves:Boolean(state.dexNationalMoves),
    teamViewId:state.page==='search' && teamSearch.hasDetail()?'search-detail':state.page==='teams'?teamPage.viewTeamId():'',
  };
}
function sameViewSnapshot(left,right) {
  return left && right && left.page===right.page && left.resourceKind===right.resourceKind &&
    left.dexId===right.dexId && left.dexStats===right.dexStats &&
    left.dexNationalMoves===right.dexNationalMoves && left.teamViewId===right.teamViewId;
}
function pushNavHistory(snapshot=viewSnapshot()) {
  if (sameViewSnapshot(navHistory[navHistory.length-1],snapshot)) return;
  navHistory.push(snapshot);
  if (navHistory.length>maxNavHistory) navHistory.shift();
  if (!isAndroidShell) {
    try {history.pushState({vgcNav:navHistory.length},'');} catch {}
  }
}
function restoreViewSnapshot(snapshot) {
  if (!snapshot) return false;
  if (snapshot.page==='usage' && data && !anyUsageBoardAvailable()) return false;
  if (snapshot.dexId!==state.dexId) {
    dexFormOrigin=undefined;
    collapsedStats.clear();
    moveSort['dex-stat-moves']={key:'',order:0};
  }
  headerTeamState.calcSelectedSlot=null;
  state.page=snapshot.page;
  resourceState.kind=snapshot.resourceKind;
  state.dexId=snapshot.dexId;
  state.dexStats=snapshot.dexStats;
  state.dexNationalMoves=snapshot.dexNationalMoves;
  state.dexSearching=false;
  if (snapshot.page==='teams') {
    if (snapshot.teamViewId && teamPage.getTeam(snapshot.teamViewId)) teamPage.setView('show',snapshot.teamViewId);
    else teamPage.setView('list','');
  }
  render();
  window.scrollTo(0,0);
  return true;
}
function handleGlobalBack({fromPopstate=false}={}) {
  if (!fromPopstate) {
    if (app.querySelector('.team-shared-edit[open]') && teamPage.handleBack()) return true;
    for (const id of ['team-coverage-sort','launcher-color-editor','effect-picker','picker','dex-resource-detail','dex-kind-picker','calc-editor','launcher-icon-editor']) {
      const openDialog=document.getElementById(id);
      if (openDialog?.open) {openDialog.close();return true;}
    }
    if (teamWorkflow.open && teamPage.handleBack()) return true;
    for (const id of ['speed-clear-dialog','help-dialog','about-dialog','app-update-dialog','data-update-dialog','data-availability-dialog']) {
      const openDialog=document.getElementById(id);
      if (openDialog?.open) {openDialog.close();return true;}
    }
    const anyDialog=document.querySelector('dialog[open]');
    if (anyDialog) {anyDialog.close();return true;}
    if (headerTeamMenu && !headerTeamMenu.hidden) {closeHeaderTeamMenu();return true;}
    if (state.page==='dex' && resourceState.kind==='pokemon' && state.dexSearching) {
      state.dexSearching=false;
      document.querySelector('#dex-search')?.blur();
      renderDexSearch();
      return true;
    }
  }
  if (state.page==='search' && teamSearch.close()) {
    if (navHistory.at(-1)?.page==='search' && !navHistory.at(-1).teamViewId) navHistory.pop();
    return true;
  }
  if (state.page==='teams' && teamPage.handleBack()) return true;
  while (navHistory.length) {
    const previous=navHistory.pop();
    if (sameViewSnapshot(previous,viewSnapshot())) continue;
    if (restoreViewSnapshot(previous)) return true;
  }
  return false;
}
window.__vgcHandleBack=()=>handleGlobalBack();
if (!isAndroidShell) {
  window.addEventListener('popstate',()=>{handleGlobalBack({fromPopstate:true});});
}

function render() {
  if (state.page==='usage' && data && !anyUsageBoardAvailable()) state.page='dex';
  renderHeaderTeamBar();
  document.documentElement.classList.toggle('speed-page',state.page==='speed');
  document.querySelectorAll('[data-page]').forEach(button => button.setAttribute('aria-current',button.dataset.page===state.page?'page':'false'));
  if (state.page === 'dex') renderDex();
  else if (state.page === 'teams') teamPage.render();
  else if (state.page === 'search') teamSearch.render();
  else if (state.page === 'calc') renderCalc();
  else if (state.page === 'speed') renderSpeed();
  else if (state.page === 'usage') renderUsageBoard();
  else renderSettings();
}

let pickerTarget = 0;
let pickerScope = 'champions';
let speedPickerScope;
const picker = document.querySelector('#picker');
const pickerSearch = document.querySelector('#picker-search');
const pickerScopeToggle = picker.querySelector('[data-picker-scope]');
function speciesRow(id,entry,{pickAttribute,label,pressed,richName=true,statValue}) {
  const display=richName?dexName(entry):scrollText(name(entry));
  const nameCell=statValue===undefined?`<span class="picker-name">${display}</span>`:
    `<span class="picker-name has-stat"><span class="picker-name-text">${display}</span><span class="owner-stat-chip">${escape(statValue)}</span></span>`;
  return `<button type="button" class="dex-row picker-row" ${pickAttribute}="${escape(id)}"${pressed===undefined?'':` aria-pressed="${pressed}"`}><small>${String(entry.num).padStart(4,'0')}</small>${nameCell}${typeColumn(entry)}${label}</button>`;
}

function speciesRows(query, target, scope=dexScope()) {
  const inDex = target === 'dex';
  const dexFiltered = inDex || target === 'defaultDex';
  const hideBattle = dexFiltered && settings.hideBattleForms;
  const repOf = id => dexFiltered ? dexRepresentativeId(id, scope) : deduplicateId(id, scope);
  const q = fold(query);
  const hits = new Set();
  for (const [id,entry] of ordered) {
    if (hideBattle && isBattleOnlyForm(data, id, entry)) continue;
    const number = /^#?\d+$/.test(q) && Number(q.replace('#','')) === entry.num;
    if (!q || number || fold(`${name(entry)} ${entry.name}`).includes(q)) hits.add(repOf(id));
  }
  const result = ordered.filter(([id,entry]) =>
    hits.has(id) &&
    repOf(id) === id &&
    (!hideBattle || !isBattleOnlyForm(data, id, entry)) &&
    (typeof target==='number'?allowedCalcForm(entry,scope):scope==='national' || entry.champions),
  );
  if (!inDex) result.sort(([,a],[,b]) => Number(b.champions)-Number(a.champions));
  const selected = inDex ? state.dexId : target==='defaultDex'?settings.defaultDexId:state.sides[target]?.id;
  const pickAttribute = inDex ? 'data-dex-pick' : 'data-picked';
  return result.map(([id,entry])=>speciesRow(id,entry,{pickAttribute,richName:inDex,
    label:typeof target==='number'?calcSpeciesBadge(entry,true):sourceBadge(entry.champions?'champions':'national',entry,!inDex && entry.champions && !entry.legal[state.mode]),
    pressed:target==='search'?teamSearch.selected.has(id):target==='speed'?speedState.added.has(id):selected===id})).join('') || '<p>没有匹配的宝可梦。</p>';
}

function pickerList(query) {
  const results=document.querySelector('#picker-results');
  pickerScopeToggle.disabled=Boolean(typeof pickerTarget==='number'?loadedScope('calc'):pickerTarget==='speed' && loadedScope('speed'));
  pickerScopeToggle.textContent=calcChoices.scope[pickerScope];
  pickerScopeToggle.setAttribute('aria-label',scopeToggleLabel(pickerScope));
  results.innerHTML=speciesRows(query,pickerTarget,pickerScope);
  mountList(results,{scroller:results});
  results.scrollTop=0;
}

function openPokemonPicker(target) {
  pickerTarget=target;
  pickerScope=target==='search'?'champions':target==='speed'?speedPickerScope || speedState.scope:target==='defaultDex'?dexScope():state.scope;
  pickerSearch.value='';
  pickerList('');
  picker.showModal();
  pickerSearch.focus();
}

function renderDexSearch() {
  const results = document.querySelector('#dex-search-results');
  if (!results) return;
  results.hidden = !state.dexSearching;
  if (!results.hidden) {
    results.innerHTML = speciesRows(state.dexQuery, 'dex');
    mountList(results,{scroller:results});
    results.scrollTop = 0;
  }
}

function selectDex(id) {
  dexFormOrigin = undefined;
  if (id!==state.dexId) {
    pushNavHistory();
    collapsedStats.clear();
    moveSort['dex-stat-moves']={key:'',order:0};
  }
  delete state.dexContext.scope;
  state.dexId = id;
  rememberDexSpecies(id);
  state.dexQuery = '';
  state.dexSearching = false;
  const search = document.querySelector('#dex-search');
  search.value = '';
  search.blur();
  document.querySelector('#dex-detail').innerHTML = dexDetail();
  renderDexSearch();
}

function openDexStats(id,context) {
  dexFormOrigin = undefined;
  if (state.page!=='dex' || resourceState.kind!=='pokemon' || state.dexId!==id || !state.dexStats) pushNavHistory();
  if (id!==state.dexId) {
    collapsedStats.clear();
    moveSort['dex-stat-moves']={key:'',order:0};
  }
  state.dexId=id;
  rememberDexSpecies(id);
  state.dexStats=true;
  state.dexContext={...context};
  state.dexQuery='';
  state.dexSearching=false;
  state.page='dex';
  resourceState.kind='pokemon';
  render();
  window.scrollTo(0,0);
}

function paintVisibleStats() {
  renderHeaderTeamBar();
  if (state.page==='speed') renderSpeed();
  if (state.page==='usage') {
    if (!anyUsageBoardAvailable()) {state.page='dex';render();return;}
    if (state.board.source==='champions') renderUsageBoard();
  }
  if (state.page==='dex' && resourceState.kind==='pokemon') {
    const statsBtn=document.querySelector('[data-dex-stats]');
    const available=canOpenDexStats(state.dexId);
    if (statsBtn) statsBtn.disabled=!available;
    if (state.dexStats) {
      if (!available) {state.dexStats=false;document.querySelector('#dex-detail').innerHTML=dexDetail();}
      else if (state.dexContext.source==='champions') {
        const container=document.querySelector('#dex-statistics');
        if (container) container.innerHTML=dexStatistics();
      }
    }
  }
  if (state.page==='calc' || teamMemberEditor) {
    state.sides.forEach(side=>refreshMoves(side,{preserveUnavailable:Boolean(teamMemberEditor)}));
    const focused=document.activeElement;
    // Keep the active input intact while a background request finishes.
    if (editor.open && !focused?.matches('input, select') && !effectPicker.open) renderEditor();
    if (!teamMemberEditor && state.page==='calc') {
      const statsChoice=app.querySelector('.calc-settings [data-choice-key="preferredStats"]');
      if (statsChoice) statsChoice.outerHTML=battleFilterButton('config','preferredStats');
    }
    renderResults();
  }
  renderSyncStatus();
}

function loadChampion(mode,key='ranking',force=false,quiet=false) {
  const cache=championCache[mode];
  const ranking=key==='ranking';
  const storedEntry=ranking?cache.ranking:cache.details[key];
  const token=`${mode}/${key}`;
  if (championPending.has(token)) return championPending.get(token);
  if (!force && storedEntry && (ranking || sameChampionReport(storedEntry,cache.ranking))) return Promise.resolve();
  championErrors.delete(token);
  const task=(async()=>{
    try {
      if (ranking) {
        mergeChampionCache(cache,{ranking:await championRankings(request,mode)});
      } else {
        const entry=await championCacheEntry(request,mode,key,data,cache.ranking);
        if (!sameChampionReport(entry,cache.ranking)) return;
        cache.details[key]=entry;
      }
      await stored(cache,`champions/${mode}`).catch(()=>{throw new Error('离线缓存写入失败');});
    } catch (err) {
      championErrors.set(token,err.status===404 || err.message==='HTTP 404'?'本赛季暂无该宝可梦的冠军统计。':`冠军数据获取失败（${err.message}）`);
      throw err;
    } finally {
      championPending.delete(token);
      if (!quiet) paintVisibleStats();
    }
  })();
  championPending.set(token,task);
  return task;
}

async function syncChampionMode(mode) {
  const cache=championCache[mode];
  const previous=cache.ranking;
  await loadChampion(mode,'ranking',true,true);
  const ids=[...championPresetIds(data,mode,cache.ranking,[state.dexId,...state.sides.map(side=>side.id)])];
  const result=await syncChampionDetails({
    request,mode,snapshot:data,ranking:cache.ranking,cache,ids,concurrency:4,
    onProgress:({done,total})=>{
      syncState.message=`正在更新 冠军实机 ${modes[mode]}（${done}/${total}）…`;
      renderDataUpdate();
      renderDataAvailabilityDialog();
    },
    onCheckpoint:current=>stored(current,`champions/${mode}`).catch(()=>{}),
  });
  await stored(cache,`champions/${mode}`).catch(()=>{throw new Error('离线缓存写入失败');});
  return {mode,total:ids.length,cached:ids.filter(id=>sameChampionReport(cache.details[id],cache.ranking)).length,
    failed:result.failed.length,changed:previous!==cache.ranking || result.fetched>0};
}

function requestVisibleStats() {
  if (!data) return;
  const page=state.page;
  const context=page==='usage'?state.board:page==='dex' && state.dexStats?state.dexContext:null;
  if (context?.source!=='champions' || (page==='dex'?dexStatsScope():context.scope)==='national') return;
  const {mode}=context;
  const ids=(page==='dex'?[state.dexId].filter(id=>data.species[id].champions):[]).map(championSpecies);
  const ranking=loadChampion(mode,'ranking',true).catch(()=>{});
  if (ids.length) ranking.then(()=>{
    for (const id of new Set(ids)) loadChampion(mode,id,true).catch(()=>{});
    paintVisibleStats();
  });
  paintVisibleStats();
}

document.addEventListener('click', event => {
  if (headerTeamMenu && !headerTeamMenu.hidden && !event.target.closest('#header-team-dropdown')) closeHeaderTeamMenu();
  if (state.page==='dex' && state.dexSearching && !event.target.closest('.dex-lookup')) {
    state.dexSearching=false;
    document.querySelector('#dex-search')?.blur();
    renderDexSearch();
  }
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const d = button.dataset;
  if (d.availabilityResync!==undefined) {
    const {issues}=evaluateDataAvailability({snapshot:data,championCache,engine});
    const targets=syncSourcesForIssues(issues,Object.keys(syncSources));
    if (!targets.length) return;
    availabilityDialogState.synced=true;
    void syncData(targets,'availability');
    return;
  }
  if (button.id==='header-team-trigger') {
    const nextOpen=headerTeamMenu.hidden;
    headerTeamMenu.hidden=!nextOpen;
    headerTeamTrigger.setAttribute('aria-expanded',String(nextOpen));
    return;
  }
  if (d.headerTeamOption!==undefined) {
    headerTeamState.selectedId=d.headerTeamOption;
    closeHeaderTeamMenu();
    if (!headerTeamState.selectedId) {
      headerTeamState.loaded.calc='';
      headerTeamState.loaded.speed='';
      headerTeamState.calcSelectedSlot=null;
    }
    if (!headerTeamState.selectedId && (state.page==='calc' || state.page==='speed')) render();
    else renderHeaderTeamBar();
    headerTeamTrigger?.focus({preventScroll:true});
    return;
  }
  if ('showdownAccount' in d) {showdownSession.open();return;}
  if ('showdownCheck' in d) {void showdownSession.check();return;}
  if (state.page==='search' && teamSearch.hasDetail() && ('publicBack' in d || d.page==='search')) {
    if (!isAndroidShell && navHistory.at(-1)?.page==='search') history.back();
    else handleGlobalBack();
    return;
  }
  if (state.page==='search' && app.contains(button)) {teamSearch.click(button);return;}
  if (d.page) {
    closeHeaderTeamMenu();
    if (d.page!==state.page) pushNavHistory();
    headerTeamState.calcSelectedSlot=null;
    state.page=d.page;
    if (d.page==='teams' && data) teamPage.showList();
    if (data || d.page==='settings') render();
    window.scrollTo(0,0);
    return;
  }
  if (d.autoSync) {openSyncPolicy(d.autoSync);return;}
  if (d.policy) {
    const key=syncPolicyDialog.dataset.source;
    syncPolicyDialog.close();
    if (settings.syncPolicies[key]===d.policy) return;
    settings.syncPolicies[key]=d.policy;
    saveSettings();
    renderSyncStatus();
    if (d.policy!=='off') syncPort?.postMessage(JSON.stringify({type:'permission'}));
    scheduleSync();
    return;
  }
  if (d.sync) {void syncData(d.sync==='all'?Object.keys(syncSources):[d.sync],'manual');return;}
  if (d.checkUpdate!==undefined) {void checkAppUpdate();return;}
  if (d.openHelp!==undefined) {
    const help=document.querySelector('#help-dialog');
    help.querySelectorAll('details[open]').forEach(question=>{question.open=false;});
    help.showModal();
    return;
  }
  if (d.openAbout!==undefined) {document.querySelector('#about-dialog').showModal();return;}
  if (!data) return;
  if (d.headerTeamAction) {
    const selectedId=headerTeamState.selectedId;
    if (!selectedId || !teamPage.getTeam(selectedId)) return;
    if (d.headerTeamAction==='view') {
      if (state.page!=='teams' || teamPage.viewTeamId()!==selectedId) pushNavHistory();
      state.page='teams';
      teamPage.openTeam(selectedId);
      render();
      window.scrollTo(0,0);
      return;
    }
    if (state.page==='calc' || state.page==='speed') {
      headerTeamState.loaded[state.page]=d.headerTeamAction==='load'?selectedId:'';
      if (state.page==='calc') headerTeamState.calcSelectedSlot=null;
      render();
      return;
    }
  }
  if (d.calcTeamMember!==undefined) {
    const slot=Number(d.calcTeamMember);
    headerTeamState.calcSelectedSlot=headerTeamState.calcSelectedSlot===slot?null:slot;
    updateCalcTeamSelection();
    return;
  }
  if (d.speedTeamMember!==undefined) {
    const team=teamPage.getTeam(headerTeamState.loaded.speed);
    if (team) toggleSpeedTeamMember(team,Number(d.speedTeamMember));
    return;
  }
  if (button.id==='dex-kind') {
    dexKindPicker.querySelector('.dex-kind-options').innerHTML=Object.entries(dexKinds).map(([key,label])=>
      `<button type="button" class="effect-option" data-dex-kind="${key}" aria-pressed="${key===resourceState.kind}">${label}</button>`).join('');
    dexKindPicker.showModal();
    dexKindPicker.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    return;
  }
  if (d.dexKind && Object.hasOwn(dexKinds,d.dexKind)) {
    dexKindPicker.close();
    if (d.dexKind!==resourceState.kind) {
      pushNavHistory();
      resourceState.kind=d.dexKind;
      state.dexSearching=d.dexKind==='pokemon' && Boolean(fold(state.dexQuery));
      renderDex();
    }
    return;
  }
  if (d.allSpecies && data.species[d.allSpecies]) {
    if (state.page!=='dex' || resourceState.kind!=='pokemon' || state.dexId!==d.allSpecies || state.dexStats) pushNavHistory();
    dexFormOrigin=undefined;
    collapsedStats.clear();
    moveSort['dex-stat-moves']={key:'',order:0};
    resourceState.kind='pokemon';
    Object.assign(state,{page:'dex',dexId:d.allSpecies,dexStats:false,dexSearching:false});
    rememberDexSpecies(d.allSpecies);
    render();
    window.scrollTo(0,0);
    return;
  }
  if (d.teamSaveMember!==undefined && teamMemberEditor && state.sides[0]) {
    const draft=state.sides[0];
    const {id,ability,item,nature,gender,level,points,moves,teraType,extras,formOrigin}=draft;
    const notice=teamMemberEditor.save({id,ability,item,nature,gender,level,points,moves,teraType,extras,formOrigin},state.scope);
    if (notice!==false) {editor.close();if (typeof notice==='string' && notice) teamNotice(notice);}
    return;
  }
  if (state.page==='teams' && app.contains(button) && teamPage.click(button)) return;
  if (d.pokemonScope!==undefined) {
    setCalcScope(otherDexScope(state.scope));
    renderCalc();
    editorContent.querySelector('[data-pokemon-scope]')?.focus({preventScroll:true});
    return;
  }
  if (d.switchResultForm!==undefined) {
    const i=Number(d.switchResultForm);
    const targetId=resultFormSwitch(state.sides[i]);
    if (targetId) switchResultForm(i,targetId);
    return;
  }
  if (d.useMechanic) {
    setResultMechanic(d.side,d.useMechanic,button.getAttribute('aria-pressed')!=='true');
    return;
  }
  if (d.resourceSpecies && data.species[d.resourceSpecies]) {
    dexResourceDetail.close();
    if (state.page!=='dex' || resourceState.kind!=='pokemon' || state.dexId!==d.resourceSpecies || state.dexStats) pushNavHistory();
    dexFormOrigin=undefined;
    collapsedStats.clear();
    moveSort['dex-stat-moves']={key:'',order:0};
    resourceState.kind='pokemon';
    Object.assign(state,{page:'dex',dexId:d.resourceSpecies,dexStats:false,dexSearching:false,
      dexNationalMoves:settings.showNational});
    rememberDexSpecies(d.resourceSpecies);
    render();
    window.scrollTo(0,0);
    return;
  }
  if (d.togglePreset!==undefined) {
    const i=Number(d.togglePreset);
    const collapsed=collapsedPresets();
    const open=collapsed.delete(i);
    if (!open) collapsed.add(i);
    button.setAttribute('aria-expanded',String(open));
    document.getElementById(`recommended-${i}`).hidden=!open;
    return;
  }
  if (d.choiceGroup && !button.disabled) {
    const {choiceGroup:group,choiceKey:key}=d;
    if (d.cycleChoice!==undefined) {
      const focusRoot=editorContent.contains(button)?editorContent:app;
      const {choices,value,apply,disabled}=calcChoice(group,key);
      if (disabled || !choices.length) return;
      const index=choices.findIndex(([current])=>current===value);
      apply(choices[(index+1)%choices.length][0]);
      if (group==='dex-stats') document.querySelector('#dex-statistics').innerHTML=dexStatistics();
      else if (group==='board-stats') renderUsageBoard();
      else renderCalc();
      focusRoot.querySelector(`[data-choice-group="${group}"][data-choice-key="${key}"]`)?.focus({preventScroll:true});
      return;
    }
    const target={group,key,i:d.side===undefined?undefined:Number(d.side),slot:d.slot===undefined?undefined:Number(d.slot),
      fromResults:Boolean(button.closest('#results'))};
    const {label}=calcChoice(group,key,target.i,target.slot);
    openEffectPicker(target,`选择${label}`);
    return;
  }
  if (d.calcChoice!==undefined && effectTarget?.group) {
    const {group,key,i,slot,fromResults}=effectTarget;
    const choice=calcChoice(group,key,i,slot);
    const selected=choice.choices.find(([value])=>String(value)===d.calcChoice);
    if (!selected || choice.disabled) return;
    choice.apply(selected[0]);
    effectPicker.close();
    renderCalc();
    const root=fromResults?document.querySelector('#results'):editorContent;
    const selector=`[data-choice-group="${group}"][data-choice-key="${key}"]${i===undefined?'':`[data-side="${i}"]`}${slot===undefined?'':`[data-slot="${slot}"]`}`;
    root?.querySelector(selector)?.focus({preventScroll:true});
    return;
  }
  if (d.dexNational!==undefined) {
    delete state.dexContext.scope;
    settings.showNational = !settings.showNational;
    applySettings();
    return;
  }
  if (d.dexPick) {selectDex(d.dexPick);return;}
  if (d.ownerSort && activeOwnerContext) {
    const key=d.ownerSort;
    const defaultOrder=Number(d.defaultOrder) || -1;
    ownerSort.order=nextSortOrder(ownerSort,key,defaultOrder);
    ownerSort.key=key;
    for (const control of document.querySelectorAll('#dex-resource-content [data-owner-sort]')) {
      const direction=ownerSort.key===control.dataset.ownerSort?ownerSort.order:0;
      control.dataset.order=direction;
      control.setAttribute('aria-pressed',String(Boolean(direction)));
    }
    const list=document.querySelector('#owner-results');
    if (list) {
      const {catalog,table,resource}=activeOwnerContext;
      list.innerHTML=resourceOwnerRows(catalog,table,resource);
      list.scrollTop=0;
    }
    return;
  }
  if (d.poolSort) {
    const {poolSort:key,sortTarget:target}=d;
    const sort=moveSort[target];
    sort.order=nextSortOrder(sort,key,-1);
    sort.key=key;
    if (target==='dex-stat-moves') {
      document.querySelector('#dex-statistics').innerHTML=dexStatistics();
      document.querySelector(`[data-sort-target="dex-stat-moves"][data-pool-sort="${key}"]`)?.focus({preventScroll:true});
      return;
    }
    for (const control of document.querySelectorAll(`[data-sort-target="${target}"]`)) {
      const direction=moveSortDirection(target,control.dataset.poolSort);
      control.dataset.order=direction;
      control.setAttribute('aria-pressed',String(Boolean(direction)));
    }
    if (target==='effect-choices' && effectTarget?.key==='move') {
      renderMoveChoices(effectTarget.i,effectTarget.slot);
      effectChoices.scrollTop=0;
      return;
    }
    if (target==='resource-list') {paintResourceList();return;}
    document.getElementById(target).innerHTML=target==='pool'?
      moveTable(data.species[state.dexId],document.querySelector('#pool-filter').value):resourceRows();
    return;
  }
  if (d.dexPool!==undefined) {
    state.dexNationalMoves=!state.dexNationalMoves;
    const entry=data.species[state.dexId];
    const count=(state.dexNationalMoves?entry.national?.pool:entry.pool)?.length || 0;
    const filter=document.querySelector('#pool-filter');
    filter.disabled=!count;
    document.querySelector('[data-pool-count]').textContent=count;
    const poolChoice=dexPoolChoice(entry);
    button.textContent=poolChoice.current;
    button.setAttribute('aria-label',poolChoice.label);
    document.querySelector('#pool').innerHTML=moveTable(entry,filter.value);
    return;
  }
  if (d.dexFormSwitch) {
    switchDexForm(d.dexFormSwitch);
    return;
  }
  if (d.dexStats!==undefined) {
    if (!state.dexStats) pushNavHistory();
    delete state.dexContext.scope;
    state.dexStats=!state.dexStats;
    document.querySelector('#dex-detail').innerHTML=dexDetail();
    document.querySelector('[data-dex-stats]').focus({preventScroll:true});
    return;
  }
  if (d.openStats) {openDexStats(d.openStats,state.page==='usage'?state.board:state.dexContext);return;}
  if (d.retryStats!==undefined) {requestVisibleStats();return;}
  if (d.themeOption) {settings.theme=d.themeOption;applySettings();renderSettings();document.querySelector(`[data-theme-option="${d.themeOption}"]`)?.focus();}
  if (d.defaultDexMode && Object.hasOwn(defaultDexModes,d.defaultDexMode)) {
    settings.defaultDexMode=d.defaultDexMode;
    if (d.defaultDexMode==='fixed' && !data?.species[settings.defaultDexId]) {
      settings.defaultDexId=data?.species[state.dexId]?state.dexId:defaultDexSpecies;
    }
    saveSettings();
    renderSettings();
    document.querySelector(`[data-default-dex-mode="${d.defaultDexMode}"]`)?.focus({preventScroll:true});
    return;
  }
  if (d.pickDefaultDex!==undefined) {openPokemonPicker('defaultDex');return;}
  if (d.swap !== undefined) {
    state.sides.reverse();
    state.field.sides.reverse();
    const priority=state.field.environmentPriority ||= {};
    for (const key of Object.keys(environments)) priority[key]=1-(priority[key] ?? 1);
    renderCalc();
  }
  if (d.editor !== undefined) {
    if (button.closest('#calc-main-tabs') && d.editor!=='environment' && headerTeamState.calcSelectedSlot!==null) {
      const team=teamPage.getTeam(headerTeamState.loaded.calc);
      const member=team?.members?.[headerTeamState.calcSelectedSlot];
      if (member) {loadTeamMemberIntoCalc(member,Number(d.editor));return;}
    }
    if (d.editor==='environment') headerTeamState.calcSelectedSlot=null;
    editorTab=d.editor;
    renderEditor(true);
    if (!editor.open) editor.showModal();
    document.querySelector(`#editor-tabs [data-editor="${editorTab}"]`).focus({preventScroll:true});
    renderResults();
    if (editorTab!=='environment') preparePokemonRecommendations(Number(editorTab));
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
  if (d.envEffect && fieldGroupKeys(effectTarget?.key).includes(d.envEffect) && fieldGroupOrder.includes(effectTarget?.key) && !fieldUnavailable(d.envEffect)) {
    const {key}=effectTarget;
    state.field[d.envEffect]=!state.field[d.envEffect];
    renderEffectChoices();
    effectChoices.querySelector(`[data-env-effect="${d.envEffect}"]`)?.focus({preventScroll:true});
    const summary=editorContent.querySelector(`[data-env-picker="${key}"] strong`);
    if (summary) summary.textContent=fieldGroupSummary(key);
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
  if (d.moveChoice!==undefined && effectTarget?.key==='move' && !button.disabled) {
    const {i,slot,fromResults}=effectTarget;
    const side=state.sides[i];
    const overrides=teamMemberEditor?side.moves:currentMoveOverrides(side);
    if (!teamMemberEditor) Object.assign(overrides,side.moves);
    const matching=d.moveChoice?side.moves.indexOf(d.moveChoice):-1;
    if (matching!==-1 && matching!==slot) overrides[matching]=side.moves[slot];
    overrides[slot]=d.moveChoice;
    refreshMoves(side,{preserveUnavailable:Boolean(teamMemberEditor)});
    effectPicker.close();
    renderCalc();
    const root=fromResults?app.querySelector('#results'):editorContent;
    root?.querySelector(`[data-side="${i}"][data-calc-move="${slot}"]`)?.focus({preventScroll:true});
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
    if (key==='item' && side.item!==d.effectChoice) {
      side.zOn=false;
      const itemKeys=Object.keys(engine.controls[generation.num].moveCounterItems);
      for (const values of Object.values(side.moveCounters || {})) {
        for (const counter of itemKeys) delete values[counter];
      }
    }
    if (key==='condition' && side.condition!==d.effectChoice) {
      for (const [id] of activeCounters(side,'Pokemon')) delete side[id];
    }
    side[key]=d.effectChoice;
    if (abilityChanged && !teamMemberEditor) updateAutomaticEnvironment(i);
    effectPicker.close();
    renderCalc();
    document.querySelector(`[data-side="${i}"][data-effect-picker="${key}"]`)?.focus({preventScroll:true});
  }
  if (d.picker !== undefined) {
    openPokemonPicker(d.picker==='speed'?'speed':Number(d.picker));
  }
  if (d.pickerScope!==undefined) {
    if (pickerScopeToggle.disabled) return;
    pickerScope=otherDexScope(pickerScope);
    if (pickerTarget==='speed') speedPickerScope=pickerScope;
    pickerList(pickerSearch.value);
    return;
  }
  if (d.picked) {
    if (pickerTarget==='search') {picker.close();teamSearch.select(d.picked);return;}
    if (pickerTarget==='speed') {picker.close();speedState.scope=pickerScope;addSpeedSpecies(d.picked,pickerScope);renderSpeed();return;}
    if (pickerTarget==='defaultDex') {
      settings.defaultDexMode='fixed';
      settings.defaultDexId=d.picked;
      saveSettings();
      picker.close();
      if (state.page==='settings') renderSettings();
      document.querySelector('[data-pick-default-dex]')?.focus({preventScroll:true});
      return;
    }
    setCalcScope(pickerScope);
    if (state.scope!==pickerScope) return;
    if (teamMemberEditor) {
      const member=state.sides[pickerTarget];
      const forms=member && data.battleForms?.[state.scope]?.[member.id];
      const reuseOrigin=Boolean(forms?.includes(d.picked));
      state.sides[pickerTarget]=reuseOrigin?startingTeamMember(data,{...member,formOrigin:{id:d.picked}},state.scope).member:
        teamMember(data,d.picked,{...defaultPokemonEffects(d.picked),gender:pokemonGender(calcEntry(d.picked))});
      refreshMoves(state.sides[pickerTarget],{preserveUnavailable:true,fillEmpty:!reuseOrigin});
    } else state.sides[pickerTarget]=newSide(d.picked);
    picker.close();
    if (!teamMemberEditor) updateAutomaticEnvironment(pickerTarget);
    renderCalc();
    if (teamMemberEditor && !editor.open) editor.showModal();
    preparePokemonRecommendations(pickerTarget);
    document.querySelector(`[data-picker="${pickerTarget}"]`)?.focus({preventScroll:true});
  }
  if (d.preset !== undefined) {
    const side=state.sides[d.side];
    const {natures,spreads,joint}=selectedPokemonPresets(side);
    if (d.presetKind==='nature') {
      if (!natures[d.preset]) return;
      side.nature=natures[d.preset][0];
    }
    else {
      const preset=(d.presetKind==='points'?spreads:joint)[d.preset];
      if (!preset) return;
      side.points={...preset.points};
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
  if ('speedAdaptive' in d) {
    speedState.adaptive=!speedState.adaptive;
    refreshSpeedControls('[data-speed-adaptive]');
    return;
  }
  if ('speedRanges' in d) {
    fillSpeedRanges(speedState.ranges);
    rangeDialog.showModal();
    return;
  }
  if ('speedDefaults' in d) {fillSpeedRanges(defaultSpeedRanges);return;}
  if ('speedScope' in d) {
    if (loadedScope('speed')) return;
    speedState.scope=otherDexScope(speedState.scope);
    speedPickerScope=speedState.scope;
    refreshSpeedControls('[data-speed-scope]');
    return;
  }
  if ('speedUsage' in d) {
    speedState.topOnly=!speedState.topOnly;
    refreshSpeedControls('[data-speed-usage]');
    return;
  }
  if ('speedItems' in d) {
    renderSpeedItems();
    speedItemsDialog.showModal();
    return;
  }
  if ('speedStats' in d) {
    updateSpeedStatsDialog();
    speedStatsDialog.showModal();
    return;
  }
  if (d.speedSource || d.speedMode) {
    const {choices,source,mode}=currentSpeedStats;
    const available=choices.filter(choice=>choice.source===(d.speedSource || source));
    const next=available.find(choice=>choice.mode===(d.speedMode || mode)) || available[0];
    if (!next || next.source===source && next.mode===mode) return;
    speedState.source=next.source;
    speedState.mode=next.mode;
    speedState.expanded=false;
    renderSpeed();
    return;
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
  if (d.speedImport!==undefined) {importSpeedSides();renderSpeed();return;}
  if (d.speedJump) renderSpeedList(d.speedJump);
  if (d.speedRemove) {
    if (Object.hasOwn(speedState.imports,d.speedRemove)) delete speedState.imports[d.speedRemove];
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
});

document.addEventListener('toggle',event=>{
  const title=event.target.dataset?.statSection;
  if (!title || !event.target.isConnected) return;
  if (event.target.open) collapsedStats.delete(title);
  else collapsedStats.add(title);
},true);
document.addEventListener('contextmenu',event=>{
  if (!event.target.closest?.('#team-text-import textarea')) event.preventDefault();
});
document.addEventListener('copy',event=>{if (!event.target.closest?.('#team-text-import,.team-export-field')) event.preventDefault();});

document.addEventListener('focusin', event => {
  if (!data || event.target.id!=='dex-search' || state.dexSearching) return;
  state.dexSearching = true;
  renderDexSearch();
});

document.addEventListener('keydown', event => {
  if (event.key==='Escape' && headerTeamMenu && !headerTeamMenu.hidden && !event.isComposing) {
    closeHeaderTeamMenu();
    headerTeamTrigger?.focus({preventScroll:true});
    return;
  }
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
  if (e.id==='owner-filter' && activeOwnerContext) {
    ownerFilter=e.value;
    const list=document.querySelector('#owner-results');
    if (list) {
      const {catalog,table,resource}=activeOwnerContext;
      list.innerHTML=resourceOwnerRows(catalog,table,resource);
      list.scrollTop=0;
    }
  }
  if (e.id==='resource-search') {
    state.dexQuery=e.value;
    paintResourceList();
  }
  if (e.id==='picker-search') pickerList(e.value);
  if (e===effectSearch) {renderEffectChoices();effectChoices.scrollTop=0;}
  if (e.dataset.key==='hp') {state.sides[e.dataset.side].hp=Number(e.value); renderResults();}
  if (e.dataset.point) {
    const side=state.sides[e.dataset.side];
    setInvestment(side,e.dataset.point,e.value);
    renderResults();
  }
});

document.addEventListener('change', event => {
  const e=event.target;
  if (e.id==='data-availability-dismiss') {
    applyDismissedAvailability(e.checked);
    return;
  }
  if (e.id==='min-usage') {
    settings.minUsage=e.value.trim()===''?settings.minUsage:usageThreshold(e.value);
    e.value=settings.minUsage;
    if (data) state.sides.forEach(side=>refreshMoves(side));
    applySettings();
    return;
  }
  if (e.id==='night-mode') {settings.nightMode=e.checked;applyAppearance();saveSettings();return;}
  if (e.id==='type-icons') {settings.typeIcons=e.checked;applySettings();return;}
  if (e.id==='stellar-icons') {settings.stellarIcons=e.checked;applySettings();return;}
  if (e.id==='hide-battle-forms') {settings.hideBattleForms=e.checked;applySettings();return;}
  if (e.id==='hide-duplicate-species') {settings.hideDuplicateSpecies=e.checked;applySettings();return;}
  if (e.id==='hide-status-moves') {settings.hideStatusMoves=e.checked;saveSettings();return;}
  if (e.id==='patch-move-min-usage') {
    settings.patchMoveMinUsage=e.value.trim()===''?settings.patchMoveMinUsage:usageThreshold(e.value);
    e.value=settings.patchMoveMinUsage;
    saveSettings();
    return;
  }
  if (e.id==='hide-uninvested-teams') {settings.hideUninvestedTeams=e.checked;saveSettings();return;}
  if (e.id==='speed-top' || Object.hasOwn(settings.speedMinUsage,e.dataset.speedMin)) {
    const source=e.dataset.speedMin;
    if (source) {
      if (e.value!=='') settings.speedMinUsage[source]=usageThreshold(e.value);
      e.value=settings.speedMinUsage[source];
    } else {
      if (e.value!=='') settings.speedTop=positiveInteger(e.value,Number(e.max));
      e.value=settings.speedTop;
    }
    saveSettings();
    return;
  }
  if (e.hasAttribute('data-national')) {
    delete state.dexContext.scope;
    settings.showNational=e.checked;
    applySettings();
    return;
  }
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
  if (d.effect && sideInputs[d.effect]) {
    state.field.sides[d.side][d.effect]=sideInputs[d.effect].kind==='number'?Number(value):value;
  } else if (d.field && fieldInputs[d.field]) {
    state.field[d.field]=fieldInputs[d.field].kind==='number'?Number(value):value;
  }
  else if (d.point) e.value=investment(side)[d.point];
  else return;
  renderResults();
});

function restoreTeamEditor() {
  const {previous,tab,snapshot}=teamMemberEditor;
  teamMemberEditor=null;
  state=previous;
  editorTab=tab;
  editor.classList.remove('team-member-editor');
  editor.querySelector('[data-team-save-member]').hidden=true;
  document.querySelector('#calc-editor-title').textContent='对战设置';
  refreshEngineContext();
  if (data===snapshot) return false;
  reconcileSides();
  return true;
}

picker.addEventListener('close',()=>{
  if (!picker.open && teamMemberEditor && !editor.open && !state.sides.length) {
    editorContent.replaceChildren();
    if (restoreTeamEditor()) render();
  }
});

editor.addEventListener('close',()=>{
  if (editor.open) return;
  editorContent.replaceChildren();
  if (teamMemberEditor) {
    restoreTeamEditor();
    render();
    return;
  }
  document.querySelector(`#calc-main-tabs [data-editor="${editorTab}"]`)?.focus({preventScroll:true});
});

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
      transaction.onabort=()=>reject(transaction.error || new Error('本地缓存事务已取消'));
    });
  } finally {db.close();}
}

async function request(url, options) {
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000),...options});
  if (!response.ok) {
    const problem=await response.json().catch(()=>null);
    const error=new Error(problem?.error || `HTTP ${response.status}`);
    error.status=response.status;
    throw error;
  }
  return response.json();
}

const appUpdateDialog=document.querySelector('#app-update-dialog');
const appVersion=__APP_VERSION__;
const releasePage='https://github.com/Inalian/VGCapp/releases';
const releaseVersion=/^v?((\d{1,6})\.(\d{1,6})\.(\d{1,6}))$/;
let checkingAppUpdate=false;

async function checkAppUpdate() {
  if (!appUpdateDialog.open) appUpdateDialog.showModal();
  if (checkingAppUpdate) return;
  checkingAppUpdate=true;
  const status=appUpdateDialog.querySelector('[data-update-status]');
  const retry=appUpdateDialog.querySelector('[data-check-update]');
  const download=appUpdateDialog.querySelector('[data-update-download]');
  const releases=appUpdateDialog.querySelector('[data-update-releases]');
  appUpdateDialog.querySelector('[data-current-version]').textContent=appVersion;
  retry.hidden=download.hidden=releases.hidden=true;
  releases.href=releasePage;
  status.textContent='正在检查 GitHub 发布…';
  try {
    let release, websiteOnly=false;
    try {
      release=await request('/upstream/app-release',{signal:AbortSignal.timeout(8000)});
      if (!releaseVersion.test(release?.tag_name) || release.draft || release.prerelease) throw new Error('Invalid release');
    } catch {
      release=await request('/upstream/app-release-tag',{signal:AbortSignal.timeout(12000)});
      websiteOnly=true;
    }
    const latest=releaseVersion.exec(release?.tag_name);
    if (!latest) throw new Error('Invalid release tag');
    const installed=appVersion.split('.').map(Number);
    const difference=latest.slice(2).map((part,i)=>Number(part)-installed[i]).find(Boolean) || 0;
    if (difference<=0) {
      status.textContent='当前已是最新版本。';
      return;
    }

    releases.href=releasePage+'/tag/'+release.tag_name;
    if (websiteOnly) {
      status.textContent='发现新版本 '+latest[1]+'。请在 GitHub 发布页下载 APK 后确认安装。';
      releases.hidden=false;
      return;
    }

    const expectedName='vgc-companion-'+latest[1]+'.apk';
    const downloadRoot=releasePage+'/download/'+release.tag_name+'/';
    const assets=(Array.isArray(release.assets)?release.assets:[]).filter(asset=>
      /^vgc-companion[-a-z0-9._]*\.apk$/i.test(asset?.name) && asset.browser_download_url===downloadRoot+asset.name);
    const apk=assets.find(asset=>asset.name===expectedName) || (assets.length===1?assets[0]:null);
    if (!apk) {
      status.textContent='发现新版本 '+latest[1]+'，可用 APK 尚未发布。';
      releases.hidden=false;
      return;
    }
    status.textContent='发现新版本 '+latest[1]+'。请在浏览器下载 APK 后确认安装。';
    download.href=apk.browser_download_url;
    download.hidden=false;
  } catch {
    status.textContent='无法读取 GitHub 发布信息，请稍后重试。';
    retry.hidden=releases.hidden=false;
  } finally {
    checkingAppUpdate=false;
  }
}

async function syncSource(source) {
  const label=syncSources[source];
  syncState.pending=source;
  syncState.message=`正在更新 ${label}…`;
  const checked=Date.now();
  renderSyncStatus();
  try {
    if (source==='engine') {
      const record=await latestEngine();
      if (!record) {
        syncState.results[source]='已是当前版本';
        return;
      }
      if (record) {
        const candidate=await prepareEngine(record,{refreshEnvironment:true});
        const previous=engine;
        const previousSides=state.sides;
        try {
          activateEngine(candidate);
          refreshEngineContext();
          if (data) {reconcileSides();render();}
          await stored({...record,defaults:candidate.defaults,environmentControls:candidate.environmentControls,counters:candidate.counters,options:candidate.options},'calc-engine');
          if (data && candidate.mainline!==previous.mainline) {
            normalizeUsage(data,candidate.mainline);
            render();
          }
        } catch (failure) {
          activateEngine(previous);
          state.sides=previousSides;
          refreshEngineContext();
          if (data) render();
          throw failure;
        }
      }
    } else if (source==='champions') {
      if (!data) throw new Error('请先更新 Pokémon Showdown 图鉴');
      const results=[];
      for (const mode of Object.keys(modes)) {
        try {results.push({status:'fulfilled',mode,value:await syncChampionMode(mode)});}
        catch (reason) {results.push({status:'rejected',mode,reason});}
      }
      paintVisibleStats();
      if (results.every(result=>result.status==='rejected')) throw results[0].reason;
      const summary=results.map(result=>result.status==='fulfilled'
        ?`${modes[result.mode]} ${result.value.cached}/${result.value.total}${result.value.failed?`（${result.value.failed} 失败）`:''}`
        :`${modes[result.mode]} 失败`);
      syncState.results[source]=summary.join(' · ');
      if (results.some(result=>result.status==='rejected' || result.value.failed)) {
        syncState.issues[source]='partial';
      }
      if (!results.some(result=>result.value?.changed)) return;
    } else {
      const get=path=>fetch(`/upstream/${path}`,{cache:'no-store',signal:AbortSignal.timeout(30000)});
      const {syncUpstream,syncSmogon,syncPokeApi}=await import('./upstream.js');
      if (!data && source!=='showdown') throw new Error('请先更新 Pokémon Showdown 图鉴');
      let next, changed;
      if (source==='smogon') {
        const stats=await syncSmogon(get,data);
        next=stats.snapshot;
        changed=stats.reports.some(report=>report.updated);
        const counts={updated:0,current:0,missing:0,failed:0,partial:0};
        for (const {status} of stats.reports) counts[status]++;
        const labels={updated:'已更新',current:'已是最新月报',missing:'暂无月报',failed:'下载失败',partial:'使用较早月报'};
        syncState.results[source]=Object.entries(counts).filter(([,count])=>count).map(([status,count])=>labels[status]+' '+count).join(' · ');
        if (counts.failed===stats.reports.length && counts.failed) syncState.issues[source]='failed';
        else if (counts.failed || counts.partial) syncState.issues[source]='partial';
      } else if (source==='pokeapi') next=await syncPokeApi(get,data);
      else {
        next=await syncUpstream(get,data,text=>{syncState.message=text;renderSyncStatus();},engine.mainline);
        const missing=Object.keys(modes).filter(mode=>!next.formats[mode]);
        if (missing.length) {
          syncState.issues[source]='partial';
          syncState.results[source]=missing.map(mode=>modes[mode]+'暂无已公布规则').join(' · ');
        }
      }
      if (next===data) {
        syncState.results[source] ||= '已是当前版本';
        return;
      }
      updateData(next);
      try {await stored(next);}
      catch {
        syncState.issues[source]='partial';
        syncState.results[source]='离线缓存写入失败 · 本次更新仅在当前会话有效';
        return;
      }
      if (changed===false) return;
    }
    settings.syncTimes[source]=checked;
  } catch (err) {
    syncState.issues[source]='failed';
    syncState.results[source]=`更新失败 · ${err.message}`;
  } finally {
    settings.syncChecks[source]=Date.now();
    settings.syncFailures[source]=Boolean(syncState.issues[source]);
    saveSettings();
  }
}

async function syncData(sources,trigger='background') {
  if (syncState.running || !sources.length) return;
  // Resolve the active mainline generation before selecting National Dex reports.
  if (sources.includes('engine')) sources=['engine',...sources.filter(key=>key!=='engine')];
  Object.assign(syncState,{running:true,pending:'',message:'',sources,completed:0,issues:{}});
  for (const source of sources) delete syncState.results[source];
  if (trigger!=='background' && trigger!=='availability') {
    dataUpdateDialog.querySelector('h2').textContent=trigger==='first-run'?'首次数据更新':'数据更新';
    dataUpdateDialog.showModal();
  }
  renderSyncStatus();
  try {
    for (const source of sources) {
      await syncSource(source);
      syncState.completed++;
    }
  } finally {
    if (trigger==='first-run') {
      settings.initialized=true;
      saveSettings();
    }
    Object.assign(syncState,{running:false,pending:'',message:''});
    if (dataAvailabilityDialog?.open) {
      const dismissBox=dataAvailabilityDialog.querySelector('#data-availability-dismiss');
      if (dismissBox?.checked) applyDismissedAvailability(true);
    }
    renderSyncStatus();
    syncPort?.postMessage(JSON.stringify({type:'clear'}));
    scheduleSync();
  }
}

let syncTimer,syncPort,syncReady=false,jobRequested=false;
function reportProgress() {
  if (!syncPort || !syncState.running) return;
  const {completed,sources,message}=syncState;
  const background=document.hidden || (!dataUpdateDialog.open && !dataAvailabilityDialog.open);
  syncPort.postMessage(JSON.stringify({type:'progress',completed,total:sources.length,message,background}));
}

function scheduleSync() {
  clearTimeout(syncTimer);
  if (!syncReady || syncState.running) return;
  const {bySource}=evaluateDataAvailability({snapshot:data,championCache,engine});
  const {pending,next}=syncPlan(settings,bySource);
  if (syncPort) {
    if (jobRequested && pending.length) {
      void syncData(pending);
      return;
    }
    syncPort.postMessage(JSON.stringify({type:jobRequested?'finished':'plan',at:next || 0}));
    jobRequested=false;
    return;
  }
  if (isAndroidShell || next===null || document.hidden || !navigator.onLine) return;
  if (pending.length) void syncData(pending);
  else syncTimer=setTimeout(scheduleSync,Math.min(2147483647,Math.max(0,next-Date.now())));
}

dataUpdateDialog.addEventListener('close',()=>{
  if (!syncState.running) return;
  syncPort?.postMessage(JSON.stringify({type:'permission'}));
  reportProgress();
});
document.addEventListener('visibilitychange',reportProgress);

if (isAndroidShell) window.addEventListener('message',event=>{
  if (event.data!=='vgc-sync' || !event.ports[0] || (event.source && event.source!==window)) return;
  syncPort?.close();
  syncPort=event.ports[0];
  if (Object.values(settings.syncPolicies).some(value=>value!=='off')) syncPort.postMessage(JSON.stringify({type:'permission'}));
  syncPort.onmessage=({data})=>{
    if (data==='run') {
      jobRequested=true;
      scheduleSync();
    }
  };
  scheduleSync();
});

try {
  const bundledEngine=engine;
  const savedEngine=await stored(null,'calc-engine').catch(()=>null);
  if (savedEngine && newerEngine(savedEngine.version) &&
      savedEngine.environmentControls?.[0] && savedEngine.options?.[0]) {
    try {
      const candidate=await prepareEngine(savedEngine);
      activateEngine(candidate);
    }
    catch { /* Fall back to the bundled engine. */ }
  }
  let [cached,bundled]=await Promise.all([
    stored().catch(()=>null),request('/snapshot.json').catch(()=>null),
    ...Object.keys(modes).map(async mode=>{
      const saved=await stored(null,`champions/${mode}`).catch(()=>null);
      mergeChampionCache(championCache[mode],saved);
    }),
  ]);
  if (!validSnapshot(cached)) cached=null;
  if (!validSnapshot(bundled)) bundled=null;
  for (const mode of Object.keys(modes)) mergeChampionCache(championCache[mode],bundled?.championBattleData?.[mode]);
  const bundledEdition=bundled?.editionData || 0;
  if (cached && bundled && (cached.editionData || 0)<bundledEdition && cached.commit===bundled.commit) {
    cached.editionData=bundled.editionData;
    cached.species=bundled.species;
    cached.historical=bundled.historical;
    cached.battleForms=bundled.battleForms;
    cached.battleFormRequirements=bundled.battleFormRequirements;
    cached.nationalFormats=bundled.nationalFormats;
    cached.fieldRules=bundled.fieldRules;
    cached.legacyMechanics=bundled.legacyMechanics;
    cached.investmentLimits=bundled.investmentLimits;
    if (bundled.teamsCode) cached.teamsCode=bundled.teamsCode;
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
    if (['usage','nationalUsage'].some(key=>Object.values(active?.[key] || {}).some(Boolean))) settings.syncTimes.smogon ||= baseline;
    if (active?.sources?.pokeapi?.loaded) settings.syncTimes.pokeapi ||= baseline;
  }
  const alternate=useCache?bundled:cached;
  if (active) mergeSavedUsage(active,alternate);
  try {updateData(active);}
  catch (error) {
    if (engine!==bundledEngine) {
      activateEngine(bundledEngine);
      try {updateData(active);}
      catch {
        if (!alternate) throw error;
        mergeSavedUsage(alternate,active);
        updateData(alternate);
      }
    } else {
      if (!alternate) throw error;
      mergeSavedUsage(alternate,active);
      updateData(alternate);
    }
  }
} catch {
  if (state.page==='settings') renderSettings();
  else app.innerHTML='<p>图鉴数据尚未就绪，请在设置中同步 Pokémon Showdown。</p>';
  renderSyncStatus();
}
if (!settings.initialized) {
  settings.initialized=true;
  saveSettings();
}
checkStartupDataAvailability();
syncReady=true;
document.addEventListener('visibilitychange',scheduleSync);
window.addEventListener('online',scheduleSync);
window.addEventListener('online',()=>{
  if (editor.open && editorTab!=='environment' && state.sides[Number(editorTab)]) preparePokemonRecommendations(Number(editorTab));
});
scheduleSync();
