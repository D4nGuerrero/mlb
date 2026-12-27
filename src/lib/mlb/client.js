const responseCache = new Map();
const MAX_RESPONSES = 128;
const inFlightRequests = new Map();

function createAbortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

// A canceled subscriber must not cancel another panel's request for the same URL.
function subscribe(request, signal) {
  request.users++;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(createAbortError());
    signal?.addEventListener('abort', cancel, { once: true });
    request.promise.then(resolve, reject).finally(() => signal?.removeEventListener('abort', cancel));
  }).finally(() => {
    if (--request.users === 0 && !request.settled) request.controller.abort();
  });
}

export function requestErrorMessage(error, subject) {
  if (error?.status === 429) return 'MLB is limiting requests. Please try again later.';
  if (error?.name === 'TimeoutError') return `Loading ${subject} timed out. Please retry.`;
  return `Could not load ${subject}. Check your connection and try again.`;
}

function normalizeHeaders(headers) {
  if (!headers) return '';
  if (headers instanceof Headers) return [...headers.entries()].sort().map(([k, v]) => `${k}:${v}`).join('|');
  return Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}:${v}`).join('|');
}

function buildCacheKey(url, init = {}) {
  return [
    init.method ?? 'GET',
    url,
    normalizeHeaders(init.headers),
    init.body ?? '',
  ].join('::');
}

function retryDelay(response, attempt) {
  if (response.status === 429) {
    const value = response.headers.get('Retry-After');
    if (!value) return null;
    const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    return Number.isFinite(ms) && ms <= 5000 ? Math.max(ms, 250) : null;
  }
  return response.status >= 500 ? 250 * attempt : null;
}

async function fetchWithRetry(url, init, retries, signal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    let response;
    try {
      response = await fetch(url, { ...init, signal });
    } catch (error) {
      signal.throwIfAborted();
      if (attempt >= retries) throw error;
    }
    if (response?.ok) return response.json();
    const delay = response ? retryDelay(response, attempt + 1) : 250 * (attempt + 1);
    if (attempt >= retries || delay == null) {
      const body = response.status === 404 ? await response.json().catch(() => null) : null;
      throw Object.assign(new Error(`HTTP ${response.status}`), {
        status: response.status, messageNumber: body?.messageNumber,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

export async function fetchJson(url, options = {}) {
  const {
    ttl = 0, retries = 0, timeout = 15000, signal, validate, cacheable,
    cacheKey = buildCacheKey(url, options), ...init
  } = options;
  signal?.throwIfAborted();
  const now = Date.now();
  for (const [key, entry] of responseCache) {
    if (entry.expiresAt <= now) responseCache.delete(key);
  }
  const cached = ttl > 0 && responseCache.get(cacheKey);
  if (cached && (!validate || validate(cached.data))) {
    responseCache.delete(cacheKey);
    responseCache.set(cacheKey, cached);
    return cached.data;
  }

  let request = inFlightRequests.get(cacheKey);
  if (!request || request.controller.signal.aborted) {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeout);
    const promise = fetchWithRetry(url, init, retries, controller.signal)
      .then((data) => {
        controller.signal.throwIfAborted();
        return data;
      })
      .finally(() => {
        request.settled = true;
        clearTimeout(deadline);
        if (inFlightRequests.get(cacheKey) === request) inFlightRequests.delete(cacheKey);
      });
    request = { controller, promise, users: 0 };
    inFlightRequests.set(cacheKey, request);
  }
  const data = await subscribe(request, signal);
  signal?.throwIfAborted();
  if (validate && !validate(data)) throw new Error('Incomplete API response');
  if (ttl > 0 && (!cacheable || cacheable(data))) {
    responseCache.set(cacheKey, { data, expiresAt: Date.now() + ttl });
    if (responseCache.size > MAX_RESPONSES) responseCache.delete(responseCache.keys().next().value);
  }
  return data;
}

export function statsApiUrl(path, query) {
  const qs = query instanceof URLSearchParams ? query.toString() : new URLSearchParams(query).toString();
  return `https://statsapi.mlb.com${path}${qs ? `?${qs}` : ''}`;
}

export function fetchStatsApiJson(path, options = {}) {
  const { query, ...rest } = options;
  return fetchJson(statsApiUrl(path, query), rest);
}

export function clearMlbCache(prefix = '') {
  for (const key of responseCache.keys()) {
    if (!prefix || key.includes(prefix)) responseCache.delete(key);
  }
}
