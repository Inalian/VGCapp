const catalogs = new WeakMap();

export function resourceCatalog(snapshot, scope) {
  let byScope = catalogs.get(snapshot);
  if (!byScope) catalogs.set(snapshot, byScope = new Map());
  if (byScope.has(scope)) return byScope.get(scope);

  const owners = {moves: new Map(), abilities: new Map()};
  for (const [id, entry] of Object.entries(snapshot.species)) {
    const version = scope === 'champions' ? (entry.champions && entry) : entry.national;
    if (!version) continue;
    for (const [table, keys] of [['moves', version.pool], ['abilities', version.abilities]]) {
      for (const key of new Set(keys)) {
        if (!owners[table].has(key)) owners[table].set(key, []);
        owners[table].get(key).push(id);
      }
    }
  }

  const catalog = {owners};
  for (const table of ['moves', 'abilities', 'items']) {
    catalog[table] = Object.fromEntries(Object.entries(snapshot[scope][table]).filter(([id, row]) => {
      if (scope === 'champions') return row.available && (table !== 'abilities' || owners.abilities.has(id));
      if (row.nonstandard === 'CAP' || row.nonstandard === 'Custom') return false;
      return row.nonstandard !== 'Future' || Boolean(snapshot.champions[table][id]?.available);
    }));
  }
  byScope.set(scope, catalog);
  return catalog;
}
