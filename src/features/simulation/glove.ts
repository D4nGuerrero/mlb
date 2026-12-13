import * as T from 'three';
import type { Pose } from './athlete.ts';
import type { Model, V } from './diamond3d.ts';

type Style = 'pitcher' | 'infielder' | 'catcher' | 'outfield';
type Cut = [x: number, y: number, halfWidth?: number];

// Cut the leather, binding and laces on the same curved last. Coordinates are
// inches in the palm plane. The origin is the center of a received baseball.
function leather(style: Style) {
  const mitt = style === 'catcher';
  const closedWeb = mitt || style === 'pitcher';
  const detailed = style !== 'outfield';
  const hide = mitt ? '#582f21' : closedWeb ? '#7d3d20' : '#b86227';
  const pad = mitt ? '#713d27' : closedWeb ? '#a0532d' : '#d1813e';
  const edge = mitt ? '#b57b4c' : '#e4a365';
  const cord = '#381c15';
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];

  // Sweep an elliptical cross section along a panel, tapering its two ends.
  // Bake all the panels into one indexed, vertex-colored draw per glove.
  function strip(color: string, offset: number, width: number, thickness: number, cuts: Cut[]) {
    const tint = new T.Color(color);
    const path = new T.CatmullRomCurve3(cuts.map(([x, y, w]) => new T.Vector3(x, y, w ?? width)));
    const steps = (cuts.length - 1) * (detailed ? 4 : 2);
    const sides = detailed && width > 0.22 ? 12 : 6;
    const start = positions.length / 3;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const p = path.getPoint(t);
      const dir = path.getTangent(t);
      const span = Math.hypot(dir.x, dir.y);
      const end = Math.min(1, p.z / width);
      for (let k = 0; k < sides; k++) {
        const angle = (k * 2 * Math.PI) / sides;
        const lateral = (Math.cos(angle) * p.z) / span;
        const x = p.x + dir.y * lateral,
          y = p.y - dir.x * lateral;
        // The heel stays flatter than the curled fingers and thumb.
        const bowl = -2.4 + 0.119 * x * x + (y > 0 ? 0.079 : 0.025) * y * y;
        const z = bowl + offset + Math.sin(angle) * thickness * end;
        positions.push(x / 12, y / 12, z / 12);
        const shade = 0.74 + 0.26 * Math.abs(Math.sin(angle));
        colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
        if (j === 0) continue;
        const a = start + (j - 1) * sides + k,
          b = start + (j - 1) * sides + ((k + 1) % sides);
        indices.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
    for (let k = 1; k < sides - 1; k++) {
      const tip = start + steps * sides;
      indices.push(start, start + k, start + k + 1, tip, tip + k + 1, tip + k);
    }
  }

  // Dark pocket, padded heel and thumb. On a left glove the thumb is on
  // the viewer's left when looking directly into the pocket.
  strip(hide, 0, 3.7, 0.61, [
    [0, -4.15, 0.7],
    [0, -3.4, 2.6],
    [0, -1.3, 3.65],
    [0, 1, 3.78],
    [0.3, 2.6, 2.7],
    [0.6, 3, 0.3],
  ]);
  strip(mitt ? '#412117' : '#69361f', 0.73, 2.96, 0.31, [
    [0, -2.92, 0.4],
    [0, -2.1, 2.16],
    [0, 0.05],
    [0, 1.87, 2.52],
    [0, 2.71, 0.3],
  ]);
  if (detailed) {
    // The bound palm liner sits above the stalls, below the outer pads.
    strip(hide, 1.02, 0.087, 0.09, [
      [-2.78, -0.66],
      [-2.17, -1.82],
      [-0.61, -2.51],
      [1.16, -2.42],
      [2.64, -0.91],
      [2.82, 0.46],
      [2.22, 1.86],
    ]);
  }
  strip(pad, 0.23, 0.82, 0.74, [
    [-3.78, -1.8, 0.19],
    [-2.58, -3.2],
    [-0.78, -3.73],
    [1.42, -3.6],
    [3.2, -2.32, 0.16],
  ]);
  const thumb: Cut[] = [
    [-1.16, -3.6, 0.49],
    [-3.22, -2.45],
    [-4.12, -0.5],
    [-4.26, 1.86],
    [-3.94, 3.48, 0.93],
    [-3.46, 4.11, 0.09],
  ];
  strip(hide, 0, 1.11, 0.98, thumb);
  if (detailed) {
    strip(mitt ? hide : pad, mitt ? 1.22 : 0.91, 0.26, 0.16, [
      [-2.73, -2.41],
      [-3.66, -0.49],
      [-3.74, 1.53],
      [-3.51, 3.06],
    ]);
  }

  // Pitchers conceal the grip behind a basket. Infielders have an open I-web.
  if (mitt)
    strip(hide, 0, 2.25, 0.66, [
      [0.8, 1.45],
      [0.8, 3.46],
      [0.8, 5.28, 1.6],
    ]);
  if (closedWeb) {
    strip(pad, 0, 1.92, 0.36, [
      [-2.02, 1.24, 1.45],
      [-2.05, 2.94],
      [-1.91, 4.77, 1.66],
    ]);
    for (let i = 0; i < 3; i++) {
      const x = -3.05 + i * 1.01;
      strip(hide, 0, 0.4, 0.49, [
        [x, 1.6],
        [x + 0.14, 4.84],
      ]);
    }
    for (const y of [2.4, 3.6])
      strip(hide, 0, 0.31, 0.5, [
        [-3.94, y - 0.35],
        [-2, y],
        [-0.14, y + 0.33],
      ]);
  } else {
    strip(hide, 0, 0.53, 0.4, [
      [-2.1, 1.63],
      [-1.85, 4.94],
    ]);
    strip(pad, 0, 0.31, 0.47, [
      [-2.1, 1.63],
      [-1.85, 4.94],
    ]);
    strip(hide, 0, 0.42, 0.46, [
      [-4.2, 2],
      [-2, 2.4],
      [0, 2.6],
    ]);
  }
  strip(hide, 0, 0.47, 0.57, [
    [-4, 3.67],
    [-2.54, 4.55],
    [-1.21, 4.97],
    [0.28, 5.42],
  ]);

  if (mitt) {
    // Continuous horseshoe padding instead of separate finger stalls.
    strip(hide, -0.06, 1.55, 1.03, [
      [1, -3.6, 0.43],
      [3.13, -2.25],
      [4.26, 0.02],
      [4.12, 2.52],
      [2.73, 4.65],
      [0.45, 5.31, 1.19],
      [-0.65, 4.57, 0.09],
    ]);
    strip(pad, 0.54, 0.98, 0.76, [
      [0.74, -3.52, 0.24],
      [3.17, -2.52],
      [4.39, 0.15],
      [4.28, 2.67],
      [2.67, 4.79],
      [0.26, 5.36],
      [-0.7, 4.64, 0.12],
    ]);
    strip(pad, 0.54, 0.97, 0.74, thumb);
  } else {
    for (let i = 0; i < 4; i++) {
      const x = 0.04 + i * 1.38,
        y = 6.44 - 0.14 * i - 0.22 * i * i;
      const finger: Cut[] = [
        [0.16 + i * 0.54, -3.05, 0.34],
        [0.02 + i * 0.98, -0.89],
        [x * 0.96, 2.11],
        [x, y - 0.73, 0.75],
        [x - 0.06, y - 0.22, 0.56],
        [x - 0.12, y, 0.08],
      ];
      strip(i % 2 ? hide : pad, 0, 0.82, 0.79, finger);
      if (detailed) {
        // Raised seams down the back of each finger.
        strip(edge, -0.64, 0.066, 0.085, [
          [0.4 + i * 0.7, -1.66],
          [x * 0.95 + 0.52, 2.16],
          [x + 0.49, y - 0.77],
          [x + 0.24, y - 0.33],
        ]);
      }
    }
  }
  // Wrist opening, padded strap and a bound edge on the reverse.
  strip(cord, -0.62, 1.96, 0.63, [
    [0, -4.02, 1.42],
    [0, -2.94, 2.15],
    [0, -1.61, 0.65],
  ]);
  strip(hide, -1.22, 0.72, 0.42, [
    [-2.74, -2.55],
    [-1.51, -3.15],
    [0, -3.3],
    [1.87, -3.05],
    [2.72, -2.5],
  ]);
  if (detailed) {
    for (const s of [-1, 1]) {
      strip(edge, -1.52, 0.069, 0.078, [
        [-2.28, -2.78 + s * 0.45],
        [0, -3.3 + s * 0.45],
        [2.24, -2.8 + s * 0.45],
      ]);
      strip(edge, s * 0.67, 0.09, 0.1, [
        [-3.88, 3.69],
        [-2.45, 4.63],
        [0.03, 5.4],
      ]);
      // Rawhide loops through the top binding and across the heel.
      for (let i = 0; i < 5; i++) {
        const x = -3.56 + i * 0.72,
          y = 4.13 + i * 0.27;
        strip(cord, s * 0.59, 0.105, 0.15, [
          [x - 0.09, y - 0.48],
          [x + 0.09, y + 0.37],
        ]);
        if (s === 1)
          strip(cord, 0.969, 0.092, 0.123, [
            [x + 1.99, -3.84],
            [x + 2.33, -3.25],
          ]);
      }
    }
    strip(edge, -0.79, 0.091, 0.1, [
      [-2.14, -3.17],
      [-3.86, -1.38],
      [-4.82, 0.77],
      [-4.5, 2.94],
      [-3.98, 3.6],
    ]);
    // Overhand lacing along the outside ridge, visible from either camera.
    const rim: Cut[] = mitt
      ? [
          [0.14, 5.5],
          [2.43, 5.12],
          [4.4, 3.34],
          [5.05, 1.14],
          [4.74, -1.34],
          [3.22, -3.18],
        ]
      : [
          [0, 5.74],
          [1.46, 5.43],
          [2.79, 4.61],
          [4.13, 3.36],
          [3.97, 1.64],
          [3.33, -0.64],
          [2.37, -2.46],
        ];
    for (const s of [-1, 1]) {
      const depth = s * (mitt ? (s > 0 ? 1.3 : 0.97) : 0.747);
      strip(cord, depth, 0.126, 0.15, rim);
      for (const [x, y] of rim) {
        strip(edge, depth + 0.1 * s, 0.095, 0.145, [
          [x - 0.28, y - 0.24],
          [x + 0.28, y + 0.29],
        ]);
        strip(edge, depth + 0.1 * s, 0.095, 0.145, [
          [x - 0.27, y + 0.29],
          [x + 0.27, y - 0.21],
        ]);
      }
    }
    strip('#a82e21', -1.64, 0.39, 0.09, [
      [-0.91, -3.3],
      [0, -3.34],
      [0.91, -3.3],
    ]);
    strip('#ffdfab', -1.74, 0.072, 0.055, [
      [-0.59, -3.24],
      [-0.27, -3.49],
      [0.52, -3.15],
    ]);
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // Fold both sides around the ball, keeping the heel and pocket fixed.
  // Morph the binding with the leather so it cannot detach during a catch.
  if (detailed) {
    const folded = geo.clone();
    const pos = folded.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const flex = T.MathUtils.smoothstep(y, -0.32, 0.01);
      const curl = T.MathUtils.smoothstep(y, 0.01, 0.57);
      pos.setXYZ(
        i,
        x * (1 - 0.56 * flex),
        y - 0.12 * curl,
        z + 0.49 * Math.abs(x) * flex + 0.115 * curl,
      );
    }
    folded.computeVertexNormals();
    geo.morphAttributes.position = [pos];
    geo.morphAttributes.normal = [folded.getAttribute('normal')];
  }
  return geo;
}

const cache = new WeakMap<Model, Map<Style, T.Mesh>>();
export function fieldingGlove(m: Model, style: Style, rightHand = false) {
  if (!cache.has(m)) cache.set(m, new Map());
  const templates = cache.get(m)!;
  if (!templates.has(style)) {
    const mesh = new T.Mesh(leather(style), new T.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = style + ' glove';
    templates.set(style, mesh);
  }
  const glove = templates.get(style)!.clone();
  if (rightHand) glove.scale.x = -1;
  return glove;
}

// Keep the tracked hand at the center of the pocket. Return the wrist socket
// on the back of the heel so the forearm never continues through the leather.
export function fitGlove(glove: T.Mesh, p: Pose, elbow: V, hand: V) {
  glove.position.copy(hand);
  if (p.gloveLift !== undefined) {
    // Follow the fitted lead arm through separation, extension and tuck.
    // Across the body the thumb side reverses for a left-handed pitcher.
    const fingers = hand.clone().sub(elbow);
    fingers.y += p.gloveLift;
    fingers.normalize();
    const across = fingers
      .clone()
      .cross(new T.Vector3(glove.scale.x, 0, 0))
      .normalize();
    const palm = across.clone().cross(fingers);
    glove.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(across, fingers, palm));
    glove.rotateX(-0.44);
  } else {
    glove.rotation.set(p.gloveTilt ?? 0, p.gloveYaw ?? p.yaw, p.gloveRoll ?? 0.24, 'YXZ');
  }
  if (glove.morphTargetInfluences) glove.morphTargetInfluences[0] = p.gloveClose ?? 0;
  return new T.Vector3(0, -0.265, -0.258).applyQuaternion(glove.quaternion).add(hand);
}

export function battingGlove(parent: T.Group, m: Model, side: number) {
  const hand = new T.Group();
  parent.add(hand);
  hand.scale.x = side;
  // Local Y is the handle axis. The split between the knuckles and the
  // heel leaves room for the grip, with the thumb curled over the fingers.
  const leather = '#faf9f1';
  m.oval(hand, '#b9c2d0', new T.Vector3(0, 0, 0.092), 0.147, 0.143, 0.083);
  m.oval(hand, leather, new T.Vector3(-0.091, 0, 0.035), 0.076, 0.143, 0.133);
  for (let i = 0; i < 4; i++) {
    const knuckle = m.oval(
      hand,
      leather,
      new T.Vector3(-0.009, (i - 1.5) * 0.067, -0.095),
      0.128 - i * 0.005,
      0.04,
      0.06,
    );
    knuckle.rotation.y = 0.095;
  }
  m.oval(hand, leather, new T.Vector3(0.097, 0.024, 0.012), 0.054, 0.123, 0.103).rotation.x = -0.64;
  return hand;
}

export function gripBat(hand: T.Object3D, elbow: V, handle: V) {
  const side = handle.clone().cross(elbow.clone().sub(hand.position));
  // Keep replays independent of the prior frame when the wrist lines up
  // with the handle.
  if (side.lengthSq() < 1e-8) {
    const reference = Math.abs(handle.y) < 0.9 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0);
    side.copy(handle).cross(reference);
  }
  side.normalize();
  hand.quaternion.setFromRotationMatrix(
    new T.Matrix4().makeBasis(side, handle, side.clone().cross(handle)),
  );
}
