import { batSlope } from './stick.ts';
import { PerspectiveCamera } from 'three';
import { v, type V } from './diamond3d.ts';
import { arrival, clamp, flightTime, release } from './motion.ts';
import { batterPose } from './play3d.ts';
import { battingMotionFor } from './batting.ts';
import { startPoint, type PitchingMotion } from './pitching.ts';
import type { Aim, BatInput, Pitch, Vec3 } from './types';

export const hitterCamera = new PerspectiveCamera(15.4, 16 / 9, 0.3, 1100);
hitterCamera.position.set(0, 4.55, 17);
hitterCamera.lookAt(0, 3.1, 0);
hitterCamera.updateMatrixWorld();

// Plate view, unless the hitter view publishes the batter's eye camera.
const aimCamera = hitterCamera.clone();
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

export const loadTime = 0.135;

// Map the pitch clock to real seconds relative to the plate. Only incoming
// flight runs slowly. Switch back to 1x at impact, even on an early hit.
export function swingClock(p: Pitch, time: number, rate: number, live = true) {
  const last = p.aim?.track?.at(-1);
  const hit = p.impact?.time ?? (last ? last[0] * rate : 0);
  const elapsed = live || p.aim?.track ? clamp(time - arrival(p), -flightTime(p), hit) : hit;
  return time + elapsed * (1 / rate - 1);
}

export function advancePitch(p: Pitch, time: number, dt: number, rate: number) {
  const stop = arrival(p) + (p.impact?.time ?? 0);
  if (time >= stop || time + dt <= release) return time + dt;
  const start = Math.max(release, time);
  const flight = (dt - (start - time)) * rate;
  return start + flight <= stop ? start + flight : stop + (flight - (stop - start)) / rate;
}

export function cueTime(p: Pitch, rate: number) {
  return arrival(p) - loadTime * rate;
}
export type Target = { x: number; y: number; tilt?: number };
export const limitAim = (x: number, y: number) => ({
  x: clamp(x, -1.43, 1.43),
  y: clamp(y, 0.78, 4.28),
});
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
  const rate = aim.rate ?? 1;
  const half = Math.ceil(40 / rate);
  const frames: [Vec3, Vec3][] = Array.from({ length: 2 * half + 1 }, (_, i) => {
    const { grip, axis } = batterPose(
      p,
      arrival(p) + ((i - half) * 0.04) / (half * rate),
      batsLeft,
      false,
      false,
      swing,
    );
    return [grip.toArray(), grip.clone().addScaledVector(axis, 2.47).toArray()];
  });
  return { step, swing: { aim, frames, release: startPoint(left, motion).toArray() } };
}

export function timing(offset: number) {
  const ms = Math.round(offset * 1000);
  return Math.abs(ms) <= 12 ? 'On time' : Math.abs(ms) + ' ms ' + (ms < 0 ? 'early' : 'late');
}

export function guide(
  c: CanvasRenderingContext2D,
  aim: Target,
  left: boolean,
  p: Pitch | null,
  time: number,
  assist: boolean,
  rate = 1,
  live = true,
) {
  c.clearRect(0, 0, 1440, 810);
  if (p && time >= arrival(p) + (p.impact?.time ?? 0.026)) return;
  c.save();
  const top = project(v(-0.85, 3.5, 0)),
    bottom = project(v(0.85, 1.5, 0));
  c.strokeStyle = 'rgba(255,255,255,.56)';
  c.lineWidth = 2.2;
  c.beginPath();
  c.roundRect(top.x, top.y, bottom.x - top.x, bottom.y - top.y, 5);
  c.stroke();
  c.setLineDash([6, 9]);
  c.strokeStyle = 'rgba(255,255,255,.22)';
  for (const k of [1, 2]) {
    const x = top.x + ((bottom.x - top.x) * k) / 3,
      y = top.y + ((bottom.y - top.y) * k) / 3;
    c.beginPath();
    c.moveTo(x, top.y);
    c.lineTo(x, bottom.y);
    c.moveTo(top.x, y);
    c.lineTo(bottom.x, y);
    c.stroke();
  }
  c.setLineDash([]);
  if (p && time >= release) {
    const through = clamp((time - release) / flightTime(p));
    const trigger = (cueTime(p, rate) - release - (p.pad ? 0.033 * rate : 0)) / flightTime(p);
    if (assist && time < arrival(p) - 0.028 * rate) {
      const cross = project(v(p.x, p.z, 0));
      c.beginPath();
      c.arc(cross.x, cross.y, 22, 0, 2 * Math.PI);
      c.strokeStyle = '#fff';
      c.lineWidth = 3;
      c.setLineDash([9, 6]);
      c.stroke();
      c.setLineDash([]);
    }
    // Timing strip marks when to START the swing, not when the ball arrives.
    c.fillStyle = 'rgba(3,12,23,.82)';
    c.beginPath();
    c.roundRect(454, 727, 532, 56, 22);
    c.fill();
    c.fillStyle = '#607387';
    c.fillRect(480, 752, 480, 6);
    const onTime = 480 + 480 * trigger;
    c.fillStyle = '#f8d844';
    c.fillRect(onTime - 19, 743, 38, 24);
    c.fillStyle = 'white';
    c.beginPath();
    c.arc(480 + through * 480, 755, 10, 0, 2 * Math.PI);
    c.fill();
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
  if (
    !p?.aim ||
    p.aim.track ||
    swingClock(p, time, p.aim.rate ?? 1, live) < arrival(p) + p.aim.offset - 0.05
  ) {
    const center = project(v(aim.x, aim.y, 0));
    const slope = batSlope(aim.y, aim.tilt);
    c.translate(center.x, center.y);
    c.rotate(left ? slope : -slope);
    drawBat(c, left);
  }
  c.restore();
}
export function drawBat(c: CanvasRenderingContext2D, left: boolean) {
  c.save();
  // Local +X points to the end cap. Mirror the entire taper and knob
  // around the sweet spot when the hitter changes boxes.
  if (left) c.scale(-1, 1);
  const fade = c.createLinearGradient(-302, 0, 112, 0);
  fade.addColorStop(0, '#ffef7aaa');
  fade.addColorStop(0.35, '#ffe34dbb');
  fade.addColorStop(0.76, '#fff378');
  fade.addColorStop(1, '#ffef60');
  c.shadowBlur = 6;
  c.shadowColor = '#382701';
  c.lineWidth = 3.5;
  c.strokeStyle = fade;
  c.fillStyle = '#ffdf361c';
  c.beginPath();
  c.moveTo(112, -21);
  c.quadraticCurveTo(112, -37, 96, -37);
  c.lineTo(-40, -37);
  c.bezierCurveTo(-123, -37, -142, -12, -219, -12);
  c.lineTo(-281, -12);
  c.bezierCurveTo(-288, -12, -285, -23, -292, -23);
  c.lineTo(-299, -23);
  c.quadraticCurveTo(-305, -23, -305, -16);
  c.lineTo(-305, 16);
  c.quadraticCurveTo(-305, 23, -299, 23);
  c.lineTo(-292, 23);
  c.bezierCurveTo(-285, 23, -288, 12, -281, 12);
  c.lineTo(-219, 12);
  c.bezierCurveTo(-142, 12, -123, 37, -40, 37);
  c.lineTo(96, 37);
  c.quadraticCurveTo(112, 37, 112, 21);
  c.closePath();
  c.fill();
  c.stroke();
  c.lineWidth = 2;
  c.strokeStyle = '#fff78580';
  c.beginPath();
  for (let x = -277; x < -219; x += 12) {
    c.moveTo(x, -11);
    c.lineTo(x + 10, 11);
  }
  c.stroke();
  c.shadowBlur = 13;
  c.shadowColor = '#ffca00';
  c.fillStyle = '#ffe431';
  c.beginPath();
  c.arc(0, 0, 17, 0, 2 * Math.PI);
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = '#fff59b';
  c.stroke();
  c.restore();
}
