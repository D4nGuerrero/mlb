import { useLayoutEffect, useRef } from 'react';
import { drawBat } from './hitting';
import { batSlope, sampleStick, swingVerdict } from './stick';
import { clamp } from './motion';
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
  const verdict = aim ? swingVerdict(aim, !!hit) : '';
  useLayoutEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c || !aim) return;
    const at = aim.track && hit ? sampleStick(aim.track, hit.time / (aim.rate ?? 1)) : undefined;
    const x = at?.[2] ?? aim.x,
      y = at?.[3] ?? aim.y;
    const px = (x: number) => 180 + x * 84,
      py = (y: number) => 145 + (2.5 - y) * 84;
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
    c.strokeRect(px(-0.85), py(3.5), 1.7 * 84, 168);
    c.save();
    c.translate(px(x), py(y));
    c.rotate((left ? 1 : -1) * batSlope(y, at?.[4] ?? aim.tilt));
    c.scale(0.51, 0.51);
    drawBat(c, left);
    c.restore();
    c.beginPath();
    c.arc(clamp(px(pitch.x), 12, 348), clamp(py(pitch.z), 12, 278), 10, 0, Math.PI * 2);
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
        aria-label="Yellow bat at swing aim and white ball at plate crossing"
      />
      <div className={'font-bold uppercase tracking-wide ' + color}>{verdict}</div>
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
