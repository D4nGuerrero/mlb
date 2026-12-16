import { useState } from 'react';
import { RotateCcw, Shuffle, X } from 'lucide-react';
import { fielders, previewLabel, situations, spraySide, type PlaySearch } from './preview';
import type { Play } from './types';
import { Button, cn } from './ui';

type Group = keyof typeof situations;
const defaults = { ev: 100, angle: 25, timing: 0, drag: 0.388, height: 0.9 / 0.3048, rpm: 2000 };

function summary(event: Play) {
  const p = event.pitch!;
  const f = p.flight;
  const defense = event.fielding;
  return [
    previewLabel(event),
    p.kind + ' · ' + Math.round(p.mph) + ' mph',
    f &&
      spraySide(f.spray) + ' · ' + f.ev.toFixed(1) + ' mph off bat · ' + f.angle.toFixed(1) + '°',
    f && f.distance.toFixed(1) + ' ft projected carry',
    f && f.wall_height != null && (
      `Fence ${f.fence.toFixed(1)} ft · Wall ${f.wall_height.toFixed(1)} ft · ` +
      (f.crossing_height == null
        ? `Lands ${Math.max(0, f.fence - f.distance).toFixed(1)} ft short`
        : `Ball ${f.crossing_height.toFixed(1)} ft high · ${Math.abs(f.crossing_height - f.wall_height).toFixed(1)} ft ${f.homer ? 'above' : 'below'} wall top`)
    ),
    defense &&
      [defense.zone, ...defense.throws.map((leg) => leg.zone)].map((i) => fielders[i]).join(' → '),
  ]
    .filter(Boolean)
    .join('  ·  ');
}

export default function TestPlays({
  weather, showFence, setShowFence,
  batsLeft,
  side,
  changeSide,
  disabled,
  searching,
  clearMessage,
  last,
  generate,
  replay,
  close,
}: {
  weather: { altitude: number; wind: number; temperature: number };
  showFence: boolean;
  setShowFence: (show: boolean) => void;
  batsLeft: boolean;
  side: number;
  changeSide: (side: number) => void;
  disabled: boolean;
  searching: boolean;
  clearMessage: () => void;
  last?: Play;
  generate: (query: PlaySearch, slow: boolean, windup: boolean, pitcherSide: boolean) => void;
  replay: (slow: boolean, windup: boolean, pitcherSide: boolean) => void;
  close: () => void;
}) {
  const [group, setGroup] = useState<Group | 'Lab'>('Contact');
  const [hit, setHit] = useState({ ...defaults, ...weather });
  const [manualSpin, setManualSpin] = useState(false);
  const spray = hit.timing * (batsLeft ? -1 : 1);
  function dial(key: keyof typeof hit, label: string, min: number, max: number, step = 0.1) {
    const update = (value: number) => {
      clearMessage();
      setHit(h => ({ ...h, [key]: Number((Math.round(Math.max(min, Math.min(max, value)) / step) * step).toFixed(3)) }));
    };
    return (
      <div className="grid gap-2 text-xs font-semibold">
        <label className="flex items-center justify-between gap-2">
          {label}
          <input key={hit[key]} type="number" min={min} max={max} step={step}
            className="w-20 rounded-md border border-slate-400 bg-transparent p-2 tabular-nums"
            defaultValue={Number(hit[key].toFixed(3))}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onBlur={e => {
              const n = e.currentTarget.valueAsNumber;
              e.currentTarget.value = String(Number(hit[key].toFixed(3)));
              if (Number.isFinite(n)) update(n);
            }} />
        </label>
        <input type="range" aria-label={label + ' slider'} className="w-full accent-emerald-600"
          min={min} max={max} step={step} value={hit[key]} onChange={e => update(e.target.valueAsNumber)} />
      </div>
    );
  }
  const [query, setQuery] = useState<PlaySearch>({ situation: 'Any ball in play' });
  const [slow, setSlow] = useState(false);
  const [windup, setWindup] = useState(false);
  const [pitcherSide, setPitcherSide] = useState(false);
  function choose(next: Group | 'Lab') {
    clearMessage();
    setGroup(next);
    if (next === 'Lab' && group === 'Lab') {
      setHit({ ...defaults, ...weather });
      setManualSpin(false);
    }
    setQuery({ situation: next === 'Lab' ? 'Any ball in play' : situations[next][0] });
  }
  function select(key: keyof PlaySearch, name: string, values: readonly string[]) {
    return (
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {name}
        <select
          className="min-h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
          value={String(query[key] ?? '')}
          onChange={(e) => {
            clearMessage();
            const value = e.target.value;
            if (key === 'situation') setQuery({ situation: value as PlaySearch['situation'] });
            else setQuery({ ...query, [key]: value || undefined });
          }}
        >
          {key !== 'situation' && <option value="">Any</option>}
          {values.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
    );
  }
  const play = query.situation;
  const steal = play === 'Stolen base' || play === 'Caught stealing';
  const bases = ['Empty', 'Occupied', 'Scoring position', 'Loaded'];
  return (
    <section
      aria-label="Test plays"
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Play category"
          className="grid w-full grid-cols-5 rounded-lg bg-slate-200 p-1 sm:w-auto dark:bg-slate-950"
        >
          {([...Object.keys(situations), 'Lab'] as (Group | 'Lab')[]).map((name) => (
            <button
              key={name}
              aria-pressed={group === name}
              disabled={searching}
              onClick={() => group !== name && choose(name)}
              className={cn(
                'min-h-9 rounded-md px-1 text-xs font-semibold sm:px-4 sm:text-sm',
                group === name
                  ? 'bg-white text-emerald-800 shadow-sm dark:bg-slate-800 dark:text-emerald-300'
                  : 'text-slate-600 hover:text-emerald-700 dark:text-slate-400 dark:hover:text-white',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          Preview only · Score and stats stay unchanged
          <Button
            variant="ghost"
            className="min-h-8 px-2"
            aria-label="Close test plays"
            onClick={close}
          >
            <X size={16} />
          </Button>
        </span>
      </div>
      <fieldset disabled={searching} className="grid grid-cols-2 gap-2 sm:flex sm:*:flex-1">
        {group === 'Lab' ? (
          <div className="col-span-2 space-y-3 text-xs">
            <p className="font-semibold">95 mph four-seam · Center of zone · Bases empty · {batsLeft ? 'LHB' : 'RHB'}</p>
            <div className="grid gap-4 md:grid-cols-3">
              {dial('ev', 'Exit velocity (mph)', 15, 122)}
              {dial('angle', 'Launch angle (°)', -88, 88)}
              {dial('timing', 'Early − / Late + (ms)', -45, 45)}
            </div>
            <p>Timing sets direction at 1° per ms in this test. <strong>{spraySide(spray)} field · {spray.toFixed(1)}°</strong> (0° is straightaway center)</p>
            <details>
              <summary className="cursor-pointer font-semibold">Flight settings · {hit.temperature}°F · {hit.wind} mph wind · {manualSpin ? hit.rpm + ' rpm' : 'Auto lift'}</summary>
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                {dial('wind', 'Wind in − / out + (mph)', -60, 60)}
                {dial('temperature', 'Temperature (°F)', -50, 140)}
                {dial('altitude', 'Elevation (ft)', -500, 10000, 1)}
                {dial('height', 'Launch height (ft)', 0.5, 6, 0.001)}
                {dial('drag', 'Drag coefficient', 0.2, 0.6, 0.001)}
                <div className="space-y-2">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={manualSpin}
                    onChange={e => setManualSpin(e.target.checked)} /> Set spin manually</label>
                  {manualSpin ? dial('rpm', 'Top − / Back + (rpm)', -6000, 6000, 1)
                    : <p>Lift is estimated from launch angle.</p>}
                </div>
              </div>
            </details>
          </div>
        ) : select('situation', 'Situation', situations[group])}
        {group === 'Contact' && (
          <>
            {select('direction', 'Hit direction', ['Left', 'Center', 'Right'])}
            {!['Groundout', 'Flyout', 'Lineout', 'Home run'].includes(play) &&
              select('trajectory', 'Contact type', ['Ground', 'Line drive', 'Fly ball'])}
            {select('bases', 'Runners', bases)}
          </>
        )}
        {group === 'Fielding' && (
          <>
            {!play.includes('groundout') &&
              play !== 'High fly to left' &&
              select('fielder', 'First fielder', fielders)}
            {select('bases', 'Runners', play === 'Double play' ? bases.slice(1) : bases)}
          </>
        )}
        {group === 'Running' &&
          !steal &&
          select('direction', 'Hit direction', ['Left', 'Center', 'Right'])}
        {(group === 'Pitch' || steal) && (
          <>
            {select('speed', 'Pitch speed (mph)', ['Below 85', '85–94', '95+'])}
            {select('location', 'Pitch height', ['Low', 'Middle', 'High'])}
          </>
        )}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Batting team"
          className="flex items-center gap-1 text-xs font-semibold"
        >
          <span className="mr-1">Batting</span>
          {['Away', 'Home'].map((label, i) => (
            <Button
              key={label}
              disabled={disabled}
              aria-pressed={side === i}
              variant={side === i ? 'default' : 'outline'}
              onClick={() => changeSide(i)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Button disabled={disabled || searching} onClick={() => generate(group === 'Lab'
          ? { ...query, lab: { side, ev: hit.ev, angle: hit.angle, spray, height: hit.height,
              wind: hit.wind, temperature: hit.temperature, altitude: hit.altitude, drag: hit.drag,
              rpm: manualSpin ? hit.rpm : undefined } } : query, slow, windup, pitcherSide)}>
          {group === 'Lab' ? 'Run contact' : <><Shuffle size={15} /> {searching ? 'Finding play…' : 'New play'}</>}
        </Button>
        <Button
          variant="outline"
          disabled={disabled || !last}
          onClick={() => replay(slow, windup, pitcherSide)}
        >
          <RotateCcw size={15} /> Replay last
        </Button>
        <label className="flex min-h-10 items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-emerald-600"
            checked={slow}
            onChange={(e) => setSlow(e.target.checked)}
          />{' '}
          Half speed
        </label>
        <label className="flex min-h-10 items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-emerald-600"
            checked={windup}
            onChange={(e) => setWindup(e.target.checked)}
          />{' '}
          Full windup
        </label>
        {windup && (
          <label className="flex min-h-10 items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              className="size-4 accent-emerald-600"
              checked={pitcherSide}
              onChange={(e) => setPitcherSide(e.target.checked)}
            />{' '}
            Pitcher side, then broadcast
          </label>
        )}
        <label className="flex min-h-10 items-center gap-2 text-xs font-semibold">
          <input type="checkbox" className="size-4 accent-red-600" checked={showFence}
            onChange={e => setShowFence(e.target.checked)} /> Show collision wall
        </label>
        <Button
          variant="ghost"
          className="ml-auto px-2 text-xs"
          disabled={searching}
          onClick={() => choose(group)}
        >
          Clear filters
        </Button>
      </div>
      {last && (
        <p role="status" className="border-t border-slate-200 pt-2 text-xs dark:border-slate-700">
          {summary(last)}
        </p>
      )}
    </section>
  );
}
