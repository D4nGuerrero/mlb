import { v, type V } from './diamond3d.ts';
import { transition } from './between.ts';
import type { Agent } from './world.ts';
import type { InningBreak } from './warmups.ts';
import { local, pitchPose, throwingHand, toward } from './practiceBall.ts';
import { delivery, rubber, batterPose, receive } from './play3d.ts';
import { battingMotionFor } from './batting.ts';
import type { Pose } from './athlete.ts';
import type { Pitch } from './types.ts';
import { arrival, ease, clamp } from './motion.ts';

const sample: Pitch = {
  kind: 'Practice',
  mph: 80,
  spin: 0,
  x: 0,
  z: 2.1,
  dx: 0,
  dz: 0,
  call: 'Swinging strike',
  flight: null,
};
const points = (p: Pose) => [p.hip, p.shoulders, ...p.hands, ...p.feet, ...p.elbows, ...p.knees];
function shift(p: Pose, offset: V) {
  for (const point of points(p)) point.add(offset);
}
function batPose(b: InningBreak, a: Agent, p: Pose, age: number) {
  const box = a === b.leadoff && b.benchReady;
  const hand = b.world.clubs[a.side].team.bats.find((m) => m.id === a.person.id)?.hand;
  const left = box ? b.left : hand === 'L' || (hand === 'S' && !b.southpaw);
  const period = 7.6 - 1.83 * a.traits.energy + 1.85 * a.traits.composure;
  const phase = (age - 2.1) % period;
  const cycle = !box && a.routine === 'Practice swings' && phase >= 0 && phase < 2.58;
  const motion = battingMotionFor(a.person.id);
  const swing = batterPose(
    cycle ? sample : null,
    cycle ? arrival(sample) + phase * 0.78 - 0.85 : b.now * 0.43,
    left,
    false,
    true,
    motion,
  );
  if (cycle && phase > 1.81) {
    const amount = ease(1.81, 2.58, phase);
    const idle = batterPose(null, b.now * 0.43, left, false, true, motion);
    transition(swing.pose, idle.pose, amount);
    swing.grip.lerp(idle.grip, amount);
    swing.axis.lerp(idle.axis, amount).normalize();
  }
  const offset = box ? v() : a.position.clone().sub(v(swing.pose.hip.x, 0, swing.pose.hip.z));
  shift(swing.pose, offset);
  swing.grip.add(offset);
  const enter = ease(0, 0.77, age);
  transition(p, swing.pose, enter);
  if (box) {
    const dig = Math.sin(Math.PI * clamp(age / 2.4));
    p.feet[0].z += 0.36 * Math.sin(11 * age) * dig;
    p.feet[0].y += 0.12 * Math.abs(Math.sin(11 * age)) * dig;
    p.hip.y -= 0.15 * dig;
  }
  const adjust = a.routine === 'Adjusting batting gloves' ? Math.sin((Math.PI * age) / 2) : 0;
  p.hands[0].lerp(p.hands[1], 0.48 * adjust);
  const removing = a.routine === 'Removing bat weight' ? ease(20, 19.1, b.remaining) : 0;
  if (removing) {
    swing.axis.lerp(v(0.22, -1, 0.16), removing).normalize();
    swing.grip.lerp(local(a, 0.04, 2.59, 1.36), removing);
    p.hands[0].lerp(swing.grip, removing);
    p.hands[1].lerp(swing.grip.clone().addScaledVector(swing.axis, 1.2), removing);
  }
  return { grip: p.hands[0].clone().lerp(swing.grip, enter), axis: swing.axis };
}

function lower(p: Pose, a: Agent, s: number) {
  p.hip.y -= 1.34 * s;
  p.shoulders.y -= 2.36 * s;
  p.shoulders.addScaledVector(a.facing, 1.04 * s);
  p.tilt += 0.72 * s;
  p.hands[0].y -= s * 1.15;
}
export function breakPose(b: InningBreak, a: Agent, p: Pose) {
  const t = b.now,
    age = t - (b.atStation.get(a) ?? t),
    enter = ease(0, 0.48, age);
  if (a.gear === 'bat' && !a.job && (a === b.leadoff || a === b.next)) return batPose(b, a, p, age);
  const kind = a.routine;
  if (a === b.plateUmp) {
    if (kind === 'Brushing home plate') {
      const bend = enter * (1 - ease(1.68, 2.1, age));
      lower(p, a, bend);
      p.hands[0].lerp(v(0.47 * Math.sin(age * 12), 0.28, 0.54), bend);
    }
    if (b.signal !== undefined) {
      const s = t - b.signal,
        raise = ease(0, 0.29, s) * (1 - ease(1.64, 2.3, s));
      p.hands[0].lerp(local(a, -0.77, 6.39, 0.29), raise);
      p.elbows[0].lerp(local(a, -1, 5.28, 0.21), raise);
    }
    if (!a.job && b.remaining < 5)
      transition(p, receive(null, 0, b.left, true, false), ease(5, 2, b.remaining));
    if (!a.job && b.remaining > 25 && b.remaining % 11 < 2) {
      const watch = Math.sin(Math.PI * (b.remaining % 11) * 0.5);
      p.hands[1].lerp(local(a, 0, 4, 1.01), watch);
      p.tilt += watch * 0.72;
    }
    const supply = b.world.supplier;
    if (supply?.job?.kind === 'refill')
      p.hands[0].lerp(
        v(2.68, 3.76, 8.7),
        ease(0, 0.48, supply.age) * (1 - ease(0.63, 1.14, supply.age)),
      );
    return;
  }
  if (kind === 'Raking dirt') {
    const reach = 1.4 + Math.sin(age * 6.1) * 0.54;
    p.hands[1].copy(local(a, 0.23, 2.41, reach));
    p.hands[0].copy(local(a, -0.19, 3.66, reach - 0.46));
    p.shoulders.addScaledVector(a.facing, 0.46);
  }
  if (kind === 'Stretching' || kind === 'Adjusting cap') {
    const amount =
      Math.sin((Math.PI * ((age + 14 * a.traits.energy) % (11 + a.traits.composure * 7))) / 1.62) *
      enter;
    if (kind === 'Stretching') {
      p.hands[0].lerp(local(a, 0.92, 4.45, 0.71), amount);
      p.hands[1].lerp(local(a, 0, 4.37, 0.92), amount);
      p.shoulders.y -= 0.3 * amount;
    } else p.hands[0].lerp(local(a, -0.2, 5.65, 0.61), amount);
  }
  if (kind === 'Working the rubber') {
    const work = Math.sin((Math.PI * age) / 1.65);
    p.feet[0].x += 0.34 * Math.sin(age * 13) * work;
    p.feet[0].y += 0.13 * Math.abs(Math.sin(age * 13)) * work;
    p.tilt += work * 0.72;
  }
  const arm = a === b.pitcher;
  const left = arm && b.southpaw;
  const glove = left ? 0 : 1,
    hand = 1 - glove;
  const pitcher = b.battery.flight;
  if (a === b.pitchingTo && !a.job) {
    const returning =
      pitcher?.from === a
        ? ease(pitcher.began, pitcher.release - 0.14, t) *
          (1 - ease(pitcher.release + 0.36, pitcher.release + 1.08, t))
        : 0;
    const set = kind === 'Adjusting mask' ? 0 : enter;
    transition(p, receive(null, 0, false, false, false), set * (1 - returning));
    if (!set && kind === 'Adjusting mask') p.hands[0].copy(local(a, -0.21, 5.48, 0.55));
    if (returning) {
      p.feet[1].z -= returning * 0.97;
      p.hip.z -= returning * 0.45;
      p.shoulders.z -= returning * 0.55;
    }
  }
  for (const ball of b.balls) {
    if (!ball.active) continue;
    const x = ball.flight;
    const holding = ball.holder === a;
    if (holding) {
      const rub = kind === 'Rubbing baseball' ? 0.1 * Math.sin(t * 17) : 0;
      const carry = a.gear === 'glove' ? glove : hand;
      if (!x || x.from !== a) p.hands[carry].copy(ball.position);
      else
        p.hands[carry].lerp(
          local(a, left ? -0.36 : 0.36, 3.25, 0.75),
          1 - ease(x.began, x.began + 0.45, t),
        );
      if (arm && !a.job && age > 1.45)
        p.hands[hand].lerp(ball.position.clone().add(v(0, rub, 0.12)), ease(1.45, 1.9, age));
      if (a === b.world.supplier && a.job?.kind === 'refill') p.hands[0].copy(ball.position);
    }
    if (x?.from === a && t < x.release + 0.64) {
      if (x.kind === 'pitch') {
        const weight =
          ease(x.began, x.began + 0.38, t) * (1 - ease(x.release + 0.36, x.release + 0.64, t));
        transition(p, pitchPose(x, t), weight);
        if (holding) p.hands[hand].copy(ball.position);
      } else {
        const f = t - x.release;
        const wind = ease(x.began, x.release - 0.24, t) * (1 - ease(0.04, 0.52, f));
        const follow = ease(0, 0.27, f);
        const d = toward(x.start, x.end);
        if (x.crow) {
          const hop = Math.sin(Math.PI * clamp((f + 1.23) / 0.85));
          for (const foot of p.feet) foot.y += hop * 0.48;
          p.hip.y += hop * 0.36;
          p.shoulders.y += hop * 0.36;
          p.feet[1].addScaledVector(d, 0.71 * wind);
        }
        const pos = throwingHand(x, t).addScaledVector(d, 0.32 * follow);
        if (x.kind === 'grounder') {
          p.shoulders.addScaledVector(d, wind * 0.72);
          p.shoulders.y -= 1.31 * wind;
          p.hip.y -= 0.75 * wind;
          pos.y += follow * 1.46;
        } else pos.y -= follow * 1.59;
        p.yaw += wind * (0.64 - 1.16 * ease(-0.24, 0.08, f));
        const reach = ease(x.began, x.began + 0.24, t);
        p.hands[1].lerp(local(a, 0.69, 3.37, 0.75), reach);
        p.hands[0].lerp(holding ? ball.position : pos, reach * (1 - ease(0.26, 0.6, f)));
      }
    }
    const since = t - ball.caught;
    if (x?.to === a || (holding && ball.last?.to === a && since < 0.51)) {
      const pass = x?.to === a ? x : ball.last!;
      if (ball.state === 'loose' && ball.pickupAt === undefined) continue;
      const u = holding
        ? 1 - ease(0.04, 0.51, since)
        : ball.pickupAt !== undefined
          ? ease(0, 0.52, t - ball.pickupAt)
          : ease(pass.arrives - 0.51, pass.arrives, t);
      if (pass.end.y < 1 || ball.state === 'loose') lower(p, a, u);
      const contact = holding || ball.state === 'loose' ? ball.position : pass.end;
      const index = a.gear === 'glove' ? glove : hand;
      if (!holding) p.hands[index].lerp(contact, u);
      p.gloveClose = holding ? u : 0;
      if (a === b.card[3]) {
        p.shoulders.addScaledVector(a.facing, u * 0.44);
        p.feet[1].addScaledVector(a.facing, 0.52 * u);
      }
    }
    if (kind === 'Sweeping tag' && holding) {
      lower(p, a, Math.sin(Math.PI * clamp((t - b.tag!) / 1.05)));
      p.hands[1].copy(ball.position);
    }
  }
  if (arm && b.returned && b.remaining < 4) {
    const ready = delivery(0, left);
    shift(ready, rubber);
    transition(p, ready, ease(4, 1, b.remaining));
  }
}
