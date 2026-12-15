import { Euler } from 'three';
import { applyRig } from './poseRig.ts';
import { battingMotionFor, poseKey, type BattingMotion } from './batting.ts';
import { batSlope, sampleStick } from './stick.ts';
import type { Pitch } from './types';
import { arrival, catchSqueeze, clamp, ease, flightTime, mix, pocketTime } from './motion.ts';
import { catcherDepth, pocketDepth, umpireDepth } from './homePlate.ts';
import { v, type V } from './diamond3d.ts';
import { armLength, hipOf, shouldersOf, type Pose } from './athlete.ts';

import { startPoint, motionFor } from './pitching.ts';
export { delivery, rubber, startPoint } from './pitching.ts';
const pi = Math.PI;
type Key = [number, number, number, number];

// Cubic Hermite curves through time-stamped poses, in feet or unwrapped degrees.
export function sample(t: number, keys: Key[]) {
  const i = keys.findIndex((k) => k[0] > t);
  const at = (i: number) => v(keys[i][1], keys[i][2], keys[i][3]);
  if (i < 1) return at(i === 0 ? 0 : keys.length - 1);
  const a = Math.max(0, i - 2),
    b = i - 1,
    d = Math.min(i + 1, keys.length - 1);
  const dt = keys[i][0] - keys[b][0],
    u = (t - keys[b][0]) / dt;
  return at(b)
    .lerp(at(i), u * u * (3 - 2 * u))
    .addScaledVector(at(i).sub(at(a)), (dt * u * (1 - u) ** 2) / (keys[i][0] - keys[a][0]))
    .addScaledVector(at(d).sub(at(b)), (-dt * u * u * (1 - u)) / (keys[d][0] - keys[b][0]));
}

export function target3d(p: Pitch) {
  return v(p.x, Math.max(0.12, p.z), 0);
}

export function pitchPoint(p: Pitch, left: boolean, u: number, motion = motionFor()) {
  const ball = startPoint(left, motion).lerp(target3d(p), u);
  const bend = u * (1 - u);
  ball.x -= (p.dx ?? 0) * bend;
  ball.y += (16.087 * flightTime(p) ** 2 - (p.dz ?? 0)) * bend;
  return ball;
}

// Follow the same pitch past the plate. Release side is independent of
// batter handedness. Low balls and extreme misses require a block or reach.
export function pocketTarget(p: Pitch, southpaw: boolean, motion = motionFor()) {
  const u = 1 + pocketDepth / -startPoint(southpaw, motion).z;
  const point = pitchPoint(p, southpaw, u, motion);
  return v(clamp(point.x, -2.26, 2.26), clamp(point.y, 0.4, 4.5), pocketDepth);
}

// Native trajectories are sampled every 160 ms with a shorter final interval.
export function battedPoint(p: Pitch, t: number) {
  const f = p.flight!;
  const time = Math.min(t, f.hang);
  const i = clamp(Math.floor(time / 0.16), 0, f.path.length - 2);
  const a = f.path[i],
    b = f.path[i + 1];
  const k = clamp((time - 0.16 * i) / Math.max(0.0001, Math.min(0.16, f.hang - 0.16 * i)));
  const bounce = Math.max(0, t - f.hang),
    angle = (f.spray * pi) / 180;
  const dist = mix(a[0], b[0], k) + bounce * f.ev * 1.02;
  const point = p.impact?.point;
  const height =
    mix(a[1], b[1], k) + ((point?.[1] ?? target3d(p).y) - f.path[0][1]) * (1 - time / f.hang);
  return v(
    (point?.[0] ?? p.x) + dist * Math.sin(angle),
    Math.max(0.12, height + 0.68 * Math.abs(Math.sin(bounce * 16)) * Math.exp(-3 * bounce)),
    (point?.[2] ?? 0) - dist * Math.cos(angle),
  );
}

// Trace one right-handed swing in feet, then reflect across the plate. The
// pitcher is in -Z. Contact is time zero, independent of pitch velocity.
export function batterPose(
  p: Pitch | null,
  time: number,
  left: boolean,
  bunt: boolean,
  finishStick = true,
  motion: BattingMotion = battingMotionFor(),
) {
  // User timing shifts the swing relative to the pitch. Keep the load
  // unchanged and accelerate only the bat's passage through the zone.
  const relative = p ? time - arrival(p) - (p.aim?.offset ?? 0) : -2;
  const key = p?.aim?.track ? sampleStick(p.aim.track, time - arrival(p), finishStick) : undefined;
  const t = key
    ? key[1]
    : p?.pad
      ? -0.86
      : p?.aim
        ? relative + ((p.aim.tempo ?? 1.25) - 1) * clamp(relative, -0.08, 0.08)
        : relative;
  const sign = left ? -1 : 1;
  const swing =
    !!key || (p && ['In play', 'Foul', 'Swinging strike', 'Catcher interference'].includes(p.call));
  const square = swing && bunt ? ease(-0.35, -0.12, t) : 0;
  const full = swing && !bunt;
  const recoil = p?.call === 'Hit by pitch' ? ease(-0.09, 0.12, t) : 0;
  const waggle = Math.sin(8 * time) * (1 - ease(-0.78, -0.38, t));
  const stride = ease(-0.39, -0.116, t);
  const turn = full ? poseKey(motion.turns, t) : poseKey(motion.turns, Math.min(-0.18, t));
  const spine = poseKey(motion.spine, full ? t : Math.min(0, t));
  const reach = full ? ease(-0.16, -0.008, t) - ease(0.016, 0.155, t) : square;
  const watch = full ? ease(0.065, 0.4, t) : 0;

  const outside = clamp((key?.[2] ?? p?.aim?.x ?? p?.x ?? 0) * sign, -1.43, 1.46);
  const height = clamp(
    key?.[3] ?? p?.aim?.y ?? (p?.z ?? 2.5) + (p?.call === 'Swinging strike' ? 0.57 : 0),
    0.49,
    4.43,
  );
  const low = clamp(2.5 - height, -1.12, 1.45);
  const slope = batSlope(height, key?.[4] ?? p?.aim?.tilt);
  const gripHeight = height - 2.05 * Math.sin(slope);
  const impact = v(outside - 2.05 * Math.cos(slope), gripHeight, 0);

  // The lower body starts opening at toe touch. The shoulders stay closed
  // longer, then tip toward the pitch while the head stays over the plate.
  const hip = poseKey(motion.hips, full ? t : Math.min(-0.11, t));
  hip.x += reach * outside * 0.22 - 0.42 * recoil;
  hip.z -= square * 0.21;
  hip.y -= (0.16 * low + 0.22 * Math.max(0, low)) * reach;
  if (!full) hip.y += 0.12 * ease(-0.09, 0.26, t);
  // Edited motion tracks can request more lean than the fixed spine allows.
  let lean = spine.x + reach * (0.17 + 0.22 * outside + 0.09 * low) - 0.3 * recoil;
  let back = spine.z;
  const horizontalLean = Math.hypot(lean, back);
  if (horizontalLean > 1.73) {
    lean *= 1.73 / horizontalLean;
    back *= 1.73 / horizontalLean;
  }
  const shoulders = hip
    .clone()
    .add(v(lean, Math.sqrt(Math.max(0, 1.74 ** 2 - lean ** 2 - back ** 2)), back));
  // Shorten the reach into the opposite box on low/outside pitches.
  shoulders.z -= reach * (0.08 + 0.38 * Math.max(0, outside) + 0.13 * Math.max(0, low));
  const yaw = turn.y + 1.5 * square;
  const pelvisYaw = turn.x + 1.1 * square;
  const tilt = motion.pelvisTilt?.length
    ? poseKey(motion.pelvisTilt, full ? t : Math.min(t, -0.18))
    : v();
  const pelvis = new Euler(tilt.y, pelvisYaw, tilt.x, 'YXZ');
  const roll = full ? turn.z : square * 0.5;
  const rearPitch = 1.13 * roll;
  const frontFoot = poseKey(motion.leadFoot, t);
  const pivot = poseKey(motion.leadPivot, full ? t : 0);
  const plantedYaw = 1.61 + 0.64 * stride;
  const frontYaw = plantedYaw + pivot.x;
  const frontPitch = Math.min(0.64, Math.max(0, (frontFoot.y - 0.21) * 1.7)) - pivot.y;
  if (pivot.lengthSq() > 0) {
    // Preserve the ground-plane position of the outside heel. The ankle
    // moves with the shoe instead of spinning the cleat around the ankle.
    const heel = v(0.04, -0.153, -0.115);
    const delta = heel
      .clone()
      .applyAxisAngle(v(0, 1, 0), plantedYaw)
      .sub(heel.applyEuler(new Euler(frontPitch, frontYaw, -pivot.z, 'YXZ')));
    frontFoot.add(delta.setY(0));
    // Support height of the rotated ellipsoidal outsole in athlete.ts.
    const c = Math.cos(frontPitch),
      s = Math.sin(frontPitch);
    const up = c * Math.cos(pivot.z);
    frontFoot.y =
      0.153 * up +
      0.16 * s +
      Math.hypot(0.19 * c * Math.sin(pivot.z), 0.06 * up, 0.463 * s) -
      0.003;
  }
  // Pivot about the ball of the foot so the rear heel can rise without skating.
  const drive = poseKey(motion.rearLeg, full ? t : Math.min(t, -0.18));
  const rearYaw = 1.47 + 1.46 * roll;
  const sole = 0.54 * Math.cos(rearPitch) - 0.15 * Math.sin(rearPitch);
  const rearFoot = v(
    -drive.z - sole * Math.sin(rearYaw),
    0.21 + 0.54 * Math.sin(rearPitch) + 0.15 * (Math.cos(rearPitch) - 1),
    motion.rearToe - sole * Math.cos(rearYaw) - drive.x,
  );

  const gather = poseKey(motion.gather, t);
  gather.y += 0.05 * waggle;
  let grip = gather;
  const angle = sample(full ? t : Math.min(-0.145, t), motion.barrel);
  let azimuth = (bunt ? 172 : angle.x) + 4 * waggle;
  let elevation = angle.y + 2 * waggle;
  if (full) {
    // Keep the stored load continuous into the pitch-dependent launch.
    elevation += ((slope * 180) / pi) * (ease(-0.092, -0.018, t) - ease(0.019, 0.082, t));
    const start = motion.gather[motion.gather.length - 1][0];
    if (t > start) {
      const adjust = ([at, x, y, z]: Key): Key => {
        const extension = at > 0;
        const u = extension ? 1 - ease(0, 0.09, at) : ease(start, 0, at);
        return [
          at,
          x + outside * u * (extension ? 0.75 : 0.46),
          y - low * u * (extension ? 0.55 : 0.32),
          z,
        ];
      };
      grip = sample(t, [
        [start, gather.x, gather.y, gather.z],
        ...motion.launch.map(adjust),
        [0, impact.x, impact.y, 0],
        ...motion.follow.map(adjust),
      ]);
    }
  } else {
    grip.lerp(impact, square);
    if (!bunt) grip.addScaledVector(v(-0.07, -0.32, -0.14), ease(0.02, 0.46, t));
    grip.x -= 0.86 * recoil;
    azimuth = mix(azimuth, 0, square);
    elevation = mix(elevation, (slope * 180) / pi, square);
  }
  const a = (azimuth * pi) / 180,
    b = (elevation * pi) / 180;
  const axis = v(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b));
  const legLength = (motion.height - 0.21 - 0.119 - 1.74 - 0.7 - 0.598) / 2;
  // The planted lead leg sets the upper limit on hip height. Keep weight
  // over the feet during rotation instead of lengthening a straight knee.
  for (const [i, foot] of [rearFoot, frontFoot].entries()) {
    const socket = v(i ? 0.294 : -0.294, -0.119, 0)
      .applyEuler(pelvis)
      .add(hip);
    const horizontal = (foot.x - socket.x) ** 2 + (foot.z - socket.z) ** 2;
    const maxRise = Math.sqrt(Math.max(0, (2 * legLength - 0.008) ** 2 - horizontal));
    const lower = Math.max(0, socket.y - foot.y - maxRise);
    hip.y -= lower;
    shoulders.y -= lower;
  }
  const pose: Pose = {
    gripAxis: axis,
    // Subtract shoe, hip joint offset, torso, neck and helmet from standing height.
    legLength,
    hip,
    shoulders,
    yaw,
    pelvisYaw,
    pelvisRoll: tilt.x,
    pelvisPitch: tilt.y,
    look: 2.94 - 0.45 * ease(-0.2, 0.025, t) + 0.54 * watch,
    tilt: spine.y - (!swing ? 0.39 * ease(0.08, 0.51, t) : 0),
    feet: [rearFoot, frontFoot],
    shoes: [rearYaw, frontYaw],
    shoePitch: [rearPitch, frontPitch],
    shoeRoll: [0, -pivot.z],
    knees: [
      // Drive the back knee toward the pitcher as the rear hip comes through.
      hip
        .clone()
        .lerp(rearFoot, 0.5)
        .add(v(Math.cos(drive.y), 0, -Math.sin(drive.y))),
      v(-1.89 - 1.21 * pivot.x, 1.55 + 0.5 * frontFoot.y, frontFoot.z + 0.31 - 0.58 * pivot.x),
    ],
    hands: [],
    elbows: [],
  };
  // Rotate the bend plane about the hip–ankle line. This lets an editor
  // aim the knee without moving the planted foot or stretching either bone.
  if (motion.leadLeg?.length) {
    const swivel = poseKey(motion.leadLeg, full ? t : Math.min(t, -0.116)).x;
    const socket = hipOf(pose, 1);
    pose.knees[1]
      .sub(socket)
      .applyAxisAngle(frontFoot.clone().sub(socket).normalize(), swivel)
      .add(socket);
  }
  const sockets = shouldersOf(pose);
  const trailOffset = 0.145 + square * 0.78,
    leadOffset = -0.145;
  // The two wrists share one rigid handle. Limit its travel to both arms' reach.
  const offsets = [trailOffset, leadOffset];
  for (const [i, socket] of sockets.entries()) {
    const center = socket.clone().addScaledVector(axis, -offsets[i]);
    const delta = grip.clone().sub(center);
    const reachLimit = 2 * armLength - 0.012;
    const spare = reachLimit - delta.length();
    if (spare < 0.06) {
      // Ease into extension instead of snapping the elbow straight at full reach.
      const cushion = 0.06 * Math.exp(spare / 0.06 - 1);
      grip.copy(center).add(delta.setLength(reachLimit - cushion));
    }
  }
  pose.hands = offsets.map((offset) => grip.clone().addScaledVector(axis, offset));

  // Moving bend directions, relative to each shoulder, keep the rear arm
  // tucked and the lead elbow in front of the chest during rotation.
  const rear = poseKey(motion.rearElbow, full ? t : Math.min(-0.19, t)).lerp(
    v(0.88, -1, 0.37),
    square,
  );
  const lead = poseKey(motion.leadElbow, full ? t : Math.min(-0.19, t)).lerp(
    v(-1, -0.8, 0.25),
    square,
  );
  pose.elbows = [sockets[0].add(rear), sockets[1].add(lead)];
  if (left) {
    for (const point of [
      hip,
      shoulders,
      grip,
      axis,
      ...pose.hands,
      ...pose.feet,
      ...pose.elbows,
      ...pose.knees,
    ])
      point.x *= -1;
    for (const pair of [pose.hands, pose.feet, pose.elbows, pose.knees]) pair.reverse();
    pose.yaw *= -1;
    pose.pelvisYaw = -pelvisYaw;
    pose.pelvisRoll = -tilt.x;
    pose.look *= -1;
    pose.shoes = [-pose.shoes[1], -pose.shoes[0]];
    pose.shoePitch?.reverse();
    pose.shoeRoll = [pivot.z, 0];
  }
  const swingPose = { pose, grip, axis };
  // Overrides are calibrated for the named player's batting side. Keep the
  // opposite-side fallback and non-swing actions procedural.
  return full && left === (motion.hand === 'L')
    ? applyRig(swingPose, motion.rig, motion.rigLocks, t)
    : swingPose;
}

export function receive(
  p: Pitch | null,
  time: number,
  left: boolean,
  ump: boolean,
  missed: boolean,
  target?: V,
): Pose {
  const t = p ? time - arrival(p) : -2;
  const caught = p ? pocketTime(p) : 0;
  const reach = ease(-0.18, caught - 0.01, t) - (p?.flight ? ease(0.08, 0.35, t) : 0);
  const call =
    ump && p?.call === 'Called strike' ? ease(0.1, 0.43, t) * (1 - ease(0.82, 1.37, t)) : 0;
  const glove = v(-0.15, 1.93, pocketDepth + 0.18);
  const squeeze = catchSqueeze(p, missed, t);
  if (p && !ump) {
    glove.lerp(target ?? pocketTarget(p, false), reach);
    if (missed) glove.y += 0.72 * reach;
    glove.z += 0.16 * squeeze;
  }
  const low = 1 - ease(0.55, 1.74, glove.y);
  const slot = left ? 1 : -1;
  const x = ump ? slot * 1.04 : 0.5 * glove.x;
  const z = ump ? umpireDepth : catcherDepth;
  const y = ump ? 2.39 + call * 0.42 : 1.08 - 0.22 * low + Math.max(0, glove.y - 2.69) * 0.62;
  // Reach across the body from the glove-side shoulder. Lean down for
  // blocks and preserve spine length even at the far edge of the zone.
  const lateral = glove.x - (x - 0.666);
  const shift = ump ? 0 : clamp((lateral - clamp(lateral, -0.32, 0.32)) * 0.55, -0.8, 0.8);
  const lean = ump ? 0.89 - 0.42 * call : 0.78 + 0.44 * low + 0.18 * Math.abs(shift) * (1 - low);
  const shoulders = v(x + shift, y + Math.sqrt(1.68 ** 2 - lean ** 2 - shift ** 2), z - lean);
  const stance = ump ? slot * 0.8 : 0;
  return {
    hip: v(x, y, z),
    shoulders,
    yaw: pi,
    gloveRoll: 0.31 + 2.67 * low,
    gloveTilt: -0.1 - 0.88 * low,
    gloveClose: squeeze,
    look: pi,
    tilt: -0.14,
    feet: [v(stance + 1.16, 0.21, z - 0.36), v(stance - 1.16, 0.21, z - 0.12)],
    knees: [v(stance + 1.72, 1.59, z - 1.25), v(stance - 1.72, 1.59, z - 1.25)],
    hands: [
      v(x + 1 + call, y + 0.31 + 2.01 * call, z - 0.94),
      ump ? v(x - 0.92, y + 0.22, z - 1.17) : glove,
    ],
    elbows: [v(x + 1.49, y + 0.45, z + 0.07), v(x - 1.53, y + 0.54, z + 0.06)],
    shoes: [2.45, -2.45],
  };
}
