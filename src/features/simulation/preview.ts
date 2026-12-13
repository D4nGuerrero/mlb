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
export type TestPlay = (typeof testPlays)[number];

export function playResult(test: TestPlay) {
  if (test === 'Tag up') return 'Sacrifice fly';
  if (test === 'Infield single' || test === 'First to third') return 'Single';
  if (test === '6–3 groundout' || test === 'Close out') return 'Groundout';
  return test;
}

function matchesScenario(e: Play, test: TestPlay) {
  if (!e.pitch) return false;
  if (test === 'Stolen base' || test === 'Caught stealing')
    return e.running === (test === 'Stolen base' ? 'Stole second' : test);
  if (e.running || e.result !== playResult(test)) return false;
  if (test === 'Tag up') return e.paths.some((r) => r.from === 3 && r.to === 4);
  if (test === 'First to third')
    return e.paths.some((r) => r.from === 1 && r.to === 3) && (e.pitch.flight?.distance ?? 0) > 100;
  const f = e.pitch.flight;
  if (test === 'Home run') return f?.homer;
  if (test === playResult(test)) return true;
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
  for (let i = 0; i < 64; i++) {
    const seed = (settings.seed + Math.imul(i + 1, 0x9e3779b9)) >>> 0;
    const { events } = simulate({ ...settings, seed });
    const match = events.find((e) => matchesScenario(e, result));
    if (match) return { ...match, scenario: result };
  }
  throw new Error('No ' + result.toLowerCase() + ' found in the sample games at these settings.');
}

export function previewMatchup(game: Game, sample: Play): Play {
  const { side, sides } = game;
  const batter = sides[side].order[sides[side].current];
  return {
    ...sample,
    side,
    batter,
    paths: sample.paths.map((r) => (r.from === 0 ? { ...r, id: batter } : r)),
    pitcher: sides[1 - side].pitcher,
  };
}
