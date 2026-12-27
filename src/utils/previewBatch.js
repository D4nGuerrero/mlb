import { fetchStatsApiJson } from '../lib/mlb/client.js';

export const PREVIEW_BATCH_SIZE = 10;

// Keep games and team for retired players' primary club, but omit unused totals.
const fields = [
  'people,id,fullName,active,primaryPosition,abbreviation,currentTeam,name,rosterEntries,status,code',
  'stats,group,type,displayName,splits,season,team,stat,gamesPlayed,games',
  'wins,losses,era,strikeOuts,whip,avg,homeRuns,rbi,ops',
].join(',');

export async function fetchPreviewPeople(ids, signal, year = new Date().getFullYear()) {
  const data = await fetchStatsApiJson('/api/v1/people', {
    query: {
      personIds: [...new Set(ids)].sort((a, b) => a - b).join(','),
      hydrate: `currentTeam,rosterEntries,stats(group=[hitting,pitching],type=[season,career,yearByYear],season=${year})`,
      fields,
    },
    signal,
    ttl: 60_000,
    validate: (body) => Array.isArray(body?.people),
    cacheable: (body) => ids.every((id) => body.people.some((row) => Number(row.id) === Number(id) && row.fullName)),
  });
  const people = new Map(data.people.map((person) => [Number(person.id), person]));
  return ids.map((id) => people.get(Number(id)));
}
