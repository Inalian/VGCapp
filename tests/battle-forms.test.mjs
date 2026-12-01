import assert from 'node:assert/strict';
import test from 'node:test';
import {nextBattleForm} from '../src/battle-forms.js';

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
