import type { Pitch } from './types';
import {
  arrival,
  catchSqueeze,
  clamp,
  ease,
  lerp,
  mix,
  mound,
  plate,
  plateScale,
  release,
  target,
  type Point,
} from './motion';
import { gradient, line, oval, path, type Context } from './ballpark';
import { arm, head, leg, mitt, torso, type Kit } from './uniform';
import { hitterMotion } from './runner';
import { armJoints } from './athlete';
import { pitcherPose, motionFor, motionTime } from './pitching';
import type { V } from './diamond3d';

export function drawPitcher(
  c: Context,
  kit: Kit,
  left: boolean,
  time: number,
  motion = motionFor(),
) {
  c.save();
  c.translate(...mound);
  const {
    hip,
    shoulder,
    leadKnee,
    leadFoot,
    backKnee,
    backFoot,
    elbow,
    glove,
    hand,
    throwShoulder,
    other,
    gloveElbow,
    gloveClose,
  } = pitcherPose(time, left, motion);
  const rotate = ease(0.52, 1.1, time),
    lean = ease(0.96, 1.34, time) - ease(1.55, 2.1, time);
  oval(c, hip[0] + 9, -8, 151, 15, '#25172249', -0.05);
  oval(c, leadFoot[0], -18 - rotate * 23, 36, 8, '#25172244');
  oval(c, backFoot[0], -2, 41, 10, '#25172240');
  const near: Point = [hip[0] + 17, hip[1] - 1],
    far: Point = [hip[0] - 17, hip[1]];
  const pivot = () =>
    leg(
      c,
      kit,
      far,
      backKnee,
      backFoot,
      1,
      ease(0.9, 1.56, time) * 1.52 - ease(1.58, 2.08, time) * 1.52,
    );
  const stride = () =>
    leg(
      c,
      kit,
      near,
      leadKnee,
      leadFoot,
      1,
      0.56 * (ease(0.15, 0.49, time) - ease(0.61, 0.98, time)),
    );
  if (left) {
    pivot();
    stride();
  } else {
    stride();
    pivot();
  }
  const turn = 0.78 + 0.22 * rotate - 0.22 * lean;
  const throwing = () => arm(c, kit, throwShoulder, elbow, hand, true);
  const fielding = () => arm(c, kit, other, gloveElbow, glove, true);
  if (left) throwing();
  else fielding();
  torso(c, kit, hip, shoulder, true, turn);
  head(c, kit, shoulder, false, lean);
  if (left) fielding();
  else throwing();
  const roll = Math.atan2(glove[0] - gloveElbow[0], gloveElbow[1] - glove[1] + 16);
  mitt(c, glove, roll, 0.97, 'pitcher', gloveClose, !left);
  c.restore();
  if (time > motionTime(motion.breakFrame, motion) && time < release)
    return [mound[0] + hand[0], mound[1] + hand[1]] as Point;
}

function bat(c: Context, grip: Point, tip: Point, hands: Point[], kit: Kit) {
  const angle = Math.atan2(tip[1] - grip[1], tip[0] - grip[0]);
  c.save();
  c.translate(...grip);
  c.rotate(angle);
  c.scale(Math.hypot(tip[0] - grip[0], tip[1] - grip[1]) / 176, 1);
  path(
    c,
    'M-23 -4L26 -4Q84 -5 113 -11H174Q181 0 174 11H113Q84 5 26 4H-23Z',
    gradient(c, 0, -10, 0, 11, '#bc8149', '#fff0bf', '#dc9e62', '#895531'),
    '#53341d',
    2,
  );
  for (let i = 0; i < 3; i++) line(c, [94 + i * 4, -8], [94 + i * 4, 8], 2, '#442c26');
  line(c, [-23, -6], [-23, 6], 5, '#eac69a');
  line(c, [-16, 0], [36, 0], 9, '#252230');
  c.restore();
  // Foreshortening shortens the visible barrel, but not the gloves.
  for (const hand of hands) {
    c.save();
    c.translate(...hand);
    c.rotate(angle);
    oval(c, 0, 0, 11, 13, '#8693aa');
    oval(c, 0, -2, 10, 12, '#f8f8f1');
    for (const y of [-5, 0, 5]) line(c, [-5, y], [4, y - 2], 2, kit.cap);
    c.restore();
  }
}

export function drawBatter(
  c: Context,
  kit: Kit,
  left: boolean,
  p: Pitch | null,
  time: number,
  bunt: boolean,
  batterId?: number,
) {
  const dir = left ? -1 : 1;
  const origin: Point = [plate[0] + dir * 150, plate[1] - 2];
  const scale = 0.72;
  c.save();
  c.translate(...origin);
  c.scale(scale * dir, scale);
  const { pose, grip, axis, running } = hitterMotion(p, time, left, bunt, false, time, batterId);
  // Flatten the same 3D swing onto the plate plane for non-WebGL browsers.
  const project = ({ x, y }: V): Point => [
    (-150 - dir * x * plateScale) / scale,
    (2 - y * plateScale) / scale,
  ];
  const hip = project(pose.hip),
    shoulder = project(pose.shoulders);
  const turn = clamp((Math.abs(pose.yaw) - 1.65) / 1.55);
  const lead = left ? 0 : 1,
    rear = 1 - lead;
  const arms = armJoints(pose);
  const drawArm = (i: number) => {
    const { shoulder, elbow, hand } = arms[i];
    arm(c, kit, project(shoulder), project(elbow), project(hand), i === lead);
  };
  const load = clamp((pose.feet[lead].y - 0.21) / 0.65);
  const step = clamp((1.12 - pose.feet[lead].z) / 1.61);
  const push = ease(0, 0.34, running);
  const stridePoint = (start: Point, end: V) => lerp(start, project(end), push);
  oval(c, hip[0], 0, 146, 15, '#2e12194d');
  leg(
    c,
    kit,
    [hip[0] + 17, hip[1]],
    stridePoint([57 - 31 * turn, -83], pose.knees[rear]),
    stridePoint([78, 0], pose.feet[rear]),
    push > 0.5 ? -dir : 1,
    -0.53 * turn,
  );
  leg(
    c,
    kit,
    [hip[0] - 17, hip[1]],
    stridePoint([-56 + 18 * load - 15 * step, -87 - 15 * load], pose.knees[lead]),
    stridePoint([-59 + 13 * load - 31 * step, -19 * load], pose.feet[lead]),
    push > 0.5 ? -dir : -1,
    0.16 * load,
  );
  if (turn < 0.55) drawArm(rear);
  torso(c, kit, hip, shoulder, false, 0.79 + 0.18 * turn, left);
  if (turn >= 0.55) drawArm(rear);
  drawArm(lead);
  const tip = grip.clone().addScaledVector(axis, 2.47);
  bat(c, project(grip), project(tip), running ? [] : pose.hands.map(project), kit);
  if (running) for (const hand of pose.hands) oval(c, ...project(hand), 11, 13, '#f8f8f1');
  c.save();
  const face = push > 0.5 ? -dir : -1;
  c.scale(face, 1);
  head(c, kit, [face * shoulder[0], shoulder[1]], true, 0.27 + pose.tilt);
  c.restore();
  c.restore();
}

const navy = '#101a2d';
function mask(c: Context, x: number, y: number, color: string, ump: boolean) {
  c.save();
  c.translate(x, y);
  oval(c, 0, 0, 24, 28, navy);
  oval(c, 0, -1, 20, 23, '#945c42');
  path(c, 'M-23 -6Q-26 -35 0 -34Q26 -34 23 -6L17 -15H-17Z', color, '#09152b', 2);
  line(c, [-23, -10], [23, -10], 6, navy);
  line(c, [-12, -4], [-6, -4], 3, navy);
  line(c, [6, -4], [12, -4], 3, navy);
  const bar = ump ? '#6a7584' : '#9daab9';
  path(c, 'M-21 -11L-17 14L-9 24H9L17 14L21 -11Z', 'transparent', bar, 2);
  for (let y = 2; y <= 16; y += 7) line(c, [-17, y], [17, y], 2.3, bar);
  for (const d of [-1, 1]) line(c, [5 * d, -11], [7 * d, 20], 2, bar);
  path(c, 'M-12 19L12 19L8 28H-8Z', color, navy, 2);
  c.restore();
}

export function drawBattery(
  c: Context,
  kit: Kit,
  p: Pitch | null,
  time: number,
  left: boolean,
  uncaught: boolean,
) {
  const t = p ? time - arrival(p) : -2;
  const [x, y] = p ? target(p) : plate;
  const receive = ease(-0.31, 0.03, t);
  const signal = p?.call === 'Called strike' ? ease(0.11, 0.4, t) : 0;
  const shift = clamp(x - plate[0], -69, 69) * receive * 0.59;
  const high = clamp(188 - y, 0, 68) * receive;
  c.save();
  c.translate(plate[0] + 12, plate[1] - 20);
  oval(c, 0, 1, 132, 13, '#1f1a2266');
  // Plate umpire, set over the catcher's inside shoulder.
  c.save();
  c.translate(left ? -32 : 32, -13);
  for (const d of [-1, 1]) {
    line(c, [14 * d, -104], [68 * d, -69], 33, '#3c4655');
    line(c, [68 * d, -69], [78 * d, -12], 26, '#4b5563');
    oval(c, 80 * d, 0, 23, 9, navy);
    const call = d < 0 ? signal : 0;
    const elbow: Point = [d * (59 + 13 * call), -104 - 59 * call];
    const hand: Point = [d * (60 + 40 * call), -74 - 118 * call];
    line(c, [d * 37, -154], elbow, 24, navy);
    line(c, elbow, hand, 16, '#995d41');
    oval(c, ...hand, 10, 11, '#b47a54');
  }
  path(c, 'M-50 -149Q-45 -174 0 -175Q44 -174 50 -149L37 -80H-37Z', '#182639', navy, 2);
  line(c, [-46, -146], [46, -146], 3, '#a7b1bf');
  mask(c, 0, -187, navy, true);
  c.restore();
  // Hinged shin guards and chest protector.
  for (const d of [-1, 1]) {
    line(c, [shift, -45], [69 * d, -60], 37, kit.pants);
    line(c, [69 * d, -60], [59 * d, 2], 30, navy);
    line(c, [69 * d, -60], [59 * d, 0], 23, kit.cap);
    line(c, [71 * d, -48], [65 * d, -5], 4, '#ffffff44');
    oval(c, 69 * d, -60, 18, 19, navy);
    oval(c, 69 * d, -62, 15, 13, kit.cap);
    oval(c, 66 * d, 2, 24, 9, navy);
  }
  c.save();
  c.translate(shift, -high * 0.56);
  path(c, 'M-50 -94L-36 -113H36L50 -94L34 -27H-34Z', kit.jersey, navy, 2);
  path(c, 'M-43 -94L-34 -115H34L43 -94L30 -30H-30Z', kit.cap, navy, 3);
  for (let i = 0; i < 6; i++) line(c, [-28, -40 - i * 10], [28, -40 - i * 10], 7, '#11172e77');
  line(c, [0, -102], [0, -33], 6, navy);
  mask(c, 0, -136, kit.cap, false);
  line(c, [-42, -93], [-52, -61], 20, kit.jersey);
  line(c, [-52, -61], [-35, -36], 14, navy);
  const glove = lerp(
    [6, -91],
    [x - plate[0] - 12 - shift, y - plate[1] + 20 + high * 0.56 + (uncaught ? -45 : 0)],
    receive,
  );
  const elbow: Point = [mix(64, glove[0], 0.36), mix(-38, glove[1], 0.45)];
  line(c, [44, -95], elbow, 22, kit.jersey);
  line(c, elbow, glove, 17, navy);
  mitt(c, glove, -0.28, 0.83, 'catcher', catchSqueeze(p, uncaught, t));
  c.restore();
  c.restore();
}
