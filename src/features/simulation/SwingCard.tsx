import { useLayoutEffect, useRef } from 'react';
import { atBat, bat, drawBat, feedbackBat, contactLabel } from './batGuide';
import { swingVerdict } from './stick';
import type { Pitch } from './types';

export function SwingCard({
  pitch,
  left,
  inline = false,
}: {
  pitch: Pitch;
  left: boolean;
  inline?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { aim, impact: hit } = pitch;
  const verdict = aim ? swingVerdict(aim, !!hit, pitch.difficulty) : '';
  useLayoutEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c || !aim) return;
    const segment = feedbackBat(pitch, left);
    const ends = [atBat(segment, bat.knob), atBat(segment, bat.cap), segment.ball];
    const x0 = Math.min(-1, ...ends.map((q) => q.x)),
      x1 = Math.max(1, ...ends.map((q) => q.x));
    const y0 = Math.min(1.36, ...ends.map((q) => q.y)),
      y1 = Math.max(3.64, ...ends.map((q) => q.y));
    const scale = Math.min(90, 320 / (x1 - x0), 248 / (y1 - y0));
    const px = (x: number) => 180 + (x - (x0 + x1) / 2) * scale;
    const py = (y: number) => 145 - (y - (y0 + y1) / 2) * scale;
    c.clearRect(0, 0, 360, 290);
    c.save();
    c.strokeStyle = '#ffffff51';
    c.lineWidth = 2;
    for (let k = 1; k < 3; k++) {
      c.beginPath();
      c.moveTo(px(-0.85 + (1.7 * k) / 3), py(1.5));
      c.lineTo(px(-0.85 + (1.7 * k) / 3), py(3.5));
      c.moveTo(px(-0.85), py(1.5 + (2 * k) / 3));
      c.lineTo(px(0.85), py(1.5 + (2 * k) / 3));
      c.stroke();
    }
    c.strokeStyle = '#f8fafccc';
    c.lineWidth = 3;
    c.strokeRect(px(-0.85), py(3.5), 1.7 * scale, 2 * scale);
    drawBat(
      c,
      segment,
      (q) => ({ x: px(q.x), y: py(q.y) }),
      undefined,
      hit?.barrel,
      pitch.difficulty,
    );
    c.beginPath();
    c.arc(px(segment.ball.x), py(segment.ball.y), 0.121 * scale, 0, Math.PI * 2);
    c.fillStyle = '#fff';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#0f172a';
    c.stroke();
    c.restore();
  }, [pitch, aim, hit, left]);
  if (!aim) return null;
  const color =
    verdict === 'On time'
      ? 'text-emerald-300'
      : verdict.startsWith('Too')
        ? 'text-orange-300'
        : 'text-yellow-200';
  return (
    <div
      role="status"
      aria-label="Swing feedback"
      className={
        'pointer-events-none overflow-hidden rounded-lg border border-white/20 bg-slate-950/90 pb-1 text-center text-[10px] leading-tight text-white shadow-lg sm:text-xs ' +
        (inline
          ? 'w-[108px] shrink-0'
          : 'sim-swing-card absolute bottom-2 left-2 w-[clamp(86px,19%,158px)] sm:bottom-3 sm:left-3 sm:pb-2')
      }
    >
      <canvas
        ref={canvas}
        width="360"
        height="290"
        className="block w-full"
        aria-label={hit ? 'Bat and ball at first contact' : 'Bat aim and ball at plate crossing'}
      />
      <div className={'font-bold uppercase tracking-wide ' + color}>{verdict}</div>
      {hit && (
        <div className="mt-0.5 text-[10px] text-teal-200">
          {contactLabel(hit.barrel)} · {((bat.cap + bat.radius - hit.barrel) * 12).toFixed(1)}″ from
          tip
        </div>
      )}
      {hit ? (
        <div className="mt-1 grid grid-cols-2 divide-x divide-white/20 border-t border-white/15 pt-1 font-semibold tabular-nums">
          <div>
            <div className="text-[9px] font-medium uppercase text-slate-300">Exit mph</div>
            {hit.ev.toFixed(1)}
          </div>
          <div>
            <div className="text-[9px] font-medium uppercase text-slate-300">Launch</div>
            {hit.angle.toFixed(1)}°
          </div>
        </div>
      ) : (
        <div className="text-slate-300">{aim.checked ? pitch.call : 'Miss'}</div>
      )}
    </div>
  );
}
