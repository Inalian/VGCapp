const defaults = {champions:{perStat:32,total:66},gen9:{perStat:252,total:510}};

export const investmentLimits = (snapshot,rule) => snapshot?.investmentLimits?.[rule] || defaults[rule];

export function validInvestment(values,{perStat,total}) {
  return values.every(value=>Number.isInteger(value) && value>=0 && value<=perStat) &&
    values.reduce((sum,value)=>sum+value,0)<=total;
}
