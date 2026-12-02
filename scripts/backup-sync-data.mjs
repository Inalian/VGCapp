import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {metadataFiles, readEngineMetadata} from '../src/engine-metadata.js';
import {resourceCatalog} from '../src/resource-dex.js';

const require = createRequire(import.meta.url);

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index !== -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const snapshotPath = resolve(argValue('--snapshot', process.env.VGC_SNAPSHOT || 'public/snapshot.json'));
const outDir = resolve(argValue('--dir', 'backups/baseline'));

const [snapshotText, pkgText, fieldDefaultsText, optionDefaultsText] = await Promise.all([
  readFile(snapshotPath, 'utf8'),
  readFile(resolve('package.json'), 'utf8'),
  readFile(resolve('src/smogon-field-defaults.json'), 'utf8'),
  readFile(resolve('src/showdown-option-defaults.json'), 'utf8'),
]);

const snapshot = JSON.parse(snapshotText);
const pkg = JSON.parse(pkgText);
const calcPkg = JSON.parse(await readFile(require.resolve('@smogon/calc/package.json'), 'utf8'));
const readCalcSource = file => require.resolve(`@smogon/calc/src/${file}.ts`);
const sourceCache = Object.fromEntries(await Promise.all(metadataFiles.map(async file => [file, await readFile(readCalcSource(file), 'utf8')])));
const controls = {
  0: readEngineMetadata(file => sourceCache[file], 0),
  9: readEngineMetadata(file => sourceCache[file], 9),
};

const champCatalog = resourceCatalog(snapshot, 'champions');
const natCatalog = resourceCatalog(snapshot, 'national');

const smogonSummary = Object.fromEntries(
  [['usage', 'formats'], ['championNationalUsage', 'championNationalFormats'], ['nationalUsage', 'nationalFormats']].map(([reports, formats]) => [
    reports,
    Object.fromEntries(['doubles', 'singles'].map(mode => {
      const report = snapshot[reports]?.[mode];
      const format = snapshot[formats]?.[mode];
      return [mode, {
        format: format?.id || report?.format || null,
        month: report?.month || null,
        speciesCount: Object.keys(report?.data || {}).length,
        stale: Boolean(report?.stale),
      }];
    })),
  ])
);

const championsSummary = Object.fromEntries(['doubles', 'singles'].map(mode => {
  const entry = snapshot.championBattleData?.[mode];
  const rankings = entry?.ranking?.rankings || [];
  return [mode, {
    season: entry?.ranking?.season || null,
    regulation: entry?.ranking?.regulation || null,
    dataVersion: entry?.ranking?.dataVersion || null,
    generatedAt: entry?.ranking?.generatedAt || null,
    rankingCount: rankings.length,
    detailCount: Object.keys(entry?.details || {}).length,
    rankingIds: rankings.map(row => row.id),
    detailIds: Object.keys(entry?.details || {}).sort(),
  }];
}));

const summary = {
  backedUpAt: new Date().toISOString(),
  appVersion: pkg.version,
  calcVersion: calcPkg.version,
  snapshotUpdated: snapshot.updated,
  commit: snapshot.commit,
  formats: snapshot.formats,
  nationalFormats: snapshot.nationalFormats,
  championNationalFormats: snapshot.championNationalFormats,
  pokeapi: snapshot.sources?.pokeapi || null,
  counts: {
    speciesTotal: Object.keys(snapshot.species || {}).length,
    speciesChampions: Object.values(snapshot.species || {}).filter(row => row.champions).length,
    championsMoves: Object.keys(champCatalog.moves).length,
    championsAbilities: Object.keys(champCatalog.abilities).length,
    championsItems: Object.keys(champCatalog.items).length,
    nationalMoves: Object.keys(natCatalog.moves).length,
    nationalAbilities: Object.keys(natCatalog.abilities).length,
    nationalItems: Object.keys(natCatalog.items).length,
    natures: Object.keys(snapshot.natures || {}).length,
  },
  smogon: smogonSummary,
  championsBattleData: championsSummary,
  ids: {
    speciesChampions: Object.entries(snapshot.species || {}).filter(([, row]) => row.champions).map(([id]) => id).sort(),
    championsMoves: Object.keys(champCatalog.moves).sort(),
    championsAbilities: Object.keys(champCatalog.abilities).sort(),
    championsItems: Object.keys(champCatalog.items).sort(),
  },
};

const engineBaseline = {
  backedUpAt: summary.backedUpAt,
  calcVersion: calcPkg.version,
  smogonFieldDefaults: JSON.parse(fieldDefaultsText),
  showdownOptionDefaults: JSON.parse(optionDefaultsText),
  controls,
};

await mkdir(outDir, {recursive: true});
await Promise.all([
  writeFile(resolve(outDir, 'snapshot.json.gz'), gzipSync(snapshotText, {level: 9})),
  writeFile(resolve(outDir, 'engine-baseline.json'), JSON.stringify(engineBaseline, null, 2)),
  writeFile(resolve(outDir, 'summary.json'), JSON.stringify(summary, null, 2)),
]);

console.log(`已保存全量备份到 ${outDir}`);
console.log(`- Showdown commit: ${summary.commit}`);
console.log(`- 引擎版本: @smogon/calc ${calcPkg.version}`);
console.log(`- 宝可梦: 总计 ${summary.counts.speciesTotal} / 冠军 ${summary.counts.speciesChampions}`);
console.log(`- 冠军资源: 招式 ${summary.counts.championsMoves} / 特性 ${summary.counts.championsAbilities} / 道具 ${summary.counts.championsItems}`);
console.log(`- 冠军实机: 双打 ${championsSummary.doubles.detailCount}/${championsSummary.doubles.rankingCount} · 单打 ${championsSummary.singles.detailCount}/${championsSummary.singles.rankingCount}`);
