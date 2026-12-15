// Run against a freshly built public/ server; --base-url can verify a deployment.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const option = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1];
};
const { chromium } = require(option('--playwright-module', 'playwright'));
const base = option('--base-url', 'http://127.0.0.1:8767');
const output = option('--output-dir', path.join(os.homedir(), '.codex/work/bluedog-security-promotions'));
const expectedCves = [
  'CVE-2026-92701', 'CVE-2026-92702', 'CVE-2026-109358', 'CVE-2026-100833',
  'CVE-2022-1407', 'CVE-2022-1408', 'CVE-2022-1409',
  ...Array.from({length:5}, (_, i) => `CVE-2026-${108265 + i}`),
  ...Array.from({length:13}, (_, i) => `CVE-2026-${137018 + i}`),
  'CVE-2026-151949',
  ...Array.from({length:5}, (_, i) => `CVE-2026-${152000 + i}`)
].sort();
const newGhsas = ['GHSA-qp28-6j56-j83v', 'GHSA-j83r-456j-5qj2', 'GHSA-58mm-x75f-qv9h', 'GHSA-83wg-c3jj-cf77', 'GHSA-2w6f-8xrm-f9xw', 'GHSA-gh56-wjpj-xppq', 'GHSA-4pqf-h3v4-fq3c', 'GHSA-4456-rr46-r7v6', 'GHSA-qrvp-grrm-qpqv'];
const ietfUpdates = [
  ['https://datatracker.ietf.org/doc/draft-bu-agentproto-security-principal-binding/', '-09 · 2026-11-17'],
  ['https://datatracker.ietf.org/doc/draft-mih-sato-agent-accountability-composition/', '-02 · 2026-11-02'],
  ['https://datatracker.ietf.org/doc/draft-usama-tls-fatt-extension/', '-11 · 2026-11-02'],
  ['https://datatracker.ietf.org/doc/draft-intra-handshake-fail/', '-68 · 2026-12-07'],
  ['https://datatracker.ietf.org/doc/draft-sardar-rats-sec-cons/', '-08 · 2026-11-02']
];
const pendingStandards = ['《医疗人工智能应用 数据安全与隐私保护规范》-中国电子商会', '《人工智能生成内容 合规管理指南》-中国电子商会', '大模型驱动的安全运营工具技术要求-信通院'].sort();
const oldUI = '.security-featured-grid, .security-featured-card, .security-directory, .security-directory-title, .security-vendor-group, .security-source-link, .security-advisory, .about-cve-link, .security-orbit-directory-link, .security-credit, .about-ietf-intro, .security-orbit-intro, [data-orbit-toggle]';
const panelSelector = mode => `#security-orbit [data-orbit-panel="${mode}"]`;
const pairs = items => items.map(({id,href,mode}) => [id,href,mode].join('|')).sort();

function validateOrbit(actual, expected) {
  assert.equal(actual.roots, 1, 'Orbit hero missing or duplicated');
  assert.equal(actual.fields, 1, 'Orbit field missing or duplicated');
  assert.notEqual(actual.hidden, 'true', 'Interactive field must remain accessible');
  assert.deepEqual(actual.panels.slice().sort(), ['cve','ghsa'], 'Wrong orbit panels');
  assert.deepEqual(actual.radios.map(r => r.mode).sort(), ['cve','ghsa'], 'Two native radios are required');
  assert.equal(new Set(actual.radios.map(r => r.name)).size, 1, 'Mode radios must share one name');
  for (const radio of actual.radios) {
    assert(radio.tag === 'INPUT' && radio.type === 'radio' && radio.name && radio.enabled, 'Mode selector must be an enabled native radio');
    assert.equal(radio.id, `security-orbit-${radio.mode}`);
    assert(radio.label.includes(`已获 ${radio.mode.toUpperCase()} 编号`), 'Missing associated mode label');
  }
  assert.deepEqual(pairs(actual.items), pairs(expected), 'Missing, repeated, swapped or misclassified disclosure link');
  assert(actual.items.every(item => item.tag === 'A' && item.target === '_blank' && item.inField && item.text.includes(item.id)), 'Disclosure tags must be accessible external anchors');
  assert.deepEqual(actual.hrefs.slice().sort(), expected.map(item => item.href).sort(), 'Security section contains obsolete or duplicate links');
  for (const mode of ['cve','ghsa']) {
    assert.deepEqual(actual.counts[mode], [String(expected.filter(item => item.mode === mode).length)], `Wrong ${mode.toUpperCase()} count`);
  }
  assert.equal(actual.obsolete, 0, 'Removed cards, directory, intro, credit or pause button still rendered');
  assert(!/卜宋博\s*·\s*(?:独立发现|历史署名|共同发现|发现者|报告者)/.test(actual.text), 'Per-card credit label still rendered');
}

async function readOrbit(page) {
  return page.evaluate(selector => {
    const root = document.querySelector('#security-orbit');
    const field = root?.querySelector('[data-security-orbit]');
    const section = document.querySelector('#about-security');
    return {
      roots:document.querySelectorAll('#security-orbit').length,
      fields:root?.querySelectorAll('[data-security-orbit]').length || 0,
      hidden:field?.getAttribute('aria-hidden'),
      panels:[...(field?.querySelectorAll('[data-orbit-panel]') || [])].map(e => e.dataset.orbitPanel),
      radios:[...(root?.querySelectorAll('[data-orbit-mode]') || [])].map(e => ({mode:e.dataset.orbitMode,id:e.id,tag:e.tagName,type:e.type,name:e.name,enabled:!e.disabled,label:[...(e.labels || [])].map(l => l.textContent).join(' ')})),
      items:[...(root?.querySelectorAll('[data-disclosure-id]') || [])].map(e => ({id:e.dataset.disclosureId,href:e.href,mode:e.closest('[data-orbit-panel]')?.dataset.orbitPanel,tag:e.tagName,target:e.target,text:e.textContent.trim(),inField:field?.contains(e)})),
      counts:Object.fromEntries(['cve','ghsa'].map(mode => [mode,[...(root?.querySelectorAll(`.security-orbit-${mode}-count`) || [])].map(e => e.textContent.trim())])),
      hrefs:[...(section?.querySelectorAll('a[href]') || [])].map(e => e.href),
      obsolete:section?.querySelectorAll(selector).length || 0,
      text:section?.textContent || ''
    };
  }, oldUI);
}

async function assertMode(page, mode, expected) {
  assert(await page.locator(`#security-orbit-${mode}`).isChecked(), `${mode} radio not checked`);
  assert.equal(await page.locator(`${panelSelector(mode)} a[data-disclosure-id]:visible`).count(), expected.filter(x => x.mode === mode).length, 'Checked panel links are not visible');
  const other = mode === 'cve' ? 'ghsa' : 'cve';
  assert.equal(await page.locator(`${panelSelector(other)} a:visible`).count(), 0, 'Unchecked panel must be hidden');
}

async function positions(page, mode='cve') {
  return page.locator(`${panelSelector(mode)} [data-disclosure-id]`).evaluateAll(items => {
    const origin = document.querySelector('[data-security-orbit]').getBoundingClientRect();
    return items.map(item => { const r = item.getBoundingClientRect(); return {x:r.x-origin.x,y:r.y-origin.y}; });
  });
}
const moved = (before, after, threshold=0.5) => after.some((p,i) => Math.hypot(p.x-before[i].x,p.y-before[i].y) > threshold);
async function assertMoving(page, mode='cve') {
  const before = await positions(page, mode);
  await page.waitForFunction(({before,mode}) => {
    const origin = document.querySelector('[data-security-orbit]').getBoundingClientRect();
    return [...document.querySelectorAll(`[data-orbit-panel="${mode}"] [data-disclosure-id]`)].some((item,i) => { const r = item.getBoundingClientRect(); return Math.hypot(r.x-origin.x-before[i].x,r.y-origin.y-before[i].y) > 0.5; });
  }, {before,mode}, {timeout:3000});
}
async function assertStill(page, reason, mode='cve') {
  await page.waitForTimeout(200);
  const before = await positions(page, mode);
  const frames = await page.evaluate(() => window.__orbitFrames || 0);
  await page.waitForTimeout(350);
  assert(!moved(before, await positions(page, mode), 0.25), `${reason}: positions changed`);
  assert((await page.evaluate(() => window.__orbitFrames || 0))-frames <= 1, `${reason}: continuous frame callbacks`);
}

async function openResearch(page) {
  const response = await page.goto(`${base}/research/`, {waitUntil:'networkidle'});
  assert.equal(response.status(), 200);
  await page.evaluate(() => document.fonts.ready);
}

async function testExternalClick(page, link, touch=false) {
  const href = await link.getAttribute('href');
  let requests = 0;
  const matcher = url => url.href === href;
  const intercept = async route => { requests += 1; await route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Disclosure destination verified</title>'}); };
  await page.context().route(matcher, intercept);
  try {
    const point = touch ? null : await link.evaluate(e => {
        const r = e.getBoundingClientRect();
        const x = r.x+r.width/2, y = r.y+r.height/2;
        if (document.elementFromPoint(x,y)?.closest('a') !== e) throw new Error('Disclosure link is obscured at click point');
        return {x,y};
      });
    const [popup] = await Promise.all([
      page.waitForEvent('popup', {timeout:5000}),
      touch ? link.tap() : page.mouse.click(point.x, point.y)
    ]);
    await popup.waitForURL(href, {waitUntil:'domcontentloaded'});
    assert.equal(popup.url(), href, 'Single interaction opened the wrong disclosure');
    assert.equal(requests, 1, 'Single interaction must open one intercepted destination');
    await popup.close();
    return href;
  } finally { await page.context().unroute(matcher, intercept); }
}

async function clickableLink(page, mode) {
  const id = await page.locator(`${panelSelector(mode)} a[data-disclosure-id]`).evaluateAll(links => {
    const link = links.find(e => {
      const r=e.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      return x>0 && x<innerWidth && y>0 && y<innerHeight && Number(getComputedStyle(e).opacity)>0.5 && document.elementFromPoint(x,y)?.closest('a') === e;
    });
    return link?.dataset.disclosureId;
  });
  assert(id, 'Orbit has no hit-testable disclosure link');
  return page.locator(`${panelSelector(mode)} a[data-disclosure-id="${id}"]`);
}

async function checkInteractions(browser, expected) {
  const page = await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'no-preference'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.__orbitFrames = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => request(time => { window.__orbitFrames++; callback(time); });
  });
  const result = {};
  try {
    await openResearch(page);
    const field = page.locator('[data-security-orbit]');
    await field.scrollIntoViewIfNeeded();
    await page.mouse.move(1,1);
    await assertMoving(page);
    await field.hover({position:{x:20,y:20}});
    await assertStill(page, 'Pointer hover must pause');
    await page.locator('#security-orbit-cve').focus();
    await page.keyboard.press('Tab');
    assert(await page.evaluate(() => document.activeElement.matches('[data-orbit-panel="cve"] a[data-disclosure-id]')), 'Tab did not focus a visible disclosure link');
    await page.mouse.move(1,1);
    await assertStill(page, 'Keyboard focus must pause');
    await page.locator('#security-orbit-cve').focus();
    await assertMoving(page);
    await field.hover({position:{x:20,y:20}});
    await assertStill(page, 'Hover before drag');
    const before = await positions(page);
    const link = await clickableLink(page,'cve');
    const r = await link.boundingBox();
    assert(r, 'Drag anchor has no hit area');
    let popups = 0;
    const unexpectedPopup = () => { popups++; };
    page.on('popup', unexpectedPopup);
    await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
    await page.mouse.down();
    await page.mouse.move(r.x+r.width/2+70,r.y+r.height/2+35,{steps:8});
    assert(await field.evaluate(e => e.hasAttribute('data-orbit-dragging')), 'Drag state did not activate beyond the threshold');
    await page.mouse.up();
    await page.waitForTimeout(150);
    assert(moved(before, await positions(page)), 'Pointer drag did not rotate the tags');
    assert.equal(popups, 0, 'Drag release must not navigate');
    page.off('popup', unexpectedPopup);
    await field.hover({position:{x:20,y:20}});
    await assertStill(page, 'Hover after drag');
    result.desktopClick = await testExternalClick(page, await clickableLink(page,'cve'));
    await page.locator('#security-orbit-cve').focus();
    await page.mouse.move(1,1);
    await assertMoving(page);
    await page.evaluate(() => {
      window.scrollTo({top:0,behavior:'instant'});
      const r = document.querySelector('[data-security-orbit]').getBoundingClientRect();
      if (r.bottom>0 && r.top<innerHeight) window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});
    });
    assert(await field.evaluate(e => { const r=e.getBoundingClientRect(); return r.bottom<=0 || r.top>=innerHeight; }), 'Offscreen test did not leave the viewport');
    await assertStill(page, 'Offscreen orbit must stop');
    await field.scrollIntoViewIfNeeded();
    await assertMoving(page);
    await page.emulateMedia({reducedMotion:'reduce'});
    await assertStill(page, 'Reduced-motion tags must be static');
    assert.deepEqual(errors, []);
    Object.assign(result,{rotation:true,hoverPause:true,focusPause:true,drag:true,offscreenStops:true,reducedMotionStatic:true});
  } finally { await page.close(); }
  const mobile = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  try {
    await openResearch(mobile);
    await mobile.locator('label[for="security-orbit-ghsa"]').tap();
    await assertMode(mobile,'ghsa',expected);
    const link = mobile.locator(`${panelSelector('ghsa')} a[data-disclosure-id]`).first();
    await link.scrollIntoViewIfNeeded();
    result.mobileTap = await testExternalClick(mobile,link,true);
  } finally { await mobile.close(); }
  const fallback = await browser.newPage({viewport:{width:390,height:844},javaScriptEnabled:false,reducedMotion:'no-preference'});
  try {
    await openResearch(fallback);
    validateOrbit(await readOrbit(fallback),expected);
    await assertMode(fallback,'cve',expected);
    await fallback.locator('label[for="security-orbit-ghsa"]').click();
    await assertMode(fallback,'ghsa',expected);
    await assertStill(fallback,'No-JavaScript fallback must stay static','ghsa');
    result.noJsNativeSwitch = true;
  } finally { await fallback.close(); }
  return result;
}

(async () => {
  const read = async name => JSON.parse(await fs.readFile(path.join(__dirname,'../docs',name),'utf8'));
  const [ledger,inventory,cna,additions,rejections,veraison] = await Promise.all([
    'profile-refresh-2026-10-04.json',
    'public-security-audit-2026-12-01.json',
    'public-cna-records.json',
    'public-disclosure-additions-2026-12-07.json',
    'public-cve-rejections-2026-12-10.json',
    'public-veraison-2026-12-15.json'
  ].map(read));
  inventory.records = inventory.records.filter(r => r.repo !== 'veraison/services').concat(veraison.records);
  assert.deepEqual(veraison.records.filter(r => !r.cve_id).map(r => r.ghsa_id).sort(),
    ['GHSA-86rg-3pxr-6h8c','GHSA-ffg7-hfjp-rj7v']);
  assert.equal(veraison.records.filter(r => r.cve_id && r.cve_state === 'RESERVED').length,6);
  const rejectedIds = new Set(rejections.records.filter(r => r.cve_state === 'REJECTED').map(r => r.cve_id));
  const records = [...inventory.records,...cna.records,...additions.research_records,...additions.historical_records,...additions.advisories]
    .filter(r => !rejectedIds.has(r.cve_id));
  assert.deepEqual(ledger.security_promotions.map(p => p.cve).sort(),Array.from({length:5},(_,i) => `CVE-2026-${108265+i}`));
  assert.equal(records.length,46);
  assert.equal(new Set(records.map(r => r.url)).size,46,'Duplicate evidence source');
  assert.deepEqual(records.filter(r => r.cve_id).map(r => r.cve_id).sort(),expectedCves);
  assert.equal(records.filter(r => !r.cve_id).length,15);
  assert.deepEqual(records.filter(r => newGhsas.includes(r.ghsa_id)).map(r => r.ghsa_id).sort(),newGhsas.slice().sort());
  assert.equal(records.find(r => r.ghsa_id === 'GHSA-376m-h37w-4rvq').cve_id,'CVE-2026-109358');
  const expected = records.map(r => ({
    id:r.cve_id || r.ghsa_id,
    href:r.cve_id && r.cve_state !== 'RESERVED' ? `https://www.cve.org/CVERecord?id=${r.cve_id}` : r.url,
    mode:r.cve_id ? 'cve' : 'ghsa'
  }));
  const browser = await chromium.launch({channel:'chrome',headless:true});
  const results = [];
  await fs.mkdir(output,{recursive:true});
  try {
    for (const width of [320,360,390,768,1024,1440]) for (const theme of ['light','dark']) {
      const page = await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'});
      const errors = [];
      page.on('pageerror',error => errors.push(error.message));
      await page.addInitScript(value => localStorage.setItem('pref-theme',value),theme);
      try {
        await openResearch(page);
        assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
        const actual = await readOrbit(page);
        validateOrbit(actual,expected);
        await assertMode(page,'cve',expected);
        for (const [url,version] of ietfUpdates) {
          const card = page.locator(`.about-ietf-item[href="${url}"]`);
          assert.equal(await card.count(),1);
          assert((await card.innerText()).includes(version),'Stale IETF revision');
          assert((await card.textContent()).includes('Active individual I-D'),'Individual draft promoted to a standard');
        }
        const pending = await page.locator('#about-work-panel-inprogress .about-work-item').evaluateAll(es => es.filter(e => e.querySelector('.about-work-type').textContent.trim() === '编制-标准（待发布）').map(e => e.querySelector('.about-work-title').textContent.trim()).sort());
        assert.deepEqual(pending,pendingStandards);
        assert(!(await page.locator('#about-work-panel-published .about-work-title').allTextContents()).some(t => pendingStandards.includes(t.trim())),'Pending standard rendered as published');
        for (const mode of ['cve','ghsa']) {
          await page.locator(`label[for="security-orbit-${mode}"]`).click();
          await assertMode(page,mode,expected);
          const layout = await page.locator(panelSelector(mode)).evaluate(panel => ({overflow:document.documentElement.scrollWidth>innerWidth+1,clipped:[...panel.querySelectorAll('a')].some(a => { const r=a.getBoundingClientRect(); return r.width<=0 || r.left<0 || r.right>innerWidth+1; })}));
          assert(!layout.overflow && !layout.clipped,'Disclosure tags overflow or clip');
          await page.locator('#about-security').screenshot({path:path.join(output,`${width}-${theme}-${mode}.png`)});
        }
        await page.locator('#security-orbit-ghsa').focus();
        await page.keyboard.press('ArrowLeft');
        await assertMode(page,'cve',expected);
        if (!results.length) {
          const bad = () => structuredClone(actual);
          const duplicate=bad(); duplicate.items.push({...duplicate.items[0]}); assert.throws(() => validateOrbit(duplicate,expected));
          const swapped=bad(); swapped.items[0].href=swapped.items[1].href; assert.throws(() => validateOrbit(swapped,expected));
          const duplicateContrast=bad(); duplicateContrast.items.push({id:'GHSA-376m-h37w-4rvq',href:records.find(r => r.cve_id==='CVE-2026-109358').url,mode:'ghsa'}); assert.throws(() => validateOrbit(duplicateContrast,expected));
          const rejected=bad(); rejected.items.push({id:'CVE-2026-145829',href:'https://www.cve.org/CVERecord?id=CVE-2026-145829',mode:'cve'}); assert.throws(() => validateOrbit(rejected,expected));
          const legacy=bad(); legacy.items=legacy.items.filter(x => !newGhsas.includes(x.id) && x.id!=='CVE-2026-109358'); assert.throws(() => validateOrbit(legacy,expected));
          const wrongCount=bad(); wrongCount.counts.ghsa=['20']; assert.throws(() => validateOrbit(wrongCount,expected));
        }
        assert.deepEqual(errors,[]);
        results.push({width,theme,cves:expectedCves.length,ghsas:records.length-expectedCves.length,nativeSwitch:true,keyboardSwitch:true,noOverflow:true});
      } finally { await page.close(); }
    }
    const interactions = await checkInteractions(browser,expected);
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({viewports:results,interactions},null,2));
    console.log(`PASS: 46 exact disclosure links, 12 viewport/theme cases, native radio/CSS fallback, rotation/hover/focus/drag, offscreen and reduced-motion suspension, real intercepted desktop click/mobile tap; IETF/Works and inventory negative controls retained.`);
    console.log(JSON.stringify({viewports:results,interactions}));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
