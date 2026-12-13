import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowLeft, ArrowRight, Minus, Plus, RotateCcw, Play, Pause, Repeat2 } from 'lucide-react';
import { createBroadcast, initialOrbit, type Orbit } from './broadcast';
import { clamp } from './motion';
import { motionFor, motionTime } from './pitching';
import type { Game, Team } from './types';
import { Button, Card } from './ui';

export function usePitchOrbit(
  canvas: RefObject<HTMLCanvasElement | null>,
  active: boolean,
  home: Orbit = initialOrbit,
  keyboard = true,
) {
  const [orbit, set] = useState(home);
  const homeOrbit = useRef(home);
  homeOrbit.current = home;
  const zoom = (factor: number) => set((p) => ({ ...p, zoom: clamp(p.zoom * factor, 0.65, 2.6) }));
  const move = (dx: number, dy: number) =>
    set((p) => ({
      ...p,
      azimuth: (p.azimuth + dx) % 360,
      elevation: clamp(p.elevation + dy, -5, 84),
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
      if (e.button !== 0) return;
      el!.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
    }
    function drag(e: PointerEvent) {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const before = pointers.size === 2 ? span() : 0;
      pointers.set(e.pointerId, e);
      if (before > 0) zoom(span() / before);
      else if (pointers.size === 1)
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
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', drag);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('wheel', wheel, { passive: false });
    if (keyboard) el.addEventListener('keydown', keys);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', drag);
      el.removeEventListener('lostpointercapture', end);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('keydown', keys);
    };
  }, [active, canvas, keyboard]);
  return { orbit, set, move, zoom };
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
    <div
      role="group"
      aria-label="Camera controls"
      className="flex items-center rounded-lg bg-slate-950/85 text-white shadow"
    >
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
    renderer.current?.draw(
      1 - teamIndex,
      left,
      false,
      undefined,
      time,
      'Pitcher only',
      motion,
      controls.orbit,
    );
  }, [controls.orbit, time, left, teamIndex, motion, venue, away, home]);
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
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <section
        aria-label="Pitcher only"
        className="overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-white"
      >
        <div className="relative">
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
              <div className="absolute right-2 top-2">
                <OrbitButtons controls={controls} />
              </div>
              <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-slate-950/80 px-2 py-1 font-mono text-xs">
                {Math.round((controls.orbit.azimuth + 360) % 360)}° ·{' '}
                {controls.orbit.zoom.toFixed(1)}×
              </div>
            </>
          )}
        </div>
        <div className="space-y-2 p-3">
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
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={failed}
              onClick={() => {
                if (!playing && (time >= end || time === motionTime(motion.peakFrame, motion)))
                  go(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
              {playing ? 'Pause' : 'Play delivery'}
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
            <span className="ml-auto text-xs tabular-nums text-slate-300">{time.toFixed(3)} s</span>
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
          onClick={() => controls.set((o) => ({ ...o, followHand: !o.followHand }))}
        >
          Follow throwing hand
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
