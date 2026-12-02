import assert from 'node:assert/strict';
import test from 'node:test';
import {matchRelevance, nextSortOrder, sortMoveEntries, sortOwnerSpecies} from '../src/dex-sort.js';

const typeLabel = type => ({Fire:'火', Water:'水', Electric:'电', Normal:'一般'}[type] || type);
const categoryLabel = cat => ({Physical:'物理', Special:'特殊', Status:'变化'}[cat] || cat);

test('nextSortOrder cycles through default order, reverse order, and unsorted', () => {
  const current = {key: '', order: 0};
  assert.equal(nextSortOrder(current, 'power', 1), 1);
  current.key = 'power';
  current.order = 1;
  assert.equal(nextSortOrder(current, 'power', 1), -1);
  current.order = -1;
  assert.equal(nextSortOrder(current, 'power', 1), 0);
  assert.equal(nextSortOrder(current, 'bst', -1), -1);
  current.key = 'bst';
  current.order = -1;
  assert.equal(nextSortOrder(current, 'bst', -1), 1);
  current.order = 1;
  assert.equal(nextSortOrder(current, 'bst', -1), 0);
});

test('sortMoveEntries sorts by type, category, power, accuracy, version, and usage with nulls last', () => {
  const moves = [
    ['protect', {zh:'守住', type:'Normal', category:'Status', basePower:0, accuracy:true}, 60],
    ['thunderbolt', {zh:'十万伏特', type:'Electric', category:'Special', basePower:90, accuracy:100}, 45],
    ['hydropump', {zh:'水炮', type:'Water', category:'Special', basePower:110, accuracy:80}, 20],
    ['flareblitz', {zh:'闪焰冲锋', type:'Fire', category:'Physical', basePower:120, accuracy:100}, 30],
  ];
  const opts = {
    typeLabel,
    categoryLabel,
    termLabel: m => m.zh,
    scopeOf: id => (id === 'protect' || id === 'thunderbolt' ? 'champions' : 'national'),
  };

  assert.deepEqual(
    sortMoveEntries(moves, {key: 'power', order: -1}, opts).map(([id]) => id),
    ['flareblitz', 'hydropump', 'thunderbolt', 'protect'],
  );
  assert.deepEqual(
    sortMoveEntries(moves, {key: 'accuracy', order: 1}, opts).map(([id]) => id),
    ['hydropump', 'flareblitz', 'thunderbolt', 'protect'],
  );
  assert.deepEqual(
    sortMoveEntries(moves, {key: 'version', order: -1}, opts).map(([id]) => id),
    ['thunderbolt', 'protect', 'flareblitz', 'hydropump'],
  );
  assert.deepEqual(
    sortMoveEntries(moves, {key: 'usage', order: -1}, opts).map(([id]) => id),
    ['protect', 'thunderbolt', 'flareblitz', 'hydropump'],
  );
  assert.deepEqual(
    sortMoveEntries(moves, {key: '', order: 0}, {...opts, preserveOrder: true}).map(([id]) => id),
    ['protect', 'thunderbolt', 'hydropump', 'flareblitz'],
  );
});

test('sortOwnerSpecies supports version, type, total, and individual base stats', () => {
  const species = [
    ['charizard', {num:6, name:'Charizard', types:['Fire', 'Flying'], baseStats:{hp:78, atk:84, def:78, spa:109, spd:85, spe:100}}],
    ['blastoise', {num:9, name:'Blastoise', types:['Water'], baseStats:{hp:79, atk:83, def:100, spa:85, spd:105, spe:78}}],
    ['pikachu', {num:25, name:'Pikachu', types:['Electric'], baseStats:{hp:35, atk:55, def:40, spa:50, spd:50, spe:90}}],
  ];
  const totalStats = stats => Object.values(stats).reduce((sum, v) => sum + v, 0);
  const championIds = new Set(['pikachu', 'blastoise']);
  const opts = {championIds, typeLabel, totalStats};

  assert.deepEqual(sortOwnerSpecies(species, {key: 'num', order: -1}, opts).map(([id]) => id), ['pikachu', 'blastoise', 'charizard']);
  assert.deepEqual(sortOwnerSpecies(species, {key: 'num', order: 1}, opts).map(([id]) => id), ['charizard', 'blastoise', 'pikachu']);
  assert.deepEqual(sortOwnerSpecies(species, {key: 'version', order: -1}, opts).map(([id]) => id), ['blastoise', 'pikachu', 'charizard']);
  assert.deepEqual(sortOwnerSpecies(species, {key: 'spe', order: -1}, opts).map(([id]) => id), ['charizard', 'pikachu', 'blastoise']);
  assert.deepEqual(sortOwnerSpecies(species, {key: 'bst', order: -1}, opts).map(([id]) => id), ['charizard', 'blastoise', 'pikachu']);
  assert.deepEqual(sortOwnerSpecies(species, {key: 'type', order: 1}, opts).map(([id]) => id), ['pikachu', 'charizard', 'blastoise']);
  assert.deepEqual(sortOwnerSpecies(species, {key: '', order: 0}, opts).map(([id]) => id), ['charizard', 'blastoise', 'pikachu']);
});

test('matchRelevance prioritizes exact match, then prefix, then substring', () => {
  assert.equal(matchRelevance('守住', 'Protect', 'protect'), 0);
  assert.equal(matchRelevance('守住', 'Protect', 'pro'), 1);
  assert.equal(matchRelevance('广域防守', 'Wide Guard', '守'), 2);
  assert.equal(matchRelevance('守住', 'Protect', 'earthquake'), -1);
});
