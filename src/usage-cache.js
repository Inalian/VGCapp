const sources=[
  ['formats','usage'],
  ['nationalFormats','nationalUsage'],
  ['championNationalFormats','championNationalUsage'],
];

export function usageForFormat(report, format) {
  if (format?.id && report?.format===format.id && report.data && Object.keys(report.data).length) return report;
}

export function validUsage(report) {
  return Boolean(report?.format && report.month && report.data && Object.keys(report.data).length);
}

function newerUsage(candidate, current) {
  if (candidate.month!==current.month) return candidate.month>current.month;
  const version=(candidate.speedDistribution || 0)-(current.speedDistribution || 0);
  if (version) return version>0;
  if (Boolean(candidate.stale)!==Boolean(current.stale)) return !candidate.stale;
  return (candidate.updated || 0)>(current.updated || 0);
}

export function mergeSavedUsage(snapshot, alternate) {
  if (!alternate) return;
  for (const [formats,reports] of sources) {
    for (const [mode,candidate] of Object.entries(alternate[reports] || {})) {
      if (!validUsage(candidate)) continue;
      const format=snapshot[formats]?.[mode];
      const current=snapshot[reports]?.[mode];
      const candidateMatches=Boolean(usageForFormat(candidate,format));
      const currentMatches=validUsage(current) && Boolean(usageForFormat(current,format));
      if (!validUsage(current) || (candidateMatches===currentMatches?newerUsage(candidate,current):candidateMatches)) {
        (snapshot[reports] ||= {})[mode]=candidate;
      }
    }
  }
}
