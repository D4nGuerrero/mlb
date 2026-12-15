import { step } from './walk.ts';
import { dugoutPoint, depth } from './dugout.ts';
import { clamp, ease } from './motion.ts';
import { headCenter } from './athlete.ts';
import { v } from './diamond3d.ts';

export const seatX = (index: number, d: number) => (6 - index) * 3.32 * d;

// Work is measured in feet of movement. Standing and reaching use an
// equivalent stride. A new pitch or a camera cut never restarts the route.
export function gearRoute(index: number, d: number, id: number) {
  const seat = seatX(index, d);
  const rack = 23.2 * d;
  const foot = 28 * d;
  const circle = v(42 * d, 0.05, 8);
  const local = (x: number, z: number, h = 0) => dugoutPoint(d, x, h - depth, z);
  const exit = local(foot, 7, depth);
  const stand = 3.2;
  const pickup = stand + Math.abs(rack - seat);
  const carry = pickup + 7;
  const stairs = carry + Math.abs(foot - rack);
  const outside = stairs + 10;
  const length = outside + exit.distanceTo(circle);
  const speed = 6.2 + (id % 17) * 0.105;
  const route = (x: number) => {
    if (x < stand) return local(seat, -3 + 2 * clamp(x / stand));
    if (x < pickup) return local(seat + d * (x - stand), -1);
    if (x < carry) return local(rack, -1);
    if (x < stairs) return local(rack + d * (x - carry), -1);
    if (x < outside) {
      const u = (x - stairs) / (outside - stairs);
      return local(foot, -1 + 8 * u, 0.5 * clamp(Math.floor(8 * u + 0.5), 0, 7));
    }
    return exit.clone().lerp(circle, clamp((x - outside) / (length - outside)));
  };
  const helmet = local(rack - 0.55 * d, -2.35, 4.17);
  const knob = local(rack + 0.6 * d, -2.31, 3.09);
  const axis = v(0, -1, 0);
  function sample(distance: number) {
    const p = step(route, distance, 0.79 * speed);
    const rise = ease(0, stand, distance);
    const crouch = (1 - rise) * 0.84;
    p.hip.y -= crouch;
    p.shoulders.y -= crouch;
    for (const hand of [...p.hands, ...p.elbows]) hand.y -= crouch;
    if (distance < stand) {
      for (const [i, k] of [-1, 1].entries()) {
        p.feet[i].lerp(local(seat + 0.4 * k, -1.62, 0.2), 1 - rise);
        p.knees[i].lerp(local(seat + 0.4 * k, -1.61, 1.59), 1 - rise);
      }
    }
    const reach = ease(pickup - 1.6, pickup + 1.5, distance);
    const lift = ease(pickup + 1.5, pickup + 4.5, distance);
    const done = ease(pickup + 4.5, carry, distance);
    const turn = ease(pickup - 1.6, pickup, distance) * (1 - ease(carry, carry + 1.55, distance));
    const face = local(rack, -2).sub(local(rack, -1));
    const yaw = Math.atan2(face.x, face.z);
    p.look = p.yaw = p.yaw + Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * turn;
    p.pelvisYaw = p.yaw;
    const crown = headCenter(p);
    const hat = helmet.clone().lerp(crown, lift);
    hat.y += 0.75 * Math.sin(lift * Math.PI);
    const hand = d > 0 ? 0 : 1;
    p.hands[hand].lerp(hat.clone().add(v(0, 0.16, 0)), reach * (1 - done));
    const grip = p.hands[1 - hand];
    grip.lerp(knob, reach * (1 - lift));
    const held = knob.clone().lerp(grip, lift);
    const angle = Math.PI * 0.81 * lift;
    const barrel = axis.clone().set(-Math.sin(angle) * d, -Math.cos(angle), 0);
    p.gripAxis = barrel;
    return {
      pose: p,
      hat,
      held,
      barrel,
      wearing: lift >= 1,
      phase:
        distance < stand
          ? 'Getting up'
          : distance < pickup
            ? 'Getting equipment'
            : distance < carry
              ? 'Gearing up'
              : distance < outside
                ? 'Leaving dugout'
                : 'Heading on deck',
    };
  }
  return {
    sample,
    route,
    knob,
    helmet,
    speed,
    length,
    stand,
    pickup,
    carry,
    stairs,
    outside,
    circle,
  };
}

// A player who is still getting ready when called finishes his route at
// a jog. Use a minimum rate only when the incoming batter needs the box.
export class Preparation {
  distance = 0;
  readonly route: ReturnType<typeof gearRoute>;
  private clock: number;
  constructor(route: ReturnType<typeof gearRoute>, clock: number) {
    this.route = route;
    this.clock = clock;
  }
  advance(clock: number, approach = -1) {
    const delta = Math.max(0, clock - this.clock);
    this.clock = clock;
    const remaining = this.route.length - this.distance;
    const speed =
      approach >= 0
        ? Math.max(12, remaining / Math.max(delta, 0.06, (1 - approach) * 2.6))
        : this.route.speed;
    this.distance = Math.min(this.route.length, this.distance + delta * speed);
    return this.distance >= this.route.length;
  }
}
