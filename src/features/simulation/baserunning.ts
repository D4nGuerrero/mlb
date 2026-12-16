import { shouldersOf, type Pose } from './athlete.ts';
import { v } from './diamond3d.ts';
import { clamp, ease, flightDuration, mix } from './motion.ts';
import { firstBase } from './runner.ts';
import type { BasePath, Play, Game } from './types';

export const bases = [v(), firstBase, v(0, 0, -2 * firstBase.x), v(-firstBase.x, 0, -firstBase.x), v()];
const legs = bases.slice(1).map((bag, i) => bag.clone().sub(bases[i]).normalize());
const names = ['plate', 'first', 'second', 'third', 'home'];

function route(path: BasePath, event: Pick<Play, 'pitch' | 'result' | 'running' | 'fielding' | 'pickoff'>) {
  const { from, to, out } = path;
  const homer = event.result === 'Home run';
  const jog =
    homer || event.result === 'Pickoff error' ||
    ['Walk', 'Intentional walk', 'Hit by pitch', 'Catcher interference', 'Balk'].includes(
      event.result,
    );
  const steal = from === 1 && ['Stole second', 'Caught stealing'].includes(event.running);
  const tag =
    from > 0 &&
    to > from &&
    ['Sacrifice fly', 'Flyout', 'Lineout', 'Out at home'].includes(event.result);
  const check = event.pickoff;
  const pickoff = from === to && (out || check?.base === from);
  const moving = to !== from || pickoff;
  const through = from === 0 && to === 1 && !jog;
  const slide = moving && !jog && !pickoff && (to === 2 || to === 3 || tag);
  const lead = from === 0 ? 0 : check?.base === from ? check.lead : from === 3 ? 6 : steal ? 12 : from === 2 ? 12 : 10;
  const start = check && to > from ? check.tag + 0.42 :
    tag && event.pitch
      ? (event.fielding?.pickup ?? flightDuration(event.pitch))
      : steal
        ? -0.88
        : from === 0
          ? homer
            ? 0.5
            : 0.275
          : 0.14;
  const origin = 90 * from + (tag || (check && to > from) ? 0 : lead);
  const target = 90 * to;
  const speed = clamp(path.speed, 21, 31) * (jog ? 0.61 : 1);
  const ramp = from === 0 ? 1.36 : steal ? 0.74 : 0.94;
  // Brake along the final segment. At full speed a batter runs through
  // first, while on a slide the lead cleat finishes at the bag.
  const overrun = through ? 14 : to === 4 && !slide ? 6 : 0;
  const coast = slide ? 0.48 : through ? (2 * overrun) / speed : 0.82;
  const stop = target + overrun;
  const finish = !moving
    ? 0
    : pickoff
      ? check ? Math.max(check.tag, out ? check.tag : check.back) : 1.05
      : start + (stop - origin) / speed + (ramp + coast) / 2;
  const touch = finish - Math.sqrt((2 * overrun * coast) / speed);
  return {
    ...path,
    homer,
    steal,
    tag,
    pickoff,
    moving,
    through,
    slide,
    lead,
    start,
    origin,
    target,
    speed,
    ramp,
    coast,
    stop,
    finish,
    touch,
  };
}
export function waiting(bases: Game['bases']) {
  return bases.flatMap((b, i) =>
    b
      ? [
          route(
            { id: b.id, from: i + 1, to: i + 1, speed: 27, out: false },
            { result: '', running: '', pitch: null },
          ),
        ]
      : [],
  );
}
export type Route = ReturnType<typeof route>;

// A short speed-up after the fence shot keeps a four-base trot watchable.
// Route and pose calculations share the same clock, including in slow motion.
const clock = (r: Route, t: number) => (r.homer && t > 4 ? 4 + 1.75 * (t - 4) : t);
export const playback = (r: Route, t: number) => (r.homer && t > 4 ? 4 + (t - 4) / 1.75 : t);

function buildPlan(event: Play) {
  const routes = event.paths.map((path) => route(path, event));
  const moving = routes.filter((r) => r.moving);
  const focus =
    moving.find(
      (r) =>
        (r.tag && r.to === 4) ||
        r.steal ||
        r.out ||
        (event.scenario === 'First to third' && r.from === 1),
    ) ??
    moving.find((r) => r.from === 0) ??
    moving.at(-1);
  const end = Math.max(0, ...moving.map((r) => playback(r, r.finish) + 0.74));
  return { routes, focus, end };
}
type Plan = ReturnType<typeof buildPlan>;
const cache = new WeakMap<Play, Plan>();
export function basePlan(event?: Play) {
  if (!event?.paths?.length) return;
  if (!cache.has(event)) cache.set(event, buildPlan(event));
  return cache.get(event);
}
export function animated(event: Play) {
  return !!event.pitch || !!basePlan(event)?.focus;
}

function distance(r: Route, s: number) {
  if (r.pickoff) return r.origin - r.lead * ease(0.1, r.finish, s);
  if (!r.moving) return r.origin;
  if (s <= r.start) return r.origin + (r.tag ? r.lead * (1 - ease(0, r.start - 0.15, s)) : 0);
  if (s >= r.finish) return r.stop;
  if (s >= r.finish - r.coast) return r.stop - (r.speed * (r.finish - s) ** 2) / (2 * r.coast);
  const dt = s - r.start;
  return r.origin + r.speed * (dt < r.ramp ? (dt * dt) / (2 * r.ramp) : dt - r.ramp / 2);
}

// A cubic on each side of a turn matches the straight base lines and
// shares a tangent at the inside corner of the base. Distances are in feet.
function location(r: Route, d: number) {
  const leg = clamp(Math.floor(d / 90), r.from, Math.max(r.from, r.to - 1));
  const p = bases[leg].clone().addScaledVector(legs[leg], d - 90 * leg);
  const bag = Math.round(d / 90);
  const offset = d - 90 * bag;
  if (bag > r.from && bag < r.to && Math.abs(offset) < 29) {
    const tangent = legs[bag - 1].clone().add(legs[bag]).normalize();
    p.addScaledVector(tangent.sub(legs[leg]), offset * (1 - Math.abs(offset) / 29) ** 2);
  }
  return p;
}

export function progress(r: Route, t: number) {
  const s = clock(r, t),
    d = distance(r, s);
  const center = location(r, d);
  const forward = location(r, d + 0.05)
    .sub(location(r, d - 0.05))
    .normalize();
  const slide = r.slide
    ? ease(r.finish - 0.84, r.finish - 0.31, s) * (1 - ease(r.finish + 0.11, r.finish + 0.97, s))
    : 0;
  return { s, d, center, forward, slide };
}

// Preserve the first running cycle independently of future presentation styles.
export const runningAnimations = { 'original funny': originalFunny };
export const runnerPose = runningAnimations['original funny'];

function originalFunny(r: Route, t: number): Pose {
  const { s, d, center, forward, slide } = progress(r, t);
  if (r.tag || r.pickoff)
    forward.applyAxisAngle(
      v(0, 1, 0),
      Math.PI * (r.pickoff ? 1 : 1 - ease(r.start - 0.38, r.start + 0.1, s)),
    );
  const side = v(forward.z, 0, -forward.x);
  const yaw = Math.atan2(forward.x, forward.z);
  const velocity = Math.abs(distance(r, s + 0.025) - distance(r, s - 0.025)) / 0.05;
  const effort = clamp(velocity / 18) * (1 - slide);
  // Fit a whole number of steps into each 90-foot leg so a cleat lands on
  // every bag even when the player's speed changes the number of strides.
  const legTime = 90 / r.speed;
  const stride = (2 * legTime) / Math.round((2 * legTime) / (r.speed < 21 ? 0.57 : 0.46));
  const crossing = r.start + r.ramp / 2 + (90 * (r.from + 1) - r.origin) / r.speed;
  const cycle = (s - crossing) / stride;
  const swing = Math.sin(cycle * 2 * Math.PI) * effort;
  const hip = center.clone().addScaledVector(forward, -2.62 * slide);
  hip.y = mix(2.56 + effort * (0.13 - 0.13 * Math.cos(4 * Math.PI * cycle)), 0.51, slide);
  const lean = mix(0.64 - 0.26 * effort, -0.94, slide);
  const shoulders = hip
    .clone()
    .addScaledVector(forward, lean)
    .setY(hip.y + Math.sqrt(1.74 ** 2 - lean ** 2));
  const p: Pose = {
    hip,
    shoulders,
    yaw: yaw + 0.22 * swing,
    pelvisYaw: yaw - 0.14 * swing,
    look: yaw,
    tilt: 0.02 + 0.13 * slide,
    feet: [],
    knees: [],
    elbows: [],
    hands: [],
    shoes: [],
    shoePitch: [],
  };
  const sockets = shouldersOf(p);
  for (let i = 0; i < 2; i++) {
    const sign = i === 0 ? -1 : 1;
    const u = (((cycle + 0.5 * i + 0.13) % 1) + 1) % 1;
    const plant = s + (0.13 - u) * stride;
    const recovery = clamp((u - 0.26) / 0.74);
    const lift = Math.sin(Math.PI * recovery) * effort;
    const step = mix(distance(r, plant), distance(r, plant + stride), ease(0, 1, recovery));
    const foot = location(r, mix(d, step, effort))
      .addScaledVector(side, sign * (0.49 - 0.18 * effort))
      .addScaledVector(forward, -0.46 * lift)
      .setY(0.21 + lift * (1.03 + 0.33 * Math.cos(Math.PI * recovery)));
    const extended = hip
      .clone()
      .addScaledVector(side, sign * (i === 0 ? 0.28 : 0.81))
      .addScaledVector(forward, i === 0 ? 2.62 : 0.42)
      .setY(i === 0 ? 0.39 : 0.24);
    foot.lerp(extended, slide);
    if (slide === 0 && bases.some((b) => Math.hypot(b.x - foot.x, b.z - foot.z) < 1.06))
      foot.y += 0.16;
    const joint = hip
      .clone()
      .addScaledVector(side, sign * 0.294)
      .add(v(0, -0.119, 0));
    const offset = foot.clone().sub(joint).setY(0);
    const maxReach = Math.sqrt(Math.max(0, 2.9 ** 2 - (foot.y - joint.y) ** 2));
    if (offset.length() > maxReach) foot.addScaledVector(offset, maxReach / offset.length() - 1);
    p.feet.push(foot);
    p.knees.push(
      hip
        .clone()
        .addScaledVector(side, sign * (0.4 + (i === 1 ? 1.1 : 0) * slide))
        .addScaledVector(forward, 2.1)
        .setY(1.55),
    );
    p.shoes.push(yaw + (i === 1 ? slide * 1.65 : 0));
    p.shoePitch!.push(lift * (1.03 - 0.78 * recovery) - (i === 0 ? 1.22 : 0.34) * slide);
    const pump = -sign * swing;
    const elbow = sockets[i]
      .clone()
      .addScaledVector(side, sign * (0.17 + 0.46 * slide))
      .addScaledVector(forward, 0.77 * pump - 0.32)
      .add(v(0, -0.9, 0));
    const hand = elbow
      .clone()
      .addScaledVector(forward, 0.86 - 0.58 * slide)
      .addScaledVector(side, -0.22 * sign)
      .add(v(0, mix(-0.52, 0.38, effort) + 0.78 * pump + slide * (i === 0 ? 2 : 0.17), 0));
    const reach = hand.sub(sockets[i]).clampLength(0, 2.12);
    p.elbows.push(elbow);
    p.hands.push(reach.add(sockets[i]));
  }
  return p;
}

// Preserve the swing, bat drop and push out of the batter's box, then
// transfer to the same route solver used by runners already on base.
export function onBase(p: Pose, r: Route, t: number) {
  const blend = ease(0.58, 1.36, t);
  if (!blend) return p;
  const next = runnerPose(r, t);
  if (blend === 1) return next;
  const turn = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * blend;
  p.hip.lerp(next.hip, blend);
  p.shoulders.lerp(next.shoulders, blend);
  p.pelvisYaw = turn(p.pelvisYaw ?? p.yaw, next.pelvisYaw!);
  p.yaw = turn(p.yaw, next.yaw);
  p.look = turn(p.look, next.look);
  p.tilt = mix(p.tilt, next.tilt, blend);
  for (let i = 0; i < 2; i++) {
    for (const part of ['elbows', 'hands', 'knees', 'feet'] as const)
      p[part][i].lerp(next[part][i], blend);
    p.shoes[i] = turn(p.shoes[i], next.shoes[i]);
    if (p.shoeRoll) p.shoeRoll[i] *= 1 - blend;
    if (p.shoePitch) p.shoePitch[i] = mix(p.shoePitch[i], next.shoePitch![i], blend);
  }
  return p;
}

export function baseCaption(r: Route, t: number) {
  const { s, d, slide } = progress(r, t);
  const bag = names[r.to];
  if (t < -0.05 && !r.steal) return '';
  if (s >= r.touch) return r.out ? 'OUT · ' + bag : r.to === 4 ? 'Run scores' : 'SAFE · ' + bag;
  if (r.steal) return t < r.start ? '' : 'Stealing second';
  if (r.tag && t < r.start) return 'Tagging up at ' + names[r.from];
  if (r.pickoff) return 'Back to ' + names[r.from];
  if (slide > 0) return 'Sliding into ' + bag;
  const corner = Math.round(d / 90);
  if (corner > r.from && corner < r.to && Math.abs(d - corner * 90) < 21)
    return 'Rounding ' + names[corner];
  if (r.through) return 'Running through first';
  return 'Heading ' + (r.to === 4 ? 'home' : 'to ' + bag);
}
