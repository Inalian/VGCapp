import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import defaults from '../src/smogon-field-defaults.json' with {type:'json'};
import {mechanicsByGeneration,metadataFiles,readEngineMetadata} from '../src/engine-metadata.js';

const require=createRequire(import.meta.url);
const source=file=>require.resolve(`@smogon/calc/src/${file}.ts`);
const read=file=>readFileSync(source(file),'utf8');
const dispatch=mechanicsByGeneration(read('calc'));
export const mainline=dispatch.findLastIndex((file,num)=>file && defaults.generations[num] && defaults.options[num] && defaults.controls[num]);
if (mainline<=0) throw Error('没有匹配的正作引擎与环境配置');

export const newestMechanics=dispatch.findLastIndex(Boolean);
export function readCalcControls() {
  return Object.fromEntries([0,mainline].map(gen=>[gen,readEngineMetadata(read,dispatch[gen])]));
}

export function calcControlsPlugin() {
  return {
    name:'smogon-calculator-controls',
    resolveId(id) { if (id==='virtual:calc-controls') return `\0${id}`; },
    load(id) {
      if (id!=='\0virtual:calc-controls') return;
      const controls=readCalcControls();
      for (const file of ['calc',dispatch[0],dispatch[mainline],...metadataFiles]) this.addWatchFile(source(file));
      return `export default ${JSON.stringify(controls)};`;
    },
  };
}
