export function parseWatchlist(raw) {
  const saved = JSON.parse(raw);
  if (!Array.isArray(saved)) throw new Error('Invalid watchlist');
  const entries = new Map();
  for (const player of saved) {
    const id = Number(player?.id);
    if (!Number.isSafeInteger(id) || id <= 0 || !/^\d+$/.test(String(player.id))) {
      throw new Error('Invalid watchlist ID');
    }
    if (entries.has(id)) continue;
    const { fullName, team, position } = player;
    entries.set(id, {
      ...player, id,
      fullName: typeof fullName === 'string' ? fullName : `Player #${id}`,
      team: typeof team === 'string' ? team : '—',
      position: typeof position === 'string' ? position : '',
      // Older previews could carry a career total under a season label.
      statsPreview: null,
    });
  }
  return [...entries.values()];
}

// Membership and order always come from the current list, never from the response.
export function refreshEntries(current, details) {
  const updated = new Map(details.filter(Boolean).map((row) => [Number(row.id), row]));
  if (!current.some((entry) => updated.has(entry.id))) return current;
  return current.map((entry) =>
    updated.has(entry.id) ? { ...entry, ...updated.get(entry.id) } : entry);
}
