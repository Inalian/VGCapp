import {parse} from '@babel/parser';

function walk(node, visit) {
  if (!node?.type) return;
  visit(node);
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(value=>walk(value,visit));
    else walk(child,visit);
  }
}

function readMarkup(html,visit) {
  const ancestors=[];
  for (const tag of html.matchAll(/<(\/?)([a-z][\w-]*)([^<>]*)>/gi)) {
    const [,closing,name,attributes]=tag;
    if (closing) {
      const index=ancestors.findLastIndex(entry=>entry.name===name);
      if (index>=0) ancestors.length=index;
      continue;
    }
    const attrs=Object.fromEntries([...attributes.matchAll(/(?:^|\s)([\w-]+)\s*=\s*"([^"]*)"/g)].map(([,key,value])=>[key,value]));
    const classes=(attrs.class || '').split(/\s+/);
    const entry={name,attrs,index:tag.index,end:tag.index+tag[0].length,classes,
      doubles:classes.includes('format-specific') && classes.includes('doubles'),
      generations:classes.includes('gen-specific')?classes.filter(value=>/^g\d+$/.test(value)).map(value=>Number(value.slice(1))):undefined};
    visit(entry,ancestors);
    if (!['area','base','br','col','embed','hr','iframe','img','input','link','meta','param','source','track','wbr'].includes(name)) ancestors.push(entry);
  }
}

function visibility(entry,ancestors) {
  const gates=[entry,...ancestors].map(row=>row.generations).filter(Boolean);
  return {doubles:entry.doubles || ancestors.some(row=>row.doubles),
    generations:gates[0]?.filter(gen=>gates.every(gate=>gate.includes(gen)))};
}

export function readEnvironmentControls(source, html) {
  const labels=new Map(), radios=new Map(), inputs=new Map();
  readMarkup(html,(entry,ancestors)=>{
    const {name,attrs,end}=entry;
    if (name==='input') {
      const {id,name:group,type}=attrs;
      if (id) inputs.set(id,{group,parent:ancestors.at(-1)?.index,
        ally:ancestors.some(row=>/\b(?:an |its )?ally(?:'|&apos;|&#39;)s\b/i.test(row.attrs.title || ''))});
      if (type==='radio' && group && id) {
        if (!radios.has(group)) radios.set(group,[]);
        radios.get(group).push(id);
      }
    }
    if (name==='label') {
      const label=/^([^<]+)<\/label>/i.exec(html.slice(end,end+160))?.[1]?.trim();
      if (attrs.for && label) labels.set(attrs.for,{label,...visibility(entry,ancestors)});
    }
  });
  const roomContainer=inputs.get('magicroom')?.parent;
  for (const [id,label] of labels) {
    const input=inputs.get(id);
    if (input?.group==='ruin') label.group='ruin';
    if (roomContainer!==undefined && input?.parent===roomContainer) label.group='rooms';
    label.ally=Boolean(input?.ally);
  }
  const {body}=parse(source,{sourceType:'script'}).program;
  const createField=body.find(node=>node.type==='FunctionDeclaration' && node.id.name==='createField');
  if (!createField) throw new Error('Missing Smogon createField');
  const selectors=new Map();
  const controls={};
  walk(createField,node=>{
    const binding=node.type==='VariableDeclarator'?node.id:node.type==='AssignmentExpression'?node.left:null;
    if (binding?.type!=='Identifier') return;
    walk(node.init || node.right,child=>{
      if (child.type!=='CallExpression' || child.callee.name!=='$') return;
      const selector=child.arguments[0]?.value ?? '';
      const label=labels.get(/^#([\w-]+)$/.exec(selector)?.[1]);
      const radioName=/^input:radio\[name=['"]([\w-]+)['"]\]:checked$/.exec(selector)?.[1];
      const radioLabels=(radios.get(radioName) || []).flatMap(id=>{
        const row=labels.get(id);
        const text=row?.label.replace(/^\d+\s*/, '');
        return text?[{...row,label:text}]:[];
      });
      if (!label && !radioLabels.length) return;
      const matches=selectors.get(binding.name) || [];
      matches.push(...(label?[label]:radioLabels));
      selectors.set(binding.name,matches);
    });
  });
  walk(createField,node=>{
    if (node.type!=='NewExpression' || node.callee.object?.name!=='calc' || !['Field','Side'].includes(node.callee.property?.name)) return;
    for (const prop of node.arguments[0]?.properties || []) {
      const value=prop.value?.type==='ConditionalExpression'?prop.value.test:prop.value;
      const binding=value?.type==='MemberExpression'?value.object.name:value?.name;
      const matches=selectors.get(binding);
      const names=[...new Set(matches?.map(entry=>entry.label))];
      if (names.length===1 && prop.key?.name) {
        const gates=matches.map(entry=>entry.generations);
        controls[prop.key.name]={name:names[0],doubles:matches.every(entry=>entry.doubles),
          group:matches.every(entry=>entry.group===matches[0].group)?matches[0].group:undefined,
          ally:matches.every(entry=>entry.ally) || undefined,
          generations:gates.every(Boolean)?[...new Set(gates.flat())].sort((a,b)=>a-b):undefined};
      }
    }
  });
  if (!Object.keys(controls).length) throw new Error('Missing Smogon environment controls');
  return controls;
}

function matchesGeneration(test,gen) {
  if (test.type==='LogicalExpression' && test.operator==='||') {
    return matchesGeneration(test.left,gen) || matchesGeneration(test.right,gen);
  }
  if (test.type==='BinaryExpression' && test.left.name==='gen' && test.right.type==='NumericLiteral') {
    if (test.operator==='===') return gen===test.right.value;
    if (test.operator==='>=') return gen>=test.right.value;
  }
  throw new Error('Unsupported Smogon generation condition');
}

function caseValue(statements,variable,gen) {
  for (const statement of statements) {
    if (statement.type==='IfStatement') {
      const branch=matchesGeneration(statement.test,gen)?statement.consequent:statement.alternate;
      const value=caseValue(branch?.type==='BlockStatement'?branch.body:branch?[branch]:[],variable,gen);
      if (value) return value;
    }
    const expr=statement.expression;
    if (expr?.type==='AssignmentExpression' && expr.left.object?.name===variable && expr.right.type==='StringLiteral') return expr.right.value;
  }
}

function readDefaults(body,label,gen) {
  const fn=body.find(node=>node.type==='FunctionDeclaration' && node.id.name===`autoset${label}`);
  const choices=fn?.body.body.find(node=>node.type==='SwitchStatement' && node.discriminant.name==='ability');
  if (!choices) throw new Error(`Missing Smogon autoset${label} switch`);
  const entries=[];
  let names=[];
  for (const {test,consequent} of choices.cases) {
    if (test?.type!=='StringLiteral') continue;
    names.push(test.value);
    if (!consequent.length) continue;
    const value=caseValue(consequent,`lastAuto${label}`,gen);
    if (!value) throw new Error(`Missing Smogon ${label} value for ${names.join(', ')}`);
    entries.push(...names.map(name=>[name,value]));
    names=[];
  }
  if (!entries.length || names.length) throw new Error(`Incomplete Smogon ${label} mapping`);
  return Object.fromEntries(entries);
}

export function readEnvironmentDefaults(source,modern) {
  const {body}=parse(source,{sourceType:'script'}).program;
  return Object.fromEntries([0,modern].map(gen=>[gen,{weather:readDefaults(body,'Weather',gen),terrain:readDefaults(body,'Terrain',gen)}]));
}

export function readOptionMetadata(source,html,gen) {
  const {body}=parse(source,{sourceType:'script'}).program;
  const variables=body.flatMap(node=>node.declarations || []);
  const status=Object.fromEntries((variables.find(node=>node.id.name==='CALC_STATUS')?.init?.properties || [])
    .map(row=>[row.key.value ?? row.key.name,row.value.value]));
  const bounds=Object.fromEntries((variables.find(node=>node.id.name==='bounds')?.init?.properties || []).flatMap(row=>
    row.value.type==='ArrayExpression' && row.value.elements.length===2 && row.value.elements.every(value=>value?.type==='NumericLiteral')
      ? [[row.key.value ?? row.key.name,row.value.elements.map(value=>value.value)]]:[]));
  const options={weather:[],terrain:[],status:[],alliesFainted:[],boostedStat:[],bounds};
  readMarkup(html,(entry,ancestors)=>{
    const {name,attrs}=entry;
    const {generations,doubles}=visibility(entry,ancestors);
    if (generations && !generations.includes(gen)) return;
    if (name==='input' && ['weather','terrain'].includes(attrs.name) && typeof attrs.value==='string') {
      const values=options[attrs.name];
      if (!values.some(row=>row.value===attrs.value)) values.push({value:attrs.value,doubles});
    }
    if (name!=='option' || typeof attrs.value!=='string') return;
    const select=ancestors.findLast(row=>row.name==='select');
    const key=['status','alliesFainted','boostedStat'].find(key=>select?.classes.includes(key));
    if (!key) return;
    const value=key==='status'?status[attrs.value]:key==='alliesFainted'?Number(attrs.value):attrs.value;
    if (value===undefined || typeof value==='number' && !Number.isInteger(value)) return;
    if (!options[key].some(row=>row.value===value)) options[key].push(key==='status'?{value,label:attrs.value}:{value});
  });
  if (!options.weather.length || !options.terrain.length || !options.status.length ||
      !['level','ivs','evs'].every(key=>bounds[key]?.[0]<=bounds[key]?.[1])) throw new Error('Missing Smogon option values');
  return options;
}

function numericOptions(html,selector,gen) {
  const values=new Set();
  for (const [,attributes,options] of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    if (!attributes.match(/\bclass="([^"]*)"/)?.[1].split(/\s+/).includes(selector.slice(1))) continue;
    for (const [,option] of options.matchAll(/<option\b([^>]*)>/gi)) {
      const classes=option.match(/\bclass="([^"]*)"/)?.[1].split(/\s+/) || [];
      const value=option.match(/\bvalue="(\d+)"/)?.[1];
      if (value!==undefined && (!classes.includes('gen-specific') || classes.includes(`g${gen}`))) values.add(Number(value));
    }
  }
  return [...values].sort((a,b)=>a-b);
}

function valueSelector(node) {
  let selector;
  walk(node,child=>{
    const find=child.callee?.object;
    const value=find?.arguments?.[0]?.value;
    if (child.type==='CallExpression' && child.callee.property?.name==='val' &&
        find?.callee?.property?.name==='find' && /^\.[\w-]+$/.test(value)) selector=value;
  });
  return selector;
}

export function readCounterControls(source,html,gen) {
  const {body}=parse(source,{sourceType:'script'}).program;
  const status=body.flatMap(node=>node.declarations || []).find(node=>node.id.name==='CALC_STATUS')?.init?.properties || [];
  const controls={Pokemon:{},Move:{}};
  for (const [kind,fn] of [['Pokemon','createPokemon'],['Move','getMoveDetails']]) {
    const root=body.find(node=>node.type==='FunctionDeclaration' && node.id.name===fn);
    const bindings=new Map();
    walk(root,node=>{if (node.type==='VariableDeclarator' && node.id.type==='Identifier') bindings.set(node.id.name,node.init);});
    walk(root,node=>{
      if (node.type!=='NewExpression' || node.callee.object?.name!=='calc' || node.callee.property?.name!==kind) return;
      for (const prop of node.arguments.at(-1)?.properties || []) {
        const value=prop.value?.type==='Identifier'?bindings.get(prop.value.name):prop.value;
        if (value?.type!=='ConditionalExpression') continue;
        const selector=valueSelector(value.consequent);
        if (!selector) continue;
        const values=numericOptions(html,selector,gen);
        if (!values.length) continue;
        const test=value.test;
        if (kind==='Pokemon') {
          if (test.operator!=='===' || valueSelector(test.left)!=='.status') continue;
          const statusId=status.find(row=>(row.key?.value ?? row.key?.name)===test.right.value)?.value?.value;
          if (statusId) controls.Pokemon[prop.key.name]={status:statusId,values};
        } else {
          if (test.callee?.property?.name!=='is' || test.arguments?.[0]?.value!==':visible') continue;
          controls.Move[prop.key.name]={values};
        }
      }
    });
  }
  return controls;
}
