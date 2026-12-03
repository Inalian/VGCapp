import assert from 'node:assert/strict';
import test from 'node:test';
import {Generations} from '@smogon/calc';
import calcUtil from '@smogon/calc/dist/mechanics/util.js';
import {typeMatchups} from '../src/type-matchups.js';

const {getMoveEffectiveness} = calcUtil;

test('typeMatchups computes defensive effectiveness via Smogon getMoveEffectiveness', () => {
  const gen = Generations.get(0);
  const rows = Object.fromEntries(typeMatchups(gen, ['Grass', 'Poison'], getMoveEffectiveness));
  assert.equal(rows.Fire, 2);
  assert.equal(rows.Bug, 1);
  assert.equal(rows.Grass, 0.25);
  assert.equal(rows.Ground, 1);
  assert.equal('Stellar' in rows, false);

  const ghostDark = Object.fromEntries(typeMatchups(gen, ['Ghost', 'Dark'], getMoveEffectiveness));
  assert.equal(ghostDark.Fighting, 0);
  assert.equal(ghostDark.Fairy, 2);

  // Verify speed nature modifier table from Smogon Generations matches expectations
  assert.equal(gen.natures.get('timid')?.plus, 'spe');
  assert.equal(gen.natures.get('brave')?.minus, 'spe');
});
