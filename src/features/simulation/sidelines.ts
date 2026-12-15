import { uniformKit } from './uniformKit.ts';
import { transition } from './between.ts';
import type { StadiumWorld } from './world.ts';
import { railSpot, deckSpot, baseCoachSpot } from './stadiumMap.ts';
import { depth, yaw, dugoutPoint } from './dugout.ts';
import { arrival, ease } from './motion.ts';
import { walkToPlate } from './walk.ts';
import * as T from 'three';
import { getTeamColorPalette } from '../../utils/teamColors.js';
import { gearRoute, Preparation, seatX } from './onDeck.ts';
import type { ClubRoster, Deployment, Member } from './roster.ts';
import { athlete } from './athlete.ts';
import { battingMotionFor } from './batting.ts';
import { batterPose } from './play3d.ts';
import { connect, texture, v, type Model } from './diamond3d.ts';
import type { Pitch, Team } from './types';

// The bench and staff don't need individual skeletons. Batch shared primitives
// per dugout so the opposite bench can still be culled by the camera.
function batch(group: T.Group, animated = false) {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const parts = new Map<string, T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>[]>();
  group.traverse((o) => {
    if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshLambertMaterial)) return;
    const key = o.geometry.uuid + (o.material.map?.uuid ?? '');
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key)!.push(o);
  });
  const paint = new T.MeshLambertMaterial();
  const updates: (() => void)[] = [];
  for (const meshes of parts.values()) {
    const { geometry, material } = meshes[0];
    const shape = geometry instanceof T.SphereGeometry ? new T.SphereGeometry(1, 10, 7) : geometry;
    const instances = new T.InstancedMesh(shape, material.map ? material : paint, meshes.length);
    meshes.forEach((mesh, i) => {
      instances.setMatrixAt(i, new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
      instances.setColorAt(i, mesh.material.color);
      if (animated) mesh.visible = false;
      else mesh.removeFromParent();
    });
    instances.receiveShadow = true;
    group.add(instances);
    if (animated) {
      instances.frustumCulled = false;
      instances.instanceMatrix.setUsage(T.DynamicDrawUsage);
      const matrix = new T.Matrix4();
      updates.push(() => {
        meshes.forEach((mesh, i) =>
          instances.setMatrixAt(i, matrix.multiplyMatrices(inverse, mesh.matrixWorld)),
        );
        instances.instanceMatrix.needsUpdate = true;
      });
    }
  }
  return () => {
    group.updateWorldMatrix(true, true);
    updates.forEach((fn) => fn());
  };
}

// A local sample for the existing swing pose solver only.
const practice: Pitch = {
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
const dark = '#121c2b';
const white = '#fff9e9';

function uniform(
  m: Model,
  parent: T.Group,
  club: Team,
  away: boolean,
  member: Member,
  role: 'player' | 'manager' | 'coach' | 'base',
  seated = false,
) {
  const g = new T.Group();
  g.name = member.name + ' · #' + member.number + ' · ' + member.title;
  g.userData.person = member.id;
  m.locate(g, member, role === 'base' ? 'coach' : seated ? 'bench' : 'rail');
  parent.add(g);
  const alternate = uniformKit(club);
  const striped = club.uniform === 'nyy-home';
  const primary = alternate?.cap ?? getTeamColorPalette(club.id).primary;
  const skin = ['#af6744', '#db9770', '#80503b', '#e4aa85'][member.id % 4];
  const pants = alternate?.pants ?? (away ? '#c4ccdc' : '#f8f6ed');
  const shirt = alternate?.jersey ?? (role === 'manager' || role === 'coach' || away ? primary : pants);
  const hip = seated ? 1.88 : 3;
  m.lettering(g, v(0, hip + 1.03, 0), shirt === primary ? '#ffffff' : primary, 'bench', alternate)(member);
  const waist = m.oval(g, pants, v(0, hip, 0), 0.61, 0.43, 0.43);
  const torso = m.oval(g, shirt, v(0, hip + 0.98, 0), 0.76, 1.14, 0.49);
  if (striped) waist.material = torso.material = m.pinstripes(24);
  m.oval(g, dark, v(0, hip + 0.2, 0), 0.62, 0.11, 0.44);
  m.oval(g, skin, v(0, hip + 2.3, 0.06), 0.35, 0.48, 0.39);
  m.oval(g, primary, v(0, hip + 2.57, 0.04), 0.4, 0.29, 0.44);
  m.oval(g, primary, v(0, hip + 2.48, 0.45), 0.39, 0.05, 0.32);
  m.panel(g, m.badge(club), v(0, hip + 2.66, 0.49), 0.236, 0.23, true);
  m.block(g, '#723a2f', v(0, hip + 2.14, 0.43), 0.15, 0.02, 0.02);
  for (const d of [-1, 1]) {
    m.oval(g, dark, v(0.14 * d, hip + 2.34, 0.42), 0.038, 0.032, 0.03);
    const knee = v(0.39 * d, 1.55, seated ? 1.4 : 0.13);
    const foot = v(0.48 * d, 0.15, seated ? 1.42 : 0.09 * d);
    const thigh = m.span(g, pants, 0.245, knee, v(0.29 * d, hip, 0), 0.33);
    const calf = m.span(g, pants, 0.17, foot, knee, 0.24);
    if (striped) thigh.material = calf.material = m.pinstripes(12);
    m.oval(g, dark, foot.clone().add(v(0, 0, 0.12)), 0.23, 0.15, 0.44);
    const elbow = v(d * 0.83, hip + 0.75, seated ? 0.63 : 0.16);
    const hand = seated
      ? v(d * 0.39, hip + 0.03, 1.4)
      : role === 'manager'
        ? v(d * 0.34, hip + 1, 0.83)
        : role === 'base'
          ? v(d * 0.56, hip + 0.27, 0.17)
          : v(d * 0.5, hip + 0.68, 1.14);
    const arm = new T.Group();
    arm.name = d < 0 ? 'right' : 'left';
    arm.position.set(d * 0.57, hip + 1.6, 0);
    g.add(arm);
    elbow.sub(arm.position);
    hand.sub(arm.position);
    m.span(arm, shirt, 0.175, elbow, v(), 0.25);
    m.span(arm, role === 'manager' ? shirt : skin, 0.14, elbow, hand, 0.105);
    m.oval(arm, skin, hand, 0.15, 0.16, 0.16);
  }
  if (seated && role !== 'player') {
    m.block(g, dark, v(0, 1.42, 0), 1.55, 0.22, 1.22);
    m.block(g, dark, v(0, 0.18, 0), 0.24, 2.56, 0.24);
  }
  if (role === 'manager') {
    m.block(g, '#9a643f', v(0, seated ? 2.38 : 4, 0.89), 0.76, 0.06, 1).rotation.x = 0.56;
    m.block(g, white, v(0, seated ? 2.42 : 4.04, 0.92), 0.68, 0.025, 0.88).rotation.x = 0.56;
  }
  return g;
}

// A dugout wall phone and its matching bullpen extension. Local +Z points
// down the aisle. The handset, cord and hand share the same moving target.
const calling = (seconds: number) => seconds >= 0 && seconds <= 6.17;
function phone(parent: T.Group, m: Model, roster: ClubRoster, side: number, pen: boolean) {
  const club = roster.team;
  const station = new T.Group();
  station.name = club.code + (pen ? ' bullpen phone' : ' dugout phone');
  // Mount the dugout receiver on the rear wall beside the clubhouse opening.
  station.position.copy(pen ? v(-37, 0, -13.22) : v(side ? -22.8 : 23.65, 0, -5.65));
  parent.add(station);
  const { primary, secondary } = getTeamColorPalette(club.id);
  const staff = uniform(m, station, club, !side, (pen ? roster.answer : roster.call)!, 'coach');
  if (pen) m.panel(station, m.badge(club), v(4.6, 4.2, -0.42), 4.12, 4.12, true);
  if (pen) m.locate(staff, roster.answer, 'pen');
  staff.getObjectByName('right')!.visible = false;
  const x = -1.56;
  m.block(station, dark, v(x, 2.51, -0.52), 0.21, 5.02, 0.24);
  m.block(station, '#c9d2d3', v(x, 4.49, -0.31), 0.98, 1.36, 0.37);
  const sign = texture(256, 64, (c) => {
    c.fillStyle = primary;
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = 'white';
    c.textAlign = 'center';
    c.font = 'bold 43px system-ui';
    c.fillText(pen ? 'DUGOUT' : 'BULLPEN', 128, 48, 232);
  });
  m.panel(station, sign, v(x, 4.99, -0.11), 0.92, 0.23);
  for (let i = 0; i < 12; i++)
    m.block(
      station,
      dark,
      v(x - 0.33 + (i % 3) * 0.15, 4.69 - Math.floor(i / 3) * 0.16, -0.102),
      0.11,
      0.103,
      0.055,
    );
  const light = m.oval(station, secondary, v(x - 0.17, 3.99, -0.09), 0.08, 0.05, 0.05);
  const receiver = new T.Group();
  station.add(receiver);
  m.block(receiver, '#151e29', v(), 0.14, 0.93, 0.16);
  for (const d of [-1, 1]) m.oval(receiver, dark, v(0.066, 0.43 * d, 0), 0.18, 0.156, 0.175);
  m.oval(receiver, '#80503b', v(-0.072, 0, 0), 0.16, 0.17, 0.18);
  const upper = m.tube(station, primary, 0.24, 0.17),
    lower = m.tube(station, '#80503b', 0.16, 0.105);
  const cord = Array.from({ length: 10 }, () => m.tube(station, dark, 0.022));
  const eye = station.localToWorld(pen ? v(-5.4, 5.42, 12) : v(side ? -5.2 : 3.6, 5.7, 6.2));
  const aim = station.localToWorld(v(-0.5, 4.67, 0));
  let last = -1;
  return (seconds: number) => {
    const age = seconds - (pen ? 2.54 : 0);
    staff.visible = upper.visible = lower.visible = pen || calling(seconds);
    const lift = ease(0.38, 1.16, age) * (1 - ease(pen ? 2.73 : 4.98, pen ? 3.46 : 5.85, age));
    const reach = ease(0, 0.38, age) * (1 - ease(pen ? 3.46 : 5.85, pen ? 3.66 : 6.17, age));
    if (last !== age && (last >= 0 || age >= 0 || last === -1)) {
      const hand = v(x + 0.256, 4.39, 0.12).lerp(v(-0.47, 5.04, 0.18), lift);
      receiver.position.copy(hand);
      receiver.rotation.z = 0.37 * lift;
      staff.rotation.x = lift * 0.035 * Math.sin(13 * age);
      staff.getObjectByName('left')!.rotation.x =
        lift * (pen ? -1.08 : -0.47) * (0.84 + 0.16 * Math.sin(6 * age));
      light.material = m.paint(
        age > 0 && age < 1 && Math.sin(age * 27) > 0 ? '#ff352e' : '#164f3d',
      );
      const elbow = v(-0.82 - 0.24 * reach, 3.6 + 0.72 * reach, 0.35 + 0.34 * lift);
      connect(upper, v(-0.58, 4.6, 0), elbow);
      connect(lower, elbow, v(-0.64, 2.81, 0.82).lerp(hand, reach));
      let start = v(x, 3.87, -0.11);
      for (const [i, part] of cord.entries()) {
        const u = (i + 1) / cord.length;
        const end = v(x, 3.87, -0.11).lerp(hand.clone().add(v(0.16 * lift, -0.42, 0)), u);
        end.y -= Math.sin(u * Math.PI) * (1.43 - 0.32 * lift);
        connect(part, start, end);
        start = end;
      }
    }
    last = age;
    return { eye, aim, fov: pen ? 25 + 9 * ease(1.9, 3.58, age) : 37 };
  };
}

function bullpen(scene: T.Scene, m: Model, roster: ClubRoster, side: number, venue: Team) {
  const club = roster.team;
  const d = side ? 1 : -1;
  const angle = (d * Math.PI * 5) / 48;
  const radius = (venue.park[2] + 5 * venue.park[side ? 3 : 1]) / 6;
  const g = new T.Group();
  g.name = club.code + ' bullpen';
  scene.add(g);
  g.position.set((radius + 19) * Math.sin(angle), 10.3, -(radius + 19) * Math.cos(angle));
  g.rotation.y = -angle;
  const { primary, secondary } = getTeamColorPalette(club.id);
  m.block(g, '#356648', v(0, -0.27, 0), 88, 0.54, 29);
  m.block(g, primary, v(0, 3.45, -14), 88, 7, 0.5);
  m.block(g, secondary, v(0, 6.96, -14), 88, 0.22, 0.62);
  m.block(g, dark, v(-25, 8.4, -9), 37, 0.42, 11);
  for (const x of [-42, -9]) m.block(g, dark, v(x, 4.2, -5), 0.2, 8.4, 0.2);
  m.block(g, '#c68b59', v(-21, 1.42, -10), 20, 0.38, 1.8);
  for (let i = 0; i <= 16; i++) m.block(g, dark, v(-44 + i * 5.5, 1.65, 14), 0.11, 3.3, 0.11);
  for (const h of [1, 3.31]) m.block(g, primary, v(0, h, 14), 88, 0.18, 0.19);
  for (const z of [-0.4, 9]) {
    m.block(g, '#985039', v(0, 0.03, z), 73, 0.062, 7.56);
    m.oval(g, '#be7652', v(-30.25, 0.04, z), 5, 0.63, 3.74);
    m.block(g, white, v(-30.25, 0.69, z), 0.5, 0.07, 2);
    m.block(g, white, v(30.25, 0.09, z), 1.4, 0.06, 1.4);
  }
  roster.receivers.forEach((member, i) => {
    const receiver = uniform(m, g, club, !side, member, 'coach', true);
    m.locate(receiver, member, 'pen');
    receiver.position.set(i < 2 ? 32.6 : 23, 0, i === 0 ? -0.4 : i === 1 ? 9 : -11);
    receiver.rotation.y = i < 2 ? -Math.PI / 2 : 0;
  });
  batch(g);
  for (const x of [0, 18, 36]) m.panel(g, m.badge(club), v(x, 3.6, -13.72), 5.5, 5.5, true);
  const call = phone(g, m, roster, side, true);
  const seated = new T.Group();
  g.add(seated);
  const slots = roster.relief.map((member, i) => {
    const chair = uniform(m, seated, club, !side, member, 'player', true);
    m.locate(chair, member, 'pen');
    chair.position.set(-29.6 + i * 2.52, 0, -10);
    const warm = uniform(m, g, club, !side, member, 'player');
    m.locate(warm, member, 'warm');
    warm.position.set(-30, 0.65, -0.4);
    warm.rotation.y = Math.PI / 2;
    return {
      member,
      chair,
      warm,
      arm: warm.getObjectByName('right')!,
      glove: warm.getObjectByName('left')!,
    };
  });
  const refresh = batch(seated, true);
  const view = { eye: g.localToWorld(v(-11, 8, 13)), aim: g.localToWorld(v(-25, 3, -5)), fov: 34 };
  let previous = 'unset';
  return (age: number, clock: number, assignment: Deployment) => {
    const key = assignment.pen.map((p) => p.id).join();
    if (previous !== key) {
      for (const { member, chair, warm } of slots) {
        warm.visible = assignment.pen[0] === member;
        chair.visible = !warm.visible && assignment.pen.includes(member);
        chair.scale.setScalar(chair.visible ? 1 : 0);
      }
      refresh();
      previous = key;
    }
    const active = slots.find((s) => s.warm.visible);
    if (active) {
      const { warm, arm, glove } = active;
      const beat = (clock + side * 1.8) % 5;
      const toss = ease(0.48, 1.4, beat) * (1 - ease(1.82, 2.32, beat));
      arm.rotation.x = toss * 2.75 - ease(1.84, 2.41, beat) * (1 - ease(2.42, 3.21, beat)) * 1.18;
      glove.rotation.x = -toss * 0.65;
      warm.rotation.x = 0.43 * ease(2, 2.41, beat) * (1 - ease(2.5, 3.16, beat));
    }
    return { station: call(age), view };
  };
}

function dugout(scene: T.Scene, m: Model, roster: ClubRoster, side: number, world?: StadiumWorld) {
  const club = roster.team;
  const d = side ? 1 : -1;
  const g = new T.Group();
  g.name = club.code + ' dugout';
  g.position.set(d * 78, -depth, -12);
  g.rotation.y = yaw(d);
  scene.add(g);
  const { primary, secondary } = getTeamColorPalette(club.id);
  m.block(g, '#54606c', v(0, 0, 0), 62, 0.12, 13);
  m.block(g, dark, v(0, 4.42, -6.4), 50, 8.84, 0.36);
  // Both stairs open onto a clear passage at the ends of the bench.
  for (const k of [-1, 1]) {
    const x = k * 28;
    for (let j = 0; j < 7; j++) {
      const height = (7 - j) * 0.5;
      m.block(g, '#687986', v(x, height / 2, 6 - j), 5.8, height, 1);
      m.block(g, '#ffce51', v(x, height + 0.01, 5.56 - j), 5.78, 0.03, 0.1);
    }
    for (const wall of [-1, 1]) {
      m.block(g, '#38495c', v(x + wall * 2.86, 3.75, -16), 0.28, 7.5, 20);
      m.block(g, secondary, v(x + wall * 2.7, 3.65, -16), 0.04, 0.4, 20);
    }
    m.block(g, '#48556a', v(x, 0, -16), 5.8, 0.14, 20);
    m.block(g, dark, v(x, 7.4, -16), 5.8, 0.2, 20);
    m.block(g, '#08101a', v(x, 3.7, -26), 5.8, 7.4, 0.3);
    for (const z of [-9, -15, -21]) {
      m.block(g, white, v(x, 7.23, z), 2.5, 0.1, 0.58);
      m.block(g, '#556275', v(x, 0.09, z), 4.5, 0.015, 2.8);
    }
    const sign = texture(512, 80, (c) => {
      c.fillStyle = primary;
      c.fillRect(0, 0, 512, 80);
      c.fillStyle = white;
      c.font = 'bold 47px system-ui';
      c.textAlign = 'center';
      c.fillText('CLUBHOUSE', 256, 58);
    });
    m.panel(g, sign, v(x, 6.91, -6.18), 5.65, 0.91);
  }
  // A raised step gives the front row a view over the field-level padding.
  m.block(g, '#465969', v(0, 0.88, 4.55), 50, 1.76, 3.85);
  for (let j = 0; j < 3; j++)
    m.block(g, '#5c7181', v(0, (j + 1) * 0.22, 1.12 + 0.61 * j), 50, (j + 1) * 0.44, 0.62);
  m.block(g, primary, v(0, 1.8, 6.39), 50, 3.55, 0.22);
  m.block(g, primary, v(0, 8.68, -2.35), 63, 0.56, 9.3);
  for (const z of [-6.48, 1.78]) {
    m.block(g, secondary, v(0, 8.99, z), 62, 0.04, 0.42);
    m.block(g, white, v(0, 8.99, z * 0.9), 62, 0.04, 0.12);
  }
  m.block(g, secondary, v(0, 8.38, 2.3), 63, 0.18, 0.15);
  m.block(g, '#a4764a', v(0, 1.45, -3.2), 49, 0.27, 2);
  for (const x of [-30.88, -20, -10, 0, 10, 20, 30.88]) {
    m.block(g, dark, v(x, 0.75, -3.2), 0.32, 1.5, 1.8);
    m.block(g, primary, v(x * 0.84, 4.24, 5.6), 0.18, 3.12, 0.18);
    if (Math.abs(x) > 30) m.block(g, primary, v(x, 3.7, -1.95), 0.36, 7.4, 9.1);
  }
  m.span(g, primary, 0.16, v(-25.5, 5.86, 5.6), v(25.5, 5.86, 5.6));
  m.block(g, '#273b4b', v(0, 4.26, 5.6), 50, 1.52, 0.24);
  const sign = texture(1024, 128, (c) => {
    c.fillStyle = primary;
    c.fillRect(0, 0, 1024, 128);
    c.fillStyle = white;
    c.textAlign = 'center';
    c.font = 'bold 82px system-ui';
    c.fillText(club.name.toUpperCase(), 512, 94, 960);
  });
  m.panel(g, sign, v(0, 4.28, 5.74), 12, 1.5);
  m.panel(g, sign, v(0, 9.02, -2.35), 46, 5.75).rotation.x = -Math.PI / 2;
  // A clear aisle links the seats, equipment rack and near stairs.
  m.block(g, primary, v(23.2 * d, 1.92, -3.05), 3.08, 3.84, 1.35);
  m.block(g, '#a87647', v(23.2 * d, 3.85, -2.91), 3.18, 0.12, 1.64);
  for (const x of [-0.93, -0.52, -0.11])
    m.span(
      g,
      '#ba8255',
      0.116,
      v((23.2 + x) * d, 0.12, -2.21),
      v((23.2 + x) * d, 3.18, -2.07),
      0.048,
    );
  batch(g);
  const call = phone(g, m, roster, side, false);
  const rail = new T.Group();
  g.add(rail);
  const seats = roster.bats.map((member, i) => {
    const person = uniform(m, rail, club, !side, member, 'player', true);
    person.position.set(seatX(i, d), 0, -3.2);
    return { person, member, arms: ['right', 'left'].map((n) => person.getObjectByName(n)!) };
  });
  const people = [
    roster.manager!,
    ...roster.rail.filter((c) => c !== roster.manager),
    ...roster.starters,
    ...roster.relief,
  ];
  const cast = people.map((member, slot) => {
    const { i, position } = railSpot(slot, d);
    const seated = member === roster.manager || member.position === 'COAB' || member === roster.call;
    const person = uniform(
      m,
      rail,
      club,
      !side,
      member,
      slot === 0 ? 'manager' : roster.staff.includes(member) ? 'coach' : 'player',
      seated,
    );
    person.position.copy(position);
    if (seated) {
      person.position.y += 1.12;
      person.position.z -= 0.7;
      m.locate(person, member, 'bench');
    }
    return { member, person, seated, arms: ['right', 'left'].map((n) => person.getObjectByName(n)!), i };
  });
  const refresh = batch(rail, true);
  let previous = NaN;
  let last = '';
  const react = (age: number, joy: boolean, clock: number, assignment: Deployment) => {
    const key = [...assignment.field, ...assignment.pen.map((p) => p.id), assignment.rail.includes(roster.call!)].join();
    const tick = age > 0 && age < 5.95 ? Math.ceil(age * 30) : -Math.floor(clock * 8);
    if (tick === previous && key === last) return;
    last = key;
    previous = tick;
    for (const { person, member, arms } of seats) {
      person.visible = assignment.bench.includes(member);
      person.scale.setScalar(person.visible ? 1 : 0);
      if (!person.visible) continue;
      const a = world?.agents.get(member);
      const phase = clock * (0.71 + (a?.traits.energy ?? 0.5) * 0.34) + member.id;
      const wave = ease(0.65, 0.96, Math.sin(phase * 0.39));
      const routine = a?.traits.routine;
      const upbeat = a?.emotion === 'pleased' ? a.traits.celebration : 0;
      const talk = routine === 'talk' ? wave : 0;
      person.rotation.y = 0.16 * Math.sin(phase) + (member.id % 2 ? 1 : -1) * 0.58 * talk;
      person.rotation.x = 0.04 * Math.cos(phase) + (a?.emotion === 'frustrated' ? 0.11 : 0);
      arms.forEach((arm, j) => {
        const reach = routine === 'stretch' || (routine === 'adjust cap' && j === 0);
        arm.rotation.x =
          -(reach ? 1.86 * wave : 0) - upbeat * (1.13 + 0.35 * Math.sin(phase * 8)) - 0.41 * talk;
        arm.rotation.z = (j ? 1 : -1) * (reach ? 0.31 * wave : 0);
      });
    }
    for (const { person, arms, i, member, seated } of cast) {
      person.visible = assignment.rail.includes(member);
      person.scale.setScalar(person.visible ? 1 : 0);
      if (!person.visible) continue;
      if (seated) continue;
      const t = age - 0.13 * (i % 4);
      const amount = ease(0, 0.46, t) * (1 - ease(3.14, 4.5, t));
      const phase = clock * 0.92 + Math.floor(i / 2) * 3.79;
      const chat = (1 - amount) * ease(0.36, 0.93, Math.sin(phase));
      person.rotation.y =
        Math.sin(i * 2.7) * 0.32 +
        chat * (i % 2 ? -1 : 1) * 0.74 +
        0.048 * Math.sin(clock * 1.85 + i);
      const hop = Math.max(0, Math.sin(t * 10 + i)) ** 2;
      person.position.y = (i < 15 ? 1.76 : 1.32) + (joy && i !== 4 ? 0.36 * hop * amount : 0);
      person.rotation.x =
        0.04 * chat * Math.sin(clock * 6 + i) + amount * (joy ? -0.065 : 0.18 + 0.05 * Math.cos(i));
      person.rotation.z = amount * (joy ? 0.105 * Math.sin(i + 5 * t) : 0.05 * Math.cos(i));
      arms.forEach((arm, j) => {
        arm.rotation.x =
          (i % 2 === j ? chat * (-0.45 + 0.26 * Math.cos(clock * 5 + i)) : 0) +
          amount * (joy ? -1.84 - 0.26 * Math.sin(i + j + t * 8) : i % 2 === j ? -1.31 : 0.78);
        arm.rotation.z =
          amount * (j ? 1 : -1) * (joy ? 0.52 + 0.31 * Math.cos(i + j + t * 5) : -0.25);
      });
    }
    refresh();
  };
  return { react, call };
}

export function sidelines(
  scene: T.Scene,
  m: Model,
  clubs: ClubRoster[],
  venue: Team,
  world?: StadiumWorld,
) {
  const teams = clubs.map((roster, side) => {
    const club = roster.team;
    const { react, call } = dugout(scene, m, roster, side, world);
    const pen = bullpen(scene, m, roster, side, venue);
    const group = new T.Group();
    scene.add(group);
    for (const d of [-1, 1]) {
      const box = new T.Group();
      group.add(box);
      box.position.copy(baseCoachSpot(d < 0 ? 0 : 1));
      box.rotation.y = (-d * Math.PI) / 4;
      for (const k of [-1, 1]) {
        if (k === -d) m.block(box, white, v(k * 3, 0, 0), 0.11, 0.025, 20);
        m.block(box, white, v(0, 0, k * 10), 6, 0.025, 0.11);
      }
      batch(box);
      const coach = uniform(m, box, club, !side, roster.bases[d < 0 ? 0 : 1]!, 'base');
      coach.rotation.y = -d * 1.02;
      coach.position.z = 1.8;
      m.oval(box, '#263d34', v(0, 0.01, 1.8), 1.1, 0.023, 0.63);
    }
    const spot = deckSpot(side);
    const mat = m.mesh(scene, new T.CircleGeometry(4.8, 64), clubColor(club), spot);
    mat.rotation.x = -Math.PI / 2;
    m.mesh(scene, new T.RingGeometry(4.67, 4.8, 64), white, spot.clone().setY(0.065)).rotation.x =
      -Math.PI / 2;
    const emblem = m.panel(
      scene,
      m.badge(club),
      spot.clone().add(v(0, 0.025, 0.42)),
      4.8,
      4.8,
      true,
    );
    emblem.rotation.set(-Math.PI / 2, 0, Math.PI);
    const label = texture(512, 80, () => {});
    const name = m.panel(group, label, spot.clone().add(v(0, 0.03, -2.9)), 5.9, 0.95, true);
    name.rotation.set(-Math.PI / 2, 0, Math.PI);
    const d = side ? 1 : -1;
    // Two independent rigs let the outgoing on-deck hitter approach home
    // while his successor is standing up and collecting equipment.
    function rig() {
      const player = athlete(scene, m, club, !side, 'hitter');
      group.add(player.g);
      const bat = m.tube(player.g, '#c08853', 0.047, 0.11);
      const spare = player.helmet.clone();
      group.add(spare);
      return { player, bat, spare, id: -1, job: undefined as Preparation | undefined, joined: 0 };
    }
    const actors = [rig(), rig()];
    const routes = roster.bats.map((member, i) => gearRoute(i, d, member.id));
    let labelId = -1;
    function interiorView(aim: T.Vector3, aisle: boolean) {
      if (!aisle) return { eye: dugoutPoint(d, 28 * d, 7.3, 17), aim, fov: 39 };
      // dugoutPoint takes world elevation. The aisle floor is below the field.
      const x = aim
        .clone()
        .sub(v(d * 78, 0, -12))
        .applyAxisAngle(v(0, 1, 0), -yaw(d)).x;
      const eye = dugoutPoint(d, x + (d * x < -13 ? 10 : -10) * d, 6.39 - depth, 0.32);
      return { eye, aim, fov: 43 };
    }
    function draw(
      hidden: boolean,
      instant: boolean,
      active: boolean,
      assignment: Deployment,
      walking: number | undefined,
      southpaw: boolean,
      age: number,
      winner: number,
      approach: number,
      clock: number,
    ) {
      const stationed = (p: Member) => !world?.traveling.has(world.agents.get(p)!);
      react(
        age,
        winner === side,
        clock,
        world?.traveling.size
          ? {
              ...assignment,
              bench: assignment.bench.filter(stationed),
              rail: assignment.rail.filter(stationed),
              field: new Set([
                ...assignment.field,
                ...Array.from(world.traveling, (a) => a.person.id),
              ]),
            }
          : assignment,
      );
      for (const [node, link] of m.roots)
        if (link.kind === 'coach' && roster.bases.includes(link.member))
          node.visible = stationed(link.member);
      group.visible = active && !hidden;
      const due = assignment.preparing;
      const entering = walking === undefined ? undefined : roster.bats[walking];
      const needed =
        active && !world?.changing ? [entering, due].filter((p): p is Member => !!p) : [];
      let attention = dugoutPoint(d, 0, 4.8, 4);
      let enteringAim = spot;
      let enteringView: ReturnType<typeof interiorView> | undefined;
      let activity = 'On deck';
      let aisle = false;
      let stairs = false;
      for (const actor of actors) {
        actor.player.g.visible = false;
        actor.spare.visible = false;
        if (!needed.some((p) => p.id === actor.id)) actor.id = -1;
      }
      for (const member of needed) {
        const called = member === entering;
        const index = roster.bats.indexOf(member);
        const next = club.bats[index];
        const left = next.hand === 'L' || (next.hand === 'S' && !southpaw);
        const actor = actors.find((a) => a.id === member.id) ?? actors.find((a) => a.id === -1)!;
        const { player, bat, spare } = actor;
        const agent = world?.agents.get(member);
        if (actor.id !== member.id) {
          actor.id = member.id;
          actor.job =
            agent?.preparation ??
            (called || instant || agent?.prepared
              ? undefined
              : new Preparation(routes[index], clock));
          if (agent) agent.preparation = actor.job;
          actor.joined = 0;
          player.setName(member);
          player.g.name = member.name + ' · #' + member.number;
          player.g.userData.person = member.id;
        }
        player.g.visible = true;
        player.g.position.set(0, 0, 0);
        player.g.rotation.y = 0;
        player.helmet.visible = true;
        player.shadow.visible = true;
        const job = actor.job;
        if (!instant && job && !job.advance(clock, called ? approach : -1)) {
          const frame = job.route.sample(job.distance);
          player.pose(frame.pose);
          player.shadow.visible = frame.pose.hip.y > 2.45;
          player.helmet.visible = frame.wearing;
          spare.visible = !frame.wearing;
          spare.position.copy(frame.hat);
          spare.rotation.y = yaw(d);
          connect(bat, frame.held, frame.held.clone().addScaledVector(frame.barrel, 2.47));
          const point = frame.pose.hip.clone().add(v(0, 0.68, 0));
          if (called) {
            enteringAim = point;
            if (job.distance < job.route.outside)
              enteringView = interiorView(point, job.distance < job.route.stairs);
            actor.joined = approach;
          } else {
            activity = frame.phase;
            attention = point;
            aisle = job.distance < job.route.stairs;
            stairs = !aisle && job.distance < job.route.outside;
          }
        } else if (called) {
          if (agent) {
            agent.preparation = undefined;
            agent.prepared = false;
          }
          actor.job = undefined;
          const u = Math.max(0, (approach - actor.joined) / Math.max(0.001, 1 - actor.joined));
          const walk = walkToPlate(spot, u, left, next.id);
          player.pose(walk.pose);
          connect(
            bat,
            walk.grip.clone().addScaledVector(walk.axis, -0.36),
            walk.grip.clone().addScaledVector(walk.axis, 2.47),
          );
          enteringAim = walk.pose.hip.clone().add(v(0, 0.66, 0));
        } else {
          if (agent) {
            agent.preparation = undefined;
            agent.prepared = true;
          }
          actor.job = undefined;
          const cycle = instant ? undefined : agent?.warmup(clock);
          const swing = cycle === undefined ? undefined : Math.min(0.81, -0.81 + cycle * 2.35);
          const { pose, grip, axis } = batterPose(
            swing === undefined ? null : practice,
            swing === undefined ? clock * 0.43 : arrival(practice) + swing,
            left,
            false,
            true,
            battingMotionFor(next.id),
          );
          if (cycle !== undefined && cycle > 0.69) {
            const stance = batterPose(
              null,
              clock * 0.43,
              left,
              false,
              true,
              battingMotionFor(next.id),
            );
            const settle = ease(0.69, 1, cycle);
            transition(pose, stance.pose, settle);
            grip.lerp(stance.grip, settle);
            axis.lerp(stance.axis, settle).normalize();
          }
          player.pose(pose);
          player.g.rotation.y = (side ? 0.56 : -0.56) + 0.17 * Math.sin(clock * 1.38);
          player.g.position
            .copy(spot)
            .sub(v(pose.hip.x, 0, pose.hip.z).applyQuaternion(player.g.quaternion));
          connect(
            bat,
            grip.clone().addScaledVector(axis, -0.36),
            grip.clone().addScaledVector(axis, 2.47),
          );
          attention = spot.clone().add(v(0, 3.2, 0));
        }
        const link = m.roots.get(player.g);
        if (link) link.kind = called ? 'walkup' : actor.job ? 'prepare' : 'deck';
      }
      if (active && labelId !== (due?.id ?? -1)) {
        labelId = due?.id ?? -1;
        const c = (label.image as HTMLCanvasElement).getContext('2d')!;
        c.clearRect(0, 0, 512, 80);
        c.fillStyle = white;
        c.font = 'bold 50px system-ui';
        c.textAlign = 'center';
        if (due) c.fillText('#' + due.number + ' ' + due.name.toUpperCase(), 256, 59, 500);
        label.needsUpdate = true;
      }
      const offset = v(0, 2, 17).applyAxisAngle(v(0, 1, 0), yaw(d));
      return {
        activity,
        enteringAim,
        enteringView,
        dugout:
          aisle || stairs
            ? interiorView(attention, aisle)
            : { eye: attention.clone().add(offset), aim: attention, fov: 28 },
      };
    }
    return { draw, call, pen };
  });
  return (
    side: number,
    assignments: Deployment[],
    walking: number | undefined,
    southpaw: boolean,
    age: number,
    winner: number,
    approach: number,
    change: number,
    clock: number,
    hidden: boolean,
    instant: boolean,
  ) => {
    const angles = teams.map((team, i) => {
      const elapsed = i === 1 - side ? change : -2;
      const assignment = assignments[i];
      const deck = team.draw(
        hidden,
        instant,
        side === i,
        calling(elapsed)
          ? { ...assignment, rail: assignment.rail.filter((p) => p !== clubs[i].call) }
          : assignment,
        walking,
        southpaw,
        age,
        winner,
        approach,
        clock,
      );
      const pen = team.pen(elapsed, clock, assignments[i]);
      return { ...deck, phone: team.call(elapsed), bullpen: pen.station, penView: pen.view };
    });
    const offense = angles[side] ?? angles[0];
    return {
      ...(angles[1 - side] ?? angles[1]),
      dugout: offense.dugout,
      enteringAim: offense.enteringAim,
      enteringView: offense.enteringView,
      activity: offense.activity,
    };
  };
}

function clubColor(club: Team) {
  return new T.MeshLambertMaterial({ color: getTeamColorPalette(club.id).primary });
}
