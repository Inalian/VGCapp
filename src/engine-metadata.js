import {parse} from '@babel/parser';

function walk(node, visit) {
  if (!node?.type) return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child=>walk(child,visit));
    else if (value?.type) walk(value,visit);
  }
}

const member = node => node?.type==='MemberExpression' && !node.computed ? node.property.name : undefined;
const andTerms = node => node?.type==='LogicalExpression' && node.operator==='&&'
  ? [...andTerms(node.left),...andTerms(node.right)] : [node];

function abilityNames(root) {
  const names = new Set();
  walk(root,node=>{
    if (node.type==='CallExpression' && member(node.callee)==='hasAbility') {
      for (const arg of node.arguments) if (arg.type==='StringLiteral') names.add(arg.value);
    }
  });
  return [...names].sort();
}

function speciesNames(root) {
  const names = new Set();
  walk(root,node=>{
    if (node.type==='CallExpression' && member(node.callee)==='named') {
      for (const arg of node.arguments) if (arg.type==='StringLiteral') names.add(arg.value);
    }
  });
  return [...names].sort();
}

function heldItemNames(root,program) {
  const groups=new Map();
  for (const statement of program.body) for (const {id,init} of statement.declarations || []) {
    if (id.type==='Identifier' && init?.type==='ArrayExpression') groups.set(id.name,init.elements);
  }
  const names=new Set();
  walk(root,node=>{
    if (node.type!=='CallExpression' || member(node.callee)!=='hasItem') return;
    for (const arg of node.arguments.flatMap(arg=>arg.type==='SpreadElement'?groups.get(arg.argument.name) || []:[arg])) {
      if (arg?.type==='StringLiteral') names.add(arg.value);
    }
  });
  return [...names];
}

function includesState(node, key, owner) {
  if (member(node)===key && node.object.name===owner) return true;
  if (node?.type==='LogicalExpression' && node.operator==='||') {
    return includesState(node.left,key,owner) || includesState(node.right,key,owner);
  }
  return false;
}

function sideFields(fn) {
  const owners = new Set(fn?.params.filter(param=>param.typeAnnotation?.typeAnnotation?.typeName?.name==='Side').map(param=>param.name));
  const fields = new Set();
  walk(fn,node=>{if (member(node) && owners.has(node.object.name)) fields.add(member(node));});
  return [...fields];
}

function boostStages(fn) {
  const arrays=new Map();
  let stages=[];
  walk(fn?.body,node=>{
    if (node.type==='VariableDeclarator' && node.init?.type==='ArrayExpression') {
      arrays.set(node.id.name,node.init.elements);
    }
    const position=node.property;
    if (node.type!=='MemberExpression' || !node.computed || position.type!=='BinaryExpression' ||
        position.operator!=='+' || position.left.type!=='NumericLiteral' || position.right.name!==fn.params[1]?.name) return;
    const rows=arrays.get(node.object.name);
    if (rows?.every(row=>row?.type==='ArrayExpression')) stages=rows.map((_,i)=>i-position.left.value);
  });
  return stages;
}

function typedHazards(fn) {
  const side=new Set(fn?.params.filter(param=>param.typeAnnotation?.typeAnnotation?.typeName?.name==='Side').map(param=>param.name));
  return (fn?.body.body || []).flatMap(branch=>{
    if (branch.type!=='IfStatement') return [];
    const input=andTerms(branch.test).find(term=>member(term) && side.has(term.object.name));
    if (!input) return [];
    let type,divisor;
    for (const {declarations} of branch.consequent.body || []) for (const {init} of declarations || []) {
      if (init?.type==='TSNonNullExpression' && member(init.expression.callee)==='get' && member(init.expression.callee.object)==='types') {
        const value=init.expression.arguments[0];
        if (value?.type==='TSAsExpression' && value.expression.type==='StringLiteral') type=value.expression.value;
      }
    }
    for (const {expression} of branch.consequent.body || []) {
      if (expression?.type!=='AssignmentExpression' || expression.left.name!=='damage' || expression.operator!=='+=') continue;
      const floor=expression.right.arguments?.[0];
      const ratio=floor?.arguments?.[0];
      if (member(expression.right.callee)==='max' && member(floor?.callee)==='floor' &&
          ratio?.operator==='/' && ratio.right.type==='NumericLiteral' && ratio.left.operator==='*' &&
          ratio.left.left.name==='effectiveness' && member(ratio.left.right.callee)==='maxHP') divisor=ratio.right.value;
    }
    return type && divisor?[[member(input),{type,divisor}]]:[];
  });
}

function inputTypes(state, data) {
  const aliases=new Map();
  walk(data,node=>{if (node.type==='TSTypeAliasDeclaration') aliases.set(node.id.name,node.typeAnnotation);});
  function describe(type) {
    if (type.type==='TSBooleanKeyword') return {kind:'boolean'};
    if (type.type==='TSNumberKeyword') return {kind:'number'};
    if (type.type==='TSTypeReference' && type.typeName.type==='TSQualifiedName') {
      const alias=aliases.get(type.typeName.right.name);
      if (alias) return describe(alias);
    }
    if (type.type==='TSLiteralType' && type.literal.type==='StringLiteral') return {kind:'choice',values:[type.literal.value]};
    if (type.type==='TSUnionType') {
      const members=type.types.map(describe);
      if (members.every(member=>member?.kind==='choice')) return {kind:'choice',values:[...new Set(members.flatMap(member=>member.values))]};
    }
  }
  const inputs={};
  walk(state,node=>{
    if (node.type!=='TSInterfaceDeclaration' || !['Field','Side','Pokemon','Move'].includes(node.id.name)) return;
    inputs[node.id.name]=Object.fromEntries(node.body.body.flatMap(member=>{
      const type=member.typeAnnotation && describe(member.typeAnnotation.typeAnnotation);
      return type?[[member.key.name,type]]:[];
    }));
  });
  if (!inputs.Field?.weather || !inputs.Field?.terrain || !inputs.Side?.isSwitching) throw new Error('Smogon field input definitions changed');
  return inputs;
}

function effectSources(roots) {
  const sources=new Map();
  const prerequisites={};
  const auraFields=new Set();
  function record(key,name) {
    if (!key || !name) return;
    if (!sources.has(key)) sources.set(key,new Set());
    sources.get(key).add(name);
  }
  for (const root of roots) {
    walk(root,fn=>{
      if (fn.type!=='FunctionDeclaration') return;
      const variables=new Map();
      walk(fn.body,node=>{if (node.type==='VariableDeclarator' && node.id.type==='Identifier' && node.init) variables.set(node.id.name,node.init);});
      function resolve(node) {
        const seen=new Set();
        while (node?.type==='Identifier' && variables.has(node.name) && !seen.has(node.name)) {
          seen.add(node.name);
          node=variables.get(node.name);
        }
        return node;
      }
      function alternatives(expression) {
        const node=resolve(expression);
        return node?.type==='LogicalExpression' && node.operator==='||'?[...alternatives(node.left),...alternatives(node.right)]:[node];
      }
      function fieldKey(node) {
        const key=member(node);
        return key && (['field','defenderSide','attackerSide','side'].includes(node.object.name) || ['defenderSide','attackerSide'].includes(member(node.object)))?key:undefined;
      }
      function fieldType(node) {
        if (node?.type!=='BinaryExpression' || node.operator!=='===' || member(node.left)!=='type' || node.left.object.name!=='move') return;
        return node.right.type==='StringLiteral'?node.right.value:undefined;
      }
      function fieldsIn(expression) {
        return alternatives(expression).flatMap(term=>andTerms(term).map(fieldKey).filter(Boolean));
      }
      walk(fn.body,node=>{
        if (node.type==='IfStatement') {
          const abilities=andTerms(node.test).filter(term=>term.type==='CallExpression' && member(term.callee)==='hasAbility' && term.arguments.length===1 && term.arguments[0].type==='StringLiteral');
          if (abilities.length===1) {
            const statements=node.consequent.type==='BlockStatement'?node.consequent.body:[node.consequent];
            for (const {expression} of statements) {
              if (expression?.type==='AssignmentExpression' && expression.operator==='=' && expression.right.type==='BooleanLiteral' && expression.right.value) {
                record(fieldKey(expression.left),abilities[0].arguments[0].value);
              }
            }
          }
          const outer=alternatives(node.test);
          const prerequisitesForBranch=fieldsIn(node.test);
          const usesTypedAbility=outer.some(term=>member(term?.callee)==='hasAbility' && resolve(term.arguments[0])?.type==='TemplateLiteral');
          if (usesTypedAbility && prerequisitesForBranch.length) {
            const children=node.consequent.type==='BlockStatement'?node.consequent.body:[node.consequent];
            for (const child of children) if (child.type==='IfStatement') {
              for (const key of fieldsIn(child.test)) prerequisites[key]=[...new Set(prerequisitesForBranch)];
            }
          }
        }
        if (node.type!=='LogicalExpression' || node.operator!=='||') return;
        const fields=[],names=[];
        for (const term of alternatives(node)) {
          const [a,b,...others]=andTerms(term);
          const key=fieldKey(a) || fieldKey(b);
          const type=fieldType(a) || fieldType(b);
          if (key && !others.length && (!b || type)) {fields.push([key,type]);continue;}
          const method=member(term?.callee);
          if (term?.type!=='CallExpression' || term.arguments.length!==1 || (method!=='hasAbility' && !(method==='named' && term.callee.object.name==='move'))) return;
          const arg=resolve(term.arguments[0]);
          if (arg?.type==='StringLiteral') names.push({name:arg.value});
          else if (arg?.type==='TemplateLiteral' && arg.expressions.length===1 && member(arg.expressions[0])==='type' && arg.expressions[0].object.name==='move') {
            names.push({pattern:arg.quasis.map(part=>part.value.cooked)});
          } else return;
        }
        const distinct=[...new Map(names.map(source=>[JSON.stringify(source),source])).values()];
        if (distinct.length!==1) return;
        for (const [key,type] of fields) {
          const [{name,pattern}]=distinct;
          record(key,name || (type && pattern?.join(type)));
          if (type && pattern) auraFields.add(key);
        }
      });
    });
  }
  for (const [key,requires] of Object.entries(prerequisites)) {
    if (requires.some(field=>auraFields.has(field))) auraFields.add(key);
  }
  return {effectSources:Object.fromEntries([...sources].map(([key,names])=>[key,[...names]])),
    effectPrerequisites:prerequisites,auraFields:[...auraFields]};
}

export const metadataFiles = ['mechanics/util','desc','state','data/interface'];

// Read the same dispatch table the package uses to select damage mechanics.
export function mechanicsByGeneration(source) {
  const {body}=parse(source,{sourceType:'module',plugins:['typescript']}).program;
  const imports=new Map();
  for (const node of body) {
    if (node.type!=='ImportDeclaration' || !/^\.\/mechanics\/\w+$/.test(node.source.value)) continue;
    for (const {local} of node.specifiers) imports.set(local.name,node.source.value.slice(2));
  }
  const table=body.flatMap(node=>node.declarations || []).find(d=>d.id.name==='MECHANICS')?.init?.elements;
  if (!table?.length) throw Error('无法识别 Smogon 引擎世代');
  return table.map(row=>imports.get(row?.name));
}

export function readEngineMetadata(read, mechanicsFile) {
  const [mechanics,util,description,state,data] = [mechanicsFile,...metadataFiles].map(file=>parse(read(file),{sourceType:'module',plugins:['typescript'],attachComment:false}).program);
  const helpers = new Map();
  walk(util,node=>{if (node.type==='FunctionDeclaration') helpers.set(node.id.name,node);});
  const reached = new Set();
  function visitCalls(root) {
    walk(root,node=>{
      if (node.type!=='CallExpression' || !helpers.has(node.callee.name) || reached.has(node.callee.name)) return;
      reached.add(node.callee.name);
      visitCalls(helpers.get(node.callee.name));
    });
  }
  visitCalls(mechanics);
  const hazards = description.body.find(node=>node.type==='FunctionDeclaration' && node.id.name==='getHazards');
  const spikeLayers = new Set([0]);
  walk(hazards,node=>{
    if (node.type==='BinaryExpression' && node.operator==='===' && member(node.left)==='spikes' && node.right.type==='NumericLiteral') {
      spikeLayers.add(node.right.value);
    }
  });

  const abilities = {abilityOn:new Set(),alliesFainted:new Set()};
  const moveCounterItems={};
  const field = new Set();
  const side = new Set();
  const switchingValues=new Set();
  for (const root of [mechanics,...[...reached].map(key=>helpers.get(key)),description]) {
    walk(root,node=>{
      const property = member(node);
      if (property && node.object.name==='field') field.add(property);
      if (property && (['attackerSide','defenderSide','side'].includes(node.object.name) ||
          ['attackerSide','defenderSide'].includes(member(node.object)))) side.add(property);
      if (node.type==='BinaryExpression' && node.operator==='===' && member(node.left)==='isSwitching' &&
          node.right.type==='StringLiteral') switchingValues.add(node.right.value);
      if (node.type!=='LogicalExpression' || node.operator!=='&&') return;
      const terms = andTerms(node);
      for (const term of terms) {
        if (term.type==='CallExpression' && member(term.callee)==='hasItem') {
          for (const part of terms) {
            const value=part.left?.type==='TSNonNullExpression'?part.left.expression:part.left;
            const key=member(value);
            if (!key || value.object.name!=='move' || part.type!=='BinaryExpression' || part.right.type!=='NumericLiteral') continue;
            const items=moveCounterItems[key] ||= [];
            for (const arg of term.arguments) if (arg.type==='StringLiteral' && !items.includes(arg.value)) items.push(arg.value);
          }
        }
        if (term.type!=='CallExpression' || member(term.callee)!=='hasAbility') continue;
        for (const [key,names] of Object.entries(abilities)) {
          if (!terms.some(part=>includesState(part,key,term.callee.object.name))) continue;
          for (const arg of term.arguments) if (arg.type==='StringLiteral') names.add(arg.value);
        }
      }
    });
  }
  for (const key of ['abilityOn','alliesFainted']) {
    if (!abilities[key].size) throw new Error(`Smogon 控件生成失败：${key}`);
  }
  const finalSpeed=helpers.get('getFinalSpeed');
  return {
      abilityOn:[...abilities.abilityOn].sort(),alliesFainted:[...abilities.alliesFainted].sort(),
      field:[...field].sort(),side:[...side].sort(),inputs:inputTypes(state,data),
      moveCounterItems,switchingValues:[...switchingValues],boostStages:boostStages(helpers.get('getModifiedStat')),
      ...effectSources([mechanics,description]),
      hazards:sideFields(hazards),typedHazards:Object.fromEntries(typedHazards(hazards)),spikeLayers:[...spikeLayers].sort((a,b)=>a-b),
      screens:sideFields(helpers.get('checkInfiltrator')),
      boostedStat:abilityNames(helpers.get('isQPActive')),
      speedAbilities:[...new Set([...abilityNames(finalSpeed),...abilityNames(helpers.get('isQPActive'))])],
      speedItems:heldItemNames(finalSpeed,util),
      speedItemSpecies:speciesNames(finalSpeed),
  };
}

