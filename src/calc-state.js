import {engine} from './engine.js';
import {environmentAvailability} from './environment-availability.js';

const id = name => name.toLowerCase().replace(/[^a-z0-9]/g,'');
export function calculationSettings(gen, snapshot, scope, mode) {
  const controls=engine.controls[gen];
  const {Field:fieldInputs,Side:sideInputs,Pokemon:pokemonInputs}=controls.inputs;
  const {field,side,sources,disabled}=environmentAvailability(controls,engine.environmentControls?.[gen] || {},engine.api.Generations.get(gen),snapshot,scope,mode);
  const switching={...sideInputs.isSwitching,values:sideInputs.isSwitching.values.filter(value=>controls.switchingValues.includes(value))};
  return {fieldInputs,sideInputs:{...sideInputs,isSwitching:switching},pokemonInputs,spikeLayers:controls.spikeLayers,
    abilityControls:Object.fromEntries(['abilityOn','alliesFainted','boostedStat'].map(key=>[key,new Set(controls[key].map(id))])),
    speedAbilities:new Set(controls.speedAbilities),supportedField:field,supportedSide:side,environmentSources:sources,disabledEnvironment:disabled,
    hazardFields:new Set(controls.hazards),screenFields:new Set(controls.screens)};
}

export const {abilityControls,speedAbilities}=calculationSettings(0);

export const globalEffects = {
  isGravity:'重力', isMagicRoom:'魔法空间', isWonderRoom:'奇妙空间',
  isBeadsOfRuin:'灾祸之玉', isTabletsOfRuin:'灾祸之简', isSwordOfRuin:'灾祸之剑', isVesselOfRuin:'灾祸之鼎',
};

export const sideEffects = {
  isTailwind:'顺风', isReflect:'反射壁', isLightScreen:'光墙', isAuroraVeil:'极光幕',
  isHelpingHand:'帮助', isFriendGuard:'友情防守', isBattery:'蓄电池', isPowerSpot:'能量点', isSteelySpirit:'钢之意志',
  isProtected:'守住', isCharge:'充电', isPowerTrick:'力量戏法', isFlowerGift:'花之礼', isForesight:'识破',
  isSR:'隐形岩', isSeeded:'寄生种子', isNightmared:'恶梦', isSaltCured:'盐腌',
};

export function abilityEnvironment(key,ability,gen) {
  const value = engine.defaults?.[gen]?.[key]?.[ability];
  return engine.controls[gen].inputs.Field[key].values.includes(value)?value:undefined;
}

export function environmentValues(key,gen,mode) {
  const accepted=engine.controls[gen].inputs.Field[key].values;
  return (engine.options?.[gen]?.[key] || []).filter(row=>accepted.includes(row.value) && (!row.doubles || mode==='doubles')).map(row=>row.value);
}

export function createBattleField(field, mode, attackerIndex, gen, {sideFields,globalFields,disabled}) {
  const controls=engine.controls[gen];
  const {Field:fieldInputs,Side:sideInputs}=controls.inputs;
  const readInputs = (values,types,allowed)=>Object.fromEntries(Object.entries(values || {}).filter(([key,value])=>{
    if (disabled.has(key) || !allowed.has(key)) return false;
    if (key==='isSwitching' && !controls.switchingValues.includes(value)) return false;
    if (key==='spikes' && !controls.spikeLayers.includes(value)) return false;
    const spec=types[key];
    return spec?.kind==='choice'?spec.values.includes(value):typeof value===spec?.kind;
  }));
  const side = index=>readInputs(field.sides[index],sideInputs,sideFields);
  return new engine.api.Field({
    ...readInputs({...field,isGravity:Boolean(field.isGravity ?? field.gravity)},fieldInputs,globalFields),
    weather:environmentValues('weather',gen,mode).includes(field.weather)?field.weather:undefined,
    terrain:environmentValues('terrain',gen,mode).includes(field.terrain)?field.terrain:undefined,
    gameType:mode==='singles'?'Singles':'Doubles',
    attackerSide:side(attackerIndex), defenderSide:side(1-attackerIndex),
  });
}
