import {
  aimedBat,
  bat,
  contactLimit,
  drawBat,
  loadTime,
  timingStrip,
  type TimingWindow,
} from './batGuide.ts';
import { PerspectiveCamera } from 'three';
import { v, type V } from './diamond3d.ts';
import { arrival, clamp, ease, flightTime, release } from './motion.ts';
import { batterPose } from './play3d.ts';
import { battingMotionFor } from './batting.ts';
import { assistance, pitchSeconds, realSeconds, type Difficulty } from './difficulty.ts';
import { startPoint, type PitchingMotion } from './pitching.ts';
import type { Aim, BatInput, Pitch, Vec3 } from './types';

export const hitterLenses = ['Wide', 'Zone', 'Offset', 'Classic', '1st person', 'Catcher'] as const;
export type HitterLens = (typeof hitterLenses)[number];

function plateView(fov: number, height: number, distance: number, aimHeight: number, offset = 0) {
  const camera = new PerspectiveCamera(fov, 16 / 9, 0.3, 1100);
  camera.position.set(offset, height, distance);
  camera.lookAt(offset * 0.42, aimHeight, 0);
  camera.userData.aim = [offset * 0.42, aimHeight, 0];
  camera.updateMatrixWorld();
  return camera;
}

// Fit in field feet using both ends of the plate, the front chalk and the rubber.
// The low eye height keeps a pitch at the letters above the horizon as it approaches.
const views = {
  Wide: plateView(41.3, 3.05, 11.8, 3.21),
  Zone: plateView(27, 3.1, 12, 3.0),
  Classic: plateView(15.4, 4.55, 17, 3.1),
  offsetRight: plateView(36, 3.2, 13, 3.16, -1.3),
  offsetLeft: plateView(36, 3.2, 13, 3.16, 1.3),
};
export function plateCamera(
  lens: Exclude<HitterLens, '1st person' | 'Catcher'>,
  batsLeft: boolean,
) {
  return lens === 'Offset' ? (batsLeft ? views.offsetLeft : views.offsetRight) : views[lens];
}

// Use the rendered camera for both the forward projection and the pointer ray.
const aimCamera = views.Wide.clone();
export function useAimCamera(source: PerspectiveCamera) {
  aimCamera.position.copy(source.position);
  aimCamera.quaternion.copy(source.quaternion);
  aimCamera.fov = source.fov;
  aimCamera.near = source.near;
  aimCamera.far = source.far;
  aimCamera.aspect = source.aspect;
  aimCamera.updateProjectionMatrix();
  aimCamera.updateMatrixWorld();
}

export { loadTime };

// Map the pitch clock to real seconds relative to the plate. Only incoming
// flight runs slowly. Switch back to 1x at impact, even on an early hit.
export function swingClock(p: Pitch, time: number, rate: number) {
  const hit = p.impact?.time ?? contactLimit(p);
  const elapsed = clamp(time - arrival(p), -flightTime(p), hit);
  return time + (realSeconds(elapsed, rate, p.difficulty) - elapsed);
}

export function advancePitch(p: Pitch, time: number, dt: number, rate: number) {
  const plate = arrival(p);
  const end = p.impact?.time ?? contactLimit(p);
  const stop = plate + end;
  if (time >= stop || time + dt <= release) return time + dt;
  const start = Math.max(release, time);
  const next = realSeconds(start - plate, rate, p.difficulty) + dt - (start - time);
  const limit = realSeconds(end, rate, p.difficulty);
  return next >= limit ? stop + (next - limit) : plate + pitchSeconds(next, rate, p.difficulty);
}

export function cueTime(p: Pitch, rate: number) {
  return arrival(p) + pitchSeconds(-loadTime, rate, p.difficulty);
}
export type Target = { x: number; y: number; tilt?: number };
export const limitAim = (x: number, y: number) => ({
  x: clamp(x, -1.43, 1.43),
  y: clamp(y, 0.78, 4.28),
});
// Per-pitch randomness, independent of frame rate and the engine's RNG.
// Differences of two uniforms favor small errors but allow a clean miss.
export function directionalAim(pitch: Pitch, seed: number, step: number): Target {
  let state = (seed ^ Math.imul(step, 0x9e3779b9)) >>> 0;
  function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  }
  return limitAim(pitch.x + (random() - random()) * 0.46, pitch.z + (random() - random()) * 0.4);
}
export function aimAt(u: number, w: number) {
  const eye = aimCamera.position;
  const ray = v(2 * u - 1, 1 - 2 * w, 0.5)
    .unproject(aimCamera)
    .sub(eye);
  if (!(ray.z < -0.02)) return limitAim(0, 2.5);
  const hit = eye.clone().addScaledVector(ray, -eye.z / ray.z);
  return limitAim(hit.x, hit.y);
}
export function project(a: V) {
  const screen = a.clone().project(aimCamera);
  return { x: (1 + screen.x) * 720, y: (1 - screen.y) * 405 };
}

// Only pass transforms to Rust. No target outcome, hit test or frame-rate
// dependent sampling in the browser. Playback uses exactly the same pose solver.
export function swingInput(
  step: number,
  pitch: Pitch,
  aim: Aim,
  left: boolean,
  batsLeft: boolean,
  motion: PitchingMotion,
  batterId?: number,
): BatInput {
  const p = { ...pitch, aim, call: 'Swinging strike', flight: null };
  const swing = battingMotionFor(batterId);
  const factor = assistance(pitch.difficulty);
  const rate = (aim.rate ?? 1) / factor;
  const half = Math.ceil((40 * factor) / (aim.rate ?? 1));
  const frames: [Vec3, Vec3][] = Array.from({ length: 2 * half + 1 }, (_, i) => {
    const { grip, axis } = batterPose(
      p,
      arrival(p) + ((i - half) * 0.04) / (half * rate),
      batsLeft,
      false,
      false,
      swing,
    );
    return [grip.toArray(), grip.clone().addScaledVector(axis, bat.cap).toArray()];
  });
  return {
    step,
    difficulty: pitch.difficulty,
    swing: { aim, frames, release: startPoint(left, motion).toArray() },
  };
}

export function timing(offset: number, difficulty?: Difficulty) {
  const ms = Math.round(offset * 1000);
  return Math.abs(ms) <= 12 * assistance(difficulty)
    ? 'On time'
    : Math.abs(ms) + ' ms ' + (ms < 0 ? 'early' : 'late');
}

export function guide(
  c: CanvasRenderingContext2D,
  aim: Target | null,
  left: boolean,
  p: Pitch | null,
  time: number,
  assist: boolean,
  rate = 1,
  batterId?: number,
  window?: TimingWindow | null,
  difficulty?: Difficulty,
) {
  c.clearRect(0, 0, 1440, 810);
  if (p && time >= arrival(p) + (p.impact?.time ?? contactLimit(p))) return;
  c.save();
  // Project the actual plate plane, including foreshortening from either side.
  const line = (x: number, y: number, endX: number, endY: number) => {
    const a = project(v(x, y, 0)),
      b = project(v(endX, endY, 0));
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
  };
  c.save();
  if (p) c.globalAlpha = 1 - 0.75 * ease(release - 0.45, release, time);
  c.strokeStyle = 'rgba(255,255,255,.56)';
  c.lineWidth = 2.2;
  c.beginPath();
  for (const edge of [-0.85, 0.85]) line(edge, 1.5, edge, 3.5);
  for (const edge of [1.5, 3.5]) line(-0.85, edge, 0.85, edge);
  c.stroke();
  c.setLineDash([6, 9]);
  c.strokeStyle = 'rgba(255,255,255,.22)';
  c.beginPath();
  for (const k of [1, 2]) {
    const x = -0.85 + (1.7 * k) / 3,
      y = 1.5 + (2 * k) / 3;
    line(x, 1.5, x, 3.5);
    line(-0.85, y, 0.85, y);
  }
  c.stroke();
  c.restore();
  if (p && time >= release) {
    if (assist && time < arrival(p) + pitchSeconds(-0.028, rate, p.difficulty)) {
      const cross = project(v(p.x, p.z, 0));
      c.beginPath();
      c.arc(cross.x, cross.y, 22, 0, 2 * Math.PI);
      c.strokeStyle = '#fff';
      c.lineWidth = 3;
      c.setLineDash([9, 6]);
      c.stroke();
      c.setLineDash([]);
    }
    const plateVisible = project(v(0, 0, 0)).y < 810;
    timingStrip(
      c,
      window ?? null,
      p,
      time - arrival(p),
      plateVisible ? (left ? 'left' : 'right') : 'bottom',
    );
  }
  // Directional reveals the chosen PCI only after the player commits.
  if (!aim) {
    c.restore();
    return;
  }
  const key = p?.aim?.track?.at(-1);
  if (key) {
    const phase = key[1];
    const status =
      phase < -0.32 ? 'PULL BACK' : phase < -0.16 ? 'LOADED' : phase < -0.026 ? 'CHECK' : 'SWING';
    c.fillStyle = 'rgba(3,12,23,.84)';
    c.beginPath();
    c.roundRect(34, 713, 244, 66, 15);
    c.fill();
    c.fillStyle = phase < -0.32 ? '#fff' : '#63f5c5';
    c.font = 'bold 23px system-ui';
    c.fillText('R   ' + status, 52, 754);
    c.fillRect(52, 764, 208 * clamp((phase + 0.265) / 0.36), 4);
  }
  const clock = p && swingClock(p, time, p.aim?.rate ?? rate);
  const phase = key?.[1] ?? (p?.aim && clock ? clock - arrival(p) - p.aim.offset : -1);
  // Use the solved target while aiming, then track the actual moving bat.
  const segment =
    p?.aim && phase >= -0.037 && clock !== null
      ? batterPose(p, clock, left, false, false, battingMotionFor(batterId))
      : aimedBat(aim, left, batterId);
  drawBat(c, segment, project, aimCamera.position, undefined, p?.difficulty ?? difficulty);
  c.restore();
}
