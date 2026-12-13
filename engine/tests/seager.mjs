// node --experimental-strip-types engine/tests/seager.mjs
import assert from 'node:assert/strict';
import {
  angles,
  cameraFor,
  fps,
  landmarks,
  pixels,
  referenceSwing,
  joints,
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
const stance = at(-0.85),
  loaded = at(-0.402),
  plant = at(-0.116);
assert(stance.feet[1].z > box.back - 0.42 && stance.feet[1].z < box.back);
assert(loaded.feet[0].y > 0.8);
assert(at(-0.555).feet[0].z - plant.feet[0].z > 2);
assert(loaded.feet[1].distanceTo(stance.feet[1]) < 1e-6);
assert(plant.feet[0].distanceTo(at(0.09).feet[0]) < 1e-6);
assert(at(0.09).feet[1].y > 0.53);
assert(Math.abs(plant.pelvisYaw) > Math.abs(plant.yaw) + 0.35);
assert(stance.hip.y - plant.hip.y > 0.5, 'lost the drop into the stride');
assert(headCenter(stance).y - headCenter(plant).y > 0.42);
const finish = at(0.317);
assert(Math.abs(finish.yaw) > 4.55 && Math.abs(finish.pelvisYaw) > 3.6);
assert(finish.shoePitch[0] < -0.2 && finish.shoePitch[1] > 1);
assert(finish.feet[0].x - finish.feet[1].x > 0.75);
assert(finish.shoulders.x < finish.hip.x - 0.7 && finish.shoulders.z > finish.hip.z + 0.5);
let previous;
for (let ms = -850; ms < 490; ms += 2) {
  const t = ms / 1000,
    pose = at(t);
  const limbs = joints(pose);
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
const arms = joints(at((1378 - closeup.hit) / (fps * closeup.rate)));
function near(camera, pt, tx, ty, limit) {
  const [x, y] = pixels(camera, pt);
  assert(Math.hypot(x - tx, y - ty) < limit, `projection (${x}, ${y}) missed (${tx}, ${ty})`);
}
near(cameraFor(closeup), arms[0][1], 682, 114, 24);
near(cameraFor(closeup), arms[1][1], 693, 330, 32);
near(cameraFor(closeup), arms[1][4], 751, 690, 35);
near(cameraFor(center), arms[0][1], 415, 200, 31);
const mask = cameraFor(angles.find((a) => a.name === 'Umpire'));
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
    const { pose, grip, axis } = referenceSwing((frame - angle.hit) / (fps * angle.rate));
    const points =
      angle.points === 'body'
        ? [...pose.feet, headCenter(pose)]
        : [grip, grip.clone().addScaledVector(axis, 2.47)];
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
  const body = angle.points === 'body';
  assert(rms / scale < (body ? 0.17 : 0.26) && max / scale < (body ? 0.32 : 0.56), angle.name);
}
