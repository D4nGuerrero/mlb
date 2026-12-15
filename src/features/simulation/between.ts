import { body, limitReach, popThrow } from './defense.ts';
import { v, type V } from './diamond3d.ts';
import { catcherDepth, umpireDepth } from './homePlate.ts';
import { receive, rubber } from './play3d.ts';
import { ease, clamp, reachesMitt } from './motion.ts';
import type { Pose } from './athlete';
import type { Play, Pitch } from './types';

export function returnPlan(event: Play) {
  const fresh = event.pitch?.call === 'Foul' && !event.pitch.flight;
  if (
    event.running ||
    event.outs >= 3 ||
    (!fresh && (!reachesMitt(event.pitch, false) || event.pitch?.impact))
  )
    return;
  const horn = event.result === 'Strikeout' && !event.paths.some((r) => r.from > 0);
  const spots = horn
    ? [
        [-36, 103],
        [-13, 131],
        [13, 131],
        [36, 103],
      ].map(([a, r]) => {
        const angle = (a * Math.PI) / 180;
        return v(r * Math.sin(angle), 0, -r * Math.cos(angle));
      })
    : [];
  const points = [v(0, 0, 3), ...spots, rubber];
  let start = fresh ? 2.58 : horn ? 1.07 : 0.88;
  const legs = points.slice(1).map((to, i) => {
    const from = points[i];
    const release = start;
    const caught = release + from.distanceTo(to) / (horn ? 95 : 70);
    start = caught + 0.54;
    return { from, to, release, caught };
  });
  return { legs, horn, spots, fresh, end: legs.at(-1)!.caught + 0.86 };
}
type Plan = NonNullable<ReturnType<typeof returnPlan>>;
const face = (a: V, b: V) => b.clone().sub(a).setY(0).normalize();
function ready(origin: V, direction: V, height: number, left = false) {
  const p = body(origin, direction, height, 0.21, 0.66);
  const side = left ? -0.51 : 0.51;
  p.hands[left ? 0 : 1]
    .copy(p.shoulders)
    .addScaledVector(direction, 1.46)
    .add(v(direction.z * side, -0.31, -direction.x * side));
  return p;
}
function pivot(plan: Plan, i: number, t: number) {
  const a = plan.legs[i],
    b = plan.legs[i + 1];
  const incoming = face(a.to, a.from),
    outgoing = face(b.from, b.to);
  const turn = ease(a.caught + 0.04, b.release - 0.06, t);
  const angle =
    Math.atan2(incoming.x, incoming.z) +
    Math.atan2(incoming.z * outgoing.x - incoming.x * outgoing.z, incoming.dot(outgoing)) * turn;
  const f = v(Math.sin(angle), 0, Math.cos(angle)),
    side = v(f.z, 0, -f.x);
  const set = ease(a.caught - 0.48, a.caught, t) * (1 - ease(b.release + 0.2, b.release + 0.65, t));
  const p = ready(a.to, f, 2.78 - 0.16 * set);
  p.hands[1].y -= 1.1 * (1 - set);
  const transfer = ease(a.caught - 0.15, a.caught + 0.13, t);
  const gather = p.shoulders
    .clone()
    .addScaledVector(f, 0.88)
    .add(v(0, -0.39, 0));
  p.hands[1].lerp(gather, transfer);
  const wind = ease(a.caught + 0.13, b.release - 0.14, t);
  const fire = ease(b.release - 0.14, b.release, t);
  const follow = ease(b.release, b.release + 0.29, t);
  const arm = (x: number, y: number, z: number) =>
    p.shoulders
      .clone()
      .addScaledVector(side, x)
      .addScaledVector(f, z)
      .add(v(0, y, 0));
  p.hands[0]
    .lerp(gather, transfer)
    .lerp(arm(-1.2, 0.9, -0.91), wind)
    .lerp(arm(-0.67, 0.72, 1.7), fire)
    .lerp(arm(0.13, -1, 0.9), follow);
  p.elbows[0].lerp(arm(-1.55, 0.24, -0.32), wind * (1 - follow));
  p.gloveClose = ease(a.caught, a.caught + 0.05, t) * (1 - wind);
  return limitReach(p);
}
// The umpire reaches into his right bag. Both hands meet beside
// the catcher's shoulder before the catcher turns back to the mound.
function replacement(t: number, left: boolean) {
  const d = left ? 1 : -1;
  const umpire = receive(null, 0, left, true, false);
  const rise = ease(0.38, 0.94, t) * (1 - ease(1.92, 2.57, t));
  transition(umpire, body(v(d * 1.06, 0, umpireDepth), v(0, 0, -1), 2.8, 0.18, 0.55), rise);
  const bag = umpire.hip.clone().add(v(0.63, 0.06, -0.15));
  const hand = umpire.hands[0];
  const give = ease(1.02, 1.61, t);
  hand.lerp(bag, ease(0.51, 0.94, t) * (1 - ease(1.75, 2.21, t)));
  const meet = v(left ? 1.26 : 0.78, 3.78, catcherDepth + 0.96);
  hand.lerp(meet, give * (1 - ease(1.73, 2.05, t)));
  const catcher = body(v(0, 0, catcherDepth), v(0.42, 0, -0.91), 2.62, 0.24, 0.62);
  catcher.look = Math.PI - 1.62;
  catcher.hands[0].lerp(meet, ease(1.03, 1.61, t));
  return { umpire, hand, catcher };
}

// Sample both endpoints at the actual catch and release instants. A moving
// glove during the flight should never steer a ball that's already in the air.
export function returnFrame(
  plan: Plan,
  p: Pitch,
  t: number,
  batsLeft: boolean,
  left: boolean,
  pocket?: V,
) {
  const { legs, spots } = plan;
  const supply = plan.fresh ? replacement(t, batsLeft) : undefined;
  const catcherAt = (time: number) => {
    const pose = popThrow(p, batsLeft, legs[0].release, time, pocket);
    if (supply) {
      const take = ease(0.66, 1.42, time) * (1 - ease(1.75, 2.36, time));
      transition(pose, supply.catcher, take);
      if (time < 1.42)
        transition(
          pose,
          receive(null, 0, batsLeft, false, false),
          ease(0.14, 0.55, time) * (1 - take),
        );
    }
    return pose;
  };
  const catcher = catcherAt(t);
  const follow = ease(legs[0].release + 0.28, legs[0].release + 0.98, t);
  const relaxed = body(v(0, 0, 3.2), v(0, 0, -1), 2.74, 0.16, 0.55);
  transition(catcher, relaxed, follow);
  const last = legs.at(-1)!;
  const pitcher = limitReach(ready(v(0, 0, 1.4), face(rubber, last.from), 2.78, left));
  // Turn back toward the plate after the catch, keeping the ball in the glove.
  const reset = ease(last.caught + 0.06, last.caught + 0.68, t);
  if (reset) {
    const square = ready(v(0, 0, 1.05), v(0, 0, 1), 2.84, left);
    square.hands[left ? 0 : 1].set(0, 3.7, 2.23);
    transition(pitcher, square, reset);
  }
  const glove = pitcher.hands[left ? 0 : 1].clone().add(rubber);
  const fielders = spots.map((_, i) => pivot(plan, i, t));
  let ball = supply && t < 1.66 ? supply.hand.clone() : catcher.hands[t < 0.24 ? 1 : 0].clone(),
    air = false,
    spin = 0;
  // Hand coordinates are palm centers. Carry the replacement on top of
  // the palms, then settle into the existing release point for the toss.
  if (supply) {
    const lift = ease(0.92, 1.12, t) * (1 - ease(2.23, legs[0].release, t));
    ball.y += 0.19 * lift;
    ball.x += 0.08 * lift;
  }
  for (const [i, leg] of legs.entries()) {
    if (t < leg.release) break;
    const dt = leg.caught - leg.release;
    const fraction = clamp((t - leg.release) / dt);
    spin += fraction * dt * 58;
    if (t < leg.caught) {
      const start = i ? pivot(plan, i - 1, leg.release) : catcherAt(leg.release);
      const end = i < spots.length ? pivot(plan, i, leg.caught).hands[1] : glove;
      ball = start.hands[0].clone().lerp(end, fraction);
      ball.y += 16.087 * dt * dt * fraction * (1 - fraction);
      air = true;
      break;
    }
    const next = fielders[i];
    ball = next ? next.hands[t < leg.caught + 0.13 ? 1 : 0].clone() : glove;
  }
  catcher.look += Math.atan2(-ball.x, Math.max(0.5, catcher.hip.z - ball.z)) * ease(0.38, 1.16, t);
  {
    const crouch = ease(last.release + 0.22, last.caught + 0.78, t);
    if (crouch) transition(catcher, receive(null, 0, batsLeft, false, false), crouch);
  }
  return { ball, air, spin, catcher, pitcher, fielders, umpire: supply?.umpire };
}

export function transition(p: Pose, q: Pose, blend: number) {
  if (!blend) return;
  for (const key of ['hip', 'shoulders'] as const) p[key].lerp(q[key], blend);
  for (const key of ['knees', 'feet', 'elbows', 'hands'] as const)
    for (const i of [0, 1]) p[key][i].lerp(q[key][i], blend);
  const turn = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * blend;
  p.pelvisYaw = turn(p.pelvisYaw ?? p.yaw, q.pelvisYaw ?? q.yaw);
  for (const key of ['yaw', 'look', 'tilt'] as const) p[key] = turn(p[key], q[key]);
  p.fitted = false;
  p.rig = undefined;
  p.shoes = p.shoes.map((a, i) => turn(a, q.shoes[i]));
  p.shoePitch = p.shoePitch?.map((a, i) => a + ((q.shoePitch?.[i] ?? 0) - a) * blend);
}

// Clear the lane between third and home unless the possession solver
// has assigned this catcher to field a ball or receive a throw.
export function trackFromPlate(p: Pose, t: number, ball: V, scorer?: V) {
  const step = ease(0.18, 1.29, t);
  if (!step) return;
  const watch = ball.clone();
  if (scorer) watch.lerp(scorer, 1 - ease(10, 31, scorer.length()));
  const origin = v(-2.2, 0, 4.08);
  const delta = watch.sub(origin);
  const yaw = Math.PI + clamp(Math.atan2(-delta.x, -delta.z), -1.43, 1.43);
  const angle = Math.PI + (yaw - Math.PI) * 0.42;
  const stand = body(origin, v(Math.sin(angle), 0, Math.cos(angle)), 2.72, 0.24, 0.63);
  stand.look = yaw;
  stand.tilt = -Math.atan2(delta.y - 5, Math.max(6, Math.hypot(delta.x, delta.z)));
  stand.hands[1].y += 0.31 + 0.11 * Math.sin(t * 2);
  transition(p, stand, step);
  for (const i of [0, 1]) p.feet[i].y += 0.36 * Math.sin(Math.PI * clamp(2 * step - i));
}
