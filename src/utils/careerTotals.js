function isSeasonTotalRow(row) {
  return !row.team?.id;
}

const HITTING_SUM_KEYS = [
  'gamesPlayed', 'atBats', 'runs', 'hits', 'doubles', 'triples', 'homeRuns', 'rbi',
  'baseOnBalls', 'hitByPitch', 'strikeOuts', 'stolenBases', 'caughtStealing',
  'sacFlies',
];

const PITCHING_SUM_KEYS = [
  'gamesPlayed', 'gamesStarted', 'wins', 'losses', 'hits', 'runs', 'earnedRuns',
  'baseOnBalls', 'strikeOuts', 'homeRuns', 'saves', 'saveOpportunities',
];

const FIELDING_SUM_KEYS = [
  'gamesPlayed', 'gamesStarted', 'putOuts', 'assists', 'errors', 'chances',
];

function getStat(row) {
  return row.stat ?? row;
}

function sumField(rows, key) {
  if (rows.some((row) => {
    const value = getStat(row)[key];
    return value == null || String(value).trim() === '' || !Number.isFinite(Number(value));
  })) return null;
  return rows.reduce((acc, row) => acc + (Number(getStat(row)[key]) || 0), 0);
}

// Round integer ratios half up before formatting (86 / 160 is .538).
function rate(numerator, denominator, digits = 3) {
  if (numerator == null || !(denominator > 0)) return null;
  const scale = 10 ** digits;
  const units = Math.floor((2 * numerator * scale + denominator) / (2 * denominator));
  const text = (units / scale).toFixed(digits);
  return digits === 3 ? text.replace(/^0/, '') : text;
}

function ipToOuts(ip) {
  if (ip == null || ip === '') return 0;
  const [whole, frac = '0'] = String(ip).split('.');
  return parseInt(whole, 10) * 3 + parseInt(frac, 10);
}

function outsToIp(outs) {
  const whole = Math.floor(outs / 3);
  const frac = outs % 3;
  return frac === 0 ? String(whole) : `${whole}.${frac}`;
}

function computeTotalsFromStints(stintRows, group) {
  if (!stintRows?.length) return null;

  if (group === 'hitting') {
    const totals = Object.fromEntries(HITTING_SUM_KEYS.map((k) => [k, sumField(stintRows, k)]));
    const ab = totals.atBats;
    const h = totals.hits;
    const bb = totals.baseOnBalls;
    const hbp = totals.hitByPitch;
    const sf = totals.sacFlies;
    const bases = [h, totals.doubles, totals.triples, totals.homeRuns].includes(null)
      ? null : h + totals.doubles + 2 * totals.triples + 3 * totals.homeRuns;
    const denom = [ab, bb, hbp, sf].includes(null) ? null : ab + bb + hbp + sf;
    const avg = rate(h, ab);
    const obp = rate(h == null ? null : h + bb + hbp, denom);
    const slg = rate(bases, ab);
    const ops = obp && slg ? rate((h + bb + hbp) * ab + bases * denom, denom * ab) : null;

    return {
      stat: { ...totals, avg, obp, slg, ops },
      ...totals,
      avg,
      obp,
      slg,
      ops,
    };
  }

  if (group === 'pitching') {
    const totals = Object.fromEntries(PITCHING_SUM_KEYS.map((k) => [k, sumField(stintRows, k)]));
    const valid = stintRows.every((row) => /^\d+(?:\.[012])?$/.test(String(getStat(row).inningsPitched)));
    const outs = valid ? stintRows.reduce((acc, row) => acc + ipToOuts(getStat(row).inningsPitched), 0) : null;
    const stat = {
      ...totals,
      inningsPitched: valid ? outsToIp(outs) : null,
      era: rate(totals.earnedRuns == null ? null : totals.earnedRuns * 27, outs, 2),
      whip: rate(totals.hits == null || totals.baseOnBalls == null ? null : (totals.hits + totals.baseOnBalls) * 3, outs, 2),
    };
    return { stat, ...stat };
  }

  if (group === 'fielding') {
    const totals = Object.fromEntries(FIELDING_SUM_KEYS.map((k) => [k, sumField(stintRows, k)]));
    const tc = totals.chances ?? ([totals.putOuts, totals.assists, totals.errors].includes(null)
      ? null : totals.putOuts + totals.assists + totals.errors);
    const stat = { ...totals, fielding: rate(totals.errors == null ? null : tc - totals.errors, tc) };
    return { stat, ...stat };
  }

  return null;
}

export function computeSeasonTotalsRow(stintRows, group, season) {
  const computed = computeTotalsFromStints(stintRows, group);
  if (!computed) return null;

  return {
    id: `${season}-combined-total`,
    season: Number(season),
    stintOrder: Number.MAX_SAFE_INTEGER,
    isSeasonTotal: true,
    isCombinedSeasonTotal: true,
    team: null,
    minorsLevel: null,
    ...computed,
  };
}

export function computeCareerTotalsRow(rows, group) {
  const seasons = new Map();
  for (const row of rows ?? []) {
    const key = [row.season, row.positionLabel].join('/');
    if (!seasons.has(key)) seasons.set(key, []);
    seasons.get(key).push(row);
  }
  const stintRows = [...seasons.values()].flatMap((season) => {
    const teams = season.filter((row) => !isSeasonTotalRow(row));
    return teams.length ? teams : season.slice(0, 1);
  });
  if (!stintRows.length) return null;

  const computed = computeTotalsFromStints(stintRows, group);
  if (!computed) return null;

  return {
    id: 'career-totals',
    label: 'Career',
    isTotals: true,
    ...computed,
  };
}