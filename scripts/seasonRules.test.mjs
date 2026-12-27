import test from 'node:test';
import assert from 'node:assert/strict';
import { isRootingDecisionFinal, isRootingVisualPending } from '../src/utils/gameStatus.js';
import { seasonProgress } from '../src/utils/playerDeltaScore.js';
import { getMLBBroadcastUrls } from '../src/utils/sportyClips.js';

test('final scores require two real scores, a winner and a completed game', () => {
  const game = { status: { abstractGameState: 'Final' }, teams: { away: { score: 0 }, home: { score: 1 } } };
  assert.equal(isRootingDecisionFinal(game), true);
  for (const detailedState of ['Postponed', 'Suspended', 'Cancelled']) {
    game.status.detailedState = detailedState;
    assert.equal(isRootingDecisionFinal(game), false);
    game.status.abstractGameState = 'Preview';
    assert.equal(isRootingVisualPending(game), false);
    game.status.abstractGameState = 'Final';
  }
  game.status.detailedState = 'Final';
  for (const value of [null, '', undefined, 1]) {
    game.teams.away.score = value;
    assert.equal(isRootingDecisionFinal(game), false);
  }
});

test('projection dates follow the requested season including shortened schedules', () => {
  const season = { regularSeasonStartDate: '2020-07-23', regularSeasonEndDate: '2020-09-27' };
  assert.equal(seasonProgress(season, Date.parse('2020-05-05')), 0.15);
  assert.equal(seasonProgress(season, Date.parse('2020-08-25T12:00:00Z')), 0.5);
  assert.equal(seasonProgress(season, Date.parse('2021-01-01')), 1);
  assert.equal(seasonProgress({}), null);
});

test('static broadcasts skip unavailable proxy routes and handle missing video IDs', () => {
  const broadcasts = getMLBBroadcastUrls('sample-play', 775296);
  for (const side of ['HOME', 'AWAY']) {
    assert.ok(broadcasts[side].length);
    assert.ok(broadcasts[side].every((url) => url.startsWith('https://')));
  }
  assert.equal(getMLBBroadcastUrls(null, 775296).defaultBroadcast, null);
});
