import { OrthographicCamera, PerspectiveCamera, MathUtils } from 'three';
import { v } from '../../src/features/simulation/diamond3d.ts';
import { batterPose } from '../../src/features/simulation/play3d.ts';
import { battingMotionFor } from '../../src/features/simulation/batting.ts';
import { arrival } from '../../src/features/simulation/motion.ts';
import { armJoints, kneeOf, hipOf } from '../../src/features/simulation/athlete.ts';

export const fps = 60000 / 1001;
// Center-field pan relative to contact. Pixel offsets of fixed chalk
// and backstop features in the 1280 × 720 source, independent of the hitter.
const centerPan = [
  [483, -0.8, -0.2],
  [490, -0.4, -0.9],
  [505, 0, 0],
  [515, 1.1, -0.3],
  [525, 1.6, -0.1],
  [535, 4.1, -0.5],
  [545, 7.5, 0.7],
  [555, 13, 1.2],
  [560, 16.4, 1.1],
  [565, 20.4, 1.3],
  [575, 30.3, 1.3],
  [580, 36.5, 0.8],
  [585, 43.6, 0.4],
  [587, 47.8, 0.2],
];

// Each cut has a separate clock. The three slow-motion ratios are
// estimates from matched bat orientations and the ball's frame-to-frame travel.
// Telephoto fits use the image of the plate's front edge, pixels/ft, yaw, elevation.
export const angles = [
  {
    name: 'High angle',
    start: 635,
    hit: 686,
    end: 705,
    rate: 1,
    fit: [284, 311, 21.1, 146, 14.5],
    points: 'body',
  },
  {
    name: 'Live pitch',
    start: 36,
    hit: 103,
    end: 133,
    rate: 1,
    fit: [655, 458, 49.7, -175, 3.4],
    crop: [2, 38, 36],
    points: 'rearLeg',
  },
  {
    name: 'Center field',
    start: 483,
    hit: 505,
    end: 587,
    rate: 4,
    fit: [708, 694, 105.5, -179.5, 5.9],
    pan: centerPan,
    points: 'bat',
  },
  { name: 'Umpire', start: 1029, hit: 1132, end: 1179, rate: 3, fit: null },
  {
    name: 'Side close-up',
    start: 1292,
    hit: 1379,
    end: 1442,
    rate: 16,
    fit: [563, 858, 162, -90, 1],
    points: 'bat',
  },
];
// Umpire lens fit. Track the chalk corners and field in the moving shot.
// Frame, optical center in feet, yaw, downward pitch and roll in degrees.
const maskTrack = [
  [1029, 0.77, 4.14, 6.96, -1.29, 9.5, -1.54],
  [1034, 0.78, 4.14, 6.96, -1.18, 10.65, -1.48],
  [1045, 0.8, 4.11, 6.94, -0.97, 11.53, -2.11],
  [1051, 0.82, 4.12, 7, -0.86, 11.54, -2.53],
  [1060, 0.83, 4.16, 6.89, -0.57, 10.97, -2.05],
  [1075, 0.86, 4.15, 6.85, -0.35, 11.2, -2.88],
  [1083, 0.79, 4.18, 6.98, -0.54, 11.25, -2.45],
  [1090, 0.82, 4.15, 7.14, 0.08, 11.41, -2.22],
  [1098, 0.79, 4.16, 7.02, -0.21, 11.51, -2.34],
  [1105, 0.83, 4.11, 6.94, -0.14, 11.73, -2.46],
  [1115, 0.82, 4.11, 6.99, -0.34, 12.27, -2.2],
  [1124, 0.81, 4.09, 6.98, -0.33, 12.62, -2.04],
  [1132, 0.811, 4.083, 6.98, -0.283, 12.737, -1.818],
  [1138, 0.82, 4.08, 6.98, -0.34, 12.75, -1.59],
  [1144, 0.82, 4.09, 6.99, -0.4, 12.67, -1.67],
  [1152, 0.83, 4.11, 7, -0.59, 12.24, -1.67],
  [1160, 0.87, 4.12, 6.98, -1.23, 11.19, -1.29],
  [1165, 0.9, 4.16, 7.02, -1.93, 10.05, -0.65],
  [1168, 0.83, 4.18, 7.03, -2.42, 8.55, 1.13],
  [1172, 0.89, 4.15, 7.29, -3.63, 5.18, 3.08],
  [1175, 0.9, 4.1, 7.44, -4.19, 2.98, 4.52],
  [1179, 1.14, 4.53, 7.36, -7.11, 1.44, 1.46],
];
const focal = 884;
export const distortion = -0.228 / (focal * focal);
function cameraKey(track, n) {
  const i = track.findIndex(([frame]) => frame >= n);
  const b = track[i < 0 ? track.length - 1 : i];
  const a = i > 0 ? track[i - 1] : b;
  const u = a === b ? 0 : (n - a[0]) / (b[0] - a[0]);
  return a.map((v, j) => MathUtils.lerp(v, b[j], u));
}
export function trackCamera(camera, angle, n) {
  if (camera.isPerspectiveCamera) trackMask(camera, n);
  if (angle.pan) {
    const [, dx, dy] = cameraKey(angle.pan, n);
    camera.setViewOffset(1280, 720, -dx, -dy, 1280, 720);
  }
}
export function trackMask(eye, n) {
  const [, x, y, z, yaw, pitch, roll] = cameraKey(maskTrack, n);
  eye.position.set(x, y, z);
  eye.rotation.set(
    -MathUtils.degToRad(pitch),
    MathUtils.degToRad(yaw),
    MathUtils.degToRad(roll),
    'YXZ',
  );
  eye.updateMatrixWorld();
}
export function cameraFor(angle) {
  if (!angle.fit) {
    const eye = new PerspectiveCamera(
      MathUtils.radToDeg(2 * Math.atan(360 / focal)),
      16 / 9,
      0.1,
      200,
    );
    trackMask(eye, angle.hit);
    return eye;
  }
  const [u, v0, s, az, el] = angle.fit;
  const cam = new OrthographicCamera(-u / s, (1280 - u) / s, v0 / s, (v0 - 720) / s, 0.1, 200);
  cam.position.setFromSphericalCoords(75, MathUtils.degToRad(90 - el), MathUtils.degToRad(az));
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}
export function pixels(camera, p) {
  const q = p.clone().project(camera);
  const x = q.x * 640,
    y = -q.y * 360;
  const k = camera.isPerspectiveCamera ? 1 + distortion * Math.min(x * x + y * y, 950000) : 1;
  return [640 + x * k, 360 + y * k];
}

// Keep the joint at its current camera depth while dragging the overlay.
// Invert the umpire lens distortion before unprojecting the screen point.
export function pointAtDepth(camera, point, x, y) {
  const dx = x - 640,
    dy = y - 360;
  let scale = 1;
  if (camera.isPerspectiveCamera) {
    const r2 = dx * dx + dy * dy;
    for (let i = 0; i < 15; i++) {
      scale = 1 + distortion * Math.min(r2 / (scale * scale), 950000);
    }
  }
  return v(dx / (640 * scale), -dy / (360 * scale), point.clone().project(camera).z).unproject(
    camera,
  );
}

export const referencePitch = { x: 0.03, z: 3.14, mph: 93, call: 'In play' };
export function referenceSwing(t, motion = battingMotionFor(608369)) {
  return batterPose(referencePitch, arrival(referencePitch) + t, true, false, true, motion);
}
export function joints(pose) {
  return armJoints(pose).map(({ shoulder, elbow, hand }, i) => {
    const hip = hipOf(pose, i);
    return [hand, elbow, shoulder, hip, kneeOf(pose, i, hip), pose.feet[i]];
  });
}

// Manually marked centers in the 1280x720 high shot. Far ankle omitted
// during occlusion. These observations are for fitting, not a held-out clip.
export const marks = [
  // source frame, lead ankle, back ankle, helmet
  [635, [218, 310], [189, 298], [221, 202]],
  [644, [220, 307], [189, 298], [219, 202]],
  [652, [225, 301], [189, 298], [220, 203]],
  [659, [233, 302], [189, 298], [221, 205]],
  [670, [249, 307], [189, 298], [225, 209]],
  [677, [241, 317], [189, 298], [230, 209]],
  [682, [243, 317], null, [231, 213]],
  [686, [242, 317], null, [231, 213]],
  [693, [239, 318], null, [237, 213]],
];
// Estimated grip center and end cap. Exclude tips that are occluded,
// foreshortened into the grip, or beyond the edge of the broadcast.
export const batMarks = [
  [490, [590, 274], [405, 99]],
  [496, [589, 295], null],
  [505, [520, 260], [752, 391]],
  [512, [460, 251], null],
  [1300, [975, 285], null],
  [1339, [755, 262], null],
  [1359, [641, 219], [1004, 416]],
  [1378, [565, 189], [586, 387]],
  [1379, [566, 187], [561, 387]],
  [1401, [502, 180], null],
  [1435, [455, 174], null],
];
// Estimated centers from the live shot. The pitcher's shoe crosses the
// cleat through 109, so only use knee marks until the foot is clear.
const rearLegMarks = [
  // Frame, rear knee, back of heel, toe
  [103, [539, 404]],
  [104, [537, 405]],
  [105, [535, 406]],
  [106, [532, 407]],
  [107, [530, 407]],
  [108, [529, 408]],
  [109, [528, 409]],
  [110, [527, 409], [537, 414], [550, 444]],
  [111, [527, 409], [537, 414], [550, 444]],
  [112, [527, 409], [538, 414], [551, 444]],
  [113, [528, 409], [539, 413], [551, 444]],
  [114, [529, 409], [540, 413], [551, 444]],
  [115, [530, 409], [541, 413], [552, 444]],
  [116, [530, 409], [541, 413], [552, 444]],
  [117, [531, 408], [542, 413], [553, 444]],
];
export const landmarkIds = {
  body: ['leadAnkle', 'rearAnkle', 'helmet'],
  bat: ['grip', 'barrel'],
  rearLeg: ['rearKnee', 'rearHeel', 'rearToe'],
};
export function landmarks(angle) {
  if (!angle.points) return [];
  const rows = { body: marks, bat: batMarks, rearLeg: rearLegMarks }[angle.points];
  return rows.filter(([n]) => n >= angle.start && n <= angle.end);
}
export function outline(box, side) {
  const x = side * box.inside,
    edge = side * (box.inside + box.width);
  return [
    v(x, 0, box.back),
    v(edge, 0, box.back),
    v(edge, 0, box.front),
    v(x, 0, box.front),
    v(x, 0, box.back),
  ];
}
