import { Quaternion } from 'three';
import { v } from './diamond3d.ts';
import { arrival, clamp, flightRate, pocketTime } from './motion.ts';
import { pitchRotation, type PitchingMotion } from './pitching.ts';
import type { FieldPlay, Pitch } from './types';

type Transfer = { release: number; caught: number; solo?: boolean; pickup?: number };

// Evaluate absolute angles so that scrubbing in either direction is deterministic.
// The pitch clock ends on contact or reception. Each subsequent spin interval
// is bounded by the two possession events on either side of it.
export function ballRotation(
  p: Pitch,
  time: number,
  left: boolean,
  motion: PitchingMotion,
  transfer?: Transfer | FieldPlay,
  received = true,
  rate = flightRate(p),
) {
  const t = time - arrival(p);
  const struck = !!(p.flight || p.impact || p.call === 'Foul');
  const end = struck ? (p.impact?.time ?? 0) : received ? pocketTime(p) : Infinity;
  const axis = v(-p.dz, p.dx, 0);
  const q = pitchRotation(
    Math.min(time, arrival(p) + end),
    p.spin,
    left,
    motion,
    axis.lengthSq() ? axis.normalize() : v(-1, 0, 0),
  );
  if (t <= end) return q;
  if (struck) {
    const f = p.flight;
    const duration = f ? f.hang + (f.angle < 9 ? 1.22 : 0) : Infinity;
    const elapsed =
      transfer?.pickup !== undefined
        ? Math.min(t, transfer.pickup) - end
        : Math.min((t - end) * rate, duration);
    // Uncontrolled plays don't have a contact impulse. Estimate the spin
    // direction from spray and use an effective roll rate for grounders.
    const spray = ((f?.spray ?? 0) * Math.PI) / 180;
    const rpm = p.impact?.rpm
      ? v(...p.impact.rpm)
      : v(Math.cos(spray), 0, Math.sin(spray)).multiplyScalar(f && f.angle < 9 ? -f.ev * 80 : 1800);
    const angle = (rpm.length() * elapsed * Math.PI) / 30;
    q.premultiply(new Quaternion().setFromAxisAngle(rpm.normalize(), angle));
  }
  const throws =
    !transfer || transfer.solo ? [] : 'throws' in transfer ? transfer.throws : [transfer];
  for (const leg of throws) {
    const air = clamp(t - leg.release, 0, leg.caught - leg.release);
    if (!air) break;
    q.premultiply(new Quaternion().setFromAxisAngle(v(1, 0, 0), (air * 1650 * Math.PI) / 30));
  }
  return q;
}
