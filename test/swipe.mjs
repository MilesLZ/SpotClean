// Swipe-mode browser test. Needs `npm start` on :8080 and Playwright. Usage: node test/swipe.mjs [outDir]
import { createRequire } from 'node:module';
import { createSim } from './sim.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || '.';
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
await page.goto('http://127.0.0.1:8080/');
await page.waitForSelector('.tile');
await page.waitForTimeout(1500);
const ok = (name, cond) => console.log(cond ? 'PASS' : 'FAIL', name);

await page.click('[aria-label="Swipe mode"]');
await page.waitForSelector('.swipemode');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/s1-swipemode.png` });
ok('swipe mode shows first song', (await page.textContent('.sm-plate .title')) === sim.cur().name);

const drag = async (dx, dy) => {
  const b = await page.locator('.sm-card').boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 });
  return async () => { await page.mouse.up(); };
};
// mid-drag screenshot (keep stamp)
let up = await drag(150, 0);
await page.screenshot({ path: `${out}/s2-dragging.png` });
await up();
await page.waitForTimeout(1500);
ok('swipe right = keep (t0 liked)', sim.state.liked.has('t0'));
ok('...and moved on to t1', sim.cur().id === 't1');

up = await drag(-160, 0); await up();
await page.waitForTimeout(1500);
ok('swipe left = next (t2)', sim.cur().id === 't2');

up = await drag(30, 20); await up();
await page.waitForTimeout(500);
ok('small drag does nothing', sim.cur().id === 't2');

await page.click('[aria-label="Swipe mode settings"]');
await page.waitForSelector('.settings');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/s3-swipe-settings.png` });
ok('gear opens Swipe mode settings', (await page.locator('.settings .set').count()) >= 8);
await page.click('[aria-label="Close settings"]');
await page.click('[aria-label="Exit swipe mode"]');
ok('exit closes overlay', (await page.locator('.swipemode').count()) === 0);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
