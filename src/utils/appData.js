/**
 * Batters reaching via BB + HBP (offense drawn vs opposing pitchers). From boxscore team batting.
 */
const battingReachViaWalk = (game, offensiveSide) => {
  const b = game.boxscore?.teams?.[offensiveSide]?.teamStats?.batting;
  if (b?.baseOnBalls == null || b?.hitByPitch == null) return null;
  const bb = Number(b.baseOnBalls ?? 0);
  const hbp = Number(b.hitByPitch ?? 0);
  return bb + hbp;
};

/**
 * Perfect game watch: opposing lineup has 0 hits, 0 walks/HBP, and the fielding team has 0 errors.
 * No-hitter watch: 0 hits but a walk/HBP or a defensive error already occurred.
 *
 * Home pitching vs away bats — use away hits/walks and **home** defensive errors (home fields vs away).
 * Away pitching vs home bats — use home hits/walks and **away** defensive errors.
 */
export const getNoHitAlert = (game) => {
  const ls = game.linescore;
  if (!ls || game.status.abstractGameState !== 'Live') return null;
  const inning = ls.currentInning || 0;
  if (inning < 4) return null;

  const awayHits = ls.teams?.away?.hits;
  const homeHits = ls.teams?.home?.hits;
  const awayDefErrors = ls.teams?.away?.errors;
  const homeDefErrors = ls.teams?.home?.errors;

  const awayReach = battingReachViaWalk(game, 'away');
  const homeReach = battingReachViaWalk(game, 'home');

  const alerts = [];

  // Home club pitching — away offense hitless (walks/HBP = runners via “walk”; errors = home defense)
  if (awayHits === 0) {
    const pgEligible =
      awayReach != null &&
      awayReach === 0 &&
      homeDefErrors === 0;
    alerts.push({
      side: 'home',
      type: pgEligible ? 'PG' : 'NH',
      label: pgEligible ? '✨ Perfect game watch' : 'No-hitter',
    });
  }

  // Away club pitching — home offense hitless (errors = away defense)
  if (homeHits === 0) {
    const pgEligible =
      homeReach != null &&
      homeReach === 0 &&
      awayDefErrors === 0;
    alerts.push({
      side: 'away',
      type: pgEligible ? 'PG' : 'NH',
      label: pgEligible ? '✨ Perfect game watch' : 'No-hitter',
    });
  }

  return alerts.length > 0 ? alerts : null;
};

// Keep one affiliate card on off days and one per game on doubleheader days.
export function affiliateGames(schedule) {
  const games = schedule?.dates?.flatMap(day => day.games ?? []) ?? [];
  if (!games.length) return [{ game: null, number: null }];
  return games.map((game, index) => ({
    game,
    number: games.length > 1 ? game.gameNumber ?? index + 1 : null,
  }));
}

export function rateValue(value) {
  return value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : Infinity;
}

export function buildDiscoveryTags(player) {
  const stat = player.stat ?? player.season ?? {};
  const sportId = player.affiliate?.sport?.id ?? player.affiliate?.sportId;
  const tags = [];

  if (player.kind === 'batting') {
    const ops = Number(stat.ops) || 0;
    const avg = Number(stat.avg) || 0;
    const hr = Number(stat.homeRuns) || 0;
    const sb = Number(stat.stolenBases) || 0;
    if (ops >= 0.9) tags.push('OPS .900+');
    if (avg >= 0.32) tags.push('Hot Bat');
    if (hr >= (player.mode === 'season' ? 10 : 2)) tags.push('Power Spike');
    if (sb >= (player.mode === 'season' ? 15 : 3)) tags.push('Speed Threat');
    if ((sportId === 13 || sportId === 14 || sportId === 16) && ops >= 0.82) tags.push('Sleeper Bat');
  } else {
    const era = rateValue(stat.era);
    const whip = rateValue(stat.whip);
    const k9 = Number(stat.strikeoutsPer9Inn) || 0;
    const bb9 = Number(stat.walksPer9Inn) || 0;
    if (era <= 2.75) tags.push('Shut-Down Arm');
    if (k9 >= 10.5) tags.push('K Machine');
    if (whip <= 1.1) tags.push('Command Zone');
    if (bb9 >= 4.5) tags.push('Control Issue');
    if ((sportId === 13 || sportId === 14 || sportId === 16) && era <= 3.5) tags.push('Sleeper Arm');
  }

  return tags.slice(0, 3);
}
