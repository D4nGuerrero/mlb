import PlayerBehavior from './PlayerBehavior';
import { managerEye, spectatorSeat } from './stadiumMap';
import { StadiumWorld, type Agent } from './world';
import { useMemo, useLayoutEffect, useRef, useState } from 'react';
import { Dices, RotateCcw, Video, SkipForward, Focus, Pause, Play as PlayIcon } from 'lucide-react';
import {
  cameras,
  createBroadcast,
  initialOrbit,
  inspectOrbit,
  orbitFromFrame,
  type Camera,
  type Orbit,
} from './broadcast';
import type { Game, Pitch, Play, Team } from './types';
import {
  arrival,
  ballAfterContact,
  clamp,
  flightTime,
  matchup,
  pitchPosition,
  plate,
  plateScale,
  pocketTime,
  release,
  target,
  type Point,
} from './motion';
import { useLocalStorageState } from '../../hooks/useStorageState';
import { BroadcastScoreBug, ClassicScoreBug, RsnScoreBug } from './scoreBug';
import { height, line, oval, stadium, width, type Context } from './ballpark';
import { drawBatter, drawBattery, drawPitcher } from './players';
import { colors } from './uniform';
import { drawHomeRun } from './celebration';
import { animated, basePlan, baseCaption } from './baserunning';
import { clipTiming, fieldCaption, groundPlay } from './infield';
import { liveCaption } from './fielding';
import { previewLabel } from './preview';
import { drawInfield } from './infield2d';
import { MobileTools, RailButton, RailControls } from './display';
import { usePitchOrbit, OrbitButtons } from './PitcherView';
import { motionFor, releasePoint, type PitchingMotion } from './pitching';

import { broadcastLabel, type Program } from './presentation';

export interface Clip {
  pausedAt?: number;
  testFrom?: number;
  change?: boolean;
  pending?: 'delivery' | 'swing';
  intro?: boolean;
  show?: Program;
  game: Game;
  event: Play;
  start: number;
  replay: boolean;
  preview?: boolean;
  // Test plays can open on Pitcher side and cut to Broadcast just before release.
  windupCamera?: boolean;
}

export function clipRate(clip: Clip) {
  return clip.replay ? 0.5 : 1;
}

function baseball(c: Context, point: Point, r: number, rotation: number) {
  c.save();
  c.translate(...point);
  c.rotate(rotation);
  c.scale(r / 10, r / 10);
  oval(c, 0, 1, 11, 11, '#0a0f2373');
  oval(c, 0, 0, 10, 10, '#fffbea');
  for (const d of [-1, 1]) {
    c.beginPath();
    c.moveTo(5 * d, -8);
    c.quadraticCurveTo(d, 0, d * 5, 8);
    c.strokeStyle = '#c93632';
    c.lineWidth = 1.6;
    c.stroke();
  }
  c.restore();
}

function movingBall(
  c: Context,
  p: Pitch,
  time: number,
  start: Point,
  batsLeft: boolean,
  uncaught: boolean,
) {
  const t = time - arrival(p);
  const u = (time - release) / flightTime(p);
  const hit = p.flight || p.call === 'Foul';
  const deflect = uncaught || p.call === 'Hit by pitch';
  if (!hit && !deflect && t >= pocketTime(p)) return;
  const point = (offset: number): Point => {
    if (t <= offset) return pitchPosition(p, start, clamp(u - offset / flightTime(p)));
    if (hit) return ballAfterContact(p, t - offset, batsLeft);
    const [x, y] = target(p);
    if (deflect)
      return [
        x + (batsLeft ? 1 : -1) * (t - offset) * 420,
        Math.min(plate[1], y + (t - offset) ** 2 * 2400),
      ];
    return [x, y];
  };
  // A short, tapering trace keeps breaking pitches readable at full speed.
  for (let i = 12; i > 0; i--) {
    line(
      c,
      point(i * 0.005),
      point((i - 1) * 0.005),
      10 - i * 0.73,
      `rgba(255,247,191,${(13 - i) / 17})`,
    );
  }
  baseball(c, point(0), 11 - clamp(u) * 3, ((time - release) * p.spin * Math.PI) / 30);
}

function scene(
  c: Context,
  background: HTMLCanvasElement,
  fielding: Team,
  batting: Team,
  side: number,
  southpaw: boolean,
  batsLeft: boolean,
  event: Play | undefined,
  time: number,
  motion: PitchingMotion,
) {
  const defense = colors(fielding, side === 1),
    offense = colors(batting, side === 0);
  const p = event?.pitch ?? null;
  const uncaught = event?.running === 'Wild pitch' || event?.running === 'Uncaught third strike';
  const plan = groundPlay(event);
  const seconds = time - (p ? arrival(p) : 0);
  if (
    event &&
    (event.fielding || plan || basePlan(event)?.focus) &&
    seconds > (p?.flight?.homer ? 4 : 0.55)
  ) {
    drawInfield(c, plan, event, seconds, batsLeft, offense, defense);
    return;
  }
  c.drawImage(background, 0, 0, width, height);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  drawBattery(c, defense, p, time, batsLeft, uncaught);
  if (!p || time < arrival(p) + 0.05) {
    c.strokeStyle = 'rgba(255,255,255,.53)';
    c.lineWidth = 2;
    c.strokeRect(
      plate[0] - 0.85 * plateScale,
      plate[1] - 3.5 * plateScale,
      1.7 * plateScale,
      2 * plateScale,
    );
  }
  drawBatter(
    c,
    offense,
    batsLeft,
    p,
    time,
    event?.result === 'Sacrifice bunt',
    event ? batting.bats[event.batter]?.id : undefined,
  );
  const hand = drawPitcher(c, defense, southpaw, time, motion);
  if (hand) baseball(c, hand, 10, 0);
  if (p && time >= release)
    movingBall(c, p, time, releasePoint(southpaw, motion), batsLeft, uncaught);
}

type BroadcastEngine = NonNullable<ReturnType<typeof createBroadcast>>;
function Activity({ agent }: { agent: Agent }) {
  const [label, setLabel] = useState(agent.label);
  useLayoutEffect(() => {
    setLabel(agent.label);
    const timer = window.setInterval(() => setLabel(agent.label), 200);
    return () => window.clearInterval(timer);
  }, [agent]);
  return <span className="font-semibold text-emerald-200">{label}</span>;
}
function PersonnelCard({
  renderer,
  pen,
}: {
  renderer: React.RefObject<BroadcastEngine | null>;
  pen: boolean;
}) {
  const [state, setState] = useState<ReturnType<BroadcastEngine['roster']>>();
  useLayoutEffect(() => {
    const refresh = () => setState(renderer.current?.roster());
    const timer = window.setInterval(refresh, 250);
    return () => window.clearInterval(timer);
  }, [renderer]);
  if (!state) return null;
  const { club, assignment, activity } = state;
  const focus = pen ? assignment.pen[0] : assignment.preparing;
  const label = pen ? 'Warming up' : activity;
  const groups = [
    { name: 'Dugout', players: [...assignment.bench, ...assignment.rail, club.call] },
    { name: 'Bullpen', players: [...assignment.pen, club.answer, ...club.receivers] },
    {
      name: 'On the field',
      players: [...assignment.field]
        .filter((id) => id !== assignment.preparing?.id)
        .map((id) => club.members.get(id)),
    },
  ];
  if (pen) groups.unshift(groups.splice(1, 1)[0]);
  return (
    <details className="absolute left-2 top-11 z-10 max-h-[60%] max-w-[80%] overflow-y-auto overscroll-contain rounded-md bg-slate-950/90 text-xs text-white shadow-lg sm:left-3 sm:top-12">
      <summary
        className="sticky top-0 cursor-pointer bg-slate-950/95 px-2.5 py-2 font-semibold"
        title="Show roster"
      >
        {club.team.code} roster{' '}
        {focus && (
          <span className="ml-1 text-emerald-300">
            {label} · #{focus.number} {focus.back}
          </span>
        )}
      </summary>
      <div className="w-72 max-w-full px-3 pb-2">
        {groups.map(({ name, players }) => (
          <div key={name}>
            <h4 className="mb-1 mt-2 border-b border-slate-700 pb-1 font-bold text-emerald-300">
              {name}
            </h4>
            {players.map(
              (p) =>
                p && (
                  <div key={p.id} className="flex gap-2 py-0.5">
                    <span
                      className="w-7 text-slate-400"
                      title={p.assigned ? 'Assigned at setup' : undefined}
                    >
                      {p.number}
                      {p.assigned ? '*' : ''}
                    </span>
                    <span>{p.name}</span>
                    <span className="ml-auto text-right text-slate-400">{p.title}</span>
                  </div>
                ),
            )}
          </div>
        ))}
        {club.staff.some((c) => c.assigned) && (
          <div className="mt-2 text-slate-400">* Number assigned at setup</div>
        )}
      </div>
    </details>
  );
}

export default function PitchScene({
  now,
  pace,
  changePace,
  auto,
  world: liveWorld,
  finishChange,
  sound,
  action,
  game,
  clubs,
  venue,
  clip,
  seekTest,
  showFence,
  replay,
  skip,
  disabled,
}: {
  auto: boolean;
  now: () => number;
  pace: number;
  changePace: (next: number) => void;
  world: StadiumWorld;
  finishChange: (clip: Clip) => void;
  sound: import('./stadiumSound').StadiumSound;
  action: React.ReactNode;
  game: Game;
  clubs: Team[];
  venue: Team;
  clip?: Clip;
  seekTest: (seconds?: number) => void;
  showFence: boolean;
  replay: () => void;
  skip: () => void;
  disabled: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const celebration = useRef<HTMLCanvasElement>(null);
  const breakText = useRef<HTMLSpanElement>(null);
  const callText = useRef<HTMLDivElement>(null);
  const renderer = useRef<ReturnType<typeof createBroadcast>>(null);
  const [camera, setCamera] = useState<Camera>('Broadcast');
  const [scorebug] = useLocalStorageState('game-scorebug', 'fox');
  const [scoreSize] = useLocalStorageState('game-scorebug-size', 'medium');
  const bugSize = scoreSize === 'small' || scoreSize === 'large' ? scoreSize : 'medium';
  // Bring the field into view once on Auto start. Repeated scrolling as
  // the worker commits each pitch makes the pause button a moving target.
  const manualClip = !auto && !clip?.pending && !clip?.change ? clip?.event : undefined;
  useLayoutEffect(() => {
    if (auto || manualClip)
      canvas.current?.parentElement?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
  }, [auto, manualClip]);
  const isolated = camera === 'Pitcher only';
  const free = camera === 'Free camera';
  const [fallback, setFallback] = useState(false);
  const [away, home] = clubs;
  const sample = clip?.preview || clip?.replay ? clip.event : undefined;
  const world = useMemo(
    () => (sample ? new StadiumWorld([away, home]) : liveWorld),
    [sample, away, home, liveWorld],
  );
  const testChange = !!(clip?.preview && clip.event.scenario?.startsWith('Third out'));
  const committed = testChange
    ? { ...game, side: 1 - clip!.event.side, done: false, bases: [null, null, null] }
    : clip?.show && (!sample || (clip.preview && clip.event.outs < 3)) && !clip.pending
      ? clip.game
      : undefined;
  const background = useRef<HTMLCanvasElement | null>(null);
  const last = game.events.at(-1);
  const event = clip?.event ?? (game.done ? last : undefined);
  const { side, pitcher, pitcherIndex, batter, onDeck, southpaw, batsLeft } = matchup(
    clubs,
    game,
    event,
  );
  const upcoming = clip?.change && committed ? matchup(clubs, committed) : undefined;
  const spectator = camera === 'Spectator';
  const manager = camera === 'Manager';
  const follow = camera === 'Follow player';
  const plateCam = camera === 'Umpire' || camera === 'Catcher';
  const [maskView, setMaskView] = useState(false);
  const [firstPerson, setFirstPerson] = useState(false);
  const interactive = isolated || free || spectator || manager || (follow && !firstPerson);
  const [managerSide, setManagerSide] = useState(1);
  const [who, setWho] = useState('');
  const subject =
    (clip?.change || world.byKey.get(who)?.homeRole !== 'Umpiring'
      ? world.byKey.get(who)
      : undefined) ?? world.agents.get(world.clubs[side].bats.find((p) => p.id === batter.id)!)!;
  const paused = clip?.pausedAt !== undefined;
  const duration = clip ? (clip.show?.end ?? clipTiming(clip.event).end) : 0;
  const beginning = clip?.testFrom ?? 0;
  useLayoutEffect(() => {
    world.park = venue.park;
    world.advance(performance.now() / 1000);
    world.pace = paused ? 0 : pace * (clip?.replay ? 0.5 : 1);
  }, [world, venue.park, pace, clip?.replay, paused]);
  function randomSeat() {
    return { ...initialOrbit, seat: spectatorSeat(venue), azimuth: 0, elevation: 0 };
  }
  const [seat, setSeat] = useState(randomSeat);
  const [freeHome, setFreeHome] = useState<Orbit | null>(null);
  const managerHome = (side: number) => ({
    ...initialOrbit,
    seat: managerEye(side),
    azimuth: 0,
    elevation: 0,
  });
  const followHome = { ...initialOrbit, azimuth: 0, elevation: firstPerson ? 0 : 10, firstPerson };
  const cameraHome = manager
    ? managerHome(managerSide)
    : follow
      ? followHome
      : spectator
        ? seat
        : free
          ? (freeHome ?? inspectOrbit(batsLeft))
          : initialOrbit;
  const controls = usePitchOrbit(canvas, interactive, cameraHome, true, () =>
    renderer.current?.focus.toArray(),
    () => renderer.current?.pose(),
  );
  const motion = motionFor(pitcher.id);
  const fielding = clubs[1 - side],
    batting = clubs[side];
  const result = clip
    ? !clip.pending && !clip.preview && clip.game === game
      ? clip.event
      : undefined
    : last;
  const canReplay = game.events.some(animated);
  function switchCamera(angle: Camera) {
    setCamera(angle);
    if (angle === 'Spectator') {
      const seat = randomSeat();
      setSeat(seat);
      controls.set(seat);
    } else if (angle === 'Manager') controls.set(managerHome(managerSide));
    else if (angle === 'Follow player') {
      setWho(subject.key);
      controls.set(followHome);
    } else if (angle === 'Free camera') {
      const shot = renderer.current?.pose();
      const next = shot ? orbitFromFrame(shot) : inspectOrbit(batsLeft);
      setFreeHome(next);
      controls.set(next);
    } else controls.set(initialOrbit);
    canvas.current?.focus({ preventScroll: true });
  }
  const speedControl = (
    <select
      aria-label="Game speed"
      title="Game speed"
      className="rounded-md bg-slate-950/90 px-1 py-1.5"
      value={pace}
      onChange={(e) => changePace(Number(e.target.value))}
    >
      {[1, 2, 4, 8].map((n) => (
        <option value={n} key={n}>
          {n}×
        </option>
      ))}
    </select>
  );
  const stopLabel = clip?.preview ? 'End test' : clip?.replay ? 'End replay' : 'Skip';
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const broadcast = createBroadcast(canvas.current, venue, [away, home], world);
    renderer.current = broadcast;
    setFallback(!broadcast);
    if (broadcast)
      return () => {
        broadcast.dispose();
        renderer.current = null;
      };
    const bg = document.createElement('canvas');
    bg.width = width * 1.5;
    bg.height = height * 1.5;
    const ctx = bg.getContext('2d');
    if (!ctx) return;
    ctx.scale(1.5, 1.5);
    stadium(ctx, venue.venue, colors(venue, false).cap);
    background.current = bg;
  }, [venue, away, home, world]);
  useLayoutEffect(() => {
    const engine = renderer.current;
    if (
      clip?.change &&
      (!engine || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      world.release(true);
      finishChange(clip);
      return;
    }
    if (!clip) world.release();
    const plan = groundPlay(clip?.event);
    const focus = basePlan(clip?.event)?.focus;
    const next = batting.bats[onDeck];
    const call = celebration.current?.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const c = engine ? null : canvas.current?.getContext('2d');
    const bg = background.current;
    c?.setTransform(1.5, 0, 0, 1.5, 0, 0);
    let frame = 0;
    const draw = () => {
      const clock = clip ? (clip.pausedAt ?? ((now() - clip.start) * clipRate(clip)) / 1000) : 0;
      const elapsed = clip?.change
        ? duration
        : clip?.pending
          ? Math.min(clock, arrival(clip.event.pitch!) - 0.04)
          : clock;
      const introducing = clip?.intro && elapsed < 0;
      const announced = introducing ? batter : next;
      // Feed the live timeline before choosing a camera or sampling a replay.
      if (clip) {
        world.advance(performance.now() / 1000);
        const pitch = clip.event.pitch;
        const seconds = elapsed - (pitch ? arrival(pitch) : 0);
        const legs = clip.show?.toss?.legs;
        let receiver = elapsed < release ? 8 : undefined;
        if (legs && seconds > 0) {
          receiver = clip.show?.toss?.fresh && seconds < 1.66 ? -1 : 7;
          for (const [i, leg] of legs.entries()) {
            if (seconds < leg.release) break;
            receiver = seconds < leg.caught ? -1 : i === legs.length - 1 ? 8 : i;
          }
        }
        world.track(clip.event, clip.game, seconds, receiver);
        if (committed && clip.show && elapsed >= clip.show.dead) world.react(clip.event, committed);
      }
      const releaseCut = release - 0.08;
      const directed: Camera =
        clip?.windupCamera && !clip.change
          ? elapsed < releaseCut
            ? 'Pitcher side'
            : 'Broadcast'
          : camera;
      if (clip?.windupCamera && !clip.change && camera !== directed) setCamera(directed);
      const shot = clip?.show?.frame(elapsed, directed === 'Broadcast');
      const leadoff = clip?.change ? world.leadoff : undefined;
      sound.frame(
        clip?.event,
        clip?.pending ? undefined : clip?.event,
        elapsed,
        paused,
        clip?.show,
        announced?.id,
        leadoff && {
          id: leadoff.person.id,
          outside:
            leadoff.gear === 'bat' &&
            leadoff.position.y >= 0 &&
            (world.break?.remaining ?? 0) <= 20,
        },
      );
      if (engine)
        engine.draw(
          side,
          southpaw,
          batsLeft,
          clip?.event,
          elapsed,
          directed,
          motion,
          follow ? { ...controls.orbit, subject: subject.key }
            : plateCam ? { ...controls.orbit, maskView } : controls.orbit,
          game.bases,
          false,
          1,
          undefined,
          false,
          batter.id,
          undefined,
          introducing ? clip.event.batter : onDeck,
          clip?.show,
          pitcher.name,
          game.sides,
          committed,
          showFence,
        );
      else if (c && bg)
        scene(c, bg, fielding, batting, side, southpaw, batsLeft, clip?.event, elapsed, motion);
      if (call && clip?.event.pitch)
        drawHomeRun(call, clip.event.pitch, elapsed, reduced, clip.show?.fence);
      if (callText.current && clip) {
        const seconds = elapsed - (clip.event.pitch ? arrival(clip.event.pitch) : 0);
        const caption = clip.change
          ? 'Changing sides'
          : introducing && shot?.shot === 'walkup'
            ? broadcastLabel('walkup', batter.name)
            : elapsed < 0 && clip.event.changed
              ? 'Pitching change'
              : clip.show?.homer && elapsed < clip.show.fence
                ? ''
                : clip.event.pickoff
                  ? seconds < clip.event.pickoff.turn ? ''
                    : seconds < clip.event.pickoff.tag + 0.14
                      ? 'Throw to ' + ['', 'first', 'second', 'third'][clip.event.pickoff.base]
                      : clip.event.result === 'Pickoff' ? 'OUT · Pickoff'
                      : clip.event.result === 'Pickoff safe' ? 'SAFE · Back in time' : clip.event.result
                  : (shot && broadcastLabel(shot.shot, next?.name)) ||
                  (shot && shot.shot !== 'live'
                    ? ''
                    : clip.event.fielding
                      ? liveCaption(clip.event, seconds)
                      : plan
                        ? fieldCaption(plan, seconds)
                        : focus
                          ? baseCaption(focus, clip.show?.runnerTime(focus, elapsed) ?? seconds)
                          : '');
        if (callText.current.textContent !== caption) {
          callText.current.textContent = caption;
          callText.current.dataset.call = caption.startsWith('OUT')
            ? 'out'
            : caption.startsWith('SAFE') || caption === 'Run scores'
              ? 'safe'
              : 'play';
        }
      }
      if (breakText.current && world.break) {
        const label = world.break.caption;
        if (breakText.current.textContent !== label) breakText.current.textContent = label;
      }
      if (clip?.change && world.ready) {
        finishChange(clip);
        return;
      }
      if (clip && !paused && (elapsed < duration || clip.change)) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [
    now,
    venue,
    fielding,
    batting,
    batter.id,
    onDeck,
    side,
    southpaw,
    batsLeft,
    clip,
    sound,
    camera,
    motion,
    controls.orbit,
    showFence,
    game.bases,
    world,
    finishChange,
    follow,
    plateCam,
    maskView,
    subject,
  ]);

  return (
    <section
      aria-label="Pitch view"
      className="sim-player sim-live min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 shadow-sm dark:border-slate-800"
    >
      <RailControls>
        {clip ? (
          <RailButton label={stopLabel} icon={SkipForward} onClick={skip} />
        ) : (
          <RailButton
            label="Replay last play at half speed"
            icon={RotateCcw}
            disabled={!canReplay || disabled}
            onClick={replay}
          />
        )}
        {!fallback && (
          <>
            <RailButton
              label="Free camera"
              icon={Video}
              pressed={free}
              onClick={() => switchCamera(free ? 'Broadcast' : 'Free camera')}
            />
            {free && !controls.hidden && (
              <RailButton
                label="Follow ball"
                icon={Focus}
                pressed={controls.orbit.target === 'ball'}
                onClick={controls.follow}
              />
            )}
          </>
        )}
      </RailControls>
      <div className="sim-viewport relative">
        <canvas
          ref={canvas}
          width={width * 1.5}
          height={height * 1.5}
          className={
            'block h-auto w-full' +
            (interactive ? ' touch-none cursor-grab active:cursor-grabbing' : '')
          }
          tabIndex={interactive ? 0 : undefined}
          role="img"
          aria-label={
            isolated
              ? 'Pitcher only. Drag or use arrow keys to rotate. Scroll to zoom.'
              : `${southpaw ? 'Left' : 'Right'}-handed pitcher, ${batsLeft ? 'left' : 'right'}-handed batter and catcher at ${venue.venue}. ${fallback ? 'Center field' : camera} view.`
          }
        />
        {interactive && (
          <div className="sim-desktop absolute right-2 top-12 max-h-[calc(100%-3.5rem)] overflow-y-auto overscroll-contain sm:right-3">
            <OrbitButtons controls={controls} home={cameraHome} players={renderer.current?.players} />
            {free && !controls.hidden && (
              <div className="mt-1 rounded-md bg-slate-950/80 p-1 text-center text-[10px] text-white">
                WASD move · Q/E height · F follow
              </div>
            )}
          </div>
        )}
        {!isolated &&
          !follow &&
          !clip?.change &&
          (clip?.show ||
            clip?.event.changed ||
            clip?.event.fielding ||
            groundPlay(clip?.event) ||
            basePlan(clip?.event)?.focus) && (
            <div
              className={
                'pointer-events-none absolute inset-x-0 top-11 flex sm:top-3 ' +
                (camera === 'Baserunning'
                  ? 'justify-start pl-2 sm:justify-center sm:pl-0'
                  : 'justify-center')
              }
            >
              <div
                role="status"
                ref={callText}
                className="rounded-md bg-slate-950/90 px-3 py-1.5 text-xs font-bold tracking-wide text-white shadow-md empty:hidden data-[call=safe]:bg-emerald-700 data-[call=out]:bg-rose-700"
              />
            </div>
          )}
        {!isolated && clip?.event.result === 'Home run' && (
          <canvas
            ref={celebration}
            aria-hidden="true"
            width={1440}
            height={810}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
        )}
        {!fallback && !clip?.change && (camera === 'Dugout' || camera === 'Bullpen') && (
          <PersonnelCard key={camera} renderer={renderer} pen={camera === 'Bullpen'} />
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 text-xs text-white sm:p-3">
          {fallback ? (
            <div className="flex items-center gap-1.5">
              <span
                className="rounded-md bg-slate-950/85 px-2 py-1"
                title="3D views require WebGL 2"
              >
                2D view
              </span>
              {speedControl}
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <label className="flex items-center gap-1 rounded-md bg-slate-950/85 px-2 font-semibold text-white shadow hover:bg-slate-800">
                <Video size={15} />
                <select
                  aria-label="Camera angle"
                  className="cursor-pointer bg-transparent py-1.5"
                  value={camera}
                  onChange={(e) => switchCamera(e.target.value as Camera)}
                >
                  {cameras.map((angle) => (
                    <option className="bg-slate-900" key={angle}>
                      {angle}
                    </option>
                  ))}
                </select>
              </label>
              {spectator && (
                <button
                  type="button"
                  aria-label="New spectator seat"
                  title="New spectator seat"
                  onClick={() => switchCamera('Spectator')}
                  className="grid size-8 place-items-center rounded-md bg-slate-950/90 text-emerald-300 shadow hover:bg-teal-800 focus-visible:ring-2"
                >
                  <Dices size={17} />
                </button>
              )}
              {manager && (
                <select
                  className="rounded-md bg-slate-950/90 px-2 py-1.5 font-semibold"
                  aria-label="Manager dugout"
                  value={managerSide}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setManagerSide(n);
                    controls.set(managerHome(n));
                  }}
                >
                  {clubs.map((c, i) => (
                    <option key={i} value={i}>
                      {c.code}
                    </option>
                  ))}
                </select>
              )}
              {follow && (
                <select
                  aria-label="Follow player"
                  className="max-w-[38vw] rounded-md bg-slate-950/90 px-1 py-1.5 font-semibold sm:max-w-52"
                  value={subject.key}
                  onChange={(e) => {
                    setWho(e.target.value);
                    controls.set(followHome);
                  }}
                >
                  {clip?.change && (
                    <optgroup label="Officials">
                      {world.officials.map((a) => (
                        <option key={a.key} value={a.key}>
                          {a.person.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {world.clubs.map((c, i) => (
                    <optgroup label={c.team.name} key={i}>
                      <option value={world.attendants[i].key}>{c.team.code} · Bat attendant</option>
                      {Array.from(c.members.values(), (p) => (
                        <option key={p.id} value={i + ':' + p.id}>
                          {c.team.code} · #{p.number} {p.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
              {plateCam && (
                <button
                  type="button"
                  aria-pressed={maskView}
                  title="Look through the mask"
                  className="rounded-md bg-slate-950/90 px-2 py-1.5 font-semibold aria-pressed:bg-emerald-400 aria-pressed:text-slate-950"
                  onClick={() => setMaskView((on) => !on)}
                >
                  First person
                </button>
              )}
              {follow && (
                <button
                  type="button"
                  aria-pressed={firstPerson}
                  title="First person · Drag to look around"
                  className="rounded-md bg-slate-950/90 px-2 py-1.5 font-semibold aria-pressed:bg-emerald-400 aria-pressed:text-slate-950"
                  onClick={() => {
                    setFirstPerson(!firstPerson);
                    controls.set({ ...followHome, firstPerson: !firstPerson, elevation: firstPerson ? 10 : 0 });
                  }}
                >
                  First person
                </button>
              )}
              {follow && !sample && subject.homeRole !== 'Umpiring' && (
                <PlayerBehavior key={subject.key} agent={subject} />
              )}
              {speedControl}
            </div>
          )}
          {clip ? (
            <button
              type="button"
              onClick={skip}
              className="sim-inline-playback rounded-md bg-slate-950/85 px-2.5 py-1.5 font-semibold hover:bg-slate-800"
            >
              {stopLabel}
            </button>
          ) : (
            canReplay && (
              <button
                type="button"
                disabled={disabled}
                onClick={replay}
                aria-label="Replay last play at half speed"
                className="sim-inline-playback flex shrink-0 items-center gap-1.5 rounded-md bg-slate-950/85 px-2.5 py-1.5 font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                <RotateCcw size={13} /> Replay
              </button>
            )
          )}
        </div>
        {clip?.preview && !clip.change && (
          <div className="absolute bottom-14 left-2 z-10 flex max-w-[94%] items-center gap-2 rounded-lg bg-slate-950/90 px-2 py-1 text-xs font-semibold text-white sm:left-3">
            <button type="button" className="flex items-center gap-1 px-1 py-1.5 hover:text-emerald-300"
              onClick={() => seekTest(paused ? undefined : Math.min(duration, (now() - clip.start) * clipRate(clip) / 1000))}>
              {paused ? <PlayIcon size={14} /> : <Pause size={14} />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            {clip.pausedAt !== undefined && (
              <>
                <input type="range" aria-label="Test play timeline" min={beginning} max={duration}
                  step={0.01} value={clip.pausedAt} onChange={e => seekTest(e.target.valueAsNumber)}
                  className="min-w-0 w-[min(42vw,32rem)] accent-emerald-400" />
                <span className="whitespace-nowrap tabular-nums">
                  {(clip.pausedAt - beginning).toFixed(2)} / {(duration - beginning).toFixed(2)} s
                </span>
                {[-1, 1].map(direction => {
                  const at = clip.pausedAt!;
                  const label = (direction < 0 ? 'Back' : 'Forward') + ' 0.05 seconds';
                  return <button key={direction} type="button" title={label} aria-label={label}
                    className="shrink-0 rounded bg-white/15 px-2 py-1 hover:bg-white/30 disabled:opacity-40"
                    disabled={direction < 0 ? at <= beginning : at >= duration}
                    onClick={() => seekTest(Math.max(beginning, Math.min(duration, at + direction * 0.05)))}>
                    {direction < 0 ? '<' : '>'}
                  </button>;
                })}
              </>
            )}
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2 text-xs text-white sm:p-3">
          <div
            role="status"
            className="sim-play-status flex flex-wrap items-center gap-x-2 rounded-md bg-slate-950/85 px-2.5 py-1.5 font-semibold"
          >
            <span className="flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              {clip?.change && !follow ? null : follow ? (
                <Activity agent={subject} />
              ) : clip?.preview && !clip.change ? (
                'Test · ' + previewLabel(clip.event) + (clip.replay ? ' · ½×' : '')
              ) : clip?.replay ? (
                'Replay · ½×'
              ) : (
                (result?.result ??
                (clip
                  ? clip.event.fielding || groundPlay(clip.event) || basePlan(clip.event)?.focus
                    ? 'Live'
                    : 'Pitching…'
                  : 'Ready'))
              )}
            </span>
            {clip?.change && (
              <span ref={breakText} className="tabular-nums text-emerald-200">
                Changing sides
              </span>
            )}
            {!clip?.change && result?.pitch && (
              <span className="text-slate-200">
                {result.pitch.kind} · {result.pitch.mph.toFixed(1)} mph
              </span>
            )}
          </div>
          {scorebug === 'classic' && (
            <ClassicScoreBug
              game={upcoming && committed ? committed : clip?.preview ? { ...game, side } : game}
              clubs={clubs}
              size={bugSize}
            />
          )}
        </div>
        {scorebug === 'rsn' ? (
          <RsnScoreBug
            game={upcoming && committed ? committed : game}
            event={clip?.change || game.done ? undefined : clip?.event}
            clubs={clubs}
            size={bugSize}
          />
        ) : (
          scorebug !== 'classic' && (
            <BroadcastScoreBug
              game={upcoming && committed ? committed : game}
              event={clip?.change || game.done ? undefined : clip?.event}
              clubs={clubs}
              size={bugSize}
            />
          )
        )}
      </div>
      <div className="sim-lineup flex flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white sm:px-4">
        {action}
        {!fallback && interactive && (
          <MobileTools label="Camera options">
            <OrbitButtons controls={controls} home={cameraHome} players={renderer.current?.players} />
            {(!free || !controls.hidden) && <p className="mt-1 text-center">
              Drag to rotate · Pinch to zoom
              {free ? ' · Two fingers to pan' : ''}
            </p>}
          </MobileTools>
        )}
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
            {upcoming ? 'Warming up' : 'Pitching'} ·{' '}
            {(upcoming?.southpaw ?? southpaw) ? 'LHP' : 'RHP'} ·{' '}
            {
              game.sides[1 - (upcoming?.side ?? side)].pitchers[
                upcoming?.pitcherIndex ?? pitcherIndex
              ].pitches
            }{' '}
            P
          </div>
          {upcoming?.pitcher.name ?? pitcher.name}
        </div>
        <div className="ml-auto text-right">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
            {upcoming ? 'Due up' : 'At bat'} · {(upcoming?.batsLeft ?? batsLeft) ? 'LHB' : 'RHB'} ·{' '}
            {clubs[upcoming?.side ?? side].code}
          </div>
          {upcoming?.batter.name ?? batter.name}
        </div>
      </div>
    </section>
  );
}
