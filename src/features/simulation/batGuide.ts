import { v, type V } from './diamond3d.ts';
import { batterPose, pitchPoint } from './play3d.ts';
import { battingMotionFor } from './batting.ts';
import { flickLead } from './stick.ts';
import { ringsFor, batRadius } from './batProfile.ts';
import { assistance, realSeconds, pitchSeconds, type Difficulty } from './difficulty.ts';
import { arrival, clamp, flightTime, pocketTime } from './motion.ts';
import type { PitchingMotion } from './pitching.ts';
import type { Aim, Pitch } from './types';

export const bat = {
  knob: -0.4,
  grip: 0.59407,
  shoulder: 1.84249,
  sweet: 2.05,
  cap: 2.47,
  radius: 0.112,
};
export const loadTime = 0.135;
export const contactLabel = (d: number) =>
  d < bat.grip
    ? 'Handle'
    : d < bat.shoulder
      ? 'Taper'
      : d <= bat.sweet + 0.22
        ? 'Sweet spot'
        : 'End cap';
export const contactLimit = (p: Pitch) => Math.min(0.04, pocketTime(p));
type Target = Pick<Aim, 'x' | 'y' | 'tilt'>;
type Segment = { grip: V; axis: V };
type Screen = (v: V) => { x: number; y: number };
const template: Pitch = {
  x: 0,
  z: 2.5,
  dx: 0,
  dz: 0,
  kind: '',
  spin: 0,
  mph: 93,
  call: 'Swinging strike',
  flight: null,
};

// Aim is a desired location. The solved bat includes the hitter's actual
// reach, tilt, handedness and any authored motion corrections.
export function aimedBat(aim: Target, left: boolean, id?: number, phase = 0): Segment {
  const p = { ...template, aim: { x: aim.x, y: aim.y, tilt: aim.tilt, offset: 0 } };
  const { grip, axis } = batterPose(
    p,
    arrival(p) + phase,
    left,
    false,
    false,
    battingMotionFor(id),
  );
  return { grip, axis };
}
export function feedbackBat(p: Pitch, left: boolean, id?: number) {
  const hit = p.impact;
  if (hit?.grip) {
    const grip = v(...hit.grip);
    return {
      grip,
      axis: v(...hit.cap)
        .sub(grip)
        .normalize(),
      ball: v(...hit.point),
    };
  }
  return { ...aimedBat(p.aim!, left, id), ball: v(p.x, p.z, 0) };
}

export function atBat({ grip, axis }: Segment, d: number) {
  return grip.clone().addScaledVector(axis, d);
}

// Draw the projected bat in world units. Project both sides separately
// so the taper still works from the mask and batter's-eye cameras.
export function drawBat(
  c: CanvasRenderingContext2D,
  segment: Segment,
  screen: Screen,
  eye?: V,
  contact?: number,
  difficulty?: Difficulty,
) {
  const { axis, grip } = segment;
  const batProfile = ringsFor(difficulty);
  const barrel = bat.radius * assistance(difficulty);
  const normal = axis
    .clone()
    .cross(eye ? eye.clone().sub(grip) : v(0, 0, 1))
    .normalize();
  const at = (d: number, r = 0) => screen(atBat(segment, d).addScaledVector(normal, r));
  const center = at(bat.sweet);
  const point = at(bat.sweet, bat.radius);
  const radius = Math.hypot(point.x - center.x, point.y - center.y);
  if (!Number.isFinite(radius) || radius < 0.1 || radius > 400) return;
  const line = (d: number, r: number) => {
    const p = at(d, r);
    c.lineTo(p.x, p.y);
  };
  c.save();
  c.lineJoin = 'round';
  c.strokeStyle = '#ffea62';
  c.lineWidth = clamp(radius * 0.15, 2.3, 4.2);
  c.shadowBlur = 5;
  c.shadowColor = '#372209';
  c.fillStyle = 'rgba(255,214,40,0.16)';
  c.beginPath();
  for (const [d, r] of batProfile) line(d, r);
  for (let i = batProfile.length - 1; i >= 0; i--) line(batProfile[i][0], -batProfile[i][1]);
  c.closePath();
  c.fill();
  c.stroke();
  c.shadowBlur = 0;
  c.lineWidth = 2;
  c.strokeStyle = '#ffed8199';
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const d = -0.31 + i * 0.09;
    const a = at(d, -batRadius(d));
    c.moveTo(a.x, a.y);
    line(d + 0.06, batRadius(d + 0.06));
  }
  const ring = at(bat.shoulder, -barrel);
  c.moveTo(ring.x, ring.y);
  line(bat.shoulder, barrel);
  c.stroke();
  c.shadowColor = '#ffca00';
  c.shadowBlur = 8;
  c.fillStyle = '#ffe431';
  c.beginPath();
  c.arc(center.x, center.y, Math.max(3, radius * 0.63), 0, Math.PI * 2);
  c.fill();
  if (contact !== undefined) {
    const marker = barrel + 0.078;
    const p = at(contact, -marker);
    c.strokeStyle = '#6ef5e9';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(p.x, p.y);
    line(contact, marker);
    c.stroke();
  }
  c.restore();
}

export type TimingWindow = { early: number; late: number; start: number; end: number };
// Times are pitch seconds relative to the front of the plate. Scan the
// reachable hitting zone once per delivery, independent of the user's
// eventual click. Rust still owns the continuous collision and result.
export function timingWindow(
  p: Pitch,
  left: boolean,
  southpaw: boolean,
  motion: PitchingMotion,
  rate: number,
  id?: number,
): TimingWindow | null {
  const path = [];
  const duration = flightTime(p);
  for (let i = -80; i <= Math.floor(contactLimit(p) * 2000); i++) {
    const time = i / 2000;
    path.push({ time, ball: pitchPoint(p, southpaw, 1 + time / duration, motion) });
  }
  let early = Infinity,
    late = -Infinity,
    best = Infinity,
    center = 0;
  const x = clamp(p.x, -1.43, 1.43),
    y = clamp(p.z, 0.78, 4.28);
  for (let i = -48; i <= 45; i++) {
    const phase = i * 0.002;
    // Allow elevation adjustment on a ball that is still dropping.
    for (const dy of [0, -0.28, 0.28]) {
      const { grip, axis } = aimedBat({ x, y: clamp(y + dy, 0.78, 4.28) }, left, id, phase);
      for (const { ball, time } of path) {
        const dx = ball.x - grip.x,
          dy = ball.y - grip.y,
          dz = ball.z - grip.z;
        const along = dx * axis.x + dy * axis.y + dz * axis.z;
        const d = clamp(along, 0, bat.cap);
        let gap = (dx - d * axis.x) ** 2 + (dy - d * axis.y) ** 2 + (dz - d * axis.z) ** 2;
        const radius = 0.121 + batRadius(d, p.difficulty);
        // Use the same axial cap radius as the Rust collision sweep.
        if (along > bat.cap) {
          const k = radius / (0.121 + bat.radius);
          gap += (along - bat.cap) ** 2 * (k * k - 1);
        }
        if (gap > radius * radius) continue;
        early = Math.min(early, time);
        late = Math.max(late, time);
        const score = gap + (d - bat.sweet) ** 2 + phase * phase * 140;
        if (score < best) {
          best = score;
          // For a pad, assume a full forward flick from the loaded pose.
          const lead = p.pad
            ? flickLead(phase + 0.25 * clamp(phase, -0.08, 0.08))
            : loadTime + phase;
          center = realSeconds(time, rate, p.difficulty) - lead;
        }
      }
    }
  }
  const tolerance = 0.01 * assistance(p.difficulty);
  return early > late
    ? null
    : {
        early,
        late,
        start: pitchSeconds(center - tolerance, rate, p.difficulty),
        end: pitchSeconds(center + tolerance, rate, p.difficulty),
      };
}

export function timingStrip(
  c: CanvasRenderingContext2D,
  window: TimingWindow | null,
  p: Pitch,
  elapsed: number,
  placement: 'left' | 'right' | 'bottom' = 'bottom',
) {
  const clock = (t: number) => realSeconds(t, 1, p.difficulty);
  const span = -clock(-flightTime(p));
  const end = clock(contactLimit(p));
  // Expand the last portion of the pitch so the two short windows are
  // legible on mobile. The ball cursor and all intervals share this scale.
  const position = (t: number) => 390 + 660 * clamp((clock(t) + span) / (span + end)) ** 2.35;
  c.save();
  // Above the plate, between the badges. On phones move below the score
  // and to the open side of the hitter to avoid covering the batter's face.
  const width = c.canvas.clientWidth;
  const narrow = width > 0 && width < 620;
  if (placement !== 'bottom') {
    const top = narrow ? Math.min(185, (40 * 1440) / width) : 20;
    const shift = narrow ? (placement === 'right' ? 320 : -320) : 0;
    c.translate(shift, top - 687);
  }
  c.fillStyle = 'rgba(3,12,23,.88)';
  c.beginPath();
  c.roundRect(360, 687, 720, 103, 22);
  c.fill();
  c.font = narrow ? 'bold 28px system-ui' : 'bold 22px system-ui';
  c.textBaseline = 'middle';
  c.fillStyle = '#52657b';
  c.fillRect(390, 742, 660, 7);
  const mark = (a: number, b: number, color: string, y = 731, height = 29) => {
    c.fillStyle = color;
    c.fillRect(position(a), y, Math.max(1, position(b) - position(a)), height);
  };
  if (window) {
    // At low pitch speeds the swing cue can overlap the contact window.
    const overlap = window.end >= window.early;
    mark(window.start, window.end, '#58bcff', 731, overlap ? 14 : 29);
    mark(window.early, window.late, '#ffdf38', overlap ? 746 : 731, overlap ? 14 : 29);
    c.fillStyle = '#70c8ff';
    c.fillText('SWING', 390, 712);
    c.fillStyle = '#ffe344';
    c.textAlign = 'right';
    c.fillText('CONTACT', 1050, 712);
  } else {
    c.fillStyle = '#e4edf7';
    c.fillText('OUT OF REACH', 390, 712);
  }
  c.fillStyle = '#f8fafc';
  c.textAlign = 'center';
  c.font = narrow ? 'bold 22px system-ui' : 'bold 16px system-ui';
  c.fillRect(position(0) - 1, 724, 2, 41);
  c.fillText('PLATE', position(0), 776);
  c.beginPath();
  c.arc(position(elapsed), 745, 10, 0, 2 * Math.PI);
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = '#11253b';
  c.stroke();
  c.restore();
}
