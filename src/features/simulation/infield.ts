import { basePlan } from './baserunning.ts';
import { v, type V } from './diamond3d.ts';
import { arrival, clamp, ease, endTime, mix } from './motion.ts';
import { battedPoint } from './play3d.ts';
import { firstBase, firstTouch } from './runner.ts';
import type { Pitch, Play } from './types';

const positions = [
  { label: '3B', number: 5, bearing: -36, depth: 103 },
  { label: 'SS', number: 6, bearing: -13, depth: 131 },
  { label: '2B', number: 4, bearing: 13, depth: 131 },
  { label: '1B', number: 3, bearing: 36, depth: 103 },
];

function radial(angle: number) {
  const radians = (angle * Math.PI) / 180;
  return v(Math.sin(radians), 0, -Math.cos(radians));
}

export const firstStart = radial(36).multiplyScalar(103);
export const umpiresSpot = firstBase.clone().add(v(6.6, 0, -3.25));

// WASM provides the result and the air samples, but no possession timestamps.
// Reconstruct the intervening action on a clock relative to contact, in feet.
function buildPlay(event: Play) {
  const pitch = event.pitch;
  const f = pitch?.flight;
  if (!pitch || !f || f.homer || f.angle >= 9) return;
  const safe =
    event.result === 'Single' &&
    (event.scenario === 'Infield single' ||
      (f.ev < 67 && f.distance < 80 && Math.abs(f.spray) < 24));
  if (event.result !== 'Groundout' && !safe) return;
  const zone = f.spray < -25 ? 0 : f.spray < 0 ? 1 : f.spray < 25 ? 2 : 3;
  const position = positions[zone];
  const solo = zone === 3;
  const ray = radial(f.spray);
  const startingPoint = radial(position.bearing).multiplyScalar(position.depth);
  const range = solo
    ? 104
    : clamp(position.depth - 25 + (f.ev - 72) * 0.28, position.depth - 34, position.depth - 12);
  const spot = ray
    .clone()
    .multiplyScalar(range)
    .add(v(pitch.x, 0, 0));
  // Shade toward the spray lane before the pitch if the normal alignment
  // would require an impossible charge. Preserve the engine's spray direction.
  const start = startingPoint.sub(spot).clampLength(0, 24).add(spot);
  const toFirst = firstBase.clone().sub(spot).normalize();
  const gap = spot.distanceTo(firstBase);
  const airTime = clamp((gap - 7.1) / 116, 0.42, 1.28);
  const exchange = 0.76;
  const close = event.scenario === 'Close out';
  const rollTime = Math.max(0, range - f.distance) / (Math.max(36, f.ev) * 0.81);
  const normalPickup = clamp(f.hang + rollTime, 1.34, 2.24);
  const pickup = solo
    ? Math.min(normalPickup, firstTouch - 0.6 - gap / 19)
    : safe || close
      ? firstTouch + (safe ? 0.09 : -0.075) - exchange - airTime
      : Math.min(normalPickup, firstTouch - 0.13 - exchange - airTime);
  const transfer = pickup + 0.27;
  const release = pickup + exchange;
  const caught = solo ? transfer + gap / 19 : release + airTime;
  const call = (safe ? firstTouch : caught) + 0.18;
  const finish = Math.max(firstTouch, caught) + 1.07;
  const notation = solo ? '3U' : position.number + '–3';
  return {
    pitch,
    safe,
    zone,
    solo,
    notation,
    label: position.label,
    ray,
    range,
    start,
    spot,
    toFirst,
    pickup,
    transfer,
    release,
    caught,
    call,
    finish,
  };
}

export type GroundPlay = NonNullable<ReturnType<typeof buildPlay>>;
const plans = new WeakMap<Play, GroundPlay | undefined>();
export function groundPlay(event?: Play) {
  if (!event || event.fielding) return;
  if (!plans.has(event)) plans.set(event, buildPlay(event));
  return plans.get(event);
}

export function clipTiming(event: Play) {
  const p = event.pitch;
  const at = p ? arrival(p) : 0;
  const plan = groundPlay(event);
  const bases = basePlan(event);
  if (event.pickoff) {
    const { tag, back, error, caught } = event.pickoff;
    const reveal = (error ? caught : tag) + 0.14;
    return { reveal, end: Math.max(tag + (event.outs >= 3 ? 1.15 : 3.55), back + 1, bases?.end ?? 0) };
  }
  if (event.fielding) {
    const f = event.fielding;
    const reveal = f.call + 0.14;
    const end = Math.max(reveal + 1.04, bases?.end ?? 0);
    return { reveal: at + reveal, end: at + end };
  }
  if (plan)
    return {
      reveal: at + plan.call,
      end:
        at +
        Math.max(
          plan.finish,
          ...(bases?.routes ?? []).filter((r) => r.from > 0).map((r) => r.finish + 0.5),
        ),
    };
  const focus = bases?.focus;
  const decision = focus && (focus.steal || focus.out || focus.tag) ? focus.touch : 0;
  const hold = focus?.tag && focus.to === 4 ? at + decision + 1.18 : 0;
  return { reveal: at + decision, end: Math.max(p && bases?.routes.some(r => !r.moving) ? at + 1.55 : 0, p ? endTime(p) : 0, at + (bases?.end ?? 0), hold) };
}

export function fieldCaption(plan: GroundPlay, t: number) {
  if (t < 0.32) return '';
  if (t >= plan.call) return plan.safe ? 'SAFE · Infield single' : 'OUT · ' + plan.notation;
  if (t >= plan.caught) return 'At first';
  if (plan.solo && t >= plan.pickup) return '1B · To the bag';
  if (t >= plan.release) return 'Throw to first';
  if (t >= plan.pickup) return plan.label + ' · Transfer';
  return plan.label + ' · Ground ball';
}

// Retain the sampled airborne path. A hard low liner may reach the
// infielder before the first bounce. Solve that instant along its path.
function crossingTime(p: Pitch, range: number) {
  const f = p.flight!;
  if (f.distance <= range) return f.hang;
  const i = f.path.findIndex(([r]) => r >= range);
  if (i < 1) return f.hang;
  const from = (i - 1) * 0.16;
  return (
    from +
    (Math.min(0.16, f.hang - from) * (range - f.path[i - 1][0])) / (f.path[i][0] - f.path[i - 1][0])
  );
}

export function groundPoint(plan: GroundPlay, t: number) {
  const { pitch, ray, range, pickup } = plan;
  const f = pitch.flight!;
  const direct = f.distance >= range;
  const air = crossingTime(pitch, range);
  const bounce = direct ? pickup : Math.min(air, pickup - 0.05);
  const point = battedPoint(pitch, Math.min(air, (t * air) / Math.max(0.0001, bounce)));
  if (!direct && t > bounce) {
    const u = clamp((t - bounce) / (pickup - bounce));
    const distance = mix(f.distance, range, u * (1 + 0.32 * (1 - u)));
    const hop = Math.abs(Math.sin((t - bounce) * 10.4)) * Math.exp(-1.9 * (t - bounce));
    point
      .copy(ray)
      .multiplyScalar(distance)
      .add(v(pitch.x, 0.13 + hop * 1.23, 0));
  }
  point.y = mix(point.y, 0.49, ease(pickup - 0.21, pickup, t));
  return point;
}

export function throwPoint(
  plan: Pick<GroundPlay, 'release' | 'caught'>,
  from: V,
  to: V,
  t: number,
) {
  const duration = plan.caught - plan.release;
  const u = clamp((t - plan.release) / duration);
  const point = from.clone().lerp(to, u);
  point.y += 16.087 * duration ** 2 * u * (1 - u);
  return point;
}
