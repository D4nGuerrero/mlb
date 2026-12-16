import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { orbitFromFrame, type Orbit } from './broadcast';
import { useLocalStorageState } from '../../hooks/useStorageState';
import type { usePitchOrbit } from './PitcherView';

type Frame = Parameters<typeof orbitFromFrame>[0];
type Controls = ReturnType<typeof usePitchOrbit>;
type Preset = { name: string; pose: Orbit };
export type CameraPlayer = { key: string; label: string };

export function fromView(frame: Frame, walk: boolean, target?: string): Orbit {
  if (target === 'ball') {
    const aim = frame.ball ?? frame.aim;
    const pose = orbitFromFrame(frame, aim);
    return { ...pose, target, distance: Math.max(1, pose.distance!) };
  }
  const pose = orbitFromFrame(frame);
  return walk ? { ...pose, center: frame.eye, walk, target, distance: 6 } : pose;
}

// Ease manual input only. Changing camera or tracking mode must cut immediately.
export function useCameraMotion(goal: Orbit, seconds: number) {
  const current = useRef(goal);
  const [shown, show] = useState(goal);
  useLayoutEffect(() => {
    const start = current.current;
    if (!seconds || !goal.free || !start.free || goal.walk !== start.walk ||
        goal.target !== start.target || goal.anchor !== start.anchor ||
        goal.sideView !== start.sideView || goal.distance !== start.distance) {
      current.current = goal;
      show(goal);
      return;
    }
    let id = 0;
    const begin = performance.now();
    function tick(now: number) {
      const t = Math.min(1, Math.max(0, (now - begin) / (seconds * 1000)));
      const k = 1 - (1 - t) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * k;
      const a = start.center ?? start.anchor;
      const b = goal.center ?? goal.anchor;
      const delta = (goal.azimuth - start.azimuth + 900) % 360 - 180;
      const next: Orbit = t === 1 ? goal : {
        ...goal, azimuth: start.azimuth + delta * k,
        elevation: mix(start.elevation, goal.elevation),
        zoom: mix(start.zoom, goal.zoom),
        roll: mix(start.roll ?? 0, goal.roll ?? 0),
        fov: mix(start.fov ?? 35, goal.fov ?? 35),
        center: a && b ? [mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2])] : goal.center,
      };
      current.current = next;
      show(next);
      if (t < 1) id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [goal, seconds]);
  return seconds && goal.free ? shown : goal;
}

function Field({ label, value, apply }: { label: string; value: number; apply: (v: number) => void }) {
  const [draft, edit] = useState<string | null>(null);
  return <label className="min-w-0 text-slate-300">{label}
    <input type="number" step="any" className="block w-full rounded bg-slate-800 px-1 py-1 text-white tabular-nums"
      value={draft ?? Number(value.toFixed(2))}
      onChange={e => edit(e.target.value)}
      onBlur={e => {
        if (draft !== null && Number.isFinite(e.target.valueAsNumber)) apply(e.target.valueAsNumber);
        edit(null);
      }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') edit(null);
      }} />
  </label>;
}

export function CameraInspector({ c, lens, setLens, players }: {
  c: Controls; lens: number; setLens: (fov: number) => void; players: CameraPlayer[];
}) {
  const [open, expand] = useState(false);
  const [frame, refresh] = useState<Frame>();
  const [name, rename] = useState('');
  const [saved, save] = useLocalStorageState('free-camera-presets-v1', [] as Preset[]);
  const presets: Preset[] = Array.isArray(saved) ? saved : [];
  const read = c.readFrame;
  useEffect(() => {
    const update = () => refresh(read.current?.());
    update();
    const timer = window.setInterval(update, 125);
    return () => clearInterval(timer);
  }, [read]);
  if (!frame) return null;
  const p = c.orbit;
  const angles = orbitFromFrame(frame);
  const eye = frame.eye;
  const mode = (walk: boolean) => {
    if (!walk && p.target === 'ball') return;
    c.set(fromView(read.current?.() ?? frame, walk));
  };
  function coordinate(index: number, value: number) {
    const view = read.current?.() ?? frame!;
    const delta = Math.max(-999, Math.min(999, value)) - view.eye[index];
    view.eye[index] += delta;
    view.aim[index] += delta;
    c.set(fromView(view, !!p.walk, p.target));
  }
  const button = 'rounded bg-slate-800 px-2 py-1 hover:bg-slate-700 aria-pressed:bg-teal-700';
  const mm = 12 / Math.tan(lens * Math.PI / 360);
  return <>
    <div className="flex basis-full justify-between px-1 tabular-nums text-slate-300">
      <span>Height {eye[1].toFixed(1)} ft</span><span>To plate {Math.hypot(...eye).toFixed(1)} ft</span>
    </div>
    <button className={button + ' flex-1'} aria-pressed={!p.walk} onClick={() => mode(false)}>Orbit</button>
    <button className={button + ' flex-1'} aria-pressed={!!p.walk} onClick={() => mode(true)}>First person</button>
    <button className="basis-full rounded bg-white/10 py-1.5 font-semibold" aria-expanded={open}
      onClick={() => expand(!open)}>Camera inspector {open ? '−' : '+'} · {mm.toFixed(1)} mm</button>
    {open && <div className="grid w-full gap-2 p-1">
      <label className="flex items-center gap-2">Focus
        <select className="min-w-0 flex-1 rounded bg-slate-800 p-1" value={p.target ?? ''}
          onChange={e => c.track(e.target.value)}>
          <option value="">Manual</option>
          {['ball', 'pitcher', 'batter', 'catcher', 'home', 'first', 'second', 'third'].map(id =>
            <option key={id} value={id}>{id[0].toUpperCase() + id.slice(1)}</option>)}
          {players.length > 0 && <optgroup label="Players">{players.map(a =>
            <option key={a.key} value={a.key}>{a.label}</option>)}</optgroup>}
        </select>
      </label>
      <div className="grid grid-cols-3 gap-1">
        {['X ft', 'Y ft', 'Z ft'].map((label, i) =>
          <Field key={label} label={label} value={eye[i]} apply={v => coordinate(i, v)} />)}
        {(['azimuth', 'elevation', 'roll'] as const).map((key, i) =>
          <Field key={key} label={['Yaw °', 'Tilt °', 'Roll °'][i]}
            value={i === 2 ? (frame.roll ?? 0) * 180 / Math.PI : i ? -angles.elevation : angles.azimuth}
            apply={v => {
              const pose = fromView(read.current?.() ?? frame, !!p.walk, i === 2 || p.target === 'ball' ? p.target : undefined);
              pose[key] = i === 2 ? (v % 360) * Math.PI / 180 : i ? Math.max(-89, Math.min(89, -v)) : v % 360;
              c.set(pose);
            }} />)}
        <Field label="Lens mm" value={mm} apply={v => setLens(Math.max(0.75, Math.min(105, Math.atan2(12, Math.max(1, v)) * 360 / Math.PI)))} />
        <Field label="Look ×" value={c.sensitivity} apply={v => c.setSensitivity(Math.min(5, Math.max(0.1, v)))} />
        <Field label="Ease sec" value={c.smoothing} apply={v => c.setSmoothing(Math.max(0, Math.min(2, v)))} />
      </div>
      <div className="text-slate-400">Full-frame vertical lens · Ease 0 disables smoothing</div>
      <div className="flex gap-1">
        <input className="min-w-0 flex-1 rounded bg-slate-800 px-2" placeholder="Preset name" aria-label="Preset name"
          maxLength={40} value={name} onChange={e => rename(e.target.value)} onKeyDown={e => e.stopPropagation()} />
        <button className={button} disabled={!name.trim()} onClick={() => {
          const pose = fromView(read.current?.() ?? frame, !!p.walk);
          save([...presets.filter(a => a.name !== name.trim()), { name: name.trim(), pose }]);
          rename('');
        }}>{presets.some(a => a.name === name.trim()) ? 'Update' : 'Save'}</button>
      </div>
      {presets.map(a => <div className="flex gap-1" key={a.name}>
        <button className={button + ' flex-1 truncate text-left'} onClick={() => c.set(a.pose)}>{a.name}</button>
        <button className={button} aria-label={'Delete ' + a.name} onClick={() => save(presets.filter(b => b !== a))}>×</button>
      </div>)}
    </div>}
  </>;
}
