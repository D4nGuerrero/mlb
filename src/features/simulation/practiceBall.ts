import { Vector3 as V } from 'three';
import type { Agent } from './world.ts';
import { clamp, ease, release } from './motion.ts';
import { delivery, motionFor, rubber, startPoint } from './pitching.ts';
import { pocketDepth } from './homePlate.ts';

export type ThrowKind =
  | 'pitch'
  | 'return'
  | 'grounder'
  | 'throw down'
  | 'long toss'
  | 'relay'
  | 'souvenir'
  | 'handoff';
export type Purpose = 'game' | 'infield' | 'outfield' | 'spare' | 'souvenir';
type Options = {
  speed: number;
  error?: number;
  miss?: boolean;
  pitch?: string;
  left?: boolean;
  bend?: number;
  drop?: number;
};
export type Exchange = {
  from: Agent;
  to?: Agent;
  kind: ThrowKind;
  start: V;
  end: V;
  began: number;
  release: number;
  arrives: number;
  missed: boolean;
  left: boolean;
  pitch?: string;
  bend: number;
  drop: number;
  hops: number;
  crow: boolean;
};
const radius = 0.121,
  gravity = 16.087;
export const toward = (from: V, to: V) => to.clone().sub(from).setY(0).normalize();
export function local(a: Agent, side: number, up: number, forward: number) {
  const d = a.facing;
  return a.position.clone().add(new V(d.z * side + d.x * forward, up, d.z * forward - d.x * side));
}
export function pitchPose(x: Exchange, now: number) {
  const p = delivery(release + now - x.release, x.left, motionFor(x.from.person.id));
  for (const point of [p.hip, p.shoulders, ...p.hands, ...p.feet, ...p.knees, ...p.elbows])
    point.add(rubber);
  return p;
}
// Sample the exact hand path on the same clock as the flight. The view uses
// these anchors too, including when there have been no rendered frames.
export function throwingHand(x: Exchange, t: number) {
  if (x.kind === 'pitch') return pitchPose(x, t).hands[Number(x.left)];
  const { from, start, end, kind } = x,
    d = toward(start, end);
  const low = kind === 'grounder',
    u = ease(x.release - 0.27, x.release, t);
  return start
    .clone()
    .addScaledVector(d, -(1 - u) * (low ? 2.1 : 2.7))
    .add(new V(-d.z, low ? -0.38 : 0.37, d.x).multiplyScalar(1 - u));
}
export function arc(x: Exchange, now: number, out: V) {
  const length = x.arrives - x.release,
    u = clamp((now - x.release) / length);
  out.lerpVectors(x.start, x.end, u);
  if (x.kind === 'grounder') {
    // Successive impacts lose vertical speed, ending in a short hop or a roll.
    const first = 0.41,
      t = u * length;
    if (t < first)
      out.y = (1 - t / first) * x.start.y + (t / first) * radius + gravity * t * (first - t);
    else {
      let age = t - first,
        hop = 0.31;
      while (hop > 0.055 && age > hop) {
        age -= hop;
        hop *= 0.63;
      }
      out.y = radius + (hop > 0.055 ? gravity * age * (hop - age) : 0);
    }
  } else {
    out.y += (gravity * length * length + x.drop) * u * (1 - u);
    out.x += x.bend * u * (1 - u);
  }
  return out;
}
export class PracticeBall {
  readonly id: string;
  purpose: Purpose;
  readonly position = new V();
  readonly velocity = new V();
  holder?: Agent;
  flight?: Exchange;
  last?: Exchange;
  state: 'stored' | 'held' | 'flight' | 'loose' | 'seats' = 'stored';
  caught = -100;
  pickupAt?: number;
  misses = 0;
  throws = 0;
  left = false;
  constructor(id: string, purpose: Purpose) {
    this.id = id;
    this.purpose = purpose;
  }
  get receiver() {
    return this.flight?.to;
  }
  get active() {
    return this.state !== 'stored' && this.state !== 'seats';
  }
  take(a: Agent, now: number) {
    this.holder = a;
    this.state = 'held';
    this.caught = now;
    this.flight = undefined;
    this.velocity.set(0, 0, 0);
    this.position.copy(local(a, 0.36, 3.25, 0.75));
  }
  store() {
    this.state = 'stored';
    this.holder = this.flight = undefined;
    this.velocity.set(0, 0, 0);
  }
  send(now: number, kind: ThrowKind, target: Agent | V, options: Options) {
    const a = this.holder;
    if (!a || this.flight || a.job) return;
    const to = target instanceof V ? undefined : target;
    if (to?.job || to === a) return;
    const dest = target instanceof V ? target : target.position;
    const dir = toward(a.position, dest),
      side = new V(dir.z, 0, -dir.x);
    const gap = a.position.distanceTo(dest),
      pitch = kind === 'pitch',
      low = kind === 'grounder';
    const left = !!options.left,
      crow = kind === 'long toss' && gap > 94;
    const start = pitch
      ? startPoint(left, motionFor(a.person.id))
      : a.position
          .clone()
          .addScaledVector(dir, low ? 1.65 : 1.46)
          .addScaledVector(side, -0.7);
    if (!pitch) start.y += low ? 1.33 : kind === 'throw down' ? 5.51 : 4.95;
    const drift = options.error ?? 0;
    const step = Math.sign(drift) * Math.max(0, Math.abs(drift) - 0.69);
    const end = dest.clone();
    if (to) {
      end.addScaledVector(dir, low ? -1.45 : -1.26).addScaledVector(side, drift);
      end.y += low ? radius : 3.65;
      if (pitch) end.set(drift, 2.01 + (options.drop ?? 0) * 0.12, pocketDepth + 0.18);
      if (step && !pitch) to.move(dest.clone().addScaledVector(side, step), 9);
    }
    const at = now + (pitch ? release + 0.38 : crow ? 1.26 : kind === 'throw down' ? 0.81 : 0.86);
    const x: Exchange = {
      from: a,
      to,
      kind,
      start,
      end,
      began: now,
      release: at,
      arrives: at + Math.max(0.35, start.distanceTo(end) / options.speed),
      missed: !!options.miss,
      left,
      pitch: options.pitch,
      bend: options.bend ?? 0,
      drop: options.drop ?? 0,
      hops: 0,
      crow,
    };
    if (low) end.y = arc(x, x.arrives, new V()).y;
    this.flight = x;
    return x;
  }
  // Return the completed exchange only after a catch or a physical recovery.
  tick(now: number) {
    if (!this.active) return;
    const before = this.position.clone();
    const result = this.sample(now);
    this.velocity.subVectors(this.position, before).multiplyScalar(30);
    if (!this.active) this.velocity.set(0, 0, 0);
    return result;
  }
  private sample(now: number): Exchange | undefined {
    const x = this.flight;
    if (this.holder) {
      const a = this.holder;
      const rest = local(a, (this.left ? -1 : 1) * 0.36, 3.25, 0.75);
      if (this.last && this.last.to === a && now - this.caught < 0.52)
        rest.lerp(this.last.end, 1 - ease(0.08, 0.52, now - this.caught));
      this.position.copy(rest);
      if (!x) return;
      if (now < x.release) {
        this.position.lerp(throwingHand(x, now), ease(x.began, x.began + 0.38, now));
        return;
      }
      this.holder = undefined;
      this.state = 'flight';
      this.throws++;
    }
    if (!x) return;
    const a = x.to;
    if (this.state === 'flight') {
      const lastY = this.position.y;
      arc(x, now, this.position);
      if (x.kind === 'grounder' && this.position.y < 0.16 && lastY >= 0.16) x.hops++;
      if (now + 1e-8 < x.arrives) return;
      if (!a) {
        this.state = 'seats';
        this.purpose = 'souvenir';
        this.flight = undefined;
        return x;
      }
      if (x.missed) {
        this.state = 'loose';
        this.misses++;
        a.wait(0.22 + 0.34 * (1 - a.traits.reaction));
        a.move(x.end.clone().addScaledVector(toward(x.start, x.end), 3.6).setY(0), 9);
        return;
      }
    }
    if (!a) return;
    if (this.state === 'loose') {
      const age = now - x.arrives,
        t = clamp(age / 0.94);
      const fall = Math.sqrt((x.end.y - radius) / gravity);
      const bounce = clamp((age - fall) / 0.32);
      this.position.copy(x.end).addScaledVector(toward(x.start, x.end), 4.6 * t * (2 - t));
      this.position.y =
        Math.max(radius, x.end.y - gravity * age * age) +
        gravity * 0.32 ** 2 * bounce * (1 - bounce);
      if (a.job || t < 1) return;
      this.pickupAt ??= now;
      if (now - this.pickupAt < 0.52) return;
      this.pickupAt = undefined;
      x.end.copy(this.position);
    }
    this.last = x;
    this.take(a, now);
    this.position.copy(x.end);
    return x;
  }
}
