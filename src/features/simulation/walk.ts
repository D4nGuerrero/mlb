import { transition } from './between.ts';
import { headCenter, shouldersOf, type Pose } from './athlete.ts';
import { v, type V } from './diamond3d.ts';
import { clamp, ease, mix } from './motion.ts';
import { batterPose } from './play3d.ts';
import { battingMotionFor } from './batting.ts';
import { depth, dugoutPoint } from './dugout.ts';

// Alternate planted feet along the route, including a separate support phase
// on each tread. The same distance drives the arm swing and the turn.
export function step(path: (t: number) => V, time: number, period: number, jog = false): Pose {
  const pos = path(time);
  const dir = path(time + 0.09)
    .sub(path(time - 0.09))
    .setY(0)
    .normalize();
  const side = v(dir.z, 0, -dir.x);
  const angle = Math.atan2(dir.x, dir.z);
  const cycle = time / period;
  const phase = cycle * 2 * Math.PI;
  const hip = pos.clone().add(v(0, 2.72 - 0.085 * Math.cos(2 * phase), 0));
  const shoulders = hip
    .clone()
    .addScaledVector(dir, jog ? 0.34 : 0.13)
    .add(v(0, 1.7, 0));
  const p: Pose = {
    hip,
    shoulders,
    look: angle,
    tilt: 0.06,
    yaw: angle + 0.16 * Math.sin(phase),
    pelvisYaw: angle - 0.1 * Math.sin(phase),
    feet: [],
    knees: [],
    hands: [],
    elbows: [],
    shoes: [],
    shoePitch: [],
  };
  const sockets = shouldersOf(p);
  for (const [i, k] of [-1, 1].entries()) {
    const u = (((cycle + i * 0.5) % 1) + 1) % 1;
    const plant = time + (0.17 - u) * period;
    const swing = clamp((u - 0.34) / 0.66);
    const lift = Math.sin(swing * Math.PI);
    const foot = path(plant)
      .lerp(path(plant + period), ease(0, 1, swing))
      .addScaledVector(side, k * 0.32);
    foot.y += 0.21 + lift * (jog ? 0.85 : 0.52);
    const reach = foot.clone().sub(hip).setY(0);
    if (reach.length() > 1.49) foot.addScaledVector(reach, 1.49 / reach.length() - 1);
    p.feet.push(foot);
    p.knees.push(
      hip
        .clone()
        .addScaledVector(dir, 1.8)
        .addScaledVector(side, k * 0.4)
        .add(v(0, -1, 0)),
    );
    p.shoes.push(angle);
    p.shoePitch!.push(0.52 * lift);
    const pump = -k * Math.sin(phase);
    const elbow = sockets[i]
      .clone()
      .addScaledVector(side, 0.18 * k)
      .addScaledVector(dir, pump * 0.52 - 0.23)
      .add(v(0, -0.87, 0));
    p.elbows.push(elbow);
    p.hands.push(
      elbow
        .clone()
        .addScaledVector(dir, 0.8)
        .addScaledVector(side, -k * 0.15)
        .add(v(0, (jog ? 0.11 : -0.62) + 0.59 * pump, 0)),
    );
  }
  return p;
}

export function walkToPlate(spot: V, u: number, left: boolean, id: number) {
  const stance = batterPose(null, 0, left, false, true, battingMotionFor(id));
  if (u >= 1) return stance;
  const end = stance.pose.hip.clone().setY(0);
  const path = (time: number) => {
    const t = clamp(time / 5.8);
    const p = spot.clone().lerp(end, t);
    p.z -= 5 * Math.sin(t * Math.PI);
    return p;
  };
  const p = step(path, 5.8 * u, 0.86);
  const side = left ? 1 : 0;
  const grip = p.hands[side].clone();
  const axis = v(0.22 * Math.sign(spot.x), 0.94, 0.26).normalize();
  const settle = ease(0.86, 1, u);
  const turn = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * settle;
  const q = stance.pose;
  for (const key of ['shoulders', 'hip'] as const) p[key].lerp(q[key], settle);
  for (const key of ['yaw', 'look', 'tilt'] as const) p[key] = turn(p[key], q[key]);
  p.pelvisYaw = turn(p.pelvisYaw!, q.pelvisYaw ?? q.yaw);
  for (const i of [0, 1]) {
    for (const key of ['feet', 'knees', 'hands', 'elbows'] as const)
      p[key][i].lerp(q[key][i], settle);
    p.shoes[i] = turn(p.shoes[i], q.shoes[i]);
    p.shoePitch![i] *= 1 - settle;
  }
  p.gripAxis = axis.lerp(stance.axis, settle).normalize();
  return { pose: p, grip: grip.lerp(stance.grip, settle), axis };
}

export function returnToBench(age: number, side: number) {
  const d = side ? 1 : -1;
  const entrance = dugoutPoint(d, 28 * d, 0, 6.5);
  const path = (s: number) => {
    const t = clamp((s - 0.45) / 3.95);
    // Keep the scorer on the dugout side of the incoming hitter.
    if (s <= 4.4)
      return v(3, 0, 4)
        .lerp(entrance, t)
        .add(v(0, 0, 2.6 * Math.sin(Math.PI * t)));
    const n = (s - 4.4) * 5;
    return dugoutPoint(d, 28 * d, -depth * clamp(n / 7), 6.5 - n);
  };
  const p = step(path, age, age <= 4.4 ? 0.56 : 0.4, age <= 4.4);
  if (age < 0.46) {
    p.yaw = d * 1.3;
    p.look = p.yaw;
  }
  return p;
}

export function salute(p: Pose, amount: number) {
  const socket = shouldersOf(p)[0];
  p.hands[0].lerp(socket.clone().add(v(-0.52, 1.86, 0.28)), amount);
  p.elbows[0].lerp(socket.clone().add(v(-0.76, 0.76, 0.24)), amount);
  p.tilt = mix(p.tilt, -0.24, amount);
}

// Keep the original foot plants while loosening the arms on the victory lap.
// Turn the head toward the flight only while the ball is still in view.
export function relaxedTrot(p: Pose, t: number, gaze: number, air: number) {
  const blend = ease(1.32, 1.8, t);
  const facing = p.look;
  const delta = Math.atan2(Math.sin(gaze - facing), Math.cos(gaze - facing));
  const watch = blend * ease(-0.65, 0.2, air);
  p.look += clamp(delta, -1.12, 1.12) * watch;
  p.tilt -= 0.32 * watch;
  const forward = v(Math.sin(facing), 0, Math.cos(facing));
  const side = v(forward.z, 0, -forward.x);
  const upright = p.hip
    .clone()
    .addScaledVector(forward, 0.15)
    .add(v(0, 1.735, 0));
  p.shoulders.lerp(upright, blend * 0.82);
  const sockets = shouldersOf(p);
  for (const [i, d] of [-1, 1].entries()) {
    const knee = p.feet[i].clone().sub(p.hip).dot(forward);
    const pump = clamp(-knee / 1.32, -1, 1);
    const elbow = sockets[i]
      .clone()
      .addScaledVector(side, 0.13 * d)
      .addScaledVector(forward, -0.24 + 0.46 * pump)
      .add(v(0, -0.92, 0));
    const hand = elbow
      .clone()
      .addScaledVector(side, -0.21 * d)
      .addScaledVector(forward, 0.81)
      .add(v(0, 0.24 + pump * 0.55, 0));
    p.elbows[i].lerp(elbow, blend);
    p.hands[i].lerp(hand, blend);
  }
}

// A runner checks the bench, acknowledges it, then settles back into a lead.
export function settle(
  p: Pose,
  side: number,
  age: number,
  phase: number,
  celebrate: boolean,
  breakTime = false,
) {
  const weight = ease(0, 0.47, age);
  if (!weight) return;
  const beat = age + phase;
  const bench = v(side ? 78 : -78, 2, -12).sub(p.hip);
  const angle = Math.atan2(bench.x, bench.z);
  const turn = Math.atan2(Math.sin(angle - p.yaw), Math.cos(angle - p.yaw));
  const glance = weight * (0.74 + 0.26 * Math.cos(age * 1.4));
  p.yaw += turn * 0.48 * glance;
  p.look = p.yaw + clamp(turn * 0.49, -1.08, 1.08) * glance + 0.12 * Math.sin(beat * 2);
  p.tilt = 0.06 * Math.sin(beat * 3.6);
  p.shoulders.x += weight * 0.095 * Math.sin(beat * 2.1);
  p.shoulders.y += weight * 0.038 * Math.sin(beat * 3);
  p.hip.x += weight * 0.07 * Math.sin(beat * 2.1);
  const sockets = shouldersOf(p);
  p.hands.forEach((h, i) =>
    h.lerp(
      sockets[i]
        .clone()
        .add(v(0.09 * Math.cos(beat + i), -1.83, 0.34 + 0.15 * Math.sin(beat * 3 + i))),
      weight,
    ),
  );
  if (celebrate) salute(p, ease(0.36, 0.81, age) * (1 - ease(2.21, 2.78, age)));
  if (breakTime) {
    const up = ease(0.28, 0.96, age) * (1 - ease(4.63, 5.44, age));
    p.helmetLift = ease(0.98, 1.68, age) * (1 - ease(3.41, 4.57, age));
    const brim = headCenter(p).add(
      v(Math.sin(p.look) * 0.57, 0.17 + p.helmetLift * 0.8, Math.cos(p.look) * 0.57),
    );
    p.hands[0].lerp(brim, up);
  }
}

// The retiring batter carries his bat off to the dugout. Circle behind
// the catcher when the dugout is on the opposite side of the plate.
export function leaveBox(
  batter: { pose: Pose; grip: V; axis: V },
  t: number,
  left: boolean,
  side: number,
) {
  const age = t - 0.34;
  if (age <= 0) return;
  const d = side ? 1 : -1;
  const origin = v(left ? 2.72 : -2.72, 0, 0.74);
  const end = dugoutPoint(d, 28 * d, 0, 7.2);
  const cross = origin.x * d < 0;
  const path = (s: number) => {
    const u = clamp((s - 0.25) / 7.55);
    const p = origin.clone().lerp(end, cross ? u * ease(0.16, 0.48, u) : u);
    p.z += (cross ? 10.5 : 3) * Math.sin(Math.PI * clamp(u * 1.5));
    return p;
  };
  const walk = step(path, age, 0.84);
  const blend = ease(0, 0.63, age);
  walk.tilt = 0.29 + 0.065 * Math.sin(3 * age);
  const hand = side === 1 ? 1 : 0;
  walk.hands[hand].y = Math.max(2.59, walk.hands[hand].y);
  transition(batter.pose, walk, blend);
  const trail = v(-Math.sin(walk.yaw), -0.75, -Math.cos(walk.yaw)).normalize();
  batter.grip.lerp(walk.hands[hand], blend);
  batter.axis.lerp(trail, blend).normalize();
  batter.pose.gripAxis = batter.axis;
}
