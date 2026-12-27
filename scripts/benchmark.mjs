import { writeFileSync } from 'node:fs';
import { withBuild, withPage } from './browser-harness.mjs';
import assert from 'node:assert/strict';

const samples = [];
const baseline = process.argv[2];
const builds = baseline ? [['baseline', baseline], ['candidate', 'dist']] : [['candidate', 'dist']];
for (let trial = 1; trial <= 10; trial++) {
  for (const [build, directory] of trial % 2 ? builds : [...builds].reverse()) {
    await withBuild(directory, async (browser, base, _update, bytes) => withPage(browser, base, async (page, requests) => {
      const cdp = await page.context().newCDPSession(page);
      await page.addInitScript(() => {
        window.tasks = [];
        new PerformanceObserver((list) => window.tasks.push(...list.getEntries().map((entry) => entry.duration)))
          .observe({ type: 'longtask' });
      });
      const input = page.getByLabel('Player name');
      for (const state of ['cold', 'repeat']) {
        const initialBytes = bytes();
        const start = performance.now();
        if (state === 'cold') await page.goto(base + 'stats', { waitUntil: 'domcontentloaded' });
        else await page.getByRole('link', { name: 'Stats', exact: true }).first().press('Enter');
        await input.waitFor();
        const readyMs = Math.round(performance.now() - start);
        await input.fill('Soto');
        const initial = requests.length;
        const submitted = performance.now();
        await input.press('Enter');
        const rows = page.locator('a[href*="/player/"]');
        await rows.first().waitFor();
        const firstMs = Math.round(performance.now() - submitted);
        await page.getByText('Loading previews').waitFor({ state: 'hidden' });
        const settledMs = Math.round(performance.now() - submitted);
        assert.equal(await rows.count(), 50);
        const apiRequests = requests.length - initial;
        await cdp.send('HeapProfiler.collectGarbage');
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        const metrics = await page.evaluate(() => ({
          maxTaskMs: Math.max(0, ...window.tasks.splice(0)),
        }));
        samples.push({ build, trial, state, readyMs, firstMs, settledMs, apiRequests, heapBytes: usedSize, staticBytes: bytes() - initialBytes, ...metrics });
        if (state === 'cold') {
          await page.getByRole('link', { name: 'Leaders', exact: true }).first().press('Enter');
          await input.waitFor({ state: 'detached' });
          await page.evaluate(() => { window.tasks = []; });
        }
      }
    }));
  }
}
const medians = {};
for (const [build] of builds) {
  for (const state of ['cold', 'repeat']) {
    const rows = samples.filter((r) => r.build === build && r.state === state);
    medians[build + '-' + state] = Object.fromEntries(Object.keys(rows[0]).slice(3).map((key) => {
      const values = rows.map((r) => r[key]).sort((a, b) => a - b);
      return [key, (values[4] + values[5]) / 2];
    }));
  }
}
const environment = 'Headless Chromium, 390x844, local static builds, mocked MLB, no external media or service worker. Repeat is same-tab SPA navigation with JS cache. Static bytes are uncompressed response bodies served locally, excluding API fixtures.';
writeFileSync('benchmark.json', JSON.stringify({ environment, medians, samples }, null, 2) + '\n');
console.log(medians);
