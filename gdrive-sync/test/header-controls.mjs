/** Desktop Chromium and iPad-sized: Drive and Settings sit beside the theme control. */
import { createRequire } from 'module';
import { mkdir } from 'fs/promises';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

async function shot(page, name) {
  const box = await page.locator('[data-printcad-header]').first().boundingBox();
  const clip = { x: 0, y: 0, width: page.viewportSize().width, height: Math.min(page.viewportSize().height, Math.ceil((box ? box.y + box.height : 80) + 28)) };
  await page.screenshot({ path: 'docs/shots/header/' + name + '.png', clip });
}

async function place(page, where) {
  return page.evaluate((sel) => {
    const bar = document.querySelector(sel);
    const header = bar && bar.querySelector('[data-printcad-header]');
    const theme = bar && (bar.querySelector('.theme-switch:not(.language-switch)') || bar.querySelector('.theme-switch'));
    if (!bar || !header || !theme) return { ok: false, bar: !!bar, header: !!header, theme: !!theme };
    const drive = header.querySelector('[data-role=drive]');
    const settings = header.querySelector('[aria-label=Settings]');
    return {
      ok: header.nextElementSibling === theme && !!drive && !!settings,
      drive: ((drive && drive.getAttribute('aria-label')) || '') + ' ' + ((drive && drive.textContent) || ''),
      settings: settings && settings.textContent,
      order: [...bar.children].map((n) => n.getAttribute('data-printcad-header') ? 'header' : (n.className || '').split(' ')[0])
    };
  }, where);
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
await mkdir('docs/shots/header', { recursive: true });

async function openContext(viewport, mobile) {
  const context = await browser.newContext({
    viewport, serviceWorkers: 'block',
    hasTouch: !!mobile, isMobile: !!mobile, deviceScaleFactor: mobile ? 2 : 1,
    userAgent: mobile ? 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' : undefined
  });
  await context.addInitScript({ content: `localStorage.setItem('layerling.projects', JSON.stringify([{ id: 'p1', name: 'Bracket', createdAt: 1, updatedAt: ${Date.now()}, revision: 1, shapes: 1, accent: 'cyan' }]));` });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page._errors = errors;
  return page;
}

const desktop = await openContext({ width: 1280, height: 800 }, false);
await desktop.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
await desktop.waitForSelector('.dashboard-topbar-actions [data-printcad-header]', { timeout: 15000 });
await desktop.waitForTimeout(600);
const home = await place(desktop, '.dashboard-topbar-actions');
check('Home shows Sign in and Settings beside the theme control', home.ok && /Sign in/.test(home.drive) && home.settings === 'Settings', JSON.stringify(home));
const loadErrors = desktop._errors.filter((e) => e.indexOf('Minified React error #418') === -1);
check('Home load has no console errors', loadErrors.length === 0, loadErrors.join(' | '));
await shot(desktop, 'home-desktop');
await desktop.locator('.dashboard-topbar-actions [aria-label=Settings]').click();
await desktop.waitForSelector('.pc-start-settings .pc-save-settings', { timeout: 5000 });
check('Home Settings opens Sync & saving', await desktop.locator('.pc-start-settings .pc-save-settings strong', { hasText: 'Sync & saving' }).count() === 1);
await desktop.locator('.pc-start-settings button', { hasText: 'Close' }).click();

const ipad = await openContext({ width: 768, height: 1024 }, true);
await ipad.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
await ipad.waitForSelector('.dashboard-topbar-actions [data-printcad-header]', { timeout: 15000 });
await ipad.waitForTimeout(400);
const homeIpad = await place(ipad, '.dashboard-topbar-actions');
check('iPad Home shows the controls beside the theme control', homeIpad.ok && /Sign in/.test(homeIpad.drive), JSON.stringify(homeIpad));
await shot(ipad, 'home-ipad');

async function editorShot(page, name) {
  await page.locator('button.project-card-open').first().click({ timeout: 10000 });
  await page.waitForFunction(() => document.body.dataset.printcadView === 'editor', { timeout: 20000 });
  await page.waitForSelector('.toolbar-title-row-actions [data-printcad-header]', { timeout: 15000 });
  await page.waitForTimeout(400);
  const info = await place(page, '.toolbar-title-row-actions');
  check(name + ' editor shows the controls beside the theme control', info.ok && /Sign in/.test(info.drive) && info.settings === 'Settings', JSON.stringify(info));
  await shot(page, name);
  await page.locator('.toolbar-title-row-actions [aria-label=Settings]').click();
  await page.locator('[data-pc-sync-nav]').click();
  await page.waitForSelector('.workspace-modal-content .pc-save-settings', { timeout: 8000 });
  check(name + ' Settings opens the editor panel', await page.locator('.workspace-modal-content .pc-save-settings').count() === 1);
}

await editorShot(desktop, 'editor-desktop');
await editorShot(ipad, 'editor-ipad');

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('header control checks passed');
