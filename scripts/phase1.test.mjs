import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJson } from '../src/lib/mlb/client.js';
import { rankRowsByStat, rankTeams } from '../src/utils/leaderRanks.js';
import { extractStatPreview, statChange } from '../src/utils/playerPreview.js';
import { splitSports, fetchPlayerSplitSections } from '../src/utils/playerSplits.js';
import { parseWatchlist, refreshEntries } from '../src/utils/watchlist.js';
import { recentDates } from '../src/utils/dateRange.js';

test('player and team ranks keep true zeros, ties and missing values distinct in both directions', () => {
  const rows = [null, '0.00', 0, '1.30', '', '—'].map((era) => ({ stat: { era, inningsPitched: '200.0' } }));
  for (const rank of [rankTeams, rankRowsByStat]) {
    const asc = rank(rows, 'era', 'asc', '2026');
    assert.deepEqual(asc.map((r) => r.rank), [1, 1, 3, null, null, null]);
    assert.deepEqual(asc.map((r) => r.stat.era), ['0.00', 0, '1.30', null, '', '—']);
    assert.deepEqual(rank(rows, 'era', 'desc', '2026').map((r) => r.rank), [1, 2, 2, null, null, null]);
  }
});

test('innings sort by outs and missing innings stay unranked', () => {
  const rows = ['9.2', '10.0', '9.1', null].map((inningsPitched) => ({ stat: { inningsPitched } }));
  const ranked = rankTeams(rows, 'inningsPitched', 'desc');
  assert.deepEqual(ranked.map((r) => r.stat.inningsPitched), ['10.0', '9.2', '9.1', null]);
});

test('preview fallback takes season and discipline from the actual line', () => {
  const person = { active: true, primaryPosition: { abbreviation: 'P' }, stats: [
    { type: { displayName: 'season' }, group: { displayName: 'pitching' },
      splits: [{ season: '2025', stat: { era: '1.00' } }] },
    { type: { displayName: 'career' }, group: { displayName: 'hitting' },
      splits: [{ stat: { homeRuns: 250, rbi: 850 } }] },
  ] };
  const preview = extractStatPreview(person, 2026);
  assert.equal(preview.kind, 'hitting');
  assert.equal(preview.label, 'Career');
  assert.equal(preview.homeRuns, 250);
  assert.equal(extractStatPreview(person, 2025).label, '2025');
  assert.equal(extractStatPreview({ active: true }), null);
});

test('favorable pitching changes retain a negative sign and incomplete pairs have no trend', () => {
  assert.deepEqual(statChange('6.04', '2.86', true), { text: '-3.18', improved: true, declined: false });
  assert.equal(statChange('1.04', '1.45', true).text, '+0.41');
  assert.equal(statChange(0, '.300').text, '+0.300');
  assert.equal(statChange(0, 0).text, '0.000');
  for (const value of [null, undefined, '', '—']) assert.deepEqual(statChange(value, 0), { text: '—' });
});

test('invalid watchlists are rejected and legacy numeric strings normalized', () => {
  for (const raw of ['{', '{}', 'null', '[null]', '[{"id":-1}]']) {
    assert.throws(() => parseWatchlist(raw));
  }
  const entries = parseWatchlist('[{"id":"42","fullName":"Jackie","note":"keep"},{"id":42}]');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, 42);
  assert.equal(entries[0].note, 'keep');
});

test('late previews cannot undo add, remove, reorder or clear', () => {
  const current = [{ id: 3 }, { id: 1, note: 'keep' }];
  const incoming = [{ id: 1, position: 'SS' }, { id: 2 }];
  assert.deepEqual(refreshEntries(current, incoming), [{ id: 3 }, { id: 1, note: 'keep', position: 'SS' }]);
  assert.deepEqual(refreshEntries([], incoming), []);
  assert.equal(refreshEntries(current, [{ id: 2 }]), current);
});

test('inclusive local date windows work across midnight, DST and New Year', () => {
  assert.deepEqual(recentDates(10, new Date(2026, 11, 26, 23, 30)), {
    startDate: '2026-12-17', endDate: '2026-12-26',
  });
  assert.equal(recentDates(7, new Date(2026, 2, 10, 0, 30)).startDate, '2026-03-04');
  assert.equal(recentDates(7, new Date(2026, 0, 1)).startDate, '2025-12-26');
});

test('historical Double-A splits exclude all seven MLB rows, other years and current windows', async (t) => {
  const scope = { group: { displayName: 'hitting' }, type: { displayName: 'yearByYear' } };
  const row = (id, season = '2024') => ({ sport: { id }, season, month: 5, stat: { atBats: 12 } });
  const mixed = [...Array.from({ length: 7 }, () => row(1)), row(12), row(12, '2025'), row(11, '2023')];
  assert.deepEqual(splitSports([{ ...scope, splits: mixed }], 2024, 'hitting'), [12]);
  const requested = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const query = new URL(url).searchParams;
    assert.equal(query.get('sportId'), '12');
    assert.equal(query.get('season'), '2024');
    const displayName = query.get('stats');
    requested.push(displayName);
    return Response.json({ stats: [{ ...scope, type: { displayName }, splits: mixed }] });
  });
  const sections = await fetchPlayerSplitSections(123, 2024, 12, 'hitting');
  assert.deepEqual(requested, ['statSplits', 'byMonth']);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, 'Double-A · DAY/MONTH');
  assert.equal(sections[0].rows.length, 1);
});

test('canceling one shared request leaves other subscribers intact', async (t) => {
  let resolve, upstream;
  const fetch = t.mock.method(globalThis, 'fetch', (_url, { signal }) => {
    upstream = signal;
    return new Promise((done) => { resolve = done; });
  });
  const controller = new AbortController();
  const first = fetchJson('https://example.test/shared', { signal: controller.signal });
  const second = fetchJson('https://example.test/shared');
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(upstream.aborted, false);
  resolve(Response.json({ ok: true }));
  assert.deepEqual(await second, { ok: true });
  assert.equal(fetch.mock.callCount(), 1);
});

test('abandoning the last request cancels transport and failures remain retryable', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', (_, { signal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  const url = 'https://example.test/abandoned';
  const controller = new AbortController();
  const request = fetchJson(url, { signal: controller.signal });
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  await assert.rejects(fetchJson(url, { timeout: 10 }), { name: 'TimeoutError' });
  fetch.mock.mockImplementation(async () => Response.json({}, { status: 503 }));
  await assert.rejects(fetchJson(url), { status: 503 });
  fetch.mock.mockImplementation(async () => Response.json({ stats: [] }));
  assert.deepEqual(await fetchJson(url), { stats: [] });
});

test('shared and cached responses respect each caller’s validation', async (t) => {
  const url = 'https://example.test/profile';
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ people: [] }));
  const options = { ttl: 5000, validate: (data) => data.people?.[0]?.id === 42 };
  const first = fetchJson(url, { ttl: 5000 });
  await assert.rejects(fetchJson(url, options), /Incomplete API response/);
  assert.deepEqual(await first, { people: [] });
  assert.equal(fetch.mock.callCount(), 1);
  const valid = { people: [{ id: 42 }] };
  fetch.mock.mockImplementation(async () => Response.json(valid));
  assert.deepEqual(await fetchJson(url, options), valid);
  assert.deepEqual(await fetchJson(url, options), valid);
  assert.equal(fetch.mock.callCount(), 2);
});

test('unverified successes and rate limits cannot become cached empty results', async (t) => {
  const url = 'https://example.test/postseason';
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const options = { ttl: 2000, validate: (data) => Array.isArray(data.stats) };
  await assert.rejects(fetchJson(url, options), /Incomplete API response/);
  fetch.mock.mockImplementation(async () => Response.json({}, { status: 429, headers: { 'Retry-After': '60' } }));
  await assert.rejects(fetchJson(url, { ...options, retries: 1 }), { status: 429 });
  assert.equal(fetch.mock.callCount(), 2);
});
