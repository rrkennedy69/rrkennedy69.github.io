/** Desktop Chromium: Drive syncs on a timer, not on every edit. */
import { createRequire } from 'module';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/?driveSyncMs=60000';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
await context.route('https://accounts.google.com/**', (route) => route.fulfill({
  status: 200, contentType: 'application/javascript',
  body: 'window.google=window.google||{accounts:{oauth2:{initTokenClient:function(){return{requestAccessToken:function(){}}},revoke:function(){}}}};'
}));
await context.addInitScript({ content: `
  localStorage.setItem('printcad.gsync', JSON.stringify({ on: true, tok: { t: 'ya29.test-token', e: Date.now()+3600000 }, hint: 't@example.com' }));
  const orig = window.fetch.bind(window);
  window.__pcUploads = 0; window.__pcUploadUrls = [];
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('googleapis.com') === -1) return orig(input, init);
    const method = ((init && init.method) || 'GET').toUpperCase();
    const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.indexOf('/upload/') !== -1) { window.__pcUploads++; window.__pcUploadUrls.push(method + ' ' + url.split('?')[0]); return Promise.resolve(json({ id: 'up', name: 'd.lyl', modifiedTime: new Date().toISOString(), appProperties: { lastModified: String(Date.now()), contentHash: 'x' } })); }
    if (url.indexOf('/about') !== -1) return Promise.resolve(json({ user: { emailAddress: 't@example.com' } }));
    const u = new URL(url);
    const q = u.searchParams.get('q') || '';
    if (q.indexOf('folder') !== -1) return Promise.resolve(json({ files: [{ id: 'folder-old', name: 'old-duplicates', mimeType: 'application/vnd.google-apps.folder', parents: ['appDataFolder'], appProperties: {} }] }));
    return Promise.resolve(json({ files: [] }));
  };
` });
const page = await context.newPage();
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.PrintCADDrive && window.PrintCADSync && window.PrintCADSync.isSignedIn && window.PrintCADSync.isSignedIn() && window.PrintCADApp, { timeout: 30000 });
await page.waitForTimeout(1500);
const every = await page.evaluate(() => window.PrintCADDrive.syncEveryMs);
check('interval is 60 seconds', every === 60000, String(every));

function edit(n) {
  return page.evaluate((n) => {
    window.dispatchEvent(new CustomEvent('printcad:design-saved', { detail: { projectId: 'p1', name: 'Box', bytes: new Uint8Array([n, 2, 3, 4]), updatedAt: Date.now() } }));
    return window.PrintCADDrive.dirtyCount();
  }, n);
}
await edit(1); await edit(2); await edit(3);
await page.waitForTimeout(2500);
let mid = await page.evaluate(() => ({ uploads: window.__pcUploads, dirty: window.PrintCADDrive.dirtyCount(), urls: window.__pcUploadUrls }));
check('three edits do not sync before the interval', mid.uploads === 0 && mid.dirty === 1, JSON.stringify(mid));

await page.evaluate(() => window.PrintCADDrive.runSyncTick());
await page.waitForTimeout(300);
let afterTick = await page.evaluate(() => ({ uploads: window.__pcUploads, dirty: window.PrintCADDrive.dirtyCount() }));
check('one tick uploads the dirty design once', afterTick.uploads === 1 && afterTick.dirty === 0, JSON.stringify(afterTick));

await page.evaluate(() => window.PrintCADDrive.runSyncTick());
await page.waitForTimeout(200);
let clean = await page.evaluate(() => window.__pcUploads);
check('nothing syncs when the design is not dirty', clean === 1, String(clean));

await edit(4);
await page.evaluate(() => window.PrintCADDrive.homeSync('test'));
await page.waitForTimeout(800);
let home = await page.evaluate(() => ({ uploads: window.__pcUploads, dirty: window.PrintCADDrive.dirtyCount() }));
check('going Home flushes the dirty design', home.uploads === 2 && home.dirty === 0, JSON.stringify(home));

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('drive-interval checks passed');
