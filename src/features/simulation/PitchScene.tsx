import { useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw, Video, SkipForward, Focus } from 'lucide-react';
import { cameras, createBroadcast, initialOrbit, inspectOrbit, type Camera } from './broadcast';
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
import { getTeamColorPalette } from '../../utils/teamColors.js';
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

export interface Clip {
  game: Game;
  event: Play;
  start: number;
  replay: boolean;
  preview?: boolean;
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

function ScoreBug({ game, clubs }: { game: Game; clubs: Team[] }) {
  return (
    <div
      aria-hidden="true"
      className="hidden shrink-0 overflow-hidden rounded-md bg-slate-950/90 text-[11px] font-bold tabular-nums shadow sm:flex"
    >
      {clubs.map((team, i) => (
        <div
          key={team.id}
          className="min-w-12 border-t-[3px] px-2 py-1 text-center"
          style={{ borderColor: getTeamColorPalette(team.id).primary }}
        >
          <div className="text-slate-300">{team.code}</div>
          <div className="text-base leading-tight">{game.sides[i].score}</div>
        </div>
      ))}
      <div className="flex min-w-[78px] flex-col items-center justify-center bg-slate-100 px-2 text-slate-950">
        <span>{game.done ? 'FINAL' : (game.side ? '▼ ' : '▲ ') + game.inning}</span>
        {!game.done && (
          <span>
            {game.balls}–{game.strikes} · {game.outs} out
            {game.outs === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </div>
  );
}

export default function PitchScene({
  action,
  game,
  clubs,
  venue,
  clip,
  replay,
  skip,
  disabled,
}: {
  action: React.ReactNode;
  game: Game;
  clubs: Team[];
  venue: Team;
  clip?: Clip;
  replay: () => void;
  skip: () => void;
  disabled: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const celebration = useRef<HTMLCanvasElement>(null);
  const callText = useRef<HTMLDivElement>(null);
  const renderer = useRef<ReturnType<typeof createBroadcast>>(null);
  const [camera, setCamera] = useState<Camera>('Broadcast');
  useLayoutEffect(() => {
    if (clip)
      canvas.current?.parentElement?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
  }, [clip]);
  const isolated = camera === 'Pitcher only';
  const free = camera === 'Free camera';
  const [fallback, setFallback] = useState(false);
  const [away, home] = clubs;
  const background = useRef<HTMLCanvasElement | null>(null);
  const last = game.events.at(-1);
  const event = clip?.event ?? (game.done ? last : undefined);
  const { side, pitcher, pitcherIndex, batter, southpaw, batsLeft } = matchup(clubs, game, event);
  const cameraHome = free ? inspectOrbit(batsLeft) : initialOrbit;
  const controls = usePitchOrbit(canvas, isolated || free, cameraHome, true, () =>
    renderer.current?.focus.toArray(),
  );
  const motion = motionFor(pitcher.id);
  const fielding = clubs[1 - side],
    batting = clubs[side];
  const result = clip ? (!clip.preview && clip.game === game ? clip.event : undefined) : last;
  const canReplay = game.events.some(animated);
  function switchCamera(angle: Camera) {
    setCamera(angle);
    controls.set(angle === 'Free camera' ? inspectOrbit(batsLeft) : initialOrbit);
    canvas.current?.focus({ preventScroll: true });
  }
  const stopLabel = clip?.preview ? 'End test' : clip?.replay ? 'End replay' : 'Skip';
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const broadcast = createBroadcast(canvas.current, venue, [away, home]);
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
  }, [venue, away, home]);
  useLayoutEffect(() => {
    const engine = renderer.current;
    const plan = groundPlay(clip?.event);
    const focus = basePlan(clip?.event)?.focus;
    const duration = clip ? clipTiming(clip.event).end : 0;
    const call = celebration.current?.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const c = engine ? null : canvas.current?.getContext('2d');
    const bg = background.current;
    c?.setTransform(1.5, 0, 0, 1.5, 0, 0);
    let frame = 0;
    const draw = () => {
      const elapsed = clip ? ((performance.now() - clip.start) * clipRate(clip)) / 1000 : 0;
      if (engine)
        engine.draw(
          side,
          southpaw,
          batsLeft,
          clip?.event,
          elapsed,
          camera,
          motion,
          controls.orbit,
          game.bases,
          false,
          1,
          undefined,
          false,
          batter.id,
        );
      else if (c && bg)
        scene(c, bg, fielding, batting, side, southpaw, batsLeft, clip?.event, elapsed, motion);
      if (call && clip?.event.pitch) drawHomeRun(call, clip.event.pitch, elapsed, reduced);
      if (callText.current && clip && (clip.event.fielding || plan || focus)) {
        const seconds = elapsed - (clip.event.pitch ? arrival(clip.event.pitch) : 0);
        const caption = clip.event.fielding
          ? liveCaption(clip.event, seconds)
          : plan
            ? fieldCaption(plan, seconds)
            : baseCaption(focus!, seconds);
        if (callText.current.textContent !== caption) {
          callText.current.textContent = caption;
          callText.current.dataset.call = caption.startsWith('OUT')
            ? 'out'
            : caption.startsWith('SAFE') || caption === 'Run scores'
              ? 'safe'
              : 'play';
        }
      }
      if (clip && elapsed < duration) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [
    venue,
    fielding,
    batting,
    batter.id,
    side,
    southpaw,
    batsLeft,
    clip,
    camera,
    motion,
    controls.orbit,
    game.bases,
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
            {free && (
              <RailButton
                label="Follow ball"
                icon={Focus}
                pressed={!!controls.orbit.followBall}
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
            (isolated || free ? ' touch-none cursor-grab active:cursor-grabbing' : '')
          }
          tabIndex={isolated || free ? 0 : undefined}
          role="img"
          aria-label={
            isolated
              ? 'Pitcher only. Drag or use arrow keys to rotate. Scroll to zoom.'
              : `${southpaw ? 'Left' : 'Right'}-handed pitcher, ${batsLeft ? 'left' : 'right'}-handed batter and catcher at ${venue.venue}. ${fallback ? 'Center field' : camera} view.`
          }
        />
        {(isolated || free) && (
          <div className="sim-desktop absolute right-2 top-12 sm:right-3">
            <OrbitButtons controls={controls} home={cameraHome} />
            {free && (
              <div className="mt-1 rounded-md bg-slate-950/80 p-1 text-center text-[10px] text-white">
                WASD move · Q/E height · F follow
              </div>
            )}
          </div>
        )}
        {!isolated &&
          (clip?.event.fielding || groundPlay(clip?.event) || basePlan(clip?.event)?.focus) && (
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
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 text-xs text-white sm:p-3">
          {fallback ? (
            <span className="rounded-md bg-slate-950/85 px-2 py-1" title="3D views require WebGL 2">
              2D view
            </span>
          ) : (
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
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2 text-xs text-white sm:p-3">
          <div
            role="status"
            className="flex flex-wrap items-center gap-x-2 rounded-md bg-slate-950/85 px-2.5 py-1.5 font-semibold"
          >
            <span className="flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              {clip?.preview
                ? 'Test · ' + previewLabel(clip.event) + (clip.replay ? ' · ½×' : '')
                : clip?.replay
                  ? 'Replay · ½×'
                  : (result?.result ??
                    (clip
                      ? clip.event.fielding || groundPlay(clip.event) || basePlan(clip.event)?.focus
                        ? 'Live'
                        : 'Pitching…'
                      : 'Ready'))}
            </span>
            {result?.pitch && (
              <span className="text-slate-200">
                {result.pitch.kind} · {result.pitch.mph.toFixed(1)} mph
              </span>
            )}
          </div>
          <ScoreBug game={game} clubs={clubs} />
        </div>
      </div>
      <div className="sim-lineup flex flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white sm:px-4">
        {action}
        {!fallback && (isolated || free) && (
          <MobileTools label="Camera options">
            <OrbitButtons controls={controls} home={cameraHome} />
            <p className="mt-1 text-center">
              Drag to rotate · Pinch to zoom
              {free ? ' · Two fingers to pan' : ''}
            </p>
          </MobileTools>
        )}
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Pitching · {southpaw ? 'LHP' : 'RHP'} ·{' '}
            {game.sides[1 - side].pitchers[pitcherIndex].pitches} P
          </div>
          {pitcher.name}
        </div>
        <div className="ml-auto text-right">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
            At bat · {batsLeft ? 'LHB' : 'RHB'} · {batting.code}
          </div>
          {batter.name}
        </div>
      </div>
    </section>
  );
}
