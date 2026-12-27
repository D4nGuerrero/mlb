import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPreviewPeople } from '../src/utils/previewBatch.js';
import { clearMlbCache, fetchJson } from '../src/lib/mlb/client.js';
import { computeCareerTotalsRow } from '../src/utils/careerTotals.js';
import { readLeaderPages } from '../src/utils/leaderPages.js';
import { computeHitterSeasonValue, enrichMoversWithDeltaScores } from '../src/utils/playerDeltaScore.js';
import { mergeLiveFeed } from '../src/utils/liveFeedMerge.js';

test('partial previews preserve input order and remain retryable', async (t) => {
  clearMlbCache();
  const first = { id: 1, fullName: 'First' };
  const second = { id: 2, fullName: 'Second' };
  const mock = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).searchParams.get('personIds'), '1,2');
    return Response.json({ people: [first] });
  });
  assert.deepEqual(await fetchPreviewPeople([2, 1]), [undefined, first]);
  mock.mock.mockImplementation(async () => Response.json({ people: [first, second] }));
  assert.deepEqual(await fetchPreviewPeople([2, 1]), [second, first]);
  assert.deepEqual(await fetchPreviewPeople([1, 2]), [first, second]);
  assert.equal(mock.mock.callCount(), 2);
});

test('response cache refreshes recency and evicts the oldest unused entry', async (t) => {
  clearMlbCache();
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const read = (id) => fetchJson('https://example.test/' + id, { ttl: 60000 });
  for (let i = 0; i < 128; i++) await read(i);
  await read(0);
  await read(128);
  await read(0);
  assert.equal(mock.mock.callCount(), 129);
  await read(1);
  assert.equal(mock.mock.callCount(), 130);
});


test('career totals count stints once and preserve a lone teamless season', () => {
  const rows = [
    { season: 2022, team: { id: 1 }, stat: { inningsPitched: '4.2' } },
    { season: 2022, team: { id: 2 }, stat: { inningsPitched: '2.2' } },
    { season: 2022, stat: { inningsPitched: '7.1' } },
    { season: 2023, stat: { inningsPitched: '1.2' } },
  ];
  const totals = computeCareerTotalsRow(rows, 'pitching');
  assert.equal(totals.inningsPitched, '9');
  assert.equal(totals.era, null);
  const zero = computeCareerTotalsRow([{ stat: { inningsPitched: '0.0', hits: 0, earnedRuns: 0, baseOnBalls: 0 } }], 'pitching');
  assert.equal(zero.era, null);
  assert.equal(zero.whip, null);
});

test('slugging rounds half up and incomplete OBP inputs stay unavailable', () => {
  const stat = { atBats: 160, hits: 45, doubles: 8, triples: 0, homeRuns: 11, baseOnBalls: 27, hitByPitch: 2, sacFlies: 1 };
  const totals = computeCareerTotalsRow([{ stat }], 'hitting');
  assert.equal(totals.slg, '.538');
  assert.equal(totals.ops, '.927');
  const missing = computeCareerTotalsRow([{ stat: { ...stat, sacFlies: null } }], 'hitting');
  assert.equal(missing.obp, null);
  assert.equal(missing.ops, null);
});

test('rankings resume at the failed offset and reject overlapping pages', async (t) => {
  const pending = {};
  const offsets = [];
  const read = () => readLeaderPages('https://example.test/?stats=career', pending, new AbortController().signal, () => {});
  const page = (id) => Response.json({ stats: [{ totalSplits: 2, splits: [{ player: { id }, stat: {} }] }] });
  const mock = t.mock.method(globalThis, 'fetch', async (url) => {
    offsets.push(new URL(url).searchParams.get('offset'));
    return offsets.length === 2 ? new Response(null, { status: 503 }) : page(offsets.length === 1 ? 1 : 2);
  });
  await assert.rejects(read(), { status: 503 });
  assert.equal((await read()).length, 2);
  assert.deepEqual(offsets, ['0', '1', '1']);
  mock.mock.mockImplementation(async () => page(1));
  await assert.rejects(read(), /repeated leader/);
  assert.equal(pending.current, null);
});

test('a missing WAR is distinct from zero and cancellation reaches each metric', async (t) => {
  const year = { plateAppearances: 600, ops: '.830' };
  assert.notEqual(computeHitterSeasonValue({ year }), computeHitterSeasonValue({ year, sab: { war: 0 } }));
  const signals = [];
  t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, reject) => {
    signals.push(signal);
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const controller = new AbortController();
  const request = enrichMoversWithDeltaScores([{ playerId: 99, group: 'hitting' }], controller.signal);
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(signals.length, 4);
  assert.ok(signals.every((signal) => signal.aborted));
});

test('live replay clears prior pitches and accepts a corrected score on reconciliation', () => {
  const initial = { liveData: {
    plays: { currentPlay: { about: { atBatIndex: 8 }, playEvents: [{ pitchNumber: 4 }] } },
    linescore: { currentInning: 2, outs: 2, offense: { first: { id: 1 } }, teams: { home: { runs: 2 } } },
  } };
  const next = mergeLiveFeed(initial, { liveData: {
    plays: { currentPlay: { about: { atBatIndex: 9 } } }, linescore: { outs: 3 },
  } });
  assert.equal(next.liveData.plays.currentPlay.playEvents, undefined);
  assert.equal(next.liveData.linescore.offense.first, null);
  const correction = { liveData: { linescore: { teams: { home: { runs: 1 } } } } };
  const final = mergeLiveFeed(next, correction, { replaceLinescore: true });
  assert.equal(final.liveData.linescore.teams.home.runs, 1);
  assert.equal(final.liveData.plays.currentPlay.about.atBatIndex, 9);
});

test('overlap recovers missing players without combining fielding positions', async (t) => {
  const row = (id, code) => ({ player: { id }, position: { code }, stat: {} });
  const pages = {
    0: [row(1, '4'), row(1, '6')],
    2: [row(1, '6'), row(3, '5')],
    1: [row(1, '6'), row(2, '7')],
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    const splits = pages[new URL(url).searchParams.get('offset')];
    return Response.json({ stats: [{ totalSplits: 4, splits }] });
  });
  const rows = await readLeaderPages('https://example.test/?group=fielding', {}, new AbortController().signal, () => {});
  assert.deepEqual(rows.map((r) => r.player.id), [1, 1, 3, 2]);
});

test('roster batches match by player ID, preserve group and reuse both seasons', async (t) => {
  clearMlbCache();
  const request = t.mock.method(globalThis, 'fetch', async (url) => {
    const params = new URL(url).searchParams;
    const ids = params.get('personIds').split(',').map(Number);
    const season = params.get('hydrate').match(/season=(\d+)/)[1];
    return Response.json({
      people: ids.reverse().map((id) => ({
        id, stats: [{
          type: { displayName: 'sabermetrics' }, group: { displayName: 'pitching' },
          splits: [{ stat: { war: id, season } }],
        }],
      })),
    });
  });
  const inputs = [3, 1, 2].map((playerId) => ({
    playerId, group: 'pitching',
    statsPrev: { inningsPitched: '90.0' }, statsCurrent: { inningsPitched: '100.0' },
  }));
  const rows = await enrichMoversWithDeltaScores(inputs);
  assert.deepEqual(rows.map((row) => row.sabermetricsCurrent.war), [3, 1, 2]);
  assert.equal(Number(rows[0].sabermetricsCurrent.season) - Number(rows[0].sabermetricsPrev.season), 1);
  await enrichMoversWithDeltaScores([...inputs].reverse());
  assert.equal(request.mock.callCount(), 2);
});
