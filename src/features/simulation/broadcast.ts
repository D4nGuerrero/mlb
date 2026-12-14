import * as T from 'three';
import type { Play, Team, Pitch, Game } from './types';
import {
  arrival,
  clamp,
  ease,
  flightDuration,
  flightRate,
  flightTime,
  pocketTime,
  reachesMitt,
  release,
} from './motion';
import { ballpark, ballShadow, connect, models, v, type V } from './diamond3d';
import { athlete } from './athlete';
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
import { defenseFrame, stealFrame, thrownBall } from './defense';
import { liveBall, liveFrame } from './fielding';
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
  free?: boolean;
  sideView?: boolean;
  preview?: Pitch;
  followBall?: boolean;
  center?: [number, number, number];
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
    if (o instanceof T.Mesh) {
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

export function createBroadcast(canvas: HTMLCanvasElement, venue: Team, clubs: Team[]) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!context) return null;
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  renderer.setSize(1440, 810, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const lens = new T.PerspectiveCamera(30, 16 / 9, 0.3, 1100);
  scene.background = new T.Color('#9dceed');
  scene.fog = new T.Fog('#d2e2ed', 380, 1000);
  scene.add(new T.HemisphereLight(0xfffaff, 0xffdfcc, 1.96));
  const sun = new T.DirectionalLight(0xfff9e9, 2.11);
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
  const generic = new T.Group();
  scene.add(generic);
  const fielders = ballpark(scene, m, venue, generic);
  const stadium =
    venue.venue === 'Globe Life Field'
      ? loadGlobeLifeField(scene, generic, () => renderer.render(scene, lens))
      : undefined;
  const model = baseball(scene, () => renderer.render(scene, lens));
  const { ball } = model;
  const shadow = ballShadow(scene);
  const cameraFocus = v(0, 2.5, 0);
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
  const infielders = new Map<number, ReturnType<typeof defense>>();
  function defense(side: number) {
    const team = clubs[1 - side];
    return {
      infielder: athlete(scene, m, team, side === 1, 'infielder'),
      baseman: athlete(scene, m, team, side === 1, 'infielder'),
      relay: athlete(scene, m, team, side === 1, 'infielder'),
      official: athlete(scene, m, team, side === 1, 'baseUmpire'),
    };
  }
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
  ) {
    const key = [side, left, batsLeft].join();
    if (!actors.has(key)) actors.set(key, players(side, left, batsLeft));
    for (const [k, group] of actors)
      for (const player of Object.values(group)) player.g.visible = k === key;
    const { pitcher, hitter, catcher, umpire } = actors.get(key)!;
    const p = event?.pitch ?? null;
    const t = p ? time - arrival(p) : event ? time : -3;
    marker.visible = false;
    const solo = camera === 'Pitcher only';
    const play = solo ? undefined : groundPlay(event);
    const live = solo ? undefined : event?.fielding;
    const field = live && liveFrame(live, t);
    const throwing = live?.throws.find((leg) => t >= leg.release && t < leg.caught);
    const paths = basePlan(event);
    for (const body of runners.values()) body.g.visible = false;
    const action = play ? defenseFrame(play, Math.max(0, t)) : undefined;
    const pocket = p && !solo ? pocketTarget(p, left, motion) : undefined;
    const steal =
      p && pocket && paths?.focus?.steal
        ? stealFrame(paths.focus, p, batsLeft, t, pocket)
        : undefined;
    fielders(clubs[1 - side], p?.flight ?? null, t, play?.zone, solo, !!steal, live);
    if ((play || steal || live) && !infielders.has(side)) infielders.set(side, defense(side));
    for (const [team, group] of infielders) {
      for (const player of Object.values(group)) player.g.visible = team === side && !!play;
      group.relay.g.visible = false;
    }
    if (steal) {
      const { infielder } = infielders.get(side)!;
      infielder.g.visible = true;
      infielder.pose(steal.fielder);
    }
    if (action) {
      const { infielder, baseman, official } = infielders.get(side)!;
      infielder.pose(action.fielder);
      baseman.g.visible = !!action.first;
      if (action.first) baseman.pose(action.first);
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
    pitcher.pose(pose);
    for (const item of [hitter.g, catcher.g, umpire.g, bat.group]) item.visible = !solo;
    ball.visible = false;
    model.edge.visible = false;
    shadow();
    trail.forEach((s) => (s.visible = false));
    if (solo) {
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
      return;
    }
    const routes = paths?.routes ?? (event ? [] : waiting(occupied));
    for (const route of routes) {
      if (route.from === 0) continue;
      const id = side * 4 + route.from;
      if (!runners.has(id)) runners.set(id, athlete(scene, m, clubs[side], side === 0, 'hitter'));
      const body = runners.get(id)!;
      const { s } = progress(route, t);
      body.g.visible = !(route.to === 4 || route.out) || s < route.finish + 1.05;
      if (body.g.visible) body.pose(runnerPose(route, t));
    }
    const batterPath = routes.find((r) => r.from === 0);
    const batTime = p?.aim ? swingClock(p, time, p.aim.rate ?? 1) : time;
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
    if (batterPath && !play) batter.pose = onBase(batter.pose, batterPath, t);
    // A retired batter leaves the scene instead of continuing into right field.
    if (!batterPath && p?.flight && !play && t > Math.min(4.9, flightDuration(p) + 1))
      hitter.g.visible = false;
    const tracking = ease(0.14, 0.94, batter.running);
    const runner = batter.pose.hip.clone().setY(3.12);
    hitter.pose(batter.pose);
    const receiving = steal?.catcher ?? receive(p, time, batsLeft, false, missed, pocket);
    catcher.pose(receiving);
    if (field) {
      const { infielder, baseman, relay, official } = infielders.get(side)!;
      field.players.forEach(({ zone, pose }, i) => {
        // Let the pitcher finish his delivery and catcher receive before
        // switching to the fielding pose behind the broadcast cut.
        if (zone >= 7 && t < 0.49) return;
        if (zone === 8) pitcher.g.visible = false;
        const actor = zone === 7 ? catcher : [infielder, baseman, relay][i];
        actor.g.visible = true;
        actor.pose(pose);
      });
      if (field.umpire) {
        official.g.visible = true;
        official.pose(field.umpire);
      }
    }
    umpire.g.visible = camera !== 'Umpire' && camera !== 'Catcher' && camera !== 'Behind plate';
    catcher.head.visible = camera !== 'Catcher';
    bat.pose(batter.grip, batter.axis, p ? p.difficulty : readyDifficulty);
    hitter.head.visible = true;
    const cut =
      (camera === 'Broadcast' || camera === 'Pitcher side') &&
      p?.flight &&
      (live ? t > 0.48 : play ? t > 0.55 : batter.running > 0.62);
    // Keep the same perspective through contact, right up to the fielding cut.
    const box = hitting === 'replay' || (hitting === true && !cut);
    const eyes = hitterLens === '1st person';
    const catcherLens = hitterLens === 'Catcher';
    if (box) {
      hitter.g.visible = true;
      if (eyes) hitter.head.visible = false;
      umpire.g.visible = false;
      catcher.g.visible = catcherLens;
      if (catcherLens) catcher.head.visible = false;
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
      const followTime = flightRate(p);
      const trajectory = (dt: number) => {
        const hit = p.impact;
        if (dt <= (hit?.time ?? 0))
          return pitchPoint(p, left, Math.max(0, 1 + dt / flightTime(p)), motion);
        if (live && field) return dt === t ? field.ball : liveBall(live, dt);
        if (hit) {
          if (!play) dt -= hit.time;
          if (!p.flight) {
            const point = v(...hit.point).addScaledVector(v(...hit.velocity), dt);
            point.y = Math.max(0.12, point.y - 16.087 * dt * dt);
            return point;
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
        if (p.call === 'Foul')
          return target3d(p).add(v((batsLeft ? 1 : -1) * dt * 48, dt * 57, dt * 49));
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
        (received ? !box || !held : t < (p.call === 'Foul' ? 0.7 : 0.3))
      ) {
        ball.visible = true;
        ball.position.copy(position(t));
        const loose = live
          ? t < live.pickup || throwing
          : steal
            ? t < caught || (t >= steal.release && t < steal.caught)
            : play
              ? t < play.pickup || throughAir
              : !held;
        if (loose) shadow(ball.position);
        ball.quaternion.copy(ballRotation(p, time, left, motion, live ?? play ?? steal, received));
        // Ease into the broadcast enlargement only once clear of the grip.
        ball.scale.setScalar(
          T.MathUtils.lerp(baseballRadius, ball.scale.x, ease(0, 0.045, time - release)),
        );
        trail.forEach((s, i) => {
          if (box) return;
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
    const umpPose = receive(p, time, batsLeft, true, false);
    const umpView = watchPlay(
      umpPose,
      batsLeft,
      t,
      p?.flight || steal ? ball.position : undefined,
      routes,
      live?.throws,
      live?.call,
    );
    umpire.pose(umpPose);
    function view(pos: V, aim: V, fov: number) {
      lens.position.copy(pos);
      lens.lookAt(aim);
      lens.fov = fov;
      lens.updateProjectionMatrix();
    }
    const focus = paths?.focus;
    const redirect = focus?.tag
      ? focus.start - 0.83
      : p?.flight
        ? Math.max(1.14, flightDuration(p))
        : 0;
    lens.near = 0.3;
    if (
      (camera === 'Broadcast' || camera === 'Pitcher side') &&
      focus?.tag &&
      focus.to === 4 &&
      t >= focus.touch - 0.52
    ) {
      // Keep the tag and the full arm span visible from the umpire's side.
      view(v(batsLeft ? 19 : -19, 12.45, -33), v(0, 2.45, 0), 24);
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
          const distance = 130;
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
          lens.rotateZ(umpView.roll);
          break;
        }
        case 'Catcher': {
          const eye = catcher.head.position.clone().add(v(0, 0.13, -0.05));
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
          view(v(-15.5, 24, -310), v(0, 3.34, -30), 3.04);
      }
    if (eyes && box) {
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
      const aim =
        orbit.followBall && p ? ball.position.clone() : orbit.center ? v(...orbit.center) : base;
      cameraFocus.copy(aim);
      marker.visible = !!(orbit.followBall || orbit.center);
      const moundGap = Math.hypot(aim.x, aim.z - rubber.z);
      marker.position.set(aim.x, 0.09 + 0.87 * (1 - ease(1.2, 9, moundGap)), aim.z);
      marker.scale.setScalar(clamp(1.1 / orbit.zoom, 0.42, 3.1));
      if (p && ball.visible) ball.scale.setScalar(baseballRadius);
      const a = (orbit.azimuth * Math.PI) / 180,
        e = (orbit.elevation * Math.PI) / 180;
      const eye = v(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
      const position = aim
        .clone()
        .addScaledVector(eye, (orbit.sideView ? 30 : inspectDistance) / orbit.zoom);
      position.y = Math.max(position.y, 0.28);
      lens.near = 0.045;
      view(position, aim, orbit.sideView ? 16 : 35);
      // A lens preset can start inside a helmet. Show the head once the camera clears it.
      if (hitting === 'inspect') {
        hitter.head.visible = position.distanceTo(hitter.head.position) > 1.05;
        catcher.head.visible = position.distanceTo(catcher.head.position) > 1.05;
      }
      trail.forEach((s) => (s.visible = false));
    } else if (box && !eyes && !catcherLens) {
      lens.copy(plateCamera(hitterLens, batsLeft));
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
    dispose: () => {
      stadium?.dispose();
      model.dispose();
      bat.dispose();
      dispose(scene);
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
