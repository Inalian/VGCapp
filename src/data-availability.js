import {championPresetIds, championStatsSpecies, modes, sameChampionSeason} from './battle-data.js';
import {usageForFormat, validUsage} from './usage-cache.js';

const smogonGroups = [
  ['formats', 'usage', '冠军图鉴'],
  ['nationalFormats', 'nationalUsage', '全国图鉴'],
];

export function cleanFormatLabel(format) {
  return format?.name ? format.name.replace(/^\[[^\]]+\]\s*/, '').trim() : format?.id || '';
}

function regulationToken(text) {
  const value = String(text ?? '').trim();
  if (!value) return '';
  const match = /\bReg(?:ulation)?\s+([A-Z0-9-]+)\b/i.exec(value);
  if (match) return match[1].toUpperCase();
  return /^[A-Z](?:-[A-Z0-9]+|\d+)?$/i.test(value) ? value.toUpperCase() : '';
}

export function isChampionRankingValid(ranking) {
  return Boolean(ranking && Array.isArray(ranking.rankings) && ranking.rankings.length > 0);
}

export function isChampionRankingOutdated(snapshot, mode, ranking) {
  if (!snapshot || !isChampionRankingValid(ranking)) return false;
  const format = snapshot.formats?.[mode];
  const expectedReg = regulationToken(format?.name);
  const actualReg = regulationToken(ranking.regulation);
  if (expectedReg && actualReg && expectedReg !== actualReg) return true;
  if (snapshot.species && format) {
    const hasIllegal = ranking.rankings.some(row => {
      const id = championStatsSpecies(snapshot, row.id);
      const mon = snapshot.species[id];
      return Boolean(mon?.champions && mon.legal && mon.legal[mode] === false);
    });
    if (hasIllegal) return true;
  }
  return false;
}

export function usableChampionRanking(snapshot, championCache, mode) {
  const ranking = championCache?.[mode]?.ranking;
  if (!isChampionRankingValid(ranking)) return undefined;
  if (isChampionRankingOutdated(snapshot, mode, ranking)) return undefined;
  return ranking;
}

export function hasChampionDetails(snapshot, championCache, mode) {
  const ranking = usableChampionRanking(snapshot, championCache, mode);
  if (!ranking || !snapshot) return false;
  const details = championCache?.[mode]?.details || {};
  const ids = championPresetIds(snapshot, mode, ranking);
  if (!ids.size) return Object.values(details).some(entry => sameChampionSeason(entry, ranking) && entry?.data);
  return [...ids].some(id => sameChampionSeason(details[id], ranking) && Boolean(details[id]?.data));
}

export function evaluateSmogonSlot(snapshot, formatsKey, reportsKey, mode) {
  const format = snapshot?.[formatsKey]?.[mode];
  if (!format?.id) return null;
  const saved = snapshot?.[reportsKey]?.[mode];
  const valid = validUsage(saved);
  const report = valid ? usageForFormat(saved, format) : undefined;
  if (report) {
    return {status: 'ok', format, report, saved};
  }
  if (valid) {
    return {status: 'outdated', format, saved};
  }
  return {status: 'unavailable', format, saved};
}

export function evaluateChampionMode(snapshot, championCache, mode) {
  const cache = championCache?.[mode];
  const ranking = cache?.ranking;
  if (!isChampionRankingValid(ranking)) {
    return {status: 'unavailable', reason: 'ranking'};
  }
  if (isChampionRankingOutdated(snapshot, mode, ranking)) {
    return {status: 'outdated', ranking};
  }
  if (snapshot && !hasChampionDetails(snapshot, championCache, mode)) {
    return {status: 'unavailable', reason: 'details', ranking};
  }
  return {status: 'ok', ranking};
}

export function evaluateDataAvailability({snapshot, championCache, engine}) {
  const issues = [];
  const bySource = {
    showdown: {status: 'ok', issues: []},
    smogon: {status: 'ok', issues: []},
    champions: {status: 'ok', issues: []},
    pokeapi: {status: 'ok', issues: []},
    engine: {status: 'ok', issues: []},
  };
  const addIssue = issue => {
    issues.push(issue);
    const bucket = bySource[issue.source];
    bucket.issues.push(issue);
    if (issue.kind === 'unavailable' || bucket.status === 'ok') {
      bucket.status = issue.kind;
    }
  };

  if (!engine?.api || !engine?.controls?.[0] || !engine?.controls?.[engine.mainline ?? Math.max(...Object.keys(engine.controls).map(Number))]) {
    addIssue({
      id: 'engine:core',
      source: 'engine',
      kind: 'unavailable',
      label: '伤害计算引擎',
      detail: '计算引擎无法加载或解析',
    });
  }

  if (!snapshot) {
    addIssue({
      id: 'showdown:snapshot',
      source: 'showdown',
      kind: 'unavailable',
      label: '图鉴与规则',
      detail: '无法获取或解析本地图鉴数据',
    });
    return {issues, bySource};
  }

  for (const mode of ['doubles', 'singles']) {
    if (!snapshot.formats?.[mode]?.id) {
      addIssue({
        id: `showdown:format:${mode}`,
        source: 'showdown',
        kind: 'unavailable',
        label: `冠军${modes[mode]}赛制`,
        detail: '无法识别当前规则定义',
      });
    }
  }

  for (const [formatsKey, reportsKey, groupLabel] of smogonGroups) {
    for (const mode of ['doubles', 'singles']) {
      const result = evaluateSmogonSlot(snapshot, formatsKey, reportsKey, mode);
      if (!result || result.status === 'ok') continue;
      const ruleName = cleanFormatLabel(result.format);
      addIssue({
        id: `smogon:${reportsKey}:${mode}:${result.format.id}:${result.status}`,
        source: 'smogon',
        kind: result.status,
        label: `${groupLabel} · ${modes[mode]}`,
        detail: result.status === 'outdated'
          ? `非最新规则（当前 ${ruleName}${result.saved?.month ? `，本地为 ${result.saved.month} 旧规则` : ''}）`
          : `暂无可用数据${ruleName ? `（${ruleName}）` : ''}`,
      });
    }
  }

  for (const mode of ['doubles', 'singles']) {
    const result = evaluateChampionMode(snapshot, championCache, mode);
    if (result.status === 'ok') continue;
    const format = snapshot.formats?.[mode];
    const ruleName = cleanFormatLabel(format);
    addIssue({
      id: `champions:${mode}:${format?.id || 'unknown'}:${result.status}`,
      source: 'champions',
      kind: result.status,
      label: `实机排位 · ${modes[mode]}`,
      detail: result.status === 'outdated'
        ? `非最新规则${ruleName ? `（当前 ${ruleName}）` : ''}`
        : result.reason === 'details' ? '个体配置统计无法获取或解析' : '榜单统计无法获取或解析',
    });
  }

  if (!snapshot.sources?.pokeapi?.ready) {
    addIssue({
      id: 'pokeapi:supplement:unavailable',
      source: 'pokeapi',
      kind: 'unavailable',
      label: '译名与说明补充',
      detail: '补充译名数据不可用',
    });
  }

  return {issues, bySource};
}

export function syncSourcesForIssues(issues, allSources) {
  if (!issues.length) return [];
  if (issues.some(issue => issue.id === 'showdown:snapshot')) return [...allSources];
  const wanted = new Set();
  for (const issue of issues) {
    if (issue.source === 'smogon' || issue.source === 'champions') wanted.add('showdown');
    wanted.add(issue.source);
  }
  return allSources.filter(source => wanted.has(source));
}
