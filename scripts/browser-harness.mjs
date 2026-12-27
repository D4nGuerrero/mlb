import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

export const fixture = JSON.parse(readFileSync(new URL('./fixtures/mlb.json', import.meta.url)));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// Static artifact only. No development proxies, source transforms or SPA middleware.
export async function withBuild(directory, run) {
  const files = new Map(readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile()).map((file) => {
      const path = join(file.parentPath, file.name);
      return ['/mlb/' + relative(directory, path).replaceAll('\\', '/'), path];
    }));
  let revision = 0;
  let bytes = 0;
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    const file = files.get(path === '/mlb/' ? '/mlb/index.html' : path);
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      const fallback = readFileSync(join(directory, '404.html'));
      bytes += fallback.length;
      return res.end(fallback);
    }
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    if (path.endsWith('/sw.js')) {
      res.setHeader('Cache-Control', 'no-store');
      return res.end(readFileSync(file, 'utf8') + '\n// revision ' + revision);
    }
    const body = readFileSync(file);
    bytes += body.length;
    res.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const base = 'http://127.0.0.1:' + server.address().port + '/mlb/';
    await run(browser, base, () => ++revision, () => bytes);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}

export async function withPage(browser, base, run, offline = false) {
  const context = await browser.newContext({ serviceWorkers: offline ? 'allow' : 'block',
    viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  const people = [...fixture.profile, ...fixture.people];
  const requests = [];
  try {
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.clock.setFixedTime(new Date(fixture.recorded + 'T12:00:00Z'));
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.href.startsWith(base)) return route.continue();
      if (url.hostname !== 'statsapi.mlb.com') return route.abort();
      requests.push(url);
      const id = Number(url.pathname.match(/people\/(\d+)/)?.[1]);
      let json = { dates: [], stats: [], teams: [], people: [], events: [] };
      if (url.pathname.endsWith('/people/search')) {
        json.people = url.searchParams.get('names') === 'Soto' ? fixture.people : [fixture.profile[0]];
      } else if (url.pathname.endsWith('/people')) {
        const ids = url.searchParams.get('personIds').split(',').map(Number);
        json.people = ids.map((key) => people.find((person) => person.id === key)).filter(Boolean);
      } else if (url.pathname.endsWith('/feed/live')) json = fixture.feed;
      else if (id && url.pathname.endsWith('/stats')) {
        const splits = url.searchParams.get('gameType') === 'R' ? fixture.lines[id] : [];
        json.stats = [{ group: { displayName: 'hitting' }, type: { displayName: 'yearByYear' }, splits: splits ?? [] }];
      } else if (id) json.people = people.filter((person) => person.id === id);
      await route.fulfill({ json });
    });
    await run(page, requests);
    assert.deepEqual(errors, []);
  } finally {
    await page.evaluate(() => document.exitPointerLock()).catch(() => {});
    await page.close();
    await context.close();
  }
}
