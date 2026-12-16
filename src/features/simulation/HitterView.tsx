import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Camera,
  Crosshair,
  Focus,
  Gauge,
  Pause,
  X,
  Play,
  RotateCcw,
  SkipForward,
  StepBack,
  StepForward,
} from 'lucide-react';
import { StadiumWorld } from './world';
import { createBroadcast, initialOrbit, inspectOrbit, orbitFromFrame } from './broadcast';
import {
  arrival,
  flightTime,
  pocketTime,
  release,
  matchup,
  clamp,
} from './motion';
import { plateWidth } from './homePlate';
import { clipTiming } from './infield';
import { liveCaption, fieldSummary } from './fielding';
import {
  bat,
  contactLabel,
  contactLimit,
  timingWindow,
  type TimingWindow,
} from './batGuide';
import { motionFor, startPoint } from './pitching';
import {
  advancePitch,
  aimAt,
  directionalAim,
  guide,
  hitterLenses,
  type HitterLens,
  limitAim,
  loadTime,
  swingClock,
  swingInput,
  timing,
  type Target,
} from './hitting';
import { drawHomeRun } from './celebration';
import type {
  Game,
  Team,
  Settings,
  Play as Event,
  BatInput,
  Request,
  Pitch,
} from './types';
import { OrbitButtons, usePitchOrbit } from './PitcherView';
import {
  newSwing,
  recordStick,
  sticks,
  swingVerdict,
  type StickSwing,
} from './stick';
import { MobileTools, RailButton, RailControls } from './display';
import { SwingCard } from './SwingCard';
import { useGamepad } from './useGamepad';
import { Button, Card, cn } from './ui';
import { assistance, difficulties, type Difficulty } from './difficulty';

const cameraKey = 'underground.hitterCamera';
const difficultyKey = 'underground.hittingDifficulty';
const swingModeKey = 'underground.swingMode';
const swingModes = ['Manual PCI', 'Directional'] as const;
function preferred<T extends string>(key: string, choices: readonly T[]): T {
  try {
    const saved = localStorage.getItem(key);
    return choices.find((name) => name === saved) ?? choices[0];
  } catch {
    return choices[0];
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The selection still works when the browser blocks storage.
  }
}

function replayStart(pitch: Pitch) {
  return Math.max(
    0,
    Math.min(release - 0.15, arrival(pitch) + (pitch.aim?.offset ?? 0) - 0.88),
  );
}

// Slider percents for one pitch. The front edge of the plate is z = 0 at
// arrival. The point sits plateWidth toward the backstop, and z is linear
// from release, so the time over the plate is that depth at flight speed.
function flightMarks(
  pitch: Pitch,
  impactAt: number,
  fromMs: number,
  toMs: number,
  thrownLeft: boolean,
  pitching = motionFor(),
) {
  const span = Math.max(1, toMs - fromMs);
  const at = (seconds: number) =>
    clamp((((seconds - impactAt) * 1000 - fromMs) / span) * 100, 0, 100);
  const front = arrival(pitch);
  const flight = flightTime(pitch);
  const over =
    (plateWidth * flight) /
    Math.max(1, Math.abs(startPoint(thrownLeft, pitching).z));
  const end = pitch.impact ? impactAt : front + pocketTime(pitch);
  // A ball that meets the chalk still overlaps the front edge.
  const touch = 0.24 / Math.max(40, pitch.mph * 1.46667 * 0.95);
  const reached = end + touch >= front;
  const plateFrom = at(Math.max(release, Math.min(front, end)));
  const plateTo = at(
    Math.min(front + over, Math.max(end, reached ? front : end)),
  );
  return {
    flightLeft: at(release),
    flightWidth: Math.max(0, at(end) - at(release)),
    showPlate: reached,
    plateLeft: Math.min(plateFrom, plateTo),
    plateWidth: Math.abs(plateTo - plateFrom),
    plateCenter: (plateFrom + plateTo) / 2,
  };
}

import { broadcastLabel, program, type Program } from './presentation';

interface Turn {
  broadcast?: boolean;
  show?: Program;
  timing?: TimingWindow | null;
  stick?: StickSwing;
  stamp?: number;
  before: Game;
  next: Game;
  input: BatInput;
  time: number;
  pending: boolean;
  scored: boolean;
  replay: boolean;
  inspection?: number;
  sample?: boolean;
}
interface Props {
  broadcast: boolean;
  sound: import('./stadiumSound').StadiumSound;
  game: Game;
  clubs: Team[];
  venue: Team;
  settings: Settings;
  inputs: BatInput[];
  commit: (game: Game, input: BatInput) => void;
  reset: () => void;
}

function Feedback({
  event,
  sample,
  directional,
}: {
  event?: Event;
  sample?: boolean;
  directional?: boolean;
}) {
  const p = event?.pitch;
  const hit = p?.impact;
  return (
    <Card className="space-y-3 text-sm" aria-label="Last pitch">
      <div className="flex items-center justify-between">
        <h3 className="font-bold">{sample ? 'Sample hit' : 'Last pitch'}</h3>
        {event && (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {p?.kind} {p && Math.round(p.mph) + ' mph'}
          </span>
        )}
      </div>
      {!event ? (
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
          {directional
            ? 'Swing on blue. The strike zone card shows where the PCI landed.'
            : 'Aim the sweet spot just below the ball to lift it. Start on blue.'}{' '}
          Yellow shows when the ball can meet the bat.
        </p>
      ) : (
        <>
          <div
            role="status"
            className="font-bold text-emerald-700 dark:text-emerald-300"
          >
            {event.result}
            {event.running ? ' · ' + event.running : ''}
            {event.fielding && (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-300">
                {fieldSummary(event.fielding)}
              </p>
            )}
          </div>
          {p?.controlled && (
            <div className="text-xs">
              {p.aim?.checked && !hit
                ? swingVerdict(p.aim, false, p.difficulty)
                : p.aim
                  ? timing(p.aim.offset, p.difficulty) +
                    (hit ? ' · ' + contactLabel(hit.barrel) : ' · Miss')
                  : 'Taken'}
              {p.difficulty && ` · ${p.difficulty}`}
            </div>
          )}
          {hit && (
            <dl className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-slate-700">
              {[
                ['Exit velocity', hit.ev.toFixed(1) + ' mph'],
                ['Launch angle', hit.angle.toFixed(1) + '°'],
                ['Bat speed', hit.bat_mph.toFixed(1) + ' mph'],
                ...(hit.rpm
                  ? [['Est. spin', Math.round(Math.hypot(...hit.rpm)) + ' rpm']]
                  : []),
                ['Spray', hit.spray.toFixed(1) + '°'],
                ...(p?.flight
                  ? [['Carry', Math.round(p.flight.distance) + ' ft']]
                  : []),
                [
                  'From bat tip',
                  ((bat.cap + bat.radius - hit.barrel) * 12).toFixed(1) + ' in',
                ],
              ].map(([k, value]) => (
                <div key={k}>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">
                    {k}
                  </dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </Card>
  );
}

export default function HitterView({
  sound,
  broadcast,
  game,
  clubs,
  settings,
  venue,
  inputs,
  commit,
  reset,
}: Props) {
  const field = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createBroadcast>>(null);
  const [away, home] = clubs;
  const [speed, setSpeed] = useState(0.3);
  const [maskView, setMaskView] = useState(false);
  const [liveCamera, setLiveCamera] = useState<HitterLens>(() =>
    preferred(cameraKey, hitterLenses),
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(() =>
    preferred(difficultyKey, difficulties),
  );
  const [swingMode, setSwingMode] = useState(() =>
    preferred(swingModeKey, swingModes),
  );
  const [replayCamera, setReplayCamera] = useState<HitterLens | 'Free'>('Free');
  const [family, setFamily] = useState('');
  const [assist, setAssist] = useState(true);
  const [failure, setFailure] = useState('');
  const [noGL, setNoGL] = useState(false);
  const [turn, setTurn] = useState<Turn>();
  const [phase, phaseSet] = useState<
    'ready' | 'loading' | 'pitch' | 'swing' | 'finish' | 'replay'
  >('ready');
  const worker = useRef<Worker | null>(null);
  const receive = useRef<((result: Game) => void) | null>(null);
  const target = useRef<Target>({ x: 0, y: 2.5 });
  const redraw = useRef<() => void>(() => {});
  const tap = useRef<{ x: number; y: number } | null>(null);
  const active = turn?.next.events.at(-1);
  const fieldCall = useRef<HTMLSpanElement>(null);
  const [inPlay, setInPlay] = useState(false);
  const scoreboard = inPlay && turn ? turn.before : game;
  const { side, southpaw, batsLeft, batter, onDeck, pitcher } = matchup(
    clubs,
    turn?.before ?? game,
    active,
  );
  const motion = motionFor(pitcher.id);
  const latest = game.events.at(-1);
  const locked = phase !== 'ready';
  const canSkip = phase === 'finish' || phase === 'replay';
  const inspecting = !!turn?.replay;
  const directional = turn
    ? !!turn.input.directional
    : swingMode === 'Directional';
  const shownLevel = inspecting
    ? (active?.pitch?.difficulty ?? 'Realistic')
    : difficulty;
  const factor = assistance(shownLevel);
  function selectDifficulty(level: Difficulty) {
    if (locked) return;
    setDifficulty(level);
    remember(difficultyKey, level);
  }
  const pad = useGamepad(() => {
    if (!pad.active) return;
    if (canSkip) stop();
    else if (!locked) game.done ? reset() : start();
    else if (directional && phase === 'pitch') swing();
  });
  // Replay and pitch buttons can sit below the fold on a phone. Bring the
  // field and playback row back into view without moving a visible field.
  const showingPlay = !!turn;
  useLayoutEffect(() => {
    if (showingPlay)
      field.current?.parentElement?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
  }, [showingPlay]);
  const usingPad = !directional && (turn ? !!turn.input.pad : pad.active);
  const feedback = turn ? (turn.scored ? active : undefined) : latest;
  const replaySlider = useRef<HTMLInputElement>(null);
  const playedBar = useRef<HTMLSpanElement>(null);
  const impactTime = active?.pitch
    ? arrival(active.pitch) + (active.pitch.impact?.time ?? 0)
    : 0;
  const camera = inspecting ? replayCamera : liveCamera;
  const freeCamera = camera === 'Free';
  const hitterLens = freeCamera ? liveCamera : camera;
  function selectCamera(name: HitterLens) {
    if (inspecting) {
      setReplayCamera(name);
      return;
    }
    setLiveCamera(name);
    remember(cameraKey, name);
  }
  const [replayHome, setReplayHome] = useState<ReturnType<typeof inspectOrbit> | null>(null);
  function useFreeReplay() {
    const shot = renderer.current?.pose();
    const next = shot ? orbitFromFrame(shot) : inspectOrbit(batsLeft);
    setReplayHome(next);
    controls.set(next);
    setReplayCamera('Free');
  }
  const controls = usePitchOrbit(
    hud,
    inspecting && !noGL && freeCamera,
    replayHome ?? inspectOrbit(batsLeft),
    false,
    () => renderer.current?.focus.toArray(),
    () => renderer.current?.pose(),
  );

  useLayoutEffect(() => {
    const engine = createBroadcast(field.current!, venue, [away, home], new StadiumWorld([away, home]));
    renderer.current = engine;
    setNoGL(!engine);
    return () => {
      engine?.dispose();
      renderer.current = null;
    };
  }, [venue, away, home]);

  // Keep preparation private until the pitch actually crosses the plate. A
  // take and a swing re-run the same seed and all prior controlled steps.
  useEffect(() => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.current = w;
    function fail(message: string) {
      setFailure(message);
      receive.current = null;
      setTurn(undefined);
      phaseSet('ready');
    }
    w.onmessage = ({ data }) => {
      const error = data.error || data.result?.error;
      if (error) return fail(error);
      const done = receive.current;
      receive.current = null;
      done?.(data.result);
    };
    w.onerror = () =>
      fail(
        'Could not load the hitting engine. Reopen the Hitter tab to retry.',
      );
    return () => {
      w.terminate();
      worker.current = null;
      receive.current = null;
    };
  }, []);
  function simulate(
    input: BatInput,
    done: (result: Game) => void,
    example?: Settings,
  ) {
    receive.current = done;
    const req: Request = {
      mode: 'game',
      settings: example ?? settings,
      inputs: example ? [input] : [...inputs, input],
      steps: input.step,
    };
    worker.current!.postMessage(req);
  }
  // Offer a first look at contact without revealing the next live pitch.
  function sampleHit(attempt = 1) {
    if (attempt > 32) {
      phaseSet('ready');
      setFailure('No sample pitch in the zone.');
      return;
    }
    const example = {
      ...settings,
      seed: (settings.seed + Math.imul(0x9e3779b9, attempt)) >>> 0,
    };
    phaseSet('loading');
    setFailure('');
    simulate(
      { step: 1, difficulty },
      (sample) => {
        const event = sample.events[0],
          pitch = event.pitch;
        if (
          !pitch ||
          Math.abs(pitch.x) > 0.7 ||
          Math.abs(pitch.z - 2.5) > 0.85
        ) {
          sampleHit(attempt + 1);
          return;
        }
        const match = matchup(clubs, sample, event);
        const input = swingInput(
          1,
          pitch,
          directional
            ? { ...directionalAim(pitch, example.seed, 1), offset: 0 }
            : { x: pitch.x, y: pitch.z - 0.055, offset: 0 },
          match.southpaw,
          match.batsLeft,
          motionFor(match.pitcher.id),
          match.batter.id,
        );
        simulate(
          input,
          (next) => {
            if (!next.events[0].pitch?.impact) {
              sampleHit(attempt + 1);
              return;
            }
            setReplayHome(null);
            controls.set(inspectOrbit(match.batsLeft));
            setReplayCamera('Free');
            setTurn({
              before: sample,
              next,
              input: { ...input, directional },
              time: 0,
              pending: false,
              scored: true,
              replay: true,
              inspection: 0,
              sample: true,
            });
            phaseSet('replay');
            hud.current?.focus({ preventScroll: true });
          },
          example,
        );
      },
      example,
    );
  }
  function start() {
    if (locked || game.done || noGL || receive.current) return;
    hud.current?.focus({ preventScroll: true });
    phaseSet('loading');
    setFailure('');
    const input: BatInput = {
      step: game.steps + 1,
      difficulty,
      directional,
      pitchRate: speed,
      family: family === '' ? undefined : Number(family),
      pad: usingPad,
    };
    simulate(input, (next) => {
      const check = next.events.at(-1);
      if (check?.pickoff && !noGL && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setTurn({ before: game, next, input, broadcast, time: 0, pending: false, scored: true,
          replay: false, show: broadcast ? program(check, next.done) : undefined });
        setInPlay(true);
        commit(next, input);
        phaseSet('finish');
        return;
      }
      if (!next.events.at(-1)?.pitch) {
        commit(next, input);
        phaseSet('ready');
        return;
      }
      setTurn({
        before: game,
        broadcast,
        next,
        input,
        stick: input.pad ? newSwing(speed) : undefined,
        timing: timingWindow(
          next.events.at(-1)!.pitch!,
          batsLeft,
          southpaw,
          motion,
          speed,
          batter.id,
        ),
        time: broadcast && next.events.at(-1)?.changed ? -6.2 : 0,
        pending: false,
        scored: false,
        replay: false,
      });
      phaseSet('pitch');
    });
  }
  function swing() {
    const p = turn?.next.events.at(-1)?.pitch;
    if (
      !turn ||
      !p ||
      phase !== 'pitch' ||
      turn.time < 0 ||
      turn.stick ||
      turn.pending ||
      turn.input.swing ||
      turn.scored ||
      turn.time >= arrival(p)
    )
      return;
    const { x, y } = turn.input.directional
      ? directionalAim(p, settings.seed, turn.input.step)
      : target.current;
    const aim = {
      x,
      y,
      rate: speed,
      offset: swingClock(p, turn.time, speed) + loadTime - arrival(p),
    };
    const input = {
      ...turn.input,
      ...swingInput(
        turn.input.step,
        p,
        aim,
        southpaw,
        batsLeft,
        motion,
        batter.id,
      ),
    };
    turn.input = input;
    turn.pending = true;
    phaseSet('swing');
    simulate(input, (next) => {
      turn.next = next;
      turn.pending = false;
    });
  }
  function stop() {
    setInPlay(false);
    setTurn(undefined);
    phaseSet('ready');
  }
  function replay(inspect = false) {
    if (locked || !latest?.pitch || noGL) return;
    setReplayHome(null);
    setReplayCamera(inspect ? 'Free' : liveCamera);
    const lastInput = inputs.at(-1);
    controls.set(inspectOrbit(matchup(clubs, game, latest).batsLeft));
    hud.current?.focus({ preventScroll: true });
    setTurn({
      before: game,
      next: game,
      input: lastInput?.step === game.steps ? lastInput : { step: game.steps },
      inspection: inspect ? 0 : undefined,
      time: replayStart(latest.pitch),
      pending: false,
      scored: true,
      replay: true,
    });
    phaseSet('replay');
  }
  const paused = turn?.inspection !== undefined;
  const firstMs = -Math.floor(impactTime * 1000);
  const lastMs =
    inspecting && active
      ? Math.floor((clipTiming(active).end - impactTime) * 1000)
      : 0;
  const playMs =
    turn?.inspection ??
    Math.round(((turn?.time ?? impactTime) - impactTime) * 1000);
  const playedPct = clamp(
    ((playMs - firstMs) / Math.max(1, lastMs - firstMs)) * 100,
    0,
    100,
  );
  const marks = active?.pitch
    ? flightMarks(active.pitch, impactTime, firstMs, lastMs, southpaw, motion)
    : null;
  function seekReplay(ms: number) {
    if (!turn?.replay) return;
    setTurn({
      ...turn,
      stamp: undefined,
      inspection: clamp(ms, firstMs, lastMs),
    });
  }
  function stepReplay(delta: number) {
    if (!turn?.replay) return;
    seekReplay(
      (turn.inspection ?? Math.round((turn.time - impactTime) * 1000)) + delta,
    );
  }
  function toggleReplay() {
    if (!turn?.replay) return;
    if (!paused) stepReplay(0);
    else setTurn({ ...turn, stamp: undefined, inspection: undefined });
  }
  function restartReplay() {
    if (turn?.replay && active?.pitch)
      setTurn({
        ...turn,
        time: replayStart(active.pitch),
        inspection: undefined,
        stamp: undefined,
      });
  }
  function inspectLatest() {
    if (latest?.pitch?.controlled || latest?.pitch?.aim) replay(true);
    else sampleHit();
  }
  const sideView = freeCamera && !!controls.orbit.sideView;
  function toggleSideView() {
    setReplayCamera('Free');
    const home = replayHome ?? inspectOrbit(batsLeft);
    controls.set(
      sideView
        ? home
        : {
            ...inspectOrbit(batsLeft),
            sideView: true,
            azimuth: batsLeft ? -114 : 114,
            elevation: 12,
          },
    );
  }
  const sideButton = (
    <button
      type="button"
      aria-pressed={sideView}
      onClick={toggleSideView}
      className="flex items-center gap-1.5 rounded-lg bg-slate-950/85 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 aria-pressed:bg-emerald-700"
    >
      <Camera size={15} /> Side view
    </button>
  );
  const inspectLabel = latest?.pitch?.aim
    ? 'Inspect swing'
    : latest?.pitch?.controlled
      ? 'Inspect pitch'
      : 'Inspect sample hit';
  function move(pos: Target) {
    if (directional || usingPad || (turn && (turn.scored || turn.input.swing)))
      return;
    target.current = pos;
    redraw.current();
  }
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    if (directional) return;
    const r = e.currentTarget.getBoundingClientRect();
    move(aimAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.code === 'Space' || e.code === 'Enter') {
        if (
          (e.code === 'Enter' || turn?.replay) &&
          e.target instanceof HTMLButtonElement
        )
          return;
        e.preventDefault();
        if (e.repeat) return;
        if (!locked) start();
        else if (canSkip) stop();
        else swing();
        return;
      }
      if (turn?.replay && freeCamera) {
        if (e.code === 'Home') {
          e.preventDefault();
          controls.set(replayHome ?? inspectOrbit(batsLeft));
          return;
        }
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          controls.zoom(1.16);
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          controls.zoom(1 / 1.16);
          return;
        }
      }
      const dx =
        Number(['ArrowRight', 'KeyD'].includes(e.code)) -
        Number(['ArrowLeft', 'KeyA'].includes(e.code));
      const dy =
        Number(['ArrowUp', 'KeyW'].includes(e.code)) -
        Number(['ArrowDown', 'KeyS'].includes(e.code));
      if (dx || dy) {
        if (
          e.target instanceof HTMLElement &&
          e.target.getAttribute('role') === 'tab'
        )
          return;
        e.preventDefault();
        if (turn?.replay) {
          if (!freeCamera) return;
          if (e.code.startsWith('Key')) return;
          const fine = e.shiftKey;
          controls.move(dx * (fine ? 4 : 10), dy * (fine ? 2 : 6));
          return;
        }
        const step = e.shiftKey ? 0.04 : 0.11;
        move(
          limitAim(target.current.x + dx * step, target.current.y + dy * step),
        );
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  useLayoutEffect(() => {
    const engine = renderer.current,
      c = hud.current?.getContext('2d');
    if (!engine || !c) return;
    let id = 0;
    const inspect = turn?.inspection !== undefined;
    function draw(now: number) {
      // Do not skip the entire contact window on a slow device or while the
      // tab is suspended. Input is measured against the last displayed frame.
      const stamp = turn?.stamp;
      const dt = stamp ? clamp((now - stamp) / 1000, 0, 0.05) : 0;
      if (turn) turn.stamp = now;
      let event = turn?.next.events.at(-1);
      let p = event?.pitch ?? null;
      const axes = pad.device.current?.axes;
      if (usingPad && axes) target.current = sticks(axes);
      if (turn && event?.pickoff) {
        turn.time += dt;
        const timing = turn.show ?? clipTiming(event);
        if (turn.time >= timing.reveal) setInPlay(false);
        if (turn.time >= timing.end) return stop();
      }
      if (turn && p) {
        const plate = arrival(p),
          impact = plate + (p.impact?.time ?? 0);
        if (inspect) turn.time = impact + turn.inspection! / 1000;
        else if (turn.replay) {
          const next =
            turn.time < release - 0.06 || turn.time > plate + 0.16
              ? turn.time + dt
              : advancePitch(p, turn.time, dt * 0.14, p.aim?.rate ?? 1);
          turn.time =
            p.impact && turn.time < impact && next >= impact ? impact : next;
          if (replaySlider.current) {
            const ms = Math.round((turn.time - impact) * 1000);
            replaySlider.current.value = String(ms);
            const min = Number(replaySlider.current.min);
            const max = Number(replaySlider.current.max);
            if (playedBar.current)
              playedBar.current.style.width = `${((ms - min) / Math.max(1, max - min)) * 100}%`;
          }
        } else if (turn.time < 0) {
          // Ignore hitter input during the bullpen call.
          turn.time += dt;
        } else if (turn.stick && !turn.scored && !turn.input.swing) {
          const stick = turn.stick;
          const end = plate + contactLimit(p);
          turn.time = Math.min(end, advancePitch(p, turn.time, dt, speed));
          const clock = swingClock(p, turn.time, speed) - plate;
          recordStick(stick, clock, axes ?? [0, 0, 0, stick.loaded ? 1 : 0]);
          const key = stick.aim.track.at(-1)!;
          target.current = { x: key[2], y: key[3], tilt: key[4] };
          if (turn.time >= end && stick.loaded) {
            const input = {
              ...turn.input,
              ...swingInput(
                turn.input.step,
                p,
                stick.aim,
                southpaw,
                batsLeft,
                motion,
                batter.id,
              ),
            };
            turn.pending = true;
            turn.input = input;
            phaseSet('swing');
            simulate(input, (next) => {
              turn.next = next;
              turn.pending = false;
              turn.time =
                plate +
                (next.events.at(-1)?.pitch?.impact?.time ?? contactLimit(p!));
            });
          }
        } else if (!turn.pending && !(turn.stick && !turn.scored))
          turn.time = advancePitch(p, turn.time, dt, speed);
        if (turn.stick && !turn.scored && (!turn.input.swing || turn.pending)) {
          p = { ...p, aim: turn.stick.aim };
          event = { ...event!, pitch: p };
        }
        if (
          !turn.scored &&
          !turn.pending &&
          turn.time >= plate + (p.impact?.time ?? contactLimit(p))
        ) {
          turn.scored = true;
          if (turn.broadcast) turn.show = program(event!, turn.next.done);
          setInPlay(!!event?.fielding);
          commit(turn.next, turn.input);
          phaseSet('finish');
        }
        if (turn.scored && event?.fielding && p) {
          const elapsed = turn.time - arrival(p);
          if (fieldCall.current)
            fieldCall.current.textContent =
              liveCaption(event, elapsed) || 'In play';
          if (!turn.replay && elapsed >= event.fielding.call + 0.14)
            setInPlay(false);
        }
        if (
          !inspect &&
          turn.time >= (turn.show?.end ?? clipTiming(event!).end)
        ) {
          stop();
          return;
        }
      }
      const t =
        turn?.stick && turn.pending && p
          ? Math.min(turn.time, arrival(p))
          : (turn?.time ?? 0);
      // The worker replaces the tentative pitch when the swing resolves.
      // Keep scrubbing silent and key playback to the resolved result.
      const show = turn?.replay
        ? undefined
        : (turn?.show ??
          (turn?.broadcast && t < 0 && event ? program(event) : undefined));
      const shot = show?.frame(t, true);
      const next = clubs[side].bats[onDeck];
      if (shot && fieldCall.current && shot.shot !== 'live')
        fieldCall.current.textContent =
          broadcastLabel(shot.shot, next?.name) || event?.result || '';
      if (turn?.scored)
        sound.frame(turn.next, event, t, inspect, show, next?.id);
      else sound.frame();
      if (turn || !id)
        engine!.draw(
          side,
          southpaw,
          batsLeft,
          event,
          t,
          'Broadcast',
          motion,
          turn?.replay && freeCamera ? controls.orbit
            : maskView && hitterLens === 'Catcher' ? { ...initialOrbit, maskView } : undefined,
          (turn?.before ?? game).bases,
          event?.pickoff ? false : turn?.replay ? (freeCamera ? 'inspect' : 'replay') : true,
          turn?.input.pitchRate ?? 1,
          hitterLens,
          usingPad,
          batter.id,
          difficulty,
          onDeck,
          show,
          pitcher.name,
          (turn?.before ?? game).sides,
          turn?.scored && !turn.replay ? turn.next : undefined,
        );
      if (event?.pickoff || turn?.replay || (shot && shot.shot !== 'live'))
        c!.clearRect(0, 0, 1440, 810);
      else
        guide(
          c!,
          directional
            ? (p?.aim ?? null)
            : p?.aim?.track
              ? target.current
              : (p?.aim ?? target.current),
          batsLeft,
          p,
          t,
          assist,
          turn?.replay ? 1 : speed,
          batter.id,
          turn?.timing,
          difficulty,
        );
      if (!inspect && p?.flight?.homer && t > arrival(p))
        drawHomeRun(
          c!,
          p,
          t,
          window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          show?.fence,
        );
      if ((turn && !inspect) || (!turn && usingPad))
        id = requestAnimationFrame(draw);
    }
    redraw.current = () => {
      if (!turn)
        guide(
          c,
          directional ? null : target.current,
          batsLeft,
          null,
          0,
          assist,
          1,
          batter.id,
          null,
          difficulty,
        );
    };
    draw(performance.now());
    return () => {
      cancelAnimationFrame(id);
      redraw.current = () => {};
    };
  }, [
    turn,
    sound,
    game,
    side,
    batter.id,
    onDeck,
    southpaw,
    batsLeft,
    away,
    home,
    venue,
    motion,
    speed,
    difficulty,
    directional,
    assist,
    commit,
    controls.orbit,
    maskView,
    hitterLens,
    usingPad,
    freeCamera,
    pad.device,
  ]);

  const label =
    phase === 'loading'
      ? 'Getting ready…'
      : phase === 'swing'
        ? 'Swinging…'
        : phase === 'pitch'
          ? usingPad
            ? 'Right stick to swing'
            : 'Swing'
          : canSkip
            ? turn?.replay
              ? 'End replay'
              : 'Skip play'
            : game.done
              ? 'New game'
              : game.steps
                ? 'Next pitch'
                : 'Start pitch';
  const actionDisabled =
    noGL ||
    phase === 'loading' ||
    phase === 'swing' ||
    (phase === 'pitch' && usingPad);
  function action() {
    if (canSkip) stop();
    else if (phase === 'pitch') swing();
    else if (game.done) reset();
    else start();
  }
  const cameraPicker = (
    <div
      className="sim-lenses grid grid-cols-3 gap-1"
      role="group"
      aria-label="Camera"
    >
      {camera === 'Catcher' && (
        <Button
          className="col-span-3 min-h-8 text-xs"
          aria-pressed={maskView}
          variant={maskView ? 'default' : 'outline'}
          onClick={() => setMaskView((on) => !on)}
        >
          First person · Through mask
        </Button>
      )}
      {hitterLenses.map((name) => (
        <Button
          key={name}
          aria-pressed={camera === name}
          className="min-h-8 px-1 text-xs"
          variant={camera === name ? 'default' : 'outline'}
          onClick={() => selectCamera(name)}
        >
          {name}
        </Button>
      ))}
      {inspecting && (
        <Button
          className="col-span-3 min-h-8 text-xs"
          aria-pressed={freeCamera}
          variant={freeCamera ? 'default' : 'outline'}
          onClick={() => {
            if (!freeCamera) useFreeReplay();
          }}
        >
          Free camera
        </Button>
      )}
    </div>
  );
  return (
    <div className="sim-layout grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section
        className="sim-player sim-hitter min-w-0 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-white"
        data-replay={inspecting}
        aria-label="Hitter view"
      >
        <RailControls>
          {inspecting ? (
            <>
              <RailButton
                label={paused ? 'Play' : 'Pause'}
                icon={paused ? Play : Pause}
                primary
                onClick={toggleReplay}
              />
              <RailButton
                label="Restart replay"
                icon={RotateCcw}
                onClick={restartReplay}
              />
              <RailButton
                label={
                  active?.pitch?.impact ? 'Jump to contact' : 'Jump to plate'
                }
                icon={Crosshair}
                onClick={() => seekReplay(0)}
              />
              <RailButton
                label="Side view"
                icon={Camera}
                pressed={sideView}
                onClick={toggleSideView}
              />
              <RailButton
                label="Reset view"
                icon={Focus}
                disabled={!freeCamera}
                onClick={() => controls.set(replayHome ?? inspectOrbit(batsLeft))}
              />
            </>
          ) : (
            <>
              <RailButton
                label={`Change camera · ${liveCamera}`}
                icon={Camera}
                onClick={() =>
                  selectCamera(
                    hitterLenses[
                      (hitterLenses.indexOf(liveCamera) + 1) %
                        hitterLenses.length
                    ],
                  )
                }
              />
              <RailButton
                label={`Change difficulty · ${difficulty}`}
                icon={Gauge}
                disabled={locked}
                onClick={() =>
                  selectDifficulty(
                    difficulties[
                      (difficulties.indexOf(difficulty) + 1) %
                        difficulties.length
                    ],
                  )
                }
              />
              <RailButton
                label="Slow replay of last pitch"
                icon={RotateCcw}
                disabled={!latest?.pitch || locked || noGL}
                onClick={() => replay()}
              />
              <RailButton
                label={inspectLabel}
                icon={Crosshair}
                disabled={locked || noGL}
                onClick={inspectLatest}
              />
            </>
          )}
        </RailControls>
        <div className="sim-viewport relative">
          <canvas
            ref={field}
            className="block aspect-video w-full"
            aria-label={
              camera === '1st person'
                ? "View from the batter's eyes"
                : camera === 'Catcher'
                  ? 'View from the catcher'
                  : freeCamera
                    ? 'Free replay camera'
                    : `${camera} view from behind home plate`
            }
          />
          <canvas
            ref={hud}
            width={1440}
            height={810}
            aria-label={
              inspecting && freeCamera
                ? 'Free replay camera. Drag to rotate, right-drag to pan, scroll to zoom. WASD moves, Q and E change height, F follows the ball. Home or Reset view returns to the side view.'
                : inspecting
                  ? `Swing inspection · ${camera}. Drag the timeline to move through contact.`
                  : directional
                    ? 'Directional hitting. Click, tap or press Space to swing. Aim is automatic.'
                    : 'Bat aim. Move to aim, click to swing. Keyboard arrows to aim and Space to swing.'
            }
            tabIndex={0}
            className={cn(
              'absolute inset-0 size-full touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-yellow-300',
              inspecting && freeCamera
                ? 'cursor-grab active:cursor-grabbing'
                : inspecting
                  ? 'cursor-default'
                  : 'cursor-none',
            )}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse' || e.buttons) point(e);
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              point(e);
              if (directional || e.pointerType === 'mouse') swing();
              else tap.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              if (
                tap.current &&
                Math.hypot(
                  e.clientX - tap.current.x,
                  e.clientY - tap.current.y,
                ) < 9
              )
                swing();
              tap.current = null;
            }}
            onPointerCancel={() => {
              tap.current = null;
            }}
          />
          {noGL && (
            <div className="absolute inset-0 grid place-items-center">
              Hitter mode requires WebGL 2.
            </div>
          )}
          <div className="sim-score pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between text-[10px] font-bold sm:inset-x-3 sm:top-3 sm:text-xs">
            <div className="flex items-center gap-2 rounded-md bg-slate-950/85 px-2.5 py-1.5">
              {clubs.map((club, i) => (
                <span key={club.id}>
                  {club.code} {scoreboard.sides[i].score}
                </span>
              ))}
              <span className="text-emerald-300">
                {scoreboard.done
                  ? 'Final'
                  : (scoreboard.side ? '▼ ' : '▲ ') + scoreboard.inning}
              </span>
            </div>
            {!scoreboard.done && (
              <div className="flex items-center gap-3 rounded-md bg-slate-950/85 px-2.5 py-1.5">
                <span>
                  {scoreboard.balls}–{scoreboard.strikes} · {scoreboard.outs}{' '}
                  out
                  {scoreboard.outs === 1 ? '' : 's'}
                </span>
                <span className="relative h-4 w-6" aria-label="Bases">
                  {scoreboard.bases.map((b, i) => (
                    <span
                      key={i}
                      className={cn(
                        'absolute size-2 rotate-45 border border-slate-400',
                        ['right-0 top-2', 'left-2 top-0', 'left-0 top-2'][i],
                        b && 'border-yellow-300 bg-yellow-300',
                      )}
                    />
                  ))}
                </span>
              </div>
            )}
          </div>
          {inspecting && freeCamera && (
            <div className="sim-desktop absolute right-2 top-14 z-10 flex max-h-[calc(100%-4rem)] flex-col items-end gap-1 overflow-y-auto overscroll-contain sm:right-3">
              <OrbitButtons controls={controls} players={renderer.current?.players} home={replayHome ?? inspectOrbit(batsLeft)} />
              {!controls.hidden && sideButton}
              {!controls.hidden && <span className="pointer-events-none rounded-md bg-slate-950/85 px-2 py-1 font-mono text-[10px]">
                {Math.round((controls.orbit.azimuth + 360) % 360)}° ·{' '}
                {controls.orbit.zoom.toFixed(1)}×
              </span>}
            </div>
          )}
          {turn?.inspection !== undefined && (
            <span className="sim-time pointer-events-none absolute bottom-2 right-2 rounded-md bg-slate-950/85 px-3 py-1.5 text-xs font-bold text-yellow-300">
              {turn.inspection === 0
                ? active?.pitch?.impact
                  ? 'Contact'
                  : 'Plate crossing'
                : (turn.inspection > 0 ? '+' : '') + turn.inspection + ' ms'}
            </span>
          )}
          {feedback?.pitch?.aim && (
            <SwingCard
              pitch={feedback.pitch}
              left={matchup(clubs, game, feedback).batsLeft}
            />
          )}
          {canSkip && (
            <div className="sim-result pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-md bg-slate-950/85 px-3 py-1.5 text-xs font-bold">
              {turn?.sample ? 'Demo · ' : turn?.replay ? 'Replay · ' : ''}
              <span ref={fieldCall}>
                {active?.fielding ? 'In play' : active?.result}
              </span>
              {!turn?.show && active?.pitch?.impact
                ? ' · ' + Math.round(active.pitch.impact.ev) + ' mph'
                : ''}
            </div>
          )}
        </div>
        {turn?.replay && active && (
          <>
            <div className="sim-replay-bar flex flex-wrap items-center gap-1 bg-slate-950 px-2 py-1 sm:gap-2 sm:px-3">
              <button
                className="sim-inline-playback grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-400 text-slate-950"
                aria-label={paused ? 'Play' : 'Pause'}
                title={paused ? 'Play' : 'Pause'}
                onClick={toggleReplay}
              >
                {turn.inspection === undefined ? (
                  <Pause size={17} fill="currentColor" />
                ) : (
                  <Play size={17} fill="currentColor" />
                )}
              </button>
              <button
                className="sim-inline-playback min-h-10 px-1.5 text-xs font-bold"
                onClick={() => seekReplay(0)}
              >
                {active?.pitch?.impact ? 'Contact' : 'Plate'}
              </button>
              <button
                className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-35"
                aria-label="Back 1 ms"
                title="Back 1 ms"
                onClick={() => stepReplay(-1)}
                disabled={(turn.inspection ?? playMs) <= firstMs}
              >
                <StepBack size={17} />
              </button>
              <button
                className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-35"
                aria-label="Forward 1 ms"
                title="Forward 1 ms"
                onClick={() => stepReplay(1)}
                disabled={(turn.inspection ?? playMs) >= lastMs}
              >
                <StepForward size={17} />
              </button>
              <div className="sim-replay-track">
                <div className="sim-replay-rail" aria-hidden="true">
                  {marks && marks.flightWidth > 0 && (
                    <span
                      className="sim-flight"
                      style={{
                        left: `${marks.flightLeft}%`,
                        width: `${marks.flightWidth}%`,
                      }}
                    />
                  )}
                  <span
                    ref={playedBar}
                    className="sim-played"
                    style={{ width: `${playedPct}%` }}
                  />
                  {marks?.showPlate && (
                    <span
                      className={
                        marks.plateWidth >= 1.25
                          ? 'sim-plate'
                          : 'sim-plate sim-plate-tick'
                      }
                      style={
                        marks.plateWidth >= 1.25
                          ? {
                              left: `${marks.plateLeft}%`,
                              width: `${marks.plateWidth}%`,
                            }
                          : { left: `${marks.plateCenter}%` }
                      }
                    />
                  )}
                </div>
                <input
                  aria-label="Milliseconds from impact or plate crossing. Blue is the ball in flight. White is the ball over the plate."
                  type="range"
                  className="sim-replay-range"
                  ref={replaySlider}
                  min={firstMs}
                  max={lastMs}
                  step={1}
                  value={turn.inspection ?? playMs}
                  onChange={(e) => seekReplay(e.target.valueAsNumber)}
                />
              </div>
              <MobileTools label="Replay options">
                {cameraPicker}
                <div className="sim-inline-playback mb-1 flex justify-center">
                  {(!freeCamera || !controls.hidden) && sideButton}
                </div>
                {freeCamera && (
                  <OrbitButtons
                    controls={controls}
                    players={renderer.current?.players} home={replayHome ?? inspectOrbit(batsLeft)}
                  />
                )}
                <div className="sim-menu-details mt-2 flex items-center justify-center gap-4 px-2">
                  {active.pitch?.aim && (
                    <SwingCard inline pitch={active.pitch} left={batsLeft} />
                  )}
                  <div className="max-w-[15rem] space-y-1.5">
                    <p className="font-semibold">
                      {clubs[0].code} {game.sides[0].score} · {clubs[1].code}{' '}
                      {game.sides[1].score}
                    </p>
                    <p>
                      {active.pitch?.kind} ·{' '}
                      {Math.round(active.pitch?.mph ?? 0)} mph
                    </p>
                    {freeCamera && !controls.hidden && (
                      <>
                        <p className="font-mono">
                          {Math.round((controls.orbit.azimuth + 360) % 360)}° ·{' '}
                          {controls.orbit.zoom.toFixed(1)}×
                        </p>
                        <p className="leading-5 text-white/70">
                          Drag to orbit. Pinch to zoom or slide two fingers to
                          pan.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </MobileTools>
              <button
                aria-label="Close replay"
                title="Close replay"
                className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-white/10"
                onClick={stop}
              >
                <X size={17} />
              </button>
            </div>
            {freeCamera && !controls.hidden && (
              <div className="sim-desktop bg-slate-950 px-3 pb-2 text-center text-[11px] text-slate-300">
                Drag to orbit · Right-drag to pan · Scroll to zoom · WASD move ·
                Q/E height · Shift sprint · F follow
              </div>
            )}
          </>
        )}
        <div className="sim-lineup flex items-center justify-between gap-2 border-t border-slate-700 px-3 py-3 text-sm font-semibold">
          {!inspecting && (
            <Button
              disabled={actionDisabled}
              onClick={action}
              className="sim-primary hidden shrink-0 px-2 text-xs"
            >
              {label}
            </Button>
          )}
          <div>
            <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Pitching · {southpaw ? 'LHP' : 'RHP'}
            </div>
            {pitcher.name}
          </div>
          <div className="text-right">
            <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-emerald-300">
              {shownLevel === 'Realistic' ? 'You bat' : shownLevel} ·{' '}
              {clubs[side].code} · {batsLeft ? 'LHB' : 'RHB'}
            </div>
            {batter.name}
          </div>
        </div>
      </section>
      <aside className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Card className="sim-hitter-controls space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Crosshair size={16} /> Hitter controls
          </div>
          <Button
            className={cn(
              'sim-sidebar-action w-full justify-between px-4',
              phase === 'pitch' &&
                'bg-yellow-300 text-slate-950 hover:bg-yellow-200 dark:bg-yellow-300 dark:hover:bg-yellow-200',
            )}
            disabled={actionDisabled}
            onClick={action}
          >
            <span className="flex items-center gap-2">
              {canSkip ? <SkipForward size={15} /> : <Play size={15} />}
              {label}
            </span>
            <kbd className="rounded border border-current px-1 text-[10px] max-sm:hidden">
              {usingPad
                ? phase === 'pitch'
                  ? 'RS'
                  : 'A'
                : pad.active
                  ? 'A'
                  : 'Space'}
            </kbd>
          </Button>
          <div>
            <div className="mb-1.5 text-xs font-medium">Swing mode</div>
            <div
              className="grid grid-cols-2 gap-1"
              role="group"
              aria-label="Swing mode"
            >
              {swingModes.map((mode) => {
                const selected = directional === (mode === 'Directional');
                return (
                  <Button
                    key={mode}
                    disabled={locked}
                    aria-pressed={selected}
                    className="min-h-8 px-1 text-xs"
                    variant={selected ? 'default' : 'outline'}
                    onClick={() => {
                      setSwingMode(mode);
                      remember(swingModeKey, mode);
                    }}
                  >
                    {mode}
                  </Button>
                );
              })}
            </div>
            {directional && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Time your swing. The PCI aims near the ball with a random error.
              </p>
            )}
          </div>
          <div>
            <div className="mb-1.5 text-xs font-medium">Hitting difficulty</div>
            <div
              className="grid grid-cols-3 gap-1"
              role="group"
              aria-label="Hitting difficulty"
            >
              {difficulties.map((level) => (
                <Button
                  key={level}
                  disabled={locked}
                  aria-pressed={shownLevel === level}
                  className="min-h-8 px-1 text-xs"
                  variant={shownLevel === level ? 'default' : 'outline'}
                  onClick={() => selectDifficulty(level)}
                >
                  {level}
                </Button>
              ))}
            </div>
            <p
              aria-live="polite"
              className="mt-1.5 text-xs text-slate-500 dark:text-slate-400"
            >
              {factor === 1
                ? 'Standard barrel and timing'
                : `${factor}× barrel width · ${factor}× time in zone`}
            </p>
          </div>
          <div className="space-y-1.5 text-xs">
            <label className="flex items-center justify-between gap-1 font-medium">
              Pitch type
              <select
                className="min-w-0 rounded-md border border-slate-300 bg-transparent px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900"
                value={family}
                disabled={locked}
                onChange={(e) => {
                  setFamily(e.target.value);
                  e.target.blur();
                }}
              >
                <option value="">Auto mix</option>
                {pitcher.pitches.map(({ kind }, i) => (
                  <option key={kind} value={i}>
                    {kind}
                  </option>
                ))}
              </select>
            </label>
            {family !== '' && !pitcher.pitches[+family].native && (
              <div className="text-slate-500 dark:text-slate-400">
                Using the league average for this pitch.
              </div>
            )}
            {pad.name ? (
              <label
                className="flex items-center gap-2 font-semibold"
                title={pad.name}
              >
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={pad.enabled}
                  onChange={(e) => pad.enable(e.target.checked)}
                  className="accent-emerald-500"
                />{' '}
                Use controller{' '}
                <span className="ml-auto text-emerald-600 dark:text-emerald-300">
                  Connected
                </span>
              </label>
            ) : (
              <div className="text-slate-500 dark:text-slate-400">
                {usingPad
                  ? 'Controller disconnected'
                  : 'Press a controller button to connect.'}
              </div>
            )}
          </div>
          <div>
            <div className="mb-1.5 text-xs font-medium">Camera</div>
            {cameraPicker}
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-xs font-medium">
              Pitch speed{' '}
              <span className="text-slate-500 dark:text-slate-400">
                {usingPad ? 'Analog swing' : 'Swing 1×'}
              </span>
            </div>
            <div className="flex gap-1" role="group" aria-label="Pitch speed">
              {[0.2, 0.3, 0.5, 0.75, 1].map((n) => (
                <Button
                  key={n}
                  disabled={locked}
                  aria-pressed={speed === n}
                  className="min-h-8 flex-1 px-1 text-xs"
                  variant={speed === n ? 'default' : 'outline'}
                  onClick={() => setSpeed(n)}
                >
                  {n}×
                </Button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              className="accent-emerald-500"
              checked={assist}
              disabled={locked}
              onChange={(e) => {
                setAssist(e.target.checked);
                e.target.blur();
              }}
            />{' '}
            Show pitch target
          </label>
          <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
            {turn?.replay
              ? 'Choose Free camera to orbit or pan. Replay camera changes only apply to this replay.'
              : directional
                ? 'Click, tap or press Space on blue to swing. On a controller, press A or Cross to start the pitch and again to swing. The PCI appears when you swing.'
                : usingPad
                  ? 'A or Cross starts a pitch. Aim with the left stick. Pull the right stick back to load. Drive it forward on blue, or hold halfway to check. Blue assumes a full flick. Yellow marks the contact window.'
                  : 'Move, drag or use arrow keys to aim. Click, tap or press Space on blue to start your swing. Yellow shows the contact window. The white line marks the front of the plate.'}
          </p>
          {latest?.pitch?.controlled && (
            <Button
              variant="outline"
              className="sim-inline-playback w-full text-xs"
              disabled={noGL || locked}
              onClick={() => replay()}
            >
              <RotateCcw size={14} />
              Slow replay
            </Button>
          )}
          <Button
            className="sim-inline-playback w-full text-xs"
            variant="outline"
            disabled={noGL || locked}
            onClick={inspectLatest}
          >
            <Crosshair size={14} />
            {inspectLabel}
          </Button>
          {failure && (
            <p role="alert" className="text-sm text-red-500">
              {failure}
            </p>
          )}
        </Card>
        <Feedback
          directional={directional}
          event={
            turn?.sample ? active : inPlay ? turn?.before.events.at(-1) : latest
          }
          sample={turn?.sample}
        />
      </aside>
    </div>
  );
}
