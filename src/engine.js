import {engineInvestment} from './investment.js';
import * as bundled from '@smogon/calc';
import {checkAirLock,checkItem,getFinalSpeed,getModifiedStat,getMoveEffectiveness,getQPBoostedStat,isQPActive} from '@smogon/calc/dist/mechanics/util.js';
import packageInfo from '@smogon/calc/package.json';
import bundledControls from 'virtual:calc-controls';
import bundledDefaults from './smogon-field-defaults.json';

const bundledSpeed={checkAirLock,checkItem,getFinalSpeed,getModifiedStat,getMoveEffectiveness,getQPBoostedStat,isQPActive};
const bundledGeneration=Math.max(...Object.keys(bundledControls).map(Number));
export let engine={mainline:bundledGeneration,api:bundled,speed:bundledSpeed,version:packageInfo.version,controls:bundledControls,defaults:bundledDefaults.generations,environmentControls:bundledDefaults.controls,counters:bundledDefaults.counters,options:bundledDefaults.options};

export const generationFor=scope=>engine.api.Generations.get(scope==='national'?engine.mainline:0);

const root='/upstream/calc';
const versionPattern=/^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const integrityPattern=/^sha512-([A-Za-z0-9+/]{86}==)$/;
const limits={archive:12_000_000,expanded:60_000_000};

export function newerEngine(version,baseline=engine.version) {
  if (!versionPattern.test(version) || !versionPattern.test(baseline)) return false;
  const current=baseline.split('.').map(Number);
  const difference=version.split('.').map((part,i)=>Number(part)-current[i]).find(Boolean);
  return difference>0;
}

async function download(url) {
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(25000)});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

export async function latestEngine() {
  const {version,dist,gitHead}=await (await download(`${root}/latest`)).json();
  if (!versionPattern.test(version) || !integrityPattern.test(dist?.integrity)) throw new Error('Smogon 发布信息格式不兼容');
  const needsControlRefresh=version===engine.version && newerEngine(version,packageInfo.version) &&
    (!Object.keys(engine.environmentControls || {}).length || !Object.keys(engine.counters || {}).length || !Object.keys(engine.options || {}).length);
  if (!newerEngine(version) && !needsControlRefresh) return null;
  const archive=await (await download(`${root}/${version}.tgz`)).blob();
  return {version,integrity:dist.integrity,gitHead,archive};
}

async function filesFrom(record,paths) {
  const integrity=integrityPattern.exec(record.integrity)?.[1];
  if (!versionPattern.test(record.version) || !integrity || !(record.archive instanceof Blob) || record.archive.size>limits.archive) throw new Error('引擎包格式不兼容');
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-512',await record.archive.arrayBuffer()));
  if (btoa(String.fromCharCode(...hash))!==integrity) throw new Error('引擎包完整性校验失败');
  const reader=record.archive.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks=[];
  let length=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      length+=value.byteLength;
      if (length>limits.expanded) throw new Error('引擎包过大');
      chunks.push(value);
    }
  } finally {await reader.cancel();}
  const tar=new Uint8Array(await new Blob(chunks).arrayBuffer());
  const utf8=new TextDecoder();
  const files=new Map();
  for (let offset=0;offset+512<=tar.length;) {
    const name=utf8.decode(tar.subarray(offset,offset+100)).split('\0')[0];
    if (!name) break;
    const header=utf8.decode(tar.subarray(offset+124,offset+136)).split('\0')[0].trim();
    const size=/^[0-7]+$/.test(header)?Number.parseInt(header,8):NaN;
    const start=offset+512;
    if (!Number.isSafeInteger(size) || size>tar.length-start) throw new Error('引擎包归档无效');
    if (paths.has(name) || /^package\/src\/mechanics\/\w+\.ts$/.test(name)) files.set(name,utf8.decode(tar.subarray(start,start+size)));
    offset=start+Math.ceil(size/512)*512;
  }
  if ([...paths].some(path=>!files.has(path))) throw new Error('引擎缺少浏览器文件或控制定义');
  return files;
}

function script(source) {
  const url=URL.createObjectURL(new Blob([source],{type:'application/javascript'}));
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const finish=()=>{script.remove();URL.revokeObjectURL(url);};
    script.src=url;
    script.onload=()=>{finish();resolve();};
    script.onerror=()=>{finish();reject(new Error('浏览器引擎加载失败'));};
    document.head.append(script);
  });
}

export async function prepareEngine(record,{refreshEnvironment=false}={}) {
  const {metadataFiles,readEngineMetadata,mechanicsByGeneration}=await import('./engine-metadata.js');
  const browserFiles=['package/dist/data/production.min.js','package/dist/production.min.js'];
  const source=file=>`package/src/${file}.ts`;
  const speedFile='package/dist/mechanics/util.js';
  const files=await filesFrom(record,new Set(['package/package.json',speedFile,...browserFiles,source('calc'),...metadataFiles.map(source)]));
  const info=JSON.parse(files.get('package/package.json'));
  if (info.name!=='@smogon/calc' || info.version!==record.version) throw new Error('引擎包版本不匹配');
  const read=file=>files.get(source(file));
  const dispatch=mechanicsByGeneration(read('calc'));
  const mainline=dispatch.findLastIndex(file=>file && read(file));
  if (mainline<bundledGeneration || !dispatch[0]) throw Error('没有兼容的正作引擎');
  const controls=Object.fromEntries([0,mainline].map(gen=>[gen,readEngineMetadata(read,dispatch[gen])]));
  let defaults=record.defaults || {};
  let environmentControls=record.environmentControls || {};
  let counters=record.counters || {};
  let options=record.options || {};
  if (refreshEnvironment) {
    if (!/^[0-9a-f]{40}$/.test(record.gitHead ?? '')) throw new Error('Smogon 发布包缺少对应的源码提交');
    const {readCounterControls,readEnvironmentDefaults,readEnvironmentControls,readOptionMetadata}=await import('./environment-metadata.js');
    const [shared,html,champions]=await Promise.all(['js','html','champions.html'].map(async type=>(await download(`${root}/source/${record.gitHead}.${type}`)).text()));
    defaults=readEnvironmentDefaults(shared,mainline);
    environmentControls={0:readEnvironmentControls(shared,champions),[mainline]:readEnvironmentControls(shared,html)};
    counters={0:readCounterControls(shared,champions,0),[mainline]:readCounterControls(shared,html,mainline)};
    options={0:readOptionMetadata(shared,champions,0),[mainline]:readOptionMetadata(shared,html,mainline)};
  }
  if (![0,mainline].every(gen=>Object.keys(environmentControls[gen] || {}).length && defaults[gen]?.weather && defaults[gen]?.terrain)) {
    throw new Error('Smogon 环境控件或自动天气／场地定义不完整');
  }
  const previous=window.calc;
  let api;
  try {
    delete window.calc;
    for (const path of browserFiles) await script(files.get(path));
    const speedNames=Object.keys(bundledSpeed);
    // This is the official npm module from the same verified archive as the browser build.
    await script(`(function () {
      const exports={};
      const require=name=>{
        if (name==='../util') return {toID:window.calc.toID};
        if (name==='../stats') return {Stats:window.calc.Stats};
        throw new Error('Unsupported speed module dependency');
      };
      ${files.get(speedFile)}
      window.calc.vgcSpeed=Object.fromEntries(${JSON.stringify(speedNames)}.map(name=>[name,exports[name]]));
    })();`);
    api=window.calc;
    const speed=api?.vgcSpeed;
    if (!speedNames.every(name=>typeof speed?.[name]==='function')) throw new Error('Smogon 速度接口不兼容');
    let stats;
    for (const num of [0,mainline]) {
      const gen=api.Generations.get(num);
      const pikachu=new api.Pokemon(gen,'Pikachu',{level:50,evs:engineInvestment(gen,{hp:32,spa:32,spe:2})});
      if (stats && Object.keys(stats).some(axis=>stats[axis]!==pikachu.rawStats[axis])) throw new Error('正作引擎的能力点数换算不兼容');
      stats=pikachu.rawStats;
      const roll=api.calculate(gen,pikachu,pikachu,new api.Move(gen,'Thunderbolt'),new api.Field());
      const range=roll.range();
      if (gen.num!==num || range.length!==2 || !range.every(Number.isFinite) || range[0]<=0 || range[1]<range[0] || !Number.isFinite(roll.attacker.stats.spe)) throw new Error('引擎计算接口不兼容');
      const field=new api.Field({attackerSide:{isTailwind:true}});
      const expected=api.calculate(gen,pikachu,pikachu,new api.Move(gen,'Protect'),field).attacker.stats.spe;
      if (speed.getFinalSpeed(gen,pikachu,field,field.attackerSide)!==expected) throw new Error('Smogon 速度接口与伤害引擎不一致');
    }
  } finally {
    if (previous===undefined) delete window.calc;
    else window.calc=previous;
  }
  return {api,mainline,speed:api.vgcSpeed,version:record.version,controls,defaults,environmentControls,counters,options};
}

export function activateEngine(candidate) {engine=candidate;}
