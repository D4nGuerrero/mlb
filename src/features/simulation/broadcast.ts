import { perimeter } from './stadiumMap.ts';
import { leadPose, pickoffFrame } from './pickoff';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../../utils/baseUrl.js';
import type { StadiumWorld } from './world';
import { followView, worldView } from './worldView';
import { buildClub, deployment } from './roster';
import { returnFrame, trackFromPlate, transition } from './between';
import { throwGlove } from './gloveThrow';
import { returnToBench, salute, settle, relaxedTrot, leaveBox, step } from './walk';
import { dugoutPoint } from './dugout';
import { callTime, type Program } from './presentation';
import * as T from 'three';
import { scenery } from './scenery';
import { sidelines } from './sidelines';
import type { Play, Team, Pitch, Game } from './types';
import {
  arrival,
  driveReaction,
  noDoubt,
  clamp,
  ease,
  flightDuration,
  flightRate,
  flightTime,
  foulPoint,
  looseFoul,
  seatsTime,
  pocketTime,
  reachesMitt,
  release,
} from './motion';
import { ballpark, ballShadow, connect, models, v, type V } from './diamond3d';
import { athlete, type Pose } from './athlete';
import { defenderPose } from './defenderPose';
import type { Member } from './roster';
import { watchPlay } from './plateUmpire';
import {
  battedPoint,
  delivery,
  pitchPoint,
  pocketTarget,
  receive,
  rubber,
  target3d,
} from './play3d';
import { basePlan, onBase, progress, runnerPose, waiting } from './baserunning';
import { firstBase, hitterMotion } from './runner';
import { groundPlay, groundPoint } from './infield';
import { body, defenseFrame, stealFrame, thrownBall } from './defense';
import { backupFirst, liveBall, liveFrame } from './fielding';
import { createBat } from './batModel';
import { plateCamera, swingClock, useAimCamera, type HitterLens } from './hitting';
import { ballRotation } from './ballSpin';
import { baseball } from './baseball.ts';
import { loadGlobeLifeField } from './globeLifeField';
import type { Difficulty } from './difficulty';
import { baseballRadius, motionFor, motionTime, referenceView } from './pitching';

export const cameras = [
  'Broadcast',
  'Free camera',
  'Whole field',
  'Spectator',
  'Manager',
  'Follow player',
  'Dugout',
  'Bullpen',
  'Center field',
  'Behind plate',
  'Umpire',
  'Catcher',
  'Pitcher',
  'Pitcher side',
  'Pitcher only',
  'Baserunning',
  'First base',
  'Third base',
] as const;
export type Camera = (typeof cameras)[number];
export const initialOrbit = { azimuth: -65, elevation: 9, zoom: 1, followHand: false };
export type Orbit = typeof initialOrbit & {
  pitcherName?: string;
  seat?: [number, number, number];
  subject?: string;
  firstPerson?: boolean;
  maskView?: boolean;
  marker?: boolean;
  free?: boolean;
  // In eye-level mode center stores the camera position instead of an orbit pivot.
  walk?: boolean;
  target?: string;
  sideView?: boolean;
  preview?: Pitch;
  followBall?: boolean;
  center?: [number, number, number];
  // Aim used when Free camera is opened from another mode. Unlike center, it
  // does not drop the ground marker.
  anchor?: [number, number, number];
  // Radius and lens at zoom 1. Set together so Free camera can match the mode
  // it was opened from. Absent values keep the inspect-orbit defaults.
  distance?: number;
  fov?: number;
  roll?: number;
  // Clip plane of that mode. The catcher and eye lenses sit inside a mesh,
  // and a closer plane draws the inside of the helmet instead of the field.
  near?: number;
};
// Side view of contact: 3.5 ft toward the open side, 5.6 up, 2.8 toward the pitcher.
const inspectDistance = Math.hypot(3.5, 5.6, 2.8);
export function inspectOrbit(batsLeft: boolean): Orbit {
  return {
    free: true,
    azimuth: (Math.atan2(batsLeft ? -3.5 : 3.5, 2.8) * 180) / Math.PI,
    elevation: (Math.asin(5.6 / inspectDistance) * 180) / Math.PI,
    zoom: 1,
    followHand: false,
  };
}

// Spectator and the eye lenses look at a point one step along the gaze.
// That matches the picture, but an orbit that close spins in place. Slide
// the pivot farther along the same ray. The eye, the look direction, and
// the lens stay put.
function framedAim(
  eye: [number, number, number],
  aim: [number, number, number],
): [number, number, number] {
  const dx = aim[0] - eye[0];
  const dy = aim[1] - eye[1];
  const dz = aim[2] - eye[2];
  const near = Math.hypot(dx, dy, dz);
  if (near > 2.5 || near < 1e-6) return aim;
  const ix = dx / near;
  const iy = dy / near;
  const iz = dz / near;
  const along = (t: number): [number, number, number] => [
    eye[0] + ix * t,
    eye[1] + iy * t,
    eye[2] + iz * t,
  ];
  if (Math.abs(iz) > 1e-4) {
    const t = -eye[2] / iz;
    const hit = along(t);
    if (t > 4 && t < 420 && hit[1] > -1 && hit[1] < 48 && Math.abs(hit[0]) < 160) return hit;
  }
  if (iy < -1e-3) {
    const t = -eye[1] / iy;
    const hit = along(t);
    if (t > 4 && t < 280 && Math.abs(hit[0]) < 220 && hit[2] < 90 && hit[2] > -420) return hit;
  }
  return along(24);
}

// Inverse of the Free-camera placement: offset from the aim is
// (sin a cos e, sin e, cos a cos e) * distance. atan2(dx, dz) recovers a
// because that offset's x and z are sin a and cos a times the same positive scale.
export function orbitFromFrame(frame: {
  ball?: [number, number, number];
  eye: [number, number, number];
  fov: number;
  aim: [number, number, number];
  near?: number;
  roll?: number;
}, pivot?: [number, number, number]): Orbit {
  const aim = pivot ?? framedAim(frame.eye, frame.aim);
  const dx = frame.eye[0] - aim[0];
  const dy = frame.eye[1] - aim[1];
  const dz = frame.eye[2] - aim[2];
  const distance = Math.hypot(dx, dy, dz) || inspectDistance;
  return {
    free: true,
    azimuth: (Math.atan2(dx, dz) * 180) / Math.PI,
    elevation: (Math.asin(Math.min(1, Math.max(-1, dy / distance))) * 180) / Math.PI,
    zoom: 1,
    followHand: false,
    anchor: [aim[0], aim[1], aim[2]],
    distance,
    fov: frame.fov,
    near: frame.near,
    roll: frame.roll,
  };
}
// A broadcast lens can be hundreds of feet from its target. Preserve that
// optical center when zooming. Inspection presets still dolly around contact.
export function freeProjection(p: Orbit) {
  const radius = p.distance ?? (p.sideView ? 30 : inspectDistance);
  const base = p.fov ?? (p.sideView ? 16 : 35);
  const half = Math.tan(base * Math.PI / 360);
  const optical = p.distance !== undefined && p.fov !== undefined;
  const distance = optical ? radius : radius / p.zoom;
  const tangent = optical ? half / p.zoom : half;
  return {
    distance,
    fov: Math.atan(tangent) * 360 / Math.PI,
    height: 2 * distance * tangent,
    minZoom: optical ? Math.min(1, half / Math.tan(105 * Math.PI / 360)) : 0.1,
    maxZoom: optical ? Math.max(1, Math.min(10, half / Math.tan(0.75 * Math.PI / 360))) : 10,
    sensitivity: optical ? clamp(tangent / Math.tan(35 * Math.PI / 360), 0.025, 1) : 1,
  };
}

export function cameraFloor(x: number, z: number) {
  const underStand = (Math.abs(x) + z - 66) / Math.SQRT2;
  const along = (Math.abs(x) - z - 90) / Math.SQRT2;
  return Math.abs(along) < 31 && underStand > -6.5 && underStand < 26 ? -3.2 : 0.28;
}

const warmup: Pitch = {
  kind: 'Four-seam',
  mph: 95,
  spin: 2300,
  x: 0,
  z: 2.7,
  dx: 0,
  dz: 1.3,
  call: 'Called strike',
  flight: null,
};

function dispose(root: T.Object3D) {
  const materials = new Set<T.Material>(),
    geometries = new Set<T.BufferGeometry>();
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line) {
      if (o instanceof T.InstancedMesh) o.dispose();
      geometries.add(o.geometry);
      for (const mat of [o.material].flat()) materials.add(mat);
    }
  });
  geometries.forEach((g) => g.dispose());
  for (const material of materials) {
    if ('map' in material && material.map instanceof T.Texture) material.map.dispose();
    material.dispose();
  }
}

function collisionFence(venue: Team) {
  const group = new T.Group();
  // The generic park has 24 straight wall panels between the foul poles.
  const edge = perimeter(venue.park).slice(4, 29).map(point => point.setY(10));
  if (venue.venue === 'Globe Life Field' && venue.wall) {
    edge.length = 0;
    for (let i = 0; i <= 360; i++) {
      const sector = i / 90;
      const j = Math.min(3, Math.floor(sector));
      const sample = (a: number[]) => a[j] + (a[j + 1] - a[j]) * (sector - j);
      const angle = (sector - 2) * Math.PI / 8;
      const r = sample(venue.park);
      edge.push(v(r * Math.sin(angle), sample(venue.wall), -r * Math.cos(angle)));
    }
  }
  const geometry = new T.PlaneGeometry(1, 1, edge.length - 1, 1);
  edge.forEach(({ x, y, z }, i) => {
    geometry.attributes.position.setXYZ(i, x, y, z);
    geometry.attributes.position.setXYZ(i + edge.length, x, 0, z);
  });
  const overlay = { color: 0xff2020, transparent: true, depthWrite: false, depthTest: false };
  const face = new T.Mesh(geometry, new T.MeshBasicMaterial({ ...overlay, opacity: 0.42, side: T.DoubleSide }));
  const top = new T.Line(new T.BufferGeometry().setFromPoints(edge), new T.LineBasicMaterial(overlay));
  face.renderOrder = 100;
  top.renderOrder = 101;
  group.add(face, top);
  return group;
}

export function createBroadcast(
  canvas: HTMLCanvasElement,
  venue: Team,
  clubs: Team[],
  world?: StadiumWorld,
) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!context) return null;
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  renderer.setSize(1440, 810, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const lens = new T.PerspectiveCamera(30, 16 / 9, 0.3, 1100);
  const night = !!venue.night;
  const centerSky = scenery(
    scene,
    venue.horizon ?? 'City skyline',
    night,
    venue.venue === 'Globe Life Field',
  );
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    centerSky(camera);
  };
  scene.fog = new T.Fog(night ? '#172649' : '#d2e2ed', night ? 180 : 380, night ? 710 : 1000);
  scene.add(
    new T.HemisphereLight(
      night ? 0xa8baff : 0xfffaff,
      night ? 0x697da0 : 0xffdfcc,
      night ? 1.15 : 1.96,
    ),
  );
  const sun = new T.DirectionalLight(night ? 0xf0f6ff : 0xfff9e9, night ? 1.45 : 2.11);
  sun.position.set(-34, 83, 12);
  sun.target.position.set(0, 0, -28);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -36,
    right: 36,
    top: 38,
    bottom: -38,
    near: 20,
    far: 180,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.normalBias = 0.022;
  sun.shadow.bias = -0.00013;
  scene.add(sun, sun.target);
  const rim = new T.DirectionalLight(0xc8eaff, 0.91);
  rim.position.set(22, 33, -39);
  scene.add(rim);
  const m = models();
  let closed = false;
  if (clubs.some(team => team.code === 'VIK')) {
    new GLTFLoader().load(assetUrl('viking-helmet.glb'), ({ scene: shell }) => {
      if (closed) return dispose(shell);
      // The GLB's main shell is 0.22 units wide, with the brow facing +Z.
      shell.scale.set(3.85, 3.35, 4.05);
      shell.position.set(0, -0.135, -0.015);
      m.viking.model = shell;
      const mounts: T.Object3D[] = [];
      scene.traverse(node => { if (node.name === 'vikingMount') mounts.push(node); });
      for (const mount of mounts) {
        mount.children[0].visible = false;
        mount.add(shell.clone());
      }
      renderer.render(scene, lens);
    });
  }
  const generic = new T.Group();
  scene.add(generic);
  const fanClock = { value: 0 };
  const cheer = { value: new T.Vector3(0, -10, 0) };
  const earlyFans = { value: 0 };
  ballpark(scene, m, venue, generic, fanClock, cheer, earlyFans);
  const people = world && worldView(scene, m, world);
  const squads = world?.clubs ?? clubs.map((team) => buildClub(team, team.uniformSeed));
  const personnel = sidelines(scene, m, squads, venue, world);
  let rosterKey = '';
  let assignments: ReturnType<typeof deployment>[] = [];
  let status:
    | { club: (typeof squads)[number]; assignment: ReturnType<typeof deployment>; activity: string }
    | undefined;
  let statusKey = '';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const start = performance.now();
  let lastDraw = start;
  let idle = false;
  let refreshIdle: (() => void) | undefined;
  let visible = false;
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  observer.observe(canvas);
  // Between pitches there is no game loop. Only refresh visible, idle poses,
  // reusing the last shadow map for their small movements.
  const idleTimer = window.setInterval(() => {
    if (!idle || !visible || document.hidden || reducedMotion.matches) return;
    const now = performance.now();
    if (now - lastDraw < 90) return;
    fanClock.value = (now - start) / 1000;
    renderer.shadowMap.autoUpdate = false;
    try {
      refreshIdle?.();
    } finally {
      renderer.shadowMap.autoUpdate = true;
    }
  }, 100);
  const stadium =
    venue.venue === 'Globe Life Field'
      ? loadGlobeLifeField(scene, generic, () => renderer.render(scene, lens))
      : undefined;
  const model = baseball(scene, () => renderer.render(scene, lens));
  const { ball } = model;
  const shadow = ballShadow(scene);
  const ballFocus = v(0, 2.5, 0);
  const cameraFocus = v(0, 2.5, 0);
  const framed = { eye: v(0, 8, 20), aim: v(0, 2.5, 0), fov: 35, near: 0.3, roll: 0 };
  const marker = new T.Group();
  for (const [inside, outside, opacity] of [
    [0.95, 1, 0.96],
    [0.9, 1.06, 0.35],
    [0.83, 1.14, 0.19],
    [0.7, 1.26, 0.08],
  ]) {
    const ring = new T.Mesh(
      new T.RingGeometry(inside, outside, 80),
      new T.MeshBasicMaterial({
        color: 0x48f7e4,
        transparent: true,
        opacity,
        depthWrite: false,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    marker.add(ring);
  }
  scene.add(marker);
  let debugFence: T.Group | undefined;
  const trail = Array.from({ length: 9 }, (_, i) => {
    const segment = m.tube(scene, '#fff5cd', 0.074 * (1 - i / 10));
    segment.material = new T.MeshBasicMaterial({
      color: '#fffbd0',
      transparent: true,
      opacity: (9 - i) * 0.069,
      depthWrite: false,
    });
    return segment;
  });
  const bat = createBat(scene, () => renderer.render(scene, lens));
  const actors = new Map<string, ReturnType<typeof players>>();
  const runners = new Map<number, ReturnType<typeof athlete>>();
  const defenders = new Map<Member, ReturnType<typeof athlete>>();
  const official = athlete(scene, m, clubs[0], false, 'baseUmpire');
  function players(side: number, left: boolean, batsLeft: boolean) {
    const defensive = clubs[1 - side],
      offense = clubs[side];
    const pitcher = athlete(scene, m, defensive, side === 1, 'pitcher', left);
    pitcher.g.position.copy(rubber);
    const hitter = athlete(scene, m, offense, side === 0, 'hitter', batsLeft);
    const catcher = athlete(scene, m, defensive, side === 1, 'catcher');
    const umpire = athlete(scene, m, defensive, side === 1, 'umpire');
    return { pitcher, hitter, catcher, umpire };
  }

  function draw(
    side: number,
    left: boolean,
    batsLeft: boolean,
    event: Play | undefined,
    time: number,
    camera: Camera,
    motion = motionFor(),
    orbit: Orbit = initialOrbit,
    occupied: Game['bases'] = [],
    hitting: boolean | 'inspect' | 'replay' = false,
    pitchRate = 1,
    hitterLens: HitterLens = 'Wide',
    padReady = false,
    batterId = event ? clubs[side].bats?.[event.batter]?.id : undefined,
    readyDifficulty?: Difficulty,
    onDeck?: number,
    show?: Program,
    pitcherName?: string,
    sides?: Game['sides'],
    committed?: Game,
    showFence = false,
  ) {
    if (showFence && !debugFence) {
      debugFence = collisionFence(venue);
      scene.add(debugFence);
    }
    if (debugFence) debugFence.visible = showFence;
    lastDraw = performance.now();
    if (!event || hitting === true) world?.advance(lastDraw / 1000);
    if (hitting === true && !event) world?.release();
    const replay = hitting === 'inspect' || hitting === 'replay';
    const elapsed = time;
    const sequence = show?.frame(time, camera === 'Broadcast' && !replay);
    const changing = event?.changed && time < 0;
    const shot =
      sequence?.shot ??
      (changing && camera === 'Broadcast' ? (time < -3.3 ? 'phone' : 'bullpen') : 'live');
    const approach = sequence?.approach ?? -1;
    time = sequence?.picture ?? time;
    idle = !event && !replay && (!!world || camera !== 'Pitcher only');
    refreshIdle = idle
      ? () =>
          draw(
            side,
            left,
            batsLeft,
            event,
            time,
            camera,
            motion,
            orbit,
            occupied,
            hitting,
            pitchRate,
            hitterLens,
            padReady,
            batterId,
            readyDifficulty,
            onDeck,
            show,
            pitcherName,
            sides,
          )
      : undefined;
    if (!reducedMotion.matches)
      fanClock.value = replay ? time : (world?.clock ?? (lastDraw - start) / 1000);
    const key = [side, left, batsLeft].join();
    if (!actors.has(key)) actors.set(key, players(side, left, batsLeft));
    for (const [k, group] of actors)
      for (const player of Object.values(group)) player.g.visible = k === key;
    const { pitcher, hitter, catcher, umpire } = actors.get(key)!;
    const batting = squads[side],
      defenseClub = squads[1 - side];
    const arm =
      defenseClub.arms.find((p) => p.name === (pitcherName ?? orbit.pitcherName)) ??
      defenseClub.arms[event?.pitcher ?? 0];
    const hitterId = batterId ?? batting.bats[0].id;
    const order = sides?.[side].order ?? batting.defaultOrder;
    const current =
      onDeck ??
      order[(order.indexOf(batting.bats.findIndex((b) => b.id === hitterId)) + 1) % order.length];
    const walking = approach >= 0 ? current : undefined;
    const due =
      walking === undefined ? current : order[(order.indexOf(walking) + 1) % order.length];
    const active = [hitterId];
    if (walking !== undefined) active.push(batting.bats[walking].id);
    const runnersNow = event?.paths.length ? event.paths.filter((r) => r.from) : occupied;
    for (const runner of runnersNow) if (runner) active.push(batting.bats[runner.id].id);
    const keyNow = [
      side,
      arm.id,
      due,
      ...active,
      ...squads.map((_, i) => {
        const entry = sides?.[i];
        return entry
          ? [
              entry.pitcher,
              entry.order.join('.'),
              entry.pitchers.map((p) => (p.pitches ? 1 : 0)).join(''),
            ].join('/')
          : '';
      }),
    ].join(',');
    if (keyNow !== rosterKey) {
      assignments = squads.map((club, i) =>
        deployment(
          club,
          sides?.[i],
          i === side,
          i === side ? club.arms[sides?.[i].pitcher ?? 0] : arm,
          active,
          due,
        ),
      );
      rosterKey = keyNow;
    }
    const names = assignments[1 - side].card;
    hitter.setName(batting.members.get(hitterId));
    pitcher.setName(arm);
    catcher.setName(names?.[7]);
    const p = event?.pitch ?? null;
    const landing = show?.landing ?? (p ? seatsTime(p) : Infinity);
    const followTime = p && !show?.homer ? flightRate(p) : 1;
    const sinceLanding = time - landing;
    if (side === 1 && p?.flight?.homer) {
      const contact = arrival(p) + (p.impact?.time ?? 0);
      const progress = clamp((time - contact) / Math.max(0.01, landing - contact));
      cheer.value.set(progress, sinceLanding, (p.flight.spray * Math.PI) / 180);
      if (reducedMotion.matches) cheer.value.set(0, -10, 0);
    } else cheer.value.set(0, -10, 0);
    const t = p ? time - arrival(p) : event ? time : -3;
    marker.visible = false;
    const solo = camera === 'Pitcher only' && !world;
    const benchTime = sequence?.benchAge ?? (p?.flight?.homer ? t - 0.35 : -1);
    const views = personnel(
      side,
      assignments,
      walking,
      left,
      reducedMotion.matches ? -1 : benchTime,
      show?.winningSide ?? side,
      approach,
      changing ? elapsed + callTime : -2,
      fanClock.value,
      solo,
      reducedMotion.matches,
    );
    if (camera === 'Dugout' || camera === 'Bullpen') {
      const index = camera === 'Dugout' ? side : 1 - side;
      const key = rosterKey + camera + views.activity;
      if (key !== statusKey) {
        status = { club: squads[index], assignment: assignments[index], activity: views.activity };
        statusKey = key;
      }
    }
    const early = solo || reducedMotion.matches ? 0 : driveReaction(p, time);
    const hold = ease(0.16, 0.3, cheer.value.x) * (1 - ease(0.79, 0.97, cheer.value.x));
    earlyFans.value = side === 1 ? Math.max(early, hold) : 0;
    const play = solo ? undefined : groundPlay(event);
    const live = solo ? undefined : event?.fielding;
    const field = live && liveFrame(live, t);
    const throwing = live?.throws.find((leg) => t >= leg.release && t < leg.caught);
    const paths = basePlan(event);
    const check = event?.pickoff;
    const pick = check && !solo ? pickoffFrame(check, t, left, event?.result === 'Pickoff') : undefined;
    for (const body of runners.values()) body.g.visible = false;
    const action = play ? defenseFrame(play, Math.max(0, t)) : undefined;
    const pocket = p && !solo ? pocketTarget(p, left, motion) : undefined;
    const steal =
      p && pocket && paths?.focus?.steal
        ? stealFrame(paths.focus, p, batsLeft, t, pocket)
        : undefined;
    const exchange =
      !solo && p && show?.toss && t > 0.06
        ? returnFrame(show.toss, p, t, batsLeft, left, pocket)
        : undefined;
    official.g.visible = false;
    for (const rig of defenders.values()) rig.g.visible = false;
    function positionDefender(zone: number, pose: Pose) {
      const member = zone === 8 ? arm : names[zone];
      if (!member || solo || world?.changing) return;
      let rig = defenders.get(member);
      if (!rig) {
        rig = athlete(scene, m, clubs[1 - side], side === 1,
          zone >= 4 && zone < 7 ? 'outfield' : 'infielder');
        rig.setName(member);
        defenders.set(member, rig);
      }
      rig.g.visible = true;
      rig.pose(pose);
    }
    if (!solo && !world?.changing) {
      for (let zone = 0; zone < 7; zone++) {
        const assigned = exchange?.fielders[zone] ??
          (zone === 2 ? steal?.fielder : undefined) ??
          (play?.zone === zone ? action?.fielder : undefined) ??
          (zone === 3 ? action?.first : undefined);
        if (!assigned && field?.players.some(player => player.zone === zone)) continue;
        const defender = assigned ?? defenderPose(zone, p?.flight ?? null, t, live);
        if (pick && check && zone === check.zone) {
          const travel = ease(0, check.caught - 0.12, t) * (1 - ease(pick.ret, pick.ret + 1.6, t));
          const start = defender.hip.clone().setY(0);
          const end = pick.fielder.hip.clone().setY(0);
          if (travel > 0 && travel < 1) {
            const path = (s: number) => start.clone().lerp(end,
              ease(0, check.caught - 0.12, s) * (1 - ease(pick.ret, pick.ret + 1.6, s)));
            transition(defender, step(path, t, 0.54, true), ease(0, 0.15, travel));
          }
          transition(defender, pick.fielder, ease(0.82, 1, travel));
          defender.gloveClose = pick.fielder.gloveClose;
        }
        positionDefender(zone, defender);
      }
    }
    if (pick) {
      official.g.visible = true;
      official.pose(pick.umpire);
    }
    if (action) {
      official.g.visible = true;
      official.pose(action.umpire);
    }
    const missed = event?.running === 'Wild pitch' || event?.running === 'Uncaught third strike';
    // In slow-pitch practice the pitcher continues at normal speed. Use the
    // same clock when scrubbing a controlled delivery from another camera.
    const rate = hitting ? (p?.aim?.rate ?? pitchRate) : 1;
    const deliveryTime =
      time > release && p && hitting
        ? release + (swingClock(p, time, rate) - swingClock(p, release, rate))
        : time;
    const pose = delivery(p || solo ? deliveryTime : 0, left, motion);
    if (!solo && noDoubt(p) && !reducedMotion.matches)
      throwGlove(pose, t - (p?.impact?.time ?? 0), left);
    const backup = live && backupFirst(live, t);
    const cover =
      live?.cover_first && t < 0.62 ? field?.players.find((a) => a.zone === 8) : undefined;
    if (backup?.blend || cover) {
      const q = cover?.pose ?? backup!.pose;
      for (const joint of [q.hip, q.shoulders, ...q.feet, ...q.knees, ...q.hands, ...q.elbows])
        joint.sub(rubber);
      transition(pose, q, cover ? ease(0.15, 0.62, t) : backup!.blend);
    }
    if (exchange && show?.toss) {
      transition(pose, exchange.pitcher, ease(0.28, 1.32, t));
      transition(pose, delivery(0, left, motion), ease(show.toss.end - 0.7, show.toss.end, t));
    }
    if (
      world?.returnThrow &&
      !world.returnThrow.next &&
      !replay &&
      shot !== 'defense' &&
      shot !== 'swing'
    ) {
      const pass = world.returnThrow;
      const ready = delivery(0, left, motion);
      const reach =
        ease(-0.56, -0.14, world.clock - pass.catchAt) *
        (1 - ease(0.1, 0.68, world.clock - pass.catchAt));
      ready.hands[left ? 0 : 1].lerp(pass.end.clone().sub(rubber), reach);
      transition(pose, ready, ease(-0.58, 0.02, world.clock - pass.release));
    }
    if (pick && check) {
      const peek = ease(0.48, 1.15, t) * (1 - ease(check.release, check.caught + 0.6, t));
      pose.look += (pick.pitcher.look - pose.look) * peek;
      transition(pose, pick.pitcher, pick.pivot * (1 - ease(check.release + 0.26, check.caught + 0.66, t)));
      if (!check.error) pose.hands[left ? 0 : 1].lerp(pick.receive.clone().sub(rubber),
        ease(pick.ret - 0.46, pick.ret, t) * (1 - ease(pick.ret, pick.ret + 0.48, t)));
    }
    pitcher.pose(pose);
    for (const item of [hitter.g, catcher.g, umpire.g, bat.group]) item.visible = !solo;
    ball.visible = false;
    model.edge.visible = false;
    shadow();
    trail.forEach((s) => (s.visible = false));
    function isolatedView() {
      const a = (orbit.azimuth * Math.PI) / 180,
        e = (orbit.elevation * Math.PI) / 180;
      const aim = rubber.clone().add(v(0, 2.93, 0.48 + pose.hip.z * 0.9));
      const eye = v(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
      const arm = left ? 1 : 0;
      if (orbit.followHand) {
        aim.copy(pose.hands[arm]).lerp(pose.elbows[arm], 0.14).add(rubber);
      }
      const pitch = p ?? orbit.preview ?? warmup;
      const at = Math.min(time, arrival(pitch));
      ball.visible = time >= motionTime(motion.breakFrame, motion) && time <= arrival(pitch);
      ball.scale.setScalar(baseballRadius);
      if (time < release) ball.position.copy(pose.hands[left ? 1 : 0]).add(rubber);
      else ball.position.copy(pitchPoint(pitch, left, (at - release) / flightTime(pitch), motion));
      ball.quaternion.copy(ballRotation(pitch, at, left, motion));
      ballFocus.copy(ball.position);
      if (ball.visible && time >= release) shadow(ball.position);
      if (orbit.followBall) {
        aim.copy(ball.position);
        ball.visible = time >= motionTime(motion.breakFrame, motion);
      }
      view(
        aim.clone().addScaledVector(eye, orbit.followHand || orbit.followBall ? 5 : 22),
        aim,
        21.6 / orbit.zoom,
      );
      renderer.render(scene, lens);
    }
    if (solo) return isolatedView();
    // Finish on the bag before the next set.
    // Run-throughs have to turn and come back past first before leading off.
    function takeLead(
      pose: import('./athlete').Pose,
      route: import('./baserunning').Route,
      clock: number,
    ) {
      if (!show || !event || event.outs >= 3 || !route.moving || route.out || route.to >= 4) return;
      const age = clock - route.finish - (route.slide ? 1.44 : 0.46);
      if (age <= 0) return;
      const base = route.to;
      const next = waiting([0, 1, 2].map((i) => (i === base - 1 ? { id: route.id } : null)))[0];
      const end = runnerPose(next, 0);
      settle(end, side, fanClock.value, route.id, false);
      const home = progress(route, route.finish).center;
      const bag = progress(route, route.touch).center;
      leadPose(end, next, 0, -3);
      const back = route.through ? 1.93 : 0;
      if (back && age < back) {
        const path = (at: number) => home.clone().lerp(bag, ease(0, back, at));
        transition(pose, step(path, age, 0.78), ease(0, 0.35, age));
      }
      transition(pose, end, ease(Math.max(0, back - 0.34), back || 0.42, age));
    }
    const routes = paths?.routes ?? (!event || (p && t < 0) ? waiting(occupied) : []);
    let returning: V | undefined;
    for (const route of routes) {
      if (route.from === 0) continue;
      const id = side * 4 + route.from;
      if (!runners.has(id)) runners.set(id, athlete(scene, m, clubs[side], side === 0, 'hitter'));
      const body = runners.get(id)!;
      body.setName(batting.bats[route.id]);
      const runnerHand = clubs[side].bats[route.id]?.hand;
      body.helmet.getObjectByName('jaw')!.scale.x =
        runnerHand === 'L' || (runnerHand === 'S' && !left) ? -1 : 1;
      const clock = show?.runnerTime(route, time) ?? t;
      const { s } = progress(route, clock);
      const after = show && route.to === 4 && !route.out ? time - show.touch(route) : -1;
      if (after > 0.64) {
        body.g.visible = after < 8;
        const walking = returnToBench(after, side);
        if (!returning || Math.abs(time - show!.home - after) < 0.01)
          returning = walking.hip.clone().setY(walking.hip.y + 0.66);
        if (body.g.visible) body.pose(walking);
      } else {
        body.g.visible = !(route.to === 4 || route.out) || s < route.finish + 1.05;
        if (body.g.visible) {
          const runner = runnerPose(route, clock);
          if (!route.out && !reducedMotion.matches) {
            const pause = !!changing;
            const age = pause
              ? elapsed + callTime
              : route.moving
                ? s - route.finish - (route.slide ? 0.82 : 0)
                : fanClock.value;
            settle(runner, side, age, route.id, route.slide, pause);
          }
          takeLead(runner, route, clock);
          const watch = pick && check && t >= check.release ? pick.ball
            : p && clock >= 0 && p.flight ? field?.ball ?? battedPoint(p, Math.min(clock, flightDuration(p)))
            : p && time >= release ? exchange?.ball ?? pitchPoint(p, left, clamp(1 + clock / flightTime(p)), motion) : undefined;
          leadPose(runner, route, event ? time : 0, clock, check, watch);
          body.pose(runner);
        }
      }
    }
    const batterPath = routes.find((r) => r.from === 0);
    const batTime = p?.aim
      ? swingClock(p, time, p.aim.rate ?? 1)
      : idle
        ? fanClock.value * 0.42
        : time;
    const batter = hitterMotion(
      p,
      time,
      batsLeft,
      event?.result === 'Sacrifice bunt',
      !!batterPath,
      batTime,
      batterId,
    );
    if (p?.impact?.grip && Math.abs(t - p.impact.time) < 1e-6) {
      batter.grip.set(...p.impact.grip);
      batter.axis
        .set(...p.impact.cap)
        .sub(batter.grip)
        .normalize();
    }
    if (batterPath && !play) {
      batter.pose = onBase(batter.pose, batterPath, show?.runnerTime(batterPath, time) ?? t);
      if (show?.homer) {
        if (t > 1.32) {
          const gaze = Math.PI - (p!.flight!.spray * Math.PI) / 180;
          relaxedTrot(batter.pose, t, gaze, landing - time);
        }
        const after = time - show.home;
        if (after > 0.64) {
          batter.pose = returnToBench(after, side);
          returning = batter.pose.hip.clone().add(v(0, 0.7, 0));
          if (after > 8) hitter.g.visible = false;
        }
        salute(
          batter.pose,
          Math.max(
            ease(6, 6.5, t) * (1 - ease(7.8, 8.4, t)),
            ease(-1, -0.35, after) * (1 - ease(1.15, 1.63, after)),
          ),
        );
      } else if (show && !batterPath.out && batterPath.to < 4 && !reducedMotion.matches) {
        const age = t - batterPath.finish - (batterPath.slide ? 0.87 : 0);
        settle(batter.pose, side, age, batterPath.id, false);
        if ((event?.runs || batterPath.to > 1) && age > 0) {
          const beat = time - show.saluteAt;
          salute(batter.pose, ease(0, 0.43, beat) * (1 - ease(1.34, 1.82, beat)));
        }
      }
    }
    if (batterPath && !play) takeLead(batter.pose, batterPath, t);
    const retired = show && event?.result === 'Strikeout' && !batterPath;
    if (retired && (!committed || event.outs < 3)) leaveBox(batter, t, batsLeft, side);
    // A retired batter leaves the scene instead of continuing into right field.
    if (!batterPath && p?.flight && !play && t > Math.min(4.9, flightDuration(p) + 1))
      hitter.g.visible = false;
    const tracking = ease(0.14, 0.94, batter.running);
    const runner = batter.pose.hip.clone().setY(3.12);
    hitter.pose(batter.pose);
    if (p && show?.toss && !batterPath && !retired && t > 0.78) {
      const reset = ease(0.78, 1.84, t);
      const stance = hitterMotion(null, 0, batsLeft, false, false, fanClock.value * 0.42, batterId);
      transition(batter.pose, stance.pose, reset);
      batter.grip.lerp(stance.grip, reset);
      batter.axis.lerp(stance.axis, reset).normalize();
      hitter.pose(batter.pose);
    }
    const receiving =
      exchange?.catcher ?? steal?.catcher ?? receive(p, time, batsLeft, false, missed, pocket);
    catcher.pose(receiving);
    if (field) {
      field.players.forEach(({ zone, pose }) => {
        // Let the pitcher finish his delivery and catcher receive before
        // switching to the fielding pose behind the broadcast cut.
        if (zone >= 7 && t < (zone === 8 && live?.cover_first ? 0.62 : 0.49)) return;
        if (zone === 8) pitcher.g.visible = false;
        if (zone === 7) catcher.pose(pose);
        else positionDefender(zone, pose);
      });
      if (field.umpire) {
        official.g.visible = true;
        official.pose(field.umpire);
      }
    }
    umpire.g.visible = (camera !== 'Umpire' || !!orbit.maskView) && camera !== 'Catcher' && camera !== 'Behind plate';
    catcher.head.visible = camera !== 'Catcher' || !!orbit.maskView;
    bat.pose(batter.grip, batter.axis, p ? p.difficulty : readyDifficulty);
    hitter.head.visible = true;
    const cut =
      (camera === 'Broadcast' || camera === 'Pitcher side') &&
      p?.flight &&
      (live ? t > 0.48 : play ? t > 0.55 : batter.running > 0.62);
    // Keep the same perspective through contact, right up to the fielding cut.
    const box = hitting === 'replay' || (hitting === true && !cut && shot === 'live');
    const eyes = hitterLens === '1st person';
    const catcherLens = hitterLens === 'Catcher';
    if (box) {
      hitter.g.visible = true;
      if (eyes) hitter.head.visible = false;
      umpire.g.visible = false;
      catcher.g.visible = catcherLens;
      if (catcherLens) catcher.head.visible = !!orbit.maskView;
      const phase = p?.aim ? batTime - arrival(p) - p.aim.offset : 0;
      const swinging = !!p?.aim && phase >= -0.132 && phase < 0.21;
      // The eye camera sits inside the stance, so the bat stays out of that
      // lens until the swing. Every other hitter view shows the bat.
      bat.group.visible = !eyes || padReady || !!p?.pad || swinging;
    }
    const throughAir = play && !play.solo && t > play.release && t < play.caught;
    ball.scale.setScalar(cut ? (play ? (throughAir ? 0.28 : 0.17) : 0.38) : 0.147);
    if (live && cut) ball.scale.setScalar(t < live.pickup || throwing ? 0.26 : 0.14);
    if (p) {
      if (p.controlled && !cut) ball.scale.setScalar(baseballRadius);
      const received = reachesMitt(p, missed);
      const caught = pocketTime(p);
      const held = !steal && received && t >= caught;
      const trajectory = (dt: number) => {
        const hit = p.impact;
        if (dt <= (hit?.time ?? 0))
          return pitchPoint(p, left, Math.max(0, 1 + dt / flightTime(p)), motion);
        if (live && field) return dt === t ? field.ball : liveBall(live, dt);
        if (hit) {
          if (!play) dt -= hit.time;
          if (!p.flight) {
            return v(...foulPoint(p, dt, batsLeft));
          }
        }
        if ((received || steal) && dt < caught && pocket)
          return target3d(p).lerp(pocket, dt / caught);
        if (steal) return dt === t ? steal.ball : steal.throwAt(dt);
        if (play && action) {
          if (dt >= play.pickup && !throughAir) return action.ball;
          if (dt <= play.pickup) return groundPoint(play, dt);
          // After the pickup the trail is only visible during the throw.
          return thrownBall(play, dt);
        }
        if (p.flight)
          return battedPoint(
            p,
            Math.min(dt * followTime, p.flight.hang + (p.flight.angle < 9 ? 1.22 : 0)),
          );
        if (p.call === 'Foul') return v(...foulPoint(p, dt, batsLeft));
        if (missed || p.call === 'Hit by pitch')
          return target3d(p).add(v((batsLeft ? -1 : 1) * dt * 9, -dt * 6, dt * 11));
        return receiving.hands[1].clone();
      };
      // Near impact, use the actual post-impulse velocity. Ease into the
      // compressed broadcast flight after the ball separates from the wood.
      const position = (dt: number) => {
        const point = trajectory(dt);
        const hit = p.impact;
        if (!hit || !p.flight) return point;
        const age = dt - hit.time;
        if (age <= 0 || age >= 0.18) return point;
        const launch = v(...hit.point).addScaledVector(v(...hit.velocity), age);
        launch.y = Math.max(0.121, launch.y - 16.087 * age * age);
        return launch.lerp(point, ease(0.024, 0.18, age));
      };
      if (time < release) {
        ball.visible = time >= motionTime(motion.breakFrame, motion);
        ball.position.copy(pose.hands[left ? 1 : 0]).add(rubber);
        ball.scale.setScalar(baseballRadius);
        ball.quaternion.copy(pose.pitchGrip!.rotation);
      } else if (
        p.flight ||
        steal ||
        (received ? !box || !held : t < (p.call === 'Foul' ? 0.85 : 0.3))
      ) {
        ball.visible = sinceLanding < 0;
        ball.position.copy(position(t));
        const loose = live
          ? t < live.pickup || throwing
          : steal
            ? t < caught || (t >= steal.release && t < steal.caught)
            : play
              ? t < play.pickup || throughAir
              : !held;
        if (loose && ball.visible) shadow(ball.position);
        ball.quaternion.copy(
          ballRotation(p, time, left, motion, live ?? play ?? steal, received, followTime),
        );
        // Ease into the broadcast enlargement only once clear of the grip.
        ball.scale.setScalar(
          T.MathUtils.lerp(baseballRadius, ball.scale.x, ease(0, 0.045, time - release)),
        );
        trail.forEach((s, i) => {
          if (box || !ball.visible) return;
          const dt = cut ? 0.009 : 0.003;
          if (time - release < (i + 1) * dt) return;
          if (held) return;
          if (live && t >= live.pickup && (!throwing || t - (i + 1) * dt < throwing.release))
            return;
          if (steal && t > 0 && (t >= steal.caught || t - (i + 1) * dt < steal.release)) return;
          if (play && t >= play.pickup && (!throughAir || t - (i + 1) * dt < play.release)) return;
          s.visible = true;
          connect(s, position(t - i * dt), position(t - (i + 1) * dt));
        });
      }
    }
    if (pick && check) {
      ball.visible = t >= check.release && t < pick.ret;
      ball.position.copy(pick.ball);
      ball.scale.setScalar(baseballRadius);
      if (ball.visible) shadow(ball.position);
    }
    if (exchange && (!show?.toss?.fresh || t >= 0.85)) {
      ball.visible = !show?.toss?.fresh || t >= 0.97;
      trail.forEach((s) => (s.visible = false));
      shadow();
      const lastCatch = show!.toss!.legs.at(-1)!.caught;
      if (t >= lastCatch) {
        ball.position.copy(pose.hands[left ? 0 : 1]).add(rubber);
        ball.visible = t < lastCatch + 0.16;
      } else ball.position.copy(exchange.ball);
      ball.rotation.set(exchange.spin, 0, 0);
      ball.scale.setScalar(exchange.air ? 0.169 : baseballRadius);
      if (exchange.air) shadow(ball.position);
    }
    if (p?.flight && t > 0.18 && !field?.players.some((actor) => actor.zone === 7)) {
      trackFromPlate(receiving, t, ball.position, show?.homer ? runner : undefined);
      catcher.pose(receiving);
    }
    const umpPose = exchange?.umpire ?? receive(p, time, batsLeft, true, false);
    const umpView = watchPlay(
      umpPose,
      batsLeft,
      t,
      p?.flight || steal || pick ? ball.position : undefined,
      routes,
      live?.throws,
      live?.call,
      show?.homer ? (route) => show.runnerTime(route, time) : undefined,
    );
    if (approach > 0.74 && time > 0) {
      const incoming = clubs[side].bats[onDeck ?? 0];
      const open = incoming?.hand === 'L' || (incoming?.hand === 'S' && !left);
      const set = ease(0.74, 1, approach);
      const ready = receive(null, 0, open, true, false);
      const view = watchPlay(ready, open, -2, undefined, []);
      transition(umpPose, ready, set);
      umpView.eye.lerp(view.eye, set);
      umpView.aim.lerp(view.aim, set);
      umpView.fov += (view.fov - umpView.fov) * set;
      umpView.roll += (view.roll - umpView.roll) * set;
      if (!show?.toss?.horn && !field?.players.some((actor) => actor.zone === 7)) {
        transition(receiving, receive(null, 0, open, false, false), set);
        catcher.pose(receiving);
      }
    }
    if (world?.changing) {
      const standing = body(v(1.52, 0, 9), v(0, 0, -1), 2.81, 0.16, 0.51);
      transition(umpPose, standing, ease(0, 0.62, world.clock - world.changedAt));
    }
    const supplier = world?.supplier;
    if (supplier?.job?.kind === 'refill') {
      const reach = ease(0, 0.45, supplier.age) * (1 - ease(0.62, 1.14, supplier.age));
      umpPose.hands[0].lerp(v(2.68, 3.76, 8.7), reach);
      umpPose.look -= reach * 1.18;
    }
    umpire.pose(umpPose);
    function view(pos: V, aim: V, fov: number) {
      lens.position.copy(pos);
      lens.up.set(0, 1, 0);
      lens.lookAt(aim);
      lens.fov = fov;
      lens.updateProjectionMatrix();
      delete lens.userData.aim;
      framed.eye.copy(pos);
      framed.aim.copy(aim);
      framed.roll = 0;
      framed.fov = fov;
      framed.near = lens.near;
    }
    // The on-deck player owns a separate bat. The ball and relay fielders
    // stay in the scene throughout the walk, including during cutaways.
    if (approach >= 0) {
      bat.group.visible = false;
      if (retired && t < 7.6) bat.group.visible = true;
      else if (!batterPath || batterPath.out || (!batterPath.from && !p?.flight && !batter.running))
        hitter.g.visible = false;
    }
    const focus = paths?.focus;
    const redirect = focus?.tag
      ? focus.start - 0.83
      : p?.flight
        ? Math.max(1.14, flightDuration(p))
        : 0;
    lens.near = 0.3;
    const insert = shot === 'swing' || shot === 'defense';
    if (world && people) {
      if (world.changing) {
        // The clip still points at the last pitch. The world now owns both
        // teams, including the outgoing battery on its way to the dugout.
        pitcher.g.visible = catcher.g.visible = hitter.g.visible = false;
        umpire.g.visible = official.g.visible = false;
        for (const runner of runners.values()) runner.g.visible = false;
        for (const defender of defenders.values()) defender.g.visible = false;
      } else if (!insert && !replay) {
        people.capture(hitterId, batter.running > 0);
        if (event && p?.flight && batter.running >= 0.99) {
          world.service(event, batter);
          bat.group.visible = false;
        } else if (event && p?.call === 'Foul' && t >= 0.85) {
          const loose = looseFoul(p, batsLeft);
          world.service(event, undefined, loose && v(...loose.end), loose && v(...loose.start));
        }
        if (
          hitting === true &&
          committed &&
          show &&
          event &&
          event.outs < 3 &&
          elapsed >= show.dead
        )
          world.react(event, committed);
      }
      if (
        world.changing ||
        (!insert && world.traveling.has(world.agents.get(batting.members.get(hitterId)!)!))
      )
        bat.group.visible = false;
      if (
        world.changing ||
        (!insert && committed && show && elapsed >= show.dead && (p?.flight || steal))
      ) {
        ball.visible = false;
        shadow();
        trail.forEach((s) => (s.visible = false));
      }
      people.render((insert || replay) && !world.changing, !!(field?.umpire || action || pick), check?.base);
      const toss = world.returnThrow;
      if (toss && !insert && !replay) {
        const length = toss.catchAt - toss.release;
        const u = clamp((world.clock - toss.release) / length);
        ball.visible = world.clock < toss.catchAt;
        if (world.clock < toss.release) {
          ball.position.copy(people.held);
          ball.scale.setScalar(baseballRadius);
        } else if (ball.visible) {
          ball.position.copy(toss.start).lerp(toss.end, u);
          ball.position.y += 16.087 * length * length * u * (1 - u);
          ball.scale.setScalar(0.155);
          ball.rotation.set(48 * u * length, 0, 0.52);
          shadow(ball.position);
        }
      }
    }
    // Keep the pivot current even when another camera is selected.
    if (world?.break?.battery.active) ballFocus.copy(world.break.battery.position);
    else if (ball.visible || (p && time < release)) ballFocus.copy(ball.position);
    if (camera === 'Pitcher only' && !world?.changing) {
      for (const [root, link] of m.roots)
        if (root !== pitcher.g && !['rail', 'bench', 'coach', 'pen', 'warm'].includes(link.kind))
          root.visible = false;
      pitcher.g.visible = true;
      bat.group.visible = false;
      umpire.g.visible = false;
      people?.render(true);
      return isolatedView();
    }
    const warmHead = camera === 'Catcher' ? people?.receiverHead() : undefined;
    if (warmHead) warmHead.visible = !!orbit.maskView;
    const followed = world?.byKey.get(orbit.subject ?? '');
    if (camera === 'Whole field') {
      view(v(0, 143, 83), v(0, 0, -128), 61);
    } else if (camera === 'Follow player' && followed) {
      if (orbit.firstPerson) lens.near = 0.64;
      const { eye, aim, fov } = orbit.firstPerson && people
        ? people.eyes(followed)
        : followView(followed, orbit.azimuth, orbit.elevation, orbit.zoom);
      view(eye, aim, fov);
    } else if ((camera === 'Spectator' || camera === 'Manager') && orbit.seat) {
      const eye = v(...orbit.seat);
      const angle = Math.atan2(-eye.x, -18 - eye.z) + (orbit.azimuth * Math.PI) / 180;
      const tilt =
        Math.atan2(3 - eye.y, Math.hypot(eye.x, 18 + eye.z)) + (orbit.elevation * Math.PI) / 180;
      view(
        eye,
        eye
          .clone()
          .add(
            v(Math.sin(angle) * Math.cos(tilt), Math.sin(tilt), Math.cos(angle) * Math.cos(tilt)),
          ),
        clamp((camera === 'Manager' ? 62 : 49) / orbit.zoom, 8, 97),
      );
    } else if (
      world?.changing &&
      (camera === 'Broadcast' || camera === 'Pitcher only' || camera === 'Dugout')
    ) {
      const featured = world.featured,
        helmet = world.helmet;
      if (camera === 'Dugout') {
        const d = side ? 1 : -1;
        view(dugoutPoint(d, 14 * d, 7, 34), dugoutPoint(d, 21 * d, 1.5, 0), 39);
      } else if (featured && helmet && (featured.job?.kind === 'slam' || !helmet.picked)) {
        view(
          v(side ? 17 : -17, 5, 19),
          helmet.spot
            .clone()
            .lerp(featured.position, 0.25)
            .add(v(0, 2.6, 0)),
          33,
        );
      } else if (featured?.job?.kind === 'meet') {
        const target = featured.position.clone().add(v(0, 3, 0));
        view(target.clone().add(v(5, 4, 20)), target, 32);
      } else if (world.break && (world.break.now > 17 || camera === 'Pitcher only')) {
        const b = world.break;
        if (camera === 'Pitcher only') {
          const a = b.pitcher.position;
          view(a.clone().add(v(16, 6, 17)), a.clone().add(v(0, 3, 2)), 24);
        } else if (b.returned) {
          view(v(22, 6, 18), v(0, 3, 1), 28);
        } else if (b.finalRelease !== undefined && b.now > b.finalRelease + 0.38) {
          const z = clamp(b.battery.position.z, -127, 5);
          view(v(43, 37, 34), v(0, 2, z), 25);
        } else if (b.remaining <= 28 || b.now % 24 < 8) {
          view(v(-14, 20, -241), v(0, 3.1, -32), 5.5);
        } else if (b.remaining > 42 && b.now % 24 < 16) {
          view(v(16, 47, 3), v(0, 2, -103), 48);
        } else if (b.remaining > 42) {
          const group = b.groups[Math.floor(b.now / 24) % b.groups.length],
            c = group.center;
          view(v(c + 12, 28, -140), v(c, 4, -262), 40);
        } else view(v(0, 47, 49), v(0, 2, -75), 61);
      } else view(v(0, 47, 49), v(0, 2, -75), 61);
    } else if (camera === 'Dugout' || camera === 'Bullpen') {
      const angle = camera === 'Dugout' ? views.dugout : views.penView;
      view(angle.eye, angle.aim, angle.fov);
    } else if (shot === 'phone' || shot === 'bullpen') {
      const station = views[shot];
      view(station.eye, station.aim, station.fov);
    } else if (shot === 'receive') {
      // Over the pitcher's shoulder, with the incoming hitter in the distance.
      view(v(-7.8, 7.6, -88), v(1.6, 3.5, -52), 18);
    } else if (shot === 'toss' && exchange) {
      const point = exchange.ball;
      const horn = show!.toss!.horn;
      if (show?.toss?.fresh && t < 2.68) {
        view(v(15, 5.45, 4.8), v(0, 3.15, 7.85), 25);
      } else if (!horn) {
        // Hold the delivery angle through the catch and the entire return.
        view(v(-15.5, 24, -310), v(0, 3.34, -30), 3.04);
      } else if (t < 1.12) {
        view(v(batsLeft ? 14 : -14, 5.74, -13), v(0, 3.14, 2.6), 22);
      } else {
        const aim = point.clone();
        aim.y = Math.max(3, aim.y - 0.72);
        view(v(8, 24, 41), aim, 14);
      }
    } else if (shot === 'defense' && field && live) {
      const player = field.players[0].pose;
      const aim = player.hip.clone().lerp(player.hands[1], 0.42);
      const inward = aim.clone().setY(0).negate().normalize();
      const side = v(inward.z, 0, -inward.x);
      const eye = aim
        .clone()
        .addScaledVector(inward, 24)
        .addScaledVector(side, aim.x > 0 ? -21 : 21)
        .setY(3.1);
      aim.lerp(ball.position, Math.min(0.38, 3 / Math.max(0.1, aim.distanceTo(ball.position))));
      view(eye, aim, 18);
    } else if (shot === 'salute') {
      const aim = batter.pose.hip.clone().add(v(0, 0.7, 0));
      view(aim.clone().add(v(side ? 15 : -15, 4, 17)), aim, 22);
    } else if (
      camera === 'Broadcast' &&
      world?.returnThrow &&
      !replay &&
      !insert &&
      world.clock < world.returnThrow.catchAt + 0.2
    ) {
      const pass = world.returnThrow;
      const center = pass.start.clone().lerp(pass.end, 0.5);
      const span = pass.start.distanceTo(pass.end);
      view(center.clone().add(v(8, 14 + span * 0.28, 29 + span * 0.92)), center, 38);
    } else if (pick && check && (camera === 'Broadcast' || camera === 'Pitcher side') && t >= check.turn - 0.18) {
      const close = ease(check.release - 0.04, check.caught, t) * (1 - ease(check.tag + 0.72, pick.ret, t));
      const aim = rubber.clone().lerp(pick.bag, 0.5 + 0.5 * close).setY(2.15);
      if (check.chase) aim.lerp(pick.fielder.hip, close * 0.83);
      view(aim.clone().add(v(check.base === 3 ? -17 : 17, 14, 36).multiplyScalar(2.25 - close)), aim, 34);
    } else if (shot === 'walkup') {
      const aim = views.enteringAim;
      const inside = views.enteringView;
      if (inside) view(inside.eye, inside.aim, inside.fov);
      else view(aim.clone().add(v(side ? -13 : 13, 2.6, -22)), aim, 17.8);
    } else if (shot === 'bench' || shot === 'opponents') {
      const d = (shot === 'bench' ? show!.winningSide : 1 - side) ? 1 : -1;
      const pan = 3.4 * Math.sin(elapsed * 0.85) + 6 * d;
      view(dugoutPoint(d, pan - 10, 2.84, 26), dugoutPoint(d, pan, 2.62, 4), 17.4);
    } else if (shot === 'mound') {
      const aim = pose.hip
        .clone()
        .add(rubber)
        .add(v(0, 0.55, 0));
      view(aim.clone().add(v(10, 2, 18)), aim, 21);
    } else if (shot === 'swing') {
      view(v(batsLeft ? -18 : 18, 3.5, -10), v(0, 3.3, 0.45), 19.8);
      ball.scale.setScalar(baseballRadius);
      trail.forEach((s) => (s.visible = false));
    } else if (shot === 'runner' || shot === 'home' || (shot === 'return' && returning)) {
      const aim = shot === 'return' ? returning! : runner;
      const offset =
        shot === 'return'
          ? v(side ? 11 : -11, 3, -21)
          : shot === 'home'
            ? v(21, 3, -14)
            : t < 10
              ? v(-16, 2, -22)
              : v(-19, 3, 24);
      if (shot === 'return' && show && time - show.home > 3.45) {
        const d = side ? 1 : -1;
        view(dugoutPoint(d, 26 * d, 5.7, 22), dugoutPoint(d, 28 * d, 1.63, 3.5), 26);
      } else view(aim.clone().add(offset), aim, shot === 'home' ? 21 : t < 10 ? 16 : 17);
    } else if (
      (camera === 'Broadcast' || camera === 'Pitcher side') &&
      focus?.tag &&
      focus.to === 4 &&
      t >= focus.touch - 0.52
    ) {
      // Keep the tag and the full arm span visible from the umpire's side.
      view(v(batsLeft ? 19 : -19, 12.45, -33), v(0, 2.45, 0), 24);
    } else if (cut && p?.flight?.homer && sinceLanding < (show?.homer ? 1.27 : 1.85)) {
      // Follow the ball into the seats, then hold on that section before the trot.
      const eye = v(0, 27, 47);
      const seats = battedPoint(p, (landing - arrival(p) - (p.impact?.time ?? 0)) * followTime);
      const aim = sinceLanding < 0 ? ball.position.clone() : seats.clone();
      // Leave room below the ball for the fans rising on the approach.
      // Limit the tilt so a towering drive always remains inside the frame.
      const zoom = ease(-0.72, 0.28, sinceLanding);
      const wide = clamp(24 - aim.length() * 0.031, 11.5, 22);
      const fov = T.MathUtils.lerp(wide, 4.4, zoom);
      const margin = aim.distanceTo(eye) * Math.tan(T.MathUtils.degToRad(fov * 0.29));
      const targetHeight = clamp(seats.y, 18, 52);
      aim.y += clamp(targetHeight - aim.y, -margin, margin) * ease(-2.5, -1.35, sinceLanding);
      view(eye, aim, fov);
    } else if (live && field && cut) {
      const last = live.throws.at(-1);
      const resumeRunner = last && focus && focus.touch > last.caught + 0.55;
      const receiving = live.throws.find(
        (leg, i) =>
          t >= leg.caught - Math.min(0.22, (leg.caught - leg.release) * 0.4) &&
          t < (live.throws[i + 1]?.release ?? (resumeRunner ? leg.caught + 0.45 : Infinity)),
      );
      const bag = receiving?.bag ?? (live.solo && t >= live.call - 0.46 ? 1 : 0);
      if (bag === 1) {
        view(firstBase.clone().add(v(27, 16.5, 45)), firstBase.clone().add(v(0, 2.7, 0)), 16);
      } else if (bag && receiving) {
        const aim = v(receiving.spot[0], 2.45, receiving.spot[1]);
        view(aim.clone().add(bag === 4 ? v(batsLeft ? 19 : -19, 10, -33) : v(18, 13, 37)), aim, 24);
      } else if (throwing || receiving) {
        const aim = ball.position.clone();
        aim.y = Math.max(aim.y, 3);
        view(aim.clone().add(v(17, 24, 55)), aim, 26);
      } else if (resumeRunner && t >= last.caught + 0.45) {
        const aim = progress(focus, t).center.setY(2.4);
        view(aim.clone().add(v(16, 10, 36)), aim, 21);
      } else if (live.pickup > 3.25 || (live.zone >= 4 && live.zone <= 6)) {
        // A single shot containing both ends of an outfield play would pull
        // the camera outside the stadium. Follow the ball, then cut to the route.
        const remaining = live.pickup - t;
        const [, x, , z] = live.path.at(-1)!;
        const inward = v(-x, 0, -z).normalize();
        const across = v(inward.z, 0, -inward.x);
        if (remaining > Math.min(live.air ? 2.25 : 0.75, live.pickup * 0.4)) {
          const aim = field.ball.clone();
          const eye = aim.clone().addScaledVector(inward, 92).addScaledVector(across, 26);
          eye.y += 28 + 0.36 * aim.y;
          view(eye, aim, 26);
          ball.scale.setScalar(0.46);
        } else {
          const wide = ease(0, 1.8, remaining);
          const aim = field.players[0].pose.hip.clone().setY(live.air ? 3.6 + wide * 2.5 : 2.6);
          if (!live.air) aim.lerp(field.ball, 0.5 * ease(0, 0.5, remaining));
          const eye = aim
            .clone()
            .addScaledVector(inward, 38 + 36 * wide)
            .addScaledVector(across, 17 + 15 * wide);
          eye.y += 8 + wide * 11;
          view(eye, aim, 21 + wide * 9);
          if (remaining > 0) ball.scale.setScalar(0.14 + 0.16 * ease(0, 0.25, remaining));
        }
        if (live.air && remaining > 0 && !box && hitting !== 'inspect') {
          marker.visible = true;
          marker.position.set(x, 0.1, z);
          marker.scale.setScalar(1.6 + 3.8 * ease(0, 2, remaining));
        }
      } else {
        // Frame both endpoints on approach, then close in on the glove.
        const anchor = field.players[0].pose.hip.clone().setY(3);
        const gap = anchor.distanceTo(field.ball);
        const aim = anchor.lerp(field.ball, 0.5 * ease(2, 16, gap));
        const distance = 42 + gap * 1.54;
        const eye = aim.clone().add(v(0.24 * distance, 0.29 * distance, distance));
        view(eye, aim, 19 + 22 * ease(0, 100, gap));
        if (t < live.pickup) ball.scale.setScalar(0.16 + 0.42 * ease(0, 90, gap));
      }
    } else if (camera === 'Broadcast' && p?.call === 'Foul' && t > 0.095 && t < 0.84 && !box) {
      const target = ball.position.clone();
      const eye = v(target.x > 0 ? -24 : 24, 12, -27);
      view(eye, target, 21);
    } else if (steal && camera === 'Broadcast' && t > 0 && t < steal.release + 0.12) {
      view(v(16, 6, -14), v(0, 3, 3), 22);
    } else if (steal && camera === 'Broadcast' && t >= steal.release && t < steal.caught - 0.36) {
      view(v(26, 24, -15), ball.position, 14);
      ball.scale.setScalar(0.26);
    } else if (
      !play &&
      focus &&
      (camera === 'Broadcast' || camera === 'Pitcher side') &&
      t >= redirect
    ) {
      // Frame from the foul side of the path. Follow through a turn without
      // whipping the camera around the runner as the stride changes direction.
      const { center, slide, d } = progress(focus, t);
      const bearing = (Math.PI * d) / 180 + (steal ? 0.44 : 0) - 0.92 * ease(295, 355, d);
      const offset = v(Math.sin(bearing) * 31, 11, Math.cos(bearing) * 31);
      const aim = center.setY(2.75 - 1.3 * slide);
      view(aim.clone().add(offset), aim, 21.5);
    } else if (
      play &&
      action &&
      (cut || (camera === 'First base' && t > Math.min(3.65, play.caught - 0.29)))
    ) {
      const bagShot = t > play.caught - (play.solo ? 0.46 : 0.19) || camera === 'First base';
      if (bagShot) {
        // Look along the front edge of the bag. Leave space for the runner
        // on the home side and the umpire in foul territory.
        view(firstBase.clone().add(v(27, 16.5, 45)), firstBase.clone().add(v(0.4, 2.83, 0)), 14.5);
      } else if (!play.solo && t > play.release + 0.045) {
        const target = ball.position.clone();
        target.y = Math.max(3.6, target.y - 0.69);
        view(v(4, 23, 9), target, 14);
      } else {
        const anchor = action.fielder.hip.clone().setY(2.55);
        const gap = t < play.pickup ? anchor.distanceTo(ball.position) : 0;
        const wide = ease(4, 32, gap);
        const aim = anchor.clone().lerp(ball.position, 0.5 * wide);
        const offset = v(play.zone === 3 ? -29 : 17, 13 + 0.41 * gap, 57 + 0.96 * gap);
        view(aim.clone().add(offset), aim, 10.6 + wide * 8 + gap * 0.36);
        ball.scale.setScalar(0.17 + 0.18 * wide);
      }
    } else if (cut) {
      const aim = ball.position.clone();
      aim.y = Math.max(3.5, aim.y);
      const distance = aim.length();
      view(v(0, 27, 47), aim, clamp(22 - distance * 0.047, 6.5, 22));
    } else
      switch (camera) {
        case 'Baserunning':
          view(v(0, 160, 65), v(0, 0, -58), 39);
          break;
        case 'Center field':
          view(v(12.5, 34, -320), v(0, 3.12, -31), 3.4);
          break;
        case 'Pitcher side': {
          const { eye, center, scale } = referenceView(time, left, motion);
          const aim = center.add(rubber);
          const distance = 54;
          view(
            aim.clone().addScaledVector(eye, distance),
            aim,
            (2 * Math.atan(135 / (scale * distance)) * 180) / Math.PI,
          );
          break;
        }
        case 'Pitcher':
          view(v(left ? 4.6 : -4.6, 6.25, -74), v(0, 3.27, 0), 7.42);
          break;
        case 'First base':
        case 'Third base':
          view(
            v(camera === 'First base' ? 30 : -30, 3.36 + tracking, 8),
            v(0, 3.49, 1.68).lerp(runner, tracking),
            17 + 6 * tracking,
          );
          break;
        case 'Behind plate':
          view(v(batsLeft ? -1 : 1, 7.6, 13), v(0, 3.4, -6.7).lerp(runner, tracking * 0.87), 34);
          break;
        case 'Umpire': {
          view(umpView.eye, umpView.aim, umpView.fov);
          framed.roll = umpView.roll;
          lens.rotateZ(umpView.roll);
          break;
        }
        case 'Catcher': {
          const eye = (warmHead ?? catcher.head).getWorldPosition(v()).add(v(0, 0.13, -0.05));
          view(
            eye,
            v(eye.x * 0.5, 0.9 + (p?.flight ? 2.4 * ease(0.08, 0.5, t) : 0), -7).lerp(
              runner,
              tracking * 0.42,
            ),
            78,
          );
          break;
        }
        default:
          view(v(-15.5, 24, -310), v(0, 3.34 + 0.83 * early, -30), 3.04 + 0.32 * early);
      }
    const throughMask = orbit.maskView && (box ? catcherLens :
      camera === 'Umpire' || camera === 'Catcher');
    if (throughMask && (warmHead || !world?.changing)) {
      const head = camera === 'Umpire' ? umpire.head : (warmHead ?? catcher.head);
      // Clip the face just ahead of the nose, keeping the actual cage in frame.
      const eye = head.localToWorld(v(0, 0.008, 0.36));
      const gaze = head.localToWorld(v(0, -0.155, 1.36));
      lens.near = 0.125;
      view(eye, gaze, 66);
      if (box) useAimCamera(lens);
    } else if (eyes && box) {
      // Head local +Z is the face; the eyes sit at local (0, 0.008, 0.36).
      // From a righty's stance the zone is about local (-1.8, -2.6, 1.9), so
      // look down and toward the plate. That bias still follows the head.
      const q = hitter.head.quaternion;
      const eye = v(0, 0.008, 0.36).applyQuaternion(q).add(hitter.head.position);
      const localX = v(1, 0, 0).applyQuaternion(q);
      const plateSign = Math.sign(localX.dot(v(-eye.x, 0, -eye.z))) || (batsLeft ? 1 : -1);
      const gaze = v(plateSign * 0.55, -0.75, 1)
        .applyQuaternion(q)
        .add(eye);
      lens.near = 0.08;
      view(eye, gaze, 76);
      useAimCamera(lens);
    } else if (catcherLens && box) {
      // Catcher face is local +Z, toward the pitcher. Tip down so the zone
      // stays centered and the mitt sits along the bottom of the frame.
      const q = catcher.head.quaternion;
      const eye = v(0, 0.008, 0.36).applyQuaternion(q).add(catcher.head.position);
      const gaze = v(0, -0.55, 1).applyQuaternion(q).add(eye);
      lens.near = 0.12;
      view(eye, gaze, 64);
      useAimCamera(lens);
    } else if (hitting === 'inspect' || camera === 'Free camera') {
      // A longer lens keeps the three players at a similar scale in profile.
      // The preset focus is separate from the marker used when panning.
      const base = orbit.sideView
        ? v(0, 2.55, 3.25)
        : p?.impact
          ? v(...p.impact.point)
          : p
            ? target3d(p)
            : v(0, 2.5, 0);
      const trackingBall = orbit.target === 'ball' || orbit.followBall;
      const aim = trackingBall ? ballFocus.clone()
        : orbit.center ? v(...orbit.center)
        : orbit.anchor ? v(...orbit.anchor) : base;
      cameraFocus.copy(aim);
      marker.visible = orbit.marker !== false && !!(trackingBall || orbit.center);
      const moundGap = Math.hypot(aim.x, aim.z - rubber.z);
      marker.position.set(aim.x, 0.09 + 0.87 * (1 - ease(1.2, 9, moundGap)), aim.z);
      marker.scale.setScalar(clamp(1.1 / orbit.zoom, 0.42, 3.1));
      if (p && ball.visible) ball.scale.setScalar(baseballRadius);
      const a = (orbit.azimuth * Math.PI) / 180,
        e = (orbit.elevation * Math.PI) / 180;
      const eye = v(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
      const projection = freeProjection(orbit);
      const position = orbit.walk ? aim.clone() : aim.clone().addScaledVector(eye, projection.distance);
      position.y = Math.max(position.y, cameraFloor(position.x, position.z));
      if (orbit.walk) {
        aim.copy(position).addScaledVector(eye, -projection.distance);
        const target = orbit.target;
        const agent = target && world?.byKey.get(target);
        const bag = 90 / Math.SQRT2;
        if (target === 'ball') aim.copy(ballFocus);
        else if (target === 'home') aim.set(0, 0, 0);
        else if (target === 'first') aim.set(bag, 0, -bag);
        else if (target === 'second') aim.set(0, 0, -2 * bag);
        else if (target === 'third') aim.set(-bag, 0, -bag);
        else if (target === 'batter') hitter.head.getWorldPosition(aim);
        else if (target === 'pitcher') pitcher.head.getWorldPosition(aim);
        else if (target === 'catcher') catcher.head.getWorldPosition(aim);
        else if (agent) aim.copy(agent.position).add(v(0, agent.activity === 'Bench' ? 2.7 : 3.4, 0));
        if (target) {
          marker.position.set(aim.x, 0.09, aim.z);
        }
      }
      lens.near = orbit.near ?? 0.045;
      view(position, aim, projection.fov);
      framed.roll = orbit.roll ?? 0;
      lens.rotateZ(framed.roll);
      // Catcher and the eye lens sit inside a helmet. Those modes hide the
      // head; Free camera has to keep doing that until the lens backs out.
      hitter.head.visible = position.distanceTo(hitter.head.position) > 1.05;
      catcher.head.visible = position.distanceTo(catcher.head.position) > 1.05;
      if (position.distanceTo(umpire.head.position) < 1.05) umpire.g.visible = false;
      trail.forEach((s) => (s.visible = false));
    } else if (box && !eyes && !catcherLens) {
      // plateCamera is copied onto the lens, so view() never records it.
      const plate = plateCamera(hitterLens, batsLeft);
      lens.copy(plate);
      const plateAim = plate.userData.aim as [number, number, number] | undefined;
      if (plateAim) framed.aim.set(plateAim[0], plateAim[1], plateAim[2]);
      framed.eye.copy(lens.position);
      framed.fov = lens.fov;
      framed.near = lens.near;
      useAimCamera(lens);
    }
    if (box) {
      ball.scale.setScalar(baseballRadius);
      if (p && ball.visible && time >= release && t < (p.impact?.time ?? pocketTime(p))) {
        // Subpixel contrast at the silhouette, independent of lens and distance.
        const distance = ball.position.distanceTo(lens.position);
        const feetPerPixel =
          (2 * distance * Math.tan((lens.fov * Math.PI) / 360)) /
          Math.max(360, canvas.clientHeight);
        model.edge.scale.setScalar(1 + (0.75 * feetPerPixel) / baseballRadius);
        model.edge.visible = true;
      }
    }
    renderer.render(scene, lens);
  }
  return {
    draw,
    focus: cameraFocus,
    players: world?.clubs.flatMap((club, i) => Array.from(club.members.values(), p => ({
      key: i + ':' + p.id, label: club.team.code + ' · ' + p.name,
    }))),
    pose: () => ({
      ball: ballFocus.toArray() as [number, number, number],
      eye: framed.eye.toArray() as [number, number, number],
      aim: framed.aim.toArray() as [number, number, number],
      fov: framed.fov,
      near: framed.near,
      roll: framed.roll,
    }),
    roster: () => status,
    dispose: () => {
      closed = true;
      window.clearInterval(idleTimer);
      observer.disconnect();
      stadium?.dispose();
      model.dispose();
      bat.dispose();
      dispose(scene);
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
