import type { Difficulty } from './difficulty';

export interface Person {
  power?: number;
  miss?: number;
  pull?: number;
  loft?: number;
  swing?: [number, number];
  id: number;
  name: string;
  hand: string;
}
export interface Team {
  uniformSeed?: number;
  uniform?: 'default' | 'tex-home-alt' | 'tex-home-alt-2' | 'tex-home-alt-3' | 'tex-road' | 'nyy-home' | 'nyy-road';
  horizon?: import('./scenery').Horizon;
  night?: boolean;
  id: number;
  name: string;
  code: string;
  venue: string;
  park: number[];
  wall?: number[];
  elevation?: number;
  bats: Person[];
  arms: (Person & {
    pitches: (Pick<Pitch, 'kind' | 'mph' | 'spin' | 'dx' | 'dz'> & { native: boolean })[];
  })[];
}
export interface Settings {
  seed: number;
  teams: number[];
  park: number | null;
  genericStadium?: boolean;
  uniforms?: Record<number, Team['uniform']>;
  leadoff: number[];
  starters: number[];
  temperature: number;
  wind: number;
  aggression: number;
  hook: number;
  extras_runner: boolean;
  shift: number;
}
export interface Flight {
  ev: number;
  angle: number;
  spray: number;
  distance: number;
  hang: number;
  path: [number, number][];
  fence: number;
  wall_height?: number;
  crossing_height?: number;
  homer: boolean;
}
export type Vec3 = [number, number, number];
export type StickKey = [clock: number, pose: number, x: number, y: number, tilt: number];
export interface Aim {
  tempo?: number;
  track?: StickKey[];
  checked?: boolean;
  tilt?: number;
  x: number;
  y: number;
  offset: number;
  rate?: number;
}
export interface BatInput {
  lab?: {
    side: number; ev: number; angle: number; spray: number;
    rpm?: number; altitude: number; height: number;
    wind: number; temperature: number; drag: number;
  };
  probe?: boolean;
  directional?: boolean;
  difficulty?: Difficulty;
  pad?: boolean;
  family?: number;
  // Replay needs the delivery clock even on takes, which have no swing aim.
  pitchRate?: number;
  step: number;
  swing?: { aim: Aim; release: Vec3; frames: [Vec3, Vec3][] };
}
export interface Impact {
  grip: Vec3;
  cap: Vec3;
  rpm?: Vec3;
  time: number;
  point: Vec3;
  velocity: Vec3;
  barrel: number;
  bat_mph: number;
  ev: number;
  angle: number;
  spray: number;
}
export interface Pitch {
  difficulty?: Difficulty;
  pad?: boolean;
  controlled?: boolean;
  aim?: Aim;
  impact?: Impact;
  kind: string;
  mph: number;
  spin: number;
  dx: number;
  dz: number;
  x: number;
  z: number;
  call: string;
  flight: Flight | null;
}
export interface BasePath {
  id: number;
  from: number;
  to: number;
  out: boolean;
  speed: number;
}
export interface FieldThrow {
  zone: number;
  bag: number;
  spot: [number, number];
  release: number;
  caught: number;
}
export interface FieldPlay {
  cover_first?: number | null;
  starts: [number, number][];
  zone: number;
  reaction: number;
  set: number;
  pickup: number;
  style: 'catch' | 'dive' | 'wall' | 'slide' | 'scoop';
  air: boolean;
  path: [number, number, number, number][];
  throws: FieldThrow[];
  solo: boolean;
  call: number;
  first: number;
  bobble: boolean;
}
export interface Pickoff {
  base: number;
  zone: number;
  attempt: number;
  lead: number;
  turn: number;
  release: number;
  caught: number;
  reaction: number;
  back: number;
  tag: number;
  error: boolean;
  chase: number;
}
export interface Play {
  pickoff?: Pickoff;
  fielding?: FieldPlay;
  paths: BasePath[];
  scenario?: import('./preview').TestPlay | import('./preview').Situation;
  inning: number;
  side: number;
  batter: number;
  pitcher: number;
  balls: number;
  strikes: number;
  outs: number;
  runs: number;
  pitch: Pitch | null;
  result: string;
  running: string;
  changed: boolean;
}
export type Bat = Record<
  | 'pa'
  | 'ab'
  | 'r'
  | 'h'
  | 'tb'
  | 'hr'
  | 'rbi'
  | 'bb'
  | 'k'
  | 'hbp'
  | 'sf'
  | 'sb'
  | 'cs'
  | 'doubles'
  | 'triples'
  | 'sh',
  number
>;
export type Arm = Record<'outs' | 'bf' | 'pitches' | 'h' | 'r' | 'er' | 'bb' | 'k' | 'hr', number>;
export interface Lines {
  batters: Bat[];
  pitchers: Arm[];
}
export interface Side extends Lines {
  current: number;
  order: number[];
  pitcher: number;
  innings: number[];
  score: number;
  hits: number;
  errors: number;
}
export interface Game {
  disengagements?: number;
  events: Play[];
  sides: Side[];
  bases: ({ id: number } | null)[];
  balls: number;
  strikes: number;
  outs: number;
  inning: number;
  side: number;
  steps: number;
  pa: number;
  done: boolean;
}
export interface Club extends Lines {
  batting: Bat;
  pitching: Arm;
  games: number;
  wins: number;
  errors: number;
  dp: number;
  tp: number;
  no_hit: number;
  slams: number;
}
export interface Report {
  elapsed: number;
  games: number;
  teams: Club[];
  runs: number[];
  extras: number;
  home_wins: number;
  hist: { batted: number; ev_sum: number; angle_sum: number; mix: number[] };
}
export type Request =
  | {
      mode: 'preview';
      settings: Settings;
      query: import('./preview').PlaySearch;
      previous?: string;
    }
  | { mode: 'rosters' }
  | {
      mode: 'game';
      settings: Settings;
      steps?: number;
      pa?: number;
      throughHalf?: number;
      inputs?: BatInput[];
    }
  | { mode: 'season'; settings: Settings }
  | { mode: 'benchmark'; settings: Settings; games: number };
