// Fallback only for current teams when MLB omits league metadata.
export const MLB_LEAGUE_ID_BY_TEAM_ID = {
  108: 103, 110: 103, 111: 103, 114: 103, 116: 103, 117: 103, 118: 103, 133: 103, 136: 103, 139: 103, 140: 103, 141: 103, 142: 103, 145: 103, 147: 103,
  109: 104, 112: 104, 113: 104, 115: 104, 119: 104, 120: 104, 121: 104, 134: 104, 135: 104, 137: 104, 138: 104, 143: 104, 144: 104, 146: 104, 158: 104,
};

function excluded(status) {
  return status.codedGameState?.toUpperCase() === 'PO' ||
    /postponed|suspended|cancel/i.test(status.detailedState);
}

export function isRootingDecisionFinal(game) {
  const status = game?.status ?? {};
  if (status.abstractGameState !== 'Final' || excluded(status)) return false;
  const scores = [game.teams?.away?.score, game.teams?.home?.score];
  return scores.every((score) => score != null && String(score).trim() && Number.isFinite(Number(score))) &&
    Number(scores[0]) !== Number(scores[1]);
}

export function isRootingVisualPending(game) {
  const status = game?.status ?? {};
  return status.abstractGameState !== 'Final' && !excluded(status);
}
