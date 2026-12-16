const defaults = {champions:{perStat:32,total:66},gen9:{perStat:252,total:510}};

export const investmentAxes = ['hp','atk','def','spa','spd','spe'];

export const investmentLimits = (snapshot,rule) => snapshot?.investmentLimits?.[rule] || defaults[rule];

export const investmentValues = points => investmentAxes.map(axis=>points?.[axis] ?? 0);

export const investmentTotal = points => investmentAxes.reduce((sum,axis)=>sum+(Number(points?.[axis]) || 0),0);

// Champions' level-clause formula uses one EV step for the first point and two per point thereafter.
export const statPointsToEVs = points => 4 * Math.max(2 * points - 1, 0);

export function validInvestment(values,{perStat,total}) {
  return values.every(value=>Number.isInteger(value) && value>=0 && value<=perStat) &&
    values.reduce((sum,value)=>sum+value,0)<=total;
}

export function fullStatPoints(snapshot,points) {
  const limit = investmentLimits(snapshot,'champions');
  const values = investmentValues(points);
  return validInvestment(values,limit) &&
    values.reduce((sum,value)=>sum+value,0) >= Math.min(limit.total,investmentAxes.length*limit.perStat);
}

export const teamHasStatPoints = sets => Array.isArray(sets) && sets.some(set=>investmentTotal(set?.evs ?? set?.points)>0);
