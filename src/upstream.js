import {parse} from '@babel/parser';
import {investmentLimits,pointsFromEVs,validInvestment} from './investment.js';
import {csvRows, effectTranslation, formName, gameDescriptions, normalizeSpeciesName, translatedForms, translatedNames} from './localization.js';
import {instantiateShowdownTeams} from './showdown-teams-codec.js';
import {compileShowdownTeamsSource} from './showdown-teams-compiler.js';
import {mergeSpreads,normalizeUsage,usageForFormat,validUsage} from './usage-cache.js';

export const snapshotSchema = 2;
const editionData = 10;

export function readChampionLimits(formats,validator) {
  const total=Number(/format\.mod\.startsWith\(['"]champions['"]\)\s*\)\s*\{\s*this\.evLimit\s*=\s*(\d+)/.exec(formats)?.[1]);
  const perStat=Number(/else if\s*\(useStatPoints\)\s*\{\s*for\s*\([^)]*\)\s*\{\s*if\s*\(set\.evs\[[^\]]+\]\s*>\s*(\d+)/.exec(validator)?.[1]);
  return Number.isInteger(perStat) && perStat>0 && total>=perStat && total<=6*perStat?{perStat,total}:null;
}

export function readBattleOptions(pokedex,formats) {
  const teraTypes=Object.fromEntries(Object.entries(pokedex).flatMap(([key,row])=>
    typeof row.requiredTeraType==='string'?[[key,row.requiredTeraType]]:[]));
  const cannotDynamax=Object.keys(pokedex).filter(key=>pokedex[key].cannotDynamax===true);
  const evTotal=Number(/this\.evLimit\s*=\s*dex\.gen\s*>\s*2\s*\?\s*(\d+)\s*:\s*null/.exec(formats)?.[1]);
  return {teraTypes,cannotDynamax,evTotal:Number.isInteger(evTotal) && evTotal>0?evTotal:undefined};
}

export function readBaseBattleOptions(pokedexSource,formatsSource) {
  return readBattleOptions(exported(pokedexSource,'Pokedex'),formatsSource);
}

const axes = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const dataFiles = {Pokedex:'pokedex', FormatsData:'formats-data', Learnsets:'learnsets', Moves:'moves', Abilities:'abilities', Items:'items', Natures:'natures', Rulesets:'rulesets'};
const omit = Symbol('non-data expression');
const id = value => typeof value === 'string' ? value.toLowerCase().replace(/[^a-z0-9]/g, '') : '';

function literal(node) {
  switch (node?.type) {
    case 'ObjectExpression': {
      const values = Object.create(null);
      for (const prop of node.properties) {
        if (prop.type !== 'ObjectProperty' || prop.computed) continue;
        const key = prop.key.name ?? prop.key.value;
        const value = literal(prop.value);
        if (key !== undefined && value !== omit) values[key] = value;
      }
      return values;
    }
    case 'ArrayExpression': return node.elements.map(literal).filter(value => value !== omit);
    case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': return node.value;
    case 'NullLiteral': return null;
    case 'TemplateLiteral': return node.expressions.length === 0 ? node.quasis[0].value.cooked : omit;
    case 'TSAsExpression': case 'TSSatisfiesExpression': return literal(node.expression);
    case 'UnaryExpression': return node.operator === '-' && node.argument.type === 'NumericLiteral' ? -node.argument.value : omit;
    default: return omit;
  }
}

function exportedNode(source,name) {
  const ast = parse(source, {sourceType:'module', plugins:['typescript'], attachComment:false});
  for (const statement of ast.program.body) {
    if (statement.type !== 'ExportNamedDeclaration' || statement.declaration?.type !== 'VariableDeclaration') continue;
    const row = statement.declaration.declarations.find(declaration => declaration.id.name === name);
    if (row) return row.init;
  }
  throw new Error(`Showdown 数据表缺失：${name}`);
}

function exported(source,name) {
  const value=literal(exportedNode(source,name));
  if (value && value!==omit) return value;
  throw new Error(`无效的 Showdown 数据表：${name}`);
}

export function readLegacyMechanics(moveSource,itemSource) {
  const property=(node,key)=>node?.properties?.find(prop=>(prop.key?.name ?? prop.key?.value)===key);
  const members=node=>node?.type==='MemberExpression' && !node.computed
    ? [...members(node.object),node.property.name] : node?.type==='ThisExpression'?['this']:node?.type==='Identifier'?[node.name]:[];
  const moves=exportedNode(moveSource,'Moves');
  const moveRows=new Map(moves.properties.map(row=>[row.key.name ?? row.key.value,row.value]));
  function typedHazard(condition) {
    const handler=property(property(moveRows.get(condition),'condition')?.value,'onSwitchIn');
    const statements=handler?.body?.body || [];
    for (const {declarations} of statements) for (const {id:binding,init} of declarations || []) {
      if (init?.type!=='CallExpression' || members(init.callee).join('.')!=='this.dex.getActiveMove' ||
          init.arguments[0]?.type!=='StringLiteral') continue;
      const override=statements.map(node=>node.expression).find(expr=>expr?.type==='AssignmentExpression' &&
        members(expr.left).join('.')===binding.name+'.type' && expr.right.type==='StringLiteral');
      if (!override) continue;
      const damage=statements.map(node=>node.expression).find(expr=>expr?.type==='CallExpression' && members(expr.callee).join('.')==='this.damage');
      const ratio=damage?.arguments[0];
      if (ratio?.operator==='/' && ratio.right.type==='NumericLiteral' &&
        ratio.left.operator==='*' && members(ratio.left.left).join('.')===handler.params[0].name+'.maxhp' &&
        ratio.left.right.operator==='**' && ratio.left.right.left.value===2) return {type:id(override.right.value),divisor:ratio.right.value};
    }
  }
  const effects={};
  for (const row of moves.properties) {
    const move=row.value;
    if (!property(move,'isMax')?.value) continue;
    const entries=new Map();
    const add=(scope,condition)=>{
      if (typeof condition!=='string') return;
      const hazard=scope==='foeSide'?typedHazard(condition):undefined;
      entries.set(scope+'/'+condition,{scope,condition,...(hazard?{hazard}:{})});
    };
    const self=property(move,'self')?.value;
    add('pseudoWeather',property(move,'pseudoWeather')?.value?.value);
    add('pseudoWeather',property(self,'pseudoWeather')?.value?.value);
    const target=property(move,'target')?.value?.value;
    if (target==='allySide' || target==='foeSide') add(target,property(move,'sideCondition')?.value?.value);
    add('allySide',property(self,'sideCondition')?.value?.value);
    for (const handler of [property(move,'onHit'),property(self,'onHit')]) {
      if (handler?.type!=='ObjectMethod' || !handler.params[0]?.name) continue;
      const pokemon=handler.params[0].name;
      const ownSide=handler===property(self,'onHit')?'allySide':'foeSide';
      function readStatement(statement,foeSide) {
        if (statement.type==='ForOfStatement' && statement.right.type==='CallExpression' &&
          members(statement.right.callee).join('.')===pokemon+'.side.foeSidesWithConditions') {
          const variable=statement.left.declarations?.[0]?.id?.name;
          for (const child of statement.body.body || [statement.body]) readStatement(child,variable);
          return;
        }
        const call=statement.expression;
        if (call?.type!=='CallExpression') return;
        const path=members(call.callee).join('.');
        if (foeSide && path===foeSide+'.addSideCondition') add(ownSide==='allySide'?'foeSide':'allySide',call.arguments[0]?.value);
        if (path===pokemon+'.side.addSideCondition') add(ownSide,call.arguments[0]?.value);
        if (path==='this.field.addPseudoWeather') add('pseudoWeather',call.arguments[0]?.value);

      }
      for (const statement of handler.body.body) readStatement(statement);
    }
    if (entries.size) effects[row.key.name ?? row.key.value]=[...entries.values()];
  }
  const crystals=Object.fromEntries(Object.entries(exported(itemSource,'Items')).flatMap(([key,item])=>
    item.zMove?[ [key,{type:item.zMoveType,from:item.zMoveFrom,users:item.itemUser,move:item.zMove}] ]:[]));
  return {effects,crystals};
}

function readTierTags(source) {
  function comparisons(expression,pokemon) {
    if (expression?.type==='LogicalExpression' && expression.operator==='||') {
      const a=comparisons(expression.left,pokemon), b=comparisons(expression.right,pokemon);
      return a.length && b.length?[...a,...b]:[];
    }
    if (expression?.type!=='BinaryExpression' || expression.operator!=='===' || expression.left.object?.name!==pokemon || expression.right.type!=='StringLiteral') return [];
    const key=expression.left.property?.name;
    return ['tier','doublesTier','natDexTier'].includes(key)?[[key,expression.right.value]]:[];
  }
  return Object.fromEntries((exportedNode(source,'Tags').properties || []).flatMap(row=>{
    const filter=row.value?.properties?.find(prop=>prop.key?.name==='speciesFilter')?.value;
    if (filter?.type!=='ArrowFunctionExpression') return [];
    const values=comparisons(filter.body,filter.params[0].name);
    return values.length?[[row.key.name,values]]:[];
  }));
}

async function file(get, path, optional = false) {
  let response;
  try { response = await get(path); } catch { response = await get(path); }
  if (response.status >= 500) {
    await response.body?.cancel().catch(() => {});
    response = await get(path);
  }
  if (optional && response.status === 404) return null;
  if (!response.ok) throw new Error(`上游请求失败（${response.status}）：${path.split('/').at(-1) || path}`);
  return response;
}

async function table(get, root, path, name, optional) {
  const response = await file(get, `${root}/${path}.ts`, optional);
  return response ? exported(await response.text(), name) : {};
}

function merge(base, mod) {
  const merged = {...base};
  for (const [key, row] of Object.entries(mod)) {
    if (row === null) delete merged[key];
    else merged[key] = row.inherit ? {...base[key], ...row} : row;
  }
  return merged;
}

function speciesTable(tables) {
  return Object.fromEntries(Object.entries(tables.Pokedex).filter(([,row]) => row?.name).map(([key,raw]) => {
    const row = raw.isCosmeticForme ? {...tables.Pokedex[id(raw.baseSpecies)], ...raw} : raw;
    const baseSpecies = row.baseSpecies || row.name;
    const mega = (row.forme || '').includes('Mega');
    const battleOnly = row.battleOnly || (mega || row.forme === 'Primal' ? baseSpecies : undefined);
    const changesFrom = [row.changesFrom || battleOnly].flat()[0];
    const format = raw.isCosmeticForme ? {...tables.FormatsData[id(baseSpecies)], ...tables.FormatsData[key]} : tables.FormatsData[key] || {};
    const inheritFrom = baseSpecies === 'Mimikyu' ? id(baseSpecies) : key.endsWith('totem') ? key.slice(0,-5) : id(battleOnly || baseSpecies);
    const tier = format.tier || (!format.doublesTier && !format.natDexTier && key !== id(baseSpecies) ? tables.FormatsData[inheritFrom]?.tier : '') || 'Illegal';
    return [key, {...row, ...format, baseSpecies, battleOnly, changesFrom, mega, tier,
      tags:row.tags || tables.Pokedex[id(baseSpecies)]?.tags || [],
      requiredItems:row.requiredItems || (row.requiredItem ? [row.requiredItem] : [])}];
  }));
}

function battleFormSources(species, table) {
  return Object.fromEntries(Object.keys(species).flatMap(key => {
    const row = table[key];
    if (!row?.battleOnly) return [];
    const sources = row.battleOnly === true ? row.changesFrom || row.baseSpecies : row.battleOnly;
    return [[key, [...new Set([sources].flat().map(id).filter(Boolean))]]];
  }));
}

function battleFormRequirements(forms, table) {
  return Object.fromEntries(Object.keys(forms).flatMap(key => {
    const {requiredAbility, requiredMove} = table[key];
    return requiredAbility || requiredMove ? [[key, {ability:id(requiredAbility) || undefined, move:id(requiredMove) || undefined}]] : [];
  }));
}

function learnPool(species, tables, mode, generation) {
  const rows = tables.species;
  const byName = name => rows[id(name)];
  const initial = typeof species.battleOnly === 'string' ? byName(species.battleOnly) || species : species;
  const parent = (row, checkingMoves = false) => {
    if (!tables.Learnsets[id(row.name)]?.learnset && row.forme) return byName(row.changesFrom || row.baseSpecies);
    if (row.prevo) return mode === 'champions' ? null : byName(row.prevo);
    if (row.changesFrom && row.baseSpecies !== 'Kyurem' && row.changesFrom !== row.name) return byName(row.changesFrom);
    if (checkingMoves && byName(row.baseSpecies)?.prevo) {
      let base = byName(row.baseSpecies);
      while (base?.prevo) base = byName(base.prevo);
      return base;
    }
    return null;
  };
  const moves = new Set();
  const methods=new Map();
  const methodFor={L:'level',E:'egg',M:'machine',T:'tutor',S:'event'};
  const history = new Map();
  function record(move,method,source) {
    moves.add(move);
    if (!methods.has(move)) methods.set(move,new Set());
    methods.get(move).add(method);
    if (source) {
      if (!history.has(move)) history.set(move,new Set());
      history.get(move).add(source);
    }
  }
  const visited = new Set();
  let eggsOnly = false;
  for (let row = initial; row?.name && !visited.has(row.name);) {
    visited.add(row.name);
    const pool = tables.Learnsets[id(row.name)]?.learnset;
    if (!pool) {
      if ((row.changesFrom || row.baseSpecies) !== row.name) row = byName(row.changesFrom || row.baseSpecies);
      else if (!row.isNonstandard && tables.Learnsets[id(row.prevo)]?.learnset) row = byName(row.prevo);
      else break;
      continue;
    }
    if (!eggsOnly && row.baseSpecies !== initial.baseSpecies) {
      const ancestry = new Set();
      for (let ancestor = initial; ancestor && !ancestry.has(ancestor.name); ancestor = parent(ancestor)) ancestry.add(ancestor.name);
      eggsOnly = !ancestry.has(row.name);
    }
    for (const [move, sources] of Object.entries(pool)) {
      if (!Array.isArray(sources)) continue;
      for (const source of sources) {
        const code=/^(\d+)([A-Z])/.exec(source);
        if (!code || (mode==='national'?Number(code[1])>generation:Number(code[1])!==generation) || (eggsOnly && code[2]!=='E')) continue;
        record(move,methodFor[code[2]] || 'other',source);
      }
      if (move === 'sketch' && moves.has(move)) {
        for (const [moveId, detail] of Object.entries(tables.Moves)) {
          if ((mode==='national'?historicalMove(detail):!detail.isNonstandard) && !detail.flags?.nosketch && !detail.isZ && !detail.isMax) record(moveId,'sketch');
        }
      }
    }
    row = parent(row,true);
  }
  const pool=[...moves].filter(move=>mode==='national'?historicalMove(tables.Moves[move]):tables.Moves[move] && !tables.Moves[move].isNonstandard);
  return {pool,poolMethods:Object.fromEntries(pool.map(move=>[move,[...methods.get(move)]])),
    poolSources:Object.fromEntries(pool.filter(move=>history.has(move)).map(move=>[move,[...history.get(move)]]))};
}

const historicalMove = row=>row && (!row.isNonstandard || ['Past','Unobtainable'].includes(row.isNonstandard)) && !row.isZ && !row.isMax;

const editionRoster=[
  ['bdsp','gen8bdsp',8,'gen8'],['swsh','gen8',8,'gen9'],
  ['usum','gen7',7,'gen8'],['oras','gen6',6,'gen7'],
  ['b2w2','gen5',5,'gen6'],['hgss','gen4',4,'gen5'],
];

function speciesGeneration(row) {
  const {num,forme=''}=row;
  if (row.gen) return row.gen;
  if (num>=906 || forme.includes('Paldea')) return 9;
  if (num>=810 || ['Gmax','Galar','Galar-Zen','Hisui'].includes(forme)) return 8;
  if (num>=722 || forme.startsWith('Alola') || forme==='Starter') return 7;
  if (num>=650 || row.mega || forme==='Primal') return 6;
  return num>=494?5:num>=387?4:num>=252?3:num>=152?2:1;
}

function evalSpeciesTest(node,row) {
  if (!node) return false;
  if (node.type==='LogicalExpression') {
    if (node.operator==='||') return evalSpeciesTest(node.left,row) || evalSpeciesTest(node.right,row);
    if (node.operator==='&&') return evalSpeciesTest(node.left,row) && evalSpeciesTest(node.right,row);
  }
  if (node.type==='BinaryExpression') {
    const val=expr=>expr.type==='NumericLiteral' || expr.type==='StringLiteral'?expr.value:
      expr.type==='MemberExpression' && expr.object?.type==='ThisExpression'?row[expr.property?.name]:undefined;
    const left=val(node.left), right=val(node.right);
    if (left===undefined || right===undefined) return false;
    if (node.operator==='>=') return left>=right;
    if (node.operator==='>') return left>right;
    if (node.operator==='<=') return left<=right;
    if (node.operator==='<') return left<right;
    if (node.operator==='===') return left===right;
  }
  if (node.type==='MemberExpression' && node.object?.type==='ThisExpression') {
    const key=node.property?.name;
    return Boolean(key==='isMega'?row.mega:key==='isPrimal'?row.forme==='Primal':row[key]);
  }
  if (node.type==='CallExpression' && node.callee?.type==='MemberExpression' && !node.callee.computed) {
    const method=node.callee.property?.name;
    const arg=node.arguments?.[0]?.type==='MemberExpression' && node.arguments[0].object?.type==='ThisExpression'
      ? (row[node.arguments[0].property?.name] ?? '')
      : node.arguments?.[0]?.type==='StringLiteral'?node.arguments[0].value:undefined;
    if (method==='includes' && node.callee.object?.type==='ArrayExpression' && typeof arg==='string') {
      return node.callee.object.elements.some(el=>el?.type==='StringLiteral' && el.value===arg);
    }
    if ((method==='includes' || method==='startsWith') && node.callee.object?.type==='MemberExpression' &&
        node.callee.object.object?.type==='ThisExpression' && typeof arg==='string') {
      const target=String(row[node.callee.object.property?.name] ?? '');
      return method==='includes'?target.includes(arg):target.startsWith(arg);
    }
  }
  throw new Error('Unsupported Showdown dex-species expression');
}

export function readSpeciesGeneration(source) {
  const ast=parse(source,{sourceType:'module',plugins:['typescript'],attachComment:false});
  const speciesClass=ast.program.body
    .flatMap(node=>node.type==='ExportNamedDeclaration'?[node.declaration]:[node])
    .find(node=>node?.type==='ClassDeclaration' && node.id?.name==='Species');
  const ctor=speciesClass?.body?.body?.find(m=>m.type==='ClassMethod' && m.kind==='constructor');
  const block=ctor?.body?.body?.find(st=>st.type==='IfStatement' &&
    st.test?.type==='LogicalExpression' && st.test.left?.type==='UnaryExpression' &&
    st.test.left.argument?.property?.name==='gen');
  const rootIf=block?.consequent?.body?.find(st=>st.type==='IfStatement');
  if (!rootIf) throw new Error('Showdown dex-species 世代规则缺失');
  const branches=[];
  let fallbackGen=1;
  let current=rootIf;
  while (current) {
    if (current.type==='IfStatement') {
      const assign=current.consequent?.body?.find(st=>st.type==='ExpressionStatement' &&
        st.expression?.type==='AssignmentExpression' && st.expression.left?.property?.name==='gen' &&
        st.expression.right?.type==='NumericLiteral');
      if (!assign) throw new Error('Showdown dex-species 世代赋值缺失');
      branches.push([current.test,assign.expression.right.value]);
      current=current.alternate;
    } else if (current.type==='BlockStatement') {
      const assign=current.body?.find(st=>st.type==='ExpressionStatement' &&
        st.expression?.type==='AssignmentExpression' && st.expression.left?.property?.name==='gen' &&
        st.expression.right?.type==='NumericLiteral');
      if (!assign) throw new Error('Showdown dex-species 默认世代缺失');
      fallbackGen=assign.expression.right.value;
      current=null;
    } else break;
  }
  if (!branches.length) throw new Error('Showdown dex-species 世代分支为空');
  return row=>{
    if (row.gen) return row.gen;
    const normalized={num:row.num,forme:row.forme || '',mega:row.mega,isMega:Boolean(row.mega),isPrimal:row.forme==='Primal'};
    for (const [test,gen] of branches) if (evalSpeciesTest(test,normalized)) return gen;
    return fallbackGen;
  };
}

async function historicalEditions(get,root,base) {
  const mods=new Map([['gen9',Promise.resolve(base)]]);
  function load(mod) {
    if (!mods.has(mod)) {
      const [, ,generation,parent]=editionRoster.find(([,key])=>key===mod);
      const dir=`data/mods/${mod}`;
      const inherited=load(parent);
      mods.set(mod,(async()=>{
        const keys=['Pokedex','FormatsData','Learnsets','Moves','Abilities','Items'];
        const patches=await Promise.all(keys.map(key=>table(get,root,`${dir}/${dataFiles[key]}`,key,key!=='FormatsData')));
        const source=await inherited;
        const tables=Object.fromEntries(keys.map((key,i)=>[key,merge(source[key],patches[i])]));
        tables.species=speciesTable(tables);
        tables.generation=generation;
        return tables;
      })());
    }
    return mods.get(mod);
  }
  const previous=await Promise.all(editionRoster.map(async ([version,mod])=>[version,await load(mod)]));
  return [['sv',base],...previous];
}

function editionHas(version,tables,key,speciesGen=speciesGeneration) {
  const row=tables.species[key];
  if (!row || speciesGen(row)>(tables.generation || 9)) return false;
  if (key==='eternatuseternamax') return version==='swsh';
  if (version==='bdsp' && (speciesGen(row)>4 || key==='pichuspikyeared')) return false;
  return available(row);
}

function mechanics(tables, texts, chinese, fallback, gameText, champions) {
  const make = (key, project) => Object.fromEntries(Object.entries(tables[key]).filter(([,row]) => row.name).map(([keyId,row]) => {
    const text = texts[key]?.[keyId];
    const versionText = champions ? text?.champions : text?.gen9;
    const desc = versionText?.shortDesc || versionText?.desc || text?.shortDesc || text?.desc || '';
    const changed=tables.overridden?.[key]?.has(keyId) || Boolean(text?.champions?.shortDesc || text?.champions?.desc);
    const translation = effectTranslation(keyId,chinese[key]?.[keyId],text,champions,changed,fallback[key]);
    const game = gameText[key]?.[keyId];
    const gameDesc = champions ? game?.champions || (!changed ? game?.sv : undefined) : game?.sv;
    const gameSource=gameDesc ? (champions && gameDesc===game?.champions?'champions':'sv') : undefined;
    return [keyId, {name:row.name, desc, ...translation, gameDesc, gameSource, available:!row.isNonstandard,
      nonstandard:row.isNonstandard || undefined, ...project(row)}];
  }));
  const moveFields = ['type','category','basePower','accuracy','pp','target','priority','flags','multihit','recoil','drain','overrideOffensiveStat','overrideDefensiveStat','overrideOffensivePokemon','overrideDefensivePokemon'];
  return {moves:make('Moves', row => {
    const move = Object.fromEntries(moveFields.filter(key => row[key] !== undefined).map(key => [key,row[key]]));
    if (champions && move.pp > 20) move.pp = 20;
    return move;
  }), abilities:make('Abilities', () => ({})), items:make('Items', () => ({}))};
}

function walkRuleBans(format,rules,apply) {
  const seen = new Set();
  function visit(rule) {
    if (seen.has(rule)) return;
    seen.add(rule);
    for (const key of rule.ruleset || []) {
      if (typeof key !== 'string') throw new Error('无法识别 Showdown 规则');
      if (key.startsWith('-') || key.startsWith('+')) apply(key.slice(1), key.startsWith('-'));
      else if (rules[id(key.split('=')[0])]) visit(rules[id(key.split('=')[0])]);
    }
    for (const key of rule.banlist || []) apply(key, true);
    for (const key of rule.unbanlist || []) apply(key, false);
  }
  visit(format);
}

function ruleBans(format,rules) {
  const bans = new Map();
  walkRuleBans(format,rules,(key,blocked)=>{
    if (typeof key !== 'string' || key.includes('+')) return;
    const [prefix,name]=key.includes(':')?key.split(':'):['',key];
    const kind=id(prefix);
    if (!kind || ['pokemon','basepokemon','pokemontag','tag'].includes(kind)) bans.set(id(name),blocked);
  });
  return bans;
}

function environmentRules(format,tables,tierTags) {
  const eligibility={moves:{},abilities:{},items:{},tags:{},species:{}};
  walkRuleBans(format,tables.Rulesets,(entry,blocked)=>{
    if (typeof entry!=='string' || entry.includes('+')) return;
    const [prefix,name]=entry.includes(':')?entry.split(':'):['',entry];
    const kind=id(prefix);
    const key=id(name);
    if ((!kind || kind==='move') && Object.hasOwn(tables.Moves,key)) eligibility.moves[key]=!blocked;
    if ((!kind || kind==='ability') && Object.hasOwn(tables.Abilities,key)) eligibility.abilities[key]=!blocked;
    if ((!kind || kind==='item') && Object.hasOwn(tables.Items,key)) eligibility.items[key]=!blocked;
    if (!kind || ['tag','pokemontag'].includes(kind)) eligibility.tags[key]=!blocked;
  });
  if (tierTags) {
    const excludedTiers=Object.entries(tierTags).filter(([name])=>eligibility.tags[name]===false).flatMap(([,values])=>values);
    for (const [key,row] of Object.entries(tables.species)) {
      const direct=eligibility.tags[key] ?? eligibility.tags[id(row.baseSpecies)];
      const nonstandard=row.isNonstandard && eligibility.tags[id(row.isNonstandard)]!==true;
      const bannedTier=excludedTiers.some(([field,value])=>row[field]===value);
      if (direct===false || direct!==true && (nonstandard || bannedTier || ['Illegal','Unreleased'].includes(row.natDexTier))) eligibility.species[key]=false;
    }
  }
  return eligibility;
}

const available = row => Boolean(row && !row.isNonstandard && row.tier !== 'Illegal');
function legal(row, bans) {
  if (!available(row)) return false;
  const exact = bans.get(id(row.name)) ?? bans.get(id(row.baseSpecies));
  return exact === undefined ? ![...row.tags, row.tier, row.doublesTier].some(tag => bans.get(id(tag))) : !exact;
}

export function rankUsage(raw, natures, pointsMode=true, limits=investmentLimits(null,pointsMode?'champions':'gen9')) {
  if (!raw.data || !Object.keys(raw.data).length) throw new Error('Smogon 统计为空');
  return Object.fromEntries(Object.entries(raw.data).map(([name,record]) => {
    const spreads = Object.entries(record.Spreads || {}).filter(([,weight]) => Number.isFinite(weight) && weight > 0);
    const total = spreads.reduce((sum,[,weight]) => sum + weight,0);
    const rankedSpreads = mergeSpreads(spreads.flatMap(([key,weight]) => {
      const [nature, values] = key.split(':');
      const parts = values?.split('/');
      if (!natures[id(nature)] || parts?.length !== 6 || parts.some(value => !/^\d+$/.test(value))) return [];
      const points = parts.map(Number);
      if (!validInvestment(points,limits)) return [];
      const valuesByStat=Object.fromEntries(axes.map((axis,i) => [axis,points[i]]));
      return [{nature:natures[id(nature)].name, points:pointsMode?valuesByStat:pointsFromEVs(valuesByStat), weight, rate:100*weight/total}];
    }));
    const presets = rankedSpreads.slice(0,3);
    const natureRates = {};
    for (const preset of rankedSpreads) natureRates[preset.nature] = (natureRates[preset.nature] || 0) + preset.rate;
    const bySpeed = new Map();
    for (const preset of rankedSpreads) {
      const nature = natures[id(preset.nature)];
      const percent = nature.plus === nature.minus ? 100 : nature.plus === 'spe' ? 110 : nature.minus === 'spe' ? 90 : 100;
      const key = `${percent}/${preset.points.spe}`;
      const previous = bySpeed.get(key);
      if (previous) previous.rate += preset.rate;
      else bySpeed.set(key,{points:preset.points.spe,percent,rate:preset.rate,nature:preset.nature});
    }
    const speedSpreads = [...bySpeed.values()].sort((a,b)=>b.rate-a.rate);
    const positive = field => Object.entries(record[field] || {}).filter(([,weight])=>Number.isFinite(weight) && weight>0);
    const sample = positive('Abilities').reduce((sum,[,weight])=>sum+weight,0) || total;
    const rates = field => Object.fromEntries(positive(field).map(([name,weight])=>[id(name),weight])
      .filter(([key])=>key!=='other' && (field==='Items' || (key && key!=='nothing')))
      .sort((a,b)=>b[1]-a[1]).slice(0,30).map(([key,weight])=>[key==='nothing'?'':key,sample?Math.min(100,100*weight/sample):null]));
    const itemRates = rates('Items');
    const moveRates = rates('Moves');
    const abilityRates = rates('Abilities');
    return [id(name), {presets, spreads:rankedSpreads.slice(0,10), speedSpreads, natureRates, itemRates, moveRates, abilityRates,
      teammateRates:rates('Teammates'), moves:Object.keys(moveRates), items:Object.keys(itemRates), abilities:Object.keys(abilityRates), usage:record.usage}];
  }));
}

async function smogonMonths(get) {
  const index=await (await file(get,'stats/')).text();
  const months=[...new Set(Array.from(index.matchAll(/href=["'](20\d{2}-(?:0[1-9]|1[0-2]))\/["']/gi),match=>match[1]))].sort().reverse();
  if (!months.length) throw new Error('无法识别 Smogon 月报目录');
  return months.slice(0,5);
}

export async function usageFor(get, formats, natures, previous={}, limits, months) {
  const playlists=Object.entries(formats);
  if (!playlists.length) return {usage:previous,checks:{}};
  months ||= smogonMonths(get);
  const results=await Promise.all(playlists.map(async ([mode,format])=>{
    const previousReport=previous?.[mode];
    const cached=validUsage(previousReport)?previousReport:undefined;
    const matchingCache=usageForFormat(cached,format);
    let failed=false;
    try {
      for (const month of await months) {
        if (matchingCache && month<matchingCache.month) break;
        const path = `stats/${month}/chaos/${format.id}-1630.json`;
        try {
          const response=await file(get,path,true);
          if (!response) continue;
          const raw=await response.json();
          if (raw.info?.metagame!==format.id || raw.info.cutoff!==1630) throw new Error('Smogon 报告规则与请求不一致');
          const pointsMode=format.mod?.startsWith('champions') ?? !/^gen\d+nationaldex/.test(format.id);
          const data=rankUsage(raw,natures,pointsMode,limits?.[pointsMode?'champions':'gen9']);
          if (!Object.values(data).some(row=>Number.isFinite(row.usage) && row.usage>0)) throw new Error('Smogon 使用率数据为空');
          const unchanged=matchingCache?.month===month && matchingCache.speedDistribution===2 &&
            JSON.stringify(matchingCache.data)===JSON.stringify(data);
          const report=unchanged?(matchingCache.stale?{...matchingCache,stale:false}:matchingCache):
            {month,format:format.id,statPoints:true,speedDistribution:2,updated:Date.now(),url:`https://www.smogon.com/${path}`,data};
          return [mode,report,failed?'partial':unchanged?'current':'updated'];
        } catch {failed=true;}
      }
    } catch {failed=true;}
    return [mode,cached && !cached.stale?{...cached,stale:true}:cached,failed?'failed':'missing'];
  }));
  const usage={...previous};
  for (const [mode,report] of results) if (report) usage[mode]=report;
  return {usage,checks:Object.fromEntries(results.map(([mode,,status])=>[mode,status]))};
}

export async function syncSmogon(get,previous) {
  normalizeUsage(previous);
  const groups=[['formats','usage'],['nationalFormats','nationalUsage']];
  const months=smogonMonths(get);
  const results=await Promise.all(groups.map(async ([formats,reports])=>{
    const {usage,checks}=await usageFor(get,previous[formats] || {},previous.natures,previous[reports],previous.investmentLimits,months);
    return [reports,usage,checks];
  }));
  const changed=results.some(([key,usage])=>Object.entries(usage).some(([mode,report])=>report!==previous[key]?.[mode]));
  const snapshot=changed?{...previous,...Object.fromEntries(results.map(([key,usage])=>[key,usage])),updated:new Date().toISOString()}:previous;
  const reports=results.flatMap(([key,usage,checks])=>Object.entries(checks).map(([mode,status])=>({
    key,mode,status,report:usage[mode],updated:usage[mode]?.updated>0 && usage[mode].updated!==previous[key]?.[mode]?.updated,
  })));
  return {snapshot,reports};
}

async function loadPokeSupplement(get,revision) {
  const files={species:'pokemon_species_names',forms:'pokemon_forms',formNames:'pokemon_form_names',Moves:'move_names',Abilities:'ability_names',
    Items:'item_names',Natures:'nature_names',versions:'version_groups',abilityText:'ability_flavor_text',itemText:'item_flavor_text'};
  const raw=Object.fromEntries(await Promise.all(Object.entries(files).map(async ([key,path])=>{
    try {return [key,await (await file(get,`pokeapi/${revision}/${path}.csv`)).text()];}
    catch {return [key,''];}
  })));
  const speciesNames=Object.fromEntries(csvRows(raw.species).filter(([,lang])=>lang==='12').map(([num,,name])=>[num,name]));
  const formNames=translatedForms(raw.formNames,raw.forms);
  const termNames=Object.fromEntries(['Moves','Abilities','Items','Natures'].map(key=>[key,translatedNames(raw[key])]));
  const versions=Object.fromEntries(csvRows(raw.versions).filter(([,value])=>['champions','scarlet-violet'].includes(value)).map(([key,value])=>[key,value==='champions'?'champions':'sv']));
  const gameText={};
  for (const [key,source] of [['Abilities','abilityText'],['Items','itemText']]) {
    if (raw[source] && Object.keys(versions).length) gameText[key]=gameDescriptions(raw[key],raw[source],versions);
  }
  const tables=[speciesNames,formNames,...Object.values(termNames),versions,gameText.Abilities,gameText.Items];
  if (!tables.every(value=>Object.keys(value || {}).length)) throw new Error('PokéAPI 译名或说明数据不完整');
  return {speciesNames,formNames,termNames,gameText,status:{ready:true,loaded:Object.keys(raw).length,revision}};
}

export async function syncPokeApi(get, previous) {
  const revision=await gitHead(get,'pokeapi-head');
  const old=previous.pokeSupplement;
  if (old?.status?.ready && old.status.revision===revision) return previous;
  const supplement=await loadPokeSupplement(get,revision);
  const {speciesNames,formNames,termNames,gameText}=supplement;
  const next=structuredClone(previous);
  for (const [id,row] of Object.entries(next.species)) {
    if (!row.zh || row.zh.startsWith('图鉴编号 ') || /（形态 \d+）$/u.test(row.zh) ||
      row.zh===old?.formNames?.[id]?.name || (id===row.base && row.zh===old?.speciesNames?.[row.num])) {
      row.zh=formNames[id]?.name || (id===row.base && speciesNames[row.num]) || row.zh;
    }
  }
  for (const [id,row] of Object.entries(next.natures)) {
    if (!row.zh || row.zh===old?.termNames?.Natures?.[id]) row.zh=termNames.Natures[id] || row.zh;
  }
  for (const dex of ['national','champions']) for (const [table,key] of [['moves','Moves'],['items','Items'],['abilities','Abilities']]) {
    for (const [id,row] of Object.entries(next[dex][table])) {
      if (!row.zh || row.zh===old?.termNames?.[key]?.[id]) row.zh=termNames[key][id] || row.zh;
      const descriptions=gameText[key]?.[id];
      const sv=row.gameSource==='sv' || row.desc===next.national[table][id]?.desc;
      const version=dex==='champions' && descriptions?.champions?'champions':dex==='national' || sv?'sv':null;
      if (version && descriptions?.[version]) {
        row.gameDesc=descriptions[version];
        row.gameSource=version;
      }
    }
  }
  return {...next,pokeSupplement:supplement,effectTexts:1,sources:{...next.sources,pokeapi:supplement.status},updated:new Date().toISOString()};
}

async function gitHead(get,path) {
  const head = await file(get,path);
  // Git's discovery response starts with the HEAD ref. Read only that first packet.
  const reader = head.body.getReader();
  let commit;
  try {
    const decoder = new TextDecoder();
    let header = '';
    while (header.length < 4096 && !commit) {
      const {done, value} = await reader.read();
      if (done) break;
      header += decoder.decode(value,{stream:true});
      commit = header.match(/([0-9a-f]{40}) HEAD\x00/)?.[1];
    }
  } finally {await reader.cancel().catch(() => {});}
  if (!commit) throw new Error('无法识别上游 Git HEAD 版本');
  return commit;
}

async function loadShowdownRules(get,previousFormats) {
  const commit=await gitHead(get,'showdown-head');
  const root = `showdown/${commit}`;
  const [list,aliases]=await Promise.all([table(get,root,'config/formats','Formats'),
    table(get,root,'data/aliases','Aliases',true).catch(()=>({}))]);
  const formats=currentChampionsFormats(list,aliases,previousFormats);
  if (!Object.keys(formats).length) throw new Error('Showdown 暂无可识别的冠军实机赛制');
  return {commit,root,list,formats};
}

const formatOrder=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
function compareFormatParts(a,b) {
  for (let i=0;i<Math.min(a.length,b.length);i++) {
    const alpha=/^[a-z]+$/i;
    const order=(alpha.test(a[i]) && alpha.test(b[i]) ? a[i].length-b[i].length : 0) || formatOrder.compare(a[i],b[i]);
    if (order) return order;
  }
  return a.length-b.length;
}

function formatName(name) {
  const match=/^\[([^\]]+)\]\s*(.+?)(?:\s+(\([^()]+\)))?$/.exec(name);
  if (!match) return;
  const [,game,title,variant='']=match;
  const [family,...version]=title.match(/[\p{L}]+|\d+/gu) || [];
  return {family,group:game.replace(/\d+/g,'#'),game,version,variant};
}

export function currentChampionsFormats(list,aliases={},previous={}) {
  const candidates=list.filter(format=>/^champions[a-z0-9]*$/.test(format?.mod || '') &&
    typeof format.name==='string' && !format.team && !format.debug);
  const aliasesByMode=new Map(['bss','vgc'].flatMap(key=>{
    const row=candidates.find(format=>id(format.name)===id(aliases[key]));
    return row?[[row.gameType || 'singles',row]]:[];
  }));
  // Aliases identify the singles and doubles families. The published formats can advance before the aliases.
  return Object.fromEntries(['singles','doubles'].flatMap(mode=>{
    const anchor=aliasesByMode.get(mode) || candidates.find(format=>format.name===previous[mode]?.name);
    const reference=formatName(anchor?.name || previous[mode]?.name);
    const related=candidates.flatMap(format=>{
      if (!reference || (format.gameType || 'singles')!==mode) return [];
      const parts=formatName(format.name);
      if (parts?.group!==reference.group || parts.family!==reference.family || parts.variant!==reference.variant) return [];
      if (anchor?.ruleset?.length && !format.ruleset?.some(rule=>anchor.ruleset.includes(rule))) return [];
      return [[format,parts]];
    }).sort(([,a],[,b])=>formatOrder.compare(b.game,a.game) || compareFormatParts(b.version,a.version));
    const format=related[0]?.[0] || anchor;
    return format?[[mode,{id:id(format.name),name:format.name,mod:format.mod,ladder:format.searchShow!==false && format.rated!==false}]]:[];
  }));
}

export async function loadChampionRankedFormats(get,previousFormats) {
  return (await loadShowdownRules(get,previousFormats)).formats;
}

export function nationalFormatsFor(list,mainline) {
  const mod=`gen${mainline}`;
  return Object.fromEntries(['singles','doubles'].flatMap(mode=>{
    const name=`[Gen ${mainline}] National Dex${mode==='doubles'?' Doubles':''}`;
    const format=list.find(entry=>entry.name===name && (entry.mod || mod)===mod && (entry.gameType || 'singles')===mode);
    return format?[[mode,{id:id(name),name,mod}]]:[];
  }));
}

export async function syncUpstream(get, previous, progress = () => {},mainline) {
  progress('正在检查 Showdown 规则版本……');
  const {commit,root,list,formats}=await loadShowdownRules(get,previous?.formats);
  if (!Number.isInteger(mainline) || mainline<=0) throw Error('缺少兼容的正作引擎');
  const nationalFormats=nationalFormatsFor(list,mainline);
  if (previous?.schema===snapshotSchema && previous.commit===commit && previous.editionData===editionData && previous.teamsCode &&
      JSON.stringify(nationalFormats)===JSON.stringify(previous.nationalFormats)) return previous;
  const hasRuleData=previous?.commit===commit && previous?.investmentLimits?.champions && previous?.investmentLimits?.gen9 && previous?.battleOptions?.evTotal;
  const hasTeamsCode=previous?.commit===commit && Boolean(previous?.teamsCode);
  const [formatSource='',validatorSource='',teamsSource='',dexSpeciesSource='']=await Promise.all([
    ...(hasRuleData?['','']:['dex-formats','team-validator'].map(async name=>file(get,`${root}/sim/${name}.ts`).then(response=>response.text()).catch(()=>''))),
    hasTeamsCode?'':file(get,`${root}/sim/teams.ts`,true).then(response=>response?.text() || '').catch(()=>''),
    file(get,`${root}/sim/dex-species.ts`,true).then(response=>response?.text() || '').catch(()=>''),
  ]);
  let resolveSpeciesGen=speciesGeneration;
  if (dexSpeciesSource) {
    try {resolveSpeciesGen=readSpeciesGeneration(dexSpeciesSource);}
    catch { /* Keep fallback generation matcher if Showdown species file is unavailable. */ }
  }
  let teamsCode=previous?.teamsCode;
  if (teamsSource) {
    try {
      const compiled=compileShowdownTeamsSource(teamsSource);
      instantiateShowdownTeams(compiled);
      teamsCode=compiled;
    } catch { /* Keep previous Showdown Teams parser if upstream changes incompatibly. */ }
  }
  const detectedLimits=previous?.commit===commit && previous?.investmentLimits?.champions || readChampionLimits(formatSource,validatorSource);
  const limits=detectedLimits?{champions:detectedLimits}:previous?.investmentLimits;
  progress('正在合并 Champions 与全国图鉴……');
  const textFiles = {Moves:'moves',Abilities:'abilities',Items:'items',Pokedex:'pokedex'};
  const locale = optional => optional ? 'data/text/zh-cn' : 'data/text';
  const loadText = translated => Promise.all(Object.entries(textFiles).map(async ([key,path]) => [key,await table(get,root,`${locale(translated)}/${path}`,`${key}Text`,translated)])).then(Object.fromEntries);
  const legacySources={};
  const supplement=previous?.pokeSupplement;
  const [base,descriptions,chinese,natureNames,tierTags] = await Promise.all([
    Promise.all(Object.entries(dataFiles).map(async ([key,path]) => {
      if (!['Moves','Items'].includes(key)) return [key,await table(get,root,`data/${path}`,key)];
      const source=await (await file(get,`${root}/data/${path}.ts`)).text();
      legacySources[key]=source;
      return [key,exported(source,key)];
    })).then(Object.fromEntries),
    loadText(false),loadText(true),table(get,root,'data/text/zh-cn/names','NatureNames',true),
    file(get,`${root}/data/tags.ts`,true).then(response=>response?.text()).then(source=>source?readTierTags(source):{}).catch(()=>({})),
  ]);
  const {speciesNames:translations={},termNames={},gameText={},formNames={}} = supplement || {};
  base.species = speciesTable(base);
  const editions=await historicalEditions(get,root,base);
  const mods = new Map([['base',Promise.resolve(base)],[`gen${mainline}`,Promise.resolve(base)]]);
  function loadMod(mod, ancestors = []) {
    if (ancestors.includes(mod)) throw new Error('Showdown 数据继承出现循环');
    if (!mods.has(mod)) mods.set(mod,(async () => {
      const dir = `data/mods/${mod}`;
      const scripts = await table(get,root,`${dir}/scripts`,'Scripts');
      const parentId = scripts.inherit || 'base';
      if (parentId !== 'base' && !/^gen\d+$/.test(parentId) && !/^champions[a-z0-9]*$/.test(parentId)) throw new Error('不支持的 Champions 数据继承');
      if (scripts.gen !== undefined && scripts.gen > mainline) throw new Error('计算引擎暂不支持此 Champions 规则版本');
      const parent = await loadMod(parentId,[...ancestors,mod]);
      const overrides = Object.fromEntries(await Promise.all(Object.entries(dataFiles).map(async ([key,path]) => [key,await table(get,root,`${dir}/${path}`,key,true)])));
      const tables = Object.fromEntries(Object.entries(overrides).map(([key,value]) => [key,merge(parent[key],value)]));
      tables.generation=scripts.gen || parent.generation || mainline;
      tables.overridden = Object.fromEntries(['Moves','Abilities','Items'].map(key => [key,new Set([...(parent.overridden?.[key] || []),...Object.keys(overrides[key])])]));
      tables.species = speciesTable(tables);
      return tables;
    })());
    return mods.get(mod);
  }
  const ranked=Object.fromEntries(await Promise.all(Object.entries(formats).map(async ([mode,format])=>[mode,await loadMod(format.mod)])));
  const champions=ranked.doubles || ranked.singles;
  const championTables=[...new Set([champions,...Object.values(ranked)])];
  const rules = Object.fromEntries(Object.entries(formats).map(([mode,format]) => [mode,ruleBans(list.find(entry => entry.name===format.name),ranked[mode].Rulesets)]));
  const fieldRules=Object.fromEntries(Object.entries({champions:formats,national:nationalFormats}).map(([rule,choices])=>[rule,
    Object.fromEntries(Object.entries(choices).map(([mode,format])=>[mode,environmentRules(list.find(row=>row.name===format.name),
      rule==='national'?base:ranked[mode],rule==='national'?tierTags:undefined)]))]));
  const species = {};
  const editionKeys=new Map();
  const formOrdinals = new Map();
  for (const key of new Set(Object.keys(base.species).concat(...Object.values(ranked).map(tables=>Object.keys(tables.species))))) {
    const source=championTables.find(tables=>available(tables.species[key]));
    const row=source?.species[key] || base.species[key];
    if (!row) continue;
    if (!(row.num >= 1) || /-Gmax$/.test(row.name)) continue;
    const champion = Boolean(source);
    const edition=champion?null:editions.find(([version,tables])=>editionHas(version,tables,key,resolveSpeciesGen));
    const chosen=champion?row:edition?.[1].species[key] || row;
    if (!chosen) continue;
    const parent = id(chosen.baseSpecies);
    const ordinal = (formOrdinals.get(parent) || 0) + 1;
    formOrdinals.set(parent,ordinal);
    const poolSource=champion?'champions':edition?.[0] || null;
    const {pool,poolMethods,poolSources}=champion?learnPool(chosen,source,poolSource,source.generation || mainline):edition?learnPool(chosen,edition[1],poolSource,edition[1].generation || 9):{pool:[]};
    const national=base.species[key];
    const group=chosen.isCosmeticForme || (key!==parent && (chosen.isNonstandard==='Custom' || ['pikachu','furfrou'].includes(parent)))?parent:key;
    const abilities=poolSource?Object.values(chosen.abilities || {}).map(id):[];
    if (edition && poolSource!=='sv') {
      const keys=editionKeys.get(poolSource) || {moves:new Set(),abilities:new Set()};
      pool.forEach(move=>keys.moves.add(move));
      abilities.forEach(ability=>keys.abilities.add(ability));
      editionKeys.set(poolSource,keys);
    }
    species[key] = {name:chosen.name, num:chosen.num, base:parent, types:chosen.types, gender:chosen.gender,
      abilities, baseStats:chosen.baseStats, weightkg:chosen.weightkg || 0,
      mega:chosen.mega, preMega:chosen.mega?id(chosen.changesFrom):undefined,
      requiredItems:chosen.requiredItems.map(id), pool, poolMethods, poolSources, poolSource, group, champions:champion, dataSource:poolSource,
      national:national?{name:national.name,types:national.types,baseStats:national.baseStats,weightkg:national.weightkg || 0,gender:national.gender,
        abilities:Object.values(national.abilities || {}).map(id),requiredItems:national.requiredItems.map(id),
        ...learnPool(national,base,'national',mainline)}:null,
      legal:{singles:legal(ranked.singles?.species[key],rules.singles),doubles:legal(ranked.doubles?.species[key],rules.doubles)},
      zh:normalizeSpeciesName(key,chosen,!supplement && previous?.species?.[key]?.zh || formName(key,{...chosen,base:parent},chinese.Pokedex,translations,formNames,ordinal))};
  }
  const roster = Object.values(species).filter(row => row.champions && row.pool.length).length;
  const invalid = Object.values(species).find(row => !row.types?.length || !axes.every(axis => Number.isInteger(row.baseStats?.[axis]) && row.baseStats[axis]>0));
  if (Object.keys(species).length<1000 || roster<100 || invalid) throw new Error(`图鉴数据校验未通过（${invalid?.name || roster}）`);
  const natures = Object.fromEntries(Object.entries(champions.Natures).map(([key,row]) => [key,{name:row.name,zh:natureNames[row.name] || termNames.Natures?.[key] || previous?.natures?.[key]?.zh,plus:row.plus,minus:row.minus}]));
  const historical=Object.fromEntries(editions.filter(([version])=>editionKeys.has(version)).map(([version,tables])=>{
    const keys=editionKeys.get(version);
    const filtered={...tables,Moves:Object.fromEntries(Object.entries(tables.Moves).filter(([id])=>keys.moves.has(id))),
      Abilities:Object.fromEntries(Object.entries(tables.Abilities).filter(([id])=>keys.abilities.has(id))),Items:{}};
    const dex=mechanics(filtered,descriptions,chinese,termNames,{},false);
    for (const key of ['moves','abilities']) for (const [id,row] of Object.entries(dex[key])) {
      row.zh ||= previous?.national?.[key]?.[id]?.zh;
    }
    return [version,dex];
  }));
  const championSpecies=Object.assign({},ranked.singles?.species,ranked.doubles?.species);
  const battleForms={champions:battleFormSources(species,championSpecies),national:battleFormSources(species,base.species)};
  const formRequirements={champions:battleFormRequirements(battleForms.champions,championSpecies),national:battleFormRequirements(battleForms.national,base.species)};
  const battleOptions=readBattleOptions(base.species,formatSource);
  battleOptions.evTotal ??= previous?.battleOptions?.evTotal;
  const gen9Total=battleOptions.evTotal || previous?.investmentLimits?.gen9?.total;
  const allLimits={...(limits || {}),...(gen9Total?{gen9:{perStat:252,total:gen9Total}}:{})};
  const next={...previous,schema:snapshotSchema,editionData,historical,battleForms,battleFormRequirements:formRequirements,investmentLimits:allLimits,battleOptions,legacyMechanics:readLegacyMechanics(legacySources.Moves,legacySources.Items),
    ...(teamsCode?{teamsCode}:{}),
    updated:new Date().toISOString(),commit,formats,nationalFormats,fieldRules,species,national:mechanics(base,descriptions,chinese,termNames,gameText,false),
    champions:mechanics(champions,descriptions,chinese,termNames,gameText,true),natures};
  if (supplement) {
    next.pokeSupplement=supplement;
    next.effectTexts=Object.keys(gameText).length===2?1:previous?.effectTexts;
  } else if (previous) {
    for (const dex of ['national','champions']) for (const table of ['moves','items','abilities']) {
      for (const [key,row] of Object.entries(next[dex][table])) {
        const old=previous[dex]?.[table]?.[key];
        if (old) {
          row.zh ||= old.zh;
          if (row.desc===old.desc && !row.gameDesc) {row.gameDesc=old.gameDesc;row.gameSource=old.gameSource;}
        }
      }
    }
  }
  return next;
}
