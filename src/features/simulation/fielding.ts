import type { FieldPlay, FieldThrow, Play } from './types';
import { body, callAtFirst, limitReach, steps } from './defense.ts';
import { shouldersOf, type Pose } from './athlete.ts';
import { v, type V } from './diamond3d.ts';
import { throwPoint } from './infield.ts';
import { clamp, ease, mix } from './motion.ts';
import { firstBase } from './runner.ts';

const labels = ['3B', 'SS', '2B', '1B', 'LF', 'CF', 'RF', 'C', 'P'];
const numbers = [5, 6, 4, 3, 7, 8, 9, 2, 1];
const bags = ['cutoff', 'first', 'second', 'third', 'home'];
const moves = {
  scoop: 'Ground ball',
  dive: 'Diving catch',
  slide: 'Sliding stop',
  wall: 'Wall catch',
  catch: 'Catch',
};
const point = ([x, z]: number[]) => v(x, 0, z);
const side = (f: V) => v(f.z, 0, -f.x);
const yaw = (f: V) => Math.atan2(f.x, f.z);
function facing(a: V, b: V, u: number) {
  const d = yaw(b) - yaw(a);
  const angle = yaw(a) + Math.atan2(Math.sin(d), Math.cos(d)) * u;
  return v(Math.sin(angle), 0, Math.cos(angle));
}
export function fieldSummary(f: FieldPlay) {
  const seq =
    [f.zone, ...f.throws.map((x) => x.zone)].map((i) => numbers[i]).join('–') + (f.solo ? 'U' : '');
  const race = f.solo || f.throws.at(-1)?.bag === 1;
  const margin = Math.abs(f.first - f.call);
  return seq + ' · ' + moves[f.style] + (race ? ' · ' + margin.toFixed(2) + ' s at first' : '');
}
export function liveCaption(e: Play, t: number) {
  const f = e.fielding!;
  if (t < 0.28) return '';
  if (t >= f.call + 0.14) {
    if (f.solo || f.throws.at(-1)?.bag === 1) {
      const call = f.first <= f.call ? 'SAFE' : 'OUT';
      return (
        (e.result === 'Double play' ? 'Double play' : call) +
        ' · ' +
        Math.abs(f.first - f.call).toFixed(2) +
        ' s at first'
      );
    }
    return e.result + ' · ' + labels[f.zone];
  }
  for (const [i, leg] of f.throws.entries()) {
    if (t < leg.release) break;
    if (t < leg.caught) return (i ? 'Relay to ' : 'Throw to ') + bags[leg.bag];
    if (t < (f.throws[i + 1]?.release ?? Infinity))
      return (
        labels[leg.zone] +
        ' · ' +
        (leg.bag === 2 && f.throws[i + 1] ? 'Turn two' : leg.bag ? 'At ' + bags[leg.bag] : 'Cutoff')
      );
  }
  const move =
    t < f.pickup - 0.25
      ? f.air && t >= f.set
        ? 'Under it'
        : 'Tracking'
      : t < f.pickup + 0.24
        ? moves[f.style]
        : f.solo
          ? 'To the bag'
          : 'Transfer';
  return labels[f.zone] + ' · ' + move;
}

// Interpolate the live engine's samples, including the carom and final short step.
function incoming(f: FieldPlay, t: number) {
  const path = f.path;
  let i = 0,
    hi = path.length - 1;
  while (hi - i > 1) {
    const m = (hi + i) >> 1;
    if (path[m][0] <= t) i = m;
    else hi = m;
  }
  const a = path[i],
    b = path[i + 1];
  const u = clamp((t - a[0]) / (b[0] - a[0]));
  return v(mix(a[1], b[1], u), mix(a[2], b[2], u), mix(a[3], b[3], u));
}

// Accelerate from rest, run through a difficult play and shorten the last step
// when setting up under a fly. All positions are analytic for reverse scrubbing.
function route(from: V, to: V, start: number, end: number, t: number) {
  const duration = Math.max(0.04, end - start),
    dt = clamp(t - start, 0, duration);
  const ramp = Math.min(0.98, duration * 0.55),
    brake = Math.min(0.18, duration * 0.2);
  const speed = from.distanceTo(to) / (duration - (ramp + brake) / 2);
  const distance =
    speed *
    (dt < ramp
      ? (dt * dt) / (2 * ramp)
      : dt - ramp / 2 - Math.max(0, dt - duration + brake) ** 2 / (2 * brake));
  const direction = to.clone().sub(from).normalize();
  return {
    point: from.clone().addScaledVector(direction, distance),
    direction,
    distance,
    weight: clamp(speed / 20) * ease(0, ramp, dt) * (1 - ease(duration - brake, duration, dt)),
  };
}

function gather(p: Pose, at: number, t: number, leg?: FieldThrow) {
  // Bring both hands together at the sternum. From the exchange until
  // release the ball rides the throwing hand through the arm slot.
  const open = leg ? leg.release - Math.min(0.33, (leg.release - at) * 0.56) : Infinity;
  const pull = ease(at, open, t);
  const face = v(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  const chest = p.shoulders
    .clone()
    .addScaledVector(face, 0.81)
    .add(v(0, -0.57, 0));
  p.hands[1].lerp(chest, pull);
  p.hands[0].lerp(chest, pull);
  p.gloveClose = ease(at, at + 0.07, t);
  if (!leg || t <= open) return limitReach(p);
  const cock = ease(open, leg.release - 0.12, t);
  const fire = ease(leg.release - 0.14, leg.release, t);
  const follow = ease(leg.release, leg.release + 0.32, t);
  const across = side(face);
  p.gloveClose = 1 - cock;
  // Flip a short 3–1 underhand instead of winding up for a full throw.
  if (leg.zone === 8 && p.hip.distanceTo(firstBase) < 42) {
    const [arm] = shouldersOf(p);
    const low = arm
      .clone()
      .addScaledVector(face, -0.48)
      .add(v(0, -1.76, 0));
    low.lerp(
      arm
        .clone()
        .addScaledVector(face, 1.63)
        .add(v(0, -0.83, 0)),
      fire,
    );
    low.y += 1.04 * follow;
    p.hands[0].lerp(low, cock);
    p.elbows[0].lerp(
      arm
        .clone()
        .addScaledVector(face, fire - 0.54)
        .add(v(0, -0.89, 0)),
      cock,
    );
    return limitReach(p);
  }
  p.yaw += -0.93 * cock + 1.18 * fire;
  const [arm, glove] = shouldersOf(p);
  const hand = arm.clone().addScaledVector(face, -1.15).addScaledVector(across, -0.67);
  hand.y += 1.24;
  hand.lerp(
    arm
      .clone()
      .addScaledVector(face, 1.73)
      .add(v(0, 1.02, 0)),
    fire,
  );
  hand.y += 0.66 * Math.sin(fire * Math.PI);
  hand.lerp(
    arm
      .clone()
      .addScaledVector(face, 0.78)
      .addScaledVector(across, 0.86)
      .add(v(0, -1.5, 0)),
    follow,
  );
  p.hands[0].lerp(hand, cock);
  p.hands[1].lerp(glove.addScaledVector(face, 1.35 - fire).add(v(0, -0.43 - fire, 0)), cock);
  p.elbows[0].lerp(arm.addScaledVector(across, -1.03).addScaledVector(face, fire), cock);
  p.feet[0].addScaledVector(face, -0.82 * cock + 1.72 * follow);
  p.feet[0].y += 0.74 * Math.sin(follow * Math.PI);
  p.feet[1].addScaledVector(face, 0.83 * cock);
  return limitReach(p);
}

function fielder(f: FieldPlay, t: number) {
  const target = incoming(f, f.pickup);
  const ground = target.clone().setY(0);
  const from = point(f.starts[f.zone]);
  const drive = ground.clone().sub(from).normalize();
  const next = f.throws[0];
  const aim = f.solo ? firstBase : next ? point(next.spot) : v();
  const out = aim.clone().sub(ground).normalize();
  const dt = t - f.pickup;
  const dive = f.style === 'dive',
    slide = f.style === 'slide';
  const low = dive || slide;
  const reach = ease(low ? -0.46 : -0.3, 0, dt);
  const recover = low ? (dive ? 1.22 : 0.86) : 0.34;
  const bend = reach * (1 - ease(dive ? 0.36 : 0.03, recover, dt));
  const gloveHeight = target.y;
  const rise = Math.max(0, gloveHeight - 6.04) * Math.max(0, 1 - (dt / 0.46) ** 2);
  const extend = dive
    ? 3.16
    : slide
      ? 2.4
      : gloveHeight < 2
        ? 1.73
        : gloveHeight > 5.8
          ? 0.44
          : 1.22;
  const plant = ground.clone().addScaledVector(drive, -extend).addScaledVector(side(drive), -0.48);
  const walk = route(from, plant, f.reaction, f.set, t);
  const turn = ease(0, Math.min(recover, (next?.release ?? Infinity) - f.pickup - 0.2), dt);
  let root = walk.point;
  const face = facing(
    facing(from.clone().negate(), drive, ease(f.reaction, Math.min(f.reaction + 0.27, f.set), t)),
    out,
    turn,
  );
  if (f.solo && dt > recover) {
    if (low) plant.addScaledVector(drive, 1.25);
    const running = route(
      plant,
      firstBase.clone().addScaledVector(out, -0.55),
      f.pickup + recover,
      f.call,
      t,
    );
    Object.assign(walk, running);
    root = running.point;
  } else if (low) {
    root.addScaledVector(drive, 1.25 * ease(0, 0.42, dt));
  }
  const crouch = clamp((3.1 - gloveHeight) / 2.4);
  // Land after the grab before pushing off the grass. Keep the pocket
  // locked to the incoming sample at the instant of possession.
  const height = dive
    ? Math.max(0.55, gloveHeight - 0.15 - 16.087 * Math.max(0, dt) ** 2)
    : slide
      ? 0.82
      : 2.57 - 1.16 * crouch;
  const lean = dive ? 1.675 : slide ? 1.39 : 0.24 + 1.31 * crouch;
  const p = body(
    root,
    face,
    mix(2.59, height, bend) + rise,
    mix(0.54, lean, bend),
    0.5 + 0.39 * bend,
  );
  steps(p, walk);
  for (const [i, foot] of p.feet.entries()) {
    foot.y += rise;
    if (low) {
      const legs = root
        .clone()
        .addScaledVector(drive, dive ? -2.55 : i ? 1.83 : -0.82)
        .addScaledVector(side(drive), i ? 0.51 : -0.52)
        .setY(dive ? 0.38 + 0.57 * Math.max(0, 1 - Math.abs(dt) / 0.35) : 0.23);
      foot.lerp(legs, bend);
      p.knees[i].lerp(
        legs
          .clone()
          .lerp(p.hip, 0.5)
          .add(v(0, dive ? -0.35 : 0.18, 0)),
        bend,
      );
    }
  }
  if (f.solo) p.feet[0].lerp(firstBase.clone().setY(0.375), ease(f.call - 0.17, f.call, t));
  p.look = yaw(facing(face, ground.clone().sub(root), 1 - turn));
  p.tilt = (0.45 * crouch - 0.41 * (1 - crouch)) * bend;
  if (f.air && dt < 0) {
    const ball = incoming(f, t).sub(p.shoulders);
    const tracking = ease(f.reaction, f.reaction + 0.32, t) * (1 - reach);
    p.look = yaw(facing(face, ball, tracking));
    p.tilt -= tracking * clamp(Math.atan2(ball.y, Math.hypot(ball.x, ball.z)), 0, 0.94);
  }
  p.gloveYaw = yaw(face);
  p.gloveRoll = 0.24 + 2.8 * crouch * bend;
  p.gloveTilt = -0.52 * crouch * bend;
  const pocket = target.clone();
  if (dt > 0)
    pocket.lerp(
      p.shoulders
        .clone()
        .addScaledVector(face, 0.85)
        .add(v(0, -0.57, 0)),
      ease(0, recover, dt),
    );
  p.hands[1].lerp(pocket, reach);
  p.elbows[1].addScaledVector(face, 0.67 * bend);
  return gather(p, f.pickup, t, next);
}

// Bend up the fair side of the line, finishing parallel to the runner.
// Use the engine's arrival even if the throw is delayed by a bobble.
function coverRoute(f: FieldPlay, set: V, t: number) {
  const from = point(f.starts[8]);
  const start = f.path[0][0] + 0.24;
  const end = f.cover_first!;
  const run = route(from, set, start, end, t);
  const u = clamp(run.distance / from.distanceTo(set));
  const bend = v(-4, 0, 9);
  run.point.addScaledVector(bend, u ** 3 * (1 - u) * 4);
  run.direction
    .copy(set)
    .sub(from)
    .addScaledVector(bend, 4 * u * u * (3 - 4 * u))
    .normalize();
  return run;
}

// When the first baseman stays home, peel off and return to the mound.
export function backupFirst(f: FieldPlay, t: number) {
  if (!f.cover_first || f.throws.some((leg) => leg.zone === 8)) return;
  const stop = Math.min(1.96, Math.max(1.15, f.pickup + 0.14));
  const at = point(f.starts[8]);
  const turn = at.clone().lerp(firstBase, (stop - 0.72) * 0.31);
  const walk = t < stop ? route(at, turn, 0.24, stop, t) : route(turn, at, stop, stop + 2.1, t);
  const look = facing(
    turn.clone().sub(at),
    at.clone().sub(turn),
    ease(stop - 0.23, stop + 0.32, t),
  );
  const pose = body(walk.point, look, 2.68, 0.38, 0.52);
  steps(pose, walk);
  pose.look = yaw(firstBase.clone().sub(walk.point));
  return { pose, blend: ease(0.18, 0.61, t) * (1 - ease(stop + 1.85, stop + 2.55, t)) };
}

function receiver(f: FieldPlay, i: number, t: number) {
  const leg = f.throws[i],
    next = f.throws[i + 1];
  const from = i ? point(f.throws[i - 1].spot) : incoming(f, f.pickup).setY(0);
  const bag = point(leg.spot),
    toward = from.sub(bag).normalize();
  const start = point(f.starts[leg.zone]);
  const set = bag.clone().addScaledVector(toward, 0.79).addScaledVector(side(toward), -0.37);
  const walk =
    leg.zone === 8 && f.cover_first
      ? coverRoute(f, set, t)
      : route(start, set, 0.24, leg.caught - 0.21, t);
  const plant = ease(leg.caught - 0.43, leg.caught - 0.06, t);
  const turn = next ? ease(leg.caught, next.release - 0.2, t) : 0;
  const approachFace = facing(
    walk.direction,
    toward,
    ease(leg.caught - 0.71, leg.caught - 0.19, t),
  );
  const face = next ? facing(approachFace, point(next.spot).sub(bag), turn) : approachFace;
  const stretch =
    leg.bag === 1 && leg.zone !== 8
      ? plant * (1 - ease(leg.caught + 0.11, leg.caught + 0.6, t))
      : 0;
  const swipe =
    leg.bag === 4
      ? ease(leg.caught, leg.caught + 0.16, t) * (1 - ease(leg.caught + 0.49, leg.caught + 0.94, t))
      : 0;
  const p = body(
    walk.point.addScaledVector(toward, stretch * 1.23),
    face,
    2.6 - 0.64 * stretch - 1.12 * swipe,
    0.53 + 0.66 * stretch + 0.96 * swipe,
    0.61,
  );
  steps(p, walk);
  if (leg.bag && leg.bag !== 4) p.feet[0].lerp(bag.clone().setY(0.375), plant * (1 - turn));
  p.feet[1].addScaledVector(toward, 1.55 * stretch);
  const glove = shouldersOf(p)[1]
    .addScaledVector(toward, 1.48 + 0.5 * stretch)
    .add(v(0, -0.36 + 0.48 * stretch, 0))
    .lerp(v(-0.8, 0.6, -0.68), swipe);
  p.hands[1].lerp(glove, plant);
  p.gloveRoll = 0.24 + 2.6 * swipe;
  p.gloveYaw = yaw(face);
  return gather(p, leg.caught, t, next);
}

const endpoints = new WeakMap<FieldThrow, { from: V; to: V }>();
export function liveBall(f: FieldPlay, t: number) {
  if (t < f.pickup) return incoming(f, t);
  for (const [i, leg] of f.throws.entries()) {
    const owner = (s: number) => (i === 0 ? fielder(f, s) : receiver(f, i - 1, s));
    if (t < leg.release) {
      const held = owner(t);
      const at = i ? f.throws[i - 1].caught : f.pickup;
      const span = Math.min(0.33, (leg.release - at) * 0.56);
      return held.hands[t < leg.release - span ? 1 : 0].clone();
    }
    if (t < leg.caught) {
      if (!endpoints.has(leg))
        endpoints.set(leg, {
          from: owner(leg.release).hands[0],
          to: receiver(f, i, leg.caught).hands[1],
        });
      const { from, to } = endpoints.get(leg)!;
      return throwPoint(leg, from, to, t);
    }
  }
  return (f.throws.length ? receiver(f, f.throws.length - 1, t) : fielder(f, t)).hands[1].clone();
}

export function liveFrame(f: FieldPlay, t: number) {
  const players = [
    { zone: f.zone, pose: fielder(f, t) },
    ...f.throws.map((leg, i) => ({ zone: leg.zone, pose: receiver(f, i, t) })),
  ];
  const atFirst = f.solo || f.throws.at(-1)?.bag === 1;
  const umpire = atFirst
    ? callAtFirst({ caught: f.call, call: f.call + 0.14, safe: f.first <= f.call }, t)
    : null;
  return { players, umpire, ball: liveBall(f, t) };
}
