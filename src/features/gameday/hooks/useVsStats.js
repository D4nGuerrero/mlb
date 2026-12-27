import { useEffect, useState } from 'react';
import { fetchStatsApiJson } from '../../../lib/mlb/client';

export function useVsStats(batterId, pitcherId, season) {
  const [matchup, setMatchup] = useState(null);
  const key = batterId && pitcherId && season ? `${season}:${batterId}:${pitcherId}` : null;

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    fetchStatsApiJson(`/api/v1/people/${batterId}`, {
      query: { hydrate: `stats(group=batting,type=vsPlayerTotal,opposingPlayerId=${pitcherId},season=${season})` },
      signal: controller.signal,
      ttl: 60_000,
    }).then((data) => {
      const block = data.people?.[0]?.stats?.find((s) =>
        ['vsPlayerTotal', 'vsPlayer'].includes(s.type?.displayName));
      const stat = block?.splits?.[0]?.stat ?? null;
      if (!controller.signal.aborted) setMatchup({ key, stat });
    }).catch(() => {
      if (!controller.signal.aborted) setMatchup({ key, stat: null });
    });
    return () => controller.abort();
  }, [batterId, pitcherId, season, key]);

  return { visibleVsStats: key && matchup?.key === key ? matchup.stat : null };
}
