import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlaskConical,
  LayoutGrid,
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  StepForward,
} from 'lucide-react';
import { RailTarget, useSimulatorDisplay } from './display';
import TeamLogoImg from '../../components/TeamLogoImg.jsx';
import { BoxScore, Results } from './Results';
import PitchScene, { clipRate, type Clip } from './PitchScene';
import HitterView from './HitterView';
import PitcherView from './PitcherView';
import { animated } from './baserunning';
import { clipTiming } from './infield';
import { previewMatchup, testPlays } from './preview';
import Tracking from './Tracking';
import type { BatInput, Game, Report, Request, Settings, Team } from './types';
import { Button, Card, Tabs, TabsContent, TabsList, TabsTrigger, cn } from './ui';

const views = [
  ['game', 'Game'],
  ['hitter', 'Hitter'],
  ['pitcher', 'Pitcher'],
  ['box', 'Box score'],
  ['season', 'Season'],
  ['benchmark', 'Benchmark'],
] as const;

function freshSeed(previous?: number) {
  const [seed] = crypto.getRandomValues(new Uint32Array(1));
  return seed === previous ? (seed + 1) >>> 0 : seed;
}

const defaults: Settings = {
  teams: [18, 3],
  park: null,
  starters: [0, 0],
  leadoff: [0, 0],
  seed: freshSeed(),
  wind: 0,
  temperature: 72,
  aggression: 1,
  hook: 92,
  extras_runner: true,
  shift: 0,
};
const input =
  'block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-medium dark:border-slate-700 dark:bg-slate-950';
const label = 'block min-w-0 space-y-1 text-xs font-medium text-slate-500 dark:text-slate-400';
const text = 'text-slate-900 dark:text-slate-100';
const controls = [
  ['temperature', 'Temperature (°F)', 0, 115, 1],
  ['wind', 'Wind out to center (mph)', -35, 35, 1],
  ['hook', 'Starter pitch target', 45, 130, 1],
  ['aggression', 'Steal attempts (×)', 0, 3, 0.1],
  ['shift', 'Field alignment (°)', -10, 10, 1],
] as const;

function Setup({
  settings,
  teams,
  apply,
  cancel,
}: {
  settings: Settings;
  teams: Team[];
  apply: (s: Settings) => void;
  cancel: () => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [revision, setRevision] = useState(0);
  const venue = teams[draft.park ?? draft.teams[1]];
  function change(key: 'teams' | 'leadoff' | 'starters', side: number, value: number) {
    const copy = { ...draft, [key]: draft[key].map((v, i) => (i === side ? value : v)) };
    if (key === 'teams') {
      copy.leadoff = draft.leadoff.map((v, i) => (i === side ? 0 : v));
      copy.starters = draft.starters.map((v, i) => (i === side ? 0 : v));
    }
    setDraft(copy);
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const updated = { ...draft, seed: Number(values.get('seed')) };
        for (const [key] of controls) updated[key] = Number(values.get(key));
        apply(updated);
      }}
      className="space-y-4"
    >
      <Card className="space-y-4">
        <div className="grid gap-5 sm:grid-cols-2">
          {draft.teams.map((idx, i) => (
            <div key={i} className="min-w-0 space-y-3">
              <label className={label}>
                {i === 0 ? 'Away team' : 'Home team'}
                <select
                  className={cn(input, text)}
                  value={idx}
                  onChange={(e) => change('teams', i, +e.target.value)}
                >
                  {teams.map((t, j) => (
                    <option key={j} disabled={draft.teams[1 - i] === j} value={j}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              {(['leadoff', 'starters'] as const).map((key) => (
                <label className={label} key={key}>
                  {key === 'leadoff' ? 'Leadoff hitter' : 'Starting pitcher'}
                  <select
                    aria-label={
                      (i === 0 ? 'Away ' : 'Home ') +
                      (key === 'leadoff' ? 'leadoff hitter' : 'starting pitcher')
                    }
                    className={cn(input, text)}
                    value={draft[key][i]}
                    onChange={(e) => change(key, i, +e.target.value)}
                  >
                    {(key === 'leadoff' ? teams[idx].bats : teams[idx].arms).map((person, j) => (
                      <option key={person.id} value={j}>
                        {person.name} · {person.hand}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          ))}
        </div>
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <label className={label}>
            Ballpark
            <select
              className={cn(input, text)}
              value={draft.park ?? ''}
              onChange={(e) =>
                setDraft({ ...draft, park: e.target.value === '' ? null : Number(e.target.value) })
              }
            >
              <option value="">Home team’s park · {teams[draft.teams[1]].venue}</option>
              {teams.map((team, index) => (
                <option key={team.id} value={index}>
                  {team.code} · {team.venue}
                </option>
              ))}
            </select>
          </label>
          <dl
            className="grid grid-cols-5 gap-1 text-center tabular-nums"
            aria-label="Fence distances in feet"
          >
            {['LF', 'LCF', 'CF', 'RCF', 'RF'].map((position, index) => (
              <div key={position}>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{position}</dt>
                <dd className="text-sm font-semibold">{venue.park[index]} ft</dd>
              </div>
            ))}
          </dl>
        </div>
        <div
          key={revision}
          className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3 dark:border-slate-800"
        >
          <label className={label}>
            Random seed
            <input
              className={cn(input, text)}
              type="number"
              min={0}
              max={4294967295}
              required
              name="seed"
              defaultValue={draft.seed}
              onFocus={(e) => e.target.select()}
            />
          </label>
          {controls.map(([key, title, min, max, step]) => (
            <label key={key} className={label}>
              {title}
              <input
                className={cn(input, text)}
                type="number"
                required
                min={min}
                max={max}
                step={step}
                name={key}
                defaultValue={draft[key]}
                onFocus={(e) => e.target.select()}
              />
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Reset draws a new seed and clears your swings. Reusing a seed reproduces automatic play.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.extras_runner}
            onChange={(e) => setDraft({ ...draft, extras_runner: e.target.checked })}
          />
          Start extra innings with a runner on second
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit">Apply &amp; restart</Button>
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraft(defaults);
              setRevision((v) => v + 1);
            }}
          >
            Defaults
          </Button>
        </div>
      </Card>
    </form>
  );
}

function Scoreboard({ game, clubs }: { game: Game; clubs: Team[] }) {
  return (
    <Card className="p-0">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 p-3 sm:px-5">
        {clubs.map((team, i) => (
          <div
            key={i}
            className={cn(
              'row-start-1 flex flex-col items-center gap-1 sm:flex-row sm:gap-4',
              i === 1 ? 'col-start-3 sm:flex-row-reverse' : 'col-start-1',
            )}
          >
            <TeamLogoImg teamId={team.id} className="h-10 w-10 object-contain sm:h-14 sm:w-14" />
            <div className={cn('text-center', i === 1 ? 'sm:text-right' : 'sm:text-left')}>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                {i === 0 ? 'Away' : 'Home'}
              </div>
              <div className="text-lg font-bold">
                <span className="lg:hidden">{team.code}</span>
                <span className="hidden lg:inline">{team.name}</span>
              </div>
            </div>
            <span
              className={cn(
                'font-display text-4xl font-bold tabular-nums sm:text-5xl',
                i === 1 ? 'sm:mr-auto' : 'sm:ml-auto',
              )}
            >
              {game.sides[i].score}
            </span>
          </div>
        ))}
        <div className="col-start-2 row-start-1 flex w-28 flex-col items-center gap-1 sm:w-44">
          <strong className="text-sm">
            {game.done ? 'Final' : (game.side ? 'Bottom ' : 'Top ') + game.inning}
          </strong>
          <div className="relative h-9 w-14">
            {game.bases.map((r, i) => (
              <span
                key={i}
                aria-label={['First', 'Second', 'Third'][i] + (r ? ' occupied' : ' empty')}
                title={r ? clubs[game.side].bats[r.id].name : 'Empty'}
                className={cn(
                  'absolute h-4 w-4 rotate-45 rounded-sm border',
                  ['right-1 top-5', 'left-5 top-1', 'left-1 top-5'][i],
                  r ? 'border-amber-400 bg-amber-400' : 'border-slate-400 bg-slate-400/10',
                )}
              />
            ))}
          </div>
          {!game.done && (
            <div className="text-xs tabular-nums">
              {game.balls}–{game.strikes} · {game.outs} out{game.outs !== 1 ? 's' : ''}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

function Feed({ game, clubs }: { game: Game; clubs: Team[] }) {
  const [all, setAll] = useState(true);
  const events = game.events
    .map((p, i) => ({ ...p, id: i }))
    .reverse()
    .filter(
      (e) =>
        all ||
        ![
          'Ball',
          'Called strike',
          'Swinging strike',
          'Foul',
          'Automatic ball',
          'Automatic strike',
        ].includes(e.result) ||
        e.running,
    );
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">Play-by-play</h3>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={all} onChange={() => setAll(!all)} />
          All pitches
        </label>
      </div>
      <ol className="mt-2 max-h-[25rem] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {events.map((e) => (
          <li key={e.id} className="py-2.5 text-sm">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-xs text-slate-500">
                {e.side === 0 ? '▲' : '▼'}
                {e.inning}
              </span>
              <strong>{e.result}</strong>
              {e.runs > 0 && (
                <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                  +{e.runs} R
                </span>
              )}
              <span className="ml-auto font-mono text-xs text-slate-500">
                {e.balls}–{e.strikes}
              </span>
            </div>
            {e.changed && (
              <p className="text-xs">Pitching change · {clubs[1 - e.side].arms[e.pitcher].name}</p>
            )}
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {clubs[e.side].bats[e.batter].name}
              {e.pitch && (
                <>
                  {' '}
                  · {e.pitch.kind} · {e.pitch.mph.toFixed(1)} mph
                </>
              )}
            </div>
            {e.running && <div className="text-xs">{e.running}</div>}
          </li>
        ))}
      </ol>
      {!events.length && (
        <p className="py-8 text-center text-sm text-slate-500">
          {game.steps ? 'Waiting for a completed play' : 'Throw a pitch to start the game'}
        </p>
      )}
    </Card>
  );
}

export default function Simulator() {
  const worker = useRef<Worker | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [settings, setSettings] = useState(defaults);
  const [game, setGame] = useState<Game>();
  const inputs = useRef<BatInput[]>([]);
  const commit = useCallback((next: Game, input: BatInput) => {
    inputs.current.push(input);
    setGame(next);
  }, []);
  const [clip, setClip] = useState<Clip>();
  const singleStep = useRef(false);
  const preview = useRef<{ game: Game; replay: boolean } | null>(null);
  const [testing, setTesting] = useState(false);
  const [slowTest, setSlowTest] = useState(false);
  const [reports, setReports] = useState<Partial<Record<'benchmark' | 'season', Report>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [live, setLive] = useState(false);
  const [setup, setSetup] = useState(false);
  const [games, setGames] = useState(1000);
  const [tab, setTab] = useState(() => {
    const view = new URLSearchParams(window.location.search).get('view');
    return view === 'pitcher' || view === 'hitter' ? view : 'game';
  });

  useEffect(() => {
    const engine = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.current = engine;
    const fail = (message: string) => {
      preview.current = null;
      setError(message);
      setBusy(false);
      setLive(false);
    };
    engine.onerror = () => fail('The simulation worker stopped. Reload to retry.');
    engine.onmessage = ({ data }) => {
      if (data.error || data.result?.error) {
        fail(data.error || data.result.error);
        return;
      }
      if (data.mode === 'rosters') {
        setTeams(data.result);
        engine.postMessage({ mode: 'game', settings: defaults, steps: 0 });
        return;
      }
      if (data.mode === 'preview') {
        const request = preview.current;
        preview.current = null;
        if (request) {
          const { game, replay } = request;
          const event = previewMatchup(game, data.result);
          // Start near the end of the windup so repeated tests get to contact quickly.
          setClip({
            game,
            event,
            replay,
            preview: true,
            start: performance.now() - (replay ? 2100 : 1050),
          });
        }
      } else if (data.mode === 'game') {
        const next: Game = data.result;
        const event = next.events.at(-1);
        if (
          event &&
          animated(event) &&
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
          setClip({ game: next, event, start: performance.now(), replay: false });
          if (!singleStep.current) setGame(next);
        } else {
          setClip(undefined);
          setGame(next);
        }
        if (next.done) setLive(false);
      } else setReports((prev) => ({ ...prev, [data.mode]: data.result }));
      setBusy(false);
    };
    engine.postMessage({ mode: 'rosters' });
    return () => {
      engine.terminate();
      worker.current = null;
    };
  }, []);

  function send(req: Request) {
    singleStep.current = req.mode === 'game' && !!req.steps;
    setBusy(true);
    setError('');
    worker.current?.postMessage(req.mode === 'game' ? { ...req, inputs: inputs.current } : req);
  }
  useEffect(() => {
    if (!clip) return;
    const delay = (at: number) =>
      Math.max(0, clip.start + (at * 1000) / clipRate(clip) - performance.now());
    const timing = clipTiming(clip.event);
    const reveal = clip.preview
      ? undefined
      : window.setTimeout(() => setGame(clip.game), delay(timing.reveal));
    const finish = window.setTimeout(() => setClip(undefined), delay(timing.end));
    return () => {
      window.clearTimeout(reveal);
      window.clearTimeout(finish);
    };
  }, [clip]);

  function skipClip() {
    preview.current = null;
    if (clip) {
      if (!clip.preview) setGame(clip.game);
      setClip(undefined);
    }
  }

  useEffect(() => {
    if (!live || busy || !game || game.done || clip) return;
    const timer = window.setTimeout(
      () => send({ mode: 'game', settings, steps: game.steps + 1 }),
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 950 : 440,
    );
    return () => window.clearTimeout(timer);
  }, [live, busy, game, settings, clip]);
  function restart(next: Settings) {
    inputs.current = [];
    setClip(undefined);
    if (next.teams.some((team, i) => team !== settings.teams[i])) setGame(undefined);
    setSettings(next);
    setSetup(false);
    setLive(false);
    setReports({});
    if (tab === 'box') setTab('game');
    send({ mode: 'game', settings: next, steps: 0 });
  }
  function switchView(v: string) {
    skipClip();
    setTab(v);
    setLive(false);
  }
  const display = useSimulatorDisplay(tab, setup);
  const [rail, setRail] = useState<HTMLDivElement | null>(null);
  const clubs = settings.teams.map((i) => teams[i]);
  const venue = teams[settings.park ?? settings.teams[1]];
  const seasonParks =
    settings.park === null
      ? 'Each team hosts at its own park.'
      : `Every game is played at ${venue.venue}.`;
  const disabled = busy || (clip?.game ?? game)?.done || live;
  const pitchButton = game && (
    <Button
      disabled={disabled || !!clip}
      onClick={() => send({ mode: 'game', settings, steps: game.steps + 1 })}
    >
      <StepForward size={16} />
      Pitch
    </Button>
  );
  return (
    <main
      ref={display.root}
      data-expanded={display.expanded}
      className="sim-main mx-auto max-w-6xl px-3 py-4 tabular-nums sm:px-6 sm:py-6"
    >
      <header
        data-ready={!!game}
        className="sim-heading mb-2 flex items-center justify-between gap-3"
      >
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
            Baseball Simulator
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            2023 rosters · Seed {settings.seed} · {settings.temperature}°F · {settings.wind} mph
            wind
          </p>
        </div>
        {!game && display.button}
      </header>
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      {!game && !error && <p role="status">Loading the simulation engine…</p>}
      {game && (
        <RailTarget.Provider value={setup ? null : rail}>
          <Tabs className="sim-tabs" value={tab} onValueChange={switchView}>
            <div className="sim-rail flex items-center border-b border-slate-200 dark:border-slate-800">
              <TabsList aria-label="Simulation views" className="min-w-0 flex-1 border-0">
                {views.map(([value, label]) => (
                  <TabsTrigger value={value} key={value} disabled={busy && value === 'hitter'}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <label
                className="sim-mode relative hidden size-10 shrink-0 place-items-center rounded-lg hover:bg-white/10 focus-within:ring-2 focus-within:ring-emerald-400"
                title="Switch view"
              >
                <LayoutGrid size={18} />
                <select
                  aria-label="Switch simulation view"
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                  value={tab}
                  onChange={(e) => switchView(e.target.value)}
                >
                  {views.map(([value, label]) => (
                    <option key={value} disabled={busy && value === 'hitter'} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex shrink-0 items-center gap-0.5 pl-1">
                <Button
                  variant="ghost"
                  className="size-10 shrink-0 px-0 sm:w-auto sm:px-2"
                  title="Game setup"
                  aria-label="Game setup"
                  disabled={busy || !game}
                  onClick={() => {
                    skipClip();
                    setLive(false);
                    setSetup(!setup);
                  }}
                  aria-expanded={setup}
                >
                  <SlidersHorizontal size={16} />
                  <span className="hidden sm:inline">Game setup</span>
                  <ChevronDown className="hidden sm:block" size={14} />
                </Button>
                {display.button}
                <div
                  className="sim-shortcuts"
                  role="group"
                  aria-label="Playback and camera"
                  ref={setRail}
                  onClick={() => {
                    // The rail is also reachable while reading stats below the field.
                    if (display.root.current) display.root.current.scrollTop = 0;
                  }}
                />
              </div>
            </div>
            {setup && (
              <div className="sim-setup">
                <Setup
                  teams={teams}
                  settings={settings}
                  apply={restart}
                  cancel={() => setSetup(false)}
                />
              </div>
            )}

            <TabsContent value="hitter">
              {!setup && !busy && (
                <HitterView
                  game={game}
                  clubs={clubs}
                  venue={venue}
                  settings={settings}
                  inputs={inputs.current}
                  commit={commit}
                  reset={() => restart({ ...settings, seed: freshSeed(settings.seed) })}
                />
              )}
            </TabsContent>
            <TabsContent value="game" className="sim-game space-y-3">
              <Scoreboard game={game} clubs={clubs} />
              <div className="sim-game-actions flex flex-wrap items-center gap-2">
                {!display.expanded && pitchButton}
                <Button
                  disabled={disabled || !!clip}
                  variant="outline"
                  onClick={() => {
                    setSetup(false);
                    setTab('hitter');
                  }}
                >
                  Take over hitting
                </Button>
                <Button
                  disabled={disabled}
                  variant="outline"
                  onClick={() => {
                    const current = clip?.game ?? game;
                    skipClip();
                    send({ mode: 'game', settings, pa: current.pa + 1 });
                  }}
                >
                  Finish at-bat
                </Button>
                <Button
                  disabled={disabled}
                  variant="outline"
                  onClick={() => {
                    skipClip();
                    send({ mode: 'game', settings });
                  }}
                >
                  Finish game
                </Button>
                <Button
                  disabled={(clip?.game ?? game).done || (busy && !live)}
                  variant="ghost"
                  onClick={() => setLive(!live)}
                >
                  {live ? <Pause size={15} /> : <Play size={15} />}
                  {live ? 'Pause' : 'Auto-play'}
                </Button>
                <Button
                  disabled={busy || live}
                  className="ml-auto"
                  variant={testing ? 'outline' : 'ghost'}
                  aria-expanded={testing}
                  onClick={() => {
                    if (clip?.preview) skipClip();
                    setTesting(!testing);
                  }}
                >
                  <FlaskConical size={15} /> Test plays
                </Button>
                <Button
                  disabled={busy}
                  variant="ghost"
                  onClick={() => restart({ ...settings, seed: freshSeed(settings.seed) })}
                >
                  <RotateCcw size={15} />
                  Reset
                </Button>
              </div>
              {testing && (
                <section
                  aria-label="Test plays"
                  className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-300">
                      Preview only · Score and stats stay unchanged
                    </span>
                    <label className="flex items-center gap-2 font-semibold">
                      <input
                        type="checkbox"
                        checked={slowTest}
                        onChange={(e) => setSlowTest(e.target.checked)}
                      />
                      Half speed
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {testPlays.map((result) => (
                      <Button
                        key={result}
                        className="min-h-8 px-2.5 text-xs"
                        disabled={busy || live || (!!clip && !clip.preview)}
                        variant={
                          clip?.preview && clip.event.scenario === result ? 'default' : 'outline'
                        }
                        onClick={() => {
                          preview.current = { game, replay: slowTest };
                          setClip(undefined);
                          send({ mode: 'preview', settings, result });
                        }}
                      >
                        {result}
                      </Button>
                    ))}
                  </div>
                </section>
              )}
              <div className="sim-game-scene grid items-start gap-3 lg:grid-cols-[2.05fr_1fr]">
                <PitchScene
                  action={display.expanded ? pitchButton : null}
                  game={game}
                  clubs={clubs}
                  venue={venue}
                  clip={clip}
                  disabled={busy || live}
                  skip={skipClip}
                  replay={() => {
                    const event = game.events.slice().reverse().find(animated);
                    if (event) setClip({ game, event, start: performance.now(), replay: true });
                  }}
                />
                <Feed game={game} clubs={clubs} />
              </div>
              <Tracking game={game} park={venue} />
            </TabsContent>
            <TabsContent value="pitcher">
              <PitcherView game={game} clubs={clubs} venue={venue} />
            </TabsContent>
            <TabsContent value="box">
              <BoxScore game={game} teams={clubs} />
            </TabsContent>
            {(['season', 'benchmark'] as const).map((mode) => (
              <TabsContent value={mode} key={mode} className="space-y-3">
                <Card className="flex flex-wrap items-center justify-between gap-4">
                  <div className="max-w-xl">
                    <h2 className="font-bold">
                      {mode === 'season'
                        ? '2023 regular season'
                        : clubs[0].name + ' at ' + clubs[1].name}
                    </h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      {mode === 'season'
                        ? `All 30 teams play 162 games with rotating starters and lineups. ${seasonParks}`
                        : `Repeat this matchup at ${venue.venue} with the selected starters and lineups. Each game uses a different stream from the same seed.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {mode === 'benchmark' && (
                      <select
                        disabled={busy}
                        className={input}
                        aria-label="Games to simulate"
                        value={games}
                        onChange={(e) => setGames(+e.target.value)}
                      >
                        {[100, 1000, 5000, 10000, 25000].map((n) => (
                          <option key={n} value={n}>
                            {n.toLocaleString()} games
                          </option>
                        ))}
                      </select>
                    )}
                    <Button
                      disabled={busy}
                      className="shrink-0"
                      onClick={() =>
                        send(mode === 'season' ? { mode, settings } : { mode, settings, games })
                      }
                    >
                      {busy ? 'Simulating…' : mode === 'season' ? 'Run season' : 'Run benchmark'}
                    </Button>
                  </div>
                </Card>
                {reports[mode] && <Results report={reports[mode]} teams={teams} />}
              </TabsContent>
            ))}
          </Tabs>
        </RailTarget.Provider>
      )}
    </main>
  );
}
