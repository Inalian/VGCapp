import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as calc from '@smogon/calc';
import {championConfiguration, createCalculatorPokemon, fillMoveSlots, highestUsage, pokemonSettingsOptions, rankMoveChoices, renderStatControls} from '../src/pokemon-settings.js';

test('move fill prioritizes usage, then matching damaging types, then groups other types',()=>{
  const options=[['flamethrower',{type:'Fire',basePower:90}],['overheat',{type:'Fire',basePower:130}],
    ['earthquake',{type:'Ground',basePower:100}],['aerialace',{type:'Flying',basePower:60}],
    ['airslash',{type:'Flying',basePower:75}],['protect',{type:'Normal',basePower:0}]];
  const ranked=rankMoveChoices(options,['Fire'],{protect:0.3,earthquake:22});
  assert.deepEqual(ranked,['earthquake','protect','overheat','flamethrower','airslash','aerialace']);
  assert.deepEqual(rankMoveChoices(options,['Fire']),['overheat','flamethrower','airslash','aerialace','earthquake','protect']);
  assert.deepEqual(fillMoveSlots(['overheat','national-only','', 'overheat'],ranked),['overheat','earthquake','protect','flamethrower']);
  assert.deepEqual(fillMoveSlots(['overheat','','protect',''],ranked,true,false),['overheat','','protect','']);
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

test('pokemonSettingsOptions and renderStatControls share one template driven by display flags', () => {
  const champCalc = pokemonSettingsOptions({rule: 'champions', isTeamEditor: false, showMax: false, hasBoostStages: true});
  assert.deepEqual(champCalc, {
    pointLabel: '能力点数', sectionLabel: '能力点数', showBaseStats: true, showIVs: false, showStages: true,
    showCondition: true, showHP: true, showTera: false, showMax: false,
  });
  const gen9Calc = pokemonSettingsOptions({rule: 'gen9', isTeamEditor: false, showMax: true, hasBoostStages: true});
  assert.deepEqual(gen9Calc, {
    pointLabel: '努力', sectionLabel: '努力值', showBaseStats: true, showIVs: true, showStages: true,
    showCondition: true, showHP: true, showTera: true, showMax: true,
  });
  const teamEdit = pokemonSettingsOptions({rule: 'champions', isTeamEditor: true, showMax: true, hasBoostStages: true});
  assert.deepEqual(teamEdit, {
    pointLabel: '能力点数', sectionLabel: '能力点数', showBaseStats: true, showIVs: false, showStages: false,
    showCondition: false, showHP: false, showTera: false, showMax: false,
  });

  const baseArgs = {
    slot: 0, axes: ['hp', 'spe'], labels: ['HP', '速度'],
    baseStats: {hp: 80, spe: 100}, points: {hp: 32, spe: 0},
    ivs: () => 31, ivBounds: [0, 31], maxPoint: 32,
  };
  const teamHtml = renderStatControls({...baseArgs, pointLabel: teamEdit.pointLabel, showBaseStats: teamEdit.showBaseStats, showIVs: teamEdit.showIVs, showStages: teamEdit.showStages});
  assert.match(teamHtml, /class="stat-controls with-max has-base"/);
  assert.match(teamHtml, /<span>种族<\/span>/);
  assert.match(teamHtml, /<span class="stat-base">80<\/span>/);
  assert.doesNotMatch(teamHtml, /data-boost-picker/);

  const gen9Html = renderStatControls({...baseArgs, pointLabel: gen9Calc.pointLabel, showBaseStats: gen9Calc.showBaseStats, showIVs: gen9Calc.showIVs, showStages: gen9Calc.showStages});
  assert.match(gen9Html, /class="stat-controls with-max has-base has-ivs has-stages"/);
  assert.match(gen9Html, /<span>种族<\/span><span>个体<\/span><span>努力<\/span>/);
  assert.match(gen9Html, /<span class="stat-base">80<\/span>/);
  assert.match(gen9Html, /data-boost-picker="spe"/);
});
