import { rangersKit, type RangersKit } from './rangersUniform.ts';
import type { Team } from './types';

const navy = '#0c2340';
const white = '#ffffff';
const gray = '#abb4ba';
const yankees = {
  'nyy-home': { jersey: white, pants: white, cap: navy, ink: navy, edge: white, outline: white },
  'nyy-road': { jersey: gray, pants: gray, cap: navy, ink: navy, edge: white, outline: white },
};

export function uniformKit(team: Team): RangersKit | undefined {
  if (team.code === 'VIK') return {
    cap: '#24123f', jersey: '#361c61', pants: '#fff6da', ink: '#fff6da', edge: '#24123f', outline: '#ffc65a',
  };
  const id = team.uniform;
  if (team.code === 'NYY' && (id === 'nyy-home' || id === 'nyy-road')) return yankees[id];
  return rangersKit(team);
}

export function yankeesChest(c: CanvasRenderingContext2D, home: boolean) {
  c.fillStyle = navy;
  if (home) {
    // Left breast, viewed from the front.
    c.save();
    c.translate(146, 55);
    c.scale(0.93, 0.96);
    c.fill(new Path2D(
      'M14 21 L23 14 Q45 46 72 65 Q70 48 90 27 L98 35 Q76 48 85 82 L74 91 Q46 63 29 51 Q34 68 25 88 L9 80 Q23 57 8 34 L16 26 Q28 39 40 45 Z'
    ));
    c.fill(new Path2D(
      'M20 12 L36 5 Q39 28 54 45 Q69 26 72 5 L88 13 Q71 37 60 51 L60 85 Q60 94 66 99 L39 99 Q45 93 45 85 L45 51 Q27 27 20 12 Z'
    ));
    c.restore();
    return;
  }
  c.textAlign = 'center';
  c.font = '900 67px Arial, sans-serif';
  c.strokeStyle = white;
  c.lineWidth = 6;
  [...'NEW YORK'].forEach((letter, i) => {
    const offset = i - 3.5;
    c.save();
    c.translate(128 + offset * 29, 123 + offset * offset * 1.5);
    c.rotate(offset * 0.095);
    c.strokeText(letter, 0, 0, 27);
    c.fillText(letter, 0, 0, 27);
    c.restore();
  });
}
