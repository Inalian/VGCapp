const defaults = {champions:{perStat:32,total:66},gen9:{perStat:252,total:510}};

export const investmentLimits = (snapshot,rule) => snapshot?.investmentLimits?.[rule] || defaults[rule];

// Champions' level-clause formula uses one EV step for the first point and two per point thereafter.
export const statPointsToEVs = points => 4 * Math.max(2 * points - 1, 0);

export function validInvestment(values,{perStat,total}) {
  return values.every(value=>Number.isInteger(value) && value>=0 && value<=perStat) &&
    values.reduce((sum,value)=>sum+value,0)<=total;
}
