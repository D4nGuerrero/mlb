import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeCareerTotalsRow } from '../src/utils/careerTotals.js';
import { extractStatPreview } from '../src/utils/playerPreview.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/mlb.json', import.meta.url)));

test('recorded Soto stints agree with the MLB 2022 combined row', () => {
  const rows = fixture.lines[665742];
  const actual = computeCareerTotalsRow(rows, 'hitting');
  const official = rows.find((row) => !row.team).stat;
  for (const key of ['gamesPlayed', 'hits', 'homeRuns', 'avg']) assert.equal(actual[key], official[key]);
});

test('recorded historical rates and same-name IDs stay distinct', () => {
  assert.equal(fixture.lines[121578][0].stat.homeRuns, 60);
  assert.equal(fixture.playoffs[121578].ops, undefined);
  assert.equal(fixture.playoffs[665742].ops, '.927');
  assert.equal(new Set(fixture.people.map((p) => p.id)).size, fixture.people.length);
  assert.ok(new Set(fixture.people.map((p) => p.fullName)).size < fixture.people.length);
});

test('Ohtani preview selects his 2024 batting line even with another discipline first', () => {
  const group = (name, splits) => ({ type: { displayName: 'season' }, group: { displayName: name }, splits });
  const person = fixture.profile.find((row) => row.id === 660271);
  const preview = extractStatPreview({ ...person, stats: [group('pitching', []), group('hitting', fixture.lines[660271])] }, 2024);
  assert.equal(preview.homeRuns, 54);
  assert.equal(preview.avg, '.310');
});
