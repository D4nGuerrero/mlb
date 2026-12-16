import { noDoubt } from './motion.ts';
import type { Game, Play, Settings } from './types';

export const testPlays = [
  'Groundout',
  '6–3 groundout',
  'Close out',
  'Infield single',
  'Flyout',
  'Single',
  'Double',
  'Triple',
  'First to third',
  'Tag up',
  'Stolen base',
  'Caught stealing',
  'Home run',
  'Foul',
  'Swinging strike',
] as const;
export const defensePlays = [
  'High fly to left',
  'Diving catch',
  'Sliding stop',
  'Wall catch',
  'Cutoff relay',
  'Double play',
  'Out at home',
] as const;
const groundouts = {
  '5–3 groundout': 0,
  '6–3 groundout': 1,
  '4–3 groundout': 2,
  '3U groundout': 3,
};
export type TestPlay =
  | (typeof testPlays)[number]
  | (typeof defensePlays)[number]
  | keyof typeof groundouts;

export const situations = {
  Contact: [
    'Any ball in play',
    'Single',
    'Double',
    'Triple',
    'Home run',
    'No-doubt home run',
    'Groundout',
    'Flyout',
    'Lineout',
  ],
  Fielding: [
    'Any fielding play',
    'Close out',
    'Infield single',
    'Double play',
    'Diving catch',
    'Sliding stop',
    'Wall catch',
    'Cutoff relay',
    'High fly to left',
    'Groundout',
    '5–3 groundout',
    '6–3 groundout',
    '4–3 groundout',
    '3U groundout',
    '3–1 groundout',
    '3–6–1 double play',
  ],
  Running: [
    'Play at home',
    'Safe at home',
    'Out at home',
    'Tag up',
    'First to third',
    'Stolen base',
    'Caught stealing',
  ],
  Pitch: [
    'Any pitch',
    'Around the horn',
    'Third out · Strikeout with RISP',
    'Third out · Fielding play',
    'Pitching change',
    'Foul',
    'Swinging strike',
    'Called strike',
    'Ball',
  ],
} as const;
export type Situation = (typeof situations)[keyof typeof situations][number];
export const fielders = ['3B', 'SS', '2B', '1B', 'LF', 'CF', 'RF', 'C', 'P'];
export interface PlaySearch {
  lab?: import('./types').BatInput['lab'];
  situation: Situation;
  direction?: 'Left' | 'Center' | 'Right';
  trajectory?: 'Ground' | 'Line drive' | 'Fly ball';
  bases?: 'Empty' | 'Occupied' | 'Scoring position' | 'Loaded';
  fielder?: string;
  speed?: 'Below 85' | '85–94' | '95+';
  location?: 'High' | 'Middle' | 'Low';
}

export function spraySide(spray: number) {
  return spray < -15 ? 'Left' : spray > 15 ? 'Right' : 'Center';
}

export function previewLabel(event: Play) {
  const result = event.running || event.result || event.pitch?.call || 'Pitch';
  if (event.fielding?.throws.at(-1)?.bag === 4 && event.paths.some((r) => r.to === 4 && !r.out))
    return 'Safe at home · ' + result;
  return result;
}

function matchesSearch(e: Play, q: PlaySearch) {
  const p = e.pitch;
  if (!p) return false;
  const f = p.flight;
  if (q.direction && (!f || spraySide(f.spray) !== q.direction)) return false;
  if (
    q.trajectory &&
    (!f || (f.angle < 10 ? 'Ground' : f.angle < 25 ? 'Line drive' : 'Fly ball') !== q.trajectory)
  )
    return false;
  if (q.fielder && (!e.fielding || fielders[e.fielding.zone] !== q.fielder)) return false;
  if (q.location && (p.z < 2.1 ? 'Low' : p.z > 2.9 ? 'High' : 'Middle') !== q.location)
    return false;
  if (q.speed && (p.mph < 85 ? 'Below 85' : p.mph < 95 ? '85–94' : '95+') !== q.speed) return false;
  if (q.bases) {
    const runners = e.paths.filter((r) => r.from > 0);
    if (q.bases === 'Empty' && runners.length) return false;
    if (q.bases === 'Occupied' && !runners.length) return false;
    if (q.bases === 'Loaded' && runners.length !== 3) return false;
    if (q.bases === 'Scoring position' && !runners.some((r) => r.from >= 2)) return false;
  }
  switch (q.situation) {
    case 'Third out · Strikeout with RISP':
      return (
        e.outs === 3 && e.result === 'Strikeout' && !e.running && e.paths.some((r) => r.from >= 2)
      );
    case 'Third out · Fielding play':
      return e.outs === 3 && !!e.fielding;
    case 'Around the horn':
      return (
        e.result === 'Strikeout' && !e.running && e.outs < 3 && !e.paths.some((r) => r.from > 0)
      );
    case 'Pitching change':
      return e.changed;
    case 'Any pitch':
      return true;
    case 'Any ball in play':
      return !!f;
    case '3–1 groundout':
      return e.result === 'Groundout' && e.fielding?.zone === 3 && e.fielding.throws[0]?.zone === 8;
    case '3–6–1 double play':
      return (
        e.result === 'Double play' &&
        e.fielding?.zone === 3 &&
        e.fielding.throws[0]?.zone === 1 &&
        e.fielding.throws[1]?.zone === 8
      );
    case 'Any fielding play':
      return !!e.fielding;
    case 'Play at home':
    case 'Safe at home':
      return (
        e.fielding?.throws.at(-1)?.bag === 4 &&
        e.paths.some((r) => r.to === 4 && (q.situation === 'Play at home' || !r.out))
      );
    case 'No-doubt home run':
      return noDoubt(p);
    case 'Lineout':
      return e.result === 'Lineout';
    case 'Ball':
    case 'Called strike':
    case 'Foul':
    case 'Swinging strike':
      return p.call === q.situation;
    default:
      return matchesScenario(e, q.situation);
  }
}

// Randomize the starting game in the UI, then keep the search reproducible.
// An expected miss is a normal response, not a failed WASM worker.
export function findPreview(
  settings: Settings,
  query: PlaySearch,
  simulate: (config: Settings) => Game,
  previous?: string,
) {
  for (let i = 0; i < 320; i++) {
    const seed = (settings.seed + Math.imul(i + 1, 0x9e3779b9)) >>> 0;
    const { events } = simulate({ ...settings, seed });
    const start = seed % events.length;
    for (let j = 0; j < events.length; j++) {
      const event = events[(start + j) % events.length];
      if (!matchesSearch(event, query) || pitchKey(event) === previous) continue;
      return { ...event, scenario: query.situation };
    }
  }
  return null;
}

export function pitchKey(event: Play) {
  const p = event.pitch;
  return [p?.kind, p?.mph, p?.x, p?.z].join('/');
}

export function playResult(test: TestPlay) {
  if (test === 'Tag up') return 'Sacrifice fly';
  if (test === 'Infield single' || test === 'First to third') return 'Single';
  if (test in groundouts || test === 'Close out') return 'Groundout';
  return test;
}

function matchesScenario(e: Play, test: TestPlay) {
  if (!e.pitch) return false;
  const play = e.fielding;
  if (test === 'High fly to left')
    return play?.zone === 4 && play.air && (e.pitch.flight?.hang ?? 0) >= 6;
  if (test === 'Diving catch') return play?.style === 'dive';
  if (test === 'Sliding stop') return play?.style === 'slide';
  if (test === 'Wall catch') return play?.style === 'wall';
  if (test === 'Cutoff relay') return play?.throws[0]?.bag === 0;
  if (test === 'Stolen base' || test === 'Caught stealing')
    return e.running === (test === 'Stolen base' ? 'Stole second' : test);
  if (e.running || e.result !== playResult(test)) return false;
  if (test === 'Tag up') return e.paths.some((r) => r.from === 3 && r.to === 4);
  if (test === 'First to third')
    return e.paths.some((r) => r.from === 1 && r.to === 3) && (e.pitch.flight?.distance ?? 0) > 100;
  const f = e.pitch.flight;
  if (test === 'Home run') return f?.homer;
  if (test === playResult(test)) return true;
  if (play) {
    if (test === 'Infield single') return !play.air && (play.zone < 4 || play.zone >= 7);
    if (test === 'Close out') return play.first > play.call && play.first - play.call < 0.15;
    if (test === '3U groundout') return play.zone === 3 && play.solo;
    if (test in groundouts) return play.zone === groundouts[test as keyof typeof groundouts];
  }
  if (!f || f.angle >= 7 || f.spray < -23 || f.spray > -4) return false;
  if (test === '6–3 groundout') return f.ev >= 70;
  return f.ev <= 80 && f.distance < 90;
}

// The engine is stateless across requests. Search independent, repeatable games
// in this park for a real pitch and trajectory without advancing the live seed.
export function examplePlay(
  settings: Settings,
  result: TestPlay,
  simulate: (config: Settings) => Game,
): Play {
  const limit =
    result === 'Triple' || result === 'Out at home' || result === 'High fly to left' ? 320 : 80;
  for (let i = 0; i < limit; i++) {
    const seed = (settings.seed + Math.imul(i + 1, 0x9e3779b9)) >>> 0;
    const { events } = simulate({ ...settings, seed });
    const match = events.find((e) => matchesScenario(e, result));
    if (match) return { ...match, scenario: result };
  }
  throw new Error('No ' + result.toLowerCase() + ' found in the sample games at these settings.');
}

export function previewMatchup(game: Game, sample: Play, side = game.side): Play {
  const { sides } = game;
  const { order, current } = sides[side];
  const batter = order[current];
  // A saved scenario can come from a different lineup. Use the preceding
  // hitters on this card so a runner never duplicates the batter or on-deck hitter.
  const runners = sample.paths.filter((r) => r.from > 0).sort((a, b) => a.from - b.from);
  return {
    ...sample,
    side,
    batter,
    paths: sample.paths.map((r) => ({
      ...r,
      id:
        r.from === 0
          ? batter
          : order[(current + order.length - 1 - runners.indexOf(r)) % order.length],
    })),
    pitcher: sides[1 - side].pitcher,
  };
}
