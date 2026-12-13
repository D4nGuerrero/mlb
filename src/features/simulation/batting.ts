import { box } from './homePlate.ts';
import { clamp, mix } from './motion.ts';
import { v } from './diamond3d.ts';

// Capture in feet, seconds from contact. Use a canonical right-handed
// skeleton here and reflect the whole pose for the original lefty.
export type SwingKey = [time: number, x: number, y: number, z: number];
export interface BattingMotion {
  name: string;
  hand: 'L' | 'R';
  height: number;
  rearToe: number;
  rearLeg: SwingKey[];
  leadFoot: SwingKey[];
  leadPivot: SwingKey[];
  hips: SwingKey[];
  spine: SwingKey[];
  turns: SwingKey[];
  gather: SwingKey[];
  launch: SwingKey[];
  barrel: SwingKey[];
  follow: SwingKey[];
  rearElbow: SwingKey[];
  leadElbow: SwingKey[];
}

// Local reference "3rd HR.mp4", 60000/1001 fps. High camera frames
// 635, 652, 662, 670, 677, 686. Rear toe is tucked just inside the
// back chalk. The lead foot gathers toward the catcher before striding.
export const seager: BattingMotion = {
  name: 'Corey Seager',
  hand: 'L',
  height: 76 / 12,
  rearToe: box.back - 0.24,
  // Back toe drag toward the mound, knee drive angle in radians from
  // the plate toward the pitcher, and lateral distance of the toe.
  rearLeg: [
    [-0.86, 0, 0.03, 2.48],
    [-0.56, 0, 0.07, 2.48],
    [-0.32, 0, 0.29, 2.48],
    [-0.18, 0, 0.55, 2.48],
    [-0.13, 0.025, 0.68, 2.48],
    [-0.09, 0.22, 0.88, 2.48],
    [-0.05, 0.61, 1.03, 2.48],
    [0, 1.15, 1.04, 2.42],
    [0.085, 1.19, 1.08, 2.32],
    [0.24, 1.19, 1.24, 2.29],
    [0.52, 1.19, 1.27, 2.29],
  ],
  // Lead ankle, including toe touch before the heel settles.
  leadFoot: [
    [-0.86, -3.22, 0.21, 0.96],
    [-0.76, -3.22, 0.21, 0.96],
    [-0.62, -2.68, 0.51, 1.43],
    [-0.555, -2.46, 0.69, 1.56],
    [-0.46, -2.35, 0.83, 0.91],
    [-0.4, -2.29, 0.87, 0.31],
    [-0.31, -2.36, 0.77, -0.32],
    [-0.25, -2.57, 0.59, -0.67],
    [-0.16, -3.07, 0.39, -0.84],
    [-0.116, -3.2, 0.21, -0.86],
  ],
  // Rotation about the lead heel after plant. Live frames 103–133
  // show the toe opening away from the plate and the sole turning up.
  // Yaw relative to the plant, toe lift, outside roll (radians).
  leadPivot: [
    [0, 0, 0, 0],
    [0.028, 0.59, 0.08, 0.2],
    [0.055, 1.26, 0.15, 0.46],
    [0.093, 1.64, 0.2, 0.67],
    [0.17, 1.73, 0.22, 0.72],
    [0.33, 1.77, 0.25, 0.75],
    [0.51, 1.8, 0.33, 0.74],
  ],
  hips: [
    [-0.86, -3.13, 3, 2.12],
    [-0.68, -3.13, 3, 2.12],
    [-0.535, -3.04, 2.85, 2.26],
    [-0.38, -2.97, 2.76, 2.06],
    [-0.26, -2.97, 2.61, 1.81],
    [-0.16, -2.94, 2.46, 1.49],
    [-0.095, -2.89, 2.38, 1.23],
    [-0.054, -2.88, 2.37, 1.16],
    [0, -2.85, 2.52, 1.115],
    [0.095, -2.83, 2.59, 0.85],
    [0.245, -2.79, 2.58, 0.68],
    [0.38, -2.78, 2.59, 0.68],
    [0.52, -2.81, 2.72, 0.55],
  ],
  // Horizontal spine offsets toward the plate and catcher in feet,
  // with head tilt in radians between them. Keep the head down through extension.
  spine: [
    [-0.86, 0.78, 0.035, 0.07],
    [-0.62, 0.78, 0.035, 0.07],
    [-0.32, 0.79, 0.055, 0.15],
    [-0.18, 0.73, 0.16, 0.16],
    [-0.06, 0.59, 0.37, 0.41],
    [0, 0.55, 0.42, 0.6],
    [0.11, 0.95, 0.25, 0.51],
    [0.19, 0.94, -0.11, 0.54],
    [0.29, 0.79, -0.32, 0.61],
    [0.39, 0.75, -0.31, 0.62],
    [0.55, 0.62, -0.19, 0.5],
  ],
  // Pelvis and chest yaw in radians, then rear foot pivot fraction.
  turns: [
    [-0.86, 1.78, 1.68, 0],
    [-0.65, 1.78, 1.68, 0],
    [-0.37, 1.49, 1.34, 0],
    [-0.24, 1.54, 1.28, 0],
    [-0.18, 1.65, 1.31, 0],
    [-0.13, 1.97, 1.41, 0.025],
    [-0.09, 2.37, 1.79, 0.19],
    [-0.048, 2.74, 2.31, 0.55],
    [0, 2.95, 3.26, 0.85],
    [0.06, 3.41, 3.74, 0.98],
    [0.135, 3.62, 4.15, 1],
    [0.23, 3.79, 4.63, 1],
    [0.315, 3.82, 4.79, 1],
    [0.49, 3.67, 4.28, 1],
    [0.66, 3.5, 3.81, 1],
  ],
  gather: [
    [-0.86, -1.65, 3.97, 3.35],
    [-0.66, -1.65, 3.97, 3.35],
    [-0.42, -1.44, 4.17, 3.55],
    [-0.27, -1.48, 4.16, 3.57],
    [-0.182, -1.55, 4.09, 3.48],
    [-0.135, -1.55, 4.06, 3.18],
  ],
  // Grip path for a middle strike. The solver inserts the actual contact
  // point between the last launch key and the first extension key.
  launch: [
    [-0.098, -1.41, 3.76, 2.87],
    [-0.073, -1.23, 3.55, 2.24],
    [-0.04, -1.09, 3.55, 1.15],
  ],
  // Unwrapped azimuth and elevation in degrees. At impact the barrel
  // slope comes from the pitch height and analog tilt, not a recorded hit.
  barrel: [
    [-0.86, 188, 56, 0],
    [-0.62, 188, 56, 0],
    [-0.4, 195, 57, 0],
    [-0.235, 203, 56, 0],
    [-0.145, 210, 55, 0],
    [-0.104, 204, 52, 0],
    [-0.08, 187, 48, 0],
    [-0.06, 148, 46, 0],
    [-0.04, 91, 28, 0],
    [-0.02, 50, 1, 0],
    [0, 0, 0, 0],
    [0.022, -51, 16, 0],
    [0.045, -101, 20, 0],
    [0.068, -125, 20, 0],
    [0.09, -138, 30, 0],
    [0.146, -182, 31, 0],
    [0.215, -261, 5, 0],
    [0.29, -326, -18, 0],
    [0.36, -334, -21, 0],
    [0.45, -305, -7, 0],
    [0.54, -253, 24, 0],
    [0.78, -196, 35, 0],
  ],
  follow: [
    [0.043, -2.61, 4.05, -0.49],
    [0.086, -3.33, 4.37, -0.25],
    [0.14, -3.78, 4.68, 0.21],
    [0.215, -3.58, 4.47, 1.26],
    [0.32, -3.05, 4.04, 1.9],
    [0.385, -3.08, 4.12, 1.98],
    [0.49, -3.47, 4.53, 1.39],
    [0.66, -3.44, 4.41, 0.42],
  ],
  // Bend hints relative to the sockets. Both hands stay on one handle.
  rearElbow: [
    [-0.8, -0.25, -0.37, 1],
    [-0.37, -0.23, 0.15, 1],
    [-0.19, -0.18, -0.16, 1],
    [-0.12, 0.24, -1, 0.26],
    [-0.053, 0.35, -1, 0.45],
    [0, -0.07, -1, 0.38],
    [0.071, 0.46, -0.54, -0.6],
    [0.152, 0.46, 0.33, -0.96],
    [0.29, 0.16, 0.2, -1],
  ],
  leadElbow: [
    [-0.8, 0.85, -0.66, -0.56],
    [-0.24, 0.86, -0.44, -0.6],
    [-0.095, 0.78, -0.65, -0.7],
    [-0.068, 0.66, -0.12, -1],
    [-0.042, 0.25, 0.42, -1],
    [0, -0.67, 0.58, -0.68],
    [0.073, -0.74, 0.23, -0.73],
    [0.145, -0.83, -0.62, -0.31],
    [0.29, -0.81, -0.86, 0.13],
  ],
};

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
