import { clamp, ease, mix } from './motion.ts';
import { assistance, type Difficulty } from './difficulty.ts';
import type { Aim, StickKey } from './types';

const rest = -0.86;
const load = -0.402,
  gatherEnd = -0.19,
  launch = -0.12;
const gatherSpeed = 3.9,
  launchSpeed = 2.15,
  throughSpeed = 1.36;
// Ideal full flick starting from the loaded pose, in real seconds.
export const flickLead = (phase: number) =>
  (gatherEnd - load) / gatherSpeed +
  (Math.min(launch, phase) - gatherEnd) / launchSpeed +
  Math.max(0, phase - launch) / throughSpeed;
const dead = (n: number) => Math.sign(n) * clamp((Math.abs(n) - 0.11) / 0.89);
const approach = (a: number, b: number, step: number) => a + clamp(b - a, -step, step);

export function sticks(axes: readonly number[]) {
  return {
    x: dead(axes[0] ?? 0) * 1.43,
    y: 2.5 - dead(axes[1] ?? 0) * 1.72,
    tilt: dead(axes[2] ?? 0) * 0.24,
    forward: -dead(axes[3] ?? 0),
  };
}

export function newSwing(rate: number) {
  const aim: Aim & { track: StickKey[] } = {
    x: 0,
    y: 2.5,
    offset: 0,
    tilt: 0,
    rate,
    checked: true,
    track: [],
  };
  return { aim, loaded: false, started: false, crossed: false, drive: 0 };
}
export type StickSwing = ReturnType<typeof newSwing>;

// Recording is on the real bat clock, even if the pitcher is slowed down.
// Center after pullback is a stationary check, about 60 ms before contact.
// Limit the joints' slew, never periodically advance a held stick.
export function recordStick(s: StickSwing, clock: number, axes: readonly number[]) {
  const input = sticks(axes);
  const { aim } = s;
  const prev = aim.track.at(-1);
  if (prev && clock <= prev[0]) return;
  const dt = prev ? clock - prev[0] : 0;
  const old = prev?.[1] ?? rest;
  const f = input.forward;
  if (f <= -0.53) s.loaded = true;
  const x = prev ? approach(prev[2], input.x, dt * 14) : input.x;
  const y = prev ? approach(prev[3], input.y, dt * 16) : input.y;
  const tilt = prev ? approach(prev[4], input.tilt, dt * 3) : input.tilt;
  let phase = rest;
  if (s.loaded) {
    if (f > -0.47) s.started = true;
    // A fast flick can spring back to center before the arms catch up.
    // Only latch after the stick clears the contact sector. A partial
    // movement remains directly reversible and can be held indefinitely.
    if (f > 0.7) s.drive = Math.max(s.drive, f);
    const forward = s.drive || f;
    const goal = !s.started
      ? load
      : forward <= 0
        ? -0.06 + 0.342 * forward
        : forward <= 0.68
          ? -0.06 + (forward * 0.06) / 0.68
          : (forward - 0.68) * 0.3;
    const gather = Math.min(goal, gatherEnd);
    const maxRate = old < launch ? launchSpeed : throughSpeed;
    phase =
      old < gather ? Math.min(gather, old + dt * gatherSpeed) : approach(old, goal, dt * maxRate);
  }
  if (phase > -0.026) aim.checked = false;
  if (!s.crossed) {
    aim.x = x;
    aim.y = y;
    aim.tilt = tilt;
    if (prev && old < 0 && phase >= 0) {
      const u = -old / (phase - old);
      aim.offset = mix(prev[0], clock, u);
      aim.x = mix(prev[2], x, u);
      aim.y = mix(prev[3], y, u);
      aim.tilt = mix(prev[4], tilt, u);
      s.crossed = true;
    } else aim.offset = clock - phase / throughSpeed;
  }
  aim.track.push([clock, phase, x, y, tilt]);
}

// Use the same piecewise linear motion for drawing, the 1 ms contact sweep
// and replay. Only finish a committed swing after input capture has ended.
export function sampleStick(track: StickKey[], clock: number, finish = false): StickKey {
  let lo = 0,
    hi = track.length - 1;
  const last = track[hi];
  if (!last || clock < track[0][0]) return [clock, rest, 0, 2.5, 0];
  if (clock >= last[0]) {
    if (!finish) return last;
    const dt = clock - last[0];
    const phase =
      last[1] > -0.026 ? Math.min(0.41, last[1] + dt) : approach(last[1], rest, dt * 1.6);
    return [clock, phase, last[2], last[3], last[4]];
  }
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (track[mid][0] <= clock) lo = mid;
    else hi = mid;
  }
  const a = track[lo],
    b = track[hi],
    u = (clock - a[0]) / (b[0] - a[0]);
  return [clock, mix(a[1], b[1], u), mix(a[2], b[2], u), mix(a[3], b[3], u), mix(a[4], b[4], u)];
}

export function batSlope(y: number, tilt = 0) {
  // Side and center-field views put the grip about a foot above the
  // sweet spot on the reference high strike. Soften the lift on low balls.
  const hands = 3.43 - 0.49 * clamp(2.5 - y, -0.85, 1.45) + 0.37 * ease(1.65, 3.07, y);
  return Math.asin(clamp((y - hands) / 2.05, -0.79, 0.25)) + tilt;
}

export function swingVerdict(aim: Aim, hit: boolean, difficulty?: Difficulty) {
  if (aim.checked && !hit) {
    return aim.track?.some((key) => key[1] > -0.19) ? 'Check swing' : 'Taken';
  }
  const ms = Math.round(aim.offset * 1000) / assistance(difficulty);
  return ms < -45
    ? 'Too early'
    : ms < -12
      ? 'Early'
      : ms <= 12
        ? 'On time'
        : ms <= 45
          ? 'Late'
          : 'Too late';
}
