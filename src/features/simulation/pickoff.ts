import type { Pose } from './athlete.ts';
import { bases, type Route } from './baserunning.ts';
import { transition } from './between.ts';
import { body, signalCall } from './defense.ts';
import { v, type V } from './diamond3d.ts';
import { throwPoint } from './infield.ts';
import { clamp, ease, mix } from './motion.ts';
import { rubber } from './pitching.ts';
import type { Pickoff } from './types';
import { step } from './walk.ts';

const heading = (d: V) => Math.atan2(d.x, d.z);
const lane = (base: number) => bases[base + 1].clone().sub(bases[base]).normalize();
const bagPoint = (base: number, lead: number) => bases[base].clone().addScaledVector(lane(base), lead);
const toward = (a: V, b: V) => b.clone().sub(a).setY(0).normalize();

// Wait on the bag, shuffle out during the set, then read the pitch at the plate.
export function leadPose(p: Pose, r: Route, time: number, t: number, check?: Pickoff, ball?: V) {
  if (!r.from) return;
  const checked = check?.base === r.from;
  const advance = r.moving && !r.pickoff;
  const leave = check ? r.start : r.steal ? -0.88 : r.tag ? 0 : Math.min(0, r.start);
  const blend = advance ? 1 - ease(leave - 0.09, leave + 0.16, t) : 1;
  if (!blend) return;
  const lead = (s: number) => {
    const primary = r.lead * ease(0.02, r.steal ? 0.87 : 1.28, time + s - t);
    if (check) {
      if (!checked) return primary * (1 - ease(check.turn + 0.24, check.tag + 0.35, s));
      if (check.chase) return primary + 12 * ease(check.reaction, check.caught + 0.62, s)
        - (r.lead + 12 - check.chase) * ease(check.caught + 0.62, check.tag, s);
      return primary * (1 - ease(check.reaction, r.out ? check.back : Math.min(check.back, check.tag), s));
    }
    if (advance) return primary;
    return (primary + 2.1 * ease(-0.47, 0.09, s)) * (1 - ease(0.15, 1.48, s));
  };
  const d = lead(t);
  const center = bagPoint(r.from, d);
  const speed = (lead(t + 0.02) - lead(t - 0.02)) / 0.04;
  const effort = clamp(Math.abs(speed) / 8);
  const low = ease(0, 4, d);
  const facing = toward(center, bases[0]);
  const stance = body(center, facing, 2.65 - low * 0.48, 0.36 + low * 0.58, 0.52 + low * 0.41);
  const watch = ball ?? rubber;
  stance.look = heading(toward(center, watch));
  const lift = Math.sin(d * Math.PI / 2.3) * effort;
  for (let i = 0; i < 2; i++) {
    const foot = stance.feet[i];
    const swing = (i ? 1 : -1) * lift;
    foot.addScaledVector(lane(r.from), swing * 0.55);
    foot.y += Math.max(0, swing) * 0.36;
    if (foot.distanceTo(bases[r.from]) < 1.05) foot.y += 0.14;
    stance.hands[i].y -= low * 0.57;
  }
  if (checked && check.chase) {
    transition(stance, step(s => bagPoint(r.from, lead(s)), t, 0.48, true),
      ease(check.reaction, check.reaction + 0.15, t) * (1 - ease(check.tag, check.tag + 0.25, t)));
  } else if (checked) {
    // The reaching hand, rather than the runner's center, wins the race.
    const down = ease(check.reaction, check.back - 0.09, t) * (1 - ease(check.back + 0.24, check.back + 0.93, t));
    const dir = lane(r.from).negate();
    const hip = center.clone().addScaledVector(dir, -3.35);
    const dive = body(hip, dir, 0.66, 1.65, 0.36);
    for (let i = 0; i < 2; i++) {
      dive.feet[i].addScaledVector(dir, -2.47);
      dive.knees[i].copy(dive.feet[i]).addScaledVector(dir, 1.21).setY(0.48);
      dive.hands[i].copy(center).addScaledVector(dir, i ? -0.78 : 0).setY(0.31);
      dive.elbows[i].lerp(dive.hands[i], 0.53);
    }
    transition(stance, dive, down);
  }
  transition(p, stance, blend);
}

export function pickoffFrame(q: Pickoff, t: number, left: boolean, out: boolean) {
  const bag = bases[q.base];
  const line = toward(rubber, bag);
  const start = rubber.clone().addScaledVector(line, 2).setY(5.15);
  const glove = bag.clone().addScaledVector(line, -1.35).setY(2.74);
  const hand = Number(left);
  const pivot = ease(q.turn, q.release - 0.11, t);
  const fire = ease(q.release - 0.23, q.release, t);
  const pitcher = body(v(), line, 2.62, 0.32 + fire * 0.47, 0.65);
  pitcher.feet[1 - hand].addScaledVector(line, 1.42 * pivot);
  pitcher.hands[hand].copy(start).sub(rubber).addScaledVector(line, -3.1 * (1 - fire));
  pitcher.elbows[hand].y = 4.15;
  pitcher.hands[hand].y -= 1.87 * ease(q.release, q.release + 0.32, t);
  const aim = bagPoint(q.base, q.chase || (out ? 1.4 : 0.24));
  const swipe = ease(q.chase ? q.tag - 0.22 : q.caught, q.tag, t) * (1 - ease(q.tag + 0.18, q.tag + 0.66, t));
  const chase = q.chase * ease(q.caught + 0.12, q.tag, t);
  const spot = bagPoint(q.base, chase).addScaledVector(line, -1.84);
  const fielder = body(spot, toward(spot, aim), 2.42 - swipe * 0.95, 0.58 + swipe * 0.56, 0.88);
  const toss = q.tag + 1.05;
  const ret = q.tag + 1.95;
  const send = spot.clone().addScaledVector(line, -1.2).setY(4.64);
  const receive = rubber.clone().addScaledVector(line, 1.3).setY(4.1);
  fielder.look = heading(toward(spot, t < q.caught || t > q.tag + 0.48 ? rubber : aim));
  fielder.hands[1].copy(glove).addScaledVector(lane(q.base), chase).lerp(aim.clone().setY(q.chase ? 2.8 : 0.62), swipe);
  fielder.gloveClose = ease(q.caught, q.caught + 0.06, t);
  fielder.hands[0].lerp(send, ease(toss - 0.32, toss, t) * (1 - ease(toss, toss + 0.39, t)));
  const ball = t < q.caught ? throwPoint(q, start, glove, t)
    : t < toss ? fielder.hands[1].clone().lerp(fielder.hands[0], ease(toss - 0.48, toss - 0.26, t))
    : throwPoint({ release: toss, caught: ret }, send, receive, t);
  if (q.error) {
    const u = clamp((t - q.release) / (q.caught - q.release), 0, 1.4);
    ball.copy(start).lerp(glove, u).addScaledVector(lane(q.base), -5 * u);
    ball.y = Math.max(0.13, mix(start.y, glove.y, u) + 16.087 * (q.caught - q.release) ** 2 * u * (1 - u));
    if (t > q.caught + 0.32) ball.y = 0.13;
  }
  const umpSpot = bag.clone().addScaledVector(line, 12);
  const umpire = body(umpSpot, toward(umpSpot, aim), 2.51, 0.61, 0.74);
  if (!q.error) signalCall(umpire, !out, t - q.tag - 0.1);
  return { pitcher, fielder, umpire, ball, bag, receive, ret, pivot };
}
