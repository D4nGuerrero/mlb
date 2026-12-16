// Run after building both release artifacts to catch stale browser binaries.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const binary = process.platform === 'win32' ? 'diamond.exe' : 'diamond';
const cli = fileURLToPath(new URL('../target/release/' + binary, import.meta.url));
const bytes = readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const wasm = instance.exports;

function simulate(request) {
  const data = new TextEncoder().encode(JSON.stringify(request));
  const ptr = wasm.reserve(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const length = wasm.simulate();
  return JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output(), length)));
}

function native(request) {
  return JSON.parse(execFileSync(cli, { input: JSON.stringify(request) + '\n', encoding: 'utf8' }));
}

const rosters = simulate({ mode: 'rosters' });
assert.equal(rosters.length, 31);
assert.equal(rosters[30].code, 'VIK');
for (const teams of [[30, 3], [18, 30]]) {
  assert.ok(simulate({ mode: 'game', settings: { teams } }).events.length);
}
assert.deepEqual(rosters, native({ mode: 'rosters' }));
assert.equal(new Set(rosters.map(team => team.venue)).size, 31);
for (const [park, team] of rosters.entries()) {
  const game = simulate({ mode: 'game', settings: { seed: 42, teams: [18, 3], park } });
  const { spray, fence } = game.events.find(e => e.pitch?.flight).pitch.flight;
  const sector = (spray + 45) / 22.5;
  const left = Math.min(Math.floor(sector), 3);
  const expected = team.park[left] + (team.park[left + 1] - team.park[left]) * (sector - left);
  assert.ok(Math.abs(fence - expected) < 1e-8, team.venue);
}
for (const seed of [42, 100, 999]) {
  const request = { mode: 'game', settings: { seed, teams: [18, 3] } };
  const game = simulate(request);
  assert.deepEqual(simulate(request), game);
  assert.deepEqual(simulate({ ...request, steps: 1 }).events, game.events.slice(0, 1));
  assert.deepEqual(game.sides, native(request).sides);
  request.settings.live_defense = true;
  const live = simulate(request);
  assert.deepEqual(live.sides, native(request).sides);
  assert.deepEqual(simulate({ ...request, steps: 90 }).events, live.events.slice(0, 90));
}
const sample = { mode: 'benchmark', games: 1000 };
assert.deepEqual(simulate(sample).runs, native(sample).runs);
const alternate = { ...sample, settings: { park: 7 } };
assert.notDeepEqual(simulate(alternate).runs, simulate(sample).runs);
assert.deepEqual(simulate(alternate).runs, native(alternate).runs);
const season = simulate({ mode: 'season' });
assert.equal(season.games, 2430);
assert.equal(season.teams.reduce((wins, club) => wins + club.wins, 0), 2430);
assert.ok(simulate({ mode: 'game', settings: { teams: [0, 0] } }).error);
console.log('WASM roster, replay, native comparison, benchmark, season and input checks passed.');
