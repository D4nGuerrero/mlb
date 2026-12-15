import { headCenter, type Pose } from './athlete.ts';
import { progress, type Route } from './baserunning.ts';
import { v, type V } from './diamond3d.ts';
import { ease } from './motion.ts';
import { callAmount, signalCall } from './defense.ts';
import type { FieldThrow } from './types';

// Start with a fresh receiving pose every frame, including after a replay seek.
export function watchPlay(
  pose: Pose,
  left: boolean,
  t: number,
  ball: V | undefined,
  routes: Route[],
  throws: FieldThrow[] = [],
  call?: number,
  runnerClock?: (route:Route)=>number,
) {
  const slot = left ? 1 : -1;
  const rise = ball ? ease(0.08, 0.73, t) : 0;
  let plate = 0;
  const homeThrow = throws.at(-1)?.bag === 4;
  // On extra-base hits several runners can score. Watch the one racing the throw.
  const runner = routes
    .filter((r) => r.to === 4 && r.from > 0 && (homeThrow || r.tag))
    .sort((a, b) => Math.abs(a.touch - (call ?? 0)) - Math.abs(b.touch - (call ?? 0)))[0];
  const decision = homeThrow && call !== undefined ? call : runner?.touch;
  const age = decision === undefined ? -1 : t - (decision + 0.14);
  const signal = callAmount(age);
  const tag = v(-0.35, 1.1, 0.25);
  if (ball && rise) {
    for (const leg of throws) {
      if (leg.bag !== 4) continue;
      const start = Math.max(leg.release, leg.caught - 0.48);
      plate = Math.max(
        plate,
        ease(start, leg.caught, t) * (1 - ease(leg.caught + 0.65, leg.caught + 1, t)),
      );
    }
    // Also cover a runner scoring without a throw. Use the runner's own
    // clock so a compressed home run trot still reaches the plate on cue.
    for (const route of routes) {
      if (route.to !== 4) continue;
      const { s, center, slide } = progress(route,runnerClock?.(route)??t);
      const near =
        ease(route.touch - 0.8, route.touch - 0.1, s) *
        (1 - ease(route.touch + 0.45, route.touch + 1, s));
      if (!near) continue;
      plate = Math.max(plate, near);
      tag.lerp(center.setY(2 - slide), near * 0.35 * (1 - ease(4, 14, center.length())));
    }
    // Step out of the catcher's shadow, then bend for a low tag.
    const step = ease(0.18, 0.97, t);
    const shift = v(slot * 2.55 * step, 0, 0.65 * step);
    plate = Math.max(plate, signal);
    const lift = rise * (0.52 - 0.46 * plate + 0.48 * signal);
    pose.hip.add(shift).y += lift;
    pose.shoulders.add(shift).add(v(0, lift + 0.19 * rise, 0.46 * rise));
    for (const joint of [...pose.hands, ...pose.elbows]) joint.add(shift).y += lift;
    pose.feet.forEach((foot, i) => {
      const delay = (i === 0) === left ? 0 : 0.37;
      const stride = ease(0.14 + delay, 0.58 + delay, t);
      const offset = v(slot * 2.55 * stride, 0.32 * Math.sin(Math.PI * stride), 0.65 * stride);
      foot.add(offset);
      pose.knees[i].add(offset.lerp(shift, 0.5)).add(v(0, lift * 0.5, 0.52 * lift));
    });
  }
  const eye = headCenter(pose).add(v(slot * 0.09, 0.35 - 0.2 * ease(-0.64, -0.2, t), -0.84));
  const aim = v(eye.x - 0.09 * slot, eye.y - 3.41, -6);
  if (ball && rise) {
    // Blend sight lines at equal range so a deep fly doesn't cause a snap.
    const direction = (point: V) => point.clone().sub(eye).normalize();
    const gaze = direction(aim)
      .lerp(direction(ball).lerp(direction(tag), plate), rise)
      .normalize();
    aim.copy(eye).addScaledVector(gaze, 12);
    const turn = Math.atan2(-gaze.x, -gaze.z);
    pose.look = Math.PI + turn;
    pose.yaw = Math.PI + turn * 0.45;
    pose.tilt += rise * (-Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z)) - pose.tilt);
    if (runner) signalCall(pose, !runner.out, age);
  }
  return { eye, aim, fov: 45.8 + rise * (13 + 7 * plate), roll: -0.05 * slot * (1 - rise) };
}
