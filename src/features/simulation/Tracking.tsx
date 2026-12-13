import type { Game, Team, Flight, Pitch } from './types';
import { Card } from './ui';

const round = Math.round;
function StrikeZone({ pitches }: { pitches: Pitch[] }) {
  return (
    <svg
      viewBox="0 0 240 210"
      className="mx-auto max-h-56 w-full"
      role="img"
      aria-label="Pitch locations from the catcher’s view"
    >
      <rect
        x="69"
        y="39"
        width="102"
        height="120"
        rx="2"
        fill="currentColor"
        fillOpacity=".04"
        stroke="currentColor"
        opacity=".8"
      />
      <path
        d="M103 39V159 M137 39V159 M69 79H171 M69 119H171"
        stroke="currentColor"
        strokeOpacity=".28"
        strokeDasharray="3 3"
      />
      <path d="M77 180H163V189L120 201L77 189Z" fill="currentColor" opacity=".7" />
      {pitches.map((pitch, index) => (
        <g
          key={index}
          transform={`translate(${Math.max(10, Math.min(230, 120 + 60 * pitch.x))} ${Math.max(11, Math.min(196, 249 - 60 * pitch.z))})`}
          opacity={index === pitches.length - 1 ? 1 : 0.55}
        >
          <circle
            r="10"
            stroke="#0f172a"
            fill={pitch.call === 'Ball' ? '#67e8f9' : pitch.flight ? '#34d399' : '#fbbf24'}
          />
          <text textAnchor="middle" y="4" fontWeight="700" fill="#0f172a" fontSize="11">
            {index + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}

function Field({ park, flight }: { park: number[]; flight?: Flight }) {
  const point = (angle: number, feet: number) => {
    const rad = (angle * Math.PI) / 180;
    return [160 + feet * 0.43 * Math.sin(rad), 198 - feet * 0.43 * Math.cos(rad)];
  };
  const fence = park.map((distance, i) => point(i * 22.5 - 45, distance));
  const end = flight && point(flight.spray, Math.min(flight.distance, 438));
  return (
    <svg
      viewBox="0 0 320 215"
      className="mx-auto max-h-56 w-full"
      role="img"
      aria-label="Spray direction from home plate with park dimensions in feet"
    >
      <path
        d={`M160 198 L${fence.join(' L')} Z`}
        fill="#059669"
        fillOpacity=".22"
        stroke="#10b981"
        strokeWidth="1.5"
      />
      {[100, 200, 300].map((r) => (
        <path
          key={r}
          d={`M${point(-45, r)} A${r * 0.43} ${r * 0.43} 0 0 1 ${point(45, r)}`}
          stroke="currentColor"
          strokeOpacity=".17"
          strokeDasharray="4 4"
          fill="none"
        />
      ))}
      {fence.map(([x, y], i) => (
        <text key={i} x={x} y={y - 6} textAnchor="middle" fontSize="11" fill="currentColor">
          {park[i]}
        </text>
      ))}
      <path
        d="M160 198l-27-27 27-27 27 27Z"
        fill="#d6a161"
        fillOpacity=".38"
        stroke="currentColor"
        strokeOpacity=".6"
      />
      {[
        [133, 171],
        [160, 144],
        [187, 171],
        [160, 198],
      ].map(([x, y]) => (
        <rect
            key={`${x},${y}`}
          x={x - 2.5}
          y={y - 2.5}
          width="5"
          height="5"
          fill="currentColor"
          transform={`rotate(45 ${x} ${y})`}
        />
      ))}
      {end && (
        <>
          <path d={`M160 198L${end}`} stroke="#fbbf24" strokeWidth="2.5" />
          <circle cx={end[0]} cy={end[1]} r="5" fill="#fbbf24" stroke="#713f12" />
        </>
      )}
    </svg>
  );
}

function Arc({ flight }: { flight: Flight }) {
  const scale = 300 / Math.max(flight.distance, flight.fence, 420);
  const height = Math.min(0.55, 56 / Math.max(...flight.path.map(([, h]) => h)));
  return (
    <svg
      viewBox="0 0 320 76"
      role="img"
      aria-label="Projected distance and height of the ball in flight"
      className="mx-auto max-h-24 w-full"
    >
      <path
        d={`M8 68H312 M${8 + flight.fence * scale} 68v-12`}
        stroke="currentColor"
        strokeOpacity=".45"
      />
      <polyline
        points={flight.path.map(([x, y]) => [8 + x * scale, 68 - y * height].join(',')).join(' ')}
        fill="none"
        stroke="#10b981"
        strokeWidth="2.5"
      />
    </svg>
  );
}

export default function Tracking({ game, park }: { game: Game; park: Team }) {
  const recent = game.events.slice().reverse();
  const last = recent.find((e) => e.pitch);
  const pitch = last?.pitch;
  const flight = recent.find((e) => e.pitch?.flight)?.pitch?.flight;
  const pitches: Pitch[] = [];
  for (const play of recent) {
    if (play.side !== last?.side || play.batter !== last.batter || play.inning !== last.inning)
      break;
    if (play.pitch) pitches.unshift(play.pitch);
  }
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <Card>
        <h3 className="font-bold">Pitch location</h3>
        <p className="text-xs text-slate-500">Catcher’s view · Last sequence</p>
        <StrikeZone pitches={pitches} />
        {pitch ? (
          <>
            <div className="flex flex-wrap justify-between gap-1 font-semibold">
              <span>{pitch.kind}</span>
              <span>{pitch.mph.toFixed(1)} mph</span>
            </div>
            <p className="mt-1 text-sm text-slate-500">{round(pitch.spin)} rpm</p>
            <dl className="mt-4 space-y-1 text-xs">
              <div className="flex justify-between">
                <dt>Horizontal break</dt>
                <dd>{(pitch.dx * 12).toFixed(1)} in</dd>
              </div>
              <div className="flex justify-between">
                <dt>Induced vertical break</dt>
                <dd>{(pitch.dz * 12).toFixed(1)} in</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="text-center text-sm text-slate-500">Ready for the first pitch</p>
        )}
      </Card>
      <Card>
        <h3 className="font-bold">Last ball in play</h3>
        <p className="truncate text-xs text-slate-500">{park.venue} · ft</p>
        <Field park={park.park} flight={flight ?? undefined} />
        {flight ? (
          <>
            <p className="flex flex-wrap justify-between gap-1 font-semibold">
              <span>{flight.ev.toFixed(1)} mph</span>
              <span>{round(flight.angle)}° launch</span>
            </p>
            <Arc flight={flight} />
            <p className="text-xs text-slate-500">
              {round(flight.distance)} ft projected · {flight.hang.toFixed(2)} s ·{' '}
              {round(flight.spray)}° spray
            </p>
          </>
        ) : (
          <p className="text-center text-sm text-slate-500">Waiting for fair contact</p>
        )}
      </Card>
    </div>
  );
}
