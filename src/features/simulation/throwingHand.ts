import * as T from 'three';
import type { Model, V } from './diamond3d.ts';

export interface PitchGrip {
  rotation: T.Quaternion;
  open: number;
}

// The fitted hand landmark tracks the ball center. Local +Y runs from
// sleeve to grip, +Z is out of the palm, and the thumb is on +X.
export function throwingHand(parent: T.Group, m: Model, skin: string, left: boolean) {
  const root = new T.Group();
  parent.add(root);
  root.name = 'Throwing hand';
  root.scale.x = left ? -1 : 1;
  const wrist = new T.Vector3(0, -0.34, 0);
  m.oval(root, skin, new T.Vector3(-0.012, -0.188, -0.056), 0.135, 0.197, 0.087).rotation.x = -0.47;
  m.oval(root, skin, new T.Vector3(-0.018, -0.067, -0.126), 0.139, 0.115, 0.051);
  m.oval(root, skin, new T.Vector3(0.073, -0.196, 0.008), 0.079, 0.122, 0.063).rotation.z = -0.38;
  const joints: { pivot: T.Group; closed: number; extended: number }[] = [];
  // Each phalanx pivots about its base. The two longest fingers straddle
  // the seam, with the shorter fingers curled on the outside of the ball.
  function digit(
    x: number,
    y: number,
    z: number,
    spread: number,
    radius: number,
    links: number[][],
  ) {
    let pivot = new T.Group();
    root.add(pivot);
    pivot.position.set(x, y, z);
    pivot.rotation.z = spread;
    for (const [length, closed, extended] of links) {
      const joint = new T.Group();
      pivot.add(joint);
      joints.push({ pivot: joint, closed, extended });
      m.mesh(
        joint,
        new T.CapsuleGeometry(radius, length, 3, 9),
        skin,
        new T.Vector3(0, length * 0.5, 0),
      );
      pivot = new T.Group();
      joint.add(pivot);
      pivot.position.y = length;
      radius *= 0.91;
    }
  }
  digit(0.045, -0.045, -0.147, -0.07, 0.033, [
    [0.112, 0.22, -0.13],
    [0.095, 0.61, 0.14],
    [0.087, 0.69, 0.27],
  ]);
  digit(-0.032, -0.046, -0.151, 0.04, 0.034, [
    [0.115, 0.22, -0.09],
    [0.097, 0.67, 0.18],
    [0.085, 0.65, 0.25],
  ]);
  digit(-0.101, -0.061, -0.12, 0.16, 0.032, [
    [0.102, 0.65, 0.05],
    [0.083, 0.81, 0.27],
    [0.067, 0.82, 0.36],
  ]);
  digit(-0.144, -0.098, -0.078, 0.21, 0.028, [
    [0.081, 0.8, 0.26],
    [0.069, 0.88, 0.45],
    [0.059, 0.77, 0.48],
  ]);
  digit(0.092, -0.217, 0.016, 0.62, 0.041, [
    [0.106, 0.8, 0.92],
    [0.109, -0.23, 0.37],
  ]);
  return (center: V, grip: PitchGrip) => {
    root.position.copy(center);
    root.quaternion.copy(grip.rotation);
    for (const { pivot, closed, extended } of joints) {
      pivot.rotation.x = T.MathUtils.lerp(closed, extended, grip.open);
    }
    return wrist.clone().applyQuaternion(root.quaternion).add(center);
  };
}
