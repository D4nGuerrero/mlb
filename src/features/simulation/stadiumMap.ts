import { Vector3 as V } from 'three';
import { dugoutPoint, depth } from './dugout.ts';
import { catcherDepth } from './homePlate.ts';
import type { Team, Vec3 } from './types';

export const direction = (side: number) => (side ? 1 : -1);
export const deckSpot = (side: number) => new V(42 * direction(side), 0.05, 8);
export const baseCoachSpot = (i: number) =>
  new V((i ? 100 : -100) / Math.SQRT2, 0.045, -64 / Math.SQRT2);
export function railSpot(slot: number, d: number) {
  // Both dugouts start at the end nearest home, in mirrored local coordinates.
  const i = slot < 15 && d > 0 ? 14 - slot : slot;
  return {
    i,
    position: new V(
      i < 15 ? (i - 7) * 3.28 : -23 + (i - 15) * 3.16,
      i < 15 ? 1.76 : 1.32,
      i < 15 ? 4.38 : 2.12,
    ),
  };
}
export function managerEye(side: number): Vec3 {
  const p = railSpot(0, direction(side)).position;
  return dugoutPoint(direction(side), p.x, p.y + 5.34 - depth, p.z + 0.82).toArray();
}
export const stations = [
  [-36, 103],
  [-13, 131],
  [13, 131],
  [36, 103],
  [-28, 289],
  [0, 321],
  [28, 289],
].map(
  ([angle, distance]) =>
    new V(
      distance * Math.sin((angle * Math.PI) / 180),
      0,
      -distance * Math.cos((angle * Math.PI) / 180),
    ),
);
export const defenseSpots = [...stations, new V(0, 0, catcherDepth), new V(0, 0.84, -60.5)];

export function perimeter(park: number[]) {
  const wall = [
    new V(-20, 0, 53),
    dugoutPoint(-1, -31, 0, -6.8),
    dugoutPoint(-1, 31, 0, -6.8),
    new V(-146, 0, -73),
  ];
  for (let i = 0; i <= 24; i++) {
    const sector = i / 6,
      j = Math.min(Math.floor(sector), 3),
      angle = ((sector - 2) * Math.PI) / 8;
    const radius = park[j] + (park[j + 1] - park[j]) * (sector - j);
    wall.push(new V(radius * Math.sin(angle), 0, -radius * Math.cos(angle)));
  }
  wall.push(
    new V(146, 0, -73),
    dugoutPoint(1, -31, 0, -6.8),
    dugoutPoint(1, 31, 0, -6.8),
    new V(20, 0, 53),
  );
  return wall;
}
// The ends of the curved lower bowl follow the home-plate side walls
// of the two dugouts. The rear edge runs into the existing grandstand.
export function plateSeat(t: number, row: number) {
  const edge = dugoutPoint(1, 31, 3.8, 3.6);
  const rear = dugoutPoint(1, 31, 10, -6.8);
  const front = new V(edge.x * t, edge.y, 31 + (edge.z - 31) * t * t);
  return front.lerp(
    new V(rear.x * t, 19 - 9 * t * t, 64 + (rear.z - 64) * t * t),
    row,
  );
}

export const penSection = (center: V) =>
  center.z < -275 && Math.abs(center.x) > 65 && Math.abs(center.x) < 195;

// Sample the front of an actual seating section, clear of the crowd mesh,
// roof edge and bullpen fence. Weight sections by area of interest.
export function spectatorSeat(venue: Team, random = Math.random) {
  const wall = perimeter(venue.park);
  const bucket = Math.floor(random() * 6);
  const choices = [
    [0],
    [1, 2, 31, 32],
    [3, 4, 29, 30],
    [5, 6, 7, 8, 9, 10, 11],
    [12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
    [22, 23, 24, 25, 26, 27, 28],
  ][bucket];
  const section = choices[Math.floor(random() * choices.length)];
  const a = wall[section ? section - 1 : 0],
    b = wall[section || wall.length - 1];
  const center = a.clone().lerp(b, 0.5);
  const inward = new V(a.z - b.z, 0, b.x - a.x).normalize().multiplyScalar(section ? 1 : -1);
  if (inward.dot(new V(0, 0, -60).sub(center)) < 0) inward.negate();
  const row = Math.floor(random() * 3);
  if (row === 0 && (section === 0 || section === 1 || section === 32)) {
    const side = section === 1 ? -1 : section === 32 ? 1 : 0;
    const t = side ? side * (0.42 + random() * 0.44) : random() * 0.72 - 0.36;
    const seat = plateSeat(t, 0.08 + random() * 0.56);
    return seat.add(new V(0, 3.4, -1.5)).toArray();
  }
  const height = section === 0 ? 4.6 : section === 2 || section === 31 ? 5.1 : 10;
  const point = a.clone().lerp(b, 0.22 + random() * 0.56);
  const setback = penSection(center) ? 39 : 0;
  const eye = point.addScaledVector(inward, -setback - row * 9);
  eye.y = height + 9 + row * 20 + random() * 5;
  // Avoid the center-field batter's eye and the imported park's upper decks.
  if ((Math.abs(center.x) < 40 && center.z < -300) || venue.venue === 'Globe Life Field') {
    eye.addScaledVector(inward, setback + row * 9 + 6);
  }
  return eye.toArray();
}
