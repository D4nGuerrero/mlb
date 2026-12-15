import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocalStorageState } from '../../hooks/useStorageState';
import {
  ArrowLeft,
  ArrowRight,
  Minus,
  Plus,
  RotateCcw,
  Play,
  Pause,
  Repeat2,
  StepBack,
  StepForward,
  Crosshair,
} from 'lucide-react';
import { createBroadcast, initialOrbit, type Orbit } from './broadcast';
import { clamp, release } from './motion';
import { motionFor, motionTime } from './pitching';
import type { Game, Team } from './types';
import { MobileTools, RailButton, RailControls } from './display';
import { Button, Card } from './ui';

export function usePitchOrbit(
  canvas: RefObject<HTMLCanvasElement | null>,
  active: boolean,
  home: Orbit = initialOrbit,
  keyboard = true,
  focus?: () => Orbit['center'],
) {
  const [pose, set] = useState(home);
  const [travel, setTravel] = useLocalStorageState('free-camera-travel', 1);
  const [lift, setLift] = useLocalStorageState('free-camera-lift', 1);
  const [marker, setMarker] = useLocalStorageState('free-camera-marker', true);
  const orbit = useMemo(() => ({ ...pose, marker }), [pose, marker]);
  const rates = useRef({ travel, lift });
  rates.current = { travel, lift };
  const homeOrbit = useRef(home);
  homeOrbit.current = home;
  const getFocus = useRef(focus);
  getFocus.current = focus;
  function pan(dx: number, dy: number, forward: number) {
    dx *= rates.current.travel;
    forward *= rates.current.travel;
    dy *= rates.current.lift;
    const point = getFocus.current?.();
    set((p) => {
      const [x, y, z] = p.center ?? point ?? [0, 2.5, 0];
      const a = (p.azimuth * Math.PI) / 180;
      return {
        ...p,
        followBall: false,
        center: [
          clamp(x + dx * Math.cos(a) - forward * Math.sin(a), -380, 380),
          clamp(y + dy, -3, 350),
          clamp(z - dx * Math.sin(a) - forward * Math.cos(a), -500, 85),
        ],
      };
    });
  }
  function follow() {
    const point = getFocus.current?.();
    set((p) => ({ ...p, center: p.followBall ? point : undefined, followBall: !p.followBall }));
  }
  const zoom = (factor: number) => set((p) => ({ ...p, zoom: clamp(p.zoom * factor, 0.1, 10) }));
  const move = (dx: number, dy: number) =>
    set((p) => ({
      ...p,
      azimuth: (p.azimuth + (p.seat || p.firstPerson ? -dx : dx)) % 360,
      elevation: clamp(
        p.elevation + dy,
        p.seat || p.firstPerson ? -63 : p.distance ? -85 : -5,
        p.seat || p.firstPerson ? 54 : 84,
      ),
    }));
  useEffect(() => {
    const el = canvas.current;
    if (!el || !active) return;
    const pointers = new Map<number, PointerEvent>();
    const span = () => {
      const [a, b] = pointers.values();
      return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    };
    function down(e: PointerEvent) {
      if (e.button !== 0 && !(homeOrbit.current.free && e.button === 2)) return;
      el!.focus({ preventScroll: true });
      el!.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
    }
    function drag(e: PointerEvent) {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const before = pointers.size === 2 ? span() : 0;
      pointers.set(e.pointerId, e);
      if (before > 0) {
        zoom(span() / before);
        // Each finger accounts for half the change in the gesture center.
        if (homeOrbit.current.free) {
          const scale = 2.5 / el!.clientHeight;
          pan((prev.clientX - e.clientX) * scale, 0, (e.clientY - prev.clientY) * scale);
        }
      } else if (homeOrbit.current.free && (e.buttons === 2 || e.shiftKey)) {
        const scale = 5 / el!.clientHeight;
        pan((prev.clientX - e.clientX) * scale, 0, (e.clientY - prev.clientY) * scale);
      } else if (pointers.size === 1)
        move(
          ((prev.clientX - e.clientX) * 270) / el!.clientWidth,
          ((e.clientY - prev.clientY) * 125) / el!.clientHeight,
        );
    }
    function end(e: PointerEvent) {
      pointers.delete(e.pointerId);
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * (e.deltaMode === 0 ? 0.0015 : 0.03)));
    }
    function keys(e: KeyboardEvent) {
      switch (e.key) {
        case 'ArrowLeft':
          move(-10, 0);
          break;
        case 'ArrowRight':
          move(10, 0);
          break;
        case 'ArrowUp':
          move(0, 6);
          break;
        case 'ArrowDown':
          move(0, -6);
          break;
        case '=':
        case '+':
          zoom(1.16);
          break;
        case '-':
          zoom(1 / 1.16);
          break;
        case 'Home':
          set(homeOrbit.current);
          break;
        default:
          return;
      }
      e.preventDefault();
    }
    const pressed = new Set<string>();
    let id = 0,
      last = 0;
    function walk(now: number) {
      const dt = clamp((now - last) / 1000, 0, 0.06);
      last = now;
      const axis = (a: string, b: string) => Number(pressed.has(a)) - Number(pressed.has(b));
      const speed = (pressed.has('ShiftLeft') || pressed.has('ShiftRight') ? 90 : 11) * dt;
      const x = axis('KeyD', 'KeyA'),
        y = axis('KeyE', 'KeyQ'),
        z = axis('KeyW', 'KeyS');
      if (x || y || z) pan(x * speed, y * speed, z * speed);
      id = pressed.size ? requestAnimationFrame(walk) : 0;
    }
    function keyDown(e: KeyboardEvent) {
      if (
        !homeOrbit.current.free ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLInputElement && e.target.type !== 'range')
      )
        return;
      if (e.code === 'KeyF' && !e.repeat) {
        follow();
        return;
      }
      if (!/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(e.code)) return;
      pressed.add(e.code);
      if (!id) {
        last = performance.now();
        id = requestAnimationFrame(walk);
      }
    }
    function keyUp(e: KeyboardEvent) {
      pressed.delete(e.code);
    }
    function blur() {
      pressed.clear();
    }
    function context(e: MouseEvent) {
      if (homeOrbit.current.free) e.preventDefault();
    }
    el.addEventListener('contextmenu', context);
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', blur);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', drag);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('wheel', wheel, { passive: false });
    if (keyboard) el.addEventListener('keydown', keys);
    return () => {
      cancelAnimationFrame(id);
      el.removeEventListener('contextmenu', context);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', blur);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', drag);
      el.removeEventListener('lostpointercapture', end);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('keydown', keys);
    };
  }, [active, canvas, keyboard]);
  return { orbit, set, move, zoom, follow, travel, setTravel, lift, setLift, setMarker, pan };
}

export function OrbitButtons({
  controls,
  home = initialOrbit,
}: {
  controls: ReturnType<typeof usePitchOrbit>;
  home?: Orbit;
}) {
  const { move, zoom, set } = controls;
  return (
    <div className="space-y-1">
      <div
        role="group"
        aria-label="Camera controls"
        className="flex items-center rounded-lg bg-slate-950/85 text-white shadow"
      >
        {home.free && (
          <button
            className="rounded-lg px-2 py-2 text-[11px] font-bold aria-pressed:bg-teal-600"
            aria-pressed={!!controls.orbit.followBall}
            onClick={controls.follow}
            title="Follow ball (F)"
          >
            Follow ball
          </button>
        )}
        {(
          [
            ['Rotate left', ArrowLeft, () => move(-15, 0)],
            ['Rotate right', ArrowRight, () => move(15, 0)],
            ['Zoom out', Minus, () => zoom(1 / 1.18)],
            ['Zoom in', Plus, () => zoom(1.18)],
            ['Reset camera', RotateCcw, () => set(home)],
          ] as const
        ).map(([label, Icon, action]) => (
          <button
            key={label}
            className="rounded-lg p-2 hover:bg-slate-700 focus-visible:ring-2"
            aria-label={label}
            title={label}
            onClick={action}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      {home.free && (
        <div className="flex flex-wrap items-center justify-center gap-1 rounded-lg bg-slate-950/90 px-1 py-1 text-[11px] text-white">
          {(['Move', 'Height'] as const).map((label) => (
            <label key={label} className="flex items-center gap-1">
              {label}
              <select
                aria-label={label + ' speed'}
                className="rounded bg-slate-800 py-1.5"
                value={label === 'Move' ? controls.travel : controls.lift}
                onChange={(e) =>
                  (label === 'Move' ? controls.setTravel : controls.setLift)(Number(e.target.value))
                }
              >
                {[0.5, 1, 2, 4, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}×
                  </option>
                ))}
              </select>
            </label>
          ))}
          {[-1, 1].map((d) => (
            <button
              key={d}
              aria-label={d > 0 ? 'Raise camera' : 'Lower camera'}
              className="size-7 rounded bg-slate-800 text-sm"
              onClick={() => controls.pan(0, d * 2, 0)}
            >
              {d > 0 ? '↑' : '↓'}
            </button>
          ))}
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              aria-label="Ground circle"
              checked={controls.orbit.marker}
              onChange={(e) => controls.setMarker(e.target.checked)}
            />{' '}
            Circle
          </label>
        </div>
      )}
    </div>
  );
}

const phases = [
  ['Set', 0],
  ['Leg lift', 112],
  ['Hand break', 186],
  ['Stride', 270],
  ['Arm up', 314],
  ['Foot plant', 332],
  ['Layback', 364],
  ['Release', 375],
  ['Follow-through', 400],
  ['Kick', 440],
] as const;
export default function PitcherView({
  game,
  clubs,
  venue,
}: {
  game: Game;
  clubs: Team[];
  venue: Team;
}) {
  const [selection, select] = useState('');
  const [teamIndex, index] = selection
    ? selection.split('/').map(Number)
    : [1 - game.side, game.sides[1 - game.side].pitcher];
  const club = clubs[teamIndex],
    arm = club.arms[index],
    left = arm.hand === 'L';
  const motion = motionFor(arm.id);
  const [family, setFamily] = useState(0);
  const offering = arm.pitches[family];
  const canvas = useRef<HTMLCanvasElement>(null);
  const [away, home] = clubs;
  const renderer = useRef<ReturnType<typeof createBroadcast>>(null);
  const [failed, setFailed] = useState(false);
  const controls = usePitchOrbit(canvas, !failed);
  const [time, seek] = useState(motionTime(motion.peakFrame, motion));
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [speed, setSpeed] = useState(0.5);
  const end = 2.38;
  const now = useRef(time);
  function go(t: number) {
    now.current = t;
    seek(t);
  }
  function freeze(t: number) {
    setPlaying(false);
    go(t);
  }
  function toggleDelivery() {
    if (!playing && (time >= end || time === motionTime(motion.peakFrame, motion))) go(0);
    setPlaying(!playing);
  }
  useLayoutEffect(() => {
    const engine = createBroadcast(canvas.current!, venue, [away, home]);
    renderer.current = engine;
    setFailed(!engine);
    return () => {
      engine?.dispose();
      renderer.current = null;
    };
  }, [venue, away, home]);
  useLayoutEffect(() => {
    renderer.current?.draw(1 - teamIndex, left, false, undefined, time, 'Pitcher only', motion, {
      ...controls.orbit,
      pitcherName: arm.name,
      preview: { ...offering, x: 0, z: 2.5, call: 'Called strike', flight: null },
    });
  }, [controls.orbit, offering, time, left, teamIndex, motion, venue, away, home]);
  useEffect(() => {
    if (!playing) return;
    let start = performance.now(),
      id = 0;
    function tick(stamp: number) {
      const t = now.current + (Math.max(0, stamp - start) * speed) / 1000;
      start = stamp;
      if (t >= end && !loop) {
        freeze(end);
        return;
      }
      go(t % end);
      id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, speed, loop]);
  const preset = (azimuth: number, elevation = 9) =>
    controls.set((o: Orbit) => ({ ...o, azimuth, elevation }));
  const active =
    phases.filter(([, frame]) => motionTime(frame, motion) <= time + 0.0001).at(-1)?.[0] ?? 'Set';
  return (
    <div className="sim-layout grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section
        aria-label="Pitcher only"
        className="sim-player sim-pitcher min-w-0 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-white"
      >
        {!failed && (
          <RailControls>
            <RailButton
              label={playing ? 'Pause' : 'Play delivery'}
              icon={playing ? Pause : Play}
              onClick={toggleDelivery}
              primary
            />
            <RailButton
              label="Restart delivery"
              icon={RotateCcw}
              onClick={() => {
                go(0);
                setPlaying(true);
              }}
            />
            <RailButton
              label="Back 1 ms"
              icon={StepBack}
              disabled={time <= 0}
              onClick={() => freeze(Math.max(0, now.current - 0.001))}
            />
            <RailButton label="Jump to release" icon={Crosshair} onClick={() => freeze(release)} />
            <RailButton
              label="Forward 1 ms"
              icon={StepForward}
              disabled={time >= end}
              onClick={() => freeze(Math.min(end, now.current + 0.001))}
            />
          </RailControls>
        )}
        <div className="sim-viewport relative">
          <canvas
            ref={canvas}
            className="block aspect-video w-full touch-none cursor-grab active:cursor-grabbing"
            tabIndex={0}
            aria-label="Pitcher only. Drag or use arrow keys to rotate. Use the wheel or plus and minus to zoom."
          />
          {failed ? (
            <p className="absolute inset-0 grid place-items-center p-4">
              Pitcher rotation requires WebGL 2.
            </p>
          ) : (
            <>
              <div className="absolute left-2 top-2 rounded-lg bg-slate-950/85 px-3 py-1.5 text-xs font-bold">
                {active}
              </div>
              <div className="sim-desktop absolute right-2 top-2">
                <OrbitButtons controls={controls} />
              </div>
              <div className="sim-desktop pointer-events-none absolute bottom-2 left-2 rounded-md bg-slate-950/80 px-2 py-1 font-mono text-xs">
                {Math.round((controls.orbit.azimuth + 360) % 360)}° ·{' '}
                {controls.orbit.zoom.toFixed(1)}×
              </div>
            </>
          )}
        </div>
        <div className="sim-pitcher-controls space-y-2 p-3">
          <input
            type="range"
            className="block w-full cursor-pointer accent-emerald-400"
            aria-label="Delivery time"
            min={0}
            max={end}
            value={time}
            step={0.001}
            onChange={(e) => freeze(e.target.valueAsNumber)}
          />
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            <Button
              className="sim-inline-playback"
              disabled={failed}
              aria-label={playing ? 'Pause' : 'Play delivery'}
              onClick={toggleDelivery}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              <span className="sim-delivery-label">{playing ? 'Pause' : 'Play delivery'}</span>
            </Button>
            <button
              title="Repeat delivery"
              aria-label="Repeat delivery"
              aria-pressed={loop}
              onClick={() => setLoop(!loop)}
              className="rounded-lg p-2 aria-pressed:bg-slate-700 aria-pressed:text-emerald-300"
            >
              <Repeat2 size={18} />
            </button>
            <select
              aria-label="Playback speed"
              value={speed}
              className="rounded-lg border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm"
              onChange={(e) => setSpeed(+e.target.value)}
            >
              {[0.125, 0.25, 0.5, 1].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
            <span className="sim-desktop ml-auto text-xs tabular-nums text-slate-300">
              {time.toFixed(3)} s
            </span>
            <MobileTools label="Pitcher camera options">
              <OrbitButtons controls={controls} />
              <p className="mt-1 text-center">
                {time.toFixed(3)} s · {Math.round((controls.orbit.azimuth + 360) % 360)}° ·{' '}
                {controls.orbit.zoom.toFixed(1)}×
              </p>
            </MobileTools>
          </div>
        </div>
      </section>
      <Card className="space-y-4">
        <label className="block text-xs font-semibold">
          Pitcher
          <select
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            value={teamIndex + '/' + index}
            onChange={(e) => select(e.target.value)}
          >
            {clubs.map((team, i) => (
              <optgroup label={team.name} key={team.id}>
                {team.arms.map((person, j) => (
                  <option key={person.id} value={i + '/' + j}>
                    {person.name} · {person.hand}HP
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold">
          Pitch type
          <select
            aria-label="Pitch type"
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            value={family}
            onChange={(e) => setFamily(+e.target.value)}
          >
            {arm.pitches.map((p, i) => (
              <option key={p.kind} value={i}>
                {p.kind} · {Math.round(p.mph)} mph
              </option>
            ))}
          </select>
          <span className="mt-1 block font-normal text-slate-500 dark:text-slate-400">
            {Math.round(offering.spin)} rpm ·{' '}
            {offering.native ? 'Pitcher average' : 'League average'}
          </span>
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['Front', 0, 9],
              ['Side', left ? 90 : -90, 9],
              ['Back', 180, 9],
              ['Overhead', 0, 81],
            ] as const
          ).map(([label, a, e]) => (
            <Button
              key={label}
              variant="outline"
              className="min-h-8 text-xs"
              onClick={() => preset(a, e)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Button
          className="w-full min-h-8 text-xs"
          variant={controls.orbit.followHand ? 'default' : 'outline'}
          aria-pressed={controls.orbit.followHand}
          disabled={failed}
          onClick={() =>
            controls.set((o) => ({ ...o, followBall: false, followHand: !o.followHand }))
          }
        >
          Follow throwing hand
        </Button>
        <Button
          className="w-full min-h-8 text-xs"
          variant={controls.orbit.followBall ? 'default' : 'outline'}
          aria-pressed={!!controls.orbit.followBall}
          disabled={failed}
          onClick={() =>
            controls.set((o) => ({ ...o, followHand: false, followBall: !o.followBall }))
          }
        >
          Follow ball to plate
        </Button>
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
          Drag to rotate. Scroll or pinch to zoom. Pitcher selection only affects this view.
        </p>
        <div>
          <h3 className="mb-2 text-xs font-semibold">Jump to a phase</h3>
          <div className="grid grid-cols-2 gap-1.5">
            {phases.map(([name, f]) => (
              <Button
                variant={active === name ? 'default' : 'outline'}
                key={name}
                className="min-h-8 px-1 text-xs"
                onClick={() => freeze(motionTime(f, motion))}
              >
                {name}
              </Button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
