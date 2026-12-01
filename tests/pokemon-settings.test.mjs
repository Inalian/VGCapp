import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as calc from '@smogon/calc';
import {championConfiguration, createCalculatorPokemon, fillMoveSlots, highestUsage, rankMoveChoices} from '../src/pokemon-settings.js';

test('move fill prioritizes usage, then matching damaging types, then groups other types',()=>{
  const options=[['flamethrower',{type:'Fire',basePower:90}],['overheat',{type:'Fire',basePower:130}],
    ['earthquake',{type:'Ground',basePower:100}],['aerialace',{type:'Flying',basePower:60}],
    ['airslash',{type:'Flying',basePower:75}],['protect',{type:'Normal',basePower:0}]];
  const ranked=rankMoveChoices(options,['Fire'],{protect:0.3,earthquake:22});
  assert.deepEqual(ranked,['earthquake','protect','overheat','flamethrower','airslash','aerialace']);
  assert.deepEqual(rankMoveChoices(options,['Fire']),['overheat','flamethrower','airslash','aerialace','earthquake','protect']);
  assert.deepEqual(fillMoveSlots(['overheat','national-only','', 'overheat'],ranked),['overheat','earthquake','protect','flamethrower']);
});

test('effect defaults select the highest applicable positive usage and respect no item',()=>{
  assert.equal(highestUsage({foreign:99,second:62,first:0.1},id=>id!=='foreign'),'second');
  assert.equal(highestUsage({item:9,'':40},()=>true),'');
  assert.equal(highestUsage({item:0},()=>true),undefined);
});

test('Champion configuration checks the current item and the species move pool', () => {
  const snapshot = JSON.parse(readFileSync(new URL('../public/snapshot.json', import.meta.url)));
  const base = {id:'venusaur', ability:'overgrow', item:'leftovers', moves:['acidspray', '']};
  assert.equal(championConfiguration(snapshot, base), true);
  assert.equal(championConfiguration(snapshot, {...base, item:'rustedsword'}), false);
  assert.equal(championConfiguration(snapshot, {...base, moves:['thunderbolt']}), false);
  const mega = {...base, id:'venusaurmega', ability:'thickfat', item:'venusaurite'};
  assert.equal(championConfiguration(snapshot, mega, 'venusaur'), true);
  assert.equal(championConfiguration(snapshot, {...mega, item:''}, 'venusaur'), false);
});

test('Champion custom level and HP survive the calculator copying its combatants', () => {
  const generation = calc.Generations.get(0);
  const create = (name, level, curHP) => createCalculatorPokemon(calc, generation, name,
    {level, curHP, nature:'Timid', evs:{spe:32}});
  const attacker = create('Pikachu', 75, 150);
  const defender = create('Blastoise', 50);
  const result = calc.calculate(generation, attacker, defender, new calc.Move(generation, 'Thunderbolt'));
  const standard = calc.calculate(generation, create('Pikachu', 50), defender, new calc.Move(generation, 'Thunderbolt'));
  assert.equal(result.attacker.level, 75);
  assert.equal(result.attacker.curHP(), 150);
  assert.equal(result.attacker.rawStats.spe, 231);
  assert.ok(result.range()[0] > standard.range()[0]);
});
