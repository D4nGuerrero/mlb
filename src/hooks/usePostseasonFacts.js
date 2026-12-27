import { useEffect, useState } from 'react';
import { fetchStatsApiJson } from '../lib/mlb/client';
import { mlbTeams } from '../utils/mlbHelpers';
import {
  CURRENT_CALENDAR_YEAR,
  appearanceFromBracket,
  normalizePostseasonPayload,
  parseAllWsChampByTeam,
} from '../utils/postseason';
import { buildTeamFactSource } from '../utils/postseasonFacts';

const FACTS_TTL_MS = 6 * 60 * 60 * 1000;
const TEAM_IDS = mlbTeams.map((team) => team.id);

function fetchRoundYears(teamId, gameType, signal) {
  return fetchStatsApiJson(`/api/v1/teams/${teamId}/stats`, {
    query: {
      stats: 'yearByYear',
      group: 'hitting',
      gameType,
      sportIds: 1,
    },
    ttl: FACTS_TTL_MS,
    retries: 1,
    signal,
    validate: (payload) => Array.isArray(payload?.stats) && payload.stats.every((block) => Array.isArray(block.splits)),
  }).catch((error) => {
    // MLB reports “Object not found” for a club that never played this round.
    if (gameType !== 'P' && error.status === 404 && error.messageNumber === 10) return { stats: [] };
    throw error;
  });
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  };
  const size = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: size }, () => worker()));
  return out;
}

function mergeLiveAppearance(source, live) {
  if (!live) return source;
  const year = Number(live.year);
  const nextYears = { ...source.yearsByType };
  const add = (key) => {
    if (!nextYears[key].includes(year)) nextYears[key] = [year, ...nextYears[key]];
  };
  add('P');
  if (live.gameType === 'W') add('W');
  if (live.gameType === 'L' || live.gameType === 'C') add('L');
  if (live.gameType === 'D') add('D');
  if (live.gameType === 'F') add('F');
  const appearances = [live, ...source.appearances.filter((item) => item.year !== year)];
  const titles = live.wonWs && !source.titles.includes(year)
    ? [year, ...source.titles]
    : source.titles;
  return { ...source, yearsByType: nextYears, appearances, titles };
}

export function usePostseasonFacts(enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ sources: [], loading: true });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    // Successful team/round responses have individual TTLs. Never cache a partial leaderboard.
    const load = async () => {
      setState({ sources: [], loading: true });
      try {
        const champPayload = await fetchStatsApiJson('/api/v1/awards/WSCHAMP/recipients', {
          query: { fields: 'awards,season,team,id' },
          ttl: FACTS_TTL_MS,
          retries: 1,
          signal,
          validate: (data) => Boolean(data?.awards?.length),
        });
        const titlesByTeam = parseAllWsChampByTeam(champPayload);
        if (!titlesByTeam.size) throw new Error('Missing championship history');
        const types = ['P', 'W', 'L', 'D', 'F'];
        let completed = 0;
        const sources = await mapPool(TEAM_IDS, 8, async (teamId) => {
          signal.throwIfAborted();
          const byType = {};
          for (const type of types) {
            const payload = await fetchRoundYears(teamId, type, signal);
            if (type === 'W' && titlesByTeam.has(teamId) && !payload.stats[0]?.splits?.length) {
              throw new Error('Missing World Series history for a champion');
            }
            byType[type] = payload;
          }
          signal.throwIfAborted();
          setState({ sources: [], loading: true, completed: ++completed });
          return buildTeamFactSource(teamId, byType, titlesByTeam.get(teamId) ?? new Set());
        });

        const current = await fetchStatsApiJson('/api/v1/schedule/postseason/series', {
          query: { season: String(CURRENT_CALENDAR_YEAR), sportId: 1, hydrate: 'team' },
          ttl: 8_000,
          validate: (data) => Array.isArray(data?.series),
          retries: 1,
          signal,
        });
        const bracket = normalizePostseasonPayload(current, CURRENT_CALENDAR_YEAR);
        const merged = sources.map((source) =>
          mergeLiveAppearance(source, appearanceFromBracket(bracket, source.teamId)));
        if (!signal.aborted) setState({ sources: merged, loading: false });
      } catch {
        if (signal.aborted) return;
        controller.abort();
        setState({ sources: [], loading: false, error: 'Some team or round data is unavailable.' });
      }
    };

    void load();
    return () => controller.abort();
  }, [enabled, attempt]);

  return { ...state, total: TEAM_IDS.length, retry: () => setAttempt((n) => n + 1) };
}
