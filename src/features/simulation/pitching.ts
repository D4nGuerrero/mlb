import { Matrix4, Quaternion } from 'three';
import { shouldersOf, type Pose } from './athlete.ts';
import { v, type V } from './diamond3d.ts';
import { eovaldi, referenceCamera, segments } from './eovaldi.ts';
import { ease, mix, mound, release, type Point } from './motion.ts';

export const rubber = v(0, 0.84, -60.5);
export const motionLibrary = {
  'nathan-eovaldi': {
    name: 'Nathan Eovaldi',
    keys: eovaldi,
    camera: referenceCamera,
    sourceFps: 60000 / 1001,
    // Estimate real speed from horizontal travel of the released fastball.
    framesPerSecond: 320,
    releaseFrame: 375,
    breakFrame: 186,
    plantFrame: 332,
    peakFrame: 112,
    ...segments,
  },
};
type MotionId = keyof typeof motionLibrary;
export type PitchingMotion = (typeof motionLibrary)[MotionId];
// Presentation only. Add a new take above, then assign its ID per roster player.
const assignments: Partial<Record<number, MotionId>> = {};
const defaultId: MotionId = 'nathan-eovaldi';
export function motionFor(playerId?: number): PitchingMotion {
  return motionLibrary[(playerId !== undefined && assignments[playerId]) || defaultId];
}

export const motionTime = (frame: number, motion = motionFor()) =>
  release + (frame - motion.releaseFrame) / motion.framesPerSecond;
export const motionFrame = (t: number, motion = motionFor()) =>
  motion.releaseFrame + (t - release) * motion.framesPerSecond;

// Non-uniform cubic Hermite interpolation. Zero tangents at the ends and at
// local extrema prevent overshoot through the mound or drift of planted feet.
function sample(keys: number[][], frame: number) {
  const j = keys.findIndex((k) => k[0] > frame);
  if (j < 1) return keys[j === 0 ? 0 : keys.length - 1];
  const a = keys[j - 2],
    b = keys[j - 1],
    c = keys[j],
    d = keys[j + 1];
  const dt = c[0] - b[0],
    u = (frame - b[0]) / dt;
  return b.map((value, i) => {
    const slope = (c[i] - value) / dt;
    function tangent(previous: number, next: number) {
      return previous * next > 0 ? (2 * previous * next) / (previous + next) : 0;
    }
    const incoming = a ? tangent((value - a[i]) / (b[0] - a[0]), slope) : 0;
    const outgoing = d ? tangent(slope, (d[i] - c[i]) / (d[0] - c[0])) : 0;
    return (
      mix(value, c[i], u * u * (3 - 2 * u)) + dt * u * (1 - u) * ((1 - u) * incoming - u * outgoing)
    );
  });
}

// The reference camera follows the mound with a small tilt and a horizontal pan.
export function referenceView(t: number, left: boolean, motion = motionFor()) {
  const row = sample(motion.keys, motionFrame(t, motion));
  const { azimuth: a, elevation: e, scale } = motion.camera;
  const sign = left ? -1 : 1;
  const right = v(Math.sin(a), 0, sign * Math.cos(a));
  const eye = v(-sign * Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
  const up = eye.clone().cross(right);
  const center = right
    .clone()
    .multiplyScalar((sign * (240 - row[1])) / scale)
    .addScaledVector(up, (row[2] - 135) / scale);
  return { eye, center, scale };
}

// The video marks give the direction of the wrist, not its twist. Carry
// the palm orientation outwards from release by minimum-angle rotations.
// This is precomputed so a seek or reverse playback gives the same grip.
const grips = new WeakMap<PitchingMotion, Quaternion[]>();
function wristKeys(motion: PitchingMotion) {
  let rotations = grips.get(motion);
  if (rotations) return rotations;
  const axes = motion.keys.map((row) => v(row[35], row[36], row[37]).normalize());
  const index = motion.keys.findIndex((row) => row[0] === motion.releaseFrame);
  rotations = [];
  const up = axes[index],
    across = up
      .clone()
      .cross(v(0, 0, 1))
      .normalize();
  rotations[index] = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(across, up, across.clone().cross(up)),
  );
  for (const step of [-1, 1]) {
    for (let j = index + step; j >= 0 && j < axes.length; j += step) {
      rotations[j] = new Quaternion()
        .setFromUnitVectors(axes[j - step], axes[j])
        .multiply(rotations[j - step]);
    }
  }
  grips.set(motion, rotations);
  return rotations;
}

function wristRotation(frame: number, left: boolean, motion: PitchingMotion) {
  const q = wristKeys(motion);
  const i = motion.keys.findIndex((row) => row[0] > frame);
  const rotation =
    i < 1
      ? q[i === 0 ? 0 : q.length - 1].clone()
      : q[i - 1]
          .clone()
          .slerp(
            q[i],
            (frame - motion.keys[i - 1][0]) / (motion.keys[i][0] - motion.keys[i - 1][0]),
          );
  // Pronation after the ball leaves the fingertips.
  const roll = 1.37 * ease(motion.releaseFrame, motion.releaseFrame + 23, frame);
  rotation.multiply(new Quaternion().setFromAxisAngle(v(0, 1, 0), roll));
  if (left) rotation.set(rotation.x, -rotation.y, -rotation.z, rotation.w);
  return rotation;
}

export const baseballRadius = 0.121;
export function pitchRotation(
  time: number,
  rpm: number,
  left: boolean,
  motion = motionFor(),
  axis = v(-1, 0, 0),
) {
  const elapsed = Math.max(0, time - release);
  const held = wristRotation(motionFrame(Math.min(time, release), motion), left, motion);
  return new Quaternion().setFromAxisAngle(axis, (elapsed * rpm * Math.PI) / 30).multiply(held);
}

export function delivery(t: number, left: boolean, motion = motionFor()): Pose {
  const frame = motionFrame(t, motion);
  const key = sample(motion.keys, frame);
  const last = motionTime(motion.keys[motion.keys.length - 1][0], motion);
  // The footage ends with the back leg airborne. Recover into a fielding stance.
  const recover = ease(last, last + 0.53, t);
  const land = ease(last, last + 0.34, t);
  const stride = ease(motion.peakFrame, motion.plantFrame, frame);
  const pivot = ease(motion.plantFrame - 55, motion.releaseFrame, frame);
  const follow = ease(motion.releaseFrame, motion.releaseFrame + 65, frame);
  const sign = left ? -1 : 1;
  const pair = <T>(back: T, front: T) => (left ? [front, back] : [back, front]);
  const point = (i: number, rest: V, u = recover) =>
    v(key[i], key[i + 1], key[i + 2])
      .lerp(rest, u)
      .multiply(v(sign, 1, 1));
  const hip = point(5, v(-0.92, 2.35, 5.42));
  const shoulders = point(8, v(-0.92, 3.82, 6.23))
    .sub(hip)
    .setLength(motion.spine)
    .add(hip);
  const rear = point(26, v(-1.96, -0.1, 5.22), land);
  const front = point(32, v(-0.23, -0.115, 5.68));
  const lift = ease(26, 83, frame) * (1 - ease(185, 270, frame));
  const toe = ease(248, 304, frame) - ease(312, motion.plantFrame, frame);
  const drag = ease(motion.plantFrame + 1, motion.releaseFrame, frame);
  const separate = ease(motion.breakFrame - 22, motion.breakFrame + 27, frame);
  const pose: Pose = {
    hip,
    shoulders,
    yaw: sign * mix(key[3], 0.02, recover),
    pelvisYaw: sign * mix(key[4], 0.08, recover),
    look: sign * (-0.18 + 0.15 * pivot + 0.05 * follow),
    tilt: 0.055 + 0.2 * follow - 0.17 * recover,
    elbows: pair(point(11, v(-2.05, 2.91, 6.03)), point(17, v(0.11, 2.98, 6.13))),
    hands: pair(point(14, v(-1.64, 2.19, 6.68)), point(20, v(-0.29, 2.08, 6.72))),
    knees: pair(point(23, v(-1.84, 1.13, 6.53)), point(29, v(-0.12, 1.07, 6.61))),
    feet: pair(rear, front),
    shoes: pair(
      sign * mix(-1.53 - 0.46 * pivot + 1.99 * drag - 2.32 * follow, -0.21, land),
      sign * (-1.52 + 1.61 * stride),
    ),
    shoePitch: pair(
      (0.41 * pivot + 0.94 * drag - 1.45 * follow) * (1 - land),
      0.76 * lift - 0.54 * toe + 0.12 * stride,
    ),
    pitchGrip: {
      rotation: wristRotation(frame, left, motion),
      open:
        ease(motion.releaseFrame, motion.releaseFrame + 5, frame) -
        0.64 * ease(motion.releaseFrame + 40, motion.releaseFrame + 98, frame),
    },
    gloveLift: 0.96 * (1 - separate) + 0.18 * pivot * (1 - follow),
    gloveClose: 0.86 - 0.65 * separate + 0.62 * pivot - 0.51 * recover,
    fitted: true,
  };
  // Preserve bone lengths between samples. Directions are tracked independently
  // so the elbows keep their bend through the near-straight arm sweep.
  const sockets = shouldersOf(pose);
  for (const [i, socket] of sockets.entries()) {
    const upper = pose.elbows[i],
      hand = pose.hands[i];
    const forearm = hand.clone().sub(upper).setLength(motion.arm);
    upper.sub(socket).setLength(motion.arm).add(socket);
    hand.copy(upper).add(forearm);
    const d = i === 0 ? -1 : 1;
    const root = hip
      .clone()
      .add(
        v(d * 0.294 * Math.cos(pose.pelvisYaw!), -0.119, -d * 0.294 * Math.sin(pose.pelvisYaw!)),
      );
    const axis = pose.feet[i].clone().sub(root);
    const span = axis.length();
    if (span > 2 * motion.leg)
      pose.feet[i].copy(root).addScaledVector(axis, (2 * motion.leg) / span);
    const middle = root.lerp(pose.feet[i], 0.5);
    const knee = pose.knees[i].sub(middle);
    axis.normalize();
    knee
      .addScaledVector(axis, -knee.dot(axis))
      .setLength(Math.sqrt(Math.max(0, motion.leg ** 2 - span ** 2 / 4)))
      .add(middle);
  }
  return pose;
}

const releases = new WeakMap<PitchingMotion, V[]>();
export function startPoint(left: boolean, motion = motionFor()) {
  if (!releases.has(motion)) {
    releases.set(
      motion,
      [false, true].map((side) => delivery(release, side, motion).hands[side ? 1 : 0].add(rubber)),
    );
  }
  return releases.get(motion)![left ? 1 : 0].clone();
}

// The 2D renderer projects the same tracked skeleton from center field.
export function pitcherPose(t: number, left: boolean, motion = motionFor()) {
  const pose = delivery(t, left, motion);
  const back = left ? 1 : 0,
    lead = 1 - back;
  const screen = (p: V): Point => [59 * (0.12 * p.z - p.x), -59 * p.y - 6 * p.z];
  const sockets = shouldersOf(pose);
  return {
    hip: screen(pose.hip),
    shoulder: screen(pose.shoulders),
    leadKnee: screen(pose.knees[lead]),
    leadFoot: screen(pose.feet[lead]),
    backKnee: screen(pose.knees[back]),
    backFoot: screen(pose.feet[back]),
    elbow: screen(pose.elbows[back]),
    gloveElbow: screen(pose.elbows[lead]),
    throwShoulder: screen(sockets[back]),
    other: screen(sockets[lead]),
    glove: screen(pose.hands[lead]),
    gloveClose: pose.gloveClose,
    hand: screen(pose.hands[back]),
  };
}
export function releasePoint(left: boolean, motion = motionFor()): Point {
  const { hand } = pitcherPose(release, left, motion);
  return [mound[0] + hand[0], mound[1] + hand[1]];
}
