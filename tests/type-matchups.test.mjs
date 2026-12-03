import assert from 'node:assert/strict';
import test from 'node:test';
import {Generations} from '@smogon/calc';
import calcUtil from '@smogon/calc/dist/mechanics/util.js';
import {typeMatchups} from '../src/type-matchups.js';
import {readSpeciesGeneration} from '../src/upstream.js';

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

test('readSpeciesGeneration adapts directly to upstream dex-species.ts thresholds', () => {
  const resolver = readSpeciesGeneration(`
    export class Species {
      constructor(data: any) {
        if (!this.gen && this.num >= 1) {
          if (this.num >= 1026 || this.forme.includes('Galar2')) {
            this.gen = 10;
          } else if (this.num >= 906 || this.forme.includes('Paldea')) {
            this.gen = 9;
          } else if (this.num >= 810 || ['Gmax', 'Hisui'].includes(this.forme)) {
            this.gen = 8;
          } else if (this.num >= 650 || this.isMega || this.isPrimal) {
            this.gen = 6;
          } else {
            this.gen = 1;
          }
        }
      }
    }
  `);
  assert.equal(resolver({num: 1026, forme: ''}), 10);
  assert.equal(resolver({num: 25, forme: 'Paldea'}), 9);
  assert.equal(resolver({num: 59, forme: 'Hisui'}), 8);
  assert.equal(resolver({num: 3, forme: 'Mega', mega: true}), 6);
  assert.equal(resolver({num: 25, forme: ''}), 1);
});
