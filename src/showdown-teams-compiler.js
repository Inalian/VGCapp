import {parse} from '@babel/parser';

const strippedDeclarations = new Set([
  'ImportDeclaration',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSDeclareFunction',
]);

const wrapperExpressions = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
]);

/** Strip TypeScript syntax from Showdown's sim/teams.ts so it can run directly in browsers and Node. */
export function compileShowdownTeamsSource(source) {
  const ast = parse(source, {sourceType:'module', plugins:['typescript'], attachComment:false});
  const cuts = [];
  const cut = (start, end) => {
    if (Number.isInteger(start) && Number.isInteger(end) && start < end) cuts.push([start, end]);
  };

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (strippedDeclarations.has(node.type)) {
      cut(node.start, node.end);
      return;
    }
    if (node.type === 'ExportDefaultDeclaration') {
      if (node.declaration?.type === 'Identifier') cut(node.start, node.end);
      else cut(node.start, node.declaration.start);
    } else if (node.type === 'ExportNamedDeclaration') {
      if (node.exportKind === 'type' || strippedDeclarations.has(node.declaration?.type)) {
        cut(node.start, node.end);
        return;
      }
      if (node.declaration) cut(node.start, node.declaration.start);
      else {
        cut(node.start, node.end);
        return;
      }
    } else if (node.type === 'TSTypeAnnotation' || node.type === 'TSTypeParameterDeclaration' || node.type === 'TSTypeParameterInstantiation') {
      cut(node.start, node.end);
      return;
    } else if (wrapperExpressions.has(node.type)) {
      cut(node.start, node.expression.start);
      cut(node.expression.end, node.end);
      walk(node.expression);
      return;
    } else if (node.type === 'Identifier' && node.optional && node.typeAnnotation) {
      const prefix = source.slice(node.start, node.typeAnnotation.start);
      const optionalMark = prefix.lastIndexOf('?');
      cut(optionalMark >= 0 ? node.start + optionalMark : node.typeAnnotation.start, node.typeAnnotation.end);
      return;
    } else if (node.type === 'TSParameterProperty') {
      cut(node.start, node.parameter.start);
      walk(node.parameter);
      return;
    } else if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ClassMethod', 'ObjectMethod'].includes(node.type)) {
      const first = node.params?.[0];
      if (first?.type === 'Identifier' && first.name === 'this') {
        let end = first.end;
        if (node.params.length > 1) {
          const comma = source.indexOf(',', end);
          if (comma !== -1) end = comma + 1;
        }
        cut(first.start, end);
      }
    } else if ((node.type === 'ClassDeclaration' || node.type === 'ClassExpression') && node.implements?.length && node.body) {
      const implementsKeyword = source.lastIndexOf('implements', node.implements[0].start);
      if (implementsKeyword !== -1) cut(implementsKeyword, node.body.start);
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === 'start' || key === 'end' || key === 'loc') continue;
      if (Array.isArray(value)) value.forEach(walk);
      else walk(value);
    }
  }

  walk(ast.program);
  cuts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [start, end] of cuts) {
    if (!merged.length || start > merged.at(-1)[1]) merged.push([start, end]);
    else merged.at(-1)[1] = Math.max(merged.at(-1)[1], end);
  }
  let code = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    code += source.slice(cursor, start);
    cursor = end;
  }
  code += source.slice(cursor);
  return code.trim();
}
