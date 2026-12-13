import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Crosshair, Play, RotateCcw, SkipForward } from 'lucide-react';
import { createBroadcast, inspectOrbit } from './broadcast';
import { arrival, release, matchup, clamp } from './motion';
import { clipTiming } from './infield';
import { motionFor } from './pitching';
import {
  advancePitch,
  aimAt,
  guide,
  limitAim,
  loadTime,
  swingClock,
  swingInput,
  timing,
  type Target,
} from './hitting';
import { drawHomeRun } from './celebration';
import type { Game, Team, Settings, Play as Event, BatInput, Request } from './types';
import { OrbitButtons, usePitchOrbit } from './PitcherView';
import { Button, Card, cn } from './ui';

interface Turn {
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
  game: Game;
  clubs: Team[];
  venue: Team;
  settings: Settings;
  inputs: BatInput[];
  commit: (game: Game, input: BatInput) => void;
  reset: () => void;
}

function Feedback({ event, sample }: { event?: Event; sample?: boolean }) {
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
          Aim the yellow dot just below the ball to lift it. Watch the white marker and swing in the
          yellow window.
        </p>
      ) : (
        <>
          <div role="status" className="font-bold text-emerald-700 dark:text-emerald-300">
            {event.result}
            {event.running ? ' · ' + event.running : ''}
          </div>
          {p?.controlled && (
            <div className="text-xs">
              {p.aim
                ? timing(p.aim.offset) +
                  (hit
                    ? ' · ' +
                      (Math.abs(hit.barrel - 2.05) < 0.22
                        ? 'Sweet spot'
                        : hit.barrel > 2.05
                          ? 'Off the end'
                          : 'Inside the barrel')
                    : ' · Miss')
                : 'Taken'}
            </div>
          )}
          {hit && (
            <dl className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-slate-700">
              {[
                ['Exit velocity', hit.ev.toFixed(1) + ' mph'],
                ['Launch angle', hit.angle.toFixed(1) + '°'],
                ['Bat speed', hit.bat_mph.toFixed(1) + ' mph'],
                ['Spray', hit.spray.toFixed(1) + '°'],
                ...(p?.flight ? [['Carry', Math.round(p.flight.distance) + ' ft']] : []),
                ['From bat tip', ((2.582 - hit.barrel) * 12).toFixed(1) + ' in'],
              ].map(([k, value]) => (
                <div key={k}>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">{k}</dt>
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

export default function HitterView({ game, clubs, settings, venue, inputs, commit, reset }: Props) {
  const field = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createBroadcast>>(null);
  const [away, home] = clubs;
  const [speed, setSpeed] = useState(0.3);
  const [camera, setCamera] = useState<'Behind plate' | '1st person' | 'Catcher'>('Behind plate');
  const [assist, setAssist] = useState(true);
  const [failure, setFailure] = useState('');
  const [noGL, setNoGL] = useState(false);
  const [turn, setTurn] = useState<Turn>();
  const [phase, phaseSet] = useState<'ready' | 'loading' | 'pitch' | 'swing' | 'finish' | 'replay'>(
    'ready',
  );
  const worker = useRef<Worker | null>(null);
  const receive = useRef<((result: Game) => void) | null>(null);
  const target = useRef<Target>({ x: 0, y: 2.5 });
  const redraw = useRef<() => void>(() => {});
  const tap = useRef<{ x: number; y: number } | null>(null);
  const active = turn?.next.events.at(-1);
  const { side, southpaw, batsLeft, batter, pitcher } = matchup(
    clubs,
    turn?.before ?? game,
    active,
  );
  const motion = motionFor(pitcher.id);
  const latest = game.events.at(-1);
  const locked = phase !== 'ready';
  const canSkip = phase === 'finish' || phase === 'replay';
  const inspecting = turn?.inspection !== undefined;
  const behindPlate = camera === 'Behind plate';
  const hitterLens = camera === '1st person' ? 'eyes' : camera === 'Catcher' ? 'catcher' : 'plate';
  const controls = usePitchOrbit(
    hud,
    inspecting && !noGL && behindPlate,
    inspectOrbit(batsLeft),
    false,
  );

  useLayoutEffect(() => {
    const engine = createBroadcast(field.current!, venue, [away, home]);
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
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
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
    w.onerror = () => fail('Could not load the hitting engine. Reopen the Hitter tab to retry.');
    return () => {
      w.terminate();
      worker.current = null;
      receive.current = null;
    };
  }, []);
  function simulate(input: BatInput, done: (result: Game) => void, example?: Settings) {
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
    const example = { ...settings, seed: (settings.seed + Math.imul(0x9e3779b9, attempt)) >>> 0 };
    phaseSet('loading');
    setFailure('');
    simulate(
      { step: 1 },
      (sample) => {
        const event = sample.events[0],
          pitch = event.pitch;
        if (!pitch || Math.abs(pitch.x) > 0.7 || Math.abs(pitch.z - 2.5) > 0.85) {
          sampleHit(attempt + 1);
          return;
        }
        const match = matchup(clubs, sample, event);
        const input = swingInput(
          1,
          pitch,
          { x: pitch.x, y: pitch.z - 0.055, offset: 0 },
          match.southpaw,
          match.batsLeft,
          motionFor(match.pitcher.id),
        );
        simulate(
          input,
          (next) => {
            if (!next.events[0].pitch?.impact) {
              sampleHit(attempt + 1);
              return;
            }
            controls.set(inspectOrbit(match.batsLeft));
            setTurn({
              before: sample,
              next,
              input,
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
    const input = { step: game.steps + 1 };
    simulate(input, (next) => {
      if (!next.events.at(-1)?.pitch) {
        commit(next, input);
        phaseSet('ready');
        return;
      }
      setTurn({ before: game, next, input, time: 0, pending: false, scored: false, replay: false });
      phaseSet('pitch');
    });
  }
  function swing() {
    const p = turn?.next.events.at(-1)?.pitch;
    if (
      !turn ||
      !p ||
      phase !== 'pitch' ||
      turn.pending ||
      turn.input.swing ||
      turn.scored ||
      turn.time >= arrival(p)
    )
      return;
    const aim = {
      ...target.current,
      rate: speed,
      offset: swingClock(p, turn.time, speed) + loadTime - arrival(p),
    };
    const input = swingInput(turn.input.step, p, aim, southpaw, batsLeft, motion);
    turn.input = input;
    turn.pending = true;
    phaseSet('swing');
    simulate(input, (next) => {
      turn.next = next;
      turn.pending = false;
    });
  }
  function stop() {
    setTurn(undefined);
    phaseSet('ready');
  }
  function replay(inspect = false) {
    if (locked || !latest?.pitch || noGL) return;
    if (inspect) {
      controls.set(inspectOrbit(matchup(clubs, game, latest).batsLeft));
      hud.current?.focus({ preventScroll: true });
    }
    setTurn({
      before: game,
      next: game,
      input: { step: game.steps },
      inspection: inspect ? 0 : undefined,
      time: Math.max(
        0,
        Math.min(release - 0.15, arrival(latest.pitch) + (latest.pitch.aim?.offset ?? 0) - 0.16),
      ),
      pending: false,
      scored: true,
      replay: true,
    });
    phaseSet('replay');
  }
  function move(pos: Target) {
    if (turn && (turn.scored || turn.input.swing)) return;
    target.current = pos;
    redraw.current();
  }
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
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
        if (e.code === 'Enter' && e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (e.repeat) return;
        if (!locked) start();
        else if (canSkip) stop();
        else swing();
        return;
      }
      if (turn?.inspection !== undefined && behindPlate) {
        if (e.code === 'Home') {
          e.preventDefault();
          controls.set(inspectOrbit(batsLeft));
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
        if (e.target instanceof HTMLElement && e.target.getAttribute('role') === 'tab') return;
        e.preventDefault();
        if (turn?.inspection !== undefined) {
          if (!behindPlate) return;
          const fine = e.shiftKey;
          controls.move(dx * (fine ? 4 : 10), dy * (fine ? 2 : 6));
          return;
        }
        const step = e.shiftKey ? 0.04 : 0.11;
        move(limitAim(target.current.x + dx * step, target.current.y + dy * step));
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  useLayoutEffect(() => {
    const engine = renderer.current,
      c = hud.current?.getContext('2d');
    if (!engine || !c) return;
    let id = 0,
      stamp = 0;
    const inspect = turn?.inspection !== undefined;
    function draw(now: number) {
      // Do not skip the entire contact window on a slow device or while the
      // tab is suspended. Input is measured against the last displayed frame.
      const dt = stamp ? clamp((now - stamp) / 1000, 0, 0.05) : 0;
      stamp = now;
      const event = turn?.next.events.at(-1);
      const p = event?.pitch ?? null;
      if (turn && p) {
        const plate = arrival(p),
          impact = plate + (p.impact?.time ?? 0);
        if (inspect) turn.time = impact + turn.inspection! / 1000;
        else if (turn.replay) {
          const rate = turn.time < release - 0.06 || turn.time > plate + 0.16 ? 1 : 0.14;
          const next = turn.time + dt * rate;
          turn.time = p.impact && turn.time < impact && next >= impact ? impact : next;
        } else if (!turn.pending) turn.time = advancePitch(p, turn.time, dt, speed);
        if (!turn.scored && turn.time >= impact) {
          turn.scored = true;
          commit(turn.next, turn.input);
          phaseSet('finish');
        }
        if (turn.time >= clipTiming(event!).end) {
          stop();
          return;
        }
      }
      const t = turn?.time ?? 0;
      engine!.draw(
        side,
        southpaw,
        batsLeft,
        event,
        t,
        'Broadcast',
        motion,
        inspect ? controls.orbit : undefined,
        (turn?.before ?? game).bases,
        inspect ? 'inspect' : turn?.replay ? 'replay' : true,
        speed,
        hitterLens,
      );
      if (inspect) c!.clearRect(0, 0, 1440, 810);
      else
        guide(
          c!,
          p?.aim ?? target.current,
          batsLeft,
          p,
          t,
          assist,
          turn?.replay ? 1 : speed,
          !turn?.replay,
        );
      if (!inspect && p?.flight?.homer && t > arrival(p))
        drawHomeRun(c!, p, t, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (turn && !inspect) id = requestAnimationFrame(draw);
    }
    redraw.current = () => {
      if (!turn) guide(c, target.current, batsLeft, null, 0, assist);
    };
    draw(performance.now());
    return () => {
      cancelAnimationFrame(id);
      redraw.current = () => {};
    };
  }, [turn, game, side, southpaw, batsLeft, away, home, venue, motion, speed, assist, commit, controls.orbit, hitterLens]);

  const label =
    phase === 'loading'
      ? 'Getting ready…'
      : phase === 'swing'
        ? 'Swinging…'
        : phase === 'pitch'
          ? 'Swing'
          : canSkip
            ? turn?.replay
              ? 'End replay'
              : 'Skip play'
            : game.done
              ? 'New game'
              : game.steps
                ? 'Next pitch'
                : 'Start pitch';
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section
        className="min-w-0 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-white"
        aria-label="Hitter view"
      >
        <div className="relative">
          <canvas
            ref={field}
            className="block aspect-video w-full"
            aria-label={
              camera === '1st person'
                ? "View from the batter's eyes"
                : camera === 'Catcher'
                  ? 'View from the catcher'
                  : 'View from behind home plate'
            }
          />
          <canvas
            ref={hud}
            width={1440}
            height={810}
            aria-label={
              inspecting && behindPlate
                ? 'Swing inspection. Drag or use arrow keys to rotate. Scroll, pinch, or press plus and minus to zoom. Home resets the camera.'
                : inspecting && camera === 'Catcher'
                  ? 'Swing inspection from the catcher. Drag the timeline to move through contact.'
                  : inspecting
                    ? "Swing inspection from the batter's eyes. Drag the timeline to move through contact."
                    : 'Bat aim. Move to aim, click to swing. Keyboard arrows to aim and Space to swing.'
            }
            tabIndex={0}
            className={cn(
              'absolute inset-0 size-full touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-yellow-300',
              inspecting && behindPlate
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
              if (e.pointerType === 'mouse') swing();
              else tap.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              if (
                tap.current &&
                Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) < 9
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
          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between text-[10px] font-bold sm:inset-x-3 sm:top-3 sm:text-xs">
            <div className="flex items-center gap-2 rounded-md bg-slate-950/85 px-2.5 py-1.5">
              {clubs.map((club, i) => (
                <span key={club.id}>
                  {club.code} {game.sides[i].score}
                </span>
              ))}
              <span className="text-emerald-300">
                {game.done ? 'Final' : (game.side ? '▼ ' : '▲ ') + game.inning}
              </span>
            </div>
            {!game.done && (
              <div className="flex items-center gap-3 rounded-md bg-slate-950/85 px-2.5 py-1.5">
                <span>
                  {game.balls}–{game.strikes} · {game.outs} out{game.outs === 1 ? '' : 's'}
                </span>
                <span className="relative h-4 w-6" aria-label="Bases">
                  {game.bases.map((b, i) => (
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
          {inspecting && behindPlate && (
            <div className="absolute right-2 top-14 z-10 flex flex-col items-end gap-1 sm:right-3">
              <OrbitButtons controls={controls} home={inspectOrbit(batsLeft)} />
              <span className="pointer-events-none rounded-md bg-slate-950/85 px-2 py-1 font-mono text-[10px]">
                {Math.round((controls.orbit.azimuth + 360) % 360)}° · {controls.orbit.zoom.toFixed(1)}×
              </span>
            </div>
          )}
          {turn?.inspection !== undefined && (
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-slate-950/85 px-3 py-1.5 text-xs font-bold text-yellow-300">
              {turn.inspection === 0
                ? active?.pitch?.impact
                  ? 'Contact'
                  : 'Plate crossing'
                : (turn.inspection > 0 ? '+' : '') + turn.inspection + ' ms'}
            </span>
          )}
          {canSkip && (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-slate-950/85 px-3 py-1.5 text-xs font-bold">
              {turn?.sample ? 'Demo · ' : turn?.replay ? 'Replay · ' : ''}
              {active?.result}
              {active?.pitch?.impact ? ' · ' + Math.round(active.pitch.impact.ev) + ' mph' : ''}
            </div>
          )}
        </div>
        {turn?.inspection !== undefined && (
          <div className="flex items-center gap-2 bg-slate-950 px-3 py-2">
            <button
              className="p-2 text-xs font-bold"
              onClick={() => setTurn({ ...turn, inspection: 0 })}
            >
              {active?.pitch?.impact ? 'Contact' : 'Plate'}
            </button>
            <input
              aria-label="Milliseconds from impact or plate crossing"
              type="range"
              className="w-full accent-yellow-300"
              min={-20}
              max={16}
              step={1}
              value={turn.inspection}
              onChange={(e) => setTurn({ ...turn, inspection: e.target.valueAsNumber })}
            />
            <button className="p-2 text-xs font-bold" onClick={stop}>
              Close
            </button>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-slate-700 px-3 py-3 text-sm font-semibold">
          <div>
            <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Pitching · {southpaw ? 'LHP' : 'RHP'}
            </div>
            {pitcher.name}
          </div>
          <div className="text-right">
            <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-emerald-300">
              You bat · {clubs[side].code} · {batsLeft ? 'LHB' : 'RHB'}
            </div>
            {batter.name}
          </div>
        </div>
      </section>
      <aside className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Card className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Crosshair size={16} /> Hitter controls
          </div>
          <Button
            className={cn(
              'w-full justify-between px-4',
              phase === 'pitch' &&
                'bg-yellow-300 text-slate-950 hover:bg-yellow-200 dark:bg-yellow-300 dark:hover:bg-yellow-200',
            )}
            disabled={noGL || phase === 'loading' || phase === 'swing'}
            onClick={() => {
              if (canSkip) stop();
              else if (phase === 'pitch') swing();
              else if (game.done) reset();
              else start();
            }}
          >
            <span className="flex items-center gap-2">
              {canSkip ? <SkipForward size={15} /> : <Play size={15} />}
              {label}
            </span>
            <kbd className="rounded border border-current px-1 text-[10px] max-sm:hidden">
              Space
            </kbd>
          </Button>
          <div>
            <div className="mb-1.5 text-xs font-medium">Camera</div>
            <div className="flex gap-1" role="group" aria-label="Camera">
              {(['Behind plate', '1st person', 'Catcher'] as const).map((name) => (
                <Button
                  key={name}
                  aria-pressed={camera === name}
                  className="min-h-8 flex-1 px-1 text-xs"
                  variant={camera === name ? 'default' : 'outline'}
                  onClick={() => setCamera(name)}
                >
                  {name}
                </Button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-xs font-medium">
              Pitch speed <span className="text-slate-500 dark:text-slate-400">Swing 1×</span>
            </div>
            <div className="flex gap-1" role="group" aria-label="Pitch speed">
              {[0.2, 0.3, 0.5, 1].map((n) => (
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
            {turn?.inspection !== undefined
              ? camera === '1st person'
                ? "Looking through the batter's eyes. Drag the timeline to move one millisecond at a time. The score stays unchanged."
                : camera === 'Catcher'
                  ? 'Looking from the catcher. Drag the timeline to move one millisecond at a time. The score stays unchanged.'
                  : 'Drag to rotate around the swing. Scroll, pinch, or use the camera buttons to zoom. Arrow keys rotate, and Shift takes smaller steps. Home resets the view. Drag the timeline to move one millisecond at a time. The score stays unchanged.'
              : 'Move, drag or use arrow keys to aim. Click, tap or press Space to swing when the white dot reaches yellow. Let the pitch pass to take it.'}
          </p>
          {latest?.pitch?.controlled && (
            <Button
              variant="outline"
              className="w-full text-xs"
              disabled={noGL || locked}
              onClick={() => replay()}
            >
              <RotateCcw size={14} />
              Slow replay
            </Button>
          )}
          <Button
            className="w-full text-xs"
            variant="outline"
            disabled={noGL || locked}
            onClick={() => (latest?.pitch?.aim ? replay(true) : sampleHit())}
          >
            <Crosshair size={14} />
            {latest?.pitch?.aim ? 'Inspect swing' : 'Inspect sample hit'}
          </Button>
          {failure && (
            <p role="alert" className="text-sm text-red-500">
              {failure}
            </p>
          )}
        </Card>
        <Feedback event={turn?.sample ? active : latest} sample={turn?.sample} />
      </aside>
    </div>
  );
}
