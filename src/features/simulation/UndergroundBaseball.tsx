import { StadiumWorld } from './world';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlaskConical,
  Tv,
  Mountain,
  Sun,
  Moon,
  Volume2,
  VolumeX,
  FastForward,
  Gamepad2,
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
import { decideSwing } from './autoBat';
import { arrival, release, matchup } from './motion';
import { motionTime } from './pitching';
import { program, openingProgram, walkTime, callTime } from './presentation';
import { pitchKey, previewMatchup } from './preview';
import TestPlays from './TestPlays';
import { fieldSummary } from './fielding';
import { horizons, type Horizon } from './scenery';
import { StadiumSound } from './stadiumSound';
import { useLocalStorageState } from '../../hooks/useStorageState';
import Tracking from './Tracking';
import type { BatInput, Game, Report, Request, Settings, Team } from './types';
import {
  Button,
  Card,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from './ui';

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
const label =
  'block min-w-0 space-y-1 text-xs font-medium text-slate-500 dark:text-slate-400';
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
  const [scorebug, setScorebug] = useLocalStorageState('game-scorebug', 'fox');
  const [scoreSize, setScoreSize] = useLocalStorageState('game-scorebug-size', 'medium');
  const venue = teams[draft.park ?? draft.teams[1]];
  function change(
    key: 'teams' | 'leadoff' | 'starters',
    side: number,
    value: number,
  ) {
    const copy = {
      ...draft,
      [key]: draft[key].map((v, i) => (i === side ? value : v)),
    };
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
                    <option
                      key={j}
                      disabled={draft.teams[1 - i] === j}
                      value={j}
                    >
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                {i === 0 ? 'Away uniform' : 'Home uniform'}
                <select
                  className={cn(input, text)}
                  disabled={!['TEX', 'NYY'].includes(teams[idx].code)}
                  value={draft.uniforms?.[teams[idx].id] ?? 'default'}
                  onChange={(e) => setDraft({
                    ...draft,
                    uniforms: { ...draft.uniforms, [teams[idx].id]: e.target.value as Team['uniform'] },
                  })}
                >
                  <option value="default">Default</option>
                  {teams[idx].code === 'NYY' && (
                    <>
                      <option value="nyy-home">Yankees Home · Pinstripes</option>
                      <option value="nyy-road">Yankees Road · Gray</option>
                    </>
                  )}
                  {teams[idx].code === 'TEX' && (
                    <>
                      <option value="tex-home-alt">Texas Home Alternate</option>
                      <option value="tex-home-alt-2">Texas Home Alternate 2 · White</option>
                      <option value="tex-home-alt-3">Texas Home Alternate 3 · Red</option>
                      <option value="tex-road">Texas Road · Gray</option>
                    </>
                  )}
                </select>
              </label>
              {(['leadoff', 'starters'] as const).map((key) => (
                <label className={label} key={key}>
                  {key === 'leadoff' ? 'Leadoff hitter' : 'Starting pitcher'}
                  <select
                    aria-label={
                      (i === 0 ? 'Away ' : 'Home ') +
                      (key === 'leadoff'
                        ? 'leadoff hitter'
                        : 'starting pitcher')
                    }
                    className={cn(input, text)}
                    value={draft[key][i]}
                    onChange={(e) => change(key, i, +e.target.value)}
                  >
                    {(key === 'leadoff'
                      ? teams[idx].bats
                      : teams[idx].arms
                    ).map((person, j) => (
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
              value={draft.genericStadium ? 'generic' : (draft.park ?? '')}
              onChange={(e) => {
                const value = e.target.value;
                const genericStadium = value === 'generic';
                setDraft({
                  ...draft,
                  genericStadium,
                  park: !value || genericStadium ? null : Number(value),
                });
              }}
            >
              <option value="">
                Home team’s park · {teams[draft.teams[1]].venue}
              </option>
              <option value="generic">
                Generic stadium · Home team dimensions
              </option>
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
                <dt className="text-xs text-slate-500 dark:text-slate-400">
                  {position}
                </dt>
                <dd className="text-sm font-semibold">
                  {venue.park[index]} ft
                </dd>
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
          Reset draws a new seed and clears your swings. Reusing a seed
          reproduces automatic play.
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className={label}>
            Scorebug
            <select
              className={cn(input, text)}
              value={scorebug === 'classic' || scorebug === 'rsn' ? scorebug : 'fox'}
              onChange={(e) => setScorebug(e.target.value)}
            >
              <option value="fox">FOX</option>
              <option value="rsn">RSN</option>
              <option value="classic">Classic</option>
            </select>
          </label>
          <label className={label}>
            Size
            <select
              className={cn(input, text)}
              value={scoreSize === 'small' || scoreSize === 'large' ? scoreSize : 'medium'}
              onChange={(e) => setScoreSize(e.target.value)}
            >
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.extras_runner}
            onChange={(e) =>
              setDraft({ ...draft, extras_runner: e.target.checked })
            }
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
            <TeamLogoImg
              teamId={team.id}
              className="h-10 w-10 object-contain sm:h-14 sm:w-14"
            />
            <div
              className={cn(
                'text-center',
                i === 1 ? 'sm:text-right' : 'sm:text-left',
              )}
            >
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
            {game.done
              ? 'Final'
              : (game.side ? 'Bottom ' : 'Top ') + game.inning}
          </strong>
          <div className="relative h-9 w-14">
            {game.bases.map((r, i) => (
              <span
                key={i}
                aria-label={
                  ['First', 'Second', 'Third'][i] + (r ? ' occupied' : ' empty')
                }
                title={r ? clubs[game.side].bats[r.id].name : 'Empty'}
                className={cn(
                  'absolute h-4 w-4 rotate-45 rounded-sm border',
                  ['right-1 top-5', 'left-5 top-1', 'left-1 top-5'][i],
                  r
                    ? 'border-amber-400 bg-amber-400'
                    : 'border-slate-400 bg-slate-400/10',
                )}
              />
            ))}
          </div>
          {!game.done && (
            <div className="text-xs tabular-nums">
              {game.balls}–{game.strikes} · {game.outs} out
              {game.outs !== 1 ? 's' : ''}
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
              <p className="text-xs">
                Pitching change · {clubs[1 - e.side].arms[e.pitcher].name}
              </p>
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
            {e.fielding && (
              <div className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {fieldSummary(e.fielding)}
              </div>
            )}
          </li>
        ))}
      </ol>
      {!events.length && (
        <p className="py-8 text-center text-sm text-slate-500">
          {game.steps
            ? 'Waiting for a completed play'
            : 'Throw a pitch to start the game'}
        </p>
      )}
    </Card>
  );
}

export default function UndergroundBaseball() {
  const worker = useRef<Worker | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [settings, setSettings] = useState(defaults);
  const [game, setGame] = useState<Game>();
  const inputs = useRef<BatInput[]>([]);
  const commit = useCallback((next: Game, input: BatInput) => {
    inputs.current.push(input);
    setGame(next);
  }, []);
  const [broadcast, setBroadcast] = useLocalStorageState(
    'game-broadcast',
    true,
  );
  const mode = useRef(broadcast);
  mode.current = broadcast;
  // Clip timestamps, decision deadlines and the between-pitch gap share a clock.
  // Re-anchor at the current frame when changing speed, even during a worker probe.
  const [playback] = useState(() => {
    let anchor = performance.now(),
      elapsed = 0,
      rate = 1;
    const now = () => elapsed + (performance.now() - anchor) * rate;
    return {
      now,
      setRate(next: number) {
        elapsed = now();
        anchor = performance.now();
        rate = next;
      },
    };
  });
  const [pace, setPace] = useState(1);
  const [clip, setClip] = useState<Clip>();
  const arrived = useRef<Game | undefined>(undefined);
  const finishChange = useCallback((finished: Clip) => {
    if (!finished.preview) arrived.current = finished.game;
    setClip((current) => (current === finished ? undefined : current));
  }, []);
  const flight = useRef<{
    before: Game;
    decide: (event: Clip['event']) => BatInput;
    resolve: (input: BatInput) => void;
    input?: BatInput;
    start?: number;
    extended: boolean;
    skip?: boolean;
  } | null>(null);
  const singleStep = useRef(false);
  const preview = useRef<{
    game: Game;
    replay: boolean;
    side: number;
    windup: boolean;
    pitcherSide: boolean;
  } | null>(null);
  // Tests normally join the delivery late. Full windup starts on the first pose.
  function testStart(replay: boolean, ceremony: boolean, windup: boolean) {
    const testFrom = ceremony ? -6.2 : windup ? motionTime(0) : 1.05;
    return { testFrom, start: playback.now() - (testFrom * 1000) / (replay ? 0.5 : 1) };
  }
  const [testSide, setTestSide] = useState(1);
  const [testing, setTesting] = useState(false);
  const [showFence, setShowFence] = useState(false);
  const [lastTest, setLastTest] = useState<Clip>();
  const [search, setSearch] = useState<'idle' | 'pending' | 'miss'>('idle');
  const [reports, setReports] = useState<
    Partial<Record<'benchmark' | 'season', Report>>
  >({});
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
    const engine = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.current = engine;
    const fail = (message: string) => {
      setSearch('idle');
      preview.current = null;
      flight.current = null;
      setClip(undefined);
      setError(message);
      setBusy(false);
      setLive(false);
    };
    engine.onerror = () =>
      fail('The simulation worker stopped. Reload to retry.');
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
        setSearch(request && !data.result ? 'miss' : 'idle');
        if (request && data.result) {
          const { game, replay, windup, pitcherSide } = request;
          const event = previewMatchup(game, data.result, request.side);
          const test = {
            game,
            event,
            replay,
            preview: true,
            windupCamera: windup && pitcherSide,
            show:
              mode.current || event.scenario?.startsWith('Third out')
                ? program(event)
                : undefined,
            ...testStart(
              replay,
              !!(mode.current && event.changed && !windup),
              windup,
            ),
          };
          setLastTest(test);
          setClip(test);
        }
      } else if (data.mode === 'game') {
        const next: Game = data.result;
        const event = next.events.at(-1);
        const request = flight.current;

        if (request?.skip && !request.input) {
          // The user left during the pitch probe. Nothing has scored yet.
          flight.current = null;
          setBusy(false);
          return;
        }
        if (request && event?.pitch && !request.input) {
          if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            request.input = request.decide(event);
            request.resolve(request.input);
            return;
          }
          // This message contains just the pitch, with the count untouched.
          const intro =
            request.extended &&
            arrived.current !== request.before &&
            request.before.events.at(-1)?.side !== event.side;
          const start =
            playback.now() +
            1000 *
              Math.max(
                request.extended && event.changed ? callTime : 0,
                intro ? walkTime : 0,
              );
          request.start = start;
          setClip({
            game: request.before,
            event,
            pending: 'delivery',
            start,
            replay: false,
            intro,
            show: intro ? openingProgram(event) : undefined,
          });
          setBusy(false);
          return;
        }
        if (request?.input) inputs.current.push(request.input);
        flight.current = null;
        if (
          (request || singleStep.current) &&
          !request?.skip &&
          event &&
          animated(event) &&
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
          const extended = request?.extended ?? mode.current;
          const now = playback.now();
          const start =
            request?.start !== undefined && event.pitch
              ? Math.max(
                  request.start,
                  now - 1000 * (arrival(event.pitch) - 0.04),
                )
              : now + (extended && event.changed ? 6200 : 0);
          setClip({
            game: next,
            event,
            show: extended ? program(event, next.done) : undefined,
            start,
            replay: false,
          });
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
    worker.current?.postMessage(
      req.mode === 'game' ? { ...req, inputs: inputs.current } : req,
    );
  }
  useEffect(() => {
    if (!clip || clip.change || clip.pausedAt !== undefined) return;
    const delay = (at: number) =>
      Math.max(0, clip.start + (at * 1000) / clipRate(clip) - playback.now()) /
      pace;
    if (clip.pending) {
      const request = flight.current;
      if (!request || request.skip) return;
      const choose = clip.pending === 'delivery';
      const timer = window.setTimeout(
        () => {
          if (flight.current !== request || request.skip) return;
          if (choose) {
            const input = request.decide(clip.event);
            request.input = input;
            const pitch = {
              ...clip.event.pitch!,
              aim: input.swing?.aim,
              call: input.swing ? 'Swinging strike' : 'In flight',
            };
            setClip({
              ...clip,
              pending: 'swing',
              event: { ...clip.event, pitch },
            });
          } else {
            setBusy(true);
            request.resolve(request.input!);
          }
        },
        delay(choose ? release + 0.095 : arrival(clip.event.pitch!) - 0.04),
      );
      return () => clearTimeout(timer);
    }
    const timing = clip.show ?? clipTiming(clip.event);
    const reveal = clip.preview
      ? undefined
      : window.setTimeout(() => setGame(clip.game), delay(timing.reveal));
    const change =
      clip.show &&
      clip.event.outs >= 3 &&
      (clip.preview
        ? clip.event.scenario?.startsWith('Third out')
        : !clip.replay &&
          !clip.game.done &&
          clip.event.side !== clip.game.side);
    const finish = window.setTimeout(() => {
      setClip((current) =>
        current !== clip
          ? current
          : change
            ? { ...clip, change: true }
            : undefined,
      );
    }, delay(timing.end));
    return () => {
      window.clearTimeout(reveal);
      window.clearTimeout(finish);
    };
  }, [clip, settings, teams, pace, playback]);

  function skipClip() {
    if (!clip?.preview && !clip?.replay) stadium?.release(true);
    preview.current = null;
    if (flight.current && !clip) flight.current.skip = true;
    if (flight.current && clip?.pending) {
      const request = flight.current;
      request.skip = true;
      if (!busy) {
        request.input ??= request.decide(clip.event);
        setBusy(true);
        request.resolve(request.input);
      }
    }
    if (clip) {
      if (!clip.pending && !clip.preview) setGame(clip.game);
      setClip(undefined);
    }
  }

  useEffect(() => {
    if (!live || busy || !game || game.done || clip) return;
    const timer = window.setTimeout(
      () => {
        flight.current = {
          before: game,
          decide: (event) =>
            decideSwing(
              settings.teams.map((i) => teams[i]),
              game,
              event,
              settings.seed,
            ),
          resolve: (input) =>
            worker.current?.postMessage({
              mode: 'game',
              settings,
              steps: game.steps + 1,
              inputs: [...inputs.current, input],
            }),
          extended:
            mode.current &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        };
        setBusy(true);
        worker.current?.postMessage({
          mode: 'game',
          settings,
          steps: game.steps + 1,
          inputs: [...inputs.current, { step: game.steps + 1, probe: true }],
        });
      },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 950
        : 440 / pace,
    );
    return () => window.clearTimeout(timer);
  }, [live, busy, game, settings, clip, teams, pace]);
  function restart(next: Settings) {
    setLastTest(undefined);
    setSearch('idle');
    inputs.current = [];
    flight.current = null;
    setClip(undefined);
    if (next.teams.some((team, i) => team !== settings.teams[i]))
      setGame(undefined);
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
  const clubs = useMemo(
    () =>
      settings.teams.map(
        (i) => teams[i] && {
          ...teams[i],
          uniformSeed: settings.seed,
          uniform: settings.uniforms?.[teams[i].id] ?? 'default',
        },
      ),
    [teams, settings.teams, settings.seed, settings.uniforms],
  );
  const stadium = useMemo(
    () => (clubs.every(Boolean) ? new StadiumWorld(clubs) : undefined),
    [clubs],
  );
  const park = teams[settings.park ?? settings.teams[1]];
  const [horizon, setHorizon] = useLocalStorageState(
    'game-horizon',
    horizons[0],
  );
  const [night, setNight] = useLocalStorageState('game-night', false);
  // Replace the mixer if a development update replaces its class.
  const sound = useMemo(() => new StadiumSound(), [StadiumSound]);
  const [audible, setAudible] = useLocalStorageState('game-sound', true);
  useEffect(() => {
    document.addEventListener('visibilitychange', sound.visibility);
    return () => {
      document.removeEventListener('visibilitychange', sound.visibility);
      sound.dispose();
    };
  }, [sound]);
  const onField =
    !!game && !setup && ['game', 'hitter', 'pitcher'].includes(tab);
  useEffect(() => {
    sound.setActive(audible && onField);
  }, [sound, audible, onField]);
  useEffect(() => () => sound.frame(), [sound, tab]);
  const venue = useMemo(
    () =>
      park && {
        ...park,
        venue: settings.genericStadium ? 'Generic stadium' : park.venue,
        horizon,
        night,
      },
    [settings.genericStadium, park, horizon, night],
  );
  const seasonParks =
    settings.park === null
      ? 'Each team hosts at its own park.'
      : `Every game is played at ${venue.venue}.`;
  const disabled =
    busy || !!clip?.pending || (clip?.game ?? game)?.done || live;
  const pitchButton = game && (
    <Button
      variant="outline"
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
      onPointerDownCapture={audible ? sound.unlock : undefined}
      onKeyDownCapture={audible ? sound.unlock : undefined}
      onClickCapture={audible ? sound.unlock : undefined}
      data-expanded={display.expanded}
      className="sim-main mx-auto max-w-6xl px-3 py-4 tabular-nums sm:px-6 sm:py-6"
    >
      <header
        data-ready={!!game}
        className="sim-heading mb-2 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <svg
            viewBox="0 0 48 52"
            aria-hidden
            className="w-10 shrink-0 text-emerald-700 dark:text-emerald-400 sm:w-12"
          >
            <path fill="currentColor" d="M2 2h44v31L24 50 2 33Z" />
            <path
              fill="none"
              stroke="#071729"
              strokeWidth="5"
              d="M12 11v17l12 9 12-9V11M24 11v17"
            />
          </svg>
          <div>
            <h1 className="font-display text-2xl font-black italic leading-none tracking-tight sm:text-3xl">
              Underground{' '}
              <span className="text-emerald-700 dark:text-emerald-400">
                Baseball
              </span>
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {venue?.venue ?? '2023 rosters'} · {settings.temperature}°F ·{' '}
              {settings.wind
                ? Math.abs(settings.wind) +
                  ' mph ' +
                  (settings.wind > 0 ? 'out' : 'in')
                : 'Calm'}
            </p>
          </div>
        </div>
        {!game && display.button}
      </header>
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      {!game && !error && <p role="status">Getting the field ready…</p>}
      {game && (
        <RailTarget.Provider value={setup ? null : rail}>
          <Tabs className="sim-tabs" value={tab} onValueChange={switchView}>
            <div className="sim-rail flex items-center border-b border-slate-200 dark:border-slate-800">
              <TabsList
                aria-label="Game views"
                className="min-w-0 flex-1 border-0"
              >
                {views.map(([value, label]) => (
                  <TabsTrigger
                    value={value}
                    key={value}
                    disabled={busy && value === 'hitter'}
                  >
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
                  aria-label="Switch game view"
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                  value={tab}
                  onChange={(e) => switchView(e.target.value)}
                >
                  {views.map(([value, label]) => (
                    <option
                      key={value}
                      disabled={busy && value === 'hitter'}
                      value={value}
                    >
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex shrink-0 items-center gap-0.5 pl-1">
                <label
                  title={
                    'Presentation · ' +
                    (broadcast ? 'Broadcast' : 'Fast play') +
                    ' · applies to the next play'
                  }
                  className={
                    'sim-presentation relative flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold hover:bg-slate-500/20 focus-within:ring-2 ' +
                    (broadcast ? 'text-emerald-500' : '')
                  }
                >
                  <Tv size={17} />
                  <span className="hidden xl:inline">
                    {broadcast ? 'Broadcast' : 'Fast play'}
                  </span>
                  <select
                    aria-label="Presentation"
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    value={broadcast ? 'Broadcast' : 'Fast play'}
                    onChange={(e) =>
                      setBroadcast(e.target.value === 'Broadcast')
                    }
                  >
                    <option>Fast play</option>
                    <option>Broadcast</option>
                  </select>
                </label>
                <Button
                  variant="ghost"
                  className="size-10 px-0"
                  title={
                    audible ? 'Mute stadium sounds' : 'Enable stadium sounds'
                  }
                  aria-label="Stadium sounds"
                  aria-pressed={audible}
                  onClick={() => {
                    if (!audible) sound.unlock();
                    setAudible(!audible);
                  }}
                >
                  {audible ? <Volume2 size={17} /> : <VolumeX size={17} />}
                </Button>
                <label
                  title={'Background · ' + horizon}
                  className="relative grid size-10 place-items-center rounded-lg hover:bg-slate-500/20 focus-within:ring-2"
                >
                  <Mountain size={17} />
                  <select
                    aria-label="Stadium background"
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    value={horizon}
                    onChange={(e) => setHorizon(e.target.value as Horizon)}
                  >
                    {horizons.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <Button
                  variant="ghost"
                  className="size-10 px-0"
                  title={night ? 'Switch to day' : 'Switch to night'}
                  aria-label="Night game"
                  aria-pressed={night}
                  onClick={() => setNight(!night)}
                >
                  {night ? (
                    <Moon className="text-amber-300" size={17} />
                  ) : (
                    <Sun size={17} />
                  )}
                </Button>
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
                    if (display.root.current)
                      display.root.current.scrollTop = 0;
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
                  broadcast={broadcast}
                  sound={sound}
                  game={game}
                  clubs={clubs}
                  venue={venue}
                  settings={settings}
                  inputs={inputs.current}
                  commit={commit}
                  reset={() =>
                    restart({ ...settings, seed: freshSeed(settings.seed) })
                  }
                />
              )}
            </TabsContent>
            <TabsContent value="game" className="sim-game space-y-3">
              {/* <Scoreboard game={game} clubs={clubs} /> */}
              <div className="sim-game-actions flex flex-wrap items-center gap-2">
                <Button
                  disabled={disabled || !!clip}
                  onClick={() => {
                    setSetup(false);
                    setTab('hitter');
                  }}
                >
                  <Gamepad2 size={17} /> Step up to bat
                </Button>
                {!display.expanded && pitchButton}
                <label className="relative inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-emerald-500 has-[:disabled]:opacity-40 dark:border-slate-700">
                  <FastForward size={16} /> Fast-forward{' '}
                  <ChevronDown size={14} />
                  <select
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    aria-label="Fast-forward"
                    value=""
                    disabled={disabled}
                    onChange={(e) => {
                      const current = clip?.game ?? game;
                      const choice = e.target.value;
                      skipClip();
                      send({
                        mode: 'game',
                        settings,
                        ...(choice === 'pa'
                          ? { pa: current.pa + 1 }
                          : choice === 'half'
                            ? { throughHalf: 2 * current.inning + current.side }
                            : {}),
                      });
                    }}
                  >
                    <option disabled value="">
                      Fast-forward to…
                    </option>
                    <option value="pa">End of at-bat</option>
                    <option value="half">End of half-inning</option>
                    <option value="game">End of game</option>
                  </select>
                </label>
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
                    setSearch('idle');
                  }}
                >
                  <FlaskConical size={15} /> Test plays
                </Button>
                <Button
                  disabled={busy}
                  variant="ghost"
                  onClick={() =>
                    restart({ ...settings, seed: freshSeed(settings.seed) })
                  }
                >
                  <RotateCcw size={15} />
                  Reset
                </Button>
              </div>
              {testing && (
                <>
                  <TestPlays
                    key={park.id}
                    showFence={showFence}
                    setShowFence={setShowFence}
                    weather={{ wind: settings.wind, temperature: settings.temperature, altitude: park.elevation ?? 0 }}
                    batsLeft={matchup(clubs, { ...game, side: testSide }).batsLeft}
                    side={testSide}
                    changeSide={setTestSide}
                    disabled={busy || live || (!!clip && !clip.preview)}
                    searching={search === 'pending'}
                    clearMessage={() => setSearch('idle')}
                    last={lastTest?.event}
                    close={() => {
                      if (clip?.preview) skipClip();
                      setTesting(false);
                    }}
                    generate={(query, replay, windup, pitcherSide) => {
                      setSearch('pending');
                      preview.current = {
                        game,
                        replay,
                        side: testSide,
                        windup,
                        pitcherSide,
                      };
                      setClip(undefined);
                      send({
                        mode: 'preview',
                        settings: {
                          ...settings,
                          seed: query.lab ? settings.seed : freshSeed(settings.seed),
                          ...(query.lab && {
                            leadoff: game.sides.map(s => s.order[s.current]),
                            starters: game.sides.map(s => s.pitcher),
                          }),
                        },
                        query,
                        previous: lastTest && pitchKey(lastTest.event),
                      });
                    }}
                    replay={(replay, windup, pitcherSide) => {
                      setSearch('idle');
                      if (!lastTest) return;
                      const event = previewMatchup(
                        game,
                        lastTest.event,
                        testSide,
                      );
                      setClip({
                        ...lastTest,
                        event,
                        show:
                          broadcast || event.scenario?.startsWith('Third out')
                            ? program(event)
                            : undefined,
                        replay,
                        windupCamera: windup && pitcherSide,
                        ...testStart(
                          replay,
                          !!(mode.current && event.changed && !windup),
                          windup,
                        ),
                      });
                    }}
                  />
                  {search === 'miss' && (
                    <p
                      role="alert"
                      className="text-sm text-amber-700 dark:text-amber-300"
                    >
                      No match in 320 simulated games. Try another sample or
                      clear a filter.
                    </p>
                  )}
                </>
              )}
              <div className="sim-game-scene grid items-start gap-3 lg:grid-cols-[2.05fr_1fr]">
                <PitchScene
                  showFence={testing && showFence && (!clip || !!clip.preview)}
                  auto={live}
                  now={playback.now}
                  pace={pace}
                  changePace={(next) => {
                    playback.setRate(next);
                    setPace(next);
                  }}
                  world={stadium!}
                  finishChange={finishChange}
                  sound={sound}
                  action={display.expanded ? pitchButton : null}
                  game={game}
                  clubs={clubs}
                  venue={venue}
                  clip={clip}
                  seekTest={(seconds) => {
                    if (!clip?.preview || clip.change) return;
                    if (seconds !== undefined) setClip({ ...clip, pausedAt: seconds });
                    else if (clip.pausedAt !== undefined) {
                      const start = playback.now() - clip.pausedAt * 1000 / clipRate(clip);
                      setClip({ ...clip, start, pausedAt: undefined });
                    }
                  }}
                  disabled={busy || live}
                  skip={skipClip}
                  replay={() => {
                    const event = game.events.slice().reverse().find(animated);
                    if (event)
                      setClip({
                        game,
                        event,
                        start: playback.now(),
                        replay: true,
                      });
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
                        send(
                          mode === 'season'
                            ? { mode, settings }
                            : { mode, settings, games },
                        )
                      }
                    >
                      {busy
                        ? 'Simulating…'
                        : mode === 'season'
                          ? 'Run season'
                          : 'Run benchmark'}
                    </Button>
                  </div>
                </Card>
                {reports[mode] && (
                  <Results report={reports[mode]} teams={teams} />
                )}
              </TabsContent>
            ))}
          </Tabs>
        </RailTarget.Provider>
      )}
      {!display.expanded && (
        <footer className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
          <a
            className="underline"
            href="https://sketchfab.com/3d-models/simple-bat-5a82c01f6d284e3089b8c0069cb8773f"
          >
            Simple Bat
          </a>{' '}
          by Blender3D ·{' '}
          <a
            className="underline"
            href="https://creativecommons.org/licenses/by/4.0/"
          >
            CC BY 4.0
          </a>{' '}
          · Rescaled and converted for the game
        </footer>
      )}
    </main>
  );
}
