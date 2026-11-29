/**
 * Heap and sync checks for "load only what you open".
 * node gdrive-sync/test/lazy-load.mjs
 */
import { createRequire } from 'module';
import zlib from 'zlib';

const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

function png(seed) {
  const w = 200, h = 150;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 3;
      raw[i] = (x * 13 + y * 7 + seed) & 255;
      raw[i + 1] = (x * 3 + y * 17 + seed * 5) & 255;
      raw[i + 2] = (x * 9 + y * 5 + seed * 9) & 255;
    }
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const urls = [];
for (let i = 0; i < 20; i++) urls.push('data:image/png;base64,' + png(i * 17).toString('base64'));

function card(page, name) {
  return page.locator('button.project-card-open').filter({ has: page.locator('.project-card-title', { hasText: new RegExp('^' + name + '$') }) });
}
async function dismissEmpty(page) {
  const yes = page.locator('.dashboard-confirm-save');
  if (await yes.count()) await yes.click();
}
async function used(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('HeapProfiler.enable');
  await client.send('HeapProfiler.collectGarbage');
  await client.detach();
  return page.evaluate(() => ({
    mb: Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10,
    canvases: document.querySelectorAll('canvas').length
  }));
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

async function main() {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-precise-memory-info']
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText('PrintCaddy').first().waitFor();
  const empty = await used(page);
  await page.evaluate(async (list) => {
    const now = 1700000000000;
    const projects = list.map((url, i) => ({
      id: 'lazy-' + i, name: 'Piece ' + (i + 1), createdAt: now, updatedAt: now + i * 1000, revision: now, shapes: 8, accent: 'cyan'
    }));
    localStorage.setItem('layerling.projects', JSON.stringify(projects));
    await new Promise((ok, bad) => {
      const req = indexedDB.open('layerling-design-thumbnails', 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('thumbnails')) req.result.createObjectStore('thumbnails', { keyPath: 'id' }); };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('thumbnails', 'readwrite');
        const store = tx.objectStore('thumbnails');
        list.forEach((dataUrl, i) => store.put({ id: 'lazy-' + i, dataUrl }));
        tx.oncomplete = () => { db.close(); ok(); };
        tx.onerror = () => bad(tx.error);
      };
      req.onerror = () => bad(req.error);
    });
  }, urls);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await card(page, 'Piece 1').waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);
  await used(page);
  const start = await page.evaluate(() => {
    const img = document.querySelector('button.project-card-open img');
    const cards = [...document.querySelectorAll('button.project-card-open img')].slice(0, 20);
    const srcs = cards.map((el) => el.getAttribute('src') || '');
    return {
      mb: Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10,
      canvases: document.querySelectorAll('canvas').length,
      blobCards: srcs.filter((s) => s.startsWith('blob:')).length,
      dataCards: srcs.filter((s) => s.startsWith('data:')).length,
      stored: (JSON.parse(localStorage.getItem('layerling.projects') || '[]')[0] || {}).thumbnailUrl || null
    };
  });
  console.log('HEAP empty', empty.mb, 'start20', start.mb, 'delta', Math.round((start.mb - empty.mb) * 10) / 10);
  check('start page uses one blob thumbnail per card', start.blobCards >= 1 && start.dataCards === 0 && start.stored == null, JSON.stringify(start));
  check('20 unique thumbnails use less heap than the old data-URL copies', start.mb - empty.mb < 14, 'delta ' + (Math.round((start.mb - empty.mb) * 10) / 10) + ' MB');

  const bytes = await page.evaluate(async () => {
    const b = await window.PrintCADApp.designBytes('lazy-0');
    const u8 = b instanceof Uint8Array ? b : new Uint8Array(b);
    await new Promise((ok, bad) => {
      const req = indexedDB.open('layerling.projectShapes', 3);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('projectShapes')) req.result.createObjectStore('projectShapes', { keyPath: 'id' }); };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('projectShapes', 'readwrite');
        const store = tx.objectStore('projectShapes');
        const projects = JSON.parse(localStorage.getItem('layerling.projects') || '[]');
        for (const p of projects) store.put({ id: p.id, revision: p.revision, lylPackage: u8, updatedAt: p.updatedAt });
        tx.oncomplete = () => { db.close(); ok(); };
        tx.onerror = () => bad(tx.error);
      };
    });
    return u8.byteLength;
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await card(page, 'Piece 1').waitFor({ timeout: 20000 });
  const homes = [];
  for (const name of ['Piece 1', 'Piece 2', 'Piece 3', 'Piece 4', 'Piece 5']) {
    await card(page, name).click();
    await page.waitForURL(/editor=1/, { timeout: 20000 });
    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.locator('.editor-home-control').click();
    const yes = page.locator('.dashboard-confirm-save');
    await yes.waitFor({ timeout: 5000 }).catch(() => {});
    if (await yes.count()) await yes.click();
    await page.locator('.dashboard-confirm-overlay').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    await page.waitForURL((url) => !String(url).includes('editor=1'), { timeout: 15000 });
    await card(page, 'Piece 1').waitFor({ timeout: 15000 });
    homes.push(await used(page));
  }
  const after = homes[homes.length - 1];
  console.log('HEAP homes', homes.map((h) => h.mb + '/' + h.canvases).join(', '));
  check('Home releases the WebGL canvas', homes.every((h) => h.canvases === 0), JSON.stringify(homes.map((h) => h.canvases)));
  check('switching five designs does not climb the heap', after.mb < homes[0].mb + 4, homes[0].mb + ' -> ' + after.mb);

  await context.close();

  const syncContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const media = { n: 0 };
  await syncContext.route('https://accounts.google.com/**', (route) => route.fulfill({
    status: 200, contentType: 'application/javascript',
    body: 'window.google=window.google||{accounts:{oauth2:{initTokenClient:function(){return{requestAccessToken:function(){}}},revoke:function(){}}}};'
  }));
  await syncContext.addInitScript({ content: `
    localStorage.setItem('printcad.gsync', JSON.stringify({ on: true, tok: { t: 'ya29.test-token', e: Date.now()+3600000 }, hint: 'printcaddy-test@example.com' }));
    const now = 1700000000000;
    const projects = [];
    for (let i = 0; i < 12; i++) projects.push({ id: 'sync-'+i, name: 'Cloud '+i, createdAt: now, updatedAt: now, revision: now, shapes: 4, accent: 'gold' });
    localStorage.setItem('layerling.projects', JSON.stringify(projects));
    const orig = window.fetch.bind(window);
    window.__pcMedia = 0;
    window.__pcPkg = 0;
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (url.indexOf('googleapis.com') === -1) return orig(input, init);
      const u = new URL(url);
      const q = u.searchParams.get('q') || '';
      const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if ((init && init.method) === 'DELETE') return Promise.resolve(new Response('', { status: 200 }));
      if (u.searchParams.get('alt') === 'media') {
        const id = decodeURIComponent(u.pathname.split('/').pop());
        if (id === 'only-thumb') return Promise.resolve(new Response(Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,2,0,0,0,144,119,83,222,0,0,0,12,73,68,65,84,8,215,99,248,207,192,0,0,3,1,1,0,24,221,141,176,0,0,0,0,73,69,78,68,174,66,96,130]), { status: 200, headers: { 'Content-Type': 'image/png' } }));
        if (id === 'only-lyl') {
          window.__pcPkg++;
          if (!window.__pcOnlyBytes) return Promise.resolve(new Response('no', { status: 404 }));
          return Promise.resolve(new Response(window.__pcOnlyBytes, { status: 200 }));
        }
        window.__pcMedia++;
        return Promise.resolve(new Response('no', { status: 404 }));
      }
      if (url.indexOf('/about') !== -1) return Promise.resolve(json({ user: { emailAddress: 'printcaddy-test@example.com' } }));
      if (q.indexOf('folder') !== -1) return Promise.resolve(json({ files: [{ id: 'folder-old', name: 'old-duplicates', mimeType: 'application/vnd.google-apps.folder', parents: ['appDataFolder'], appProperties: {} }] }));
      const files = [];
      for (let i = 0; i < 12; i++) {
        files.push({ id: 'file-'+i, name: 'Cloud '+i+'__sync-'+i+'.lyl', modifiedTime: new Date(now+86400000*3).toISOString(), size: '8000', parents: ['appDataFolder'], appProperties: { kind: 'design', designId: 'sync-'+i, lastModified: String(now+86400000*3), createdAt: String(now), name: 'Cloud '+i, objectCount: '4', contentHash: 'h'+i } });
      }
      files.push({ id: 'only-lyl', name: 'Other device__only-1.lyl', modifiedTime: new Date(now+86400000).toISOString(), size: '1200', parents: ['appDataFolder'], appProperties: { kind: 'design', designId: 'only-1', lastModified: String(now+86400000), createdAt: String(now), name: 'Other device', objectCount: '6', contentHash: 'only' } });
      files.push({ id: 'only-thumb', name: 'Other device__only-1.png', modifiedTime: new Date(now+86400000).toISOString(), size: '80', parents: ['appDataFolder'], appProperties: { kind: 'thumb', designId: 'only-1', lastModified: String(now+86400000) } });
      return Promise.resolve(json({ files }));
    };
  ` });
  const syncPage = await syncContext.newPage();
  await syncPage.goto(BASE, { waitUntil: 'domcontentloaded' });
  await syncPage.getByText('Cloud 0', { exact: false }).first().waitFor({ timeout: 30000 });
  await syncPage.waitForTimeout(1500);
  const mediaCount = await syncPage.evaluate(() => window.__pcMedia || 0);
  const heapSync = await syncPage.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10);
  console.log('SYNC media downloads', mediaCount, 'heap', heapSync);
  check('background sync does not download changed packages', mediaCount === 0, 'media ' + mediaCount);
  await syncPage.getByText('Other device', { exact: false }).first().waitFor({ timeout: 15000 });
  const listed = await syncPage.evaluate(() => ({
    pkg: window.__pcPkg || 0,
    cloud: document.querySelector('.project-card.pc-cloud-only .project-card-title') && document.querySelector('.project-card.pc-cloud-only .project-card-title').textContent
  }));
  check('cloud-only design is listed without its package', listed.pkg === 0 && listed.cloud === 'Other device', JSON.stringify(listed));
  await syncPage.evaluate(async () => {
    const b = await window.PrintCADApp.designBytes('sync-0');
    window.__pcOnlyBytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  });
  await syncPage.locator('button.project-card-open').filter({ has: syncPage.locator('.project-card-title', { hasText: /^Other device$/ }) }).click();
  await syncPage.waitForURL(/editor=1&project=only-1/, { timeout: 20000 });
  const opened = await syncPage.evaluate(() => window.__pcPkg || 0);
  check('opening a cloud-only design downloads only that package', opened === 1, 'downloads ' + opened);
  await browser.close();

  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ emptyMB: empty.mb, startMB: start.mb, homes: homes.map((h) => h.mb), mediaCount, bytes }, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
