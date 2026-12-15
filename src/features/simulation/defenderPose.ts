import type { Pose } from './athlete.ts';
import { v } from './diamond3d.ts';
import { stations } from './stadiumMap.ts';
import { step } from './walk.ts';
import type { FieldPlay, Flight } from './types';

// Players without a fielding assignment take backup steps from their alignment.
export function defenderPose(zone: number, flight: Flight | null, time: number, live?: FieldPlay): Pose {
  const alignment = live?.starts[zone];
  const start = alignment ? v(alignment[0], 0, alignment[1]) : stations[zone];
  const angle = (flight?.spray ?? 0) * Math.PI / 180;
  const radius = flight && flight.angle < 9 ? 112 : (flight?.distance ?? 0);
  const direction = v(radius * Math.sin(angle), 0, -radius * Math.cos(angle)).sub(start);
  const gap = direction.length();
  direction.normalize();
  const speed = gap > 125 ? 5 : 19;
  const limit = live ? Math.min(Math.max(0, gap - 19), zone < 4 ? 15 : 60) : Math.min(gap, 9);
  const distance = flight ? Math.min(limit, speed * Math.max(time - 0.26, 0)) : 0;
  const path = (s: number) => start.clone().addScaledVector(direction, s);
  if (distance > 0 && distance < limit) return step(path, distance, speed > 10 ? 8 : 4, speed > 10);
  const center = path(distance);
  const facing = distance ? direction : start.clone().negate().normalize();
  const yaw = Math.atan2(facing.x, facing.z);
  const point = (x: number, y: number, z: number) =>
    v(x, y, z).applyAxisAngle(v(0, 1, 0), yaw).add(center);
  const pair = (x: number, y: number, z: number) => [point(-x,y,z), point(x,y,z)];
  const hip = zone < 4 ? 2.49 : 2.65;
  return {
    hip: point(0,hip,0), shoulders: point(0,hip+1.58,0.56),
    yaw, look: yaw, tilt: 0.04,
    feet: pair(0.93,0.21,0), knees: pair(0.8,1.4,0.57),
    elbows: pair(0.88,hip+0.76,0.54), hands: pair(0.58,hip-0.12,1.05),
    shoes: [yaw-0.17,yaw+0.17],
  };
}
