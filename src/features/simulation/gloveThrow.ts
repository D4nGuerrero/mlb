import { armLength, hinge, shouldersOf, type Pose } from './athlete.ts';
import { v } from './diamond3d.ts';
import { clamp, ease } from './motion.ts';

// Mound-local feet. Key the release to contact, independent of render cadence.
// A hard downward throw, a short rebound, then a skid down the mound.
export function throwGlove(p: Pose, age: number, left: boolean) {
  if (age < 0.26) return;
  const sign = left ? -1 : 1;
  const arm = left ? 0 : 1;
  const socket = shouldersOf(p)[arm];
  const wrist = p.hands[arm];
  const origin = v(0.78 * sign, 3.12, 7.56);
  const t = age - 0.5;
  wrist.lerp(v(1.14 * sign, 4.87, 6.71), ease(0.26, 0.42, age));
  wrist.lerp(origin, ease(0.42, 0.5, age));
  wrist.lerp(v(0.26 * sign, 1.94, 6.73), ease(0, 0.13, t));
  wrist.lerp(v(0.44 * sign, 2.12, 6.16), ease(0.13, 0.56, t));
  wrist
    .sub(socket)
    .clampLength(0, 2 * armLength - 0.001)
    .add(socket);
  p.elbows[arm] = hinge(socket, wrist, v(2 * sign, 3.37, 6.05), armLength);
  if (t < 0) return;
  const floor = -0.84 + 0.32;
  const hit = (Math.sqrt(17 ** 2 + 4 * 16.087 * (origin.y - floor)) - 17) / (2 * 16.087);
  const bounce = Math.max(0, t - hit);
  const travel = Math.min(hit, t) + 0.13 * (1 - Math.exp(-6 * bounce));
  const position = origin.clone().addScaledVector(v(sign * 2.2, 0, 9.8), travel);
  position.y =
    Math.max(floor, origin.y - 17 * t - 16.087 * t * t) +
    Math.max(0, 4.1 * bounce - 16.087 * bounce * bounce);
  p.thrownGlove = { position, spin: (Math.PI * 1.4 - 0.32) * clamp(travel / (hit + 0.13)) };
}
