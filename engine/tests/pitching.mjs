import assert from 'node:assert/strict';
import { v } from '../../src/features/simulation/diamond3d.ts';
import { armJoints, headCenter } from '../../src/features/simulation/athlete.ts';
import {
  motionLibrary,
  motionFor,
  motionTime,
  delivery,
  referenceView,
  pitchRotation,
  pitcherPose,
  releasePoint,
} from '../../src/features/simulation/pitching.ts';
import { release, mound } from '../../src/features/simulation/motion.ts';

// Additional manually marked frames excluded from the fit. Head, back ankle,
// lead ankle, throwing hand and glove at 480 x 270. Skip hidden landmarks.
const checks = [
  [49, [220, 39], [213, 236], [216, 214], null, [203, 92]],
  [101, [221, 38], [210, 235], [203, 153], null, [203, 83]],
  [149, [217, 38], [204, 233], [206, 171], null, [197, 88]],
  [218, [211, 62], [185, 227], [217, 228], [155, 145], [233, 150]],
  [277, [216, 83], [167, 222], [285, 229], [132, 102], [279, 119]],
  [317, [231, 84], [152, 218], [308, 234], [182, 75], [283, 124]],
  [365, [274, 90], [164, 207], [291, 236], [205, 71], [282, 146]],
  [373, [281, 94], [167, 206], [287, 235], [239, 65], [278, 146]],
  [381, [287, 98], [169, 209], [283, 235], [300, 98], [276, 146]],
  [397, [295, 102], [174, 204], [270, 234], [334, 166], [270, 143]],
  [436, [304, 85], [144, 109], [246, 230], null, null],
  [467, [296, 72], [174, 123], [236, 230], [272, 159], null, null],
];
const profile = motionLibrary['nathan-eovaldi'];
assert.equal(motionFor(), profile);
assert.equal(motionTime(profile.releaseFrame), release);
const errors = [];
for (const [frame, ...marks] of checks) {
  assert(!profile.keys.some((k) => k[0] === frame));
  const time = motionTime(frame, profile);
  const p = delivery(time, false, profile);
  const { eye, center, scale } = referenceView(time, false, profile);
  const right = v(0, 1, 0).cross(eye).normalize(),
    up = eye.clone().cross(right);
  const joints = [headCenter(p), ...p.feet, ...p.hands];
  for (const [i, mark] of marks.entries()) {
    if (!mark) continue;
    const q = joints[i].clone().sub(center);
    const x = 240 + scale * q.dot(right),
      y = 135 - scale * q.dot(up);
    const error = Math.hypot(x - mark[0], y - mark[1]);
    errors.push(error);
    assert(error < 13, 'projection drift at frame ' + frame + ', joint ' + i + ': ' + error);
  }
}
const rms = Math.sqrt(errors.reduce((sum, n) => sum + n * n, 0) / errors.length);
console.log(
  'Eovaldi projection at 480 × 270, ' +
    checks.length +
    ' held-out frames, ' +
    errors.length +
    ' visible marks. RMS ' +
    rms.toFixed(2) +
    ' px, max ' +
    Math.max(...errors).toFixed(2) +
    ' px.',
);
assert(rms < 5);

let previous;
const lead = delivery(motionTime(profile.plantFrame), false).feet[1];
for (let frame = 0; frame <= 660; frame += 0.25) {
  const t = motionTime(frame);
  const p = delivery(t, false),
    reflected = delivery(t, true);
  assert(Math.abs(p.hip.distanceTo(p.shoulders) - profile.spine) < 1e-7);
  const points = [p.hip, p.shoulders, ...p.elbows, ...p.hands, ...p.knees, ...p.feet];
  for (const [i, q] of points.entries()) {
    assert(q.toArray().every(Number.isFinite));
    if (previous) assert(q.distanceTo(previous[i]) < 0.085, 'discontinuity at frame ' + frame);
  }
  previous = points;
  for (const [i, { shoulder, elbow, hand }] of armJoints(p).entries()) {
    assert(Math.abs(shoulder.distanceTo(elbow) - profile.arm) < 1e-7);
    assert(Math.abs(hand.distanceTo(elbow) - profile.arm) < 1e-7);
    const d = i === 0 ? -1 : 1;
    const socket = p.hip
      .clone()
      .add(v(d * 0.294 * Math.cos(p.pelvisYaw), -0.119, -d * 0.294 * Math.sin(p.pelvisYaw)));
    assert(Math.abs(socket.distanceTo(p.knees[i]) - profile.leg) < 1e-7);
    assert(Math.abs(p.feet[i].distanceTo(p.knees[i]) - profile.leg) < 1e-7);
    for (const key of ['hands', 'elbows', 'knees', 'feet']) {
      assert(
        p[key][i]
          .clone()
          .multiply(v(-1, 1, 1))
          .distanceTo(reflected[key][1 - i]) < 1e-7,
      );
    }
  }
  if (frame <= 270) assert(p.feet[0].distanceTo(v(0, 0.245, 0)) < 1e-6);
  if (frame >= profile.plantFrame) assert(p.feet[1].distanceTo(lead) < 0.006);
  if (frame <= 180) assert(p.hands[0].distanceTo(p.hands[1]) < 0.3);
}
for (const left of [false, true]) {
  const hand = pitcherPose(release, left).hand;
  assert.deepEqual(releasePoint(left), [mound[0] + hand[0], mound[1] + hand[1]]);
}
for (const left of [false, true]) {
  for (const frame of [0, 203, 332, 364, 375]) {
    const time = motionTime(frame);
    const wrist = delivery(time, left).pitchGrip.rotation;
    assert(wrist.angleTo(pitchRotation(time, 3100, left)) < 1e-6);
    assert(wrist.angleTo(pitchRotation(time, 0, left)) < 1e-6);
  }
  assert(
    Math.abs(
      pitchRotation(release, 1800, left).angleTo(pitchRotation(release + 1 / 120, 1800, left)) -
        Math.PI / 2,
    ) < 1e-6,
  );
  for (const [frame, min, max] of [
    [332, 99, 125],
    [364, 78, 103],
    [375, 4, 26],
  ]) {
    const { shoulder, elbow, hand } = armJoints(delivery(motionTime(frame), left))[left ? 1 : 0];
    const angle = (elbow.clone().sub(shoulder).angleTo(hand.clone().sub(elbow)) * 180) / Math.PI;
    assert(angle >= min && angle <= max, frame + ' ' + angle);
  }
}
