import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import * as calc from '@smogon/calc';
import {championPresetIds} from '../src/battle-data.js';
import {metadataFiles, readEngineMetadata} from '../src/engine-metadata.js';
import {resourceCatalog} from '../src/resource-dex.js';

const require = createRequire(import.meta.url);

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function diffSets(oldList, newList) {
  const oldSet = new Set(oldList);
  const newSet = new Set(newList);
  return {
    added: [...newSet].filter(id => !oldSet.has(id)).sort(),
    removed: [...oldSet].filter(id => !newSet.has(id)).sort(),
  };
}

function formatList(items, labelOf = id => id, limit = 25) {
  if (!items.length) return '无';
  const head = items.slice(0, limit).map(labelOf).join('、');
  return items.length > limit ? `${head} 等共 ${items.length} 项` : `${head}（共 ${items.length} 项）`;
}

const baselineDir = resolve(argValue('--baseline', 'backups/baseline'));
const snapshotPath = resolve(argValue('--snapshot', process.env.VGC_SNAPSHOT || 'public/snapshot.json'));

const [baselineGz, baselineEngineText, currentText] = await Promise.all([
  readFile(resolve(baselineDir, 'snapshot.json.gz')),
  readFile(resolve(baselineDir, 'engine-baseline.json'), 'utf8'),
  readFile(snapshotPath, 'utf8'),
]);

const baseline = JSON.parse(gunzipSync(baselineGz).toString('utf8'));
const baselineEngine = JSON.parse(baselineEngineText);
const current = JSON.parse(currentText);
const calcPkg = JSON.parse(await readFile(require.resolve('@smogon/calc/package.json'), 'utf8'));

const readCalcSource = file => require.resolve(`@smogon/calc/src/${file}.ts`);
const sourceCache = Object.fromEntries(await Promise.all(metadataFiles.map(async file => [file, await readFile(readCalcSource(file), 'utf8')])));
const currentControls = {
  0: readEngineMetadata(file => sourceCache[file], 0),
  9: readEngineMetadata(file => sourceCache[file], 9),
};

const speciesLabel = (id, snap = current) => {
  const row = snap.species?.[id] || baseline.species?.[id];
  return row ? `${row.zh || row.name}(${id})` : id;
};
const resourceLabel = (table, id) => {
  const row = current.champions?.[table]?.[id] || current.national?.[table]?.[id] ||
    baseline.champions?.[table]?.[id] || baseline.national?.[table]?.[id];
  return row ? `${row.zh || row.name}(${id})` : id;
};

console.log('=== 1. 版本与赛制对比 ===');
console.log(`Showdown Commit: ${baseline.commit} -> ${current.commit}${baseline.commit === current.commit ? ' (未变更)' : ' (已更新)'}`);
console.log(`Snapshot 更新时间: ${baseline.updated} -> ${current.updated}`);
console.log(`@smogon/calc 版本: ${baselineEngine.calcVersion} -> ${calcPkg.version}`);
for (const [label, key] of [['冠军排位赛制', 'formats'], ['冠军全国赛制', 'championNationalFormats'], ['Gen9全国赛制', 'nationalFormats']]) {
  for (const mode of ['doubles', 'singles']) {
    const oldId = baseline[key]?.[mode]?.id || '—';
    const newId = current[key]?.[mode]?.id || '—';
    if (oldId !== newId || key === 'formats') {
      console.log(`- ${label} (${mode}): ${oldId} -> ${newId}`);
    }
  }
}

console.log('\n=== 2. 图鉴与数据增删对比 ===');
const oldSpecies = Object.keys(baseline.species || {});
const newSpecies = Object.keys(current.species || {});
const speciesDiff = diffSets(oldSpecies, newSpecies);
const oldChampSpecies = oldSpecies.filter(id => baseline.species[id]?.champions);
const newChampSpecies = newSpecies.filter(id => current.species[id]?.champions);
const champSpeciesDiff = diffSets(oldChampSpecies, newChampSpecies);

console.log(`总宝可梦形态: ${oldSpecies.length} -> ${newSpecies.length} | 新增: ${formatList(speciesDiff.added, id => speciesLabel(id))} | 移除: ${formatList(speciesDiff.removed, id => speciesLabel(id, baseline))}`);
console.log(`冠军图鉴形态: ${oldChampSpecies.length} -> ${newChampSpecies.length} | 新增: ${formatList(champSpeciesDiff.added, id => speciesLabel(id))} | 移除: ${formatList(champSpeciesDiff.removed, id => speciesLabel(id, baseline))}`);

const changedSpecies = [];
for (const id of newChampSpecies) {
  const a = baseline.species?.[id];
  const b = current.species?.[id];
  if (!a) continue;
  const changes = [];
  if (JSON.stringify(a.types) !== JSON.stringify(b.types)) changes.push('属性');
  if (JSON.stringify(a.baseStats) !== JSON.stringify(b.baseStats)) changes.push('种族值');
  if (JSON.stringify(a.abilities) !== JSON.stringify(b.abilities)) changes.push('特性');
  if (JSON.stringify(a.pool) !== JSON.stringify(b.pool)) changes.push('招式池');
  if (JSON.stringify(a.legal) !== JSON.stringify(b.legal)) changes.push('赛制可用性');
  if (changes.length) changedSpecies.push(`${speciesLabel(id)}[${changes.join('/')}]`);
}
console.log(`冠军宝可梦字段变更: ${changedSpecies.length ? changedSpecies.slice(0, 25).join('、') + (changedSpecies.length > 25 ? ` 等共 ${changedSpecies.length} 只` : '') : '无'}`);

const oldChampCat = resourceCatalog(baseline, 'champions');
const newChampCat = resourceCatalog(current, 'champions');
for (const [table, title] of [['moves', '冠军可用招式'], ['abilities', '冠军可用特性'], ['items', '冠军可用道具']]) {
  const diff = diffSets(Object.keys(oldChampCat[table]), Object.keys(newChampCat[table]));
  console.log(`${title}: ${Object.keys(oldChampCat[table]).length} -> ${Object.keys(newChampCat[table]).length} | 新增: ${formatList(diff.added, id => resourceLabel(table, id))} | 移除: ${formatList(diff.removed, id => resourceLabel(table, id))}`);
}

console.log('\n=== 3. 使用率与统计数据对比 ===');
for (const [reports, label] of [['usage', 'Smogon 冠军'], ['championNationalUsage', 'Smogon 冠军全国'], ['nationalUsage', 'Smogon Gen9全国']]) {
  for (const mode of ['doubles', 'singles']) {
    const oldR = baseline[reports]?.[mode];
    const newR = current[reports]?.[mode];
    console.log(`- ${label} (${mode}): ${oldR?.month || '无'}(${Object.keys(oldR?.data || {}).length}) -> ${newR?.month || '无'}(${Object.keys(newR?.data || {}).length})`);
  }
}
for (const mode of ['doubles', 'singles']) {
  const oldC = baseline.championBattleData?.[mode];
  const newC = current.championBattleData?.[mode];
  console.log(`- 冠军实机 (${mode}): 排名 ${oldC?.ranking?.rankings?.length || 0} -> ${newC?.ranking?.rankings?.length || 0} | 详情缓存 ${Object.keys(oldC?.details || {}).length} -> ${Object.keys(newC?.details || {}).length} | 版本 ${oldC?.ranking?.dataVersion || '—'} -> ${newC?.ranking?.dataVersion || '—'}`);
}

console.log('\n=== 4. 导入完整性与引擎兼容体检 ===');
const missingZhSpecies = newChampSpecies.filter(id => !current.species[id]?.zh || current.species[id].zh.startsWith('图鉴编号 '));
const emptyPoolSpecies = newChampSpecies.filter(id => !current.species[id]?.pool?.length);
const emptyAbilitySpecies = newChampSpecies.filter(id => !current.species[id]?.abilities?.length);
console.log(`- 冠军宝可梦缺少译名: ${formatList(missingZhSpecies, id => speciesLabel(id))}`);
console.log(`- 冠军宝可梦空招式池: ${formatList(emptyPoolSpecies, id => speciesLabel(id))}`);
console.log(`- 冠军宝可梦空特性: ${formatList(emptyAbilitySpecies, id => speciesLabel(id))}`);

for (const [table, title] of [['moves', '冠军招式'], ['abilities', '冠军特性'], ['items', '冠军道具']]) {
  const keys = Object.keys(newChampCat[table]);
  const noZh = keys.filter(id => !newChampCat[table][id]?.zh);
  const noDesc = keys.filter(id => !newChampCat[table][id]?.desc && !newChampCat[table][id]?.zhDesc && !newChampCat[table][id]?.gameDesc?.zh);
  console.log(`- ${title}缺少译名: ${formatList(noZh, id => resourceLabel(table, id))}`);
  console.log(`- ${title}缺少说明: ${formatList(noDesc, id => resourceLabel(table, id))}`);
}
const movesNoPriority = Object.keys(newChampCat.moves).filter(id => !Number.isFinite(newChampCat.moves[id]?.priority));
console.log(`- 冠军招式缺少 priority 字段: ${formatList(movesNoPriority, id => resourceLabel('moves', id))}`);

for (const mode of ['doubles', 'singles']) {
  const c = current.championBattleData?.[mode];
  const rankings = c?.ranking?.rankings || [];
  const unknown = rankings.filter(row => !current.species[row.id]).map(row => row.id);
  const expectedIds = [...championPresetIds(current, mode, c?.ranking)];
  const missingDetails = expectedIds.filter(id => !c?.details?.[id]);
  console.log(`- 冠军实机 (${mode}) 未匹配图鉴的榜单 ID: ${formatList(unknown)}`);
  console.log(`- 冠军实机 (${mode}) 缺少详情缓存的上榜合法宝可梦: ${formatList(missingDetails, id => speciesLabel(id))}`);
}

for (const mode of ['doubles', 'singles']) {
  const smogonIds = Object.keys(current.usage?.[mode]?.data || {});
  const unknownSmogon = smogonIds.filter(id => !current.species[id]);
  console.log(`- Smogon 冠军 (${mode}) 未匹配图鉴的 ID: ${formatList(unknownSmogon)}`);
}

const gen0 = calc.Generations.get(0);
const gen9 = calc.Generations.get(9);
const missingEngineSpecies0 = newChampSpecies.filter(id => !gen0.species.get(id));
const missingEngineMoves0 = Object.keys(newChampCat.moves).filter(id => !gen0.moves.get(id));
const missingEngineAbilities0 = Object.keys(newChampCat.abilities).filter(id => !gen0.abilities.get(id));
const missingEngineItems0 = Object.keys(newChampCat.items).filter(id => !gen0.items.get(id));
const missingEngineSpecies9 = Object.keys(current.species || {}).filter(id => current.species[id]?.national && !gen9.species.get(id));

console.log(`- @smogon/calc Gen0 未收录冠军宝可梦: ${formatList(missingEngineSpecies0, id => speciesLabel(id))}`);
console.log(`- @smogon/calc Gen0 未收录冠军招式: ${formatList(missingEngineMoves0, id => resourceLabel('moves', id))}`);
console.log(`- @smogon/calc Gen0 未收录冠军特性: ${formatList(missingEngineAbilities0, id => resourceLabel('abilities', id))}`);
console.log(`- @smogon/calc Gen0 未收录冠军道具: ${formatList(missingEngineItems0, id => resourceLabel('items', id))}`);
console.log(`- @smogon/calc Gen9 未收录全国形态: ${formatList(missingEngineSpecies9, id => speciesLabel(id))}`);

console.log('\n=== 5. 计算引擎控件元数据对比 ===');
for (const gen of [0, 9]) {
  const oldMeta = baselineEngine.controls?.[gen] || {};
  const newMeta = currentControls[gen] || {};
  const diffs = [];
  for (const field of ['field', 'side', 'abilityOn', 'alliesFainted', 'boostedStat', 'speedAbilities', 'speedItems']) {
    const d = diffSets(oldMeta[field] || [], newMeta[field] || []);
    if (d.added.length || d.removed.length) {
      diffs.push(`${field}(+${d.added.length}/-${d.removed.length})`);
    }
  }
  console.log(`- Gen ${gen} 控件变化: ${diffs.length ? diffs.join('，') : '无'}`);
}
