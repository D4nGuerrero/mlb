import { v, type V } from './diamond3d.ts';
import { armLength, hipOf, shouldersOf, type Pose } from './athlete.ts';
import { arrival, clamp, ease, mix } from './motion.ts';
import { batterPose } from './play3d.ts';
import { battingMotionFor } from './batting.ts';
import type { Pitch } from './types';

export const firstBase = v(90 / Math.SQRT2, 0, -90 / Math.SQRT2);
const sprintStride = 0.47;
const bagPlant = 8.5 * sprintStride;
const swingRelease = 0.275;
// Touchdown at the start of the support phase, before the hips cross the bag.
export const firstTouch = swingRelease + bagPlant - 0.13 * sprintStride;
const turnTo = (a: number, b: number, u: number) =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u;

function dropBat(grip: V, axis: V, dt: number, left: boolean) {
  // Release from the last two-handed pose. Spin about the barrel-heavy balance
  // point while it falls, then lose energy at the first bounce.
  const center = grip.clone().addScaledVector(axis, 1.51);
  const ground = 0.135;
  const fall = Math.sqrt((center.y - ground) / 16.087);
  const bounce = Math.max(0, dt - fall);
  center.x += (left ? 1 : -1) * 1.4 * Math.min(dt, fall + 0.14);
  center.z += Math.min(dt, fall + 0.14) * 0.75;
  center.y =
    Math.max(ground, center.y - 16.087 * dt * dt) +
    Math.max(0, 2.3 * bounce - 16.087 * bounce * bounce);
  const angle = Math.atan2(axis.x, axis.z) + (left ? 1 : -1) * 3.5 * Math.min(dt, fall + 0.14);
  const pitch =
    Math.asin(axis.y) * (1 - ease(0, fall, dt)) - 0.67 * Math.sin(Math.PI * clamp(dt / fall));
  axis.set(Math.sin(angle) * Math.cos(pitch), Math.sin(pitch), Math.cos(angle) * Math.cos(pitch));
  center.y = Math.max(center.y, ground - axis.y * 0.96, 0.11 + axis.y * 1.91);
  grip.copy(center).addScaledVector(axis, -1.51);
}

function run(p: Pose, dt: number, left: boolean, trot: boolean) {
  // The editor's fitted joints are in swing space. Keep its endpoints as
  // the starting pose, then let running IK take over as the hitter pushes off.
  if (p.rig) {
    p.rig = undefined;
    p.fitted = false;
  }
  const origin = p.hip.clone().setY(0);
  const forward = firstBase.clone().sub(origin).normalize();
  const across = v(forward.z, 0, -forward.x);
  const angle = Math.atan2(forward.x, forward.z);
  const ramp = trot ? 1.6 : 1.36;
  const speed = trot ? 15 : origin.distanceTo(firstBase) / (bagPlant - ramp / 2);
  const distance = (s: number) =>
    speed * (s < ramp ? Math.max(0, s) ** 2 / (2 * ramp) : s - ramp / 2);
  const stride = trot ? 0.59 : sprintStride;
  const cycle = dt / stride + (left ? 0.5 : 0);
  const phase = cycle * 2 * Math.PI;
  const push = ease(0, 0.38, dt);
  const pivot = ease(0, 0.34, dt);
  const lean = (trot ? 0.23 : 0.44) + 0.39 * (1 - ease(0.26, 1.3, dt));
  const hip = origin.clone().addScaledVector(forward, distance(dt));
  hip.y = 2.71 - 0.13 * Math.cos(phase * 2) - 0.15 * (1 - ease(0, 0.6, dt));
  const spine = forward
    .clone()
    .multiplyScalar(lean)
    .setY(Math.sqrt(1.74 ** 2 - lean ** 2));
  p.hip.lerp(hip, push);
  p.shoulders.lerp(hip.clone().add(spine), push);
  p.pelvisYaw = turnTo(p.pelvisYaw ?? p.yaw, angle - 0.13 * Math.sin(phase), pivot);
  p.pelvisRoll = (p.pelvisRoll ?? 0) * (1 - pivot);
  p.pelvisPitch = (p.pelvisPitch ?? 0) * (1 - pivot);
  p.yaw = turnTo(p.yaw, angle + 0.22 * Math.sin(phase), pivot);
  p.look = turnTo(p.look, angle, ease(0.06, 0.58, dt));
  p.tilt = mix(p.tilt, 0.04, push);
  const sockets = shouldersOf(p);
  for (let i = 0; i < 2; i++) {
    const d = i === 0 ? -1 : 1;
    // Plant each foot at a fixed world coordinate until toe-off. The swing
    // phase carries it to the next contact while the hips accelerate.
    const u = (cycle + i * 0.5 + 0.13) % 1;
    const plant = dt + (0.13 - u) * stride;
    const swing = clamp((u - 0.26) / 0.74);
    const lift = Math.sin(Math.PI * swing);
    const reach = mix(distance(plant), distance(plant + stride), ease(0, 1, swing));
    const foot = origin
      .clone()
      .addScaledVector(across, d * 0.33)
      .addScaledVector(forward, reach - 0.52 * lift)
      .setY(0.21 + lift * (1.13 + 0.38 * Math.cos(swing * Math.PI)));
    if (!trot) {
      // Step on the outside half. Clear the top of the bag on either side of footfall.
      const onBag =
        ease(firstTouch - 0.1, firstTouch, dt + swingRelease) *
        (1 - ease(firstTouch + 0.13, firstTouch + 0.23, dt + swingRelease));
      if (i === (left ? 0 : 1)) {
        foot.y += 0.165 * onBag;
        foot.addScaledVector(across, (-0.33 - d * 0.33) * onBag);
      }
    }
    const step = ease(i === (left ? 0 : 1) ? 0.095 : 0, 0.34, dt);
    p.feet[i].lerp(foot, step);
    const socket = hipOf(p, i);
    const offset = p.feet[i].clone().sub(socket);
    const span = Math.sqrt(Math.max(0, 2.92 ** 2 - offset.y ** 2));
    offset.y = 0;
    if (offset.length() > span) p.feet[i].addScaledVector(offset, span / offset.length() - 1);
    p.knees[i].lerp(
      hip
        .clone()
        .addScaledVector(across, d * 0.42)
        .addScaledVector(forward, 2.25)
        .setY(1.53),
      pivot,
    );
    p.shoes[i] = turnTo(p.shoes[i], angle, step);
    if (p.shoeRoll) p.shoeRoll[i] *= 1 - step;
    if (p.shoePitch) p.shoePitch[i] = mix(p.shoePitch[i], lift * (1.03 - 0.78 * swing), step);
    const pump = -d * Math.sin(phase);
    const shoulder = sockets[i];
    const elbow = shoulder
      .clone()
      .addScaledVector(across, 0.16 * d)
      .addScaledVector(forward, 0.78 * pump - 0.28)
      .add(v(0, -0.91, 0));
    const hand = elbow
      .clone()
      .addScaledVector(forward, 0.9)
      .addScaledVector(across, -0.28 * d)
      .add(v(0, 0.44 + 0.86 * pump, 0));
    const settle = ease(0, 0.35, dt);
    p.elbows[i].lerp(elbow, settle);
    p.hands[i].lerp(hand, settle);
    const delta = p.hands[i]
      .clone()
      .sub(shoulder)
      .clampLength(0, armLength * 2 - 0.012);
    p.hands[i].copy(shoulder).add(delta);
  }
}

// Keep the swing itself independent of field coordinates. Both boxes exit
// toward the same first-base bag, including in replays and when scrubbing.
export function hitterMotion(
  p: Pitch | null,
  time: number,
  left: boolean,
  bunt: boolean,
  advance = false,
  batTime = time,
  batterId?: number,
) {
  const release = bunt ? 0.13 : p?.flight?.homer ? 0.5 : swingRelease;
  const dt = p?.flight || advance ? Math.max(0, time - (p ? arrival(p) : 0) - release) : 0;
  const { pose, grip, axis } = batterPose(
    p,
    batTime - dt,
    left,
    bunt,
    true,
    battingMotionFor(batterId),
  );
  if (dt > 0) {
    // Release the handle before the bat starts tumbling independently.
    const held = axis.clone();
    dropBat(grip, axis, dt, left);
    run(pose, dt, left, !!p?.flight?.homer);
    pose.gripAxis = held
      .lerp(v(Math.cos(pose.yaw), 0, -Math.sin(pose.yaw)), ease(0, 0.28, dt))
      .normalize();
  }
  return { pose, grip, axis, running: dt };
}
