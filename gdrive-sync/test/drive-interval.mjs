/** Desktop Chromium: edits do not save; a tick saves the device then Drive. */
import { createRequire } from 'module';
import { mkdir } from 'fs/promises';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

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
  const origTx = IDBDatabase.prototype.transaction;
  window.__pcIdbWrites = 0;
  window.__pcLsWrites = 0;
  window.__pcThumbs = 0;
  IDBDatabase.prototype.transaction = function (store, mode) {
    const name = Array.isArray(store) ? store.join(',') : String(store);
    if (mode === 'readwrite' && name.indexOf('projectShapes') !== -1) window.__pcIdbWrites++;
    return origTx.apply(this, arguments);
  };
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (k === 'layerling.projects') window.__pcLsWrites++;
    return setItem.call(this, k, v);
  };
  const toData = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function () { window.__pcThumbs++; return toData.apply(this, arguments); };
  const si = window.setInterval.bind(window);
  window.__pcIntervals = [];
  window.setInterval = function (fn, ms) { window.__pcIntervals.push(ms); return si(fn, ms); };
  localStorage.setItem('printcad.gsync', JSON.stringify({ on: true, tok: { t: 'ya29.test-token', e: Date.now()+3600000 }, hint: 't@example.com' }));
  localStorage.setItem('layerling.projects', JSON.stringify([{ id: 'p1', name: 'Bracket', createdAt: 1, updatedAt: 1, revision: 1, shapes: 0, accent: 'cyan' }]));
  const orig = window.fetch.bind(window);
  window.__pcUploads = 0;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('googleapis.com') === -1) return orig(input, init);
    const method = ((init && init.method) || 'GET').toUpperCase();
    const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.indexOf('/upload/') !== -1) { window.__pcUploads++; return Promise.resolve(json({ id: 'up', name: 'd.lyl', modifiedTime: new Date().toISOString(), appProperties: { lastModified: String(Date.now()), contentHash: 'x' } })); }
    if (url.indexOf('/about') !== -1) return Promise.resolve(json({ user: { emailAddress: 't@example.com' } }));
    const u = new URL(url);
    const q = u.searchParams.get('q') || '';
    if (q.indexOf('folder') !== -1) return Promise.resolve(json({ files: [{ id: 'folder-old', name: 'old-duplicates', mimeType: 'application/vnd.google-apps.folder', parents: ['appDataFolder'], appProperties: {} }] }));
    return Promise.resolve(json({ files: [] }));
  };
` });
const page = await context.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.PrintCADDrive && window.__pcEditorSave && window.PrintCADSaveSettings, { timeout: 30000 });
await page.waitForTimeout(1500);

const defaults = await page.evaluate(() => window.PrintCADDrive.getSaveSettings());
check('defaults are one minute, not per edit, sync on',
  defaults.intervalMs === 60000 && defaults.saveEveryEdit === false && defaults.onlyWhenChanged === true && defaults.syncDrive === true && defaults.saveOnHome === true && defaults.saveOnLeave === true,
  JSON.stringify(defaults));

const base = await page.evaluate(() => ({ idb: window.__pcIdbWrites, ls: window.__pcLsWrites, up: window.__pcUploads, thumbs: window.__pcThumbs }));
await page.evaluate(() => {
  const payload = { projectId: 'p1', shapes: [], history: [], historyIndex: 0, assets: [], attachments: [], projectName: 'Bracket', projectCreatedAt: 1, workspace: null, snapGrid: null, placementElevation: 0, placementWorkplane: null, sketchPlacementWorkplane: null };
  window.__pcEditorSave(payload);
  window.__pcEditorSave(payload);
  window.__pcEditorSave(payload);
});
await page.waitForTimeout(400);
const afterEdits = await page.evaluate(() => ({ idb: window.__pcIdbWrites, ls: window.__pcLsWrites, up: window.__pcUploads, thumbs: window.__pcThumbs, dirty: window.PrintCADSaveSettings.dirty() }));
check('three edits do not save or sync',
  afterEdits.idb === base.idb && afterEdits.ls === base.ls && afterEdits.up === base.up && afterEdits.thumbs === base.thumbs && afterEdits.dirty === true,
  JSON.stringify({ base, afterEdits }));

const tick = await page.evaluate(() => window.PrintCADDrive.runSyncTick());
await page.waitForTimeout(300);
const afterTick = await page.evaluate(() => ({ idb: window.__pcIdbWrites, ls: window.__pcLsWrites, up: window.__pcUploads, dirty: window.PrintCADSaveSettings.dirty() }));
check('one tick saves the device once and syncs once',
  tick === true && afterTick.idb === base.idb + 1 && afterTick.ls === base.ls + 1 && afterTick.up === base.up + 1 && afterTick.dirty === false,
  JSON.stringify({ tick, afterTick }));

await page.evaluate(() => window.PrintCADDrive.runSyncTick());
await page.waitForTimeout(200);
const clean = await page.evaluate(() => ({ idb: window.__pcIdbWrites, up: window.__pcUploads }));
check('a tick with nothing changed does not save again', clean.idb === afterTick.idb && clean.up === afterTick.up, JSON.stringify(clean));

await page.evaluate(() => window.PrintCADDrive.setSaveSettings({ intervalMs: 120000 }));
const timer = await page.evaluate(() => ({ ms: window.__pcTimerMs, every: window.PrintCADDrive.syncEveryMs, last: window.__pcIntervals[window.__pcIntervals.length - 1] }));
check('interval setting changes the timer', timer.ms === 120000 && timer.every === 120000 && timer.last === 120000, JSON.stringify(timer));

await page.evaluate(() => window.PrintCADDrive.setSaveSettings({ intervalMs: 0 }));
const off = await page.evaluate(() => window.__pcTimerMs);
await page.evaluate(() => window.__pcEditorSave(window.__pcPendingSave));
const beforeManual = await page.evaluate(() => ({ idb: window.__pcIdbWrites, up: window.__pcUploads }));
const skipped = await page.evaluate(() => window.PrintCADDrive.runSyncTick());
await page.waitForTimeout(200);
const still = await page.evaluate(() => ({ idb: window.__pcIdbWrites, up: window.__pcUploads }));
check('Off does not save on a tick', off === 0 && skipped === false && still.idb === beforeManual.idb && still.up === beforeManual.up, JSON.stringify({ off, skipped, beforeManual, still }));

const now = await page.evaluate(() => window.PrintCADDrive.saveNow());
await page.waitForTimeout(200);
const afterNow = await page.evaluate(() => ({ idb: window.__pcIdbWrites, up: window.__pcUploads }));
check('Save now writes and syncs while the timer is off', now === true && afterNow.idb === still.idb + 1 && afterNow.up === still.up + 1, JSON.stringify({ now, afterNow }));

await page.evaluate(() => window.__pcEditorSave(window.__pcPendingSave));
const home = await page.evaluate(() => window.PrintCADDrive.homeSync('test'));
await page.waitForTimeout(500);
const afterHome = await page.evaluate(() => ({ idb: window.__pcIdbWrites, up: window.__pcUploads, dirty: window.PrintCADSaveSettings.dirty() }));
check('Home saves while the timer is off', afterHome.idb === afterNow.idb + 1 && afterHome.up === afterNow.up + 1 && afterHome.dirty === false, JSON.stringify({ home, afterHome }));

await page.evaluate(() => window.PrintCADDrive.setSaveSettings({ intervalMs: 60000, saveEveryEdit: false, onlyWhenChanged: true, syncDrive: true, saveOnHome: true, saveOnLeave: true }));
const card = page.locator('button.project-card-open').filter({ has: page.locator('.project-card-title', { hasText: /^Bracket$/ }) });
await card.first().click();
await page.waitForFunction(() => document.body.dataset.printcadView === 'editor', { timeout: 15000 });
await page.waitForTimeout(1500);
const empty = page.locator('#empty-project-title');
if (await empty.count()) await page.locator('button.dashboard-confirm-cancel').click();
for (let i = 0; i < 5 && await page.locator('.workspace-settings-nav').count() === 0; i++) {
  await page.evaluate(() => window.dispatchEvent(new Event('layerling:open-workspace-settings')));
  await page.waitForTimeout(400);
}
await page.locator('[data-pc-sync-nav]').click();
await page.waitForSelector('.pc-save-settings', { timeout: 10000 });
await page.locator('.pc-save-settings').scrollIntoViewIfNeeded();
await mkdir('docs/shots/sync', { recursive: true });
await page.locator('.pc-save-settings').screenshot({ path: 'docs/shots/sync/sync-saving-settings.png' });
check('settings section is on screen', await page.locator('.pc-save-settings strong', { hasText: 'Sync & saving' }).count() === 1);

await page.evaluate(() => window.PrintCADDrive.setSaveSettings({ intervalMs: 300000, saveEveryEdit: true, syncDrive: false }));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.PrintCADDrive && window.PrintCADDrive.getSaveSettings, { timeout: 30000 });
const kept = await page.evaluate(() => window.PrintCADDrive.getSaveSettings());
check('settings persist across reload', kept.intervalMs === 300000 && kept.saveEveryEdit === true && kept.syncDrive === false && kept.onlyWhenChanged === true, JSON.stringify(kept));

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('drive-interval checks passed');
