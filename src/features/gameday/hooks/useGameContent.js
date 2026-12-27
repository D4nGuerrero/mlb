import { useEffect, useRef, useState } from 'react';
import { fetchGameContent } from '../../../utils/gameContent';

export function useGameContent(gamePk, scoringCount) {
  const [result, setResult] = useState(null);
  const baseline = useRef(null);
  const active = useRef(null);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
    baseline.current = null;
  }, [gamePk]);

  useEffect(() => {
    if (!gamePk) return;
    const previous = baseline.current;
    if (scoringCount != null) baseline.current = scoringCount;
    // Initial feed hydration establishes the score without reloading highlights.
    if (active.current && (previous == null || scoringCount == null || previous === scoringCount)) return;

    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    fetchGameContent(gamePk, controller.signal)
      .then((content) => {
        if (!controller.signal.aborted) setResult({ gamePk, content });
      })
      .catch(() => {
        if (active.current === controller) active.current = null;
      });
  }, [gamePk, scoringCount]);

  return { gameContent: result?.gamePk === gamePk ? result.content : null };
}
