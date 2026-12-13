import type { Point } from './motion';
import { plate, mound } from './motion';

export type Context = CanvasRenderingContext2D;
export type Paint = string | CanvasGradient;
export const width = 1080,
  height = 560;

export function oval(
  c: Context,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: Paint,
  angle = 0,
) {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, rx, ry, angle, 0, 2 * Math.PI);
  c.fill();
}
export function path(c: Context, svg: string, fill: Paint, stroke?: string, lineWidth = 1) {
  const p = new Path2D(svg);
  c.fillStyle = fill;
  c.fill(p);
  if (stroke) {
    c.lineWidth = lineWidth;
    c.strokeStyle = stroke;
    c.stroke(p);
  }
}
export function line(c: Context, a: Point, b: Point, size: number, color: Paint) {
  c.lineWidth = size;
  c.strokeStyle = color;
  c.beginPath();
  c.moveTo(...a);
  c.lineTo(...b);
  c.stroke();
}
export function gradient(
  c: Context,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ...colors: string[]
) {
  const g = c.createLinearGradient(x1, y1, x2, y2);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

// Paint once per venue. All cosmetic detail uses a local sequence, isolated from game seeds.
export function stadium(c: Context, venue: string, clubColor: string) {
  let state = 218;
  const noise = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const rect = (x: number, y: number, w: number, h: number, fill: Paint) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  rect(0, 0, width, 260, '#0b1e30');
  const jerseys = [
    '#426088',
    '#f2ead7',
    '#7a9bad',
    '#324459',
    '#b44b42',
    '#ededf6',
    clubColor,
    '#143853',
  ];
  const skins = ['#e4ae83', '#e9c5ad', '#865338', '#b1724e'];
  for (let row = 0; row < 5; row++) {
    const y = row * 30 - 5;
    rect(0, y + 12, width, 7, '#213449');
    for (let x = -25; x < width + 20; x += 28) {
      const cx = x + noise() * 10 + (row % 2) * 12;
      if (noise() < 0.095 || Math.abs(cx - 375) < 30 || Math.abs(cx - 978) < 32) continue;
      const cy = y + noise() * 9;
      const shirt = jerseys[Math.floor(noise() * jerseys.length)];
      const skin = skins[Math.floor(noise() * skins.length)];
      oval(c, cx, cy + 18, 13, 16, shirt);
      line(c, [cx - 9, cy + 14], [cx - 12, cy + 28], 5, skin);
      oval(c, cx, cy, 6.7, 8, skin);
      oval(c, cx, cy - 4, 7, 4, noise() < 0.5 ? clubColor : '#1a1721');
      if (noise() < 0.55) rect(cx - 8, cy - 4, 15, 2, shirt);
      if (noise() < 0.35) line(c, [cx - 3, cy + 10], [cx + 3, cy + 10], 2, '#d9e5e9');
    }
  }
  for (const x of [375, 978]) {
    for (let j = 0; j < 9; j++) rect(x - 25, j * 16, 50, 8, '#52667c');
    for (const d of [-24, 24]) rect(x + d, 0, 3, 143, '#a0b1b4');
  }
  rect(0, 0, width, 150, gradient(c, 0, 0, 0, 150, '#0a162bd9', '#0a1b3370', '#071824c5'));
  for (const y of [99, 107]) rect(0, y, width, 3, '#657883');
  for (let x = 0; x < width; x += 160) rect(x, 99, 5, 44, '#63707b');
  rect(0, 125, width, 124, gradient(c, 0, 125, 0, 249, '#284556', '#112f3d', '#0f2533'));
  for (let x = 10; x < width; x += 82) {
    rect(x, 129, 2, 114, '#04162888');
    rect(x + 2, 129, 1, 114, '#53748377');
  }
  rect(0, 125, width, 3, '#7b968e');
  rect(0, 130, width, 4, '#0e1b29');
  rect(0, 240, width, 9, '#0a1f23');
  rect(0, 246, width, 6, '#a56c49');
  // Recessed panels on the backstop.
  for (const x of [-20, 889]) {
    rect(x, 149, 211, 76, '#0a1c2b');
    rect(x + 4, 153, 203, 68, '#183c4b');
    for (let i = 0; i < 3; i++) {
      const dx = x + 65 + i * 32;
      path(c, `M${dx} 171 l16 16 -16 16 -16 -16Z`, i === 1 ? '#7cd5c6' : '#c8dbdc');
      path(c, `M${dx} 178 l9 9 -9 9 -9 -9Z`, '#183c4b');
    }
  }
  rect(284, 149, 308, 76, '#102739');
  rect(288, 153, 300, 68, '#204151');
  c.textAlign = 'center';
  c.fillStyle = '#cddcde';
  c.font = 'italic 900 26px system-ui';
  c.fillText(venue, 438, 196, 270);
  rect(
    0,
    252,
    width,
    height - 252,
    gradient(c, 0, 252, 0, height, '#4c8a42', '#7bb94e', '#417b34'),
  );
  for (let x = -1000; x < width + 800; x += 240) {
    path(c, `M${x} 252h109l${(x - 690) * 0.52 - 45} 308h-168Z`, '#153f2924');
  }
  function dirt(x: number, y: number, w: number, h: number, mound: boolean) {
    c.save();
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    c.clip();
    rect(
      x - w,
      y - h,
      2 * w,
      2 * h,
      gradient(c, x, y - h, x, y + h, '#99503a', '#d58a55', '#b16440', '#954d30'),
    );
    for (let i = 0; i < 6500; i++) {
      const cx = x + (noise() * 2 - 1) * w,
        cy = y + (noise() * 2 - 1) * h;
      rect(cx, cy, noise() * 4, noise() * 2, noise() < 0.48 ? '#ffce9233' : '#552f233a');
    }
    for (let i = 0; i < 150; i++) {
      const cx = x + (noise() * 2 - 1) * w * 0.62,
        cy = y + (noise() * 2 - 1) * h * 0.54;
      oval(
        c,
        cx,
        cy,
        noise() * 31,
        noise() * 3,
        noise() < 0.5 ? '#6c38291f' : '#ffe2b111',
        noise() * 0.4 - 0.2,
      );
    }
    if (mound) {
      path(c, 'M146 483l174 -1 14 13 -193 2Z', '#925a3a');
      path(c, 'M146 479l174 -1 14 13 -193 2Z', '#eee3c5');
    }
    c.restore();
  }
  for (let i = 0; i < 9000; i++) {
    rect(
      noise() * width,
      252 + noise() * 310,
      noise() * 3,
      noise() * 2,
      noise() < 0.5 ? '#dfffaf29' : '#12392127',
    );
  }
  dirt(plate[0], 340, 480, 68, false);
  for (const d of [-1, 1]) {
    line(c, [690, 361], [690 + d * 920, 518], 3.4, '#fff4d7b0');
    c.save();
    c.translate(...plate);
    c.scale(d, 1);
    path(c, 'M57 -34H222L237 19H58Z', 'transparent', '#fff3dcaf', 3);
    for (let i = 0; i < 32; i++)
      oval(
        c,
        133 + noise() * 65,
        noise() * 37 - 23,
        noise() * 21,
        noise() * 4,
        '#60341c20',
        noise() * 0.46,
      );
    c.restore();
  }
  path(c, 'M651 357L654 348L690 342L726 348L729 357Z', '#fff6e2', '#a47250', 1.5);
  dirt(mound[0] + 12, 510, 403, 81, true);
  oval(c, 690, 344, 237, 25, '#36151929');
  const shade = c.createRadialGradient(550, 259, 260, 550, 259, 625);
  shade.addColorStop(0, '#01152900');
  shade.addColorStop(1, '#03132d55');
  rect(0, 0, width, height, shade);
}
