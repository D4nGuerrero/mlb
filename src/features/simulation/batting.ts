import { seager } from './motions/corey-seager.ts';
export { seager };
import { clamp, mix } from './motion.ts';
import { v } from './diamond3d.ts';

// Capture in feet, seconds from contact. Use a canonical right-handed
// skeleton here and reflect the whole pose for the original lefty.
export type SwingKey = [time: number, x: number, y: number, z: number];
export interface BattingMotion {
  // Optional anatomical corrections in the reference player's local joint frames.
  rig?: import('./poseRig.ts').RigTracks;
  rigLocks?: import('./poseRig.ts').RigLocks;
  name: string;
  hand: 'L' | 'R';
  height: number;
  rearToe: number;
  rearLeg: SwingKey[];
  leadLeg?: SwingKey[];
  leadFoot: SwingKey[];
  leadPivot: SwingKey[];
  hips: SwingKey[];
  pelvisTilt?: SwingKey[];
  spine: SwingKey[];
  turns: SwingKey[];
  gather: SwingKey[];
  launch: SwingKey[];
  barrel: SwingKey[];
  follow: SwingKey[];
  rearElbow: SwingKey[];
  leadElbow: SwingKey[];
}

export const battingLibrary = { 'corey-seager': seager };
type SwingId = keyof typeof battingLibrary;
const assignments: Partial<Record<number, SwingId>> = { 608369: 'corey-seager' };
export function battingMotionFor(playerId?: number): BattingMotion {
  return battingLibrary[(playerId !== undefined && assignments[playerId]) || 'corey-seager'];
}

// Monotone cubic interpolation keeps a planted cleat stationary and avoids
// a velocity discontinuity when the lead ankle reaches its apex.
export function poseKey(keys: SwingKey[], t: number) {
  const i = keys.findIndex((k) => k[0] > t);
  if (i < 1) {
    const [, x, y, z] = keys[i === 0 ? 0 : keys.length - 1];
    return v(x, y, z);
  }
  const a = keys[i - 1],
    b = keys[i],
    span = b[0] - a[0];
  const u = clamp((t - a[0]) / span);
  function component(j: number) {
    function tangent(k: number) {
      if (k === 0 || k === keys.length - 1) return 0;
      const before = keys[k - 1],
        p = keys[k],
        after = keys[k + 1];
      const m = (p[j] - before[j]) / (p[0] - before[0]),
        n = (after[j] - p[j]) / (after[0] - p[0]);
      return m * n <= 0 ? 0 : (2 * m * n) / (m + n);
    }
    return (
      mix(a[j], b[j], u * u * (3 - 2 * u)) +
      span * u * (1 - u) * ((1 - u) * tangent(i - 1) - u * tangent(i))
    );
  }
  return v(component(1), component(2), component(3));
}
