import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateChampionMode,
  evaluateDataAvailability,
  evaluateSmogonSlot,
  syncSourcesForIssues,
  usableChampionRanking,
} from '../src/data-availability.js';

const engineOk = {api: {}, controls: {0: {}, 9: {}}};

function makeSnapshot(overrides = {}) {
  return {
    formats: {
      doubles: {id: 'gen9championsvgc2026regmd', name: '[Gen 9 Champions] VGC 2026 Reg M-D', mod: 'champions'},
      singles: {id: 'gen9championsbssregmd', name: '[Gen 9 Champions] BSS Reg M-D', mod: 'champions'},
    },
    nationalFormats: {
      doubles: {id: 'gen9nationaldexdoubles', name: '[Gen 9] National Dex Doubles', mod: 'gen9'},
      singles: {id: 'gen9nationaldex', name: '[Gen 9] National Dex', mod: 'gen9'},
    },
    championNationalFormats: {
      singles: {id: 'gen9championsnationaldex', name: '[Gen 9 Champions] National Dex', mod: 'champions'},
    },
    usage: {
      doubles: {format: 'gen9championsvgc2026regmd', month: '2026-11', stale: true, data: {incineroar: {usage: 0.4}}},
      singles: {format: 'gen9championsbssregmd', month: '2026-11', stale: false, data: {incineroar: {usage: 0.3}}},
    },
    nationalUsage: {
      doubles: {format: 'gen9nationaldexdoubles', month: '2026-10', stale: true, data: {incineroar: {usage: 0.2}}},
      singles: {format: 'gen9nationaldex', month: '2026-11', data: {incineroar: {usage: 0.2}}},
    },
    championNationalUsage: {
      singles: {format: 'gen9championsnationaldex', month: '2026-11', data: {incineroar: {usage: 0.2}}},
    },
    species: {
      incineroar: {champions: true, legal: {doubles: true, singles: true}},
      bannedmon: {champions: true, legal: {doubles: false, singles: false}},
    },
    sources: {pokeapi: {ready: true}},
    ...overrides,
  };
}

function makeChampionCache() {
  const ranking = {
    season: 'Current',
    regulation: null,
    dataVersion: '20261201',
    generatedAt: 1000,
    rankings: [{id: 'incineroar', rank: 1}],
  };
  const detail = {
    season: 'Current',
    regulation: null,
    dataVersion: '20261201',
    rankingGeneratedAt: 1000,
    data: {moves: ['fakeout']},
  };
  return {
    doubles: {ranking, details: {incineroar: detail}},
    singles: {ranking, details: {incineroar: detail}},
  };
}

test('previous month report within the same rule is treated as available, not outdated', () => {
  const snapshot = makeSnapshot();
  const championCache = makeChampionCache();
  const slot = evaluateSmogonSlot(snapshot, 'nationalFormats', 'nationalUsage', 'doubles');
  assert.equal(slot.status, 'ok');

  const result = evaluateDataAvailability({snapshot, championCache, engine: engineOk});
  assert.deepEqual(result.issues, []);
  assert.equal(result.bySource.smogon.status, 'ok');
});

test('Smogon report from a previous regulation is marked outdated while missing/unparseable is unavailable', () => {
  const snapshot = makeSnapshot({
    usage: {
      doubles: {format: 'gen9championsvgc2026regmc', month: '2026-11', stale: true, data: {incineroar: {usage: 0.4}}},
      singles: {format: 'gen9championsbssregmd', month: '2026-11', data: {}},
    },
  });
  const championCache = makeChampionCache();
  const result = evaluateDataAvailability({snapshot, championCache, engine: engineOk});

  const smogonIssues = result.issues.filter(issue => issue.source === 'smogon');
  assert.equal(smogonIssues.length, 2);
  assert.equal(smogonIssues.find(issue => issue.label.includes('双打')).kind, 'outdated');
  assert.equal(smogonIssues.find(issue => issue.label.includes('单打')).kind, 'unavailable');
  assert.equal(result.bySource.smogon.status, 'unavailable');
  assert.deepEqual(
    syncSourcesForIssues(result.issues, ['showdown', 'smogon', 'champions', 'pokeapi', 'engine']),
    ['showdown', 'smogon'],
  );
});

test('Champion battle data detects outdated regulation or illegal ranked species, and missing details', () => {
  const snapshot = makeSnapshot();
  const outdatedByReg = makeChampionCache();
  outdatedByReg.doubles.ranking = {...outdatedByReg.doubles.ranking, regulation: 'M-C'};
  assert.equal(evaluateChampionMode(snapshot, outdatedByReg, 'doubles').status, 'outdated');
  assert.equal(usableChampionRanking(snapshot, outdatedByReg, 'doubles'), undefined);

  const outdatedByBan = makeChampionCache();
  outdatedByBan.singles.ranking = {
    ...outdatedByBan.singles.ranking,
    rankings: [{id: 'bannedmon', rank: 1}],
  };
  assert.equal(evaluateChampionMode(snapshot, outdatedByBan, 'singles').status, 'outdated');

  const missingDetails = makeChampionCache();
  missingDetails.doubles.details = {};
  assert.equal(evaluateChampionMode(snapshot, missingDetails, 'doubles').status, 'unavailable');
});
