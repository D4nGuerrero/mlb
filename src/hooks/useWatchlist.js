import { useSyncExternalStore } from 'react';
import { parseWatchlist, refreshEntries } from '../utils/watchlist';

const KEY = 'mlbWatchlist';
const listeners = new Set();
let snapshot;

function readWatchlist() {
  try {
    const raw = localStorage.getItem(KEY);
    return { watchlist: raw == null ? [] : parseWatchlist(raw), error: null };
  } catch (error) {
    return { watchlist: [], error: error.name === 'SecurityError' ? 'temporary' : 'invalid' };
  }
}

function getSnapshot() {
  return snapshot ??= readWatchlist();
}

function publish(next) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function onStorage(event) {
  if (event.key === KEY || event.key === null) publish(readWatchlist());
}

function subscribe(listener) {
  if (!listeners.size) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.removeEventListener('storage', onStorage);
      if (!snapshot?.error) snapshot = undefined;
    }
  };
}

function setWatchlist(update, reset = false) {
  const current = getSnapshot();
  const watchlist = typeof update === 'function' ? update(current.watchlist) : update;
  if (watchlist === current.watchlist && !reset) return;
  let error = null;
  if (current.error === 'invalid' && !reset) {
    error = 'invalid';
  } else {
    try {
      localStorage.setItem(KEY, JSON.stringify(watchlist));
    } catch {
      error = 'temporary';
    }
  }
  publish({ watchlist, error });
}

// Background details are disposable. Only user actions persist membership.
function refreshWatchlist(details) {
  const current = getSnapshot();
  const watchlist = refreshEntries(current.watchlist, details.filter((row) => !row.previewError));
  if (watchlist !== current.watchlist) publish({ ...current, watchlist });
}

function removeFromWatchlist(id) {
  setWatchlist((list) => list.filter((entry) => entry.id !== Number(id)));
}

function upsertWatchlistEntry(entry) {
  const id = Number(entry?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return;
  setWatchlist((list) => [{ ...entry, id }, ...list.filter((item) => item.id !== id)]);
}

export function useWatchlist() {
  const { watchlist, error } = useSyncExternalStore(subscribe, getSnapshot);
  return {
    watchlist, setWatchlist, refreshWatchlist, removeFromWatchlist, upsertWatchlistEntry,
    isWatching: (id) => watchlist.some((entry) => entry.id === Number(id)),
    storageError: error,
    resetStorage: () => setWatchlist(watchlist, true),
  };
}
