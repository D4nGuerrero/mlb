export function extractStatPreview(person, year = new Date().getFullYear()) {
  const primary = person.primaryPosition?.abbreviation === 'P' ? 'pitching' : 'hitting';
  const groups = primary === 'pitching' ? ['pitching', 'hitting'] : ['hitting', 'pitching'];
  for (const kind of groups) {
    for (const type of person.active ? ['season', 'career'] : ['career']) {
      const block = person.stats?.find((item) =>
        item.group?.displayName?.toLowerCase() === kind && item.type?.displayName === type);
      const split = block?.splits?.find((item) =>
        item.stat && (type === 'career' || item.season == null || Number(item.season) === year));
      if (!split) continue;
      const { stat } = split;
      const label = type === 'career' ? 'Career' : String(year);
      if (kind === 'pitching') {
        const record = stat.wins != null && stat.losses != null ? `${stat.wins}-${stat.losses}` : '—';
        return { kind, label, era: stat.era, record, strikeOuts: stat.strikeOuts, whip: stat.whip };
      }
      return { kind, label, avg: stat.avg, homeRuns: stat.homeRuns, rbi: stat.rbi, ops: stat.ops };
    }
  }
  return null;
}

export function statChange(previous, current, lowerBetter = false) {
  const missing = (v) => v == null || String(v).trim() === '' || !Number.isFinite(Number(v));
  if (missing(previous) || missing(current)) return { text: '—' };
  const precision = lowerBetter ? 2 : 3;
  const change = Number((current - previous).toFixed(precision));
  const benefit = lowerBetter ? -change : change;
  return {
    text: (change > 0 ? '+' : '') + change.toFixed(precision),
    improved: benefit > 0,
    declined: benefit < 0,
  };
}
