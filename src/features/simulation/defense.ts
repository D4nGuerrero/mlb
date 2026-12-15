import type { Route } from './baserunning.ts';
import type { Pitch } from './types';
import { receive } from './play3d.ts';
import { armLength, shouldersOf, type Pose } from './athlete.ts';
import { v, type V } from './diamond3d.ts';
import { firstStart, groundPoint, throwPoint, umpiresSpot, type GroundPlay } from './infield.ts';
import { arrival, clamp, ease, mix, pocketTime } from './motion.ts';
import { catcherDepth } from './homePlate.ts';
import { firstBase } from './runner.ts';

const yaw = (a: V) => Math.atan2(a.x, a.z);
const across = (a: V) => v(a.z, 0, -a.x);
const turn = (a: number, b: number, u: number) =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u;
const axis = (angle: number) => v(Math.sin(angle), 0, Math.cos(angle));

// Build targets in the player's frame, in feet. Right hand is index zero.
// The actor uses the same reach and elbow solver as the pitcher and hitter.
export function body(origin: V, facing: V, height: number, lean: number, spread: number): Pose {
  const side = across(facing);
  const hip = origin.clone().setY(height);
  const shoulders = hip.clone().addScaledVector(facing, lean);
  shoulders.y += Math.sqrt(1.68 ** 2 - lean ** 2);
  const angle = yaw(facing);
  const pair = (fn: (sign: number) => V) => [-1, 1].map(fn);
  return {
    hip,
    shoulders,
    yaw: angle,
    pelvisYaw: angle,
    look: angle,
    tilt: 0,
    feet: pair((d) =>
      origin
        .clone()
        .addScaledVector(side, d * spread)
        .setY(0.21),
    ),
    knees: pair((d) =>
      origin
        .clone()
        .addScaledVector(side, d * spread)
        .addScaledVector(facing, 1.24)
        .setY(1.4),
    ),
    shoes: [angle - 0.16, angle + 0.16],
    hands: pair((d) =>
      shoulders
        .clone()
        .addScaledVector(side, d * 0.7)
        .addScaledVector(facing, 0.62)
        .setY(2.3),
    ),
    elbows: pair((d) =>
      shoulders
        .clone()
        .addScaledVector(side, d * 1.27)
        .addScaledVector(facing, -0.34)
        .add(v(0, -0.81, 0)),
    ),
  };
}

export function limitReach(p: Pose) {
  const sockets = shouldersOf(p);
  for (const [i, hand] of p.hands.entries()) {
    const delta = hand
      .clone()
      .sub(sockets[i])
      .clampLength(0, 2 * armLength - 0.008);
    hand.copy(sockets[i]).add(delta);
  }
  return p;
}

// Ease into the approach and brake before setting both feet.
function approach(a: V, b: V, time: number, from: number, to: number) {
  const u = clamp((time - from) / (to - from));
  const k = 0.17;
  const travel =
    (u < k ? (u * u) / (2 * k) : u > 1 - k ? 1 - k - (1 - u) ** 2 / (2 * k) : u - k / 2) / (1 - k);
  return {
    point: a.clone().lerp(b, travel),
    distance: a.distanceTo(b) * travel,
    weight: ease(0, 0.17, u) * (1 - ease(0.82, 1, u)),
    direction: b.clone().sub(a).normalize(),
  };
}

export function steps(p: Pose, walk: ReturnType<typeof approach>) {
  const { weight, distance, direction } = walk;
  const phase = (distance * Math.PI) / 4.1;
  for (const [i, foot] of p.feet.entries()) {
    const offset = phase + i * Math.PI;
    const lift = Math.max(0, Math.sin(offset)) * weight;
    foot.addScaledVector(direction, -1.21 * Math.cos(offset) * weight);
    foot.y += 0.79 * lift;
    p.knees[i].addScaledVector(direction, 0.9 * lift);
    p.hands[i].addScaledVector(direction, 0.77 * Math.cos(offset) * weight);
    p.hands[i].y += 0.97 * weight;
  }
}

function atBag(plan: GroundPlay, t: number): Pose {
  // The right foot anchors the inside corner. The free leg and left glove
  // extend along the incoming throw, leaving a separate lane for the runner.
  const toward = plan.toFirst.clone().negate();
  const side = across(toward);
  const stretch =
    ease(plan.caught - 0.53, plan.caught - 0.02, t) -
    ease(plan.caught + 0.17, plan.caught + 0.84, t);
  const arrival = plan.caught - 0.55;
  const toe = firstBase.clone().add(v(-0.32, 0, -0.32));
  const set = toe.clone().addScaledVector(toward, 0.65).addScaledVector(side, 0.38);
  const walk = approach(firstStart, set, t, 0.28, arrival);
  const planted = ease(arrival - 0.17, arrival, t);
  const facing = axis(turn(yaw(walk.direction), yaw(toward), ease(arrival - 0.47, arrival, t)));
  const center = walk.point.addScaledVector(toward, 1.39 * stretch);
  const p = body(center, facing, 2.69 - 0.66 * stretch, 0.38 + 0.56 * stretch, 0.46);
  steps(p, walk);
  p.feet[0].lerp(toe.setY(0.375), planted);
  p.feet[1].addScaledVector(toward, 0.54 * planted + 1.27 * stretch);
  p.knees[1].addScaledVector(toward, 0.88 * stretch);
  p.look = turn(p.look, yaw(toward), ease(0.62, arrival, t));
  p.gloveYaw = turn(p.yaw, yaw(toward), planted);
  p.gloveClose = ease(plan.caught, plan.caught + 0.085, t);
  p.tilt = -0.13 * stretch;
  const reach = ease(plan.release - 0.13, plan.caught - 0.06, t);
  const give = ease(plan.caught, plan.caught + 0.22, t);
  const glove = shouldersOf(p)[1]
    .addScaledVector(toward, 0.74 + 1.29 * stretch - 0.4 * give)
    .addScaledVector(side, -0.24)
    .add(v(0, -0.65 + 0.9 * stretch, 0));
  p.hands[1].lerp(glove, reach);
  p.hands[0].lerp(
    p.shoulders
      .clone()
      .addScaledVector(toward, 0.51)
      .addScaledVector(side, -0.39)
      .add(v(0, -0.69, 0)),
    planted,
  );
  return limitReach(p);
}

function charge(plan: GroundPlay, t: number): Pose {
  const { pickup, ray, spot, toFirst, solo } = plan;
  const forward = ray.clone().negate();
  const finish = spot.clone().addScaledVector(ray, 1.81);
  const walk = approach(plan.start, finish, t, 0.22, pickup);
  const pivot = ease(pickup + 0.04, pickup + 0.49, t);
  const bend = ease(pickup - 0.48, pickup, t) - ease(pickup + 0.02, pickup + 0.37, t);
  const face = axis(turn(yaw(forward), yaw(toFirst), pivot));
  const drive = solo ? 0 : ease(plan.release - 0.32, plan.release + 0.12, t);
  const follow = solo ? 0 : ease(plan.release, plan.release + 0.39, t);
  const root = walk.point.addScaledVector(toFirst, 0.63 * pivot + 1.51 * drive + 1.36 * follow);
  const p = body(
    root,
    face,
    2.53 - 0.91 * bend + 0.18 * pivot - 0.19 * drive,
    0.59 + 0.95 * bend - 0.34 * pivot + 0.56 * drive,
    0.59 + 0.51 * bend,
  );
  steps(p, walk);
  p.gloveYaw = turn(yaw(forward), yaw(toFirst), ease(pickup, plan.transfer, t));
  // Fingers down for a ground ball. Present the pocket, then turn it in
  // and squeeze until the throwing hand has secured the transfer.
  p.gloveTilt = -0.58 * bend;
  p.gloveRoll = 0.24 + 2.8 * bend;
  p.gloveClose =
    ease(pickup, pickup + 0.075, t) *
    (solo ? 1 : 1 - ease(plan.transfer - 0.045, plan.transfer + 0.065, t));
  p.tilt = 0.21 + 0.5 * bend - 0.26 * pivot;
  const ready = ease(pickup - 0.27, pickup, t);
  const pull = ease(pickup, plan.transfer, t);
  const pocket = p.shoulders
    .clone()
    .addScaledVector(face, 0.93)
    .add(v(0, -0.64, 0));
  const scoop = spot.clone().setY(0.49).lerp(pocket, pull);
  p.hands[1].lerp(scoop, ready);
  p.hands[0].lerp(
    scoop
      .clone()
      .addScaledVector(across(face), -0.21)
      .add(v(0, mix(0.45, 0.05, pull), 0)),
    ready,
  );
  p.elbows[1].addScaledVector(face, 0.54 * bend);
  if (t <= plan.transfer || solo) return limitReach(p);
  const cock = ease(plan.transfer, plan.release - 0.172, t);
  const fire = ease(plan.release - 0.185, plan.release + 0.028, t);
  const side = across(toFirst);
  p.yaw += -1.07 * cock + 1.37 * fire;
  p.feet[0].addScaledVector(toFirst, -1.39 * drive + 2.21 * follow);
  p.feet[0].y += 1.18 * Math.sin(Math.PI * follow);
  p.feet[1].addScaledVector(toFirst, 0.99 * cock - 1.18 * follow);
  p.feet[1].y += 0.47 * Math.sin(Math.PI * cock);
  p.knees[1].addScaledVector(toFirst, 0.95 * drive);
  const [arm, glove] = shouldersOf(p);
  const hand = arm
    .clone()
    .addScaledVector(toFirst, -1.28)
    .addScaledVector(side, -0.44)
    .add(v(0, 1.26, 0));
  const launch = arm
    .clone()
    .addScaledVector(toFirst, 1.85)
    .add(v(0, 0.91, 0));
  const low = arm
    .clone()
    .addScaledVector(toFirst, 1.03)
    .addScaledVector(side, 0.88)
    .add(v(0, -1.52, 0));
  hand
    .lerp(launch, fire)
    .add(v(0, 0.84 * Math.sin(fire * Math.PI), 0))
    .lerp(low, ease(plan.release + 0.024, plan.release + 0.26, t));
  p.hands[0].lerp(hand, cock);
  p.elbows[0].lerp(
    arm
      .clone()
      .addScaledVector(side, -1.1)
      .addScaledVector(toFirst, fire * 1.22)
      .add(v(0, 0.29 - 0.74 * follow, 0)),
    cock,
  );
  p.hands[1].lerp(
    glove
      .clone()
      .addScaledVector(toFirst, 1.22 - 0.8 * fire)
      .add(v(0, -0.31 - 0.79 * fire, 0)),
    cock,
  );
  return limitReach(p);
}

function unassisted(plan: GroundPlay, t: number) {
  const start = charge(plan, plan.transfer);
  const walk = approach(
    start.hip.clone().setY(0),
    firstBase.clone().addScaledVector(plan.toFirst, -0.76),
    t,
    plan.transfer,
    plan.caught,
  );
  const p = body(walk.point, plan.toFirst, 2.58, 0.57, 0.42);
  steps(p, walk);
  const step = ease(plan.caught - 0.23, plan.caught, t);
  p.feet[0].lerp(firstBase.clone().add(v(-0.29, 0.375, -0.29)), step);
  p.hands[1]
    .copy(p.shoulders)
    .addScaledVector(plan.toFirst, 0.82)
    .add(v(0, -0.83, 0));
  const u = ease(plan.transfer, plan.transfer + 0.17, t);
  for (const key of ['hip', 'shoulders'] as const) p[key].lerp(start[key], 1 - u);
  for (const key of ['hands', 'feet', 'knees', 'elbows'] as const)
    p[key].forEach((point, i) => point.lerp(start[key][i], 1 - u));
  p.yaw = turn(start.yaw, p.yaw, u);
  p.pelvisYaw = p.yaw;
  p.look = turn(start.look, p.look, u);
  p.gloveYaw = turn(start.gloveYaw!, p.look, u);
  p.gloveClose = 1;
  p.gloveTilt = start.gloveTilt! * (1 - u);
  p.gloveRoll = mix(start.gloveRoll!, 0.24, u);
  return limitReach(p);
}

export const callAmount = (age: number) => ease(0, 0.18, age) - ease(0.72, 1.03, age);

export function signalCall(p: Pose, safe: boolean, age: number) {
  const amount = callAmount(age);
  if (!amount) return;
  const spread = safe ? ease(0.2, 0.45, age) : 0;
  const punch = ease(0.16, 0.31, age) - 0.23 * ease(0.32, 0.45, age);
  p.signal = { safe, amount, spread };
  const facing = axis(p.yaw),
    side = across(facing);
  const sockets = shouldersOf(p);
  for (const i of safe ? [0, 1] : [0]) {
    const d = i === 0 ? -1 : 1;
    // Sweep along an arc to keep the arms extended through the safe sign.
    const angle = (spread * Math.PI) / 2;
    const reach = safe ? 2.08 * Math.cos(angle) : 0.76 + punch * 1.04;
    const width = safe ? 2.08 * Math.sin(angle) - 0.31 * (1 - spread) : -0.31;
    const target = sockets[i]
      .clone()
      .addScaledVector(facing, reach)
      .addScaledVector(side, d * width);
    target.y += safe ? -0.12 * (1 - spread) : 0.42 + 0.12 * punch;
    p.hands[i].lerp(target, amount);
    const guide = sockets[i].clone().addScaledVector(side, d * (safe ? 0.65 : 0.38));
    guide.y -= safe ? 0.38 : 0.85;
    p.elbows[i].lerp(guide, amount);
  }
}

export function callAtFirst(plan: Pick<GroundPlay, 'call' | 'caught' | 'safe'>, t: number) {
  const signal = callAmount(t - plan.call);
  const set = ease(plan.caught - 1.1, plan.caught - 0.26, t);
  const toBag = yaw(firstBase.clone().sub(umpiresSpot));
  // Set the feet toward the baseline. Open the shoulders on the safe call
  // so both arms remain visible while the head stays trained on the bag.
  const stance = toBag + 0.28;
  const facing = axis(stance + (plan.safe ? 0.64 : 0.34) * signal);
  const p = body(
    umpiresSpot,
    axis(stance),
    2.68 - 0.33 * set + 0.42 * signal,
    0.43 + 0.44 * set - 0.69 * signal,
    0.97,
  );
  p.yaw = yaw(facing);
  p.look = toBag + 0.2 * signal;
  p.tilt = 0.3 - 0.24 * signal;
  signalCall(p, plan.safe, t - plan.call);
  return limitReach(p);
}

// A trail samples the same throw many times per frame. Only the release and
// catch poses determine its endpoints, even when seeking backwards in replay.
const throws = new WeakMap<GroundPlay, { from: V; to: V }>();
export function thrownBall(plan: GroundPlay, t: number) {
  let ends = throws.get(plan);
  if (!ends) {
    ends = { from: charge(plan, plan.release).hands[0], to: atBag(plan, plan.caught).hands[1] };
    throws.set(plan, ends);
  }
  return throwPoint(plan, ends.from, ends.to, t);
}

export function defenseFrame(plan: GroundPlay, t: number) {
  const fielder = plan.solo && t > plan.transfer ? unassisted(plan, t) : charge(plan, t);
  const first = plan.solo ? null : atBag(plan, t);
  const umpire = callAtFirst(plan, t);
  let ball: V;
  if (t < plan.pickup) ball = groundPoint(plan, t);
  else if (!first || t < plan.transfer) ball = fielder.hands[1].clone();
  else if (t <= plan.release)
    ball = fielder.hands[0]
      .clone()
      .lerp(fielder.hands[1], 1 - ease(plan.transfer, plan.transfer + 0.066, t));
  else if (t < plan.caught) ball = thrownBall(plan, t);
  else ball = first.hands[1].clone();
  return { fielder, first, umpire, ball };
}

// Reconstruct the catcher's transfer and the swipe at second. The runner's
// recorded outcome determines which side of the footfall the tag lands on.
export function popThrow(pitch: Pitch, left: boolean, release: number, t: number, target?: V) {
  const p = receive(pitch, arrival(pitch) + t, left, false, false, target);
  const received = pocketTime(pitch);
  const up = ease(received, release - 0.12, t);
  const throwArm = ease(release - 0.23, release, t);
  const follow = ease(release, release + 0.28, t);
  const plant = catcherDepth - 1.28;
  const set = body(
    v(0.09, 0, plant - 0.56 * throwArm),
    v(0, 0, -1),
    2.68 - 0.18 * follow,
    0.29 + 0.68 * follow,
    0.56,
  );
  set.feet[1].z -= 0.94 * throwArm;
  set.feet[0].z += 0.53;
  set.hands[1].set(-0.52, 3.64, plant - 1.08);
  set.hands[0]
    .set(1.46, 5.55, plant + 0.73)
    .lerp(v(0.95, 5.85, plant - 1.86), throwArm)
    .lerp(v(-0.36, 2.74, plant - 2.04), follow);
  set.elbows[0].set(2.05, 4.67, plant + 0.02 - throwArm);
  for (const key of ['hip', 'shoulders'] as const) p[key].lerp(set[key], up);
  for (const key of ['feet', 'knees', 'hands', 'elbows'] as const)
    for (const i of [0, 1]) p[key][i].lerp(set[key][i], up);
  p.gloveClose = (p.gloveClose ?? 0) * (1 - ease(0.17, 0.27, t));
  const transfer = ease(received + 0.012, 0.21, t) * (1 - ease(0.27, release - 0.12, t));
  const middle = p.hands[0].clone().lerp(p.hands[1], 0.5).setY(3.16);
  for (const hand of p.hands) hand.lerp(middle, transfer);
  return t <= received ? p : limitReach(p);
}

const second = v(0, 0, -2 * firstBase.x);
function cover(caught: number, tag: number, out: boolean, t: number) {
  const walk = approach(
    v(29.47, 0, -127.64),
    second.clone().add(v(-0.92, 0, 1.32)),
    t,
    -0.48,
    caught - 0.16,
  );
  const face = axis(turn(yaw(walk.direction), 0.35, ease(caught - 0.83, caught - 0.18, t)));
  const swipe = ease(caught, tag, t) * (1 - ease(tag + 0.24, tag + 0.75, t));
  const brace = ease(caught - 0.64, caught, t);
  face.applyAxisAngle(v(0, 1, 0), (out ? 0.67 : 1.23) * swipe);
  const p = body(
    walk.point,
    face,
    2.62 - 0.5 * brace - 0.86 * swipe,
    0.39 + 0.6 * swipe,
    0.51 + 0.44 * brace,
  );
  steps(p, walk);
  p.hands[1].lerp(second.clone().add(v(-0.4, 2.64, 3.27)), brace);
  p.hands[1].lerp(second.clone().add(v(out ? 1.28 : 0.2, 0.5, out ? 0.94 : -0.18)), swipe);
  p.tilt = -0.56 * swipe;
  p.gloveYaw = turn(p.yaw, 0, brace * (1 - swipe));
  p.gloveTilt = 0.98 * swipe;
  p.gloveRoll = 0.24 + 2.32 * swipe;
  p.gloveClose = ease(caught, caught + 0.07, t);
  return limitReach(p);
}

export function stealFrame(r: Route, pitch: Pitch, left: boolean, t: number, target?: V) {
  const tag = r.touch + (r.out ? -0.23 : 0.11);
  const caught = tag - 0.27;
  const release = Math.max(0.56, caught - 1.13);
  const catcher = popThrow(pitch, left, release, t, target);
  const fielder = cover(caught, tag, r.out, t);
  const from = popThrow(pitch, left, release, release, target).hands[0];
  const to = cover(caught, tag, r.out, caught).hands[1];
  const throwAt = (s: number) => throwPoint({ release, caught }, from, to, s);
  const ball =
    t < release
      ? catcher.hands[1].clone().lerp(catcher.hands[0], ease(0.21, 0.27, t))
      : t < caught
        ? throwAt(t)
        : fielder.hands[1].clone();
  return { catcher, fielder, ball, tag, caught, release, throwAt };
}
