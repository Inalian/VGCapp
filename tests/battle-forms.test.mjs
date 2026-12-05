import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  availableBattleForms,
  battleFormSwitchTarget,
  duplicateSpeciesMap,
  isBattleOnlyForm,
  mergedBattleForms,
  nextBattleForm,
  switchBattleFormState,
} from '../src/battle-forms.js';

const snapshot = JSON.parse(fs.readFileSync(new URL('../public/snapshot.json', import.meta.url), 'utf8'));

const forms={
  charizardmegax:['charizard'],
  charizardmegay:['charizard'],
  castformsunny:['castform'],
  castformrainy:['castform'],
  necrozmaultra:['necrozmadawnwings','necrozmaduskmane'],
};
const available=()=>true;
const eligible=()=>true;

test('chooses only forms whose requirements match the current configuration',()=>{
  const needs={charizardmegax:'X',charizardmegay:'Y'};
  const withItem=item=>id=>!needs[id] || needs[id]===item;
  assert.equal(nextBattleForm(forms,'charizard',undefined,available,withItem('Y')),'charizardmegay');
  assert.equal(nextBattleForm(forms,'charizard',undefined,available,withItem('')),undefined);
  assert.equal(nextBattleForm(forms,'charizardmegay','charizard',available,withItem('')),'charizard');
});

test('cycles through supported battle forms and returns to the actual starting form',()=>{
  assert.equal(nextBattleForm(forms,'castform',undefined,available,eligible),'castformsunny');
  assert.equal(nextBattleForm(forms,'castformsunny','castform',available,eligible),'castformrainy');
  assert.equal(nextBattleForm(forms,'castformrainy','castform',available,eligible),'castform');
  assert.equal(nextBattleForm(forms,'necrozmaultra','necrozmaduskmane',available,eligible),'necrozmaduskmane');
  assert.equal(nextBattleForm(forms,'charizard',undefined,()=>false,eligible),undefined);
});

test('battleFormSwitchTarget and switchBattleFormState enforce requirements and preserve origin ability',()=>{
  const species={
    charizard:{abilities:['Blaze'],requiredItems:[]},
    charizardmegax:{abilities:['Tough Claws'],requiredItems:['charizarditex']},
    palafin:{abilities:['Zero to Hero'],requiredItems:[]},
    palafinhero:{abilities:['Zero to Hero'],requiredItems:[]},
  };
  const requirements={
    charizardmegax:{},
    palafinhero:{ability:'Zero to Hero'},
  };
  const member={id:'charizard',ability:'Solar Power',item:'charizarditex',moves:[]};
  const target=battleFormSwitchTarget({
    forms,
    requirements,
    species,
    current:member,
    origin:undefined,
    available:Boolean,
    itemAvailable:item=>item==='charizarditex',
  });
  assert.equal(target,'charizardmegax');
  const mega=switchBattleFormState({
    forms,
    current:member,
    origin:undefined,
    targetId:target,
    abilitiesFor:id=>species[id].abilities,
  });
  assert.deepEqual(mega,{id:'charizardmegax',ability:'Tough Claws',formOrigin:{id:'charizard',ability:'Solar Power'}});
  const back=switchBattleFormState({
    forms,
    current:{...member,...mega},
    origin:mega.formOrigin,
    targetId:'charizard',
    abilitiesFor:()=>['Blaze','Solar Power'],
  });
  assert.deepEqual(back,{id:'charizard',ability:'Solar Power',formOrigin:undefined});
  assert.equal(battleFormSwitchTarget({
    forms,
    requirements,
    species,
    current:{id:'palafin',ability:'Torrent',item:'',moves:[]},
    origin:undefined,
    available:Boolean,
    itemAvailable:()=>true,
  }),undefined);
});

test('mergedBattleForms and isBattleOnlyForm cover champions and national battle-only forms',()=>{
  const merged=mergedBattleForms(snapshot);
  assert.deepEqual(merged.charizardmegax,['charizard']);
  assert.deepEqual(merged.charizardmegay,['charizard']);
  assert.equal(nextBattleForm(merged,'mewtwo',undefined,id=>Boolean(snapshot.species[id]),eligible),'mewtwomegax');
  assert.equal(nextBattleForm(merged,'mewtwomegax','mewtwo',id=>Boolean(snapshot.species[id]),eligible),'mewtwomegay');
  assert.equal(nextBattleForm(merged,'mewtwomegay','mewtwo',id=>Boolean(snapshot.species[id]),eligible),'mewtwo');

  assert.equal(isBattleOnlyForm(snapshot,'charizard'),false);
  assert.equal(isBattleOnlyForm(snapshot,'charizardmegax'),true);
  assert.equal(isBattleOnlyForm(snapshot,'palafin'),false);
  assert.equal(isBattleOnlyForm(snapshot,'palafinhero'),true);
  assert.equal(isBattleOnlyForm(snapshot,'rotomwash'),false);
});

test('availableBattleForms resolves usable in-battle transformations per scope',()=>{
  assert.deepEqual(availableBattleForms(snapshot,'charizard','champions'),['charizardmegax','charizardmegay']);
  assert.deepEqual(availableBattleForms(snapshot,'palafin','champions'),['palafinhero']);
  assert.deepEqual(availableBattleForms(snapshot,'greninjabond','champions'),[]);
  assert.deepEqual(availableBattleForms(snapshot,'mewtwo','national'),['mewtwomegax','mewtwomegay']);
});

test('duplicateSpeciesMap collapses mechanically identical forms purely via structured fields while preserving battle-distinct forms',()=>{
  const championsMap=duplicateSpeciesMap(snapshot,'champions');
  assert.equal(championsMap.get('vivillon'),'vivillon');
  assert.equal(championsMap.get('vivillonfancy'),'vivillon');
  assert.equal(championsMap.get('vivillonpokeball'),'vivillon');
  assert.equal(championsMap.get('polteageistantique'),'polteageist');
  assert.equal(championsMap.get('sinistchamasterpiece'),'sinistcha');
  assert.equal(championsMap.get('alcremierainbowswirl'),'alcremie');
  assert.equal(championsMap.get('squawkabillyblue'),'squawkabilly');
  assert.notEqual(championsMap.get('squawkabillyyellow'),'squawkabilly');
  assert.equal(championsMap.get('floetteeternal'),'floetteeternal');
  assert.equal(championsMap.get('mausholdfour'),'mausholdfour');
  assert.equal(championsMap.get('dudunsparcethreesegment'),'dudunsparcethreesegment');

  const nationalMap=duplicateSpeciesMap(snapshot,'national');
  assert.equal(nationalMap.get('cramorantgulping'),'cramorantgulping');
  assert.equal(nationalMap.get('cramorantgorging'),'cramorantgorging');
  assert.equal(nationalMap.get('pikachuphd'),'pikachuphd');
  assert.equal(nationalMap.get('pikachucosplay'),'pikachucosplay');
  assert.equal(nationalMap.get('gastrodoneast'),'gastrodon');
});
