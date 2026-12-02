const statAxes = new Set(['hp', 'atk', 'def', 'spa', 'spd', 'spe']);

/** Compute the next sort direction when cycling a column header button. */
export function nextSortOrder(current, key, defaultOrder = 1) {
  if (current.key !== key) return defaultOrder;
  if (current.order === defaultOrder) return -defaultOrder;
  if (current.order === -defaultOrder) return 0;
  return defaultOrder;
}

function compareNullable(left, right, order) {
  if ((left == null) !== (right == null)) return left == null ? 1 : -1;
  if (left == null || right == null) return 0;
  const comparison = typeof left === 'number' ? left - right : String(left).localeCompare(String(right), 'zh-CN');
  return comparison ? comparison * order : 0;
}

/** Sort move entries `[id, move]` or `[id, move, rate]` using Pokédex move sort rules. */
export function sortMoveEntries(rows, sortState, {typeLabel, categoryLabel, termLabel, scopeOf, preserveOrder = false}) {
  const {key, order} = sortState || {};
  const indexed = rows.map((row, index) => [row, index]);
  const fieldValue = ([id, move, rate]) => {
    if (key === 'type') return typeLabel(move.type);
    if (key === 'category') return categoryLabel(move.category);
    if (key === 'power') return move.basePower > 0 ? move.basePower : null;
    if (key === 'accuracy') return Number.isFinite(move.accuracy) ? move.accuracy : null;
    if (key === 'version') return Number(scopeOf(id) === 'champions');
    if (key === 'usage') return Number.isFinite(rate) ? rate : null;
    return undefined;
  };
  indexed.sort(([leftRow, leftIndex], [rightRow, rightIndex]) => {
    if (key && order) {
      const comparison = compareNullable(fieldValue(leftRow), fieldValue(rightRow), order);
      if (comparison) return comparison;
    }
    if (preserveOrder) return leftIndex - rightIndex;
    return termLabel(leftRow[1]).localeCompare(termLabel(rightRow[1]), 'zh-CN');
  });
  return indexed.map(([row]) => row);
}

/** Sort `[id, species]` lists by version, type, or base stat/total, falling back to dex number. */
export function sortOwnerSpecies(entries, sortState, {championIds, typeLabel, totalStats}) {
  const {key, order} = sortState || {};
  const sorted = [...entries];
  sorted.sort(([aId, a], [bId, b]) => {
    if (key && order) {
      if (key === 'num') {
        const diff = (a.num - b.num) * order;
        if (diff) return diff;
      } else if (key === 'version') {
        const diff = (Number(championIds.has(aId)) - Number(championIds.has(bId))) * order;
        if (diff) return diff;
      } else if (key === 'type') {
        const primary = typeLabel(a.types[0]).localeCompare(typeLabel(b.types[0]), 'zh-CN') * order;
        if (primary) return primary;
        const secondary = (a.types[1] ? typeLabel(a.types[1]) : '').localeCompare(b.types[1] ? typeLabel(b.types[1]) : '', 'zh-CN') * order;
        if (secondary) return secondary;
      } else if (key === 'bst') {
        const diff = (totalStats(a.baseStats) - totalStats(b.baseStats)) * order;
        if (diff) return diff;
      } else if (statAxes.has(key)) {
        const diff = ((a.baseStats?.[key] ?? 0) - (b.baseStats?.[key] ?? 0)) * order;
        if (diff) return diff;
      }
    }
    return (a.num - b.num) || a.name.localeCompare(b.name);
  });
  return sorted;
}

/** Score search match relevance: exact (0) < prefix (1) < substring (2) < no match (-1). */
export function matchRelevance(primary, secondary, query) {
  if (!query) return 0;
  const fold = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
  const candidates = [fold(primary), fold(secondary)].filter(Boolean);
  let best = -1;
  for (const text of candidates) {
    const score = text === query ? 0 : text.startsWith(query) ? 1 : text.includes(query) ? 2 : -1;
    if (score !== -1 && (best === -1 || score < best)) best = score;
  }
  return best;
}
