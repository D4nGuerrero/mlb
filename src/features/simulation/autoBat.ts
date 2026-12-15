import { batSlope } from './stick.ts';
import { limitAim, swingInput } from './hitting.ts';
import { clamp, matchup } from './motion.ts';
import { motionFor } from './pitching.ts';
import type { Team, Game, Play, BatInput } from './types';

// Observe a released pitch. No play result, collision or fielder choice
// enters the decision. The recorded sweep can be replayed across modes.
export function decideSwing(clubs: Team[], before: Game, event: Play, seed: number): BatInput {
  const step = before.steps + 1;
  const { batter, pitcher, southpaw, batsLeft } = matchup(clubs, before, event);
  const pitch = event.pitch!;
  let state = (seed ^ Math.imul(step, 0x9e3779b9) ^ batter.id) >>> 0;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const error = () => random() + random() + random() - 1.5;
  const protect = before.strikes === 2;
  const edge = Math.max(Math.abs(pitch.x) / 0.85, Math.abs(pitch.z - 2.5));
  const tendency = batter.swing?.[edge > 1.05 ? 1 : 0] ?? 0;
  const decision =
    0.85 / (1 + Math.exp((edge - 1.01) * 5)) +
    0.05 +
    tendency +
    (protect ? 0.19 : before.strikes === 0 ? -0.09 : 0) -
    (before.balls === 3 && !before.strikes ? 0.38 : 0);
  if (random() > clamp(decision, 0.015, 0.97)) return { step };
  const pitchError = Math.abs(pitch.mph - 91) * 0.004 + Math.abs(pitch.dx) * 0.02;
  const scatter = clamp(
    1 + 2.9 * (batter.miss ?? 0) + pitchError + (edge > 0.95 ? 0.12 : 0),
    0.7,
    1.55,
  );
  // A miss along the tilted barrel is less damaging than one across it.
  const sideError = error() * 0.51 * scatter;
  const slope = batSlope(pitch.z);
  const aim = {
    ...limitAim(
      pitch.x + sideError * Math.cos(slope),
      pitch.z -
        0.12 +
        sideError * Math.sin(slope) * (batsLeft ? -1 : 1) +
        error() * 0.241 * scatter -
        (batter.loft ?? 0) * 0.003,
    ),
    offset: error() * 0.032 * scatter + (pitch.mph - 91) * 0.0009 - (batter.pull ?? 0) * 0.00065,
    tempo: clamp(
      1.044 + (batter.power ?? 0) * 0.021 + error() * 0.092 - (protect ? 0.032 : 0),
      0.82,
      1.24,
    ),
  };
  return swingInput(step, pitch, aim, southpaw, batsLeft, motionFor(pitcher.id), batter.id);
}
