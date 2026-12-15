import { clamp, ease, fenceTime } from './motion.ts';
import type { Pitch } from './types';

// Draw on the pitch clock so switching cameras, restarting a test or replaying
// at half speed never leaves an independent animation running over the next play.
export function drawHomeRun(
  c: CanvasRenderingContext2D,
  pitch: Pitch,
  time: number,
  reduced: boolean,
  fence = fenceTime(pitch),
) {
  const t = time - fence;
  const { width, height } = c.canvas;
  c.clearRect(0, 0, width, height);
  if (!pitch.flight || t < 0 || t > 2.25) return;
  c.save();
  c.scale(width / 960, height / 540);
  c.translate(480, 108);
  c.globalAlpha = (reduced ? 1 : ease(0, 0.09, t)) * (1 - ease(1.85, 2.25, t));
  if (!reduced) {
    const spread = 1 - Math.exp(-3.8 * t);
    const palette = ['#ffe96d', '#ffffff', '#40dafe', '#ff8b2b', '#78ffd3'];
    for (let i = 0; i < 62; i++) {
      const a = i * 2.39996;
      const k = 0.62 + 0.38 * Math.sin(7.5 * i) ** 2;
      c.save();
      c.translate(
        590 * k * spread * Math.cos(a),
        320 * k * spread * Math.sin(a) + 90 * t * t - 106 * t,
      );
      c.rotate(i + 5 * t);
      c.fillStyle = palette[i % palette.length];
      if (i % 4 === 0) {
        const size = 12 + 5 * Math.cos(12 * t + i);
        c.beginPath();
        for (let j = 0; j < 8; j++) {
          const r = j % 2 ? size * 0.21 : size;
          c.lineTo(r * Math.cos((j * Math.PI) / 4), r * Math.sin((j * Math.PI) / 4));
        }
        c.fill();
      } else c.fillRect(-3, -7, 7 * Math.cos(7 * t + i), 15);
      c.restore();
    }
  }
  const u = reduced ? 1 : clamp(t / 0.41);
  const size = 0.57 * (1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2);
  c.scale(size, size);
  c.rotate(-0.059);
  c.textAlign = 'center';
  c.lineJoin = 'round';
  c.font = 'italic 1000 119px "Arial Black", system-ui, sans-serif';
  const title = 'HOME RUN!';
  const outline = (color: string, width: number, y: number) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.strokeText(title, 0, y, 730);
  };
  outline('#102752', 31, 57);
  outline('#f6fcff', 26, 50);
  outline('#046fcc', 18, 48);
  outline('#083b86', 13, 41);
  const gold = c.createLinearGradient(0, -48, 0, 42);
  gold.addColorStop(0, '#fff');
  gold.addColorStop(0.46, '#fff9ae');
  gold.addColorStop(0.49, '#ffe64d');
  gold.addColorStop(1, '#ff9a19');
  c.fillStyle = gold;
  c.fillText(title, 0, 41, 730);
  c.fillStyle = '#102752';
  c.beginPath();
  c.roundRect(-116, 71, 232, 41, 20);
  c.fill();
  c.font = '900 21px system-ui';
  c.fillStyle = '#fff';
  c.fillText(
    Math.round(pitch.flight.distance) + ' FT   •   ' + Math.round(pitch.flight.ev) + ' MPH',
    0,
    99,
  );
  c.restore();
}
