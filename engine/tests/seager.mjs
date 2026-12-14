// node --experimental-strip-types engine/tests/seager.mjs
import assert from 'node:assert/strict';
import { Euler } from 'three';
import { modelPoints } from './swingLandmarks.mjs';
import {
  angles,
  cameraFor,
  fps,
  landmarkIds,
  landmarks,
  pixels,
  pointAtDepth,
  referenceSwing,
  joints,
  trackCamera,
  trackMask,
} from './seagerReference.mjs';
import { headCenter } from '../../src/features/simulation/athlete.ts';
import { battingLibrary, battingMotionFor } from '../../src/features/simulation/batting.ts';
import { box } from '../../src/features/simulation/homePlate.ts';
import { v } from '../../src/features/simulation/diamond3d.ts';

const motion = battingMotionFor(608369);
assert.equal(motion, battingLibrary['corey-seager']);
assert.equal(motion.height, 76 / 12);
const at = (t) => referenceSwing(t).pose;
// A tighter independent fit to the two broadcast cuts made the hands bob
// four inches in 20 ms. Guard against fitting a camera error into the grip.
const heights = Array.from({ length: 41 }, (_, i) => referenceSwing((i - 80) / 1000).grip.y);
assert(Math.max(...heights) - Math.min(...heights) < 0.13, 'grip jumps before launch');
const stance = at(-0.85),
  loaded = at(-0.402),
  plant = at(-0.116);
assert(stance.feet[1].z > box.back - 0.42 && stance.feet[1].z < box.back);
assert(loaded.feet[0].y > 0.8);
assert(at(-0.555).feet[0].z - plant.feet[0].z > 2);
assert(loaded.feet[1].distanceTo(stance.feet[1]) < 1e-6);
assert(plant.feet[0].distanceTo(at(0).feet[0]) < 1e-6);
// After contact the ankle travels around a planted outside heel.
const shoe = (p) => new Euler(p.shoePitch[0], p.shoes[0], p.shoeRoll[0], 'YXZ');
const pivot = (p) => v(-0.04, -0.153, -0.115).applyEuler(shoe(p)).add(p.feet[0]).setY(0);
const live = cameraFor(angles.find((a) => a.name === 'Live pitch'));
for (const frame of [110, 115, 122, 132]) {
  const pose = at((frame - 103) / fps);
  const toe = v(0, -0.153, 0.61).applyEuler(shoe(pose)).add(pose.feet[0]);
  const heel = v(0, -0.153, -0.29).applyEuler(shoe(pose)).add(pose.feet[0]);
  near(live, toe, 466, 445, 10);
  near(live, heel, 492, 454, 8);
  near(live, joints(pose)[0][4], 483, 378, 10);
  if (frame > 117) near(live, joints(pose)[1][4], 536, 407, 12);
  assert(joints(pose)[0][3].y > joints(pose)[1][3].y + 0.1, 'front hip should be elevated');
  assert(pixels(live, heel)[0] - pixels(live, toe)[0] > 22, 'front toe should open in the finish');
}
assert(at(0.09).feet[1].y > 0.53);
assert(Math.abs(plant.pelvisYaw) > Math.abs(plant.yaw) + 0.35);
assert(stance.hip.y - plant.hip.y > 0.5, 'lost the drop into the stride');
assert(headCenter(stance).y - headCenter(plant).y > 0.42);
const finish = at(0.317);
assert(Math.abs(finish.yaw) > 4.55 && Math.abs(finish.pelvisYaw) > 3.6);
assert(finish.shoePitch[0] < -0.2);
assert(finish.feet[0].x - finish.feet[1].x > 0.75);
assert(finish.shoulders.x < finish.hip.x - 0.7 && finish.shoulders.z > finish.hip.z + 0.5);
let previous;
for (let ms = -850; ms < 490; ms += 2) {
  const t = ms / 1000,
    pose = at(t);
  const limbs = joints(pose);
  if (ms >= 0) assert(pivot(plant).distanceTo(pivot(pose)) < 1e-6, 'front heel slid at ' + ms);
  for (const i of [0, 1]) {
    const [, , , hip, knee, ankle] = limbs[i];
    const reach = hip.distanceTo(ankle) / (2 * pose.legLength);
    assert(reach < 1);
    if (i === 1 && ms >= -150 && ms <= 90) {
      assert(2 * Math.acos(reach) > Math.PI / 6, 'rear knee locked at ' + ms);
      assert(ankle.z - knee.z > 0.95, 'rear knee stopped driving at ' + ms);
    }
    if (previous) assert(knee.distanceTo(previous[i][4]) < 0.055, 'knee popped at ' + ms);
  }
  previous = limbs;
}
// Check one shared pose against the close-up and center field, including
// the lead elbow which is foreshortened in the side shot.
const closeup = angles.find((a) => a.name === 'Side close-up');
const center = angles.find((a) => a.name === 'Center field');
const centerCam = cameraFor(center);
const centerPoints = (frame) =>
  modelPoints(referenceSwing((frame - center.hit) / (fps * center.rate)));
// The knee goes inside the cleat early, then holds roughly the same
// separation as at 565. Measure against the toe to cancel the broadcast pan.
function kneeInset(frame) {
  trackCamera(centerCam, center, frame);
  const { rearKnee, rearToe } = centerPoints(frame);
  return pixels(centerCam, rearToe)[0] - pixels(centerCam, rearKnee)[0];
}
const inset = kneeInset(565);
assert(inset > 35 && inset < 50, 'center-field finish lost its inward bend');
for (let frame = 509; frame <= 560; frame++) {
  const gap = kneeInset(frame);
  assert(gap > 22 && (frame < 517 || Math.abs(gap - inset) < 7), 'rear knee at ' + frame);
}
// The back foot stays on its toe while the camera keeps moving.
const settled = centerPoints(560);
assert(settled.rearHeel.y - settled.rearToe.y > 0.55 && settled.rearToe.y < 0.07);
for (let frame = 561; frame <= center.end; frame++) {
  const p = centerPoints(frame);
  for (const id of ['rearToe', 'rearHeel', 'rearAnkle']) {
    assert(p[id].distanceTo(settled[id]) < 1e-6, id + ' moved at ' + frame);
  }
}
trackCamera(centerCam, center, 560);
const startX = pixels(centerCam, settled.rearToe)[0];
trackCamera(centerCam, center, center.end);
assert(Math.abs(pixels(centerCam, settled.rearToe)[0] - startX - 31.4) < 1, 'center-field pan');
const arms = joints(at((1378 - closeup.hit) / (fps * closeup.rate)));
function near(camera, pt, tx, ty, limit) {
  const [x, y] = pixels(camera, pt);
  assert(Math.hypot(x - tx, y - ty) < limit, `projection (${x}, ${y}) missed (${tx}, ${ty})`);
}
near(cameraFor(closeup), arms[0][1], 682, 114, 24);
near(cameraFor(closeup), arms[1][1], 693, 330, 32);
near(cameraFor(closeup), arms[1][4], 751, 690, 35);
near(cameraFor(center), arms[0][1], 415, 200, 31);
// At live 109 the knee is inside the toe. The mask sees that same
// movement from behind, so the apparent lateral displacement reverses.
const insideKnee = joints(at(6 / fps))[1][4];
near(cameraFor(center), insideKnee, 425, 595, 18);
const mask = cameraFor(angles.find((a) => a.name === 'Umpire'));
near(mask, joints(at(0))[1][4], 862, 577, 27);
trackMask(mask, 1150);
near(mask, insideKnee, 885, 594, 20);
for (const angle of angles) {
  const cam = cameraFor(angle);
  const knee = joints(at(0))[1][4];
  const [x, y] = pixels(cam, knee);
  const moved = pointAtDepth(cam, knee, x - 22, y + 15);
  near(cam, moved, x - 22, y + 15, 0.02);
  assert(Math.abs(moved.project(cam).z - knee.clone().project(cam).z) < 1e-7);
}
for (const [n, ax, ay, bx, by] of [
  [1083, 680, 548, 1000, 526],
  [1132, 680, 533, 1009, 509],
  [1160, 660, 559, 990, 535],
]) {
  trackMask(mask, n);
  near(mask, v(box.inside, 0, box.front), ax, ay, 21);
  near(mask, v(box.inside + box.width, 0, box.front), bx, by, 21);
}
for (const angle of angles.filter((a) => a.points)) {
  const cam = cameraFor(angle);
  const errors = [];
  for (const [frame, ...targets] of landmarks(angle)) {
    trackCamera(cam, angle, frame);
    const model = modelPoints(referenceSwing((frame - angle.hit) / (fps * angle.rate)));
    const points = landmarkIds[angle.points].map((id) => model[id]);
    if (angle.points === 'rearLeg' && frame >= 110) {
      const [knee, heel, toe] = points.map((point) => pixels(cam, point)[0]);
      assert(toe - heel > 7 && heel - knee > 7, 'rear shin or cleat turned edge-on at ' + frame);
    }
    points.forEach((p, i) => {
      if (!targets[i]) return;
      const [x, y] = pixels(cam, p);
      errors.push(Math.hypot(x - targets[i][0], y - targets[i][1]));
    });
  }
  const rms = Math.sqrt(errors.reduce((n, e) => n + e * e, 0) / errors.length);
  const max = Math.max(...errors);
  console.log(
    `Seager · ${angle.name} at 1280 × 720, ${errors.length} ${angle.points} marks. RMS ${rms.toFixed(2)} px, max ${max.toFixed(2)} px.`,
  );
  // The two close-ups have different magnifications. Limit their errors
  // in feet at the plate to avoid treating pixels as equal across cameras.
  const scale = angle.fit[2];
  const [rmsLimit, maxLimit] = {
    body: [0.17, 0.32],
    bat: [0.26, 0.56],
    rearLeg: [0.085, 0.16],
  }[angle.points];
  assert(rms / scale < rmsLimit && max / scale < maxLimit, angle.name);
}
