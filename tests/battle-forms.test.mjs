import assert from 'node:assert/strict';
import test from 'node:test';
import {battleFormSwitchTarget, nextBattleForm, switchBattleFormState} from '../src/battle-forms.js';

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
