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

export function matchup(clubs: Team[], game: Game, event?: Play) {
  const side = event?.side ?? game.side;
  const offense = game.sides[side];
  const defense = game.sides[1 - side];
  const pitcherIndex = event?.pitcher ?? defense.pitcher;
  const pitcher = clubs[1 - side].arms[pitcherIndex];
  const batter = clubs[side].bats[event?.batter ?? offense.order[offense.current]];
  const southpaw = pitcher.hand === 'L';
  const batsLeft = batter.hand === 'L' || (batter.hand === 'S' && !southpaw);
  return { side, pitcher, pitcherIndex, batter, southpaw, batsLeft };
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

export function ballAfterContact(p: Pitch, seconds: number, batsLeft: boolean): Point {
  const [x, y] = target(p);
  const f = p.flight;
  // Foul balls have no measured spray or launch data.
  if (!f)
    return [x + (batsLeft ? -1 : 1) * seconds * 1150, y - 1800 * seconds + 600 * seconds ** 2];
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
