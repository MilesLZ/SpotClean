// Browser smoke test: real UI + simulated Spotify. Usage: node test/smoke.mjs [outDir]
import { createRequire } from 'node:module';
import { createSim } from './sim.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || '.';
const base = 'http://127.0.0.1:8080/';

const sim = createSim();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => {
  localStorage.setItem('spotclean.tokens', JSON.stringify({ access_token: 'x', refresh_token: 'r', expires_at: Date.now() + 1e9 }));
  localStorage.setItem('spotclean.local.v1', JSON.stringify({ 'l.clientId': 'abc', 'l.deviceId': 'dev1' }));
});
await ctx.route('https://api.spotify.com/**', async (route) => {
  const req = route.request();
  const r = await sim.fetch(req.url(), { method: req.method(), body: req.postData() || undefined });
  await route.fulfill({ status: r.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: await r.text() });
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(base);
await page.waitForSelector('.tile');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/1-main.png` });

// Flight on
await page.click('[data-tile=flight]');
console.log('tile fully visible:', await page.evaluate(() => { const r = document.querySelector('[data-tile=flight]').getBoundingClientRect(), t = document.querySelector('.transport').getBoundingClientRect(); return r.bottom <= t.top; }));
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/2-flight.png` });

// banish via hold
const box = await page.locator('[data-tile=banish]').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/3-after-banish.png` });

// settings
await page.keyboard.press('Escape');
await page.click('[aria-label=Settings]');
await page.waitForSelector('.settings');
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/4-settings.png` });
await page.fill('.settings .search', 'timer');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/5-settings-search.png` });
await page.click('[aria-label="Close settings"]');

// enlist sheet
await page.click('[aria-label="Choose playlists"]');
await page.waitForSelector('.sheet');
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/6-enlist.png` });
await page.keyboard.press('Escape');

// desktop layout
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/7-desktop.png` });
console.log('errors:', errors.length ? errors : 'none');
console.log('sim log tail:', sim.state.log.slice(-6).map((l) => l.slice(1).join(' ')));
await browser.close();
