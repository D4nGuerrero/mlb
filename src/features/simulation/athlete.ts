import { battingShell, plateMask, umpireBadge } from './headgear.ts';
import { uniformKit, yankeesChest } from './uniformKit.ts';
import { texasChest } from './rangersUniform.ts';
import * as T from 'three';
import type { RigPose } from './poseRig.ts';
import { throwingHand, type PitchGrip } from './throwingHand.ts';
import { battingGlove, fieldingGlove, fitGlove, gripBat } from './glove.ts';
import { getTeamColorPalette } from '../../utils/teamColors.js';
import type { Team } from './types';
import { connect, jerseyDepth, texture, v, type Model, type V } from './diamond3d.ts';

type Role = 'pitcher' | 'hitter' | 'catcher' | 'umpire' | 'infielder' | 'outfield' | 'sideline' | 'baseUmpire';
export interface Pose {
  helmetLift?: number;
  rig?: RigPose;
  fitted?: boolean; // Fitted deliveries already supply solved elbow and knee positions.
  hip: V;
  shoulders: V;
  yaw: number;
  pelvisYaw?: number;
  pelvisRoll?: number;
  pelvisPitch?: number;
  look: number;
  tilt: number;
  feet: V[];
  knees: V[];
  hands: V[];
  signal?: { safe: boolean; amount: number; spread: number };
  elbows: V[];
  shoes: number[];
  shoePitch?: number[];
  shoeRoll?: number[];
  legLength?: number;
  gripAxis?: V;
  pitchGrip?: PitchGrip;
  thrownGlove?: { position: V; spin: number };
  gloveYaw?: number;
  gloveTilt?: number;
  gloveRoll?: number;
  gloveClose?: number;
  gloveLift?: number;
}

export const armLength = 1.066;

// Local +Z points along the fingers, with the palm facing down.
function umpireHand(parent: T.Group, m: Model, side: number) {
  const palm = new T.Group();
  parent.add(palm);
  m.oval(palm, skin, v(0, 0, 0.125), 0.158, 0.081, 0.185);
  const fingers = [0.26, 0.29, 0.27, 0.21].map((length, i) => {
    const base = new T.Group(),
      tip = new T.Group();
    palm.add(base);
    base.position.set(side * (i - 1.5) * 0.07, 0, 0.25);
    m.oval(base, skin, v(0, 0, length * 0.23), 0.039, 0.047, length * 0.33);
    base.add(tip);
    tip.position.z = length * 0.46;
    m.oval(tip, skin, v(0, 0, length * 0.24), 0.037, 0.04, length * 0.32);
    return { base, tip };
  });
  const thumb = m.oval(palm, skin, v(), 0.055, 0.059, 0.125);
  return (p: Pose, elbow: V, hand: V) => {
    const signal = p.signal;
    const amount = signal && (signal.safe || side < 0) ? signal.amount : 0;
    const curl = 0.42 + amount * (signal?.safe ? -0.42 : 0.58);
    for (const { base, tip } of fingers) {
      base.rotation.x = 1.54 * curl;
      tip.rotation.x = 1.65 * curl;
    }
    thumb.position.set(-side * (0.16 - 0.095 * curl), -0.12 * curl, 0.17);
    thumb.rotation.y = side * (1.78 * curl - 0.26);
    palm.position.copy(hand);
    palm.quaternion.setFromUnitVectors(v(0, 0, 1), hand.clone().sub(elbow).normalize());
    if (signal && amount) {
      const yaw = p.yaw + (side * signal.spread * Math.PI) / 2;
      const target = new T.Euler(signal.safe ? 0 : -0.32, yaw, signal.safe ? 0 : -0.95, 'YXZ');
      palm.quaternion.slerp(new T.Quaternion().setFromEuler(target), amount);
    }
  };
}

export function headCenter(p: Pose) {
  if (p.rig) return p.rig.frames.head.position.clone();
  return p.shoulders
    .clone()
    .addScaledVector(p.shoulders.clone().sub(p.hip).normalize(), 0.36)
    .add(v(0, 0.34, 0));
}

export function torsoRotation(p: Pose) {
  if (p.rig) return p.rig.frames.chest.rotation.clone();
  const up = v(0, 1, 0);
  const spine = p.shoulders.clone().sub(p.hip).normalize();
  return new T.Quaternion()
    .setFromUnitVectors(up, spine)
    .multiply(new T.Quaternion().setFromAxisAngle(up, p.yaw));
}

// Index zero is anatomical right. Both the grip constraint and the mesh use
// these sockets, so a torso twist cannot detach the hands from the bat.
export function shouldersOf(p: Pose, rotation = torsoRotation(p)) {
  if (p.rig) return ['rightShoulder', 'leftShoulder'].map((n) => p.rig!.frames[n].position.clone());
  const offset = v(0.666, 0, 0).applyQuaternion(rotation);
  return [p.shoulders.clone().sub(offset), p.shoulders.clone().add(offset)];
}

export function armJoints(p: Pose, sockets = shouldersOf(p)) {
  return sockets.map((shoulder, i) => ({
    shoulder,
    elbow: p.fitted ? p.elbows[i] : hinge(shoulder, p.hands[i], p.elbows[i], armLength),
    hand: p.hands[i],
  }));
}

export function pelvisRotation(p: Pose) {
  if (p.rig) return p.rig.frames.pelvis.rotation.clone();
  return p.pelvisYaw === undefined
    ? torsoRotation(p)
    : new T.Quaternion().setFromEuler(
        new T.Euler(p.pelvisPitch ?? 0, p.pelvisYaw, p.pelvisRoll ?? 0, 'YXZ'),
      );
}

export function hipOf(p: Pose, i: number) {
  if (p.rig) return p.rig.frames[i ? 'leftHip' : 'rightHip'].position.clone();
  return v(i ? 0.294 : -0.294, -0.119, 0)
    .applyQuaternion(pelvisRotation(p))
    .add(p.hip);
}

// Match the tube to its solved endpoints but preserve the authored twist.
function orientSegment(mesh: T.Mesh, rotation: T.Quaternion | undefined, a: V, b: V) {
  connect(mesh, a, b);
  if (!rotation) return;
  const delta = b.clone().sub(a);
  if (delta.lengthSq() > 1e-10) {
    const y = v(0, 1, 0).applyQuaternion(rotation);
    mesh.quaternion.copy(
      new T.Quaternion().setFromUnitVectors(y, delta.normalize()).multiply(rotation),
    );
  }
}

// Share the rendered knee with video review and kinematic checks. The raw
// knees array contains bend hints for procedural poses.
export function kneeOf(p: Pose, i: number, hip: V) {
  return p.fitted ? p.knees[i] : hinge(hip, p.feet[i], p.knees[i], p.legLength ?? 1.47);
}

// Two-link inverse kinematics. The bend hint picks the side of the limb to flex.
export function hinge(a: V, b: V, hint: V, length: number) {
  const axis = b.clone().sub(a),
    distance = axis.length();
  axis.normalize();
  const bend = hint.clone().sub(a);
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  const offset = Math.sqrt(Math.max(0.001, length * length - distance * distance * 0.25));
  return a.clone().lerp(b, 0.5).addScaledVector(bend, offset);
}

const dark = '#101827',
  silver = '#a9b8c7',
  skin = '#bd7b56';

export function surname(name = '') {
  const parts = name
    .trim()
    .replace(/\s+(?:jr\.?|sr\.?|ii|iii|iv)$/i, '')
    .split(/\s+/);
  return parts.slice(parts.length > 1 ? 1 : 0).join(' ');
}

export function athlete(
  parent: T.Object3D,
  m: Model,
  team: Team,
  away: boolean,
  role: Role,
  left = false,
  staff = false,
) {
  const g = new T.Group();
  parent.add(g);
  const mask = role === 'umpire' || role === 'catcher',
    ump = role === 'umpire' || role === 'baseUmpire',
    hitter = role === 'hitter';
  const { primary, secondary } = getTeamColorPalette(team.id);
  const alternate = ump ? undefined : uniformKit(team);
  const vikings = !ump && team.code === 'VIK';
  const yankees = !!alternate && team.code === 'NYY';
  const striped = yankees && team.uniform === 'nyy-home';
  const cap = ump ? dark : alternate?.cap ?? primary,
    pants = ump ? '#424955' : alternate?.pants ?? (away ? '#cdd4de' : '#fefbf5');
  const jersey = ump ? '#141c26' : alternate?.jersey ?? (away ? primary : '#fcfaf5');
  const trim = ump ? silver : alternate?.ink ?? (away ? '#ffffff' : primary);
  const body = new T.Group(),
    pelvis = new T.Group(),
    head = new T.Group();
  head.name = 'playerHead';
  g.add(body, pelvis, head);
  // A tailored profile keeps the waist, chest and neck distinct during rotation.
  const mesh = m.mesh(
    body,
    staff ? m.staffTorso : m.torso,
    jersey,
    v(),
  );
  mesh.scale.z = jerseyDepth;
  if (staff) pelvis.scale.set(1.09, 1, 1.1);
  const waist = m.oval(pelvis, pants, v(0, -0.17, 0), 0.59, 0.39, 0.44);
  if (striped) {
    mesh.material = m.pinstripes(26);
    waist.material = m.pinstripes(22);
  }
  m.oval(pelvis, yankees ? cap : dark, v(0, 0.035, 0), 0.61, 0.13, 0.446);
  const badge = ump ? umpireBadge() : undefined;
  if (role === 'umpire') {
    for (const side of [-1, 1]) {
      m.block(pelvis, '#141821', v(side * 0.63, -0.23, 0.15), 0.28, 0.61, 0.66);
      m.block(pelvis, '#292e37', v(side * 0.63, 0.04, 0.15), 0.32, 0.085, 0.7);
    }
  }
  m.block(pelvis, silver, v(0, 0.043, 0.44), 0.2, 0.12, 0.045);
  m.oval(body, skin, v(0, 1.92, 0), 0.24, 0.42, 0.24);
  m.oval(body, cap, v(0, 1.88, 0), 0.37, 0.078, 0.32);
  if (role === 'baseUmpire') {
    m.block(body, silver, v(0, 1.68, 0.477), 0.25, 0.055, 0.04);
    m.panel(body, badge!, v(0.32, 1.33, 0.46), 0.27, 0.135, true).rotation.y = 0.32;
  } else if (!mask) {
    m.chest(body, [team.code, team.uniform, jersey, trim].join('/'), (c) => {
      c.textAlign = 'center';
      c.fillStyle = trim;
      if (vikings) {
        c.font = '900 70px Georgia, serif';
        c.strokeStyle = '#19102e';
        c.lineWidth = 7;
        c.strokeText('VIKINGS', 128, 125, 244);
        c.fillStyle = secondary;
        c.fillText('VIKINGS', 128, 125, 244);
        c.fillStyle = trim;
        c.fill(new Path2D('M30 145 L128 155 L226 145 L128 170Z'));
        return;
      }
      if (alternate) {
        c.fillStyle = '#002951';
        for (const y of [17, 52, 177, 216, 250]) {
          c.beginPath();
          c.arc(128, y, 3, 0, 2 * Math.PI);
          c.fill();
        }
        if (yankees) yankeesChest(c, striped);
        else texasChest(c, alternate);
        return;
      }
      c.font = '900 65px system-ui';
      c.fillText(team.code, 128, 80, 235);
      c.beginPath();
      c.arc(128, 161, 49, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 7;
      c.strokeStyle = jersey;
      for (const d of [-1, 1]) {
        c.beginPath();
        c.moveTo(128 + d * 30, 121);
        c.quadraticCurveTo(128 - d * 8, 161, 128 + d * 30, 201);
        c.stroke();
      }
    }, staff);
  } else if (!ump) {
    m.oval(body, cap, v(0, 1.1, 0.41), 0.76, 1, 0.23);
    for (let i = 0; i < 7; i++) m.block(body, dark, v(0, 0.55 + i * 0.17, 0.633), 0.94, 0.06, 0.04);
    m.block(body, secondary, v(0, 1.26, 0.65), 0.065, 1.18, 0.036);
  }
  const print = m.lettering(body, trim, alternate, staff);
  const helmet = new T.Group();
  head.add(helmet);
  if (!mask && !hitter) {
    m.panel(helmet, badge ?? m.badge(team), v(0, 0.326, 0.448),
      0.243, ump ? 0.121 : 0.231, true).rotation.x = -0.18;
  }
  if (staff || ump) {
    m.oval(head, skin, v(), 0.35, 0.48, 0.39);
    m.block(head, '#63352d', v(0, -0.16, 0.37), 0.15, 0.02, 0.02);
    for (const d of [-1, 1])
      m.oval(head, dark, v(d * 0.14, 0.04, 0.36), 0.038, 0.032, 0.03);
  } else {
    m.oval(head, skin, v(), 0.35, 0.47, 0.384);
    m.oval(head, skin, v(0, -0.18, 0.09), 0.31, 0.3, 0.33);
    m.oval(head, '#422a23', v(0, 0.04, -0.17), 0.368, 0.409, 0.32);
    m.oval(head, skin, v(0, -0.1, 0.388), 0.076, 0.109, 0.085);
    m.block(head, '#643d33', v(0, -0.248, 0.41), 0.175, 0.022, 0.012);
    for (const d of [-1, 1]) {
      m.oval(head, skin, v(d * 0.345, -0.06, 0), 0.066, 0.107, 0.068);
      m.oval(head, dark, v(d * 0.14, 0.008, 0.356), 0.046, 0.027, 0.027);
      m.block(head, '#4d3229', v(d * 0.136, 0.067, 0.355), 0.13, 0.028, 0.026);
    }
  }
  if (hitter) {
    battingShell(m, helmet, cap, left, m.badge(team), vikings);
  } else {
    m.oval(helmet, cap, v(0, 0.25, -0.03), 0.405, 0.327, 0.47);
    if (!mask) {
      m.oval(helmet, cap, v(0, 0.155, 0.387), 0.391, 0.047, 0.354).rotation.x = 0.09;
      m.oval(helmet, yankees ? cap : alternate?.outline ?? cap, v(0, 0.552, -0.04), 0.071, 0.046, 0.062);
    } else {
      m.oval(helmet, cap, v(0, 0.09, -0.215), 0.402, 0.34, 0.29);
      plateMask(m, head, ump, badge);
    }
  }

  const glove = !ump && !hitter && role !== 'sideline' ? fieldingGlove(m, role, left) : null;
  if (glove) g.add(glove);
  const bare = role === 'pitcher' ? m.oval(g, skin, v(), 0.14, 0.2, 0.12) : null;
  const throwHand = role === 'pitcher' ? throwingHand(g, m, skin, left) : null;
  const limbs = [-1, 1].map((d) => {
    const leadArm = hitter && d === (left ? -1 : 1);
    const sleeve = m.tube(g, jersey, 0.294, 0.242);
    if (alternate?.ink === '#003278') {
      const band = m.tube(sleeve, '#ce1141', 0.256, 0.25);
      band.scale.y = 0.04;
      band.position.y = 0.32;
    }
    if (vikings) {
      const band = m.tube(sleeve, secondary, 0.258, 0.255);
      band.scale.y = 0.075;
      band.position.y = 0.33;
    }
    if (yankees && !striped) {
      const band = m.tube(sleeve, '#ffffff', 0.255, 0.254);
      band.scale.y = 0.035;
      band.position.y = 0.37;
    }
    if (alternate && !yankees && !vikings && d === 1) {
      const flag = texture(96, 64, (c) => {
        c.fillStyle = 'white';
        c.fillRect(0, 0, 96, 64);
        c.fillStyle = '#ce1141';
        c.fillRect(33, 32, 61, 30);
        c.fillStyle = '#002868';
        c.fillRect(2, 2, 31, 60);
        c.fillStyle = 'white';
        c.font = '26px sans-serif';
        c.fillText('★', 6, 41);
      });
      const patch = m.panel(sleeve, flag, v(0.283, -0.06, 0), 0.32, 0.31);
      patch.rotation.set(0, Math.PI / 2, Math.PI);
    }
    const shoe = new T.Group();
    g.add(shoe);
    m.oval(shoe, dark, v(0, -0.061, 0.141), 0.186, 0.138, 0.456);
    m.oval(shoe, '#edeada', v(0, -0.153, 0.16), 0.19, 0.06, 0.463);
    m.block(shoe, cap, v(0, 0.021, 0.22), 0.28, 0.059, 0.16);
    return {
      d,
      shoe,
      thigh: m.tube(g, pants, 0.317, 0.244),
      knee: m.oval(g, pants, v(), 0.25, 0.26, 0.244),
      calf: m.tube(g, pants, 0.228, 0.152),
      stripe: m.tube(g, vikings ? cap : alternate ? '#004282' : ump ? pants : cap, 0.021),
      piping: alternate && !yankees && !vikings ? [m.tube(g, '#ce1141', 0.016), m.tube(g, '#004282', 0.021), m.tube(g, '#ce1141', 0.016)] : null,
      shin: role === 'catcher' ? m.tube(g, cap, 0.253, 0.193) : null,
      shoulder: m.oval(g, jersey, v(), 0.285, 0.285, 0.285),
      arm: m.tube(g, ump ? skin : cap, 0.19, 0.158),
      sleeve,
      cuff: m.tube(g, trim, 0.248, 0.246),
      elbow: m.oval(g, ump ? skin : cap, v(), 0.162, 0.166, 0.162),
      forearm: m.tube(g, role === 'pitcher' || leadArm ? cap : skin, 0.16, 0.105),
      wrist: m.tube(g, hitter ? trim : cap, 0.129),
      strap: hitter ? m.tube(g, secondary, 0.134) : null,
      umpHand: ump ? umpireHand(g, m, d) : null,
      hand: ump
        ? null
        : hitter
          ? battingGlove(g, m, d)
          : throwHand || (glove && d === (left ? -1 : 1))
            ? null
            : m.oval(g, skin, v(), 0.13, 0.154, 0.156),
    };
  });
  if (yankees) {
    for (const limb of limbs) {
      limb.stripe.visible = false;
      if (striped) {
        limb.thigh.material = limb.calf.material = limb.knee.material = m.pinstripes(12);
        limb.shoulder.material = limb.sleeve.material = limb.cuff.material = m.pinstripes(10);
      }
    }
  }
  g.traverse((part) => {
    if (part instanceof T.Mesh && !part.material.transparent) part.castShadow = true;
  });
  const shadow = m.panel(
    g,
    texture(128, 128, (c) => {
      const grad = c.createRadialGradient(64, 64, 3, 64, 64, 64);
      grad.addColorStop(0, '#1f1017a6');
      grad.addColorStop(1, '#1f101700');
      c.fillStyle = grad;
      c.fillRect(0, 0, 128, 128);
    }),
    v(),
    3.55,
    2.05,
    true,
  );
  shadow.rotation.x = -Math.PI / 2;
  let named: Parameters<typeof print>[0];
  function setName(member?: Parameters<typeof print>[0]) {
    named = member;
    print(member);
  }
  function pose(p: Pose) {
    m.locate(g, named, role, p.hip, p.yaw);
    const spine = p.shoulders.clone().sub(p.hip);
    body.position.copy(p.hip);
    body.scale.y = spine.length() / 1.68;
    body.quaternion.copy(torsoRotation(p));
    if (p.rig) {
      body.scale.y = p.rig.spineLength / 1.68;
      body.position
        .copy(p.shoulders)
        .addScaledVector(v(0, 1, 0).applyQuaternion(body.quaternion), -p.rig.spineLength);
    }
    pelvis.position.copy(p.hip);
    pelvis.quaternion.copy(pelvisRotation(p));
    const arms = armJoints(p, shouldersOf(p, body.quaternion));
    head.position.copy(headCenter(p));
    helmet.position.set(0, (p.helmetLift ?? 0) * 0.72, (p.helmetLift ?? 0) * 0.26);
    helmet.rotation.x = -0.23 * (p.helmetLift ?? 0);
    if (p.rig) head.quaternion.copy(p.rig.frames.head.rotation);
    else head.rotation.set(p.tilt, p.look, 0, 'YXZ');
    shadow.position.set(p.hip.x, 0.048, p.hip.z);
    if (role === 'pitcher') {
      shadow.visible = p.hip.z < 3;
      shadow.position.y = 0.038;
    }
    limbs.forEach((limb, i) => {
      const { d } = limb;
      const joint = (x: number, y: number) => v(d * x, y, 0).applyQuaternion(pelvis.quaternion);
      const hip = hipOf(p, i);
      const side = i ? 'left' : 'right';
      const frame = (part: string) => p.rig?.frames[side + part];
      const { shoulder, elbow, hand } = arms[i];
      const foot = p.feet[i];
      const knee = kneeOf(p, i, hip);
      orientSegment(limb.thigh, frame('Hip')?.rotation, hip, knee);
      orientSegment(limb.calf, frame('Knee')?.rotation, knee, foot);
      limb.knee.position.copy(knee);
      const stripe = p.rig
        ? v(0.274 * d, 0, 0).applyQuaternion(limb.thigh.quaternion)
        : joint(0.274, 0);
      connect(limb.stripe, hip.clone().add(stripe), knee.clone().addScaledVector(stripe, 0.91));
      if (limb.piping) {
        const outerHip = hip.clone().addScaledVector(stripe, 1.15);
        const outerKnee = knee.clone().addScaledVector(stripe, 0.91);
        const ankle = foot.clone().addScaledVector(stripe, 0.56);
        const edge = v(0, 0, 0.033).applyQuaternion(pelvis.quaternion);
        connect(limb.stripe, outerHip, outerKnee);
        connect(limb.piping[1], outerKnee, ankle);
        connect(limb.piping[0], outerHip.add(edge), outerKnee.add(edge));
        connect(limb.piping[2], outerKnee, ankle.add(edge));
      }
      if (limb.shin) connect(limb.shin, knee, foot);
      limb.shoe.position.copy(foot);
      limb.shoe.rotation.set(
        p.shoePitch?.[i] ?? Math.max(0, Math.min(1.3, foot.y - 0.27)),
        p.shoes[i],
        p.shoeRoll?.[i] ?? 0,
        'YXZ',
      );
      if (p.rig) limb.shoe.quaternion.copy(p.rig.frames[side + 'Ankle'].rotation);
      limb.shoulder.position.copy(shoulder);
      limb.elbow.position.copy(elbow);
      orientSegment(limb.arm, frame('Shoulder')?.rotation, shoulder, elbow);
      orientSegment(
        limb.sleeve,
        frame('Shoulder')?.rotation,
        shoulder,
        shoulder.clone().lerp(elbow, 0.62),
      );
      orientSegment(
        limb.cuff,
        frame('Shoulder')?.rotation,
        shoulder.clone().lerp(elbow, 0.5),
        shoulder.clone().lerp(elbow, 0.58),
      );
      if (glove && !limb.hand) {
        if (bare && i === (left ? 0 : 1)) {
          bare.visible = !!p.thrownGlove;
          if (p.thrownGlove) {
            bare.position.copy(hand);
            glove.position.copy(p.thrownGlove.position);
            glove.rotation.set(-0.32 - p.thrownGlove.spin, left ? -0.4 : 0.4, 0.22);
            connect(limb.forearm, elbow, hand);
            connect(limb.wrist, elbow.clone().lerp(hand, 0.69), elbow.clone().lerp(hand, 0.86));
            return;
          }
        }
        const wrist =
          throwHand && p.pitchGrip && i === (left ? 1 : 0)
            ? throwHand(hand, p.pitchGrip)
            : fitGlove(glove, p, elbow, hand);
        connect(limb.forearm, elbow, wrist);
        connect(limb.wrist, elbow.clone().lerp(wrist, 0.81), wrist);
        return;
      }
      orientSegment(limb.forearm, frame('Elbow')?.rotation, elbow, hand);
      orientSegment(
        limb.wrist,
        frame('Elbow')?.rotation,
        elbow.clone().lerp(hand, 0.69),
        elbow.clone().lerp(hand, 0.86),
      );
      limb.hand?.position.copy(hand);
      limb.umpHand?.(p, elbow, hand);
      if (limb.strap && limb.hand) {
        connect(limb.strap, elbow.clone().lerp(hand, 0.74), elbow.clone().lerp(hand, 0.79));
        const handle = p.gripAxis ?? v(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
        if (p.rig) limb.hand.quaternion.copy(p.rig.frames[side + 'Wrist'].rotation);
        else gripBat(limb.hand, elbow, handle);
      }
    });
  }
  // Seated and standing sideline poses are baked once for instancing.
  // Keep the arm pivots so reactions can still move the fitted sleeves and hands.
  function station(p: Pose) {
    pose(p);
    g.remove(shadow);
    const sockets = shouldersOf(p);
    limbs.forEach((limb, i) => {
      const pivot = new T.Group();
      pivot.name = i ? 'left' : 'right';
      pivot.position.copy(sockets[i]);
      g.add(pivot);
      for (const part of [limb.shoulder, limb.arm, limb.sleeve, limb.cuff,
        limb.elbow, limb.forearm, limb.wrist, limb.hand]) {
        if (!part) continue;
        part.position.sub(pivot.position);
        pivot.add(part);
      }
    });
  }
  return { g, head, helmet, glove, shadow, pose, setName, station };
}
