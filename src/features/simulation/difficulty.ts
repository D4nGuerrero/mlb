import { clamp } from './motion.ts';

export const difficulties = ['Realistic', 'Easy', 'Arcade'] as const;
export type Difficulty = (typeof difficulties)[number];

// Matches contact::Difficulty. The handle, bat length, swing speed and pitch
// trajectory are independent of this radius and reaction-time multiplier.
export function assistance(level: Difficulty = 'Realistic') {
  return level === 'Arcade' ? 2 : level === 'Easy' ? 1.5 : 1;
}

// Time relative to plate crossing. Linearly increase real time per pitch
// second from 120 to 40 ms out, then hold it constant for the Rust sweep.
// Integrating the ramp keeps both motion and velocity continuous at its ends.
const zone = 0.04;
const ramp = 0.08;
export function realSeconds(t: number, rate: number, level?: Difficulty) {
  const extra = assistance(level) - 1;
  if (!extra) return t / rate;
  const u = clamp(-t - zone, 0, ramp);
  return (t + extra * (Math.max(t, -zone) - u + (u * u) / (2 * ramp))) / rate;
}

// Exact inverse of realSeconds. No frame-size dependence when advancing
// across the ramp, or when placing the blue swing cue before it.
export function pitchSeconds(seconds: number, rate: number, level?: Difficulty) {
  const t = seconds * rate;
  const factor = assistance(level);
  if (factor === 1) return t;
  if (t >= -zone * factor) return t / factor;
  const extra = factor - 1;
  const distance = -t - zone * factor;
  if (distance >= ramp * (1 + extra / 2)) return t + extra * (zone + ramp / 2);
  return (
    -zone - (2 * distance) / (factor + Math.sqrt(factor * factor - (2 * extra * distance) / ramp))
  );
}

// The wide modes leave the knob and grip alone. Scale the measured rings
// progressively through the taper, then use the full width at the shoulder.
export function barrelWeight(d: number) {
  return clamp((d - 0.59407) / (1.84249 - 0.59407));
}
