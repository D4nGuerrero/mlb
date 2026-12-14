import { assistance, barrelWeight, type Difficulty } from './difficulty.ts';

// Measured rings of public/simple-bat.glb in feet, relative to the hands.
export const batProfile = [
  [-0.4, 0.06129],
  [-0.39661, 0.06925],
  [-0.38841, 0.07254],
  [-0.34973, 0.07254],
  [-0.34153, 0.06925],
  [-0.33814, 0.06129],
  [-0.33652, 0.05362],
  [-0.3326, 0.05188],
  [-0.18966, 0.04556],
  [-0.00331, 0.0418],
  [0.59407, 0.03797],
  [0.61293, 0.03866],
  [0.85696, 0.04252],
  [1.06208, 0.05324],
  [1.17388, 0.05996],
  [1.84249, 0.10107],
  [2.33376, 0.112],
  [2.54676, 0.112],
  [2.56438, 0.10742],
  [2.57728, 0.09489],
  [2.582, 0.07778],
] as const;

function widened(level: Difficulty) {
  return batProfile.map(
    ([d, r]) => [d, r * (1 + barrelWeight(d) * (assistance(level) - 1))] as const,
  );
}

const profiles = { Realistic: batProfile, Easy: widened('Easy'), Arcade: widened('Arcade') };
export const ringsFor = (level: Difficulty = 'Realistic') => profiles[level];

export function batRadius(d: number, difficulty?: Difficulty) {
  const rings = ringsFor(difficulty);
  for (let i = 1; i < rings.length; i++) {
    const [x, r] = rings[i];
    if (d <= x) {
      const [x0, r0] = rings[i - 1];
      return r0 + (r - r0) * Math.max(0, (d - x0) / (x - x0));
    }
  }
  return 0;
}
