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
import {
  newSwing,
  recordStick,
  sampleStick,
  swingVerdict,
} from '../../src/features/simulation/stick.ts';
import { ballRotation } from '../../src/features/simulation/ballSpin.ts';
import { motionFor } from '../../src/features/simulation/pitching.ts';
import {
  batterPose,
  pitchPoint,
  battedPoint,
} from '../../src/features/simulation/play3d.ts';
import {
  arrival,
  flightTime,
  release,
  pocketTime,
} from '../../src/features/simulation/motion.ts';
import { v } from '../../src/features/simulation/diamond3d.ts';

const {
  instance: { exports: wasm },
} = await WebAssembly.instantiate(
  readFileSync(
    new URL('../../src/features/simulation/diamond.wasm', import.meta.url),
  ),
);
function run(req) {
  const data = new TextEncoder().encode(JSON.stringify(req));
  const ptr = wasm.reserve(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const length = wasm.simulate();
  return JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(wasm.memory.buffer, wasm.output(), length),
    ),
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
  const go = (inputs, steps = 1) =>
    run({ mode: 'game', settings, steps, inputs });
  const taken = go([{ step: 1 }]).events[0],
    p = taken.pitch;
  if (!p) continue;
  assert.equal(
    p.call,
    Math.abs(p.x) <= 0.85 && p.z >= 1.5 && p.z <= 3.5
      ? 'Called strike'
      : 'Ball',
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
  for (const key of ['kind', 'x', 'z', 'mph', 'spin', 'dx', 'dz'])
    assert.equal(hit[key], p[key]);
  if (hit.impact) {
    hits++;
    const h = hit.impact;
    assert(
      v(...h.point).distanceTo(
        pitchPoint(p, left, 1 + h.time / flightTime(p), motion),
      ) < 1e-6,
    );
    if (hit.flight)
      assert(v(...h.point).distanceTo(battedPoint(hit, 0)) < 1e-6);
    assert(h.ev > 45 && h.ev < 130);
    assert(h.velocity[2] < 0);
    assert(h.barrel > 1.6 && h.barrel <= 2.47);
    // All pitch speeds must yield the same 135 ms swing and bat path.
    for (const rate of [0.2, 0.3, 0.5, 0.75, 1]) {
      const cue = cueTime(p, rate);
      const plate = arrival(p);
      const close = (a, b) => assert(Math.abs(a - b) < 1e-8, a + ' != ' + b);
      close(
        advancePitch(p, release - 0.012, 0.012 + flightTime(p) / rate, rate),
        plate,
      );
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
      assert(
        Math.abs(slowed.impact.bat_mph - h.bat_mph) < 3,
        'bat velocity scaled with pitch',
      );
      const contact = plate + slowed.impact.time;
      close(
        swingClock(slowed, contact, rate),
        swingClock(slowed, contact, rate, false),
      );
      for (const elapsed of [0, 0.05, 0.102, 0.135, 0.17, 0.32]) {
        const sim = advancePitch(slowed, cue, elapsed, rate);
        const bat = swingClock(slowed, sim, rate);
        close(bat, plate - loadTime + elapsed);
        const pose = batterPose(slowed, bat, batsLeft, false);
        const normal = batterPose(
          hit,
          plate - loadTime + elapsed,
          batsLeft,
          false,
        );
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
      if (dy === -0.45 || offset === 0.14)
        assert.equal(q.call, 'Swinging strike');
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
const resume = (inputs, steps) =>
  run({ mode: 'game', settings, inputs, steps });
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

const types = [
  'Four-seam',
  'Sinker',
  'Cutter',
  'Slider',
  'Sweeper',
  'Curveball',
  'Changeup',
  'Splitter',
];
const first = (cmd) =>
  resume([{ step: 1, pad: true, ...cmd }], 1).events[0].pitch;
for (const [family, name] of types.entries())
  assert.equal(first({ family }).kind, name);
assert(resume([{ step: 1, family: 8 }], 1).error);
const idle = newSwing(1);
recordStick(idle, -1, [0, 0, 0, 0]);
recordStick(idle, -0.3, [0, 0, 0, -1]);
assert(!idle.loaded && idle.aim.track.at(-1)[1] < -0.8);
assert.equal(swingVerdict({ offset: -0.1 }, false), 'Too early');
assert.equal(swingVerdict({ offset: 0.08 }, false), 'Too late');

const family = types.findIndex((_, i) => {
  const p = first({ family: i });
  return Math.abs(p.x) < 1.1 && Math.abs(p.z - 2.5) < 1.2;
});
assert(family >= 0);
const p = first({ family });
const motion = motionFor();
const raw = (x) => Math.sign(x) * 0.11 + x * 0.89;
function analog(speed, rate = 1, tilt = 0) {
  const s = newSwing(rate);
  for (let i = -900; i <= Math.floor(12 / rate); i += 2) {
    const t = i / 1000;
    const f =
      t < -0.42
        ? -1
        : speed === 0
          ? 0
          : Math.max(0, Math.min(1, 0.68 + t * speed));
    recordStick(s, t, [
      raw(p.x / 1.43),
      raw((2.5 - p.z) / 1.72),
      tilt,
      -raw(f),
    ]);
  }
  const cmd = { family, ...swingInput(1, p, s.aim, false, false, motion) };
  const hit = first(cmd);
  assert.deepEqual(hit, first(cmd));
  assert.equal(hit.kind, p.kind);
  assert.equal(hit.mph, p.mph);
  return hit;
}
const checked = analog(0);
assert(checked.aim.checked);
assert.equal(checked.call, p.call);
assert(!checked.impact);
assert.equal(
  sampleStick(checked.aim.track, -0.13)[1],
  sampleStick(checked.aim.track, -0.01)[1],
);
for (const rate of [1, 0.5, 0.3, 0.2]) {
  const slow = analog(6, rate),
    fast = analog(14, rate);
  assert(!slow.aim.checked && !fast.aim.checked);
  assert(fast.impact.bat_mph > slow.impact.bat_mph + 10);
  assert(fast.impact.ev > slow.impact.ev);
  assert(fast.impact.rpm.every(Number.isFinite));
  const a = batterPose(fast, arrival(fast), false, false);
  const b = batterPose(analog(14, rate, 0.5), arrival(fast), false, false);
  assert(a.axis.angleTo(b.axis) > 0.06);
  if (rate === 1)
    console.log(
      'Slow and fast flicks (bat mph, exit mph)',
      [slow, fast].map((p) =>
        [p.impact.bat_mph, p.impact.ev].map((n) => n.toFixed(1)),
      ),
    );
}
const struck = analog(14);
const rotation = (t, plan, pitch = struck) =>
  ballRotation(pitch, arrival(pitch) + t, false, motion, plan);
const plan = { pickup: 0.61, release: 1, caught: 1.53 };
assert(rotation(0.64, plan).angleTo(rotation(0.91, plan)) < 1e-6);
assert(rotation(1.003, plan).angleTo(rotation(1.01, plan)) > 0.05);
assert(rotation(1.54, plan).angleTo(rotation(1.8, plan)) < 1e-6);
assert(
  rotation(0.64, plan).angleTo(rotation(1.4, { ...plan, solo: true })) < 1e-6,
);
const caught = pocketTime(p);
assert(
  rotation(caught - 0.002, undefined, p).angleTo(
    rotation(caught, undefined, p),
  ) > 0.05,
);
assert(
  rotation(caught, undefined, p).angleTo(rotation(0.5, undefined, p)) < 1e-6,
);
assert(rotation(caught, plan, p).angleTo(rotation(0.99, plan, p)) < 1e-6);
console.log(
  'Verified eight pitch types, controller loading, check, plane, speed and glove possession.',
);
for (const hz of [30, 60, 120, 240]) {
  const flick = newSwing(1);
  for (let frame = -hz; frame <= 0; frame++) {
    const time = frame / hz;
    recordStick(flick, time, [
      0,
      0,
      0,
      time < -0.25 ? 1 : time < -0.19 ? -1 : 0,
    ]);
  }
  assert(
    flick.crossed && !flick.aim.checked,
    'spring return canceled flick at ' + hz + 'Hz',
  );
  const early = first({
    family,
    ...swingInput(1, p, flick.aim, false, false, motion),
  });
  assert.equal(early.call, 'Swinging strike');
  assert.equal(swingVerdict(early.aim, false), 'Too early');
}
for (const team of teams) {
  for (const arm of team.arms) {
    assert.deepEqual(
      arm.pitches.map((p) => p.kind),
      types,
    );
    assert(arm.pitches.some((p) => p.native));
    assert(arm.pitches.every((p) => p.mph > 30 && p.spin > 0));
  }
}
