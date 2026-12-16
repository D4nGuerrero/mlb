import type { Pitch, Team, Game, Play } from './types';
import { pocketDepth } from './homePlate.ts';

export type Point = [number, number];
export const mound: Point = [226, 487];
export const plate: Point = [690, 352];
export const plateScale = 48;
export const release = 1.42;
export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerp = (a: Point, b: Point, t: number): Point => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
];
export function ease(from: number, to: number, t: number) {
  const u = clamp((t - from) / (to - from));
  return u * u * (3 - 2 * u);
}

export function noDoubt(pitch: Pitch | null) {
  const f = pitch?.flight;
  return !!f?.homer && f.distance >= f.fence + 40;
}

export function driveReaction(pitch: Pitch | null, time: number) {
  const f = pitch?.flight;
  if (!pitch || !f || !(f.homer || (f.ev >= 99 && f.angle >= 18 && f.distance >= f.fence - 6)))
    return 0;
  const age = time - arrival(pitch) - (pitch.impact?.time ?? 0);
  return ease(0, 0.32, age) * (1 - ease(1.1, 1.75, age));
}

export function matchup(clubs: Team[], game: Game, event?: Play) {
  const side = event?.side ?? game.side;
  const offense = game.sides[side];
  const defense = game.sides[1 - side];
  const pitcherIndex = event?.pitcher ?? defense.pitcher;
  const pitcher = clubs[1 - side].arms[pitcherIndex];
  const index = event?.batter ?? offense.order[offense.current];
  const batter = clubs[side].bats[index];
  const slot = offense.order.indexOf(index);
  const onDeck = offense.order[((slot < 0 ? offense.current : slot) + 1) % offense.order.length];
  const southpaw = pitcher.hand === 'L';
  const batsLeft = batter.hand === 'L' || (batter.hand === 'S' && !southpaw);
  return { side, pitcher, pitcherIndex, batter, onDeck, southpaw, batsLeft };
}

// Seconds from first move. Approximate six feet of extension and speed loss to the plate.
export const flightTime = (pitch: Pitch) => 54.5 / (Math.max(40, pitch.mph) * 1.46667 * 0.95);
export const arrival = (pitch: Pitch) => release + flightTime(pitch);
// Travel from the plate to the catcher's pocket, in seconds.
export const pocketTime = (pitch: Pitch) => (flightTime(pitch) * pocketDepth) / 54.5;
export function reachesMitt(p: Pitch | null, missed: boolean) {
  return !!p && !p.flight && !missed && p.call !== 'Foul' && p.call !== 'Hit by pitch';
}
export function catchSqueeze(p: Pitch | null, missed: boolean, t: number) {
  if (!p || !reachesMitt(p, missed)) return 0;
  const caught = pocketTime(p);
  return ease(caught, caught + 0.076, t);
}
export const flightDuration = (pitch: Pitch) => Math.min(pitch.flight?.hang ?? 0, 3.6);
export const endTime = (pitch: Pitch) =>
  arrival(pitch) +
  (pitch.flight
    ? Math.max(2.24, flightDuration(pitch) + (pitch.flight.homer ? 1.68 : 0.31))
    : 0.85);

export function flightRate(p: Pitch) {
  return p.flight && p.flight.hang > 0 ? p.flight.hang / flightDuration(p) : 1;
}

// The home run call uses the same compressed clock as the ball in the renderer.
export function fenceTime(p: Pitch) {
  const f = p.flight;
  if (!f) return Infinity;
  const index = f.path.findIndex(([x]) => x >= f.fence);
  if (index < 1) return arrival(p) + flightDuration(p);
  const start = (index - 1) * 0.16;
  const [a] = f.path[index - 1],
    [b] = f.path[index];
  return (
    arrival(p) +
    (start + (Math.min(0.16, f.hang - start) * (f.fence - a)) / (b - a)) / flightRate(p)
  );
}

// Intersect the descending ball with the approximate rake of the three decks.
// Time is on the broadcast clock, including a controlled swing's contact offset.
export function seatsTime(p: Pitch) {
  const f = p.flight;
  if (!f?.homer) return Infinity;
  const contact = arrival(p) + (p.impact?.time ?? 0);
  const wall = f.wall_height ?? 10;
  const clearance = ([range, y]: Point) => y - clamp(wall + (range - f.fence - 1) * 1.9, wall, wall + 56);
  for (let i = 1; i < f.path.length; i++) {
    const end = f.path[i];
    if (end[0] < f.fence || clearance(end) > 0) continue;
    const prev = f.path[i - 1];
    let lo = 0,
      hi = 1;
    for (let j = 0; j < 10; j++) {
      const mid = (lo + hi) / 2;
      const point = lerp(prev, end, mid);
      if (point[0] < f.fence || clearance(point) > 0) lo = mid;
      else hi = mid;
    }
    const seconds = mix((i - 1) * 0.16, Math.min(i * 0.16, f.hang), hi);
    return contact + seconds / flightRate(p);
  }
  return contact + flightDuration(p);
}

// Center-field camera. Statcast x is positive to the catcher's right.
export const target = (p: Pitch): Point => [
  plate[0] - p.x * plateScale,
  plate[1] - Math.max(0.12, p.z) * plateScale,
];

export function pitchPosition(p: Pitch, start: Point, u: number): Point {
  const end = target(p);
  // Perspective divide for the change of scale between rubber and plate.
  const scale = 1 / mix(1 / 67, 1 / plateScale, u);
  const [x, y] = lerp(start, end, (u * scale) / plateScale);
  const bend = u * (1 - u) * scale;
  const drop = 16.087 * flightTime(p) ** 2 - p.dz;
  return [x + p.dx * bend, y - drop * bend];
}

// Feet from the plate, +Z back toward the catcher. A foul can skip in
// the dirt before reaching the screen. Keep the same path in both renderers.
// Only retrieve balls that reach the dirt on the field side of the
// backstop. High fouls in the seats leave the supply of playable balls.
export function looseFoul(p: Pitch, batsLeft: boolean) {
  const age = 0.85 - (p.impact?.time ?? 0);
  const [x, y, z] = foulPoint(p, age, batsLeft);
  if (y > 2 || Math.abs(x) > 44 || z > 48 || z < -19 || z < -Math.abs(x)) return;
  const [px, , pz] = foulPoint(p, age - 0.05, batsLeft);
  // A short roll, arrested by the screen or side padding.
  const endX = clamp(x + 4 * (x - px), -46, 46);
  const endZ = clamp(z + 4 * (z - pz), -20, 48 - Math.max(0, Math.abs(endX) - 18) * 0.75);
  return { start: [x, y, z] as const, end: [endX, 0.121, endZ] as const };
}

export function foulPoint(p: Pitch, age: number, batsLeft: boolean): [number, number, number] {
  const seed = Math.sin(p.spin * 0.977 + p.mph * 15.3 + p.dx) * 9327;
  const u = seed - Math.floor(seed);
  const [x, y, z] = p.impact?.point ?? [p.x, p.z, 0];
  const [vx, vy, vz] = p.impact?.velocity ?? [
    (batsLeft ? 1 : -1) * (u - 0.42) * 152,
    68 * u - 8,
    33 + u * 52,
  ];
  const g = 32.174;
  let height = Math.max(0.121, y),
    vertical = vy,
    remaining = Math.max(0, age),
    distance = 0,
    speed = 1;
  for (let i = 0; i < 5 && remaining > 0; i++) {
    const fall = (vertical + Math.sqrt(vertical ** 2 + 2 * g * (height - 0.121))) / g;
    const t = Math.min(remaining, fall);
    distance += t * speed;
    remaining -= t;
    height = Math.max(0.121, height + (vertical - 0.5 * g * t) * t);
    if (remaining <= 0) break;
    height = 0.121;
    vertical = (g * t - vertical) * 0.42;
    speed *= 0.74;
  }
  distance += remaining * speed;
  return [x + vx * distance, height, z + vz * distance];
}

export function ballAfterContact(p: Pitch, seconds: number, batsLeft: boolean): Point {
  const [x] = target(p);
  const f = p.flight;
  if (!f) {
    const [a, b, z] = foulPoint(p, seconds - (p.impact?.time ?? 0), batsLeft);
    const scale = plateScale / Math.max(0.45, 1 + z / 190);
    return [plate[0] - scale * (a - 0.115 * z), plate[1] - scale * (b + z * 0.05)];
  }
  // The engine traces an air sample every 0.16 seconds plus a final partial step.
  const time = Math.min(f.hang, seconds);
  const i = Math.max(0, Math.min(Math.floor(time / 0.16), f.path.length - 2));
  const a = f.path[i],
    b = f.path[i + 1];
  const dt = Math.min(0.16, f.hang - i * 0.16);
  const [range, height] = lerp(a, b, clamp((time - i * 0.16) / Math.max(0.00001, dt)));
  const afterBounce = Math.max(0, seconds - f.hang);
  const distance = range + afterBounce * f.ev * 1.05;
  const angle = (f.spray * Math.PI) / 180;
  const forward = distance * Math.cos(angle);
  const scale = plateScale / Math.max(0.45, 1 - forward / 190);
  const lift = height + (p.z - f.path[0][1]) * (1 - time / f.hang);
  return [
    x - scale * (distance * Math.sin(angle) + forward * 0.115),
    plate[1] +
      scale *
        (forward * 0.05 -
          lift -
          0.48 * Math.abs(Math.sin(afterBounce * 19)) * Math.exp(-4 * afterBounce)),
  ];
}
