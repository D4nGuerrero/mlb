import assert from 'node:assert/strict';
import { armJoints } from '../../src/features/simulation/athlete.ts';
import { fieldingGlove, fitGlove, gripBat } from '../../src/features/simulation/glove.ts';
import { models, v } from '../../src/features/simulation/diamond3d.ts';
import { delivery, motionTime } from '../../src/features/simulation/pitching.ts';
import { batterPose, receive } from '../../src/features/simulation/play3d.ts';
import { arrival, pocketTime } from '../../src/features/simulation/motion.ts';
import { Group } from 'three';

const m = models();
const pitcher = fieldingGlove(m, 'pitcher');
const mirrored = fieldingGlove(m, 'pitcher', true);
const catcher = fieldingGlove(m, 'catcher');
const infielder = fieldingGlove(m, 'infielder');
assert.equal(pitcher.geometry, mirrored.geometry);
assert.notEqual(pitcher.morphTargetInfluences, mirrored.morphTargetInfluences);
for (const glove of [pitcher, catcher, infielder, fieldingGlove(m, 'outfield')]) {
  const geo = glove.geometry;
  for (const attr of [
    ...Object.values(geo.attributes),
    ...Object.values(geo.morphAttributes).flat(),
  ]) {
    assert(attr.array.every(Number.isFinite));
  }
  geo.computeBoundingBox();
  const size = geo.boundingBox.getSize(v());
  assert(size.y > 0.8 && size.y < 1.1);
  assert(size.x > 0.75 && size.x < 1);
  if (geo.morphAttributes.position) {
    const folded = geo.morphAttributes.position[0];
    const width = Math.max(
      ...Array.from({ length: folded.count }, (_, i) => Math.abs(folded.getX(i))),
    );
    assert(width < size.x * 0.42, 'mitt does not close around the ball');
  }
}

const reflection = v(-1, 1, 1);
let last;
for (let frame = 0; frame <= 665; frame++) {
  const t = motionTime(frame);
  const p = delivery(t, false);
  const q = delivery(t, true);
  const wrist = fitGlove(pitcher, p, p.elbows[1], p.hands[1]);
  const reverse = fitGlove(mirrored, q, q.elbows[0], q.hands[0]);
  assert(wrist.clone().multiply(reflection).distanceTo(reverse) < 1e-7);
  assert(wrist.distanceTo(p.elbows[1]) < p.hands[1].distanceTo(p.elbows[1]));
  assert.equal(pitcher.position.distanceTo(p.hands[1]), 0);
  assert.equal(mirrored.position.distanceTo(q.hands[0]), 0);
  const thumb = v(-0.34, 0.16, 0);
  const a = pitcher.localToWorld(thumb.clone()),
    b = mirrored.localToWorld(thumb.clone());
  assert(a.multiply(reflection).distanceTo(b) < 1e-7);
  if (last) assert(last.angleTo(pitcher.quaternion) < 0.13, 'wrist flip at frame ' + frame);
  last = pitcher.quaternion.clone();
  if (frame === 112 || frame === 375) assert(pitcher.morphTargetInfluences[0] > 0.7);
  if (frame === 270) assert(pitcher.morphTargetInfluences[0] < 0.3);
}

export function checkClearance(p, glove = infielder) {
  const { hand, elbow } = armJoints(p)[1];
  fitGlove(glove, p, elbow, hand);
  const point = v();
  for (let i = 0; i < glove.geometry.attributes.position.count; i++) {
    glove.getVertexPosition(i, point).applyQuaternion(glove.quaternion).add(hand);
    assert(point.y >= 0, 'glove under the field by ' + -point.y + ' ft');
  }
}
for (const z of [0.18, 0.56, 0.8, 1.2, 1.5, 2.36, 4.7]) {
  const p = { mph: 94, z, x: 0.12, call: 'Called strike' };
  const catchAt = (dt, missed = false) => receive(p, arrival(p) + dt, false, false, missed);
  assert(catchAt(pocketTime).gloveClose < 1e-8);
  assert.equal(catchAt(0.12).gloveClose, 1);
  assert.equal(catchAt(0.12, true).gloveClose, 0);
  for (const dt of [-0.06, 0.018, 0.056, 0.12]) checkClearance(catchAt(dt), catcher);
  for (const call of ['Hit by pitch', 'Foul'])
    assert.equal(receive({ ...p, call }, arrival(p) + 0.13, false, false, false).gloveClose, 0);
  for (const left of [false, true]) {
    const { pose, axis } = batterPose({ ...p, call: 'In play' }, arrival(p), left, false);
    for (const { elbow, hand } of armJoints(pose)) {
      const grip = new Group();
      grip.position.copy(hand);
      gripBat(grip, elbow, pose.gripAxis);
      assert(v(0, 1, 0).applyQuaternion(grip.quaternion).distanceTo(axis) < 1e-7);
    }
  }
}
console.log('Verified mirrored gloves, wrist motion, batting grips and catcher clearance.');
