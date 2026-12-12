// Run against a local Hugo production build with Pagefind. No remote data needed.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1];
};
const { chromium } = require(arg('--playwright-module', 'playwright'));
const base = new URL(arg('--base-url', 'http://127.0.0.1:8767')).origin;
const out = arg('--output-dir', path.join(require('node:os').homedir(), '.codex/work/bluedog-motion'));
const errors = [];
const records = [];

async function load(page, route) {
  const response = await page.goto(base + route, { waitUntil: 'load' });
  assert.equal(response.status(), 200, route);
  await page.waitForSelector('html.bd-ready');
  await page.evaluate(() => document.fonts.ready);
}

const geometry = page => page.evaluate(() =>
  ['.home-info', '#home-title', '.home-art', '.home-stream-title', '.custom-min-footer'].map(selector => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return [r.left, r.top, r.width, r.height];
  })
);

async function cover(browser, width, theme) {
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 960 },
    reducedMotion: 'no-preference', colorScheme: theme, hasTouch: mobile
  });
  page.setDefaultTimeout(6500);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**/*', route => route.abort());
  await page.addInitScript(() => {
    window.shifts = [];
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.shifts.push(entry.value);
    }).observe({ type: 'layout-shift', buffered: true });
  });
  // Freeze the clock to inspect the actual rendered sheet at known points in its turn.
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:02Z'));
  await load(page, '/');
  await page.locator('.home-art').evaluate(img => img.decode());
  await page.clock.runFor(150);
  const resting = await geometry(page);
  const sheet = page.locator('.home-book canvas');
  const button = page.getByRole('button', { name: '重播翻页动画' });
  assert.equal(await page.locator('.journal-brand svg, .journal-brand img').count(), 0);
  assert(await button.isVisible());
  assert.equal(await sheet.count(), 0);
  const ink = () => sheet.evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let count = 0, sum = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 24) continue;
      count++;
      sum += (i >> 2) % width;
    }
    return { area: count, x: sum / count / width };
  });
  await page.clock.runFor(630);
  assert.equal(await sheet.count(), 1);
  const start = await ink();
  assert(start.area > 100 && start.x > .55, JSON.stringify(start));
  assert.deepEqual(await geometry(page), resting);
  await page.screenshot({ path: path.join(out, 'lift-' + width + '-' + theme + '.png') });
  await page.clock.runFor(675);
  const end = await ink();
  assert(end.area > 100 && end.x < .44, JSON.stringify(end));
  assert.deepEqual(await geometry(page), resting);
  await page.clock.runFor(700);
  assert.equal(await sheet.count(), 0);
  assert.deepEqual(await geometry(page), resting);
  const cls = await page.evaluate(() => window.shifts.reduce((a, b) => a + b, 0));
  assert(cls < .01, 'Cover layout shift ' + cls);
  await page.clock.resume();
  if (mobile) await button.tap();
  else { await button.focus(); await page.keyboard.press('Enter'); }
  await sheet.waitFor({ state: 'attached' });
  await button.evaluate(e => { e.click(); e.click(); });
  assert.equal(await sheet.count(), 1, 'Overlapping animations');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sheet.waitFor({ state: 'detached' });
  assert.equal(await button.count(), 0);
  assert.equal(await page.locator('#menu[data-ink]').count(), 0);
  assert.deepEqual(await geometry(page), resting);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await button.waitFor();
  await button.evaluate(e => e.click());
  await sheet.waitFor({ state: 'attached' });
  if (mobile) await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  else await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await sheet.waitFor({ state: 'detached', timeout: 850 });
  const settled = await page.evaluate(() => !document.querySelector('.home-book canvas'));
  assert(settled);
  // A stray animation layer must fail the idle-state check.
  const idle = () => page.locator('.home-book canvas').count().then(n => assert.equal(n, 0, 'stale canvas'));
  await idle();
  await page.locator('.home-book').evaluate(e => e.appendChild(document.createElement('canvas')));
  await assert.rejects(idle(), /stale canvas/);
  records.push({ width, theme, start, end, cls, settled });
  await page.close();
}

async function interactions(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'no-preference' });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**/*', route => route.abort());
  await page.addInitScript(() => {
    window.effects = [];
    document.addEventListener('animationstart', e => window.effects.push(e.animationName));
  });
  await load(page, '/');
  const indicator = () => page.evaluate(() => {
    const menu = document.querySelector('#menu');
    const offset = new DOMMatrixReadOnly(getComputedStyle(menu, '::after').transform).e;
    return offset + menu.getBoundingClientRect().left;
  });
  const checkPosition = async index => {
    const left = (await page.locator('#menu a').nth(index).boundingBox()).x;
    await page.waitForTimeout(340);
    assert(Math.abs(await indicator() - left) < 1, 'Header indicator alignment');
  };
  await page.locator('#menu a').nth(2).hover();
  await checkPosition(2);
  await page.mouse.move(1, 1);
  await checkPosition(0);
  await page.locator('#menu a').first().focus();
  await page.keyboard.press('Tab');
  await checkPosition(1);
  await page.locator('.home-stream-link').first().hover();
  await page.waitForTimeout(300);
  assert(await page.locator('.home-arrow').first().evaluate(e => new DOMMatrixReadOnly(getComputedStyle(e).transform).e > 2));
  await load(page, '/search/');
  await page.waitForSelector('#search-results[aria-busy=false]', { state: 'attached' });
  await page.fill('#search-query-input', 'SDN');
  await page.waitForFunction(() => window.effects.includes('journal-ink'));
  assert(await page.locator('.search-result-card.is-new-result').count() > 0);
  await load(page, '/posts/archive/技术好文/digital-government-integrated-security/');
  await page.waitForFunction(() => window.effects.includes('journal-section'));
  await page.locator('.editorial-toc-toggle').click();
  await page.waitForFunction(() => window.effects.includes('journal-enter'));
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await load(page, '/');
  await page.waitForTimeout(850);
  assert.equal(await page.locator('.home-book canvas, .book-replay:visible').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.effects.filter(e => e.startsWith('journal-'))), []);
  await page.close();
}

(async () => {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [1440, 390]) for (const theme of ['light', 'dark']) await cover(browser, width, theme);
    await interactions(browser);
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(out, 'motion.json'), JSON.stringify({ records, errors }, null, 2));
    console.log('PASS: sheet direction, unchanged geometry, finite playback and cancellation, touch, keyboard, navigation, search, article, reduced motion and stale-canvas negative control.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
