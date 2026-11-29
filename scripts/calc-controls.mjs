import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {metadataFiles,readEngineMetadata} from '../src/engine-metadata.js';

const require=createRequire(import.meta.url);
const source=file=>require.resolve(`@smogon/calc/src/${file}.ts`);
export function readCalcControls() {
  return {files:metadataFiles.map(source),controls:readEngineMetadata(file=>readFileSync(source(file),'utf8'))};
}

export function calcControlsPlugin() {
  return {
    name:'smogon-calculator-controls',
    resolveId(id) { if (id==='virtual:calc-controls') return `\0${id}`; },
    load(id) {
      if (id!=='\0virtual:calc-controls') return;
      const {files,controls} = readCalcControls();
      const modern=readEngineMetadata(file=>readFileSync(source(file),'utf8'),9);
      files.forEach(file=>this.addWatchFile(file));
      return `export default ${JSON.stringify({0:controls,9:modern})};`;
    },
  };
}
