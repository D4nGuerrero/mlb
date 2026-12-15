import { returnPlan } from './between.ts';
import { arrival, clamp, seatsTime, flightRate, fenceTime } from './motion.ts';
import { basePlan, playback, type Route } from './baserunning.ts';
import { clipTiming } from './infield.ts';
import type { Play } from './types';

export type Shot =
  | 'live'
  | 'toss'
  | 'receive'
  | 'phone'
  | 'bullpen'
  | 'salute'
  | 'runner'
  | 'bench'
  | 'opponents'
  | 'mound'
  | 'swing'
  | 'defense'
  | 'home'
  | 'return'
  | 'walkup';
export type Program = ReturnType<typeof program>;
export const walkTime = 6.15;
export const callTime = 6.2;

// The first hitter of a half inning has no previous teammate to introduce him.
// His walk can be underway while the bullpen answers a pitching change.
export function openingProgram(event: Play): Program {
  const base = program(event);
  return {
    ...base,
    announce: event.changed ? -3.05 : -walkTime + 0.4,
    toss: undefined,
    frame(time, direct) {
      const frame = base.frame(time, direct);
      if (time >= 0) return frame;
      return {
        ...frame,
        shot: direct && (!event.changed || time >= -1.85) ? 'walkup' : frame.shot,
        approach: clamp((time + walkTime) / 5.8),
      };
    },
  };
}

// Times use the live game clock. Replays only rewind the picture, so a cut
// cannot re-score a play, restart a roar or interrupt an announcement.
export function program(event: Play, final = false) {
  const { reveal, end } = clipTiming(event);
  const p = event.pitch;
  const at = p ? arrival(p) : 0;
  const contact = at + (p?.impact?.time ?? 0);
  const paths = basePlan(event);
  const batter = paths?.routes.find((r) => !r.from);
  const homer = !!p?.flight?.homer && !!batter;
  // Keep full hang time in the extended broadcast, using the same trajectory.
  const rate = homer ? flightRate(p!) : 1;
  const landing = homer ? contact + (seatsTime(p!) - contact) * rate : Infinity;
  const fence = homer ? contact + (fenceTime(p!) - at) * rate : Infinity;
  const score = paths?.routes.filter((r) => r.to === 4 && !r.out) ?? [];
  const duration = homer ? clamp(24 + (27 - batter!.speed / 0.61) * 0.37, 22, 26) : 0;
  const pace = homer ? batter!.touch / duration : 1;
  const runnerTime = (route: Route, time: number) =>
    homer ? playback(route, (time - contact) * pace) : time - at;
  const touch = (route: Route) => (homer ? contact + route.touch / pace : at + route.touch);
  const home = Math.max(0, ...score.map(touch));
  const field = event.fielding;
  const toss = !final ? returnPlan(event) : undefined;
  const extra =
    !!field &&
    !field.bobble &&
    (field.style === 'dive' || field.style === 'wall' || field.style === 'slide') &&
    (event.paths.some((r) => r.out) ||
      ['Flyout', 'Lineout', 'Groundout', 'Double play', 'Sacrifice fly'].includes(event.result));
  const hit = !!batter && !batter.out && !!p?.flight;
  const bigHit = hit && (event.runs > 0 || batter!.to > 1);
  const completed =
    !!p?.flight ||
    ['Strikeout', 'Walk', 'Intentional walk', 'Hit by pitch', 'Catcher interference'].includes(
      event.result,
    );
  const next = completed && event.outs < 3 && !final;
  const roll = homer ? contact + duration : end;
  const highlight = !homer && (extra || bigHit);
  const replayLength = highlight ? 3.2 : 0;
  // The on-deck hitter reacts to the play, independent of who is on camera.
  // Stay clear of a live play at home. On awards the runner can still be
  // jogging to first when the next hitter steps in.
  const walkStart = !next
    ? Infinity
    : homer
      ? home + 0.8
      : !p?.flight
        ? Math.max(at + 0.9, reveal + 0.25, home ? home + 0.8 : 0)
        : Math.max(reveal + 0.25, end - 0.45, home ? home + 0.8 : 0);
  const steal = paths?.focus?.steal && event.outs < 3 && !final;
  const finish = Math.max(
    steal ? end + 2.65 : 0,
    toss ? at + toss.end : 0,
    roll + (p?.flight || extra ? 1.9 : 0) + replayLength,
    home ? home + 6.28 : 0,
    next ? walkStart + walkTime : 0,
  );

  // Cut away after the shortstop receives the ball. Pick up the relay
  // again as the first baseman prepares the last throw to the pitcher.
  const horn = toss?.horn ? toss.legs : undefined;
  const showHitter = horn
    ? at + horn[1].caught + 0.14
    : !p?.flight && !home
      ? Math.max(walkStart + 1.3, toss ? at + toss.end : 0, batter ? at + 4.35 : 0)
      : Math.max(walkStart + 1.3, roll + replayLength + 1.25, home ? home + 4.48 : 0);
  const showMound = horn ? at + horn.at(-1)!.release - 0.35 : Infinity;
  const opposing = (event.inning + event.batter + event.runs) % 3 !== 0;
  const winningSide =
    hit ||
    event.runs ||
    ['Walk', 'Intentional walk', 'Hit by pitch', 'Catcher interference'].includes(event.result)
      ? event.side
      : 1 - event.side;
  const reaction = homer ? contact + 0.4 : field ? at + field.call : reveal;
  function frame(time: number, direct: boolean) {
    let shot: Shot = 'live';
    let picture = time;
    const u = time - contact;
    if (event.changed && time < 0) shot = time < -3.3 ? 'phone' : 'bullpen';
    else if (time >= showMound) shot = 'receive';
    else if (next && time >= showHitter) shot = 'walkup';
    else if (toss && time > at + (toss.fresh ? 0.85 : 0.29) && time <= at + toss.end) shot = 'toss';
    else if (homer) {
      if (time >= roll + 0.65) shot = 'return';
      else if (time >= roll - 2.75) shot = 'home';
      else if (u >= 16.6) shot = 'runner';
      else if (u >= 13.4) {
        shot = 'swing';
        picture = contact - 0.265 + (u - 13.4) * 0.21;
      } else if (u >= 11.15) shot = opposing ? 'opponents' : 'mound';
      else if (u >= 8.7) shot = 'bench';
      else if (time >= landing + 1.27) shot = 'runner';
    } else if (time >= end) {
      if (highlight && time < end + replayLength) {
        const defense = extra;
        shot = defense ? 'defense' : 'swing';
        picture = defense
          ? Math.max(
              contact + 0.01,
              at + Math.max(0.95, field!.pickup) - 0.84 + (time - end) * 0.42,
            )
          : contact - 0.265 + (time - end) * 0.21;
      } else if (home && time > home + 0.65 && time < home + 6.26) shot = 'return';
      else if (hit && batter!.to < 4) shot = 'salute';
      else if (extra) shot = 'bench';
    }
    if (!direct) {
      picture = time;
      shot = 'live';
    }
    // A slow-motion insert shows the historical field. On return, sample
    // every actor at the current instant, even if the camera missed a cue.
    const benchAge = !(highlight || homer || event.runs)
      ? -1
      : homer && picture >= contact + 8.2
        ? (picture - contact - 8.2) * 0.64
        : picture - reaction;
    return {
      shot,
      picture,
      benchAge,
      approach: picture >= walkStart ? clamp((picture - walkStart) / 5.8) : -1,
    };
  }
  return {
    frame,
    toss,
    // A live handoff does not depend on whether a camera showed the replay.
    dead: event.outs >= 3 ? finish : homer || home ? Math.max(end, home + 4.4) : end,
    saluteAt: end + replayLength,
    landing,
    fence,
    reveal: homer ? fence : reveal,
    end: finish,
    announce: walkStart + (horn ? 0.65 : 0.3),
    winningSide,
    reaction,
    runnerTime,
    touch,
    home,
    duration,
    homer,
  };
}

export function broadcastLabel(shot: Shot, name?: string) {
  if (shot === 'walkup') return 'Now batting · ' + name;
  if (shot === 'phone' || shot === 'bullpen') return 'Pitching change';
  if (shot === 'swing') return 'Replay · Swing';
  if (shot === 'defense') return 'Replay · Defense';
  return '';
}
