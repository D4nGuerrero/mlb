import { useState } from 'react';
import { RotateCcw, Shuffle, X } from 'lucide-react';
import { fielders, previewLabel, situations, spraySide, type PlaySearch } from './preview';
import type { Play } from './types';
import { Button, cn } from './ui';

type Group = keyof typeof situations;

function summary(event: Play) {
  const p = event.pitch!;
  const f = p.flight;
  const defense = event.fielding;
  return [
    previewLabel(event),
    p.kind + ' · ' + Math.round(p.mph) + ' mph',
    f &&
      spraySide(f.spray) + ' · ' + Math.round(f.ev) + ' mph off bat · ' + Math.round(f.angle) + '°',
    defense &&
      [defense.zone, ...defense.throws.map((leg) => leg.zone)].map((i) => fielders[i]).join(' → '),
  ]
    .filter(Boolean)
    .join('  ·  ');
}

export default function TestPlays({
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
  const [group, setGroup] = useState<Group>('Contact');
  const [query, setQuery] = useState<PlaySearch>({ situation: 'Any ball in play' });
  const [slow, setSlow] = useState(false);
  const [windup, setWindup] = useState(false);
  const [pitcherSide, setPitcherSide] = useState(false);
  function choose(next: Group) {
    clearMessage();
    setGroup(next);
    setQuery({ situation: situations[next][0] });
  }
  function select(key: keyof PlaySearch, name: string, values: readonly string[]) {
    return (
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {name}
        <select
          className="min-h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
          value={query[key] ?? ''}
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
          className="grid w-full grid-cols-4 rounded-lg bg-slate-200 p-1 sm:w-auto dark:bg-slate-950"
        >
          {(Object.keys(situations) as Group[]).map((name) => (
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
        {select('situation', 'Situation', situations[group])}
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
        <Button disabled={disabled} onClick={() => generate(query, slow, windup, pitcherSide)}>
          <Shuffle size={15} /> {searching ? 'Finding play…' : 'New play'}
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
