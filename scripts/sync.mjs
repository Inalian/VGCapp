import {mainline} from './calc-controls.mjs';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {syncPokeApi,syncSmogon,syncUpstream} from '../src/upstream.js';
import {syncChampionSnapshot} from './sync-champion-data.mjs';

const path = resolve(process.env.VGC_SNAPSHOT || 'public/snapshot.json');
function upstreamUrl(request) {
  if (request === 'showdown-head') return 'https://github.com/smogon/pokemon-showdown.git/info/refs?service=git-upload-pack';
  if (request === 'pokeapi-head') return 'https://github.com/PokeAPI/pokeapi.git/info/refs?service=git-upload-pack';
  if (request.startsWith('pokeapi/')) {
    const [,revision,file]=request.split('/');
    return `https://raw.githubusercontent.com/PokeAPI/pokeapi/${revision}/data/v2/csv/${file}`;
  }
  if (request.startsWith('showdown/')) return `https://raw.githubusercontent.com/smogon/pokemon-showdown/${request.slice(9)}`;
  if (request.startsWith('stats/')) return `https://www.smogon.com/${request}`;
  throw new Error('未知的数据来源');
}

const previous = await readFile(path,'utf8').then(JSON.parse).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
const baseline = previous && process.argv.includes('--rebuild') ? {...previous,schema:0} : previous;
const get=request=>fetch(upstreamUrl(request),{signal:AbortSignal.timeout(30000)});
let snapshot=await syncUpstream(get,baseline,console.log,mainline).catch(error=>{
  if (!previous) throw error;
  process.exitCode=1;
  console.warn('Showdown 同步失败，保留离线图鉴',error.message);
  return previous;
});
try {
  const stats=await syncSmogon(get,snapshot);
  snapshot=stats.snapshot;
  for (const {key,mode,status,report} of stats.reports) console.log('Smogon',key,mode,status,report?.format || '',report?.month || '');
} catch (error) {console.warn('Smogon 同步失败',error.message);}
try {
  snapshot=await syncPokeApi(get,snapshot);
  console.log('PokéAPI',snapshot.sources.pokeapi.revision);
} catch (error) {console.warn('PokéAPI 同步失败',error.message);}
await syncChampionSnapshot(snapshot);
await mkdir(dirname(path),{recursive:true});
await writeFile(`${path}.tmp`,JSON.stringify(snapshot));
await rename(`${path}.tmp`,path);
console.log(`已同步 ${Object.keys(snapshot.species).length} 种形态`);
