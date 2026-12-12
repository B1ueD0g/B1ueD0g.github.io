// Serve a production build (including Pagefind) on loopback before running this check.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at < 0 ? fallback : process.argv[at + 1];
};
const { chromium } = require(option('--playwright-module', 'playwright'));
const base = new URL(option('--base-url', 'http://127.0.0.1:8767')).origin;
const out = option('--output-dir', path.join(require('node:os').homedir(), '.codex/work/bluedog-journal'));
const results = [], errors = [];
const checkFold = y => assert(y > 0 && y < 600, `Mobile first title outside reading area: ${y}`);

async function visit(page, route) {
  const response = await page.goto(base + route, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200, route);
  await page.evaluate(() => document.fonts.ready);
}

async function snapshot(page, name, width, theme, selector) {
  await page.locator(selector).first().waitFor({ state: 'visible' });
  const metrics = await page.evaluate(selector => {
    const controls = document.querySelectorAll('.header .journal-brand,.header #menu a,.header .logo-switches > *');
    const clipped = [...document.querySelectorAll('h1,.index-entry,.index-terms li,.search-result-card')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className);
    return {
      theme: document.documentElement.dataset.theme,
      overflow: document.documentElement.scrollWidth - innerWidth,
      headerFits: [...controls].every(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1;
      }),
      count: document.querySelectorAll(selector).length,
      firstTop: document.querySelector(selector).getBoundingClientRect().top,
      clipped
    };
  }, selector);
  const label = `${name}-${width}-${theme}`;
  assert.equal(metrics.theme, theme, label);
  assert(metrics.headerFits && metrics.overflow <= 1, `${label} ${JSON.stringify(metrics)}`);
  assert.deepEqual(metrics.clipped, [], label);
  await page.screenshot({ path: path.join(out, label + '.png') });
  results.push({ name, width, ...metrics });
  return metrics;
}

async function checkHome(page, width, theme) {
  await visit(page, '/');
  const art = await page.locator('.home-art').evaluate(async image => {
    await image.decode();
    const r = image.getBoundingClientRect();
    return image.naturalWidth > 0 && r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth + 1;
  });
  assert(art, 'Missing, undecodable or clipped journal illustration');
  const m = await snapshot(page, 'home', width, theme, '.home-stream-title');
  if (width !== 390) return;
  checkFold(m.firstTop);
  // Reintroduce excessive cover spacing only in the test document.
  await page.addStyleTag({ content: '.home-curation { margin-top: 420px !important }' });
  const displaced = await page.locator('.home-stream-title').first().evaluate(el => el.getBoundingClientRect().top);
  assert(displaced >= m.firstTop + 419, 'Cover spacing fixture was not applied');
  assert.throws(() => checkFold(displaced), /outside reading area/);
}

async function checkIndexes(page, width, theme) {
  await visit(page, '/posts/');
  await snapshot(page, 'articles', width, theme, '.index-story');
  const jump = page.locator('.article-year-nav a:not([data-year-page="1"])').first();
  const link = await jump.getAttribute('href');
  assert(link.startsWith('/posts/') && link.includes('#year-'), link);
  await jump.click();
  await page.waitForURL(base + link);
  await page.waitForFunction(() => {
    const r = document.getElementById(location.hash.slice(1))?.getBoundingClientRect();
    return r && r.top >= document.querySelector('.header').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight;
  });
  await snapshot(page, 'year', width, theme, '.index-story');
  await visit(page, '/archives/');
  const dates = await snapshot(page, 'archives', width, theme, '.index-month li a');
  assert.equal(dates.count, Number(await page.locator('.journal-title sup').textContent()));
  for (const kind of ['tags', 'categories']) {
    await visit(page, '/' + kind + '/');
    const list = await snapshot(page, kind, width, theme, '.index-terms a');
    assert.equal(list.count, Number(await page.locator('.journal-title sup').textContent()));
    const item = page.locator('.index-terms a').first();
    const expected = parseInt(await item.locator('.index-quantity').textContent(), 10);
    const href = await item.getAttribute('href');
    await item.click();
    await page.waitForURL(base + href);
    await snapshot(page, kind + '-term', width, theme, '.index-story');
    assert.equal(Number(await page.locator('.journal-title sup').textContent()), expected, href);
  }
}

async function checkSearch(page, width, theme, records) {
  await visit(page, '/search/');
  await page.waitForSelector('#search-results[aria-busy=false]', { state: 'attached' });
  assert(await page.locator('#search-loading').isHidden(), 'Search index did not load');
  assert.equal(await page.evaluate(() => scrollY), 0);
  const m = await snapshot(page, 'search', width, theme, '.search-result-card');
  const filters = page.locator('.search-options');
  assert.equal(await filters.evaluate(el => el.open), width > 820);
  if (width <= 820) await filters.locator(':scope > summary').click();
  // Find two real facets whose intersection is empty, without fixing the archive size or its dates.
  const years = await page.locator('[data-filter-year]').evaluateAll(nodes => nodes.map(e => e.dataset.filterYear).filter(Boolean));
  const tags = await page.locator('[data-search-tag]').evaluateAll(nodes => nodes.map(e => e.dataset.searchTag));
  const missing = years.flatMap(year => tags.map(tag => ({year, tag}))).find(({year, tag}) =>
    records.some(r => r.tags.includes(tag)) && !records.some(r => String(r.year) === year && r.tags.includes(tag)));
  assert(missing, 'No disjoint year/topic pair in the current archive');
  const year = page.locator(`[data-filter-year="${missing.year}"]`);
  const tag = page.locator(`[data-search-tag="${missing.tag}"]`);
  await year.click();
  await tag.click();
  await page.waitForSelector('#search-empty');
  assert.equal(await year.getAttribute('aria-pressed'), 'true');
  assert.equal(await tag.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.search-result-card').count(), 0);
  await page.locator('[data-search-reset]').click();
  await page.waitForSelector('.search-result-card');
  assert.equal(await page.locator('.search-result-card').count(), m.count);
  assert.equal(new URL(page.url()).search, '');
  assert(await page.locator('#search-empty').isHidden());
  assert(await page.locator('#search-query-input').evaluate(el => el === document.activeElement));
}

async function checkSectionLinks(page, width) {
  await visit(page, '/about/');
  await page.waitForSelector('html.bd-ready');
  for (const link of await page.locator('.about-section-nav a').all()) {
    const id = await link.getAttribute('href');
    await link.click();
    await page.waitForFunction(id => {
      const nav = document.querySelector('.about-section-nav');
      const target = document.getElementById(id.slice(1)).getBoundingClientRect();
      const rect = nav.getBoundingClientRect();
      const header = document.querySelector('.header').getBoundingClientRect();
      return location.hash === id && nav.querySelector('a[aria-current]')?.hash === id &&
        header.top >= -1 && rect.top >= header.bottom - 1 &&
        target.top >= rect.bottom - 1 && target.top < innerHeight;
    }, id);
  }
  if (width < 1280) return;
  await visit(page, '/posts/archive/技术好文/digital-government-integrated-security/');
  await page.locator('.editorial-toc-toggle').click();
  const entry = page.locator('.editorial-toc .toc a').nth(1);
  const hash = await entry.getAttribute('href');
  await entry.click();
  await page.waitForFunction(hash => {
    const target = document.getElementById(decodeURIComponent(hash.slice(1))).getBoundingClientRect();
    return decodeURIComponent(location.hash) === decodeURIComponent(hash) &&
      target.top >= document.querySelector('.header').getBoundingClientRect().bottom &&
      target.top < innerHeight && !document.body.classList.contains('bd-toc-drawer-open');
  }, hash);
}

async function checkResearchViews(browser) {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, hasTouch: width === 390, reducedMotion: 'no-preference'
    });
    await visit(page, '/research/');
    const button = page.locator('#disclosure-view');
    const rotating = () => page.locator('[data-security-orbit]').evaluate(e => e.hasAttribute('data-orbit-ready'));
    assert.equal(await rotating(), width === 1440);
    if (await rotating()) await button.click();
    assert.equal(await rotating(), false);
    const boxes = await page.locator('.security-orbit-tags a:visible').evaluateAll(links =>
      links.map(link => link.getBoundingClientRect().toJSON()));
    assert(boxes.length > 1 && boxes.every(box => box.height >= 24 && box.width >= 24));
    for (const [i, box] of boxes.entries()) {
      assert(boxes.slice(i + 1).every(b =>
        b.top >= box.bottom || b.bottom <= box.top || b.right <= box.left || b.left >= box.right));
    }
    await button.click();
    assert.equal(await rotating(), true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await button.waitFor({ state: 'hidden' });
    assert.equal(await rotating(), false);
    await page.close();
  }
}

async function checkEarlyInput(browser, opts) {
  const page = await browser.newPage(opts);
  let release;
  const waitForInput = new Promise(resolve => { release = resolve; });
  await page.route('**/js/archive-search*', async route => {
    await waitForInput;
    await route.continue();
  });
  // Simulate a stalled full-text module. The secondary index must finish the query.
  let requested = false;
  await page.route('**/pagefind/pagefind.js', () => { requested = true; });
  await page.goto(base + '/search/', { waitUntil: 'commit' });
  const input = page.locator('#search-query-input');
  await input.fill('SDN');
  release();
  await page.waitForFunction(() => document.querySelector('#search-status')?.textContent.includes('找到'), null, { timeout: 12000 });
  assert(requested);
  assert.equal(await input.inputValue(), 'SDN');
  assert((await page.locator('.search-result-card').first().textContent()).includes('SDN'));
  await page.close();
}

async function checkFallbacks(browser) {
  const opts = { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' };
  const page = await browser.newPage({ ...opts, javaScriptEnabled: false });
  await visit(page, '/');
  checkFold(await page.locator('.home-stream-title').first().evaluate(el => el.getBoundingClientRect().top));
  await page.fill('#home-search-input', 'SDN');
  await page.click('#home-search-btn');
  await page.waitForURL(base + '/search/?q=SDN');
  assert(await page.locator('#search-query-input').isHidden());
  assert(await page.locator('.search-result-title a').first().isVisible());
  await page.screenshot({ path: path.join(out, 'search-no-js.png') });
  await page.close();

  const slow = await browser.newPage(opts);
  let delayed = false;
  await slow.addInitScript(() => {
    window.shifts = [];
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.shifts.push(e.value);
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await slow.route('**/js/archive-search*', async route => {
    delayed = true;
    await new Promise(resolve => setTimeout(resolve, 600));
    await route.continue();
  });
  await visit(slow, '/search/');
  await slow.waitForSelector('#search-results[aria-busy=false]', { state: 'attached' });
  await slow.waitForTimeout(300);
  const cls = await slow.evaluate(() => window.shifts.reduce((a, b) => a + b, 0));
  assert(delayed && cls <= 0.1, `Delayed search hydration moved content: ${cls}`);
  assert(await slow.locator('#search-loading').isHidden());
  assert.equal(await slow.evaluate(() => scrollY), 0);
  await slow.close();
  await checkEarlyInput(browser, opts);
  return cls;
}

(async () => {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const archive = await fetch(base + '/index.json');
    assert(archive.ok);
    const records = await archive.json();
    for (const width of [390, 1440, 320, 768]) {
      for (const theme of ['light', 'dark']) {
        const page = await browser.newPage({ viewport: { width, height: width < 700 ? 844 : 1000 }, colorScheme: theme, reducedMotion: 'reduce' });
        page.setDefaultTimeout(7000);
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(value => localStorage.setItem('pref-theme', value), theme);
        await checkHome(page, width, theme);
        await checkIndexes(page, width, theme);
        await checkSearch(page, width, theme, records);
        if (width === 390 || width === 1440) await checkSectionLinks(page, width);
        await page.close();
      }
    }
    const searchCLS = await checkFallbacks(browser);
    await checkResearchViews(browser);
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(out, 'results.json'), JSON.stringify({ results, searchCLS, negativeControlRejected: true }, null, 2));
    console.log(`PASS: ${results.length} journal views, both themes, cross-page year anchors, taxonomy counts, empty filters and reset, no-JS search, delayed hydration CLS ${searchCLS}, 420px spacing control rejected.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
