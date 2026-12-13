import assert from 'node:assert/strict';
import { armJoints, armLength, headCenter } from '../../src/features/simulation/athlete.ts';
import { fieldingGlove, fitGlove, gripBat } from '../../src/features/simulation/glove.ts';
import { models, v } from '../../src/features/simulation/diamond3d.ts';
import { delivery, motionTime } from '../../src/features/simulation/pitching.ts';
import { batterPose, pocketTarget, receive } from '../../src/features/simulation/play3d.ts';
import { box, plateWidth } from '../../src/features/simulation/homePlate.ts';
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
assert.equal(box.width, 4);
assert.equal(box.back - box.front, 6);
assert(Math.abs(box.inside - plateWidth / 2 - 0.5) < 1e-8);
assert(pocketTime({ mph: 75 }) > pocketTime({ mph: 99 }));
for (const batsLeft of [false, true]) {
  const ump = receive(null, 0, batsLeft, true, false);
  assert.equal(Math.sign(headCenter(ump).x), batsLeft ? 1 : -1);
  for (const southpaw of [false, true]) {
    for (const x of [-2.4, -0.7, 0, 0.7, 1.4, 2.4]) {
      for (const z of [0.35, 1.5, 2.5, 3.5, 4.8]) {
        const pitch = { x, z, mph: 94, dx: -0.7, dz: 1.33, call: 'Swinging strike' };
        const pocket = pocketTarget(pitch, southpaw);
        const time = arrival(pitch) + pocketTime(pitch);
        const receiver = receive(pitch, time, batsLeft, false, false, pocket);
        assert(pocket.z > box.back + 0.75 && pocket.z < box.back + 1.25);
        assert(receiver.hands[1].distanceTo(pocket) < 1e-8);
        assert(Math.abs(receiver.hip.distanceTo(receiver.shoulders) - 1.68) < 1e-8);
        assert(headCenter(ump).z > headCenter(receiver).z + 1.8);
        assert(receiver.feet.every((foot) => foot.z > box.back + 2));
        for (const joint of armJoints(receiver))
          assert(joint.shoulder.distanceTo(joint.hand) < 2 * armLength);
      }
    }
  }
}
for (const z of [0.18, 0.56, 0.8, 1.2, 1.5, 2.36, 4.7]) {
  const p = { mph: 94, z, x: 0.12, call: 'Called strike' };
  const catchAt = (dt, missed = false) => receive(p, arrival(p) + dt, false, false, missed);
  assert(catchAt(pocketTime(p)).gloveClose < 1e-8);
  assert.equal(catchAt(0.12).gloveClose, 1);
  assert.equal(catchAt(0.12, true).gloveClose, 0);
  for (const dt of [-0.06, pocketTime(p), 0.056, 0.12]) checkClearance(catchAt(dt), catcher);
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
