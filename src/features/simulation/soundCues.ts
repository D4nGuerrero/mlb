import { arrival, clamp, seatsTime, reachesMitt, pocketTime, noDoubt } from './motion.ts';
import { basePlan, playback } from './baserunning.ts';
import { contactLabel } from './batGuide.ts';
import type { Play } from './types';

export interface SoundCue {
  name: 'mitt' | 'barrel' | 'contact' | 'clutchHR' | 'clutchSustain';
  time: number;
  gain: number;
  until?: number;
}

// Keep sample selection separate from the mixer for future score and crowd profiles.
export function soundCues(event: Play): SoundCue[] {
  const pitch = event.pitch;
  if (!pitch) return [];
  const { flight, impact, call } = pitch;
  if (!impact && !flight && call !== 'Foul') {
    const missed = ['Wild pitch', 'Uncaught third strike'].includes(event.running);
    if (!reachesMitt(pitch, missed)) return [];
    return [
      {
        name: 'mitt',
        time: arrival(pitch) + pocketTime(pitch),
        gain: 0.39 + 0.31 * clamp((pitch.mph - 65) / 35),
      },
    ];
  }
  const contact = arrival(pitch) + (impact?.time ?? 0);
  const speed = impact?.ev ?? flight?.ev ?? 60;
  // Simulated contact without a measured barrel location uses a hard-hit proxy.
  const barrel =
    noDoubt(pitch) || (impact ? contactLabel(impact.barrel) === 'Sweet spot' : speed >= 98);
  const cues: SoundCue[] = [
    {
      name: barrel ? 'barrel' : 'contact',
      time: contact,
      gain: (barrel ? 1 : 0.62) * (0.21 + 0.72 * clamp((speed - 25) / 75)),
    },
  ];
  if (flight?.homer && event.side === 1) {
    const batter = basePlan(event)?.routes.find((r) => r.from === 0 && r.to === 4);
    const seats = seatsTime(pitch);
    cues.push(
      { name: 'clutchHR', time: contact + 0.22, gain: 0.68 },
      {
        name: 'clutchSustain',
        time: seats,
        gain: 0.64,
        until: batter ? arrival(pitch) + playback(batter, batter.touch) : seats + 1,
      },
    );
  }
  return cues;
}
