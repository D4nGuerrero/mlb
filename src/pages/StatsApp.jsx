import { MLB_LEAGUE_ID_BY_TEAM_ID } from '../utils/gameStatus.js';
import { fetchPreviewPeople, PREVIEW_BATCH_SIZE } from '../utils/previewBatch';
import { fetchStatsApiJson, requestErrorMessage } from '../lib/mlb/client';
import { useWatchlist } from '../hooks/useWatchlist';
import WatchlistWarning from '../components/WatchlistWarning';
import { refreshEntries } from '../utils/watchlist';
import { extractStatPreview, statChange } from '../utils/playerPreview';
import { recentDates } from '../utils/dateRange';
import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  mlbTeams,
  teamLogoUrl,
  playerHeadshotUrl,
  FALLBACK_HEADSHOT,
  retiredPlayerTeamOverride,
} from '../utils/mlbHelpers';
import { TabBar, Select, SegmentedControl, BaseballSpinner, LoadingSpinner, stickyTeamAbbrHeadAfterRank, stickyTeamAbbrCellAfterRank, stickyRankHead, stickyRankCell, statHead, statCell, TABLE_SCROLL, TABLE_BASE, TABLE_LAYOUT } from '../components/ui';
import { TABLE_TEXT_CLASS } from '../theme/tableTheme';
import TeamAbbrCell from '../components/TeamAbbrCell';
import { restoreListScroll, saveListScroll } from '../utils/listScrollRestore';
import {
  CURRENT_SEASON as impactYear, PREVIOUS_SEASON as previousYear,
  enrichMoversWithDeltaScores, loadSeasonProgress,
  formatDeltaScore,
} from '../utils/playerDeltaScore';
import { useTheme } from '../context/ThemeContext.jsx';

const STATS_APP_RETURN_KEY = 'stats-center:return';
const STATS_APP_SCROLL_KEY = 'stats-center';

const TEAM_OPTIONS = mlbTeams.map((t) => ({
  value: t.id,
  label: `${t.name} (${t.abbr})`,
}));
const MLB_TEAM_ID_SET = new Set(mlbTeams.map((t) => t.id));
const MLB_SCOPE_LOGO = 'https://www.mlbstatic.com/team-logos/league-on-dark/1.svg';
const AL_SCOPE_LOGO = 'https://www.mlbstatic.com/team-logos/team-cap-on-dark/159.svg';
const NL_SCOPE_LOGO = 'https://www.mlbstatic.com/team-logos/team-cap-on-dark/160.svg';

const HOT_COLD_SCOPE_OPTIONS = [
  { value: 'all', label: 'All Teams', icon: MLB_SCOPE_LOGO },
  { value: 'AL', label: 'American League', icon: AL_SCOPE_LOGO },
  { value: 'NL', label: 'National League', icon: NL_SCOPE_LOGO },
  ...mlbTeams.map((t) => ({
    value: String(t.id),
    label: `${t.name} (${t.abbr})`,
    icon: teamLogoUrl(t.id),
  })),
];

const HOT_COLD_DAY_OPTIONS = [
  { value: 10, label: 'Last 10 Days' },
  { value: 15, label: 'Last 15 Days' },
  { value: 30, label: 'Last 30 Days' },
];

function filterHotColdPlayers(players, scope) {
  if (scope === 'all') return players;

  return players.filter((split) => {
    const teamId = Number(split.team?.id);
    if (!teamId) return false;
    const league = Number(split.league?.id ?? split.team?.league?.id ?? MLB_LEAGUE_ID_BY_TEAM_ID[teamId]);
    if (scope === 'AL') return league === 103;
    if (scope === 'NL') return league === 104;
    return teamId === Number(scope);
  });
}

function isHotColdTeamScope(scope) {
  return !['all', 'AL', 'NL'].includes(scope);
}

function sortHotColdByOps(players) {
  return [...players].sort((a, b) => (Number(b.stat?.ops) || 0) - (Number(a.stat?.ops) || 0));
}

function buildHotColdLists(rawPlayers, scope) {
  const minPlateAppearances = isHotColdTeamScope(scope) ? 1 : 15;
  const eligible = rawPlayers.filter((s) => (Number(s.stat?.plateAppearances) || 0) >= minPlateAppearances);
  const scoped = sortHotColdByOps(filterHotColdPlayers(eligible, scope));

  return {
    scoped,
    hot: scoped.slice(0, 10),
    cold: [...scoped].reverse().slice(0, 10),
  };
}

function opsToneClass(ops) {
  const value = Number(ops) || 0;
  if (value >= 1) return 'text-red-400 drop-shadow-[0_0_12px_rgba(248,113,113,0.35)]';
  if (value >= 0.9) return 'text-orange-400 drop-shadow-[0_0_12px_rgba(251,146,60,0.28)]';
  if (value >= 0.8) return 'text-amber-300';
  if (value >= 0.73) return 'text-lime-200';
  if (value >= 0.68) return 'text-slate-200';
  if (value >= 0.6) return 'text-cyan-200';
  return 'text-sky-200 drop-shadow-[0_0_14px_rgba(186,230,253,0.35)]';
}

function opsRowToneClass(ops) {
  const value = Number(ops) || 0;
  if (value >= 1) return 'from-red-500/16 via-orange-500/6';
  if (value >= 0.9) return 'from-orange-500/14 via-amber-500/5';
  if (value >= 0.8) return 'from-amber-500/10 via-slate-800/0';
  if (value >= 0.73) return 'from-lime-500/7 via-slate-800/0';
  if (value >= 0.68) return 'from-slate-700/20 via-slate-800/0';
  if (value >= 0.6) return 'from-cyan-500/8 via-slate-800/0';
  return 'from-sky-300/12 via-cyan-300/5';
}

function loadStatsReturnState(key) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STATS_APP_RETURN_KEY) ?? 'null');
    if (saved?.key !== key) return null;
    if (saved.impactYear !== impactYear) {
      if (Number(impactYear) !== 2026 || saved.impactYear != null) {
        return { ...saved, exodusResults: [], acquisitionResults: [], impactRankings: [] };
      }
      for (const row of [...(saved.exodusResults ?? []), ...(saved.acquisitionResults ?? [])]) {
        row.previousTeams ??= row.teams2025 ?? [];
        row.currentTeams ??= row.teams2026 ?? [];
      }
    }
    return saved;
  } catch {
    return null;
  }
}

function saveStatsReturnState(state) {
  try {
    sessionStorage.setItem(STATS_APP_RETURN_KEY, JSON.stringify(state));
  } catch {
    /* ignore quota / private mode */
  }
}

function sortMoversByChange(players) {
  return [...players].sort((a, b) => {
    const changeDiff = (b.deltaScore ?? 0) - (a.deltaScore ?? 0);
    if (changeDiff !== 0) return changeDiff;
    return (b.currentValue ?? 0) - (a.currentValue ?? 0);
  });
}

function restoredArray(value) {
  return Array.isArray(value) ? value : [];
}

function restoredNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// ─── Pure helpers ─────────────────────────────────────────────────────────
const getGamesPlayed = (person) => {
  let maxSeason = 0;
  let maxCareer = 0;
  for (const block of person.stats ?? []) {
    const gp = Number(block.splits?.[0]?.stat?.gamesPlayed) || 0;
    if (block.type?.displayName === 'season') maxSeason = Math.max(maxSeason, gp);
    else if (block.type?.displayName === 'career') maxCareer = Math.max(maxCareer, gp);
  }
  return maxSeason > 0 ? maxSeason : maxCareer;
};

const getLastSeasonPlayed = (person) => {
  if (person.lastPlayedDate) {
    const year = Number(String(person.lastPlayedDate).slice(0, 4));
    if (Number.isFinite(year) && year > 0) return year;
  }
  return 0;
};

const hasMlbTeamInStats = (person) =>
  (person.stats ?? []).some((block) =>
    (block.splits ?? []).some((split) => MLB_TEAM_ID_SET.has(Number(split.team?.id))),
  );

const isMlbPerson = (person) =>
  MLB_TEAM_ID_SET.has(Number(person.currentTeam?.id)) ||
  Boolean(person.mlbDebutDate) ||
  hasMlbTeamInStats(person);

const isCurrentMlbPerson = (person) =>
  MLB_TEAM_ID_SET.has(Number(person.currentTeam?.id));

const normalizeName = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').toLowerCase();

function sortSearchResults(people, query) {
  const exact = normalizeName(query);
  return [...people].sort((a, b) => {
    const exactDiff = Number(normalizeName(b.fullName) === exact) - Number(normalizeName(a.fullName) === exact);
    if (exactDiff) return exactDiff;
    const currentMlbDiff = Number(isCurrentMlbPerson(b)) - Number(isCurrentMlbPerson(a));
    if (currentMlbDiff !== 0) return currentMlbDiff;
    const mlbDiff = Number(isMlbPerson(b)) - Number(isMlbPerson(a));
    if (mlbDiff !== 0) return mlbDiff;
    if (a.active !== b.active) return a.active ? -1 : 1;
    const seasonDiff = getLastSeasonPlayed(b) - getLastSeasonPlayed(a);
    if (seasonDiff !== 0) return seasonDiff;
    const gpDiff = getGamesPlayed(b) - getGamesPlayed(a);
    if (gpDiff !== 0) return gpDiff;
    return (a.fullName ?? '').localeCompare(b.fullName ?? '');
  });
}

const getPrimaryMlbTeamFromPersonStats = (person) => {
  const teams = new Map();

  for (const block of person.stats ?? []) {
    const splits = block.splits ?? [];
    for (const split of splits) {
      const team = split.team;
      if (!team?.id || !MLB_TEAM_ID_SET.has(Number(team.id))) continue;
      const games = Number(split.stat?.gamesPlayed ?? split.stat?.games ?? 0);
      const prev = teams.get(team.id) ?? { team, games: 0, seasons: new Set() };
      prev.games += Number.isFinite(games) ? games : 0;
      if (split.season) prev.seasons.add(split.season);
      teams.set(team.id, prev);
    }
  }

  return [...teams.values()]
    .sort((a, b) => {
      if (b.games !== a.games) return b.games - a.games;
      return b.seasons.size - a.seasons.size;
    })[0]?.team ?? null;
};

const hasRetiredStatusCode = (person) =>
  (person?.rosterEntries ?? []).some((entry) => entry?.status?.code === 'RET');

const shouldUseMostPlayedTeam = (person) =>
  person?.active === false && !hasRetiredStatusCode(person);

function mapSearchPerson(person) {
  const retiredTeam = retiredPlayerTeamOverride(person.id);
  const primary = shouldUseMostPlayedTeam(person) ? getPrimaryMlbTeamFromPersonStats(person) : null;
  const displayTeam = retiredTeam ?? primary ?? person.currentTeam;
  return {
    id: Number(person.id),
    fullName: person.fullName,
    team: displayTeam?.name ?? '—',
    teamId: displayTeam?.id,
    position: person.primaryPosition?.abbreviation ?? '',
    headshot: playerHeadshotUrl(person.id),
    active: person.active,
    statsPreview: extractStatPreview(person),
    previewError: false,
  };
}

async function previewBatch(group, signal) {
  try {
    const people = await fetchPreviewPeople(group.map(({ id }) => id), signal);
    return people.map((person, index) => person?.fullName
      ? mapSearchPerson(person)
      : { id: group[index].id, previewError: true });
  } catch (error) {
    return group.map(({ id }) => ({ id, previewError: true, rateLimited: error.status === 429 }));
  }
}

const STAT_PREVIEW_COLS_BY_KIND = {
  hitting: [
    { key: 'avg', label: 'AVG' },
    { key: 'homeRuns', label: 'HR' },
    { key: 'rbi', label: 'RBI' },
    { key: 'ops', label: 'OPS' },
  ],
  pitching: [
    { key: 'era', label: 'ERA' },
    { key: 'record', label: 'W-L' },
    { key: 'strikeOuts', label: 'K' },
    { key: 'whip', label: 'WHIP' },
  ],
};

const processPlayerSeason = (person, season) => {
  const group = person.primaryPosition?.abbreviation === 'P' ? 'pitching' : 'hitting';
  const statsBlock = person.stats?.find((s) => s.group?.displayName?.toLowerCase() === group);
  if (!statsBlock?.splits?.length) return null;

  const splits = statsBlock.splits.filter((sp) => sp.season === season);
  if (!splits.length) return null;

  const teams = [];
  let stat = null;

  for (const split of splits) {
    if (split.team?.id) {
      teams.push({
        id: split.team.id,
        name: split.team.name,
        logo: `https://www.mlbstatic.com/team-logos/team-cap-on-light/${split.team.id}.svg`,
        logoDark: `https://www.mlbstatic.com/team-logos/team-cap-on-dark/${split.team.id}.svg`,
      });
    } else {
      stat = split.stat;
    }
  }

  if (!stat && splits.length > 0) {
    stat = splits[0].stat;
  }

  return { stat: stat ?? {}, teams, group };
};

const getTeamNames = (teams) => teams.map((t) => t.name).join(' / ') || 'N/A';

const EXODUS_HERO_STATS = {
  hitting: ['avg', 'obp', 'slg', 'ops'],
  pitching: ['era', 'whip', 'strikeoutsPer9Inn', 'winPercentage'],
};

const HERO_LABELS = {
  avg: 'AVG', obp: 'OBP', slg: 'SLG', ops: 'OPS',
  era: 'ERA', whip: 'WHIP', strikeoutsPer9Inn: 'K/9', winPercentage: 'W%',
};

const LOWER_IS_BETTER = new Set(['era', 'whip']);

const SCORE_TONE_STYLES = {
  positive: {
    card: 'border-emerald-500/35 bg-gradient-to-b from-emerald-500/[0.12] via-slate-950 to-black hover:border-emerald-500/50',
    glow: 'bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.18),transparent_50%)]',
    badge: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300',
    photo: 'bg-emerald-500/20',
  },
  negative: {
    card: 'border-red-500/35 bg-gradient-to-b from-red-500/[0.10] via-slate-950 to-black hover:border-red-500/50',
    glow: 'bg-[radial-gradient(circle_at_top,rgba(239,68,68,0.16),transparent_50%)]',
    badge: 'bg-red-500/15 border-red-500/30 text-red-300',
    photo: 'bg-red-500/20',
  },
  neutral: {
    card: 'border-slate-600/60 bg-gradient-to-b from-slate-900 via-slate-950 to-black hover:border-slate-500/50',
    glow: 'bg-[radial-gradient(circle_at_top,rgba(148,163,184,0.10),transparent_50%)]',
    badge: 'bg-slate-700/50 border-slate-600/60 text-slate-300',
    photo: 'bg-slate-500/20',
  },
};

// ─── Sub-components ───────────────────────────────────────────────────────
function StatPreviewStrip({ preview }) {
  if (!preview) return null;
  const columns = STAT_PREVIEW_COLS_BY_KIND[preview.kind] ?? STAT_PREVIEW_COLS_BY_KIND.hitting;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 leading-4">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {preview.label}
      </span>
      {columns.map(({ key, label }) => (
        <span key={key} className="text-[11px] sm:text-xs tabular-nums whitespace-nowrap">
          <span className="text-slate-500 mr-1">{label}</span>
          <span className="text-slate-200 font-medium">{preview[key] ?? '—'}</span>
        </span>
      ))}
    </div>
  );
}

function PlayerSearchRow({ onNavigate, player, isWatched, isWatchAnimating, onToggleWatch }) {
  const { isDark } = useTheme();
  const inlineLogoSrc = player.teamId
    ? teamLogoUrl(player.teamId, isDark ? { preferDark: true } : { forceRegular: true })
    : '';

  return (
    <div className="relative flex items-start gap-3 px-4 py-3 border-b border-slate-800/50 hover:bg-slate-800/25 transition-colors">
      <Link onKeyDown={onNavigate ? (event) => {
        if (!['ArrowDown', 'ArrowUp', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        const links = [...document.querySelectorAll('[data-result]')];
        const target = links[links.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
        if (event.key === 'Escape' || (!target && event.key === 'ArrowUp')) document.querySelector('input[aria-label="Player name"]')?.focus();
        else target?.focus();
      } : undefined} data-result={onNavigate ? player.id : undefined} onClick={onNavigate} to={`/player/${player.id}`} className="flex items-start gap-3 flex-1 min-w-0 min-h-24">
        <div className="relative w-16 min-[360px]:w-20 sm:w-24 h-24 flex-shrink-0 overflow-hidden">
          <img
            loading="lazy" decoding="async" src={playerHeadshotUrl(player.id)}
            alt=""
            className="relative z-10 h-24 w-full object-contain"
            onError={(e) => { e.currentTarget.src = FALLBACK_HEADSHOT; }}
          />
        </div>

        <div className="flex-1 min-w-0">
          <div className="font-semibold text-sm leading-8 truncate pr-20 hover:text-accent-400 transition-colors" title={player.fullName}>
            {player.fullName}
          </div>

          <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-400">
            {player.teamId && (
              <img
                loading="lazy" decoding="async" src={inlineLogoSrc}
                alt=""
                className="w-4 h-4 object-contain flex-shrink-0"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            )}
            <span className="truncate">{player.team}</span>
            {player.position && (
              <span className="text-slate-600">· {player.position}</span>
            )}
          </div>

          {player.previewError
            ? <span className="text-xs text-slate-400">Preview unavailable</span>
            : <StatPreviewStrip preview={player.statsPreview} />}
        </div>
      </Link>

      <button
        type="button"
        onClick={() => onToggleWatch(player)}
        className={[
          'absolute right-3 text-xs px-2 py-1.5 font-semibold rounded-xl flex items-center gap-1 border transition-all active:scale-[0.98] flex-shrink-0 mt-0.5',
          isWatchAnimating ? 'watch-pop' : '',
          isWatched
            ? isDark
              ? 'bg-red-500/10 hover:bg-red-500/20 text-red-300 border-red-500/30'
              : 'bg-red-50 hover:bg-red-100 text-red-700 border-red-300'
            : isDark
              ? 'bg-yellow-400/10 hover:bg-yellow-400/20 text-yellow-400 border-yellow-400/30'
              : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300',
        ].join(' ')}
      >
        {isWatched ? '✕ Unwatch' : '★ Watch'}
      </button>
    </div>
  );
}

function HotColdPlayerRow({ player, team, ops, rank, accentClass, days = 10, onPlayerClick }) {
  const { isDark } = useTheme();
  const playerId = player?.id;
  const watermarkSrc = team?.id
    ? teamLogoUrl(team.id, { preferDark: isDark })
    : '';
  const inlineLogoSrc = team?.id
    ? teamLogoUrl(team.id, isDark ? { preferDark: true } : { forceRegular: true })
    : '';
  const className = 'flex items-center gap-3 px-4 pt-4 border-b border-slate-800/40 hover:bg-slate-800/25 transition-colors cursor-pointer block w-full';
  const content = (
    <>
      <span className="w-10 text-center flex-shrink-0 font-black text-3xl italic text-slate-200 leading-none select-none">
        {rank}
      </span>
      <div className="relative w-20 h-20 flex-shrink-0 overflow-hidden">
        {team?.id && (
          <img
            src={watermarkSrc}
            alt=""
            className={`absolute top-12 left-8 w-[150px] h-[150px] max-w-none -translate-x-1/2 -translate-y-1/2 object-contain pointer-events-none ${isDark ? 'opacity-50' : 'opacity-100'}`}
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.dataset.fallback && team?.id) {
                img.dataset.fallback = '1';
                img.src = teamLogoUrl(team.id, { forceRegular: true });
                return;
              }
              img.style.display = 'none';
            }}
          />
        )}
        <img
          src={playerHeadshotUrl(playerId)}
          alt=""
          className="relative z-10 w-20 h-20 object-cover"
          onError={(e) => { e.currentTarget.src = FALLBACK_HEADSHOT; }}
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm truncate hover:text-accent-400 transition-colors">
          {player?.fullName ?? '—'}
        </div>
        <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
          {team?.id && (
            <img
              src={inlineLogoSrc}
              alt=""
              className="w-3.5 h-3.5 object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          )}
          <span className="truncate">{team?.name}</span>
        </div>
      </div>
      <div className="text-right flex-shrink-0">
        <div className={`font-display text-xl tabular-nums ${accentClass}`}>{ops ?? '—'}</div>
        <div className="text-[10px] text-slate-500">OPS ({days}d)</div>
      </div>
    </>
  );

  if (!playerId) {
    return <div className={className}>{content}</div>;
  }

  return (
    <Link to={`/player/${playerId}`} className={className} onClick={onPlayerClick}>
      {content}
    </Link>
  );
}

function TeamHotColdAvatar({ teamId, playerId }) {
  const { isDark } = useTheme();
  const watermarkSrc = teamId
    ? teamLogoUrl(teamId, { preferDark: isDark })
    : '';
  return (
    <div className="relative w-14 h-14 flex-shrink-0 overflow-hidden">
      {teamId && (
        <img
          src={watermarkSrc}
          alt=""
          className={`absolute top-8 left-6 w-24 h-24 max-w-none -translate-x-1/2 -translate-y-1/2 object-contain pointer-events-none ${isDark ? 'opacity-35' : 'opacity-100'}`}
          onError={(e) => {
            const img = e.currentTarget;
            if (!img.dataset.fallback && teamId) {
              img.dataset.fallback = '1';
              img.src = teamLogoUrl(teamId, { forceRegular: true });
              return;
            }
            img.style.display = 'none';
          }}
        />
      )}
      <img
        src={playerHeadshotUrl(playerId)}
        alt=""
        className="relative z-10 w-14 h-14 object-cover"
        onError={(e) => { e.currentTarget.src = FALLBACK_HEADSHOT; }}
      />
    </div>
  );
}

function TeamHotColdPlayerRow({ split, rank, days = 10, onPlayerClick }) {
  const player = split?.player;
  const team = split?.team;
  const stat = split?.stat ?? {};
  const playerId = player?.id;
  const ops = stat.ops ?? split?.value;
  const rowTone = opsRowToneClass(ops);
  const statTone = opsToneClass(ops);
  const className = `group flex items-center gap-3 px-4 py-3 border-b border-slate-800/50 bg-gradient-to-r to-transparent hover:bg-slate-800/25 transition-colors cursor-pointer w-full ${rowTone}`;
  const content = (
    <>
      <span className="w-9 text-center flex-shrink-0 font-black text-2xl italic text-slate-200 leading-none select-none">
        {rank}
      </span>
      <TeamHotColdAvatar teamId={team?.id} playerId={playerId} />
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm truncate group-hover:text-accent-400 transition-colors">
          {player?.fullName ?? '—'}
        </div>
        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
          <span>{team?.name ?? '—'}</span>
          <span>{Number(stat.plateAppearances) || 0} PA</span>
          <span>{stat.homeRuns ?? 0} HR</span>
          <span>{stat.rbi ?? 0} RBI</span>
        </div>
      </div>
      <div className="text-right flex-shrink-0">
        <div className={`font-display text-2xl tabular-nums ${statTone}`}>{ops ?? '—'}</div>
        <div className="text-[10px] text-slate-500">OPS ({days}d)</div>
      </div>
    </>
  );

  if (!playerId) return <div className={className}>{content}</div>;
  return (
    <Link to={`/player/${playerId}`} className={className} onClick={onPlayerClick}>
      {content}
    </Link>
  );
}

function WatchlistSection({ watchlist, watchAnimId, onToggleWatch, onClear }) {
  const { isDark } = useTheme();
  if (!watchlist.length) return null;
  return (
    <div className={[
      'rounded-3xl overflow-hidden border',
      isDark ? 'bg-slate-900 border-yellow-500/20' : 'bg-white border-amber-300/60 shadow-sm',
    ].join(' ')}>
      <div className={[
        'px-4 py-3 border-b flex items-center justify-between gap-2',
        isDark ? 'border-slate-800' : 'border-amber-200/80',
      ].join(' ')}>
        <div className={[
          'text-xs font-semibold uppercase tracking-wider',
          isDark ? 'text-yellow-300/90' : 'text-amber-800',
        ].join(' ')}>
          ★ Watchlist · {watchlist.length} player{watchlist.length !== 1 ? 's' : ''}
        </div>
        <button
          type="button"
          onClick={onClear}
          className="text-[11px] text-slate-500 hover:text-red-400 transition-colors"
        >
          Clear all
        </button>
      </div>
      {watchlist.map((player) => (
        <PlayerSearchRow
          key={player.id}
          player={player}
          isWatched
          isWatchAnimating={watchAnimId === player.id}
          onToggleWatch={onToggleWatch}
        />
      ))}
    </div>
  );
}

function MoverPlayerCard({ player, onPlayerClick }) {
  const heroStats = EXODUS_HERO_STATS[player.group] || EXODUS_HERO_STATS.hitting;
  const tone = SCORE_TONE_STYLES[player.scoreTone] || SCORE_TONE_STYLES.neutral;

  return (
    <div className={`group relative overflow-hidden rounded-2xl sm:rounded-3xl border shadow-xl shadow-black/25 transition-all duration-300 hover:-translate-y-0.5 ${tone.card}`}>
      <div className={`absolute inset-0 pointer-events-none ${tone.glow}`} />

      <div className="relative p-4 sm:p-5 border-b border-white/5">
        <div className="flex items-start gap-3 sm:gap-4">
          <div className="relative flex-shrink-0">
            <div className={`absolute inset-0 rounded-xl sm:rounded-2xl blur-xl ${tone.photo}`} />
            <img
              src={player.photo}
              alt={player.fullName}
              className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl object-cover border border-white/10 shadow-lg"
              onError={(e) => (e.target.src = FALLBACK_HEADSHOT)}
            />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Link
                  to={`/player/${player.playerId}`}
                  onClick={onPlayerClick}
                  className="text-base sm:text-lg font-bold text-white truncate block hover:text-emerald-400 transition-colors"
                >
                  {player.fullName}
                </Link>
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mt-0.5">
                  Role-adjusted {previousYear} → {impactYear}
                  {player.limitedMetrics && <span className="block text-amber-400">Limited advanced data</span>}
                </div>
              </div>
              <div className={`flex-shrink-0 px-2.5 py-1 rounded-xl border text-center ${tone.badge}`}>
                <div className="text-[9px] font-semibold uppercase tracking-wider opacity-80">Change</div>
                <div className="text-sm sm:text-base font-black tabular-nums leading-tight">
                  {formatDeltaScore(player.deltaScore ?? 0)}
                </div>
              </div>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2 text-[10px] sm:text-[11px]">
              <div className="rounded-xl border border-white/5 bg-black/20 px-2 py-1.5">
                <div className="text-slate-500 uppercase tracking-wider">{previousYear} Value</div>
                <div className="text-slate-200 font-bold tabular-nums">{player.prevValue ?? '—'}</div>
              </div>
              <div className="rounded-xl border border-white/5 bg-black/20 px-2 py-1.5">
                <div className="text-slate-500 uppercase tracking-wider">{impactYear} Adj</div>
                <div className="text-slate-200 font-bold tabular-nums">{player.currentValue ?? '—'}</div>
              </div>
              <div className="rounded-xl border border-white/5 bg-black/20 px-2 py-1.5">
                <div className="text-slate-500 uppercase tracking-wider">Role</div>
                <div className="text-slate-200 font-bold tabular-nums">
                  {player.roleWeight != null ? `${Math.round(player.roleWeight * 100)}%` : '—'}
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 text-xs sm:text-sm">
              <div className="flex items-center gap-2 min-w-0">
                {player.previousTeams.map((t, i) => (
                  <img
                    key={i}
                    src={t.logoDark}
                    alt={t.name}
                    className="w-7 h-7 sm:w-8 sm:h-8 object-contain flex-shrink-0"
                    onError={(e) => (e.target.style.display = 'none')}
                  />
                ))}
                <span className="truncate text-slate-300 font-medium">{getTeamNames(player.previousTeams)}</span>
              </div>

              <div className="hidden sm:flex w-7 h-7 rounded-full bg-slate-800 border border-white/5 items-center justify-center flex-shrink-0">
                <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </div>
              <div className="sm:hidden text-[10px] font-semibold uppercase tracking-wider text-slate-500">→</div>

              <div className="flex items-center gap-2 min-w-0">
                {player.currentTeams.map((t, i) => (
                  <img
                    key={i}
                    src={t.logoDark}
                    alt={t.name}
                    className="w-7 h-7 sm:w-8 sm:h-8 object-contain flex-shrink-0"
                    onError={(e) => (e.target.style.display = 'none')}
                  />
                ))}
                <span className="truncate font-medium text-slate-200">{getTeamNames(player.currentTeams)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          {heroStats.map((k) => {
            const { text, improved, declined } = statChange(
              player.statsPrev?.[k], player.statsCurrent?.[k], LOWER_IS_BETTER.has(k),
            );

            return (
              <div
                key={k}
                className={`relative overflow-hidden rounded-xl sm:rounded-2xl border transition-all duration-300 ${
                  improved
                    ? 'border-emerald-500/20 bg-gradient-to-b from-emerald-500/[0.10] via-slate-900 to-slate-950'
                    : declined
                    ? 'border-red-500/20 bg-gradient-to-b from-red-500/[0.08] via-slate-900 to-slate-950'
                    : 'border-white/5 bg-gradient-to-b from-slate-900 to-slate-950'
                }`}
              >
                <div className="relative p-2.5 sm:p-3">
                  <div className="flex items-center justify-between gap-1">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      {HERO_LABELS[k] || k.toUpperCase()}
                    </div>
                    <div
                      className={`flex items-center justify-center rounded-full border w-4 h-4 sm:w-5 sm:h-5 ${
                        improved
                          ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400'
                          : declined
                          ? 'border-red-500/20 bg-red-500/10 text-red-400'
                          : 'border-slate-700 bg-slate-800 text-slate-500'
                      }`}
                    >
                      {improved ? (
                        <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 3l5 6h-3v8H8V9H5l5-6z" clipRule="evenodd" />
                        </svg>
                      ) : declined ? (
                        <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 17l-5-6h3V3h4v8h3l-5 6z" clipRule="evenodd" />
                        </svg>
                      ) : (
                        <div className="w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full bg-slate-500" />
                      )}
                    </div>
                  </div>

                  <div className="mt-2 sm:mt-3">
                    <div className="text-lg sm:text-2xl font-black tracking-tight text-white leading-none">
                      {player.statsCurrent?.[k] ?? '—'}
                    </div>
                    <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1">
                      <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">Prev: {player.statsPrev?.[k] ?? '—'}</div>
                      <div
                        className={`text-[10px] sm:text-[11px] font-semibold tabular-nums flex-shrink-0 ${
                          improved ? 'text-emerald-400' : declined ? 'text-red-400' : 'text-slate-500'
                        }`}
                      >
                        {text}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────
export default function StatsApp() {
  const { key } = useLocation();
  const [initialReturnState] = useState(() => loadStatsReturnState(key));
  const restoredName = initialReturnState?.submittedName ?? '';
  const [playerName, setPlayerName] = useState(restoredName);
  const [searchResults, setSearchResults] = useState(() => restoredArray(initialReturnState?.searchResults));
  const [isLoading, setIsLoading] = useState(false);
  const [isSearchEnriching, setIsSearchEnriching] = useState(false);
  const [searchMessage, setSearchMessage] = useState('');
  const [error, setError] = useState(initialReturnState?.previewMessage ?? null);
  const searchRef = useRef(null);
  const hotColdRef = useRef(null);
  const [submittedName, setSubmittedName] = useState(restoredName);
  const [hotColdError, setHotColdError] = useState(null);
  const [hotColdRange, setHotColdRange] = useState(null);
  const [activeTab, setActiveTab] = useState(initialReturnState?.activeTab ?? 'search');
  const [rosterImpactView, setRosterImpactView] = useState(initialReturnState?.rosterImpactView ?? 'exodus');

  const { watchlist, setWatchlist, refreshWatchlist, upsertWatchlistEntry, removeFromWatchlist, storageError, resetStorage } = useWatchlist();
  const [initialWatchlist] = useState(watchlist);
  const [watchAnimId, setWatchAnimId] = useState(null);

  const [formerTeamId, setFormerTeamId] = useState(() => restoredNumber(initialReturnState?.formerTeamId, 140));
  const [exodusResults, setExodusResults] = useState(() => restoredArray(initialReturnState?.exodusResults));
  const [analysis, setAnalysis] = useState({});
  const jobs = useRef({});
  const [missingTeams, setMissingTeams] = useState([]);
  const isAnalyzing = analysis[rosterImpactView] === 'loading';
  useEffect(() => () => {
    for (const controller of Object.values(jobs.current)) controller.abort();
    searchRef.current?.abort();
    hotColdRef.current?.abort();
  }, []);

  const [acquisitionTeamId, setAcquisitionTeamId] = useState(() => restoredNumber(initialReturnState?.acquisitionTeamId, 140));
  const [acquisitionResults, setAcquisitionResults] = useState(() => restoredArray(initialReturnState?.acquisitionResults));

  const [hotColdSourcePlayers, setHotColdSourcePlayers] = useState([]);
  const [hotColdScope, setHotColdScope] = useState(initialReturnState?.hotColdScope ?? 'all');
  const [hotColdDays, setHotColdDays] = useState(initialReturnState?.hotColdDays ?? 10);
  const { scoped: hotColdTeamPlayers, hot: hotPlayers, cold: coldPlayers } = useMemo(
    () => buildHotColdLists(hotColdSourcePlayers, hotColdScope), [hotColdSourcePlayers, hotColdScope],
  );
  const [isHotColdLoading, setIsHotColdLoading] = useState(false);
  const restorePending = useRef(Boolean(initialReturnState?.restoreScroll));

  const [impactRankings, setImpactRankings] = useState(() => restoredArray(initialReturnState?.impactRankings));
  const [isRankingLoading, setIsRankingLoading] = useState(false);
  const [impactProgress, setImpactProgress] = useState({
    current: 0,
    total: 0,
    teamName: '',
  });

  useEffect(() => {
    if (!initialWatchlist.length) return;
    const controller = new AbortController();
    const refresh = async () => {
      for (let i = 0; i < initialWatchlist.length; i += PREVIEW_BATCH_SIZE) {
        const details = await previewBatch(initialWatchlist.slice(i, i + PREVIEW_BATCH_SIZE), controller.signal);
        if (controller.signal.aborted) return;
        refreshWatchlist(details);
        if (details.some((item) => item.rateLimited)) break;
      }
    };
    void refresh();
    return () => controller.abort();
  }, [initialWatchlist, refreshWatchlist]);

  const editSearch = (name) => {
    setPlayerName(name);
    if (name.trim() === submittedName) return;
    searchRef.current?.abort();
    setSubmittedName('');
    setSearchResults([]);
    setSearchMessage('');
    setIsLoading(false);
    setIsSearchEnriching(false);
    setError(null);
  };

  const loadPreviews = async (players, signal) => {
    let failed = 0;
    let next = 0;
    let limited = false;
    const worker = async () => {
      while (!signal.aborted && !limited && next < players.length) {
        const start = next;
        next += PREVIEW_BATCH_SIZE;
        const details = await previewBatch(players.slice(start, next), signal);
        if (signal.aborted) return;
        if (!limited && details.some((item) => item.rateLimited)) {
          limited = true;
          details.push(...players.slice(next).map(({ id }) => ({ id, previewError: true })));
        }
        // Merge by ID so out-of-order responses never move actionable links.
        setSearchResults((rows) => refreshEntries(rows, details));
        refreshWatchlist(details);
        failed += details.filter((item) => item.previewError).length;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (signal.aborted) return;
    setSearchMessage('');
    if (failed) setError(`${failed} unavailable`);
  };

  const retryPreviews = async () => {
    searchRef.current ??= new AbortController();
    const { signal } = searchRef.current;
    setIsSearchEnriching(true);
    setError(null);
    try {
      await loadPreviews(searchResults.filter((row) => row.previewError), signal);
    } finally {
      if (!signal.aborted) setIsSearchEnriching(false);
    }
  };

  const searchPlayers = async () => {
    const name = playerName.trim();
    if (!name || ((isLoading || isSearchEnriching) && name === submittedName)) return;
    searchRef.current?.abort();
    const controller = new AbortController();
    searchRef.current = controller;
    const { signal } = controller;
    setSubmittedName(name);
    setIsLoading(true);
    setSearchMessage('Searching players…');
    setError(null);
    setSearchResults([]);
    try {
      const data = await fetchStatsApiJson('/api/v1/people/search', {
        query: { names: name, sportIds: '1,11,12,13,14,16,23', hydrate: 'currentTeam' },
        ttl: 60_000,
        validate: (data) => Array.isArray(data?.people),
        signal,
      });
      if (signal.aborted) return;
      if (!Array.isArray(data.people)) throw new Error('Invalid player response');
      const people = data.people.filter((p) => p?.id && typeof p.fullName === 'string');
      const sorted = sortSearchResults([...new Map(people.map((p) => [p.id, p])).values()], name);
      if (!sorted.length) {
        setSearchMessage(`No players found for “${name}”. Try part of the name.`);
        return;
      }
      setSearchResults(sorted.map(mapSearchPerson));
      setIsLoading(false);
      setIsSearchEnriching(true);
      setSearchMessage('');
      await loadPreviews(sorted, signal);
    } catch (err) {
      if (signal.aborted) return;
      setError(requestErrorMessage(err, 'players'));
      setSearchMessage('');
    } finally {
      if (!signal.aborted) {
        setIsLoading(false);
        setIsSearchEnriching(false);
      }
    }
  };

  const toggleWatchlist = (player) => {
    if (!player?.id) return;
    const exists = watchlist.some((p) => p.id === player.id);
    if (exists) {
      removeFromWatchlist(player.id);
      return;
    }
    upsertWatchlistEntry(player);
    setWatchAnimId(player.id);
    window.setTimeout(() => setWatchAnimId(null), 250);
  };

  const fetchHotCold = async (days = hotColdDays) => {
    hotColdRef.current?.abort();
    const controller = new AbortController();
    hotColdRef.current = controller;
    const { signal } = controller;
    const range = recentDates(days);
    setHotColdRange(range);
    setIsHotColdLoading(true);
    setHotColdError(null);
    setHotColdSourcePlayers([]);
    try {
      const data = await fetchStatsApiJson('/api/v1/stats', {
        query: {
          stats: 'byDateRange', group: 'hitting', sportIds: 1, playerPool: 'all',
          limit: 5000, hydrate: 'person,team(league)', ...range,
        },
        signal,
      });
      if (!Array.isArray(data.stats)) throw new Error('Invalid stats');
      if (!signal.aborted) setHotColdSourcePlayers(data.stats[0]?.splits ?? []);
    } catch (err) {
      if (!signal.aborted) setHotColdError(requestErrorMessage(err, 'Hot & Cold'));
    } finally {
      if (!signal.aborted) setIsHotColdLoading(false);
    }
  };

  const moverWeightedValue = (player) =>
    Number((((player.currentValue ?? 0) * (player.roleWeight ?? 1))).toFixed(1));

  const topMoverName = (players) => {
    const top = [...players].sort((a, b) => moverWeightedValue(b) - moverWeightedValue(a))[0];
    return top?.fullName ?? '—';
  };

  const impactTrend = (netImpact) => {
    if (netImpact >= 50) return { label: 'Big Upgrade', className: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25' };
    if (netImpact >= 15) return { label: 'Slight Gain', className: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25' };
    if (netImpact <= -50) return { label: 'Big Loss', className: 'text-red-300 bg-red-500/10 border-red-500/25' };
    if (netImpact <= -15) return { label: 'Slight Loss', className: 'text-red-300 bg-red-500/10 border-red-500/25' };
    return { label: 'Neutral', className: 'text-slate-300 bg-slate-700/40 border-slate-600/50' };
  };

  const mapRosterMover = (person, prev, current) => ({
    fullName: person.fullName,
    playerId: person.id,
    photo: `https://img.mlbstatic.com/mlb-photos/image/upload/w_180,q_auto:best/v1/people/${person.id}/headshot/67/current`,
    previousTeams: prev.teams,
    currentTeams: current.teams,
    statsPrev: prev.stat,
    statsCurrent: current.stat,
    group: current.group ?? prev.group,
  });

  const getTeamRosterMovers = (roster, teamId, direction) =>
    roster
      .map((entry) => {
        const person = entry.person;
        const prev = processPlayerSeason(person, previousYear);
        const current = processPlayerSeason(person, impactYear);
        if (!prev || !current) return null;

        const wasOnTeam = prev.teams.some((t) => t.id === teamId);
        const isOnTeamNow = current.teams.some((t) => t.id === teamId);

        if (direction === 'added' && (!isOnTeamNow || wasOnTeam)) return null;
        if (direction === 'lost' && (!wasOnTeam || isOnTeamNow)) return null;

        return mapRosterMover(person, prev, current);
      })
      .filter(Boolean);

  async function roster(id, year, signal) {
    const [response, progress] = await Promise.all([
      fetch(`https://statsapi.mlb.com/api/v1/teams/${id}/roster?season=${year}&rosterType=fullRoster&hydrate=person(stats(type=yearByYear))`, { signal }),
      loadSeasonProgress(signal),
    ]);
    if (!response.ok) throw new Error('Roster unavailable');
    const data = await response.json();
    if (!Array.isArray(data.roster)) throw new Error('Missing roster');
    return getTeamRosterMovers(data.roster, id, year === previousYear ? 'lost' : 'added')
      .map((mover) => ({ ...mover, progress }));
  }

  const lost = rosterImpactView === 'exodus';
  const setRows = lost ? setExodusResults : setAcquisitionResults;
  const status = value => setAnalysis(prev => ({ ...prev, [rosterImpactView]: value }));

  function selectTeam(id) {
    jobs.current[rosterImpactView]?.abort();
    (lost ? setFormerTeamId : setAcquisitionTeamId)(id);
    setRows([]);
    status('idle');
  }

  async function analyzeTeam() {
    jobs.current[rosterImpactView]?.abort();
    const controller = new AbortController();
    jobs.current[rosterImpactView] = controller;
    setRows([]);
    status('loading');
    try {
      const movers = await roster(lost ? formerTeamId : acquisitionTeamId, lost ? previousYear : impactYear, controller.signal);
      const scored = await enrichMoversWithDeltaScores(movers, controller.signal);
      if (controller.signal.aborted) return;
      setRows(sortMoversByChange(scored));
      status('success');
    } catch {
      if (!controller.signal.aborted) status('error');
    }
  }

  const analyzeImpactRankings = async (retry = false) => {
    const controller = new AbortController();
    jobs.current.rankings = controller;
    const pending = retry ? missingTeams : mlbTeams;
    const failed = [];
    setIsRankingLoading(true);
    const rankings = retry ? [...impactRankings] : [];
    if (!retry) setImpactRankings([]);
    setMissingTeams([]);
    for (const [i, team] of pending.entries()) {
      setImpactProgress({ current: i, total: pending.length, teamName: team.name });
      try {
        const [lostPlayers, addedPlayers] = await Promise.all([previousYear, impactYear].map(async year =>
          enrichMoversWithDeltaScores(await roster(team.id, year, controller.signal), controller.signal)));
        controller.signal.throwIfAborted();
        const addedValue = addedPlayers.reduce((sum, player) => sum + moverWeightedValue(player), 0);
        const lostValue = lostPlayers.reduce((sum, player) => sum + moverWeightedValue(player), 0);
        const netImpact = addedValue - lostValue;
        const trend = impactTrend(netImpact);

        rankings.push({
          teamId: team.id,
          teamName: team.name,
          abbr: team.abbr,
          logo: `https://www.mlbstatic.com/team-logos/team-cap-on-dark/${team.id}.svg`,
          limitedMetrics: [...addedPlayers, ...lostPlayers].some((player) => player.limitedMetrics),
          addedCount: addedPlayers.length,
          lostCount: lostPlayers.length,
          addedValue: Number(addedValue.toFixed(1)),
          lostValue: Number(lostValue.toFixed(1)),
          netImpact: Number(netImpact.toFixed(1)),
          bestAdd: topMoverName(addedPlayers),
          biggestLoss: topMoverName(lostPlayers),
          trendLabel: trend.label,
          trendClassName: trend.className,
        });
        setImpactRankings([...rankings]);
      } catch {
        if (controller.signal.aborted) return;
        failed.push(team);
      }
    }
    setMissingTeams(failed);
    rankings.sort((a, b) => b.netImpact - a.netImpact);
    setImpactRankings(rankings);
    setImpactProgress({ current: mlbTeams.length, total: mlbTeams.length, teamName: 'Complete' });
    setIsRankingLoading(false);
  };

  const handleHotColdDaysChange = (days) => {
    setHotColdDays(days);
    fetchHotCold(days);
  };

  function pauseRosterAnalysis() {
    jobs.current[rosterImpactView]?.abort();
    if (isRankingLoading) {
      setIsRankingLoading(false);
      setMissingTeams(mlbTeams.filter((t) => !impactRankings.some((row) => row.teamId === t.id)));
    } else if (analysis[rosterImpactView] === 'loading') {
      status('idle');
    }
  }

  const handleTabChange = (tab) => {
    if (activeTab === 'roster-impact' && tab !== activeTab) pauseRosterAnalysis();
    setActiveTab(tab);
    if (tab === 'hotcold' && hotColdSourcePlayers.length === 0 && !isHotColdLoading) {
      fetchHotCold(hotColdDays);
    }
  };

  const handleStatsPlayerNavigate = (event) => {
    saveListScroll(STATS_APP_SCROLL_KEY);
    saveStatsReturnState({
      key, impactYear, submittedName, focusId: event?.currentTarget?.dataset?.result,
      searchResults: searchResults.map((row) => isSearchEnriching && !row.statsPreview
        ? { ...row, previewError: true } : row),
      previewMessage: isSearchEnriching ? 'interrupted' : error,
      activeTab,
      hotColdScope,
      hotColdDays,
      rosterImpactView,
      formerTeamId,
      acquisitionTeamId,
      exodusResults,
      acquisitionResults,
      impactRankings,
      restoreScroll: true,
    });
  };

  useEffect(() => {
    if (activeTab !== 'hotcold') return;
    if (hotColdSourcePlayers.length > 0 || isHotColdLoading) return;
    fetchHotCold(hotColdDays);
    // Intentionally runs on mount/return only; filter changes recalc from loaded source rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!restorePending.current || isHotColdLoading) return;
    if (activeTab === 'hotcold' && hotColdSourcePlayers.length === 0) return;
    if (initialReturnState?.focusId) {
      document.querySelector('[data-result="' + Number(initialReturnState.focusId) + '"]')?.focus({ preventScroll: true });
    }
    restoreListScroll(STATS_APP_SCROLL_KEY);
    restorePending.current = false;
    try {
      sessionStorage.removeItem(STATS_APP_RETURN_KEY);
    } catch {
      /* ignore */
    }
  }, [activeTab, hotColdSourcePlayers.length, isHotColdLoading, initialReturnState]);

  const impactProgressPercent = impactProgress.total
    ? Math.round((impactProgress.current / impactProgress.total) * 100)
    : 0;
  const impactBaseballPercent = Math.min(98, Math.max(2, impactProgressPercent));
  const isHotColdTeamView = isHotColdTeamScope(hotColdScope);
  const hotColdSelectedScope = HOT_COLD_SCOPE_OPTIONS.find((option) => option.value === hotColdScope);
  const { isDark, isBottomNav, hideTopBar } = useTheme();
  // When top chrome is gone (bottom tabs + hide top bar), add safe top padding on mobile.
  const topBarHidden = isBottomNav && hideTopBar;

  return (
    <div
      className={[
        'max-w-5xl mx-auto sm:px-6',
        topBarHidden ? 'pt-4 sm:pt-8' : 'pt-3 sm:pt-8',
        'pb-6 sm:pb-8',
      ].join(' ')}
    >
      <header className="px-4 sm:px-0 mb-4 sm:mb-5">
        <h1
          className={[
            'font-display text-3xl sm:text-5xl tracking-tighter leading-none',
            isDark ? 'text-white' : 'text-slate-900',
          ].join(' ')}
        >
          {activeTab === 'search' ? 'Find a player' : activeTab === 'hotcold' ? 'Hot & Cold' : 'Roster Impact'}
        </h1>
      </header>

      <TabBar
        className="mb-4 sm:mb-5"
        listClassName="px-4 sm:px-0"
        variant="page"
        tabClassName="font-semibold"
        tabs={[
          { key: 'search', label: 'Player Search' },
          { key: 'hotcold', label: 'Hot & Cold' },
          { key: 'roster-impact', label: 'Roster Impact' },
        ]}
        activeKey={activeTab}
        onChange={handleTabChange}
      />

      <div className="px-4 sm:px-0">
      {/* PLAYER SEARCH TAB */}
      {activeTab === 'search' && (
        <div className="space-y-6">

          {/* SEARCH BAR */}
          <div className="">
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (playerName.trim()) searchPlayers();
              }}
            >
              <input
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && searchResults.length) {
                    e.preventDefault();
                    document.querySelector('[data-result]')?.focus();
                  }
                }}
                type="search"
                enterKeyHint="search"
                value={playerName}
                aria-label="Player name"
                onChange={(e) => editSearch(e.target.value)}
                className={`flex-1 bg-slate-800 border border-slate-600 rounded-2xl px-4 py-3 text-sm focus:outline-none focus:border-accent-500 transition-colors`}
                placeholder="Search players…"
              />
              <button
                type="submit"
                disabled={isLoading || isSearchEnriching || !playerName.trim()}
                aria-label="Search players"
                className={`w-11 h-11 flex items-center justify-center bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-2xl transition-all active:scale-95 flex-shrink-0`}
              >
                {isLoading ? (
                  <BaseballSpinner size="xs" inline />
                ) : (
                  <i className="fa-solid fa-magnifying-glass text-sm" />
                )}
              </button>
            </form>
          </div>

          {error && !searchResults.length && (
            <div role="alert" className="bg-red-900/20 border border-red-500/30 rounded-3xl p-6 text-center text-red-400">
              {error} <button className="underline" onClick={searchPlayers}>Retry</button>
            </div>
          )}

          {!searchResults.length && (isLoading || searchMessage) && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-400 flex items-center gap-3">
              {isLoading && <BaseballSpinner size="xs" inline />}
              <span role="status">{searchMessage || 'Loading...'}</span>
            </div>
          )}

          {searchResults.length > 0 && (
            <div className="bg-slate-900 border border-slate-700 rounded-3xl overflow-hidden">
              <div className="flex h-11 items-center gap-2 border-b border-slate-800 px-4 text-xs text-slate-400" role="status">
                <span className="flex-1 truncate">
                  {searchResults.length} player{searchResults.length !== 1 ? 's' : ''} found for “{submittedName}”
                </span>
                {isSearchEnriching && (
                  <span className="flex shrink-0 items-center gap-1">
                    <BaseballSpinner size="xs" inline /> Loading previews
                  </span>
                )}
                {error && (
                  <button type="button" onClick={retryPreviews} className="shrink-0 underline">
                    Retry previews ({error})
                  </button>
                )}
              </div>
              {searchResults.map((player) => (
                <PlayerSearchRow
                  key={player.id}
                  onNavigate={handleStatsPlayerNavigate}
                  player={player}
                  isWatched={watchlist.some((p) => p.id === player.id)}
                  isWatchAnimating={watchAnimId === player.id}
                  onToggleWatch={toggleWatchlist}
                />
              ))}
            </div>
          )}

          <WatchlistWarning error={storageError} onReset={resetStorage} />
          <WatchlistSection
            watchlist={watchlist}
            watchAnimId={watchAnimId}
            onToggleWatch={toggleWatchlist}
            onClear={() => setWatchlist([])}
          />
        </div>
      )}

      {/* HOT & COLD TAB */}
      {activeTab === 'hotcold' && (
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h3 className="font-semibold text-lg">Who's Hot & Who's Cold</h3>
              <p className="text-sm text-slate-400 mt-0.5">
                Based on OPS over the last {hotColdDays} days
                {hotColdRange && ` · ${hotColdRange.startDate} – ${hotColdRange.endDate}`}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
              <Select
                value={hotColdScope}
                onChange={setHotColdScope}
                options={HOT_COLD_SCOPE_OPTIONS}
                size="sm"
                className="w-full sm:w-56 flex-shrink-0"
                buttonClassName="border-slate-600 py-2"
              />
              <Select
                value={hotColdDays}
                onChange={handleHotColdDaysChange}
                options={HOT_COLD_DAY_OPTIONS}
                size="sm"
                className="w-full sm:w-32 flex-shrink-0 "
                buttonClassName="border-slate-600 py-2"
              />
            </div>
          </div>

          {hotColdError && (
            <div role="alert" className="py-6 text-center text-sm">
              {hotColdError} <button className="underline" onClick={() => fetchHotCold()}>Retry</button>
            </div>
          )}
          {isHotColdLoading && <LoadingSpinner size="lg" py="py-16" />}

          {!isHotColdLoading && !hotColdError && isHotColdTeamView && (
            <div className="bg-slate-900 border border-slate-700 rounded-3xl overflow-hidden pb-2">
              <div className="px-5 py-4 border-b border-slate-800 bg-gradient-to-r from-red-500/10 via-slate-900 to-sky-300/10">
                <div className="font-semibold text-lg flex items-center gap-2">
                  <span className="text-red-300">Hottest</span>
                  <span className="text-slate-600">→</span>
                  <span className="text-sky-200">Coldest</span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {hotColdSelectedScope?.label ?? 'Selected team'} hitters · sorted by OPS · Last {hotColdDays} days
                </div>
              </div>

              {hotColdTeamPlayers.map((split, i) => (
                <TeamHotColdPlayerRow
                  key={split.player?.id ?? i}
                  split={split}
                  rank={i + 1}
                  days={hotColdDays}
                  onPlayerClick={handleStatsPlayerNavigate}
                />
              ))}

              {hotColdTeamPlayers.length === 0 && (
                <div className="px-5 py-10 text-sm text-slate-500 text-center">
                  No team hitters recorded a plate appearance for this date range.
                </div>
              )}
            </div>
          )}

          {!isHotColdLoading && !hotColdError && !isHotColdTeamView && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 ">
              <div className="bg-slate-900 border border-orange-500/30 rounded-3xl overflow-hidden pb-4">
                <div className="px-5 py-4 border-b border-slate-800 bg-gradient-to-r from-orange-500/10 to-transparent ">
                  <div className="font-semibold text-lg flex items-center gap-2 ">
                    🔥 <span className="text-orange-400">Who's Hot</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">Highest OPS · Last {hotColdDays} days</div>
                </div>
                {hotPlayers.map((p, i) => (
                  <HotColdPlayerRow
                    key={p.player?.id ?? i}
                    player={p.player}
                    team={p.team}
                    ops={p.value ?? p.stat?.ops}
                    rank={i + 1}
                    accentClass="text-orange-400"
                    days={hotColdDays}
                    onPlayerClick={handleStatsPlayerNavigate}
                  />
                ))}
                {hotPlayers.length === 0 && (
                  <div className="px-5 py-8 text-sm text-slate-500 text-center">
                    No qualified hot hitters for this filter.
                  </div>
                )}
              </div>

              <div className="bg-slate-900 border border-blue-500/30 rounded-3xl overflow-hidden pb-4">
                <div className="px-5 py-4 border-b border-slate-800 bg-gradient-to-r from-blue-500/10 to-transparent ">
                  <div className="font-semibold text-lg flex items-center gap-2">
                    ❄️ <span className="text-blue-400">Who's Cold</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">Lowest OPS · Last {hotColdDays} days</div>
                </div>
                {coldPlayers.map((p, i) => (
                  <HotColdPlayerRow
                    key={p.player?.id ?? i}
                    player={p.player}
                    team={p.team}
                    ops={p.value ?? p.stat?.ops}
                    rank={i + 1}
                    accentClass="text-blue-400"
                    days={hotColdDays}
                    onPlayerClick={handleStatsPlayerNavigate}
                  />
                ))}
                {coldPlayers.length === 0 && (
                  <div className="px-5 py-8 text-sm text-slate-500 text-center">
                    No qualified cold hitters for this filter.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ROSTER IMPACT TAB */}
      {activeTab === 'roster-impact' && (
        <div>
          <div className="flex bg-slate-800 border border-slate-700 rounded-2xl p-1 w-full sm:w-fit mb-6">
            <SegmentedControl
              value={rosterImpactView}
              onChange={(view) => {
                if (view !== rosterImpactView) pauseRosterAnalysis();
                setRosterImpactView(view);
              }}
              variant="pill"
              size="sm"
              className="w-full sm:w-auto"
              options={[
                { value: 'exodus', label: 'Team Exodus' },
                { value: 'acquisitions', label: 'Team Acquisitions' },
                { value: 'rankings', label: 'Impact Rankings' },
              ]}
            />
          </div>

      {analysis[rosterImpactView] === 'error' && <p role="alert">Analysis unavailable. Please retry.</p>}
      {rosterImpactView === 'exodus' && (
        <div>
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 mb-6">
            <h3 className="font-semibold text-lg mb-1">Team Exodus Analyzer</h3>
            <p className="text-sm text-slate-400 mb-4">
              Players who left after {previousYear} — sorted by change in adjusted value. Change blends production, WAR, Statcast quality, role size, and small-sample regression.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-end">
              <div className="flex-1 w-full">
                <label className="text-xs text-slate-400 block mb-1.5 font-medium tracking-wide">
                  TEAM THEY LEFT ({previousYear} ROSTER)
                </label>
                <Select
                  value={formerTeamId}
                  onChange={selectTeam}
                  options={TEAM_OPTIONS}
                  buttonClassName="border-slate-600 py-3"
                />
              </div>
              <button
                onClick={analyzeTeam}
                disabled={isAnalyzing}
                className="px-6 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold rounded-2xl text-sm active:scale-[0.985] transition-all flex-shrink-0 w-full sm:w-auto"
              >
                {isAnalyzing ? 'Analyzing Exodus…' : 'Analyze Exodus'}
              </button>
            </div>
          </div>

          {exodusResults.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              {exodusResults.map((player) => (
                <MoverPlayerCard key={player.playerId} player={player} onPlayerClick={handleStatsPlayerNavigate} />
              ))}
            </div>
          )}

          {analysis[rosterImpactView] === 'success' && exodusResults.length === 0 && (
            <div className="p-8 text-center text-slate-500 text-sm">
              No players left this roster after {previousYear}. Try a different team.
            </div>
          )}
        </div>
      )}

      {rosterImpactView === 'acquisitions' && (
        <div>
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 mb-6">
            <h3 className="font-semibold text-lg mb-1">Team Acquisitions Analyzer</h3>
            <p className="text-sm text-slate-400 mb-4">
              Players added for {impactYear} — sorted by change in adjusted value. Change compares each player to their own {previousYear} baseline, weighted by role and sample reliability.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-end">
              <div className="flex-1 w-full">
                <label className="text-xs text-slate-400 block mb-1.5 font-medium tracking-wide">
                  TEAM ({impactYear} ROSTER)
                </label>
                <Select
                  value={acquisitionTeamId}
                  onChange={selectTeam}
                  options={TEAM_OPTIONS}
                  buttonClassName="border-slate-600 py-3"
                />
              </div>
              <button
                onClick={analyzeTeam}
                disabled={isAnalyzing}
                className="px-6 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold rounded-2xl text-sm active:scale-[0.985] transition-all flex-shrink-0 w-full sm:w-auto"
              >
                {isAnalyzing ? 'Analyzing Acquisitions…' : 'Analyze Acquisitions'}
              </button>
            </div>
          </div>

          {acquisitionResults.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
              {acquisitionResults.map((player) => (
                <MoverPlayerCard key={player.playerId} player={player} onPlayerClick={handleStatsPlayerNavigate} />
              ))}
            </div>
          )}

          {analysis[rosterImpactView] === 'success' && acquisitionResults.length === 0 && (
            <div className="p-8 text-center text-slate-500 text-sm">
              No acquisitions detected (or not enough stats yet). Try a different team.
            </div>
          )}
        </div>
      )}

      {rosterImpactView === 'rankings' && (
        <div>
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 sm:p-6 mb-6">
            <h3 className="font-semibold text-lg mb-1">League Impact Rankings</h3>
            <p className="text-sm text-slate-400 mb-4">
              Which teams gained the most roster value? Net impact compares adjusted {impactYear} value added against adjusted {impactYear} value lost.
            </p>
            <button
              onClick={() => analyzeImpactRankings()}
              disabled={isRankingLoading}
              className="px-6 py-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold rounded-2xl text-sm active:scale-[0.985] transition-all"
            >
              {isRankingLoading ? 'Analyzing all 30 teams…' : 'Calculate League-Wide Impact Rankings'}
            </button>

            {isRankingLoading && <button className="ml-3 underline" onClick={pauseRosterAnalysis}>Cancel</button>}
            {!isRankingLoading && missingTeams.length > 0 && <p role="status">
              {impactRankings.length} of {mlbTeams.length} teams included. <button className="underline" onClick={() => analyzeImpactRankings(true)}>Retry missing teams</button>
            </p>}
            {isRankingLoading && (
              <div className="mt-5">
                <div className="flex items-center justify-between gap-3 text-xs text-slate-400 mb-2">
                  <span className="truncate">
                    {impactProgress.current >= impactProgress.total
                      ? 'Finishing rankings…'
                      : `Analyzing ${impactProgress.teamName}`}
                  </span>
                  <span className="font-mono text-emerald-300 tabular-nums flex-shrink-0">
                    {impactProgress.current}/{impactProgress.total} · {impactProgressPercent}%
                  </span>
                </div>
                <div className="impact-fire-track">
                  <div
                    className="impact-fire-fill"
                    style={{ width: `${impactProgressPercent}%` }}
                  />
                  <div
                    className="impact-baseball-runner"
                    style={{ left: `${impactBaseballPercent}%` }}
                    aria-hidden
                  >
                    <BaseballSpinner size="lg" inline className="impact-baseball-spinner" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {impactRankings.length > 0 && (
            <div className="bg-slate-900 border border-slate-700 rounded-3xl overflow-hidden">
              <div className={TABLE_SCROLL}>
                <table className={`${TABLE_BASE} ${TABLE_TEXT_CLASS} ${TABLE_LAYOUT}`}>
                  <thead>
                    <tr className="border-b border-slate-700">
                      <th className={`${stickyRankHead('bg-slate-900')} font-medium text-slate-400`}>#</th>
                      <th className={`${stickyTeamAbbrHeadAfterRank('bg-slate-900')} font-medium text-slate-400`}>Team</th>
                      <th className={`${statHead('text-right font-medium text-slate-400')}`}>Net Impact</th>
                      <th className={`${statHead('text-right font-medium text-slate-400')}`}>Added Value</th>
                      <th className={`${statHead('text-right font-medium text-slate-400')}`}>Lost Value</th>
                      <th className={`${statHead('text-center font-medium text-slate-400')}`}>Added</th>
                      <th className={`${statHead('text-center font-medium text-slate-400')}`}>Lost</th>
                      <th className={`${statHead('text-left font-medium text-slate-400')}`}>Best Add</th>
                      <th className={`${statHead('text-left font-medium text-slate-400')}`}>Biggest Loss</th>
                      <th className={`${statHead('text-center font-medium text-slate-400')}`}>Trend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {impactRankings.map((team, i) => (
                      <tr key={team.teamId} className="group border-b border-slate-700 last:border-none hover:bg-slate-800/50">
                        <td className={`${stickyRankCell('bg-slate-900')} font-mono font-bold text-emerald-400`}>{i + 1}</td>
                        <td className={stickyTeamAbbrCellAfterRank('bg-slate-900')}>
                          <TeamAbbrCell teamId={team.teamId} teamName={team.teamName} abbrOnly size="sm" abbrClassName="text-xs font-semibold" />
                        </td>
                        <td className={statCell(`text-right font-black ${team.netImpact >= 0 ? 'text-emerald-400' : 'text-red-400'}`)}>
                          {formatDeltaScore(team.netImpact)}
                        </td>
                        <td className={statCell('text-right font-semibold text-emerald-300')}>{team.addedValue.toFixed(1)}</td>
                        <td className={statCell('text-right font-semibold text-red-300')}>{team.lostValue.toFixed(1)}</td>
                        <td className={statCell('text-center')}>{team.addedCount}</td>
                        <td className={statCell('text-center')}>{team.lostCount}</td>
                        <td className={statCell('text-left text-slate-300 max-w-[180px] truncate')}>{team.bestAdd}</td>
                        <td className={statCell('text-left text-slate-300 max-w-[180px] truncate')}>{team.biggestLoss}</td>
                        <td className={statCell('text-center')}>
                          <span className={`inline-flex items-center justify-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${team.trendClassName}`}>
                            {team.trendLabel}
                            {team.limitedMetrics && <span className="block text-amber-400">Limited data</span>}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
        </div>
      )}
      </div>
    </div>
  );
}
