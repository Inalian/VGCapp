export function typeMatchups(generation, speciesTypes, moveEffectiveness) {
  const standard=[...generation.types].filter(type=>type.name!=='???' && type.name!=='Stellar');
  return standard.map(type=>{
    const move={type:type.name,named:()=>false,hasType:(...names)=>names.includes(type.name)};
    const multiplier=speciesTypes.reduce((value,own)=>value*(
      moveEffectiveness?moveEffectiveness(generation,move,own):type.effectiveness[own] ?? 1
    ),1);
    return [type.name,multiplier];
  });
}
