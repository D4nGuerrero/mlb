// node --experimental-strip-types engine/tests/hitting.mjs
import assert from 'node:assert/strict';
import {
  batRadius,
  batProfile,
} from '../../src/features/simulation/batProfile.ts';
import { readFileSync } from 'node:fs';
import {
  assistance,
  difficulties,
  realSeconds,
  pitchSeconds,
} from '../../src/features/simulation/difficulty.ts';
import {
  advancePitch,
  cueTime,
  loadTime,
  swingClock,
  swingInput,
  directionalAim,
  aimAt,
  plateCamera,
  useAimCamera,
  project,
} from '../../src/features/simulation/hitting.ts';
import {
  newSwing,
  recordStick,
  sampleStick,
  swingVerdict,
} from '../../src/features/simulation/stick.ts';
import { ballRotation } from '../../src/features/simulation/ballSpin.ts';
import {
  atBat,
  feedbackBat,
  timingWindow,
} from '../../src/features/simulation/batGuide.ts';
import {
  baseballRadius,
  motionFor,
} from '../../src/features/simulation/pitching.ts';
import { box, plateWidth } from '../../src/features/simulation/homePlate.ts';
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
// Verify the actual shipped GLB against the PCI and physics cross sections.
const asset = readFileSync(
  new URL('../../public/simple-bat.glb', import.meta.url),
);
const bytes = asset.readUInt32LE(12);
const glb = JSON.parse(asset.toString('utf8', 20, 20 + bytes));
const positions =
  glb.accessors[glb.meshes[0].primitives[0].attributes.POSITION];
const lengthInches = (positions.max[1] - positions.min[1]) / 0.0254;
assert(Math.abs(lengthInches - 35.784) < 0.001);
const indices = glb.accessors[glb.meshes[0].primitives[0].indices];
assert.equal(indices.componentType, 5125);
assert.equal(glb.bufferViews[indices.bufferView].byteLength, indices.count * 4);
const start = 28 + bytes + glb.bufferViews[positions.bufferView].byteOffset;
for (const [y, r] of batProfile) {
  let measured = 0;
  for (let i = start; i < start + 12 * positions.count; i += 12) {
    if (Math.abs(asset.readFloatLE(i + 4) / 0.3048 - y) < 0.0001)
      measured = Math.max(
        measured,
        Math.hypot(asset.readFloatLE(i), asset.readFloatLE(i + 8)) / 0.3048,
      );
  }
  assert(Math.abs(measured - r) < 0.0001, 'bat profile at ' + y);
}
let offCenter = 0;
function checkMarker(p, batsLeft) {
  const h = p.impact;
  const card = feedbackBat(p, batsLeft);
  assert(card.ball.distanceTo(v(...h.point)) < 1e-8);
  assert(atBat(card, 2.47).distanceTo(v(...h.cap)) < 0.001);
  const along = card.ball.clone().sub(card.grip).dot(card.axis);
  assert(Math.abs(Math.max(0, Math.min(2.47, along)) - h.barrel) < 0.001);
  const r = 0.121 + batRadius(h.barrel);
  assert(Math.abs(card.ball.distanceTo(atBat(card, h.barrel)) - r) < 0.001);
  if (Math.abs(h.barrel - 2.05) > 0.18) offCenter++;
}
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
    checkMarker(hit, batsLeft);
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
      close(advancePitch(p, cue, loadTime + 0.01, rate), plate + 0.01 * rate);
      if (swings <= 6) {
        const window = timingWindow(p, batsLeft, left, motion, rate, bat.id);
        assert(
          window && window.early < h.time && window.late > 0,
          JSON.stringify(window),
        );
        assert(
          window.start < cue - plate && window.end > cue - plate,
          JSON.stringify(window),
        );
        assert(window.end < window.early);
      }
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
        plate + slowed.impact.time / rate,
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
    // Move the PCI along the bat so the same ball can meet the taper or cap.
    const { axis } = feedbackBat(hit, batsLeft);
    for (const d of [-0.36, 0.55]) {
      const aim = { x: p.x + axis.x * d, y: p.z + axis.y * d, offset: 0 };
      if (Math.abs(aim.x) > 1.43 || aim.y < 0.78 || aim.y > 4.28) continue;
      const alternate = go([
        swingInput(1, p, aim, left, batsLeft, motion, bat.id),
      ]);
      assert(!alternate.error, alternate.error);
      const q = alternate.events[0].pitch;
      if (q.impact) checkMarker(q, batsLeft);
    }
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
console.log({ swings, hits, errors, launches, offCenter, calls, coverage });
assert(offCenter > 20);
assert(swings > 50 && hits === swings && errors === 0 && launches > 40);
assert.equal(coverage.size, 4);
assert.deepEqual(calls, new Set(['Foul', 'In play', 'Swinging strike']));

// Resume an automatic game after a mixture of takes and user swings.
const settings = { teams: [18, 3], seed: 42, live_defense: true };
const resume = (inputs, steps) =>
  run({ mode: 'game', settings, inputs, steps });

// Directional samples one reachable target per pitch and stores that target
// in the usual swing. Even an on-time swing can miss.
{
  const base = { step: 1, family: 0, directional: true };
  const event = resume([base], 1).events[0];
  const pitch = event.pitch;
  const arm = teams[3].arms[event.pitcher];
  let contacts = 0;
  const targets = new Set();
  for (let seed = 1; seed <= 100; seed++) {
    const target = directionalAim(pitch, seed, 1);
    assert.deepEqual(target, directionalAim(pitch, seed, 1));
    assert.notDeepEqual(target, directionalAim(pitch, seed, 2));
    assert(
      Math.abs(target.x - pitch.x) <= 0.46 &&
        Math.abs(target.y - pitch.z) <= 0.4,
    );
    targets.add(JSON.stringify(target));
    const input = {
      ...base,
      ...swingInput(
        1,
        pitch,
        { ...target, rate: 0.3, offset: 0 },
        arm.hand === 'L',
        false,
        motionFor(arm.id),
        teams[18].bats[event.batter].id,
      ),
    };
    const q = resume([input], 1).events[0].pitch;
    assert(Math.hypot(q.aim.x - target.x, q.aim.y - target.y) < 1e-12);
    if (q.impact) contacts++;
    if (seed === 1) assert.deepEqual(resume([input], 5).events[0].pitch, q);
  }
  assert.equal(targets.size, 100);
  assert(contacts > 40 && contacts < 100);
  assert.deepEqual(directionalAim({ ...pitch, x: 3, z: 0 }, 42, 1), {
    x: 1.43,
    y: 0.78,
  });
  console.log('Directional on-time contacts across 100 aim seeds:', contacts);
}

// Replay the same pitch over a fixed grid of timing and vertical aim errors.
// This tests accessibility, not a player's expected batting average.
{
  const command = { step: 1, family: 0 };
  const baseline = resume([command], 1).events[0];
  const arm = teams[3].arms[baseline.pitcher];
  const hitter = teams[18].bats[baseline.batter];
  const motion = motionFor(arm.id);
  assert.deepEqual(
    resume([{ ...command, difficulty: 'Realistic' }], 1).events[0],
    baseline,
  );
  assert(resume([{ ...command, difficulty: 'invalid' }], 1).error);
  const mixed = [];
  for (const rate of [1, 0.3, 0.2]) {
    let previousHits = 0,
      previousFair = 0;
    for (const difficulty of difficulties) {
      const factor = assistance(difficulty);
      const { pitch } = resume([{ ...command, difficulty }], 1).events[0];
      const { difficulty: saved = 'Realistic', ...taken } = pitch;
      assert.equal(saved, difficulty);
      assert.deepEqual(taken, baseline.pitch);
      const close = (a, b) => assert(Math.abs(a - b) < 1e-8, a + ' != ' + b);
      close(batRadius(0.2, difficulty), batRadius(0.2));
      close(batRadius(2.05, difficulty), batRadius(2.05) * factor);
      const plate = arrival(pitch);
      const cue = cueTime(pitch, rate);
      close(advancePitch(pitch, cue, loadTime, rate), plate);
      close(
        advancePitch(pitch, plate - 0.04, (0.04 * factor) / rate, rate),
        plate,
      );
      const window = timingWindow(
        pitch,
        false,
        arm.hand === 'L',
        motion,
        rate,
        hitter.id,
      );
      assert(window.start < cue - plate && window.end > cue - plate);
      close(
        realSeconds(window.end, rate, difficulty) -
          realSeconds(window.start, rate, difficulty),
        0.02 * factor,
      );
      for (let ms = -420; ms <= 40; ms++) {
        const real = realSeconds(ms / 1000, rate, difficulty);
        close(pitchSeconds(real, rate, difficulty), ms / 1000);
      }
      for (const hz of [30, 60, 144]) {
        let time = release - 0.02;
        for (let i = 1; time < plate + 0.06; i++) {
          time = advancePitch(pitch, time, 1 / hz, rate);
          close(
            swingClock(pitch, time, rate) -
              swingClock(pitch, release - 0.02, rate),
            i / hz,
          );
        }
      }
      let contacts = 0,
        fair = 0;
      for (let dy = -6; dy <= 6; dy++) {
        for (let ms = -100; ms <= 100; ms += 10) {
          const aim = {
            x: pitch.x,
            y: pitch.z + dy * 0.06,
            rate,
            offset: ms / 1000,
          };
          const cmd = {
            ...command,
            ...swingInput(
              1,
              pitch,
              aim,
              arm.hand === 'L',
              false,
              motion,
              hitter.id,
            ),
          };
          const result = resume([cmd], 1);
          assert(!result.error, result.error);
          const q = result.events[0].pitch;
          const h = q.impact;
          if (!dy && !ms) {
            assert(h && h.bat_mph > 80 && h.bat_mph < 95);
            assert.deepEqual(resume([cmd], 1), result);
            if (rate === 0.3) mixed.push({ ...cmd, step: mixed.length + 1 });
            const time = plate + h.time;
            close(swingClock(q, time, rate) - plate, (h.time * factor) / rate);
            close(advancePitch(q, time, 0.1, rate), time + 0.1);
            if (factor > 1)
              assert(resume([{ ...cmd, difficulty: 'Realistic' }], 1).error);
          }
          if (!h) continue;
          contacts++;
          if (q.call === 'In play') fair++;
          if (h.barrel < 2.46) {
            const pose = feedbackBat(q, false);
            const radius = pose.ball.distanceTo(atBat(pose, h.barrel)) - 0.121;
            assert(
              Math.abs(radius - batRadius(h.barrel, difficulty)) < 0.001,
              JSON.stringify({
                difficulty,
                rate,
                dy,
                ms,
                radius,
                expected: batRadius(h.barrel, difficulty),
                h,
              }),
            );
          }
        }
      }
      assert(contacts > previousHits && fair > previousFair);
      previousHits = contacts;
      previousFair = fair;
      console.log(
        rate,
        difficulty,
        contacts,
        'contacts,',
        fair,
        'fair out of 273 swings',
      );
    }
  }
  const replayed = resume(mixed, 3);
  assert(!replayed.error && replayed.events.length === 3);
  assert.deepEqual(
    replayed.events.map((e) => e.pitch.difficulty ?? 'Realistic'),
    difficulties,
  );
  assert.deepEqual(resume(mixed, 12).events.slice(0, 3), replayed.events);
}

// Camera landmarks in the 1024 x 576 batting reference. Use the physical
// plate and box dimensions so a change in field geometry is visible here.
{
  const scale = 576 / 810;
  const wide = plateCamera('Wide', false);
  useAimCamera(wide);
  for (const [point, row] of [
    [v(0, 0.03, 0), 495],
    [v(0, 0.03, plateWidth), 522],
    [v(0, 0.025, box.front), 462],
    [v(0, 0.847, -60.5), 321],
  ]) {
    assert(
      Math.abs(project(point).y * scale - row) < 3,
      'Wide landmark at row ' + row,
    );
  }
  const width = (point, radius) =>
    scale *
    (project(point.clone().add(v(radius, 0, 0))).x -
      project(point.clone().sub(v(radius, 0, 0))).x);
  assert(Math.abs(width(v(0, 0.03, 0), plateWidth / 2) - 92) < 2);
  const command = { step: 1, family: 0 };
  const event = resume([command], 1).events[0];
  assert.deepEqual(
    resume([{ ...command, pitchRate: 0.2 }], 1).events[0],
    event,
  );
  const pitcher = teams[settings.teams[1]].arms[event.pitcher];
  const pointAt = (u) =>
    pitchPoint(event.pitch, pitcher.hand === 'L', u, motionFor(pitcher.id));
  const diameters = [0, 0.5, 0.75, 0.9, 1].map((u) =>
    width(pointAt(u), baseballRadius),
  );
  assert(diameters[0] > 2.5 && diameters[0] < 3.5);
  assert(diameters.at(-1) > 15 && diameters.at(-1) < 17);
  assert(diameters.slice(1).every((d, i) => d > diameters[i]));
  const drop = () =>
    project(pointAt(1)).y -
    project(pointAt(1 - 0.025 / flightTime(event.pitch))).y;
  const wideDrop = drop();
  useAimCamera(plateCamera('Classic', false));
  assert(wideDrop > 0 && wideDrop < drop() / 3);
  for (const name of ['Wide', 'Zone', 'Offset', 'Classic']) {
    for (const left of [false, true]) {
      useAimCamera(plateCamera(name, left));
      for (const x of [-0.85, 0, 0.85]) {
        for (const y of [1.5, 2.5, 3.5]) {
          const s = project(v(x, y, 0));
          const aim = aimAt(s.x / 1440, s.y / 810);
          assert(Math.hypot(aim.x - x, aim.y - y) < 1e-8, name + ' aim');
        }
      }
    }
  }
  useAimCamera(plateCamera('Offset', false));
  const rightX = project(v(0, 2.5, 0)).x;
  useAimCamera(plateCamera('Offset', true));
  assert(
    rightX > 720 && Math.abs(project(v(0, 2.5, 0)).x + rightX - 1440) < 1e-8,
  );
  useAimCamera(wide);
  console.log(
    'Verified Wide landmarks, ball perspective, mirrored Offset and plate aiming.',
  );
}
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
function analog(speed, rate = 1, tilt = 0, difficulty = 'Realistic') {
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
  const cmd = {
    family,
    ...swingInput(1, { ...p, difficulty }, s.aim, false, false, motion),
  };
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
for (const level of ['Easy', 'Arcade']) {
  const slow = analog(6, 0.3, 0, level);
  const fast = analog(14, 0.3, 0, level);
  assert.equal(fast.difficulty, level);
  assert(fast.impact.bat_mph > slow.impact.bat_mph + 10);
  assert(fast.impact.ev > slow.impact.ev);
  assert(!analog(0, 0.3, 0, level).impact);
}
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
