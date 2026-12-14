// node --experimental-strip-types engine/tests/fielding.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveBall, liveFrame, fieldSummary } from '../../src/features/simulation/fielding.ts';
import {
  defensePlays,
  examplePlay,
  findPreview,
  pitchKey,
  previewLabel,
  situations,
} from '../../src/features/simulation/preview.ts';
import { basePlan } from '../../src/features/simulation/baserunning.ts';
import { clipTiming } from '../../src/features/simulation/infield.ts';
import { arrival } from '../../src/features/simulation/motion.ts';
import { v } from '../../src/features/simulation/diamond3d.ts';
import { watchPlay } from '../../src/features/simulation/plateUmpire.ts';
import { receive } from '../../src/features/simulation/play3d.ts';

const {
  instance: { exports: wasm },
} = await WebAssembly.instantiate(
  readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url)),
);
function game(settings) {
  const data = new TextEncoder().encode(
    JSON.stringify({ mode: 'game', settings: { ...settings, live_defense: true } }),
  );
  const ptr = wasm.reserve(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const size = wasm.simulate();
  return JSON.parse(
    new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output(), size)),
  );
}

const config = Object.freeze({ teams: [18, 3], seed: 2026 });
for (const situation of new Set(Object.values(situations).flat())) {
  const sample = findPreview(config, { situation }, game);
  assert(sample?.pitch, situation);
  if (situation === 'Safe at home' || situation === 'Out at home') {
    assert.equal(sample.fielding.throws.at(-1).bag, 4);
    assert(previewLabel(sample).startsWith(situation));
    const f = sample.fielding;
    const t = f.call + 0.64;
    const pose = receive(sample.pitch, arrival(sample.pitch) + t, false, true, false);
    watchPlay(pose, false, t, liveBall(f, t), basePlan(sample).routes, f.throws, f.call);
    assert.equal(pose.signal.safe, situation === 'Safe at home');
    assert.equal(sample.paths.find((r) => r.to === 4).out, situation === 'Out at home');
  }
}
const query = {
  situation: 'Any ball in play',
  direction: 'Left',
  bases: 'Occupied',
  trajectory: 'Ground',
};
const first = findPreview(config, query, game);
assert(first.pitch.flight.spray < -15 && first.pitch.flight.angle < 10);
assert(first.paths.some((r) => r.from > 0));
assert.deepEqual(findPreview(config, query, game), first);
assert.notEqual(pitchKey(findPreview(config, query, game, pitchKey(first))), pitchKey(first));
assert.equal(
  findPreview(config, query, () => ({ events: [] })),
  null,
);
const low = findPreview(config, { situation: 'Ball', speed: '95+', location: 'Low' }, game);
assert(low.pitch.z < 2.1 && low.pitch.mph >= 95);
assert.equal(
  findPreview(config, { situation: 'Any fielding play', fielder: 'CF' }, game).fielding.zone,
  5,
);

let plays = 0,
  throws = 0,
  high = 0;
const gaps = {};
function check(e) {
  const f = e.fielding;
  if (!f) return;
  plays++;
  const { path, zone, reaction, set, pickup, call, first, style } = f;
  assert(reaction < set && set <= pickup && pickup <= call);
  assert.equal(path.at(-1)[0], pickup);
  assert(path.every((s, i) => !i || s[0] > path[i - 1][0]));
  const clip = clipTiming(e);
  assert(clip.end > clip.reveal && clip.reveal > arrival(e.pitch) + call);
  assert(fieldSummary(f).length > 0);
  if (e.pitch.flight.hang >= 6 && f.air && zone === 4) high++;
  const tip = v(...path.at(-1).slice(1));
  const catchFrame = liveFrame(f, pickup);
  assert(catchFrame.players[0].pose.hands[1].distanceTo(catchFrame.ball) < 1e-8);
  gaps[style] = Math.max(gaps[style] ?? 0, tip.distanceTo(catchFrame.ball));
  if (f.solo || f.throws.at(-1)?.bag === 1) {
    const runner = basePlan(e)?.routes.find((r) => !r.from);
    assert(
      runner && Math.abs(first - runner.touch) < 1e-6,
      e.result + ' ' + JSON.stringify(e.paths),
    );
    assert.equal(first > call, runner.out, e.result);
  }
  let at = pickup;
  for (const [i, leg] of f.throws.entries()) {
    throws++;
    assert(at < leg.release && leg.release < leg.caught && leg.caught <= call);
    const release = liveFrame(f, leg.release);
    const caught = liveFrame(f, leg.caught);
    assert(release.ball.distanceTo(release.players[i].pose.hands[0]) < 1e-6);
    assert(caught.ball.distanceTo(caught.players[i + 1].pose.hands[1]) < 1e-6);
    for (const t of [
      leg.release - Math.min(0.33, (leg.release - at) * 0.56),
      leg.release,
      leg.caught,
    ]) {
      assert(liveBall(f, t - 1e-6).distanceTo(liveBall(f, t + 1e-6)) < 0.001, 'jump at ' + t);
    }
    at = leg.caught;
  }
  // Seek to a previous time after playback.
  assert(liveBall(f, pickup).distanceTo(catchFrame.ball) < 1e-8);
}
for (const scenario of [
  ...defensePlays,
  '6–3 groundout',
  '4–3 groundout',
  '5–3 groundout',
  '3U groundout',
  'Infield single',
  'Close out',
]) {
  const e = examplePlay({ teams: [18, 3], seed: 37 }, scenario, game);
  check(e);
}
for (let seed = 1; seed <= 30; seed++) {
  const { events } = game({ seed, teams: [seed % 30, (seed + 1) % 30] });
  events.forEach(check);
}
console.log({ plays, throws, high, gaps });
assert(plays > 900 && throws > 500 && high > 0);
assert(
  Object.values(gaps).every((x) => x < 0.001),
  'ball must reach the actual glove',
);
