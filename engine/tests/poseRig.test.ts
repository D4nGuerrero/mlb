import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { applyRig, rigFrames } from '../../src/features/simulation/poseRig.ts';
import { batterPose } from '../../src/features/simulation/play3d.ts';
import { seager } from '../../src/features/simulation/batting.ts';
import { arrival } from '../../src/features/simulation/motion.ts';
import type { RigTracks } from '../../src/features/simulation/poseRig.ts';
import { armJoints, hipOf, kneeOf } from '../../src/features/simulation/athlete.ts';

const time = -0.09;
const pitch = { x: 0.03, z: 3.14, mph: 93, call: 'In play' } as Parameters<typeof batterPose>[0] &
  NonNullable<Parameters<typeof batterPose>[0]>;
const baseline = () => batterPose(pitch, arrival(pitch) + time, true, false, true, seager);
const near = (a: Vector3, b: Vector3) =>
  assert.ok(a.distanceTo(b) < 1e-6, 'expected matching positions');
const track = (name: string, xyz: [number, number, number]): RigTracks => ({
  [name]: [[time, ...xyz]],
});

test('empty and zero corrections preserve the exact procedural pose', () => {
  const s = baseline();
  assert.equal(applyRig(s, undefined, undefined, time), s);
  assert.equal(applyRig(s, track('head:rotate', [0, 0, 0]), undefined, time), s);
});
test('shoulder rotation propagates to elbow and wrist without changing segment lengths', () => {
  const s = baseline(),
    before = rigFrames(s).frames;
  const corrected = applyRig(s, track('rightShoulder:rotate', [30, 0, 0]), undefined, time);
  const after = rigFrames(corrected).frames;
  near(before.rightShoulder.position, after.rightShoulder.position);
  assert.ok(before.rightElbow.position.distanceTo(after.rightElbow.position) > 0.01);
  assert.ok(before.rightWrist.position.distanceTo(after.rightWrist.position) > 0.01);
  for (const [a, b] of [
    ['rightShoulder', 'rightElbow'],
    ['rightElbow', 'rightWrist'],
  ]) {
    assert.ok(
      Math.abs(
        before[a].position.distanceTo(before[b].position) -
          after[a].position.distanceTo(after[b].position),
      ) < 1e-6,
    );
  }
  near(before.leftWrist.position, after.leftWrist.position);
  near(armJoints(corrected.pose)[0].elbow, after.rightElbow.position);
});
test('forearm axial twist changes wrist orientation without translating its center', () => {
  const s = baseline(),
    before = rigFrames(s).frames;
  const after = rigFrames(
    applyRig(s, track('rightElbow:rotate', [0, 45, 0]), undefined, time),
  ).frames;
  near(before.rightWrist.position, after.rightWrist.position);
  assert.ok(before.rightWrist.rotation.angleTo(after.rightWrist.rotation) > 0.1);
});
test('pelvis rotation with foot lock holds the procedural ankle and overlay joints agree', () => {
  const s = baseline(),
    before = rigFrames(s).frames;
  const corrected = applyRig(s, track('pelvis:rotate', [0, 12, 0]), { rightFoot: true }, time);
  const after = rigFrames(corrected).frames;
  near(before.rightAnkle.position, after.rightAnkle.position);
  near(hipOf(corrected.pose, 0), after.rightHip.position);
  near(kneeOf(corrected.pose, 0, hipOf(corrected.pose, 0)), after.rightKnee.position);
});
test('bat translation moves locked hands with the handle', () => {
  const s = baseline(),
    before = rigFrames(s).frames;
  const corrected = applyRig(s, track('bat:move', [0.05, 0, 0]), { hands: true }, time);
  const delta = corrected.grip.clone().sub(s.grip);
  const after = rigFrames(corrected).frames;
  for (const side of ['right', 'left'])
    near(before[side + 'Wrist'].position.clone().add(delta), after[side + 'Wrist'].position);
});
test('saved corrections are consumed by batterPose for the reference batting side', () => {
  const s = baseline();
  const edited = batterPose(pitch, arrival(pitch) + time, true, false, true, {
    ...seager,
    rig: track('head:rotate', [0, 0, 20]),
  });
  assert.ok(edited.pose.rig);
  assert.ok(
    rigFrames(s).frames.head.rotation.angleTo(rigFrames(edited).frames.head.rotation) > 0.1,
  );
});

test('front knee swivel preserves foot, hip and bone lengths on both batting sides', () => {
  for (const left of [true, false]) {
    const t = 0.22,
      side = left ? 'right' : 'left';
    const pose = (angle: number) =>
      rigFrames(
        batterPose(pitch, arrival(pitch) + t, left, false, true, {
          ...seager,
          leadLeg: [[t, angle, 0, 0]],
        }),
      ).frames;
    const a = pose(0),
      b = pose(0.6);
    const knee = side + 'Knee';
    assert.ok(a[knee].position.distanceTo(b[knee].position) > 0.05);
    for (const name of [side + 'Hip', side + 'Ankle']) {
      near(a[name].position, b[name].position);
      assert.ok(
        Math.abs(
          a[knee].position.distanceTo(a[name].position) -
            b[knee].position.distanceTo(b[name].position),
        ) < 1e-6,
      );
    }
    near(a.bat.position, b.bat.position);
  }
});

test('pelvis rise mirrors across the plate and matches the rig sockets', () => {
  const p = { ...pitch, x: 0 };
  const pose = (left: boolean) => batterPose(p, arrival(p) + 0.28, left, false, true, seager);
  const a = pose(true),
    b = pose(false);
  for (const i of [0, 1]) {
    const hip = hipOf(a.pose, i);
    near(hip, rigFrames(a).frames[i ? 'leftHip' : 'rightHip'].position);
    near(hip.multiply(new Vector3(-1, 1, 1)), hipOf(b.pose, 1 - i));
  }
  assert.ok(hipOf(a.pose, 0).y > hipOf(a.pose, 1).y);
});
