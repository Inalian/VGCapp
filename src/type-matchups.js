export function typeMatchups(types,speciesTypes,attacking) {
  const standard=[...types].filter(type=>type.name!=='???' && type.name!=='Stellar');
  const ownTypes=speciesTypes.map(name=>types.get(name.toLowerCase())).filter(Boolean);
  return standard.map(type=>{
    const multiplier=attacking && ownTypes.length
      ? Math.max(...ownTypes.map(own=>own.effectiveness[type.name] ?? 1))
      : ownTypes.reduce((value,own)=>value*(type.effectiveness[own.name] ?? 1),1);
    return [type.name,multiplier];
  });
}
