import {parse} from '@babel/parser';

function walk(node, visit) {
  if (!node?.type) return;
  visit(node);
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(value=>walk(value,visit));
    else walk(child,visit);
  }
}

export function readEnvironmentControls(source, html) {
  const labels=new Map();
  const ancestors=[];
  for (const tag of html.matchAll(/<(\/?)([a-z][\w-]*)([^<>]*)>/gi)) {
    const [,closing,name,attributes]=tag;
    if (closing) {
      const index=ancestors.findLastIndex(entry=>entry.name===name);
      if (index>=0) ancestors.length=index;
      continue;
    }
    const classes=(attributes.match(/\bclass="([^"]*)"/)?.[1] || '').split(/\s+/);
    const doubles=classes.includes('format-specific') && classes.includes('doubles');
    if (name==='label') {
      const id=attributes.match(/\bfor="([\w-]+)"/)?.[1];
      const label=/^([^<]+)<\/label>/i.exec(html.slice(tag.index+tag[0].length,tag.index+tag[0].length+160))?.[1]?.trim();
      if (id && label) labels.set(id,{label,doubles:doubles || ancestors.some(entry=>entry.doubles)});
    }
    if (!['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'].includes(name)) ancestors.push({name,doubles});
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
      const label=labels.get(/^#([\w-]+)$/.exec(child.arguments[0]?.value ?? '')?.[1]);
      if (!label) return;
      const matches=selectors.get(binding.name) || [];
      matches.push(label);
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
      if (names.length===1 && prop.key?.name) controls[prop.key.name]={name:names[0],doubles:matches.every(entry=>entry.doubles)};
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

export function readEnvironmentDefaults(source) {
  const {body}=parse(source,{sourceType:'script'}).program;
  return Object.fromEntries([0,9].map(gen=>[gen,{weather:readDefaults(body,'Weather',gen),terrain:readDefaults(body,'Terrain',gen)}]));
}
