import { useId } from 'react';
import { matchup } from './motion';
import type { Game, Play, Team } from './types';
import { getTeamColorPalette } from '../../utils/teamColors.js';
import { teamLogoUrl } from '../../utils/mlbHelpers.js';

export type ScorebugStyle = 'fox' | 'classic' | 'rsn';
export type ScorebugSize = 'small' | 'medium' | 'large';

function backName(name: string) {
  const parts = name
    .trim()
    .replace(/\s+(?:jr\.?|sr\.?|ii|iii|iv)$/i, '')
    .split(/\s+/);
  return parts
    .slice(parts.length > 1 ? 1 : 0)
    .join(' ')
    .toLocaleUpperCase();
}

export function ClassicScoreBug({
  game,
  clubs,
  size = 'medium',
}: {
  game: Game;
  clubs: Team[];
  size?: ScorebugSize;
}) {
  return (
    <div
      aria-hidden="true"
      data-size={size}
      className="sim-classic-score hidden shrink-0 overflow-hidden rounded-md bg-slate-950/90 text-[11px] font-bold tabular-nums shadow sm:flex"
    >
      {clubs.map((team, i) => (
        <div
          key={team.id}
          className="min-w-12 border-t-[3px] px-2 py-1 text-center"
          style={{ borderColor: getTeamColorPalette(team.id).primary }}
        >
          <div className="text-slate-300">{team.code}</div>
          <div className="text-base leading-tight">{game.sides[i].score}</div>
        </div>
      ))}
      <div className="flex min-w-[78px] flex-col items-center justify-center bg-slate-100 px-2 text-slate-950">
        <span>
          {game.done ? 'FINAL' : (game.side ? '▼ ' : '▲ ') + game.inning}
        </span>
        {!game.done && (
          <span>
            {game.balls}–{game.strikes} · {game.outs} out
            {game.outs === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </div>
  );
}

// All coordinates refer to the same 400 × 251 artwork, including the bags.
// The clipped corners keep the numerals legible at broadcast thumbnail scale.
const digits = [
  'M7 0H25L32 7V43L25 50H7L0 43V7Z M12 11L11 12V38L12 39H20L21 38V12L20 11Z',
  'M4 0H22V39H30V50H2V39H11V11H4Z',
  'M0 7L7 0H25L32 7V22L11 36V39H32V50H0V30L21 16V12L20 11H12L11 12V15H0Z',
  'M0 7L7 0H25L32 7V21L28 25L32 29V43L25 50H7L0 43V35H11V38L12 39H20L21 38V31L20 30H11V20H20L21 19V12L20 11H12L11 12V15H0Z',
  'M13 0H25L11 28H18V17H28V28H32V38H28V50H17V38H0V28Z',
  'M0 0H32V11H11V19H25L32 26V43L25 50H7L0 43V35H11V38L12 39H20L21 38V30L20 29H0Z',
  'M0 7L7 0H25L32 7V15H21V12L20 11H12L11 12V20H25L32 27V43L25 50H7L0 43Z M11 30V38L12 39H20L21 38V31L20 30Z',
  'M0 0H32V11L16 50H4L20 11H0Z',
  'M7 0H25L32 7V21L28 25L32 29V43L25 50H7L0 43V29L4 25L0 21V7Z M11 11V20H21V11Z M11 30V39H21V30Z',
  'M0 7L7 0H25L32 7V43L25 50H7L0 43V35H11V38L12 39H20L21 38V30H7L0 23Z M11 12V19L12 20H21V12L20 11H12Z',
];

function NumberMark({
  value,
  x,
  y,
  height,
}: {
  value: number;
  x: number;
  y: number;
  height: number;
}) {
  const chars = String(value).split('');
  const width = chars.length * 38 - 6;
  return (
    <g
      transform={`translate(${x} ${y}) scale(${Math.min(height / 50, 105 / width)} ${height / 50}) translate(${-width / 2} 0)`}
      fillRule="evenodd"
    >
      {chars.map((c, i) => (
        <path
          key={i}
          transform={`translate(${i * 38})`}
          d={digits[Number(c)]}
        />
      ))}
    </g>
  );
}

function SidePlate({
  team,
  score,
  home,
  id,
}: {
  team: Team;
  score: number;
  home: boolean;
  id: string;
}) {
  const colors = getTeamColorPalette(team.id);
  const logo = teamLogoUrl(team.id, { preferDark: true, forceRegular: false });
  return (
    <svg x={home ? 271 : 0} y="88" width="129" height="132" overflow="hidden">
      <rect width="129" height="132" fill={colors.primary} />
      <rect width="129" height="132" fill={`url(#${id}-panel)`} />
      <image
        href={logo}
        x={home ? 4 : -39}
        y="-15"
        width="164"
        height="164"
        opacity=".34"
        style={{ filter: 'grayscale(1) brightness(1.7)' }}
      />
      <rect y="123" width="129" height="9" fill={colors.secondary} />
      <g
        stroke="#23262b"
        strokeWidth="2.6"
        paintOrder="stroke"
        fill="#fafafa"
        style={{ filter: 'drop-shadow(0px 1.5px 1.6px #0009)' }}
      >
        <text
          x="64.5"
          y="47"
          textAnchor="middle"
          fontWeight="1000"
          fontSize="47"
          textLength={Math.min(110, team.code.length * 27)}
          lengthAdjust="spacingAndGlyphs"
          strokeWidth="3.4"
        >
          {team.code}
        </text>
        <NumberMark value={score} x={64.5} y={59} height={52} />
      </g>
    </svg>
  );
}

// Second sits higher and farther back. It is painted first so the left
// bag (third base) and the right bag stay above it where they overlap.
const bags = [
  'M147 201L193 217L129 240L87 218Z',
  'M200 187L243 198L200 213L157 198Z',
  'M253 201L313 218L271 240L207 217Z',
];
function Bases({ game, id }: { game: Game; id: string }) {
  return (
    <g
      strokeLinejoin="round"
      style={{ filter: 'drop-shadow(0px 3px 2.5px #0009)' }}
    >
      {[1, 0, 2].map((i) => {
        const path = bags[i];
        const on = !!game.bases[2 - i];
        return (
          <g key={i}>
            <path
              d={path}
              transform="translate(0 8)"
              fill="#282828"
              stroke="#181818"
              strokeWidth="3"
            />
            <path
              d={path}
              transform="translate(0 4)"
              fill={`url(#${id}-edge)`}
              stroke="#4b4b4b"
              strokeWidth="5"
            />
            <path
              d={path}
              fill={`url(#${id}-${on ? 'occupied' : 'empty'})`}
              stroke={on ? '#ffec71' : '#fafafa'}
              strokeWidth="1.4"
            />
          </g>
        );
      })}
    </g>
  );
}

function nameWidth(name: string) {
  // Condense long surnames before they reach the right-aligned statistics.
  return Math.min(
    222,
    Array.from(name).reduce(
      (w, c) => w + ("I.' ".includes(c) ? 7 : 'MW'.includes(c) ? 21 : 16),
      0,
    ),
  );
}

export function BroadcastScoreBug({
  game,
  clubs,
  event,
  size = 'medium',
}: {
  game: Game;
  clubs: Team[];
  event?: Play;
  size?: ScorebugSize;
}) {
  const id = useId();
  const { side, pitcher, pitcherIndex, batter } = matchup(clubs, game, event);
  const offense = game.sides[side];
  const index = event?.batter ?? offense.order[offense.current];
  const slot = offense.order.indexOf(index);
  const line = offense.batters[index] ?? { h: 0, ab: 0 };
  // The game state can advance to the next half while a third-out replay is rolling.
  const changing = event && !event.scenario && event.side !== game.side;
  const inning = changing ? event.inning : game.inning;
  const outCount = changing ? event.outs : game.outs;
  const pitches = game.sides[1 - side].pitchers[pitcherIndex]?.pitches ?? 0;
  const arm = backName(pitcher.name);
  const hitter = backName(batter.name);
  const count = game.balls + '-' + game.strikes;
  const outs = outCount === 1 ? 'OUT' : 'OUTS';
  const runners = game.bases.flatMap((r, i) =>
    r ? ['first', 'second', 'third'][i] : [],
  );
  const score = clubs
    .map((team, i) => team.code + ' ' + game.sides[i].score)
    .join(', ');
  const label = game.done
    ? 'Final. ' + score
    : `${score}. ${side ? 'Bottom' : 'Top'} ${inning}, ${count}, ${outCount} ${outs}. ${runners.length ? 'Runners on ' + runners.join(', ') : 'Bases empty'}. ${arm} pitching, ${pitches} ${pitches === 1 ? 'pitch' : 'pitches'}. ${hitter} batting, ${line.h} for ${line.ab}.`;
  return (
    <svg
      className="sim-fox-score"
      data-size={size}
      viewBox="0 0 400 251"
      role="img"
      aria-label={label}
      fontFamily="Arial, Helvetica, sans-serif"
      fontWeight="700"
      fill="#fff"
    >
      <defs>
        <linearGradient id={id + '-shade'}>
          <stop stopColor="#fff" stopOpacity=".07" />
          <stop offset="1" stopColor="#000" stopOpacity=".34" />
        </linearGradient>
        <linearGradient id={id + '-panel'} x2="1" y2="1">
          <stop stopColor="#000" stopOpacity=".35" />
          <stop offset="1" stopColor="#000" stopOpacity=".1" />
        </linearGradient>
        <linearGradient id={id + '-center'} x2="0" y2="1">
          <stop offset=".6" stopColor="#f3f3f2" />
          <stop offset="1" stopColor="#8a8a88" />
        </linearGradient>
        <linearGradient id={id + '-edge'}>
          <stop stopColor="#666" />
          <stop offset=".45" stopColor="#b2b2b2" />
          <stop offset=".52" stopColor="#555" />
          <stop offset="1" stopColor="#282828" />
        </linearGradient>
        <linearGradient id={id + '-empty'} x2="0" y2="1">
          <stop stopColor="#ccc" />
          <stop offset="1" stopColor="#f5f5f5" />
        </linearGradient>
        <linearGradient id={id + '-occupied'} x2="0" y2="1">
          <stop stopColor="#fff640" />
          <stop offset="1" stopColor="#ffb310" />
        </linearGradient>
      </defs>
      {!game.done && (
        <g fontSize="29.5">
          <rect
            width="400"
            height="40"
            fill={getTeamColorPalette(clubs[1 - side].id).primary}
          />
          <rect
            y="40"
            width="400"
            height="39"
            fill={getTeamColorPalette(clubs[side].id).primary}
          />
          <rect width="400" height="79" fill={`url(#${id}-shade)`} />
          <text
            x="42"
            y="30.5"
            textLength={nameWidth(arm)}
            lengthAdjust="spacingAndGlyphs"
          >
            {arm}
          </text>
          <text
            x="386"
            y="30.5"
            textAnchor="end"
            textLength={34 + 16 * String(pitches).length}
            lengthAdjust="spacingAndGlyphs"
          >
            P: {pitches}
          </text>
          {slot >= 0 && (
            <text x="14" y="70" textLength="21" lengthAdjust="spacingAndGlyphs">
              {slot + 1}.
            </text>
          )}
          <text
            x="42"
            y="70"
            textLength={nameWidth(hitter)}
            lengthAdjust="spacingAndGlyphs"
          >
            {hitter}
          </text>
          <text
            x="386"
            y="70"
            textAnchor="end"
            textLength={
              50 + 16 * (String(line.h).length + String(line.ab).length)
            }
            lengthAdjust="spacingAndGlyphs"
          >
            {line.h}
            <tspan fontSize="23"> FOR </tspan>
            {line.ab}
          </text>
        </g>
      )}
      <SidePlate
        team={clubs[0]}
        score={game.sides[0].score}
        home={false}
        id={id}
      />
      <SidePlate team={clubs[1]} score={game.sides[1].score} home id={id} />
      <rect
        x="129"
        y="88"
        width="142"
        height="132"
        fill={`url(#${id}-center)`}
      />
      <g fill="#161616" fontWeight="900">
        {game.done ? (
          <text
            x="200"
            y="166"
            fontSize="37"
            textAnchor="middle"
            textLength="106"
            lengthAdjust="spacingAndGlyphs"
          >
            FINAL
          </text>
        ) : (
          <>
            <path
              d={side ? 'M143 110H159L151 124Z' : 'M143 123H159L151 109Z'}
            />
            <NumberMark
              value={inning}
              height={27}
              x={174 + (String(inning).length - 1) * 10}
              y={104}
            />
            {(game.balls > 0 || game.strikes > 0) && (
              <text
                x="259"
                y="130"
                textAnchor="end"
                fontSize="33"
                textLength="49"
                lengthAdjust="spacingAndGlyphs"
              >
                {count}
              </text>
            )}
            <NumberMark
              value={outCount}
              x={outCount === 1 ? 166 : 161}
              y={147}
              height={27}
            />
            <text
              x={outCount === 1 ? 184 : 181}
              y="174"
              fontSize="30"
              textLength={outCount === 1 ? 53 : 68}
              lengthAdjust="spacingAndGlyphs"
            >
              {outs}
            </text>
          </>
        )}
      </g>
      {!game.done && <Bases game={game} id={id} />}
    </svg>
  );
}

function gem(x: number, y: number, r: number) {
  return `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`;
}

// Optical centers measured from the cropped 2030 × 610 lower third.
// Both panels use the same inset border, score column and cap-logo sizing.
function RsnPanel({
  team,
  score,
  home,
  id,
}: {
  team: Team;
  score: number;
  home: boolean;
  id: string;
}) {
  const divider = home ? 1677 : 353;
  const digits = String(score).length;
  return (
    <g>
      <rect
        x={home ? 1015 : 0}
        width="1015"
        height="432"
        fill={getTeamColorPalette(team.id).primary}
      />
      <rect
        x={home ? 1015 : 0}
        width="1015"
        height="432"
        fill={`url(#${id}-light)`}
      />
      <rect
        x={divider - 4}
        y="12"
        width="12"
        height="413"
        fill="#000"
        opacity=".38"
      />
      <rect
        x={divider + (home ? 4 : -4)}
        y="14"
        width="3"
        height="410"
        fill="#fff"
        opacity=".16"
      />
      <image
        href={teamLogoUrl(team.id, { preferDark: true, forceRegular: false })}
        x={(home ? 1476 : 555) - 194}
        y="18"
        width="388"
        height="388"
        preserveAspectRatio="xMidYMid meet"
        style={{ filter: 'drop-shadow(0px 15px 12px #0007)' }}
      />
      <text
        x={home ? 1852 : 180}
        y="303"
        fontSize="250"
        fontWeight="700"
        textLength={digits === 1 ? 145 : 298}
        lengthAdjust="spacingAndGlyphs"
        style={{ filter: 'drop-shadow(0px 6px 8px #0003)' }}
      >
        {score}
      </text>
    </g>
  );
}

export function RsnScoreBug({
  game,
  clubs,
  event,
  size = 'medium',
}: {
  game: Game;
  clubs: Team[];
  event?: Play;
  size?: ScorebugSize;
}) {
  const id = useId();
  const changing = event && !event.scenario && event.side !== game.side;
  const half = event?.side ?? game.side;
  const inning = changing ? event.inning : game.inning;
  const outCount = changing ? event.outs : game.outs;
  const runners = game.bases.flatMap((r, i) =>
    r ? ['first', 'second', 'third'][i] : [],
  );
  const scoreLine = clubs
    .map((team, i) => team.code + ' ' + game.sides[i].score)
    .join(', ');
  const outWord = outCount === 1 ? 'OUT' : 'OUTS';
  const label = game.done
    ? 'Final. ' + scoreLine
    : `${scoreLine}. ${half ? 'Bottom' : 'Top'} ${inning}, ${game.balls}-${game.strikes}, ${outCount} ${outWord}. ${runners.length ? 'Runners on ' + runners.join(', ') : 'Bases empty'}.`;
  const bases = [
    { x: 1015, y: 178, base: 1 },
    { x: 889, y: 305, base: 2 },
    { x: 1141, y: 305, base: 0 },
  ];
  return (
    <svg
      className="sim-rsn-score"
      data-size={size}
      viewBox="0 0 2030 610"
      role="img"
      aria-label={label}
      fontFamily="'Arial', 'Helvetica Neue', sans-serif"
      textAnchor="middle"
      fill="#fff"
      fontWeight="700"
    >
      <defs>
        <clipPath id={id + '-bar'}>
          <rect width="2030" height="432" rx="39" />
        </clipPath>
        <radialGradient id={id + '-light'} cx="39%" cy="19%" r="90%">
          <stop stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#000" stopOpacity=".32" />
        </radialGradient>
        <linearGradient id={id + '-black'} x2="0" y2="1">
          <stop stopColor="#090909" />
          <stop offset="1" stopColor="#121212" />
        </linearGradient>
      </defs>
      <rect
        x="160"
        y="382"
        width="1708"
        height="194"
        rx="31"
        stroke="#171717"
        strokeWidth="5"
        fill={`url(#${id}-black)`}
      />
      <rect
        x="162"
        y="382"
        width="1704"
        height="192"
        rx="29"
        stroke="#ffffff"
        strokeOpacity=".22"
        strokeWidth="2"
        fill="none"
      />
      <g clipPath={`url(#${id}-bar)`}>
        {clubs.map((team, i) => (
          <RsnPanel
            key={i}
            team={team}
            score={game.sides[i].score}
            home={i === 1}
            id={id}
          />
        ))}
        <rect
          x="10"
          y="11"
          width="2010"
          height="415"
          rx="32"
          stroke="#000"
          strokeOpacity=".42"
          strokeWidth="6"
          fill="none"
        />
        <rect
          x="13"
          y="14"
          width="2004"
          height="410"
          rx="29"
          stroke="#fff"
          strokeOpacity=".10"
          strokeWidth="2"
          fill="none"
        />
      </g>
      <path
        d={gem(1015, 305, 300)}
        fill="#101010"
        stroke="#f7f7f7"
        strokeWidth="7"
      />
      {game.done ? (
        <text
          x="1015"
          y="341"
          fontSize="111"
          textLength="340"
          lengthAdjust="spacingAndGlyphs"
        >
          FINAL
        </text>
      ) : (
        <>
          {bases.map(({ x, y, base }) => {
            const on = !!game.bases[base];
            return (
              <path
                key={base}
                d={gem(x, y, 104)}
                fill={on ? '#fff' : 'none'}
                stroke={on ? '#fff' : '#747474'}
                strokeWidth="6"
              />
            );
          })}
          <path
            d="M985 348L1015 318L1045 348Z"
            fill={half ? '#515151' : '#fff'}
          />
          <text
            x="1015"
            y="489"
            fontSize="157"
            textLength={inning < 10 ? 90 : 168}
            lengthAdjust="spacingAndGlyphs"
          >
            {inning}
          </text>
          <path d="M984 513H1046L1015 545Z" fill={half ? '#fff' : '#515151'} />
          <g fontSize="121">
            <text
              x="550"
              y="547"
              textLength="205"
              lengthAdjust="spacingAndGlyphs"
            >
              {game.balls}-{game.strikes}
            </text>
            <text
              x="1524"
              y="547"
              textLength={outCount === 1 ? 375 : 464}
              lengthAdjust="spacingAndGlyphs"
            >
              {outCount} {outWord}
            </text>
          </g>
        </>
      )}
    </svg>
  );
}
