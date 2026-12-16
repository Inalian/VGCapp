const id = value=>value.toLowerCase().replace(/[^a-z0-9]/g,'');

export function legacyEffectField(effect,controls,ui,generation) {
  const target=effect.scope==='pseudoWeather'?'Field':effect.scope==='allySide' || effect.scope==='foeSide'?'Side':null;
  const move=generation.moves.get(effect.condition)?.name;
  if (!target || !move) return undefined;
  const fields=controls[target==='Field'?'field':'side'].filter(key=>controls.inputs[target][key]?.kind==='boolean');
  const direct=fields.filter(key=>ui[key]?.name===move || controls.effectSources?.[key]?.includes(move));
  if (direct.length) return direct.length===1?direct[0]:undefined;
  if (target!=='Side' || !effect.hazard) return undefined;
  const accepted=fields.filter(key=>controls.typedHazards?.[key]?.type===effect.hazard.type && controls.typedHazards[key].divisor===effect.hazard.divisor);
  return accepted.length===1?accepted[0]:undefined;
}

export function environmentAvailability(controls, ui, generation, snapshot, scope, mode) {
  const rule=generation.num===0?'champions':'national';
  const dex=snapshot?.[generation.num===0?'champions':'national'];
  const freeNational=rule==='national' && scope==='national';
  const rules=freeNational?undefined:snapshot?.fieldRules?.[rule]?.[mode];
  const moves=new Set(), abilities=new Set();
  const maxSources=new Map();
  if (rule==='national') for (const species of generation.species) {
    const name=species.canGigantamax;
    const entry=snapshot?.species?.[species.id];
    if (!name || !entry || scope==='champions' && !entry.champions) continue;
    const move=generation.moves.get(id(name));
    if (!move) continue;
    for (const effect of snapshot.legacyMechanics?.effects?.[move.id] || []) {
      // Conditions shared with a regular move keep their standard control and group.
      if (!['allySide','foeSide'].includes(effect.scope) || !generation.moves.get(effect.condition)?.isMax) continue;
      const key=legacyEffectField(effect,controls,ui,generation);
      if (key) maxSources.set(key,move.name);
    }
  }
  for (const [key,entry] of Object.entries(snapshot?.species || {})) {
    if (scope==='champions' && (!entry.champions || (rule==='champions' && !entry.legal?.[mode]))) continue;
    const national=entry.national;
    if (rules?.species?.[key]===false) continue;
    if (rule==='national' && !freeNational && !national && !generation.species.get(id(entry.name))) continue;
    const pool=rule==='national' || !entry.champions?national?.pool || entry.pool:entry.pool;
    const traits=rule==='national'?national?.abilities || entry.abilities:entry.abilities;
    for (const move of pool || []) moves.add(move);
    for (const ability of traits || []) abilities.add(ability);
  }
  const allowed=(kind,key,record)=> {
    if (!record) return false;
    if (freeNational) return record.available || record.nonstandard==='Past';
    return rules?.[kind]?.[key]!==false &&
      (record.available || rules?.[kind]?.[key]===true || record.nonstandard && rules?.tags?.[id(record.nonstandard)]===true);
  };
  const sources={};
  const disabled=new Map();
  const hasControl=key=>ui[key] && (generation.num===0 || !ui[key].generations || ui[key].generations.includes(generation.num));
  function accepts(key) {
    const link=ui[key];
    if (maxSources.has(key)) {
      sources[key]={name:maxSources.get(key),kind:'move',gigantamax:true};
      if (link?.doubles && mode!=='doubles') disabled.set(key,'仅双打');
      return true;
    }
    const existingAura=controls.auraFields?.includes(key);
    // Doubles can contain an aura source outside the two combatants passed to the engine.
    if (existingAura ? mode!=='doubles' : !hasControl(key)) return false;
    const candidates=[...(link?[link.name]:[]),...(controls.effectSources?.[key] || [])];
    for (const name of candidates) {
      const keyId=id(name);
      const ability=dex?.abilities[keyId], move=dex?.moves[keyId];
      if (generation.abilities.get(keyId)?.name===name && ability?.name===name && abilities.has(keyId) && allowed('abilities',keyId,ability)) {
        sources[key]={name,kind:'ability'};
      } else if (generation.moves.get(keyId)?.name===name && move?.name===name && moves.has(keyId) && allowed('moves',keyId,move)) {
        sources[key]={name,kind:'move'};
      }
      if (sources[key]) {
        if (existingAura) sources[key].group='auras';
        else if (link?.group) sources[key].group=link.group;
        const teammate=link?.ally && !controls.screens.includes(key) && !controls.hazards.includes(key);
        if ((link?.doubles || teammate) && mode!=='doubles') disabled.set(key,'仅双打');
        return true;
      }
    }
    return false;
  }
  const field=new Set(controls.field.filter(key=>controls.inputs.Field[key] && !['weather','terrain','gameType'].includes(key) && accepts(key)));
  const side=new Set(controls.side.filter(key=>controls.inputs.Side[key] &&
    (key==='isSwitching'?hasControl(key) && controls.switchingValues.length:accepts(key))));
  for (const [key,requires] of Object.entries(controls.effectPrerequisites || {})) {
    if (field.has(key) && requires.every(effect=>!field.has(effect) || disabled.has(effect))) disabled.set(key,'当前规则缺少前置效果');
  }
  return {field,side,sources,disabled};
}
