import { getTeamColorPalette } from '../../utils/teamColors.js';
import type { Team } from './types';
import type { Point } from './motion';
import { lerp } from './motion';
import { gradient, line, oval, path, type Context } from './ballpark';

export function colors(team: Team, away: boolean) {
  const { primary, secondary } = getTeamColorPalette(team.id);
  return {
    code: team.code,
    cap: primary,
    trim: secondary,
    jersey: team.code === 'VIK' || away ? primary : '#f7f7ee',
    ink: team.code === 'VIK' ? secondary : away ? '#f7f7ee' : primary,
    pants: team.code === 'VIK' ? '#fff6da' : away ? '#c9d1db' : '#f7f7ee',
    stripes: !away && [112, 121, 145, 147].includes(team.id),
  };
}
export type Kit = ReturnType<typeof colors>;
const dark = '#111c2d',
  edge = '#1423369c';
const skin = '#bd764f';

function segment(
  c: Context,
  a: Point,
  b: Point,
  r: number,
  end: number,
  fill: string,
  stripe?: string,
) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  c.save();
  c.translate(...a);
  c.rotate(Math.atan2(a[0] - b[0], b[1] - a[1]));
  const shape = `M${-r} 0 Q${-r * 0.84} ${-r * 1.55} 0 ${-r * 0.9} Q${r * 0.89} ${-r} ${r} 0 L${end} ${len} Q0 ${len + end * 1.52} ${-end} ${len}Z`;
  path(c, shape, fill, edge, 1.5);
  path(
    c,
    shape,
    gradient(c, -r, 0, r, 0, '#f9fdff55', '#f6f7fc09', '#09112c24', '#0c183651', '#141c3155'),
  );
  if (stripe) {
    line(c, [r * 0.5, 0], [end * 0.5, len], 2.4, stripe);
    line(c, [r * 0.66, 0], [end * 0.66, len], 1, stripe);
  }
  c.restore();
}

function shoe(c: Context, foot: Point, direction: number, tilt: number, kit: Kit) {
  c.save();
  c.translate(...foot);
  c.rotate(tilt);
  c.scale(direction, 1);
  path(c, 'M-14 -17Q-1 -10 11 -20L29 -10Q49 -9 45 2L35 6H-16Z', dark, '#071528', 2);
  path(c, 'M-15 0L21 2Q36 2 45 -3L46 4Q40 8 23 8L-15 6Z', '#d7e1e9');
  for (const x of [-12, -4, 21, 32]) line(c, [x, 6], [x, 9], 3, dark);
  path(c, 'M-10 -12L2 -5L22 -9L1 -1Z', kit.trim);
  for (let i = 0; i < 3; i++)
    line(c, [10 + 5 * i, -16 + 2 * i], [6 + 5 * i, -12 + 2 * i], 2, '#cbd2dd');
  c.restore();
}

export function leg(
  c: Context,
  kit: Kit,
  hip: Point,
  knee: Point,
  foot: Point,
  direction = 1,
  tilt = 0,
) {
  const ankle: Point = [foot[0] + Math.sin(tilt) * 14, foot[1] - Math.cos(tilt) * 14];
  shoe(c, foot, direction, tilt, kit);
  segment(c, knee, ankle, 19, 14, kit.pants, kit.cap);
  segment(c, hip, knee, 29, 20, kit.pants, kit.cap);
  c.save();
  c.translate(...knee);
  path(c, 'M-18 -7L8 0L-11 -1L5 9L-17 3Z', '#15284b29');
  c.restore();
}

export function torso(
  c: Context,
  kit: Kit,
  hip: Point,
  shoulder: Point,
  back: boolean,
  turn: number,
  mirrorLabel = false,
) {
  c.save();
  c.translate(...hip);
  c.rotate(Math.atan2(shoulder[0] - hip[0], hip[1] - shoulder[1]));
  c.scale(turn, Math.hypot(shoulder[0] - hip[0], shoulder[1] - hip[1]) / 112);
  path(c, 'M-41 -35L38 -35L43 9Q35 33 -38 17Z', kit.pants);
  const shirt =
    'M-42 -10Q-52 -13 -45 -37L-56 -105Q-59 -119 -31 -124L-16 -130H18Q54 -122 54 -106L41 -42Q50 -22 38 -10Z';
  path(c, shirt, kit.jersey, edge, 2);
  if (kit.stripes) {
    c.save();
    c.clip(new Path2D(shirt));
    for (let x = -52; x < 54; x += 12) line(c, [x, -129], [x * 0.8, -11], 1, '#1225527d');
    c.restore();
  }
  path(c, shirt, gradient(c, -50, 0, 46, 0, '#fafaff55', '#bcc5da02', '#13244625', '#0d172b68'));
  path(c, 'M-44 -81L-30 -50L-2 -39L-38 -43L-8 -23L-38 -30L-33 -14L-45 -17Z', '#0b14322e');
  path(c, 'M44 -75L30 -58L39 -56L6 -25L41 -36Z', '#0a102527');
  path(c, 'M-39 -15L41 -15L40 -5H-38Z', dark);
  for (const x of [-28, 21]) line(c, [x, -18], [x, -3], 5, kit.pants);
  path(c, 'M-26 -124Q0 -102 26 -124L14 -132L-15 -132Z', kit.cap);
  c.fillStyle = kit.ink;
  c.textAlign = 'center';
  c.font = '900 27px system-ui';
  if (mirrorLabel) c.scale(-1, 1);
  c.fillText(kit.code, 0, -79, 77);
  if (back) {
    // A small baseball insignia below the club lettering.
    oval(c, 0, -54, 15, 15, kit.ink);
    for (const d of [-1, 1]) {
      c.save();
      c.scale(d, 1);
      path(c, 'M9 -66Q0 -54 9 -42', 'transparent', kit.jersey, 2);
      for (let j = -6; j <= 6; j += 6) line(c, [3, -55 + j], [7, -53 + j], 1.5, kit.jersey);
      c.restore();
    }
  } else {
    for (let y = -68; y <= -32; y += 14) oval(c, 0, y, 2, 2, kit.ink);
  }
  c.restore();
}

// Three-quarter profile, looking toward local +x.
export function head(c: Context, kit: Kit, shoulder: Point, helmet: boolean, lean: number) {
  const x = shoulder[0] + 11 + lean * 12,
    y = shoulder[1] - 44 + lean * 10;
  segment(c, shoulder, [x - 4, y + 11], 15, 16, skin);
  c.save();
  c.translate(x, y);
  c.rotate(lean * 0.26);
  path(
    c,
    'M-21 10L-23 -14Q5 -39 23 -13L25 -2L31 7L25 9L23 23Q18 30 5 27L-11 19Z',
    gradient(c, -18, 0, 29, 0, '#6c3928', skin, '#e6a476'),
    '#5b3227',
    1.5,
  );
  path(c, 'M-25 10Q-27 -6 -24 -17L12 -18L6 7L2 3L-7 17L-21 17Z', '#301e20');
  path(c, 'M6 9L13 20L24 19Q24 32 8 27L-4 19Z', '#412524b8');
  oval(c, 3, 5, 6, 8, '#ce8658');
  line(c, [14, -4], [24, -3], 3, '#392421');
  oval(c, 20, 0, 2, 2, dark);
  line(c, [20, 13], [25, 13], 1.6, '#582f28');
  const crown = 'M-29 -2Q-32 -35 2 -35Q27 -35 28 -9L9 -7Z';
  path(c, crown, kit.cap, dark, 2);
  path(c, crown, gradient(c, -18, -33, 12, -5, '#ffffff59', '#ffffff05', '#010c27a8'));
  path(c, 'M-11 -32Q5 -32 3 -8', 'transparent', edge, 1.5);
  path(c, 'M6 -8Q34 -16 48 -10L49 -6L13 -5Z', kit.cap, dark, 2);
  oval(c, -2, -35, 4, 2, kit.trim);
  if (helmet) {
    path(c, 'M-29 -11L-28 7L-10 3L-3 17Q15 23 12 3L12 -11Z', kit.cap, edge, 2);
    oval(c, 3, 5, 4, 5, dark);
    path(c, 'M-19 -21Q-12 -31 2 -31L-10 -26Z', '#ffffff88');
  }
  c.restore();
}

export function arm(
  c: Context,
  kit: Kit,
  shoulder: Point,
  elbow: Point,
  hand: Point,
  sleeve: boolean,
) {
  segment(c, shoulder, elbow, 20, 13, sleeve ? kit.cap : skin);
  const cuff = lerp(shoulder, elbow, 0.62);
  segment(c, shoulder, cuff, 23, 19, kit.jersey);
  const angle = Math.atan2(elbow[1] - shoulder[1], elbow[0] - shoulder[0]);
  const dx = Math.sin(angle) * 18,
    dy = Math.cos(angle) * 18;
  line(c, [cuff[0] - dx, cuff[1] + dy], [cuff[0] + dx, cuff[1] - dy], 4, kit.ink);
  segment(c, elbow, hand, 13, 9, sleeve ? kit.cap : skin);
  if (sleeve) segment(c, lerp(elbow, hand, 0.7), hand, 11, 10, kit.trim);
  oval(c, ...hand, 12, 13, skin);
}

export function mitt(
  c: Context,
  center: Point,
  angle: number,
  scale: number,
  style: 'pitcher' | 'catcher' | 'infielder',
  squeeze = 0,
  mirror = false,
) {
  c.save();
  c.translate(...center);
  c.rotate(angle);
  c.scale((mirror ? -1 : 1) * scale * (1 - 0.38 * squeeze), scale * (1 - 0.08 * squeeze));
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const dark = '#351b13',
    seam = '#e0a46b';
  const catcher = style === 'catcher';
  const leather = gradient(
    c,
    -20,
    -24,
    17,
    24,
    catcher ? '#96542e' : '#cf8247',
    '#813d21',
    '#4b291e',
  );
  const outline = catcher
    ? 'M-12 21C-35 15 -35 -21 -21 -23L-4 -29C25 -40 40 11 14 21Q0 27 -12 21Z'
    : 'M-12 20Q-30 8 -24 -15Q-21 -24 -15 -21L-4 -26Q0 -36 6 -29Q12 -32 14 -24Q21 -26 21 -18Q29 -17 26 -7L20 13Q14 25 -12 20Z';
  path(c, outline, leather, dark, 2.4);
  path(c, 'M-22 -16Q-18 -20 -5 -24L-3 -7L-16 -5Z', '#64321e', dark, 1.4);
  for (const y of [-17, -12]) line(c, [-18, y + 1], [-5, y - 3], 2.7, '#af6034');
  for (const x of [-14, -9]) line(c, [x, -18], [x + 1, -7], 1.7, seam);
  if (style === 'pitcher') {
    for (let i = 0; i < 4; i++) {
      const x = i * 6.6,
        y = -27 + i * i * 1.24;
      line(c, [x, y], [x * 0.53, 11], 5.3, i % 2 ? '#94512c' : '#aa5931');
      line(c, [x + 2.7, y + 2], [x * 0.53 + 2.7, 8], 1.3, seam);
    }
    path(c, 'M-16 9Q-3 14 15 9L11 21Q-2 25 -13 19Z', '#673322', seam, 1.5);
    line(c, [-6, 16], [5, 16], 5, '#a72a1d');
  } else {
    oval(
      c,
      -1,
      0,
      catcher ? 18 : 15,
      17,
      gradient(c, -8, -15, 5, 16, '#2e1714', '#713521', '#9f532a'),
    );
    path(c, 'M-16 -10Q-22 4 -9 14Q6 23 16 5', 'transparent', seam, 1.6);
  }
  path(c, 'M-22 -14Q-24 -1 -15 11M-19 -18Q-1 -28 7 -24Q26 -17 21 4', 'transparent', dark, 3);
  for (let i = 0; i < 9; i++) {
    const t = (i - 4) * 0.27,
      x = 21 * Math.sin(t),
      y = -24 * Math.cos(t);
    line(c, [x - 2, y - 2], [x + 1, y + 2], 1.9, seam);
  }
  c.restore();
}
