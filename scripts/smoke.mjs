import assert from 'node:assert/strict';
import { withBuild, withPage } from './browser-harness.mjs';

await withBuild('dist', async (browser, base, update) => {
  await withPage(browser, base, async (page, requests) => {
    await page.addInitScript(() => localStorage.setItem('mlbWatchlist', '{bad'));
    await page.goto(base + 'stats');
    const input = page.getByLabel('Player name');
    await page.getByText('Replace saved list').waitFor();
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      const more = page.getByRole('button', { name: 'More pages' });
      await more.waitFor();
      assert.ok(await more.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.right <= innerWidth && el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }));
      await more.press('Enter');
      await page.getByRole('menuitem', { name: /Settings/ }).first().waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({ state: 'hidden' });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    let release;
    const delay = new Promise((resolve) => { release = resolve; });
    await page.route('**/people/search?names=Old*', async (route) => {
      await delay;
      await route.fulfill({ json: { people: [] } }).catch(() => {});
    });
    const started = page.waitForRequest('**/people/search?names=Old*');
    await input.fill('Old');
    await input.press('Enter');
    await started;
    await input.fill('Soto');
    await input.press('Enter');
    const links = page.locator('[data-result]');
    await links.nth(49).waitFor();
    await page.getByText('Loading previews').waitFor({ state: 'hidden' });
    release();
    assert.equal(requests.filter((url) => url.pathname.includes('/people')).length, 6);
    await input.press('ArrowDown');
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    const snapshot = () => page.evaluate(() => [document.activeElement.dataset.result, scrollY]);
    const before = await snapshot();
    assert.ok(before[0] && before[1] > 0);
    await page.keyboard.press('Enter');
    await page.waitForURL(base + 'player/' + before[0]);
    await page.goBack();
    await links.nth(49).waitFor();
    await page.waitForFunction(([id, y]) => document.activeElement.dataset.result === id && Math.abs(scrollY - y) < 3, before);
    assert.equal(await input.inputValue(), 'Soto');
    const offsets = [];
    await page.route('**/api/v1/stats?stats=career*', (route) => {
      const offset = Number(new URL(route.request().url()).searchParams.get('offset'));
      offsets.push(offset);
      if (offsets.length === 2) return route.fulfill({ status: 429, json: {} });
      const player = offset ? { id: 665742, fullName: 'Juan Soto' } : { id: 660271, fullName: 'Shohei Ohtani' };
      return route.fulfill({ json: { stats: [{ totalSplits: 2, splits: [{ player, stat: { homeRuns: offset + 1 } }] }] } });
    });
    await page.goto(base + 'leaders?mode=complete&season=all');
    await page.getByText(/limiting requests/).waitFor();
    assert.equal(await page.locator('tbody tr').count(), 0);
    await page.getByRole('button', { name: 'Retry' }).press('Enter');
    await page.locator('tbody tr').nth(1).waitFor();
    await page.locator('th button').filter({ hasText: 'HR' }).first().press('Enter');
    assert.deepEqual(offsets, [0, 1, 1]);
    await page.goto(base + 'game/775296');
    await page.locator('button[title*="player page"]').first().press('Enter');
    await page.waitForURL(base + 'player/595014');
    await page.getByRole('heading', { name: 'Blake Treinen' }).first().waitFor();
  });
  await withPage(browser, base, async (page) => {
    await page.goto(base + 'settings');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const reloaded = page.waitForEvent('domcontentloaded');
    update();
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      navigator.serviceWorker.addEventListener('controllerchange', () => sessionStorage.setItem('updated', 'yes'), { once: true });
      await registration.update();
    }).catch((err) => { if (!err.message.includes('context was destroyed')) throw err; });
    await reloaded;
    await page.waitForFunction(() => sessionStorage.getItem('updated') === 'yes');
    await page.getByText('Appearance', { exact: true }).waitFor();
    await page.context().setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('Appearance', { exact: true }).waitFor();
  }, true);
});
console.log('Production browser checks passed');
