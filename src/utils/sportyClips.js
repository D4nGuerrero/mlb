/**
 * Direct MP4 URLs for an MLB playId.
 *
 * Savant's sporty-clips path is: base64(prefix + base64(playId XOR key)).
 * The XOR payload matches Savant. The prefix's leading site token is minted
 * per game, so the tokens below are the recovered sample (`qe4OD`) and must
 * stay easy to change. `fastball-clips` is the same broadcast file addressed
 * by gamePk + playId, used when that token does not match the game.
 */
export const SPORTY_CLIP_CONFIG = {
  host: 'https://sporty-clips.mlb.com',
  fastballHost: 'https://fastball-clips.mlb.com',
  key: '61add4f2-8b2f-416f-a5ca-2e503513e02f',
  prefixes: {
    HOME: 'qe4OD_Xl4MAQ==_',
    AWAY: 'qe4OD_V0YAHQ==_',
  },
  defaultBroadcast: 'HOME',
};

function encodeBase64(value) {
  return btoa(value);
}

/**
 * Build a direct MP4 URL for a play.
 * Returns null when the playId or broadcast prefix cannot be encoded.
 */
export function getMLBVideoUrl(
  playId,
  videoType = SPORTY_CLIP_CONFIG.defaultBroadcast,
  config = SPORTY_CLIP_CONFIG,
) {
  if (!playId || !config?.key) return null;

  const type = videoType === 'AWAY' ? 'AWAY' : 'HOME';
  const prefix = config.prefixes?.[type];
  if (!prefix) return null;

  let xor = '';
  for (let i = 0; i < String(playId).length; i += 1) {
    const mixed = String(playId).charCodeAt(i) ^ config.key.charCodeAt(i);
    if (!Number.isFinite(mixed) || mixed < 0 || mixed > 255) return null;
    xor += String.fromCharCode(mixed);
  }

  try {
    const token = encodeBase64(prefix + encodeBase64(xor));
    const host = String(config.host || '').replace(/\/$/, '');
    if (!token || !host) return null;
    return `${host}/${token}.mp4`;
  } catch {
    return null;
  }
}

export function getFastballClipUrl(gamePk, playId, videoType = SPORTY_CLIP_CONFIG.defaultBroadcast, config = SPORTY_CLIP_CONFIG) {
  if (!gamePk || !playId || !config?.fastballHost) return null;
  const angle = videoType === 'AWAY' ? 'away' : 'home';
  const host = String(config.fastballHost).replace(/\/$/, '');
  return `${host}/${gamePk}/${angle}/${playId}.mp4`;
}

/** Same file, requested through the dev server so the CDN accepts the Referer. */
export function getFastballPlaybackUrl(gamePk, playId, videoType = SPORTY_CLIP_CONFIG.defaultBroadcast) {
  if (!gamePk || !playId) return null;
  const angle = videoType === 'AWAY' ? 'away' : 'home';
  return `/mlb-fastball-clips/${gamePk}/${angle}/${playId}.mp4`;
}

export function getSportyPlaybackUrl(playId, videoType = SPORTY_CLIP_CONFIG.defaultBroadcast, config = SPORTY_CLIP_CONFIG) {
  const direct = getMLBVideoUrl(playId, videoType, config);
  if (!direct) return null;
  try {
    const token = new URL(direct).pathname.replace(/^\//, '');
    return `/mlb-sporty-clips/${token}`;
  } catch {
    return null;
  }
}

/**
 * URLs to try for one broadcast. Proxied files first: the CDNs only return
 * video when the Referer is MLB, which the dev proxy supplies.
 */
export function getBroadcastClipCandidates(playId, gamePk, videoType = SPORTY_CLIP_CONFIG.defaultBroadcast, config = SPORTY_CLIP_CONFIG) {
  const proxy = import.meta.env?.DEV || import.meta.env?.VITE_MEDIA_PROXY === 'true';
  return [
    proxy && getFastballPlaybackUrl(gamePk, playId, videoType),
    proxy && getSportyPlaybackUrl(playId, videoType, config),
    getFastballClipUrl(gamePk, playId, videoType, config),
    getMLBVideoUrl(playId, videoType, config),
  ].filter(Boolean);
}

export function getMLBBroadcastUrls(playId, gamePk, config = SPORTY_CLIP_CONFIG) {
  const HOME = getBroadcastClipCandidates(playId, gamePk, 'HOME', config);
  const AWAY = getBroadcastClipCandidates(playId, gamePk, 'AWAY', config);
  return {
    HOME,
    AWAY,
    defaultBroadcast: HOME.length ? 'HOME' : (AWAY.length ? 'AWAY' : null),
  };
}
