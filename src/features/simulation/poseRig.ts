import * as T from 'three';
import {
  armJoints,
  headCenter,
  kneeOf,
  pelvisRotation,
  torsoRotation,
  type Pose,
} from './athlete.ts';
import { gripBat } from './glove.ts';
import { v, type V } from './diamond3d.ts';
import { rigValues } from './rigData.mjs';
import type { SwingKey } from './batting.ts';

export type RigTracks = Record<string, SwingKey[]>;
export type RigLocks = {
  hands?: boolean;
  rightFoot?: boolean;
  leftFoot?: boolean;
  ikTargets?: boolean;
};
export type RigFrame = { position: V; rotation: T.Quaternion; parentRotation: T.Quaternion };
export type RigPose = { frames: Record<string, RigFrame>; spineLength: number; warnings: string[] };
type Swing = { pose: Pose; grip: V; axis: V };
const up = v(0, 1, 0);
const identity = () => new T.Quaternion();
const direction = (a: V, b: V) => {
  const d = b.clone().sub(a);
  return d.lengthSq() > 1e-10 ? identity().setFromUnitVectors(up, d.normalize()) : identity();
};
const rot = (xyz: number[]) =>
  identity().setFromEuler(
    new T.Euler(
      T.MathUtils.degToRad(xyz[0]),
      T.MathUtils.degToRad(xyz[1]),
      T.MathUtils.degToRad(xyz[2]),
      'XYZ',
    ),
  );
const sideNames = ['right', 'left'] as const;

// These frames are derived from the procedural pose, not a second animation.
export function rigFrames({ pose: p, grip, axis }: Swing): RigPose {
  if (p.rig) return p.rig;
  const frames: Record<string, RigFrame> = {};
  const add = (name: string, position: V, rotation: T.Quaternion, _parent?: string) => {
    frames[name] = {
      position: position.clone(),
      rotation: rotation.clone(),
      parentRotation: rotation.clone(),
    };
  };
  const chest = torsoRotation(p);
  const pelvis = pelvisRotation(p);
  add('pelvis', p.hip, pelvis);
  add('chest', p.shoulders, chest, 'pelvis');
  add(
    'head',
    headCenter(p),
    identity().setFromEuler(new T.Euler(p.tilt, p.look, 0, 'YXZ')),
    'chest',
  );
  const arms = armJoints(p);
  for (const [i, side] of sideNames.entries()) {
    const { shoulder, elbow, hand } = arms[i];
    add(side + 'Shoulder', shoulder, direction(shoulder, elbow), 'chest');
    add(side + 'Elbow', elbow, direction(elbow, hand), side + 'Shoulder');
    const glove = new T.Object3D();
    glove.position.copy(hand);
    gripBat(glove, elbow, axis);
    add(side + 'Wrist', hand, glove.quaternion, side + 'Elbow');
    const hip = v(i ? 0.294 : -0.294, -0.119, 0)
      .applyQuaternion(pelvis)
      .add(p.hip);
    const knee = kneeOf(p, i, hip),
      foot = p.feet[i];
    add(side + 'Hip', hip, direction(hip, knee), 'pelvis');
    add(side + 'Knee', knee, direction(knee, foot), side + 'Hip');
    add(
      side + 'Ankle',
      foot,
      identity().setFromEuler(
        new T.Euler(
          p.shoePitch?.[i] ?? Math.max(0, Math.min(1.3, foot.y - 0.27)),
          p.shoes[i],
          p.shoeRoll?.[i] ?? 0,
          'YXZ',
        ),
      ),
      side + 'Knee',
    );
  }
  add('bat', grip, identity().setFromUnitVectors(up, axis.clone().normalize()));
  return { frames, spineLength: p.hip.distanceTo(p.shoulders), warnings: [] };
}

const parents: Record<string, string> = {
  chest: 'pelvis',
  head: 'chest',
  rightShoulder: 'chest',
  rightElbow: 'rightShoulder',
  rightWrist: 'rightElbow',
  leftShoulder: 'chest',
  leftElbow: 'leftShoulder',
  leftWrist: 'leftElbow',
  rightHip: 'pelvis',
  rightKnee: 'rightHip',
  rightAnkle: 'rightKnee',
  leftHip: 'pelvis',
  leftKnee: 'leftHip',
  leftAnkle: 'leftKnee',
};

// Align a segment to its actual endpoints without discarding axial twist.
export function aimSegment(q: T.Quaternion, a: V, b: V) {
  const d = b.clone().sub(a);
  if (d.lengthSq() < 1e-10) return q.clone();
  return identity().setFromUnitVectors(up.clone().applyQuaternion(q), d.normalize()).multiply(q);
}

// Two-link endpoint lock. Exact endpoints have priority; warn when impossible
// without changing length. A saved manual pose may intentionally violate contact.
function lockChain(
  frames: RigPose['frames'],
  base: RigPose['frames'],
  names: string[],
  target: V,
  warnings: string[],
) {
  const [a, b, c] = names.map((n) => frames[n]);
  const [ba, bb, bc] = names.map((n) => base[n]);
  const l1 = ba.position.distanceTo(bb.position),
    l2 = bb.position.distanceTo(bc.position);
  const delta = target.clone().sub(a.position),
    d = delta.length();
  if (d < 1e-6) {
    warnings.push(names[0] + ' lock: degenerate target');
    return;
  }
  const axis = delta.clone().divideScalar(d);
  const bend = b.position.clone().sub(a.position);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-10) {
    bend.copy(Math.abs(axis.y) < 0.9 ? up : v(1, 0, 0));
    bend.addScaledVector(axis, -bend.dot(axis));
  }
  bend.normalize();
  const reach = d > l1 + l2 + 1e-5 || d < Math.abs(l1 - l2) - 1e-5;
  if (reach) warnings.push(names[0] + ' lock: target exceeds limb reach');
  const along = reach ? (d * l1) / Math.max(1e-6, l1 + l2) : (d * d + l1 * l1 - l2 * l2) / (2 * d);
  const height = reach ? 0 : Math.sqrt(Math.max(0, l1 * l1 - along * along));
  b.position.copy(a.position).addScaledVector(axis, along).addScaledVector(bend, height);
  c.position.copy(target);
  a.rotation = aimSegment(a.rotation, a.position, b.position);
  b.rotation = aimSegment(b.rotation, b.position, c.position);
}

export function applyRig(
  swing: Swing,
  tracks: RigTracks | undefined,
  locks: RigLocks | undefined,
  t: number,
): Swing {
  if (!tracks || !Object.keys(tracks).length) return swing;
  const values = (name: string, mode: string) => rigValues(tracks[name + ':' + mode], t);
  if (!Object.keys(tracks).some((k) => rigValues(tracks[k], t).some((x) => Math.abs(x) > 1e-10)))
    return swing;
  const original = rigFrames(swing),
    base = original.frames,
    frames: RigPose['frames'] = {},
    warnings: string[] = [];
  // FK: local rotations propagate to descendants; translation is in the
  // uncorrected joint's local basis, so the three controls have stable meaning.
  for (const [name, b] of Object.entries(base)) {
    const parent = parents[name],
      parentFrame = parent ? frames[parent] : undefined,
      oldParent = parent ? base[parent] : undefined;
    const parentDelta =
      parentFrame && oldParent
        ? parentFrame.rotation.clone().multiply(oldParent.rotation.clone().invert())
        : identity();
    const q = parentDelta.clone().multiply(b.rotation);
    const position =
      parentFrame && oldParent
        ? b.position
            .clone()
            .sub(oldParent.position)
            .applyQuaternion(parentDelta)
            .add(parentFrame.position)
        : b.position.clone();
    const offset = values(name, 'move'),
      correction = rot(values(name, 'rotate'));
    // Chest tilt rotates the shoulder center around the pelvis, not around
    // a floating shoulder pivot. All descendants follow that movement.
    if (name === 'chest') {
      const pivot = frames.pelvis.position;
      const world = q.clone().multiply(correction).multiply(q.clone().invert());
      position.sub(pivot).applyQuaternion(world).add(pivot);
    }
    position.add(v(offset[0], offset[1], offset[2]).applyQuaternion(q));
    frames[name] = { position, rotation: q.clone().multiply(correction), parentRotation: q };
  }
  const bat = frames.bat;
  const axis = up.clone().applyQuaternion(bat.rotation).normalize();
  for (const side of sideNames) {
    const leg = [side + 'Hip', side + 'Knee', side + 'Ankle'];
    const arm = [side + 'Shoulder', side + 'Elbow', side + 'Wrist'];
    if (locks?.[side === 'right' ? 'rightFoot' : 'leftFoot'])
      lockChain(frames, base, leg, base[leg[2]].position, warnings);
    else if (locks?.ikTargets)
      lockChain(frames, base, leg, frames[leg[2]].position.clone(), warnings);
    if (locks?.hands) {
      const old = base[arm[2]].position.clone().sub(swing.grip).dot(swing.axis);
      lockChain(frames, base, arm, bat.position.clone().addScaledVector(axis, old), warnings);
      // Grip lock keeps the hand's local Y on the handle; roll remains editable.
      frames[arm[2]].rotation = aimSegment(frames[arm[2]].rotation, v(), axis);
    } else if (locks?.ikTargets)
      lockChain(frames, base, arm, frames[arm[2]].position.clone(), warnings);
  }
  const p: Pose = {
    ...swing.pose,
    rig: { frames, spineLength: original.spineLength, warnings },
    fitted: true,
    hip: frames.pelvis.position,
    shoulders: frames.chest.position,
    hands: sideNames.map((s) => frames[s + 'Wrist'].position),
    elbows: sideNames.map((s) => frames[s + 'Elbow'].position),
    feet: sideNames.map((s) => frames[s + 'Ankle'].position),
    knees: sideNames.map((s) => frames[s + 'Knee'].position),
    gripAxis: axis,
  };
  return { pose: p, grip: bat.position, axis };
}
