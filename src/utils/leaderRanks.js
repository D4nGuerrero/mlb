const RATE_STAT_SAMPLE_MINIMUMS = {
  season: {
    batting: 502,
    pitchingIpOuts: 486,
    fieldingChances: 100,
  },
  allTime: {
    batting: 1000,
    pitchingIpOuts: 1500,
    fieldingChances: 500,
  },
};
const BATTING_RATE_SORT_COLS = new Set(['avg', 'obp', 'slg', 'ops']);
const PITCHING_RATE_SORT_COLS = new Set([
  'era',
  'whip',
  'avg',
  'strikeoutsPer9Inn',
  'strikeoutWalkRatio',
  'walksPer9Inn',
  'hitsPer9Inn',
]);
const FIELDING_RATE_SORT_COLS = new Set(['fielding']);

function sortValue(stat, key) {
  const raw = stat?.[key];
  if (raw == null || String(raw).trim() === '') return null;
  if (key === 'inningsPitched') {
    const match = /^(\d+)(?:\.([012]))?$/.exec(String(raw));
    return match ? Number(match[1]) * 3 + Number(match[2] ?? 0) : null;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

const rateSampleEligible = (row, sortCol, seasonParam, group) => {
  const stat = row.stat ?? {};
  const minimums = seasonParam === 'all'
    ? RATE_STAT_SAMPLE_MINIMUMS.allTime
    : RATE_STAT_SAMPLE_MINIMUMS.season;

  if (group !== 'pitching' && BATTING_RATE_SORT_COLS.has(sortCol)) {
    const sample = parseInt(stat.plateAppearances ?? stat.atBats ?? 0, 10) || 0;
    return sample >= minimums.batting;
  }

  if (PITCHING_RATE_SORT_COLS.has(sortCol)) {
    return (sortValue(stat, 'inningsPitched') ?? 0) >= minimums.pitchingIpOuts;
  }

  if (FIELDING_RATE_SORT_COLS.has(sortCol)) {
    const sample = parseInt(stat.chances ?? 0, 10) || 0;
    return sample >= minimums.fieldingChances;
  }

  return true;
};

// Eligibility determines the group. An absent measurement never earns a rank.
function rank(rows, column, direction, season, group) {
  const sorted = rows.map((row) => ({
    row,
    value: sortValue(row.stat, column),
    eligible: season == null || rateSampleEligible(row, column, season, group),
  })).sort((a, b) => {
    if (a.value == null || b.value == null) return (a.value == null) - (b.value == null);
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return direction === 'asc' ? a.value - b.value : b.value - a.value;
  });

  let place = 0;
  return sorted.map(({ row, value, eligible }, i) => {
    const previous = sorted[i - 1];
    if (!previous || previous.value !== value || previous.eligible !== eligible) place = i + 1;
    return { ...row, rank: value == null ? null : place };
  });
}

export const rankTeams = (rows, column, direction) => rank(rows, column, direction);
export const rankRowsByStat = (rows, column, direction, season, group) => rank(rows, column, direction, season, group);
