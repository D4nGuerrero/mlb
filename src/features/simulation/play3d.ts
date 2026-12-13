import { batSlope, sampleStick } from './stick.ts';
import type { Pitch } from './types';
import { arrival, catchSqueeze, clamp, ease, flightTime, mix, pocketTime } from './motion.ts';
import { catcherDepth, pocketDepth, umpireDepth } from './homePlate.ts';
import { v, type V } from './diamond3d.ts';
import { armLength, shouldersOf, type Pose } from './athlete.ts';

import { startPoint, motionFor } from './pitching.ts';
export { delivery, rubber, startPoint } from './pitching.ts';
const pi = Math.PI;
type Key = [number, number, number, number];

// Cubic Hermite curves through time-stamped poses, in feet relative to the rubber.
function sample(t: number, keys: Key[]) {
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
        ? relative + 0.25 * clamp(relative, -0.08, 0.08)
        : relative;
  const sign = left ? -1 : 1;
  const swing =
    !!key || (p && ['In play', 'Foul', 'Swinging strike', 'Catcher interference'].includes(p.call));
  const square = swing && bunt ? ease(-0.54, -0.14, t) : 0;
  const full = swing && !bunt;
  const recoil = p?.call === 'Hit by pitch' ? ease(-0.09, 0.12, t) : 0;
  const load = ease(-0.8, -0.34, t) - ease(-0.32, -0.13, t);
  const waggle = Math.sin(8 * time) * Math.sin(pi * ease(-1.8, -0.3, t));
  const stride = ease(-0.32, -0.135, t);
  const coil = ease(-0.72, -0.24, t) - ease(-0.19, 0.06, t);
  const open = full ? ease(-0.205, 0.047, t) : square * 0.7;
  const turn = full ? ease(-0.155, 0.104, t) : square * 0.56;
  const finish = full ? ease(0.05, 0.32, t) : 0;
  const reach = full ? ease(-0.16, -0.008, t) - ease(0.016, 0.155, t) : square;
  const watch = full ? ease(0.065, 0.4, t) : 0;

  const outside = clamp((key?.[2] ?? p?.aim?.x ?? p?.x ?? 0) * sign, -1.43, 1.46);
  const height = clamp(
    key?.[3] ?? p?.aim?.y ?? (p?.z ?? 2.5) + (p?.call === 'Swinging strike' ? 0.57 : 0),
    0.49,
    4.43,
  );
  const low = clamp(2.5 - height, -1.12, 1.45);
  const slope = batSlope(height, key?.[4]);
  const gripHeight = key ? height - 2.05 * Math.sin(slope) : 3.43 - low * 0.49;
  const impact = v(outside - 2.05 * Math.cos(slope), gripHeight, 0);

  // The lower body starts opening at toe touch. The shoulders stay closed
  // longer, then tip toward the pitch while the head stays over the plate.
  const hip = v(
    -2.84 + reach * outside * 0.22 - 0.42 * recoil,
    2.82 - 0.11 * stride - (0.16 * low + 0.22 * Math.max(0, low)) * reach + 0.13 * finish,
    1.68 + 0.16 * load - 0.23 * stride - 0.14 * open + reach * 0.12,
  );
  const lean =
    0.51 +
    0.08 * coil +
    reach * (0.17 + 0.22 * outside + 0.09 * low) -
    0.56 * finish -
    0.3 * recoil;
  const back = 0.07 + 0.08 * coil + 0.19 * open + 0.12 * finish;
  const shoulders = hip.clone().add(v(lean, Math.sqrt(1.74 ** 2 - lean ** 2 - back ** 2), back));
  // Shorten the reach into the opposite box on low/outside pitches.
  shoulders.z -= reach * (0.08 + 0.38 * Math.max(0, outside) + 0.13 * Math.max(0, low));
  const yaw =
    1.69 -
    0.36 * coil +
    2.02 * turn +
    0.08 * finish +
    0.24 * (ease(-0.095, -0.005, t) - ease(0.024, 0.12, t)) * Number(!!full);
  const pelvisYaw = 1.77 - 0.21 * coil + 1.49 * open;
  const roll = full ? ease(-0.138, 0.094, t) : square * 0.5;
  const rearPitch = 1.03 * roll;
  const frontPitch = 0.5 * load;
  // Pivot about the ball of the foot so the rear heel can rise without skating.
  const rearYaw = 1.47 + 1.46 * roll;
  const sole = 0.54 * Math.cos(rearPitch) - 0.15 * Math.sin(rearPitch);
  const rearFoot = v(
    -2.35 - sole * Math.sin(rearYaw),
    0.21 + 0.54 * Math.sin(rearPitch) + 0.15 * (Math.cos(rearPitch) - 1),
    2.79 - sole * Math.cos(rearYaw),
  );
  const frontFoot = v(
    -2.74 - 0.15 * stride,
    0.21 + 0.29 * load,
    0.41 + 0.23 * load - 0.58 * stride,
  );

  const gather = v(-1.42 - 0.12 * coil, 4.32 + 0.12 * coil + 0.05 * waggle, 2.62 + 0.39 * coil);
  let grip = gather;
  let azimuth = 201 + 7 * coil + 6 * waggle;
  let elevation = 61 + 2 * coil + 4 * waggle;
  if (full) {
    // The knob moves first. Let the barrel trail the hands on the way in,
    // carry speed through impact, then wrap behind the lead shoulder.
    const angle = sample(t, [
      [-0.21, azimuth, elevation, 0],
      [-0.135, 220, 61, 0],
      [-0.094, 226, 56, 0],
      [-0.073, 184, 52, 0],
      [-0.054, 132, 41, 0],
      [-0.036, 94, 28, 0],
      [-0.02, 45, -2, 0],
      [0, 0, 0, 0],
      [0.022, -49, 6, 0],
      [0.054, -99, 12, 0],
      [0.09, -145, 32, 0],
      [0.146, -197, 34, 0],
      [0.214, -236, 9, 0],
      [0.29, -264, -18, 0],
      [0.48, -258, -11, 0],
      [0.78, -245, -6, 0],
    ]);
    azimuth = angle.x;
    elevation = angle.y + ((slope * 180) / pi) * (ease(-0.092, -0.018, t) - ease(0.019, 0.082, t));
    grip = sample(t, [
      [-0.2, gather.x, gather.y, gather.z],
      [-0.126, -1.46, 4.21, 2.82],
      [-0.089, -1.45, 4 - low * 0.09, 2.84],
      [-0.065, -1.02, 3.68 - low * 0.18, 2.09],
      [-0.04, -1.02 + outside * 0.36, 3.51 - low * 0.31, 0.84],
      [0, impact.x, impact.y, 0],
      [0.043, -2.61 + outside * 0.4, 3.79 - low * 0.19, -0.34],
      [0.086, -3.17, 4.33, -0.11],
      [0.15, -3.48, 5.11, 0.14],
      [0.238, -3.57, 5.33, 0.61],
      [0.38, -3.54, 5.09, 0.87],
      [0.75, -3.42, 4.96, 0.88],
    ]);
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
  const pose: Pose = {
    gripAxis: axis,
    hip,
    shoulders,
    yaw,
    pelvisYaw,
    look: 2.94 - 0.45 * ease(-0.2, 0.025, t) + 0.54 * watch,
    tilt:
      0.035 + 0.39 * ease(-0.3, 0.02, t) - 0.59 * watch - (!swing ? 0.39 * ease(0.08, 0.51, t) : 0),
    feet: [rearFoot, frontFoot],
    shoes: [rearYaw, 1.65 + 0.52 * stride],
    shoePitch: [rearPitch, frontPitch],
    knees: [v(-1.84, 1.48, 2.55 - 1.83 * roll), v(-2.12, 1.55, 0.13 + 0.97 * load - 0.25 * stride)],
    hands: [],
    elbows: [],
  };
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
  const rear = full
    ? sample(t, [
        [-0.19, -0.18, -0.32, 1],
        [-0.12, 0.24, -1, 0.26],
        [-0.053, 0.35, -1, 0.45],
        [0, 0.25, -1, 0.38],
        [0.071, 0.46, -0.54, -0.6],
        [0.152, 0.46, 0.33, -0.96],
        [0.29, 0.16, 0.2, -1],
      ])
    : v(-0.18, -0.32, 1).lerp(v(0.88, -1, 0.37), square);
  const lead = full
    ? sample(t, [
        [-0.19, 0.85, -0.66, -0.56],
        [-0.095, 0.78, -0.65, -0.7],
        [-0.068, 0.66, -0.12, -1],
        [-0.042, 0.25, 0.42, -1],
        [0, -0.07, 0.57, -0.91],
        [0.073, -0.74, 0.23, -0.73],
        [0.145, -0.83, -0.62, -0.31],
        [0.29, -0.81, -0.86, 0.13],
      ])
    : v(0.85, -0.66, -0.56).lerp(v(-1, -0.8, 0.25), square);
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
    pose.look *= -1;
    pose.shoes = [-pose.shoes[1], -pose.shoes[0]];
    pose.shoePitch?.reverse();
  }
  return { pose, grip, axis };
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
  const call = ump && p?.call === 'Called strike' ? ease(0.1, 0.43, t) : 0;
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
