import test from 'node:test';
import assert from 'node:assert/strict';
import { affiliateGames, getNoHitAlert, buildDiscoveryTags, rateValue } from '../src/utils/appData.js';

test('affiliate cards keep both games of a doubleheader and retain off days', () => {
  const games = [{ gamePk: 101 }, { gamePk: 102, gameNumber: 2 }];
  const cards = affiliateGames({ dates: [{ games }] });
  assert.deepEqual(cards.map(({ game, number }) => [game.gamePk, number]), [[101, 1], [102, 2]]);
  assert.deepEqual(affiliateGames({ dates: [] }), [{ game: null, number: null }]);
});

function liveGame() {
  return {
    status: { abstractGameState: 'Live' },
    linescore: { currentInning: 5, teams: { home: { hits: 1, errors: 0 }, away: {} } },
    boxscore: { teams: { away: { teamStats: { batting: { baseOnBalls: 0, hitByPitch: 0 } } } } },
  };
}

test('missing hits do not start a no-hit watch', () => {
  const game = liveGame();
  assert.equal(getNoHitAlert(game), null);
  game.linescore.teams.away.hits = 0;
  delete game.boxscore;
  assert.equal(getNoHitAlert(game)[0].type, 'NH');
});

test('perfect game watch checks the pitching team’s defense and opposing batters', () => {
  const game = liveGame();
  game.linescore.teams.away = { hits: 0, errors: 1 };
  assert.equal(getNoHitAlert(game)[0].type, 'PG');
  game.linescore.teams.home.errors = 1;
  assert.equal(getNoHitAlert(game)[0].type, 'NH');
  game.linescore.teams.home.errors = 0;
  game.boxscore.teams.away.teamStats.batting.hitByPitch = 1;
  assert.equal(getNoHitAlert(game)[0].type, 'NH');
  game.status.abstractGameState = 'Final';
  assert.equal(getNoHitAlert(game), null);
});

test('zero ERA and WHIP rank ahead of missing stats', () => {
  assert.equal(rateValue(0), 0);
  for (const value of [null, undefined, '', '-']) assert.ok(rateValue(value) > rateValue('1.30'));
  assert.deepEqual(buildDiscoveryTags({ stat: { era: 0, whip: '0.00' } }), ['Shut-Down Arm', 'Command Zone']);
  assert.deepEqual(buildDiscoveryTags({ stat: {} }), []);
});
