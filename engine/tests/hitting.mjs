// node --experimental-strip-types engine/tests/hitting.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  advancePitch,
  cueTime,
  loadTime,
  swingClock,
  swingInput,
  aimAt,
  project,
} from '../../src/features/simulation/hitting.ts';
import { motionFor } from '../../src/features/simulation/pitching.ts';
import { batterPose, pitchPoint, battedPoint } from '../../src/features/simulation/play3d.ts';
import { arrival, flightTime, release } from '../../src/features/simulation/motion.ts';
import { v } from '../../src/features/simulation/diamond3d.ts';

const {
  instance: { exports: wasm },
} = await WebAssembly.instantiate(
  readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url)),
);
function run(req) {
  const data = new TextEncoder().encode(JSON.stringify(req));
  const ptr = wasm.reserve(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const length = wasm.simulate();
  return JSON.parse(
    new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output(), length)),
  );
}
const teams = run({ mode: 'rosters' });
let swings = 0,
  hits = 0,
  errors = 0;
const calls = new Set();
const coverage = new Set();
let launches = 0;
for (let seed = 1; seed <= 125; seed++) {
  const settings = { seed, teams: [seed % 30, (seed + 1) % 30] };
  const go = (inputs, steps = 1) => run({ mode: 'game', settings, steps, inputs });
  const taken = go([{ step: 1 }]).events[0],
    p = taken.pitch;
  if (!p) continue;
  assert.equal(
    p.call,
    Math.abs(p.x) <= 0.85 && p.z >= 1.5 && p.z <= 3.5 ? 'Called strike' : 'Ball',
  );
  if (Math.abs(p.x) > 0.85 || Math.abs(p.z - 2.5) > 0.98) continue;
  const arm = teams[settings.teams[1]].arms[taken.pitcher];
  const bat = teams[settings.teams[0]].bats[taken.batter];
  const left = arm.hand === 'L',
    batsLeft = bat.hand === 'L' || (bat.hand === 'S' && !left);
  const motion = motionFor(arm.id);
  const input = (offset = 0, dy = 0) =>
    swingInput(1, p, { x: p.x, y: p.z + dy, offset }, left, batsLeft, motion);
  const cmd = input();
  const g = go([cmd]);
  swings++;
  if (g.error) {
    errors++;
    continue;
  }
  const hit = g.events[0].pitch;
  for (const key of ['kind', 'x', 'z', 'mph', 'spin', 'dx', 'dz']) assert.equal(hit[key], p[key]);
  if (hit.impact) {
    hits++;
    const h = hit.impact;
    assert(
      v(...h.point).distanceTo(pitchPoint(p, left, 1 + h.time / flightTime(p), motion)) < 1e-6,
    );
    if (hit.flight) assert(v(...h.point).distanceTo(battedPoint(hit, 0)) < 1e-6);
    assert(h.ev > 45 && h.ev < 130);
    assert(h.velocity[2] < 0);
    assert(h.barrel > 1.6 && h.barrel <= 2.47);
    // All pitch speeds must yield the same 135 ms swing and bat path.
    for (const rate of [0.2, 0.3, 0.5, 1]) {
      const cue = cueTime(p, rate);
      const plate = arrival(p);
      const close = (a, b) => assert(Math.abs(a - b) < 1e-8, a + ' != ' + b);
      close(advancePitch(p, release - 0.012, 0.012 + flightTime(p) / rate, rate), plate);
      close(advancePitch(p, cue, loadTime + 0.045, rate), plate + 0.045);
      close(swingClock(p, cue, rate) + loadTime, plate);
      const controlled = swingInput(
        1,
        p,
        { x: p.x, y: p.z, rate, offset: 0 },
        left,
        batsLeft,
        motion,
      );
      const result = go([controlled]);
      assert(!result.error, result.error);
      const slowed = result.events[0].pitch;
      assert(slowed.impact, 'on-time swing missed at ' + rate);
      assert(Math.abs(slowed.impact.bat_mph - h.bat_mph) < 3, 'bat velocity scaled with pitch');
      const contact = plate + slowed.impact.time;
      close(swingClock(slowed, contact, rate), swingClock(slowed, contact, rate, false));
      for (const elapsed of [0, 0.05, 0.102, 0.135, 0.17, 0.32]) {
        const sim = advancePitch(slowed, cue, elapsed, rate);
        const bat = swingClock(slowed, sim, rate);
        close(bat, plate - loadTime + elapsed);
        const pose = batterPose(slowed, bat, batsLeft, false);
        const normal = batterPose(hit, plate - loadTime + elapsed, batsLeft, false);
        close(pose.grip.distanceTo(normal.grip), 0);
        close(pose.axis.distanceTo(normal.axis), 0);
      }
    }
    coverage.add(String(left) + String(batsLeft));
    for (const [offset, dy] of [
      [0, -0.06],
      [0, 0.08],
      [0, -0.45],
      [0.14, 0],
      [-0.12, 0],
      [0.021, 0],
      [-0.018, 0],
    ]) {
      const alternate = go([input(offset, dy)]);
      assert(!alternate.error, seed + ' ' + alternate.error);
      const q = alternate.events[0].pitch;
      calls.add(q.call);
      if (dy === -0.06 && q.flight) {
        assert(q.flight.angle > h.angle);
        launches++;
      }
      if (dy === 0.08 && q.flight) assert(q.flight.angle < h.angle);
      if (dy === -0.45 || offset === 0.14) assert.equal(q.call, 'Swinging strike');
      if (q.call === 'Foul') {
        assert(!q.flight && Math.abs(q.impact.spray) > 45);
        assert.equal(alternate.strikes, 1);
      }
    }
  }
  const screen = project(v(p.x, p.z, 0)),
    aim = aimAt(screen.x / 1440, screen.y / 810);
  assert(Math.abs(aim.x - p.x) < 1e-8 && Math.abs(aim.y - p.z) < 1e-8);
  assert.deepEqual(go([cmd], 5).events[0], g.events[0]);
}
console.log({ swings, hits, errors, launches, calls, coverage });
assert(swings > 50 && hits === swings && errors === 0 && launches > 40);
assert.equal(coverage.size, 4);
assert.deepEqual(calls, new Set(['Foul', 'In play', 'Swinging strike']));

// Resume an automatic game after a mixture of takes and user swings.
const settings = { teams: [18, 3], seed: 42 };
const resume = (inputs, steps) => run({ mode: 'game', settings, inputs, steps });
const log = [];
let previous = resume([], 0);
for (let step = 1; step <= 24; step++) {
  const choice = { step };
  const attempt = resume([...log, choice], step);
  const event = attempt.events.at(-1);
  if (event.pitch && step % 3) {
    const arm = teams[settings.teams[1 - event.side]].arms[event.pitcher];
    const bat = teams[settings.teams[event.side]].bats[event.batter];
    const left = arm.hand === 'L';
    const aim = {
      x: step % 2 ? 1.43 : -1.43,
      y: step % 4 ? 0.78 : 4.28,
      offset: step % 2 ? 0.06 : -0.08,
    };
    log.push(
      swingInput(
        step,
        event.pitch,
        aim,
        left,
        bat.hand === 'L' || (bat.hand === 'S' && !left),
        motionFor(arm.id),
      ),
    );
  } else log.push(choice);
  const next = resume(log, step);
  assert(!next.error, next.error);
  assert.deepEqual(next.events.slice(0, -1), previous.events);
  previous = next;
}
const final = resume(log);
assert(final.done);
assert.deepEqual(final.events.slice(0, 24), previous.events);
assert.deepEqual(resume(log), final);
assert(resume([{ step: 1 }, { step: 1 }], 1).error);
assert(resume([{ step: 1, swing: { ...log[0].swing, frames: [] } }], 1).error);
console.log(
  'Verified 24 controlled steps, deterministic handoff through the final out and invalid input rejection.',
);
