import { getTeamColorPalette } from '../../utils/teamColors.js';
import * as T from 'three';
import { battingShell } from './headgear.ts';
import { uniformKit } from './uniformKit.ts';
import { athlete, headCenter } from './athlete.ts';
import { connect, v, type Model } from './diamond3d.ts';
import { step } from './walk.ts';
import { ease, clamp } from './motion.ts';
import { fieldingGlove } from './glove.ts';
import type { Agent, StadiumWorld } from './world.ts';
import { direction } from './stadiumMap.ts';
import { batMesh } from './batModel.ts';
import { breakPose } from './warmupPose.ts';
import { local } from './practiceBall.ts';
import { yaw } from './dugout.ts';

// Bind pooled renderers to stable people. Only update roots, never traverse
// the thousands of child meshes or require a render pass to sample a pose.
export function worldView(scene: T.Scene, m: Model, world: StadiumWorld) {
  const origin = v(),
    point = v();
  const location: Record<string, Agent['activity']> = {
    bench: 'Bench',
    rail: 'Rail',
    pen: 'Bullpen',
    warm: 'Warming up',
    coach: 'Coaching',
    deck: 'On deck',
    prepare: 'Getting ready',
    walkup: 'At bat',
    pitcher: 'Pitching',
    catcher: 'Catching',
    field: 'Fielding',
    infielder: 'Fielding',
  };
  const heads = new Map<Agent, T.Object3D>();
  function capture(batter: number, running = false) {
    for (const [root, link] of m.roots) {
      if (
        !root.visible ||
        !root.scale.x ||
        root.parent?.visible === false ||
        root.parent?.parent?.visible === false
      )
        continue;
      const { member, point: hip, kind, angle } = link;
      const a = world.agents.get(member);
      if (!a || world.traveling.has(a)) continue;
      const head = hip && root.children.find((child) => child.name === 'playerHead');
      if (head) heads.set(a, head);
      else heads.delete(a);
      const activity = location[kind] ?? (member.id === batter && !running ? 'At bat' : 'Running');
      root.getWorldPosition(origin);
      point.copy(origin);
      if (hip) {
        point.add(hip.clone().applyQuaternion(root.quaternion));
        point.y =
          kind === 'prepare' ? Math.min(0, point.y - 2.72) : kind === 'pitcher' ? origin.y : 0;
      }
      const gear =
        kind === 'hitter' && activity === 'Running'
          ? 'helmet'
          : kind === 'hitter' || kind === 'walkup' || kind === 'deck'
            ? 'bat'
            : kind === 'catcher' ||
                kind === 'infielder' ||
                kind === 'field' ||
                kind === 'pitcher' ||
                kind === 'warm'
              ? 'glove'
              : 'cap';
      world.observe(
        member,
        point,
        angle +
          root.rotation.y +
          (kind === 'bench' || kind === 'rail' ? yaw(direction(a.side)) : 0),
        activity,
        gear,
      );
    }
  }
  function walker(
    side: number,
    role: 'infielder' | 'catcher' | 'umpire' | 'baseUmpire',
    left: boolean,
    staff: boolean,
  ) {
    const team = world.clubs[side].team;
    const rig = athlete(scene, m, team, !side, role, left, staff);
    const hand = m.oval(rig.g, '#a96c49', v(), 0.13, 0.18, 0.14);
    const bat = m.tube(rig.g, '#ca935c', 0.045, 0.11);
    const spare = fieldingGlove(m, 'outfield');
    rig.g.add(spare);
    const cap = rig.helmet.clone();
    rig.g.add(cap);
    const batting = new T.Group();
    rig.head.add(batting);
    let jaw: T.Object3D | undefined;
    function wearHelmet(active: boolean, batsLeft: boolean) {
      batting.visible = active;
      if (!active) return;
      if (!jaw) {
        const color = uniformKit(team)?.cap ?? getTeamColorPalette(team.id).primary;
        jaw = battingShell(m, batting, color, batsLeft, m.badge(team)).getObjectByName('jaw')!;
      }
      jaw.scale.x = batsLeft ? -1 : 1;
      batting.position.copy(rig.helmet.position);
      batting.quaternion.copy(rig.helmet.quaternion);
    }
    const shaft = m.tube(rig.g, '#c99355', 0.052);
    const rake = m.block(rig.g, '#53636e', v(), 2.31, 0.14, 0.23);
    const brush = m.block(rig.g, '#bd8746', v(), 0.55, 0.19, 0.27);
    return { rig, hand, bat, spare, cap, wearHelmet, shaft, rake, brush };
  }
  const pools = new Map<string, ReturnType<typeof walker>[]>();
  const weight = m.mesh(scene, new T.TorusGeometry(0.145, 0.065, 8, 16), '#de4f22', v());
  const weightAxis = v(0, 0, 1);
  const batsLeft = (a: Agent) =>
    world.clubs[a.side].team.bats.find((p) => p.id === a.person.id)?.hand === 'L';
  const helmets = world.clubs.map(({ team }) => {
    const h = new T.Group();
    const color = uniformKit(team)?.cap ?? getTeamColorPalette(team.id).primary;
    battingShell(m, h, color, false, m.badge(team));
    scene.add(h);
    h.visible = false;
    return h;
  });
  for (const a of world.attendants) {
    const stool = new T.Group();
    stool.position.copy(a.home);
    stool.rotation.y = yaw(direction(a.side));
    scene.add(stool);
    m.block(stool, '#223344', v(0, 1.46, 0), 1.6, 0.22, 1.32);
    m.block(stool, '#223344', v(0, 2.27, -0.64), 1.6, 1.37, 0.14);
    for (const x of [-0.65, 0.65])
      for (const z of [-0.52, 0.52]) m.block(stool, '#707c87', v(x, 0.72, z), 0.09, 1.44, 0.09);
  }
  const equipment: T.Mesh[] = [];
  const balls: T.Mesh[] = [];
  const up = v(0, 1, 0);
  const held = v();
  function render(hidden = false, firstCall = false) {
    weight.visible = false;
    for (const pool of pools.values()) for (const { rig } of pool) rig.g.visible = false;
    for (const h of helmets) h.visible = false;
    for (const mesh of [...equipment, ...balls]) mesh.visible = false;
    if (hidden) return;
    let bats = 0,
      count = 0;
    function spareBall(pos: T.Vector3) {
      const ball =
        balls[count] ?? (balls[count] = m.oval(scene, '#fffaf1', v(), 0.121, 0.121, 0.121));
      ball.visible = true;
      ball.position.copy(pos);
      count++;
    }
    for (const [root, link] of m.roots) {
      if (world.traveling.has(world.agents.get(link.member)!)) root.visible = false;
    }
    const used = new Map<string, number>();
    const warm = world.break;
    if (warm) for (const ball of warm.balls) if (ball.active) spareBall(ball.position);
    const loose = world.helmet;
    const bases = world.officials.slice(firstCall && !warm ? 2 : 1);
    for (const a of new Set([...world.attendants, ...bases, ...world.traveling])) {
      const role =
        a === world.officials[0]
          ? 'umpire'
          : a.homeRole === 'Umpiring' || a.homeRole === 'Grounds crew'
            ? 'baseUmpire'
            : (a.target === 'Catching' || a.activity === 'Catching') && a.gear === 'glove'
              ? 'catcher'
              : 'infielder';
      const left = !!(a === warm?.pitcher && warm.southpaw && a.gear === 'glove');
      const staff = a.homeRole === 'Attendant' || a.homeRole === 'Grounds crew' ||
        world.clubs[a.side].staff.includes(a.person);
      const key = a.side + role + left + staff;
      const pool = pools.get(key) ?? [];
      if (!pools.has(key)) pools.set(key, pool);
      const slot = used.get(key) ?? 0;
      used.set(key, slot + 1);
      const { rig, hand, bat, spare, cap, wearHelmet, shaft, rake, brush } =
        pool[slot] ?? (pool[slot] = walker(a.side, role, left, staff));
      rig.g.visible = true;
      rig.setName(a.person);
      if (!warm && a.homeRole === 'Umpiring') a.face(Math.atan2(-a.position.x, -a.position.z));
      const speed = a.velocity;
      const period = 5.25 + a.traits.stride * 1.1 + Math.min(2, speed * 0.12);
      const phaseDistance = a.gait * period;
      const path = (s: number) => a.position.clone().addScaledVector(a.facing, s - phaseDistance);
      const pose = step(path, phaseDistance, period, speed > 10);
      const angle = Math.atan2(a.facing.x, a.facing.z);
      const still = 1 - ease(0, 5, speed);
      const phase =
        a.target === 'Pitching' || a.target === 'Catching' || a.homeRole === 'Umpiring'
          ? 0
          : world.clock * (1.6 + a.traits.energy) + a.person.id;
      const side = v(a.facing.z, 0, -a.facing.x);
      pose.look += still * 0.21 * Math.sin(phase * 0.57);
      pose.tilt +=
        (1 - a.traits.confidence) * 0.045 +
        still * (0.05 * Math.sin(phase) + (a.emotion === 'frustrated' ? 0.17 : 0.01));
      const sit =
        a.homeRole === 'Attendant'
          ? !a.job
            ? 1 - ease(0, 1.8, a.position.distanceTo(a.home))
            : a.job.kind === 'wait'
              ? 1 - ease(0, 0.41, a.age)
              : a.jobs.filter((job) => job.kind === 'move').length <= 1
                ? 1 - ease(0, 1.8, a.position.distanceTo(a.home))
                : 0
          : a.target === 'Bench' && !a.job
            ? 1
            : a.activity === 'Bench'
              ? 1 - ease(0, 0.5, world.clock - world.changedAt)
              : 0;
      for (const [i, k] of [-1, 1].entries()) {
        pose.feet[i].lerp(
          a.position
            .clone()
            .addScaledVector(side, k * 0.39)
            .addScaledVector(a.facing, sit * 1.32)
            .add(v(0, 0.21, 0)),
          still,
        );
        pose.shoePitch![i] *= 1 - still;
        pose.hands[i].lerp(
          a.position
            .clone()
            .addScaledVector(side, k * 0.81)
            .addScaledVector(a.facing, 0.42)
            .add(v(0, 2.65 + 0.13 * Math.sin(phase), 0)),
          still,
        );
      }
      const toss = world.returnThrow;
      if (a === toss?.from && world.clock < toss.release + 0.31) {
        const t = world.clock - toss.release;
        const lift = ease(-0.57, -0.26, t) * (1 - ease(0.02, 0.31, t));
        const reach = ease(-0.26, 0, t);
        pose.hands[0].lerp(
          toss.start
            .clone()
            .addScaledVector(a.facing, -2.26 * (1 - reach))
            .addScaledVector(side, -0.68 * (1 - reach))
            .add(v(0, 0.68 * (1 - reach), 0)),
          lift,
        );
        pose.yaw += 0.53 * lift * (1 - reach);
      }
      if (toss?.next && a === toss.to) {
        pose.hands[1].lerp(toss.end, ease(toss.catchAt - 0.46, toss.catchAt, world.clock));
      }
      if (a === toss?.from) held.copy(pose.hands[0]);
      if (a.job?.kind === 'meet') {
        pose.hands[0]
          .copy(a.position)
          .addScaledVector(a.facing, 1.04)
          .add(v(0, 3.86, 0));
      }
      const slam = a.job?.kind === 'slam';
      if (slam) {
        const rise = ease(0, 0.22, a.age),
          down = ease(0.28, 0.62, a.age),
          recover = ease(0.66, 1.21, a.age);
        pose.shoulders.addScaledVector(a.facing, down * (1 - recover) * 0.9);
        pose.shoulders.y -= 0.48 * down * (1 - recover);
        pose.tilt = 0.52 * down;
        pose.hands[0].lerp(
          headCenter(pose)
            .add(v(0, 0.3 + 0.63 * ease(0.19, 0.3, a.age) - 4.25 * down, 0))
            .addScaledVector(a.facing, down * 1.46),
          rise * (1 - recover),
        );
      }
      if (a.job?.kind === 'pickup') {
        const reach = Math.sin(Math.PI * clamp(a.age / 1.05));
        pose.hip.y -= 1.46 * reach;
        pose.shoulders.y -= 2.32 * reach;
        pose.shoulders.addScaledVector(a.facing, reach * 0.8);
        const target = a.job.item?.spot ?? loose?.spot;
        if (target) pose.hands[0].lerp(target, reach);
        pose.tilt = 0.83 * reach;
      }
      if (sit) {
        pose.hip.y -= 0.84 * sit;
        pose.shoulders.y -= 0.84 * sit;
        for (let i = 0; i < 2; i++) {
          pose.hands[i].y -= 0.57 * sit;
          pose.hands[i].addScaledVector(a.facing, 0.55 * sit);
        }
      }
      if (!warm && a === world.supplier && world.ballsUsed) {
        if (a.job?.kind === 'refill') pose.hands[0].lerp(v(2.68, 3.76, 8.7), ease(0, 0.5, a.age));
        if (a.job?.kind === 'refill' || a.jobs[1]?.kind === 'refill') spareBall(pose.hands[0]);
      }
      if (a.homeRole === 'Attendant') {
        for (const item of world.looseGear) {
          if (item.helper !== a) continue;
          const pos = item.picked ? pose.hands[0] : item.spot;
          if (item.kind === 'ball') {
            if (item.roll && !item.picked) {
              const u = clamp((world.clock - item.roll.start) / 0.4);
              spareBall(item.roll.from.clone().lerp(pos, u * (2 - u)));
            } else spareBall(pos);
          } else {
            const mesh = equipment[bats] ?? (equipment[bats] = batMesh());
            if (!mesh.parent) scene.add(mesh);
            bats++;
            mesh.visible = true;
            mesh.position.copy(pos);
            const lift = !item.picked ? 0 : a.job?.kind === 'pickup' ? ease(0.52, 1, a.age) : 1;
            const axis = a.facing.clone().multiplyScalar(-0.76).setY(0.65);
            mesh.quaternion.setFromUnitVectors(up, item.axis.clone().lerp(axis, lift).normalize());
          }
        }
      }
      const swing = warm && breakPose(warm, a, pose);
      shaft.visible = rake.visible = a.homeRole === 'Grounds crew';
      if (shaft.visible) {
        const use = a.routine === 'Raking dirt';
        rake.position.copy(
          use
            ? local(
                a,
                0.22,
                0.11,
                2.24 + 0.54 * Math.sin((warm!.now - (warm!.atStation.get(a) ?? 0)) * 6.1),
              )
            : local(a, 1, 0.34, 1.21),
        );
        rake.rotation.y = angle;
        connect(shaft, rake.position, rake.position.clone().lerp(pose.hands[1], 1.64));
      }
      brush.visible = a.routine === 'Brushing home plate';
      if (brush.visible) brush.position.copy(pose.hands[0]).add(v(0, -0.13, 0));
      rig.pose(pose);
      heads.set(a, rig.head);
      m.roots.delete(rig.g);
      const battingGear = a.gear === 'helmet' || a.gear === 'bat';
      const wearing = a.gear !== 'bare' && (!slam || a.age < 0.21);
      rig.helmet.visible = wearing && !battingGear;
      wearHelmet(wearing && battingGear, battingGear && batsLeft(a));
      if (rig.glove) rig.glove.visible = a.gear === 'glove';
      hand.visible = !!rig.glove && !rig.glove.visible;
      hand.position.copy(pose.hands[1]);
      rig.shadow.position.y = a.position.y + 0.043;
      bat.visible = a.gear === 'bat' && !slam;
      if (swing && bat.visible) {
        connect(
          bat,
          swing.grip.clone().addScaledVector(swing.axis, -0.35),
          swing.grip.clone().addScaledVector(swing.axis, 2.47),
        );
        if (a === warm!.leadoff && !warm!.benchReady) {
          weight.visible = true;
          weight.position.copy(swing.grip).addScaledVector(swing.axis, 1.48);
          weight.quaternion.setFromUnitVectors(weightAxis, swing.axis);
          const drop = ease(19.1, 18.66, warm!.remaining);
          weight.position.y += (0.13 - weight.position.y) * drop;
          weight.quaternion.slerp(new T.Quaternion().setFromUnitVectors(weightAxis, up), drop);
        }
      } else if (bat.visible)
        connect(
          bat,
          pose.hands[0],
          pose.hands[0]
            .clone()
            .addScaledVector(a.facing, -1.95)
            .add(v(0, 1.86, 0)),
        );
      cap.visible = spare.visible = a.carryingKit;
      spare.position.copy(pose.hands[0]);
      spare.rotation.set(0.73, angle, 0.4);
      cap.position.copy(spare.position).add(v(0, 0.22, 0));
      cap.rotation.y = angle;
      if (loose) {
        const h = helmets[loose.owner.side];
        if (loose.owner === a && !loose.picked) {
          h.visible = !wearing || !slam;
          h.getObjectByName('jaw')!.scale.x = batsLeft(a) ? -1 : 1;
          const t = world.clock - loose.launched;
          if (t < 0) h.position.copy(pose.hands[0]);
          else {
            const fall = Math.min(t, 0.28);
            h.position.copy(loose.origin).lerp(loose.spot, clamp(t / 0.28));
            h.position.y +=
              Math.max(0, 2.75 - 5.75 * fall - 16.087 * fall * fall) +
              Math.max(0, 0.61 * Math.sin(Math.PI * clamp((t - 0.28) / 0.4)));
            h.rotation.set(Math.min(t, 0.8) * 5.25, angle, 1.15 * Math.min(t, 1));
          }
        } else if (loose.helper === a && loose.picked) {
          h.visible = !!a.job;
          h.position.copy(pose.hands[0]);
          h.rotation.y = angle;
        }
      }
    }
  }
  function eyes(a: Agent, azimuth: number, elevation: number, zoom: number) {
    const head = heads.get(a);
    const height = a.activity === 'Bench' ? 4.22 : a.activity === 'Catching' ? 3.4 : 5.34;
    const eye = head?.parent?.visible
      ? head.getWorldPosition(v())
      : a.position.clone().add(v(0, height, 0));
    // Keep the horizon level through a swing or delivery.
    const heading = a.activity === 'At bat' || a.activity === 'Catching'
      ? Math.PI
      : a.activity === 'Pitching' ? 0 : Math.atan2(a.facing.x, a.facing.z);
    const angle = heading + azimuth * Math.PI / 180;
    eye.addScaledVector(v(Math.sin(angle), 0, Math.cos(angle)), 0.32);
    const aim = eye.clone().add(v(Math.sin(angle), Math.tan(elevation * Math.PI / 180), Math.cos(angle)));
    return { eye, aim, fov: clamp(74 / zoom, 10, 100) };
  }
  return { capture, render, held, eyes };
}

export function followView(a: Agent, azimuth: number, elevation: number, zoom: number) {
  const d = direction(a.side);
  const local = a.position
    .clone()
    .sub(v(78 * d, 0, -12))
    .applyAxisAngle(v(0, 1, 0), -yaw(d));
  const inside = Math.abs(local.x) < 31.2 && Math.abs(local.z) < 6.5;
  const rail = inside && local.z > 2 && Math.abs(local.x) < 25;
  const pen = a.activity === 'Bullpen' || a.activity === 'Warming up';
  const aim = a.position
    .clone()
    .add(v(0, a.activity === 'Bench' || a.activity === 'Catching' || pen ? 2.7 : 3.4, 0));
  const heading = (inside ? yaw(d) : pen ? -d * 0.33 : 0) + (azimuth * Math.PI) / 180;
  const pitch = (elevation * Math.PI) / 180;
  const offset = v(
    Math.sin(heading) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(heading) * Math.cos(pitch),
  );
  const eye = aim
    .clone()
    .addScaledVector(offset, (inside ? 5.3 : pen ? 9 : 16) / clamp(zoom, 0.55, 3));
  if (rail) eye.y = Math.max(eye.y, 4.4);
  if (inside && !rail) {
    eye.sub(v(78 * d, 0, -12)).applyAxisAngle(v(0, 1, 0), -yaw(d));
    eye.set(clamp(eye.x, -30, 30), clamp(eye.y, -2.1, 4.47), clamp(eye.z, -5.7, 5.25));
    eye.applyAxisAngle(v(0, 1, 0), yaw(d)).add(v(78 * d, 0, -12));
  } else eye.y = Math.max(eye.y, 0.45);
  return { eye, aim, fov: (inside ? 70 : pen ? 46 : 30) / Math.max(1, zoom / 3) };
}
