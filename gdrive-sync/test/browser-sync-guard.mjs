/**
 * Desktop Chromium + iPad-sized checks for the progress bar, stale warning, and conflict picker.
 * Run: node gdrive-sync/test/browser-sync-guard.mjs
 */
import { createRequire } from 'module';
import { mkdir, writeFile } from 'fs/promises';
import zlib from 'zlib';
import path from 'path';

const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');

const ROOT = '/workspace';
const SHOTS = path.join(ROOT, 'docs/shots/sync');
const BASE = 'http://127.0.0.1:8765/';
const T0 = 1700000000000;
const DAY = 24 * 3600 * 1000;

function pngBytes(r, g, b, size = 48) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      raw[row + 1 + x * 3] = r;
      raw[row + 2 + x * 3] = g;
      raw[row + 3 + x * 3] = b;
    }
  }
  const idat = zlib.deflateSync(raw);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length - 4, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const redUrl = 'data:image/png;base64,' + pngBytes(196, 92, 38).toString('base64');
const bluePng = pngBytes(90, 122, 158);

function seedScript(opts) {
  const signedIn = opts.signedIn !== false;
  const listDelay = opts.listDelay || 0;
  return `(() => {
    const T0 = ${T0};
    const DAY = ${DAY};
    const projects = ${JSON.stringify([
      { id: 'project-stale', name: 'Stale bracket', createdAt: T0 - DAY, updatedAt: T0, revision: T0, shapes: 2, accent: 'cyan', thumbnailUrl: redUrl },
      { id: 'project-conflict', name: 'Conflict hinge', createdAt: T0 - DAY, updatedAt: T0 + 2 * DAY, revision: T0 + 2 * DAY, shapes: 4, accent: 'gold', thumbnailUrl: redUrl }
    ])};
    localStorage.setItem('layerling.projects', JSON.stringify(projects));
    localStorage.setItem('printcad.sync.ledger', JSON.stringify({
      'project-stale': { local: T0, remote: T0, hash: '', diverged: false, allowUpload: false, pending: '' },
      'project-conflict': { local: T0, remote: T0, hash: '', diverged: false, allowUpload: false, pending: '' }
    }));
    ${signedIn ? `localStorage.setItem('printcad.gsync', JSON.stringify({ on: true, tok: { t: 'ya29.test-token', e: Date.now() + 3600000 }, hint: 'printcaddy-test@example.com' }));` : `localStorage.removeItem('printcad.gsync');`}
    window.__pcListDelay = ${listDelay};
    window.__pcDelayedOnce = false;
    window.__pcDriveCalls = [];
    window.__pcCloudBytes = {};
    window.__pcUploads = 0;
    const blue = Uint8Array.from(${JSON.stringify([...bluePng])});
    const orig = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (url.indexOf('googleapis.com') === -1) return orig(input, init);
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      window.__pcDriveCalls.push(method + ' ' + url.split('?')[0]);
      const u = new URL(url);
      const q = u.searchParams.get('q') || '';
      const delay = window.__pcListDelay && !window.__pcDelayedOnce && method === 'GET' && url.indexOf('alt=media') === -1 ? window.__pcListDelay : 0;
      if (delay) window.__pcDelayedOnce = true;
      const respond = () => {
        if (url.indexOf('/about') !== -1) return json({ user: { emailAddress: 'printcaddy-test@example.com' } });
        if (url.indexOf('/upload/') !== -1) {
          window.__pcUploads++;
          return json({ id: 'uploaded', name: 'design.lyl', modifiedTime: new Date().toISOString(), appProperties: { kind: 'design', lastModified: String(Date.now()) } });
        }
        if (u.searchParams.get('alt') === 'media' || url.indexOf('alt=media') !== -1) {
          const id = decodeURIComponent(u.pathname.split('/').pop());
          if (id.indexOf('thumb') === 0) return new Response(blue, { status: 200, headers: { 'Content-Type': 'image/png' } });
          if (!window.__pcMediaOk) return new Response('not ready', { status: 404 });
          const bytes = window.__pcCloudBytes[id];
          if (!bytes) return new Response('missing', { status: 404 });
          const body = bytes instanceof ArrayBuffer ? bytes : (bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
          return new Response(body, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
        }
        if (q.indexOf('folder') !== -1 || q.indexOf('vnd.google-apps.folder') !== -1) {
          return json({ files: [{ id: 'folder-old', name: 'old-duplicates', mimeType: 'application/vnd.google-apps.folder', parents: ['appDataFolder'], appProperties: {} }] });
        }
        return json({ files: [
          { id: 'file-stale', name: 'Stale bracket__project-stale.lyl', modifiedTime: new Date(T0 + 3 * DAY).toISOString(), size: '1200', parents: ['appDataFolder'], appProperties: { kind: 'design', designId: 'project-stale', lastModified: String(T0 + 3 * DAY), name: 'Stale bracket', objectCount: '5', contentHash: 'cloud-stale' } },
          { id: 'thumb-stale', name: 'Stale bracket__project-stale.png', modifiedTime: new Date(T0 + 3 * DAY).toISOString(), size: '400', parents: ['appDataFolder'], appProperties: { kind: 'thumb', designId: 'project-stale', lastModified: String(T0 + 3 * DAY) } },
          { id: 'file-conflict', name: 'Conflict hinge__project-conflict.lyl', modifiedTime: new Date(T0 + 5 * DAY).toISOString(), size: '1400', parents: ['appDataFolder'], appProperties: { kind: 'design', designId: 'project-conflict', lastModified: String(T0 + 5 * DAY), name: 'Conflict hinge', objectCount: '7', contentHash: 'cloud-conflict' } },
          { id: 'thumb-conflict', name: 'Conflict hinge__project-conflict.png', modifiedTime: new Date(T0 + 5 * DAY).toISOString(), size: '400', parents: ['appDataFolder'], appProperties: { kind: 'thumb', designId: 'project-conflict', lastModified: String(T0 + 5 * DAY) } }
        ] });
      };
      const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return delay ? new Promise((ok) => setTimeout(() => ok(respond()), delay)) : Promise.resolve(respond());
    };
  })();`;
}

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}

async function newPage(browser, opts) {
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 1280, height: 800 },
    userAgent: opts.userAgent,
    hasTouch: !!opts.hasTouch,
    isMobile: !!opts.isMobile,
    deviceScaleFactor: opts.deviceScaleFactor || 1,
    serviceWorkers: 'block'
  });
  await context.route('https://accounts.google.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: 'window.google=window.google||{accounts:{oauth2:{initTokenClient:function(){return{requestAccessToken:function(){}}},revoke:function(){}}}};'
  }));
  await context.addInitScript({ content: seedScript(opts) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err).slice(0, 300)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 300)); });
  page._errors = errors;
  page._context = context;
  return page;
}

function card(page, name) {
  return page.locator('button.project-card-open', { hasText: name }).first();
}
async function openApp(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await card(page, 'Stale bracket').waitFor({ timeout: 60000 });
}

async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  try {
    const desktop = await newPage(browser, { signedIn: true, listDelay: 1200 });
    await openApp(desktop);
    await card(desktop, 'Stale bracket').click();
    await desktop.waitForFunction(() => {
      const t = document.querySelector('[data-testid="pc-activity-label"]');
      return t && /Loading project/.test(t.textContent || '');
    }, { timeout: 10000 });
    const modeDuringLoad = await desktop.getAttribute('#pc-activity', 'data-mode');
    record('progress bar during project open', modeDuringLoad === 'indeterminate' || modeDuringLoad === 'determinate', 'mode=' + modeDuringLoad);
    await shot(desktop, 'progress-bar.png');
    await desktop.waitForSelector('[data-testid="pc-stale-dialog"]', { timeout: 15000 });
    const staleText = await desktop.locator('#pc-stale-title').innerText();
    record('stale warning copy', staleText.includes('This copy on this device is older than your synced version. Synchronize first?'), staleText);
    await shot(desktop, 'stale-warning.png');
    await desktop.getByTestId('pc-stale-cancel').click();
    await desktop.waitForSelector('[data-testid="pc-stale-dialog"]', { state: 'detached' });
    const urlAfterCancel = desktop.url();
    record('cancel stays on the start page', !urlAfterCancel.includes('editor=1'), urlAfterCancel);

    await card(desktop, 'Stale bracket').click();
    await desktop.waitForSelector('[data-testid="pc-stale-dialog"]');
    await desktop.getByTestId('pc-open-local').click();
    await desktop.waitForURL(/editor=1/, { timeout: 20000 });
    const afterLocal = await desktop.evaluate(() => {
      const rec = JSON.parse(localStorage.getItem('printcad.sync.ledger') || '{}')['project-stale'];
      return { url: location.href, rec };
    });
    record('open local anyway keeps the editor and marks the copy diverged', afterLocal.url.includes('project-stale') && afterLocal.rec && afterLocal.rec.diverged === true, JSON.stringify(afterLocal.rec));
    const refused = await desktop.evaluate(async () => {
      const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
      const E = await window.PrintCADDrive.engine();
      const before = window.__pcUploads;
      const res = await E.saveDesign({ id: 'project-stale', name: 'Stale bracket', lastModified: Date.now(), bytes: bytes });
      return { status: res && res.status, uploads: window.__pcUploads - before };
    });
    record('diverged local save does not upload over the newer cloud copy', refused.status === 'remote-newer' && refused.uploads === 0, JSON.stringify(refused));
    await desktop._context.close();

    const syncPage = await newPage(browser, { signedIn: true, listDelay: 0 });
    await openApp(syncPage);
    const bytesInfo = await syncPage.evaluate(async () => {
      if (!window.PrintCADApp || !window.PrintCADApp.designBytes) return { ok: false, why: 'no designBytes' };
      try {
        const b = await window.PrintCADApp.designBytes('project-stale');
        const u8 = b instanceof Uint8Array ? b : new Uint8Array(b);
        window.__pcCloudBytes['file-stale'] = u8;
        window.__pcMediaOk = true;
        return { ok: true, len: u8.byteLength };
      } catch (err) { return { ok: false, why: String(err && err.message || err) }; }
    });
    record('app can build a design package for sync', bytesInfo.ok, JSON.stringify(bytesInfo));
    if (bytesInfo.ok) {
      await card(syncPage, 'Stale bracket').click();
      await syncPage.waitForSelector('[data-testid="pc-stale-dialog"]');
      await syncPage.getByTestId('pc-sync-first').click();
      await syncPage.waitForURL(/editor=1&project=project-stale/, { timeout: 30000 });
      const synced = await syncPage.evaluate(() => {
        const list = JSON.parse(localStorage.getItem('layerling.projects') || '[]');
        const p = list.find((x) => x.id === 'project-stale');
        const rec = JSON.parse(localStorage.getItem('printcad.sync.ledger') || '{}')['project-stale'];
        const downloads = (window.__pcDriveCalls || []).filter((c) => c.indexOf('file-stale') !== -1 && c.indexOf('GET') === 0);
        return { updatedAt: p && p.updatedAt, shapes: p && p.shapes, diverged: rec && rec.diverged, remote: rec && rec.remote, downloads: downloads.length };
      });
      const cloudTime = T0 + 3 * DAY;
      record('sync first replaces the local project with the cloud time', synced.remote === cloudTime && synced.diverged === false && synced.downloads > 0 && synced.shapes === 0, JSON.stringify(synced));
    }
    await syncPage._context.close();

    const conflict = await newPage(browser, { signedIn: true, listDelay: 0 });
    await openApp(conflict);
    await conflict.evaluate(async () => {
      if (!window.PrintCADApp || !window.PrintCADApp.designBytes) return;
      try {
        const b = await window.PrintCADApp.designBytes('project-conflict');
        const u8 = b instanceof Uint8Array ? b : new Uint8Array(b);
        window.__pcCloudBytes['file-conflict'] = u8;
        window.__pcMediaOk = true;
      } catch (e) {}
    });
    await card(conflict, 'Conflict hinge').click();
    await conflict.waitForSelector('[data-testid="pc-conflict-dialog"]', { timeout: 20000 });
    const conflictInfo = await conflict.evaluate(() => {
      const dlg = document.querySelector('[data-testid="pc-conflict-dialog"]');
      const imgs = [...dlg.querySelectorAll('img')];
      const times = [...dlg.querySelectorAll('time')].map((t) => t.textContent);
      const counts = [...dlg.querySelectorAll('.pc-sync-count')].map((n) => n.textContent);
      return {
        images: imgs.length,
        srcs: imgs.map((img) => img.getAttribute('src') || ''),
        widths: imgs.map((img) => img.naturalWidth),
        times, counts,
        sideBySide: imgs.length === 2 ? imgs[1].getBoundingClientRect().left > imgs[0].getBoundingClientRect().right - 8 : false
      };
    });
    record('conflict picker shows two thumbnails', conflictInfo.images === 2 && conflictInfo.srcs[0] && conflictInfo.srcs[1] && conflictInfo.srcs[0] !== conflictInfo.srcs[1] && conflictInfo.widths.every((w) => w > 0), JSON.stringify({ widths: conflictInfo.widths, srcKinds: conflictInfo.srcs.map((s) => s.slice(0, 24)) }));
    record('conflict picker shows two different times and object counts', conflictInfo.times.length === 2 && conflictInfo.times[0] !== conflictInfo.times[1] && conflictInfo.counts.includes('4 objects') && conflictInfo.counts.includes('7 objects'), JSON.stringify({ times: conflictInfo.times, counts: conflictInfo.counts }));
    record('desktop conflict cards sit side by side', conflictInfo.sideBySide, '');
    await shot(conflict, 'conflict-picker.png');
    await conflict.getByTestId('pc-conflict-cancel').click();
    await conflict.waitForSelector('[data-testid="pc-conflict-dialog"]', { state: 'detached' });
    record('conflict cancel does not open the editor', !conflict.url().includes('editor=1'), conflict.url());

    await card(conflict, 'Conflict hinge').click();
    await conflict.waitForSelector('[data-testid="pc-conflict-dialog"]');
    await conflict.getByTestId('pc-keep-copy').check();
    const beforeProjects = await conflict.evaluate(() => JSON.parse(localStorage.getItem('layerling.projects') || '[]').length);
    await conflict.getByTestId('pc-keep-local').click();
    await conflict.waitForURL(/editor=1&project=project-conflict/, { timeout: 20000 });
    const keptLocal = await conflict.evaluate(() => {
      const list = JSON.parse(localStorage.getItem('layerling.projects') || '[]');
      const rec = JSON.parse(localStorage.getItem('printcad.sync.ledger') || '{}')['project-conflict'];
      return { projects: list.length, names: list.map((p) => p.name), uploads: window.__pcUploads, diverged: rec && rec.diverged, allow: rec && rec.allowUpload };
    });
    record('keep local uploads that copy and can save the other as a new design', keptLocal.uploads >= 1 && keptLocal.diverged === false && keptLocal.projects >= beforeProjects, JSON.stringify(keptLocal));
    await conflict._context.close();

    const cloudPick = await newPage(browser, { signedIn: true, listDelay: 0 });
    await openApp(cloudPick);
    const readyCloud = await cloudPick.evaluate(async () => {
      try {
        const b = await window.PrintCADApp.designBytes('project-conflict');
        window.__pcCloudBytes['file-conflict'] = b instanceof Uint8Array ? b : new Uint8Array(b);
        window.__pcMediaOk = true;
        return true;
      } catch (e) { return false; }
    });
    if (readyCloud) {
      await card(cloudPick, 'Conflict hinge').click();
      await cloudPick.waitForSelector('[data-testid="pc-conflict-dialog"]');
      await cloudPick.getByTestId('pc-keep-copy').check();
      await cloudPick.getByTestId('pc-keep-cloud').click();
      await cloudPick.waitForURL(/editor=1&project=project-conflict/, { timeout: 30000 });
      const keptCloud = await cloudPick.evaluate(() => {
        const list = JSON.parse(localStorage.getItem('layerling.projects') || '[]');
        const p = list.find((x) => x.id === 'project-conflict');
        const extra = list.filter((x) => x.id !== 'project-stale' && x.id !== 'project-conflict');
        return { shapes: p && p.shapes, projects: list.length, extra: extra.map((x) => x.id) };
      });
      record('keep cloud loads the synced copy and can keep the local one too', keptCloud.shapes === 0 && keptCloud.extra.length >= 1, JSON.stringify(keptCloud));
    } else record('keep cloud loads the synced copy and can keep the local one too', false, 'design package was not available');
    await cloudPick._context.close();

    const plain = await newPage(browser, { signedIn: false, listDelay: 0 });
    await openApp(plain);
    await card(plain, 'Stale bracket').click();
    await plain.waitForURL(/editor=1/, { timeout: 20000 });
    const unsigned = await plain.$('[data-testid="pc-stale-dialog"]');
    record('signed-out open does not warn', !unsigned && plain.url().includes('project-stale'), plain.url());
    await plain._context.close();

    const ipad = await newPage(browser, {
      signedIn: true,
      listDelay: 0,
      viewport: { width: 768, height: 1024 },
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2
    });
    await openApp(ipad);
    await card(ipad, 'Stale bracket').click();
    await ipad.waitForSelector('[data-testid="pc-stale-dialog"]');
    const ipadLayout = await ipad.evaluate(() => {
      const buttons = [...document.querySelectorAll('[data-testid="pc-stale-dialog"] .pc-sync-actions button')];
      const box = document.querySelector('[data-testid="pc-stale-dialog"] .pc-sync-box').getBoundingClientRect();
      const widths = buttons.map((b) => b.getBoundingClientRect().width);
      const tops = buttons.map((b) => b.getBoundingClientRect().top);
      return { box: box.width, widths, stacked: tops[1] > tops[0] + 30 && widths[0] > box.width * 0.7 };
    });
    record('iPad stale actions stack and stay easy to tap', ipadLayout.stacked, JSON.stringify(ipadLayout));
    await shot(ipad, 'stale-warning-ipad.png');
    await ipad.getByTestId('pc-stale-cancel').click();
    await ipad.evaluate(async () => {
      try {
        const b = await window.PrintCADApp.designBytes('project-conflict');
        window.__pcCloudBytes['file-conflict'] = b instanceof Uint8Array ? b : new Uint8Array(b);
      } catch (e) {}
    });
    await card(ipad, 'Conflict hinge').click();
    await ipad.waitForSelector('[data-testid="pc-conflict-dialog"]');
    const ipadCards = await ipad.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-testid="pc-conflict-dialog"] .pc-sync-card')];
      const a = cards[0].getBoundingClientRect();
      const b = cards[1].getBoundingClientRect();
      return { stacked: b.top > a.bottom - 8, images: cards.map((c) => c.querySelector('img').naturalWidth) };
    });
    record('iPad conflict cards stack with both thumbnails', ipadCards.stacked && ipadCards.images.every((w) => w > 0), JSON.stringify(ipadCards));
    await shot(ipad, 'conflict-picker-ipad.png');
    await ipad._context.close();

    const det = await newPage(browser, { signedIn: true, listDelay: 0 });
    await openApp(det);
    await det.evaluate(() => {
      window.PrintCADActivity.begin('backup-demo', 'Saving to Drive…', 0.62);
    });
    await det.waitForFunction(() => document.querySelector('#pc-activity') && document.querySelector('#pc-activity').getAttribute('data-mode') === 'determinate');
    const detLabel = await det.locator('[data-testid="pc-activity-label"]').innerText();
    record('determinate bar shows a known save amount', detLabel.includes('Saving to Drive'), detLabel);
    await shot(det, 'progress-bar-determinate.png');
    await det._context.close();
  } finally {
    await browser.close();
  }
  const failed = results.filter((r) => !r.ok);
  await writeFile('/tmp/sync-guard-browser-results.json', JSON.stringify(results, null, 2));
  if (failed.length) {
    console.error(failed.length + ' checks failed');
    process.exit(1);
  }
  console.log('browser checks passed: ' + results.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
