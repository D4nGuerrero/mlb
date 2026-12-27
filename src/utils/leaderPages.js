import { fetchJson } from '../lib/mlb/client.js';

function incomplete(message) {
  return Object.assign(new Error(message), { name: 'IncompleteLeaders' });
}

function addRows(page, rows) {
  for (const row of rows) {
    const id = row.player?.id ?? row.person?.id;
    // MLB uses 0 for some unidentified historical players. Keep their stats
    // without treating them as one person or linking to a nonexistent bio.
    const identity = id === 0 ? JSON.stringify(row.stat) : id;
    const key = [identity, row.team?.id, row.position?.code, row.sport?.id, row.league?.id].join('/');

    if (!page.seen.has(key)) {
      page.seen.add(key);
      page.rows.push(row);
    }
  }
}

// Keep only one unfinished query. Never publish a prefix as a global ranking.
export async function readLeaderPages(baseUrl, pending, signal, progress) {
  if (pending.current?.url !== baseUrl || pending.current.expires <= Date.now()) {
    pending.current = {
      url: baseUrl, rows: [], seen: new Set(), total: null, offset: 0,
      boundaries: [], expires: Date.now() + 300000,
    };
  }
  const page = pending.current;
  async function read(offset, url = baseUrl) {
    signal.throwIfAborted();
    progress(page.rows.length, page.total);
    const data = await fetchJson(url + '&offset=' + offset, { signal });
    signal.throwIfAborted();
    if (data.stats?.length === 0 && offset === 0 && page.total == null) return [];
    const block = data.stats?.[0];
    const total = block?.totalSplits == null ? NaN : Number(block.totalSplits);
    const rows = block?.splits;
    if (!Array.isArray(rows) || rows.some((row) => !row?.stat || (row.player?.id ?? row.person?.id) == null) ||
        !Number.isSafeInteger(total) || total < 0 ||
        (page.total != null && page.total !== total) || offset + rows.length > total ||
        (!rows.length && offset < total)) {
      pending.current = null;
      throw incomplete('Incomplete leader data');
    }
    page.total = total;
    return rows;
  }

  while (page.total == null || page.offset < page.total) {
    const rows = await read(page.offset);
    if (!rows.length) break;
    const before = page.rows.length;
    addRows(page, rows);
    if (page.offset && page.rows.length - before < rows.length) {
      const half = Math.floor(rows.length / 2);
      page.boundaries.push({ offset: Math.max(0, page.offset - half), url: baseUrl });
      if (baseUrl.includes('order=desc')) {
        page.boundaries.push({
          offset: Math.max(0, page.total - page.offset - half),
          url: baseUrl.replace('order=desc', 'order=asc'),
        });
      }
    }
    page.offset += rows.length;
  }

  // Ties can reorder across MLB offset boundaries. Re-read just those
  // boundaries as overlapping windows, retaining distinct fielding positions.
  while (page.rows.length < page.total && page.boundaries.length) {
    const { offset, url } = page.boundaries[0];
    addRows(page, await read(offset, url));
    page.boundaries.shift();
  }
  pending.current = null;
  if (page.total != null && page.rows.length !== page.total) throw incomplete('Invalid or repeated leader row: ' + page.rows.length);
  return page.rows;
}
