import { fetchJson } from '../lib/mlb/client.js';
import { recentDates } from './dateRange.js';

export const NON_MLB_SPORTS = {
  11: 'Triple-A', 12: 'Double-A', 13: 'High-A', 14: 'Single-A', 16: 'Rookie',
  17: 'Winter leagues', 23: 'Independent leagues', 31: 'NPB', 32: 'KBO', 51: 'International',
};

export function splitSports(yearlyStats, season, group) {
  const block = yearlyStats?.find((row) =>
    row.type?.displayName === 'yearByYear' && row.group?.displayName === group);
  const ids = (block?.splits ?? [])
    .filter((row) => Number(row.season) === Number(season))
    .map((row) => Number(row.sport?.id))
    .filter((sportId) => NON_MLB_SPORTS[sportId]);
  return [...new Set(ids)];
}

const MONTH_NAMES = {
  1: 'January',
  2: 'February',
  3: 'March',
  4: 'April',
  5: 'May',
  6: 'June',
  7: 'July',
  8: 'August',
  9: 'September',
  10: 'October',
  11: 'November',
  12: 'December',
};

export const SPLIT_DISPLAY_COLS = [
  { key: 'atBats', label: 'AB' },
  { key: 'runs', label: 'R' },
  { key: 'hits', label: 'H' },
  { key: 'doubles', label: '2B' },
  { key: 'triples', label: '3B' },
  { key: 'homeRuns', label: 'HR' },
  { key: 'rbi', label: 'RBI' },
  { key: 'baseOnBalls', label: 'BB' },
  { key: 'hitByPitch', label: 'HBP' },
  { key: 'strikeOuts', label: 'SO' },
  { key: 'stolenBases', label: 'SB' },
  { key: 'caughtStealing', label: 'CS' },
  { key: 'avg', label: 'AVG' },
  { key: 'obp', label: 'OB' },
  { key: 'slg', label: 'SLG' },
  { key: 'ops', label: 'OPS' },
];

export const PITCHING_SPLIT_DISPLAY_COLS = [
  { key: 'gamesPlayed', label: 'G' },
  { key: 'inningsPitched', label: 'IP' },
  { key: 'battersFaced', label: 'BF' },
  { key: 'hits', label: 'H' },
  { key: 'homeRuns', label: 'HR' },
  { key: 'baseOnBalls', label: 'BB' },
  { key: 'strikeOuts', label: 'K' },
  { key: 'avg', label: 'AVG' },
  { key: 'obp', label: 'OBP' },
  { key: 'slg', label: 'SLG' },
  { key: 'ops', label: 'OPS' },
  { key: 'whip', label: 'WHIP' },
  { key: 'numberOfPitches', label: 'P' },
  { key: 'strikePercentage', label: 'S%' },
  { key: 'strikeoutWalkRatio', label: 'K/BB' },
  { key: 'strikeoutsPer9Inn', label: 'K/9' },
  { key: 'walksPer9Inn', label: 'BB/9' },
];

const BREAKDOWN_ROWS = [
  { code: 'vl', label: 'vs. Left' },
  { code: 'vr', label: 'vs. Right' },
  { code: 'h', label: 'Home' },
  { code: 'a', label: 'Away' },
  { code: 'd', label: 'Day' },
  { code: 'n', label: 'Night' },
];

const SITUATION_ROWS = [
  { code: 'r0', label: 'None On' },
  { code: 'ron', label: 'Runners On' },
  { code: 'risp', label: 'Scoring Position' },
  { code: 'r123', label: 'Bases Loaded' },
  { code: 'lo', label: 'Lead Off Inning' },
  { code: 'o2', label: '2 out' },
];

const COUNT_ROWS = [
  { code: 'c00', label: 'Count 0-0' },
  { code: 'c01', label: 'Count 0-1' },
  { code: 'c02', label: 'Count 0-2' },
  { code: 'c10', label: 'Count 1-0' },
  { code: 'c11', label: 'Count 1-1' },
  { code: 'c12', label: 'Count 1-2' },
  { code: 'c20', label: 'Count 2-0' },
  { code: 'c21', label: 'Count 2-1' },
  { code: 'c22', label: 'Count 2-2' },
  { code: 'c30', label: 'Count 3-0' },
  { code: 'c31', label: 'Count 3-1' },
  { code: 'c32', label: 'Count 3-2' },
];

const BATTING_ORDER_ROWS = Array.from({ length: 9 }, (_, i) => ({
  code: `b${i + 1}`,
  label: `Batting #${i + 1}`,
}));

const STAT_SPLIT_CODES = [
  ...BREAKDOWN_ROWS,
  ...SITUATION_ROWS,
  ...COUNT_ROWS,
  ...BATTING_ORDER_ROWS,
].map((r) => r.code).join(',');

const PITCHING_STAT_SPLIT_CODES = [
  ...BREAKDOWN_ROWS,
  ...SITUATION_ROWS,
  ...COUNT_ROWS,
].map((r) => r.code).join(',');

function numberValue(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function splitHasActivity(stat, group = 'hitting') {
  if (!stat) return false;
  if (group === 'pitching') {
    return (
      numberValue(stat.gamesPlayed) > 0 ||
      numberValue(stat.gamesStarted) > 0 ||
      numberValue(stat.inningsPitched) > 0 ||
      numberValue(stat.battersFaced) > 0 ||
      numberValue(stat.numberOfPitches) > 0 ||
      numberValue(stat.strikeOuts) > 0 ||
      numberValue(stat.hits) > 0 ||
      numberValue(stat.baseOnBalls) > 0
    );
  }
  return (stat.atBats ?? 0) > 0 || (stat.plateAppearances ?? 0) > 0;
}

function mapStatRow(label, stat, id, group = 'hitting') {
  if (!splitHasActivity(stat, group)) return null;
  return { id: id ?? label, label, stat, ...stat };
}

function mapCodeRows(rows, splitMap, group = 'hitting') {
  return rows
    .map((row) => {
      const sp = splitMap.get(row.code);
      return mapStatRow(row.label, sp?.stat, row.code, group);
    })
    .filter(Boolean);
}

function scopedRows(data, sportId, season, group, type) {
  if (!Array.isArray(data?.stats)) throw new Error('Invalid splits response');
  return data.stats.filter((block) => block.group?.displayName === group && block.type?.displayName === type)
    .flatMap((block) => block.splits ?? [])
    .filter((row) => Number(row.sport?.id) === sportId
      && (row.season == null ? type === 'byDateRange' : Number(row.season) === Number(season))
      && (!row.gameType || row.gameType === 'R'));
}

export async function fetchPlayerSplitSections(playerId, season, sportId, group, signal) {
  if (sportId !== 1 && !NON_MLB_SPORTS[sportId]) return [];
  const safeGroup = group === 'pitching' ? 'pitching' : 'hitting';
  const base = `https://statsapi.mlb.com/api/v1/people/${playerId}/stats`;
  const splitCodes = safeGroup === 'pitching' ? PITCHING_STAT_SPLIT_CODES : STAT_SPLIT_CODES;
  const request = async (stats, params) => {
    const query = new URLSearchParams({ stats, ...params, group: safeGroup, gameType: 'R', sportId });
    const data = await fetchJson(`${base}?${query}`, { signal });
    return scopedRows(data, sportId, season, safeGroup, stats);
  };

  const today = new Date();
  const ranges = Number(season) === today.getFullYear() ? [7, 15, 30].map((days) => {
    const dates = recentDates(days, today);
    return { days, dates, label: `Last ${days} Days (${dates.startDate} – ${dates.endDate})` };
  }).filter(({ dates }) => dates.startDate.startsWith(String(season))) : [];

  const [codeSplits, months, ...rangeData] = await Promise.all([
    request('statSplits', { sitCodes: splitCodes, season }),
    request('byMonth', { season }),
    ...ranges.map((range) => request('byDateRange', range.dates)),
  ]);

  const splitMap = new Map(codeSplits.map((sp) => [sp.split?.code, sp]));

  const monthRows = months
    .map((sp) => {
      const monthNum = sp.month ?? sp.split?.month;
      const label = MONTH_NAMES[monthNum] ?? `Month ${monthNum}`;
      return mapStatRow(label, sp.stat, `month-${monthNum}`, safeGroup);
    })
    .filter(Boolean)
    .sort((a, b) => {
      const am = Object.entries(MONTH_NAMES).find(([, n]) => n === a.label)?.[0] ?? 0;
      const bm = Object.entries(MONTH_NAMES).find(([, n]) => n === b.label)?.[0] ?? 0;
      return Number(am) - Number(bm);
    });

  const dayMonthRows = [
    ...monthRows,
    ...ranges.map((r, i) => {
      const rows = rangeData[i];
      const stat = (rows.length === 1 ? rows[0] : rows.find((row) => !row.team))?.stat;
      return mapStatRow(r.label, stat, `last-${r.days}`, safeGroup);
    }).filter(Boolean),
  ];

  const sections = [
    { title: 'Breakdown', rows: mapCodeRows(BREAKDOWN_ROWS, splitMap, safeGroup) },
    { title: 'DAY/MONTH', rows: dayMonthRows },
    { title: 'COUNT', rows: mapCodeRows(COUNT_ROWS, splitMap, safeGroup) },
    { title: 'SITUATION', rows: mapCodeRows(SITUATION_ROWS, splitMap, safeGroup) },
  ];

  if (safeGroup === 'hitting') {
    sections.splice(3, 0, { title: 'BATTING ORDER', rows: mapCodeRows(BATTING_ORDER_ROWS, splitMap, safeGroup) });
  }

  return sections.filter((section) => section.rows.length > 0).map((section) =>
    sportId === 1 ? section : { ...section, title: `${NON_MLB_SPORTS[sportId]} · ${section.title}` });
}
