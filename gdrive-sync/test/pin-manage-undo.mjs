/** Manage tools pinned beside View, Undo and Redo in the header. */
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
await mkdir('docs/shots/pin-manage-undo', { recursive: true });

async function editor(viewport, theme) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((mode) => {
    localStorage.setItem('layerling.theme', mode);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.removeItem('printcaddy.ribbonCollapsed');
    localStorage.removeItem('printcaddy.ribbonTab');
  }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => {
    const text = String(e);
    if (text.includes('Minified React error #418') || text.includes('window is not defined')) return;
    errors.push(text);
  });
  page._errors = errors;
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.locator('button', { hasText: 'Create new 3D design' }).click();
  await page.waitForSelector('.pc-ribbon-pins', { timeout: 20000 });
  await page.waitForTimeout(400);
  return page;
}

async function layout(page) {
  return page.evaluate(() => {
    const tabs = [...document.querySelectorAll('.pc-ribbon-tab')].map((b) => b.textContent.trim());
    const pins = [...document.querySelectorAll('.pc-ribbon-pin')].filter((b) => !b.hidden).map((b) => (b.getAttribute('aria-label') || '').trim());
    const more = document.querySelector('.pc-ribbon-pin-more');
    const homeUndo = [...document.querySelectorAll('.toolbar-mode-content [data-pc-key="undo"], .toolbar-mode-content [data-pc-key="redo"]')].filter((b) => b.dataset.pcOn === '1');
    const header = [...document.querySelectorAll('[data-pc-history="undo"], [data-pc-history="redo"]')].map((b) => ({
      key: b.dataset.pcHistory,
      disabled: b.disabled,
      title: b.title,
      label: b.getAttribute('aria-label')
    }));
    const name = document.querySelector('.toolbar-project-name').getBoundingClientRect();
    const hist = document.querySelector('.pc-header-history').getBoundingClientRect();
    const view = [...document.querySelectorAll('.pc-ribbon-tab')].find((b) => b.textContent.trim() === 'View').getBoundingClientRect();
    const pinBox = document.querySelector('.pc-ribbon-pins').getBoundingClientRect();
    const chevron = document.querySelector('.pc-ribbon-chevron').getBoundingClientRect();
    const canvas = document.querySelector('canvas');
    const host = document.querySelector('.three-workplane-host');
    const foot = document.querySelector('footer');
    const gap = foot.getBoundingClientRect().top - canvas.getBoundingClientRect().bottom;
    return {
      tabs, pins, more: more && !more.hidden,
      homeUndo: homeUndo.length,
      header,
      besideName: hist.left >= name.right - 2 && Math.abs((hist.top + hist.bottom) / 2 - (name.top + name.bottom) / 2) < 16,
      pinsAfterView: pinBox.left >= view.right - 2,
      chevronClear: chevron.left >= pinBox.right - 2 || (more && !more.hidden),
      canvas: Math.abs(gap) <= 2 && Math.abs(host.clientHeight - canvas.clientHeight) <= 2,
      gap: Math.round(gap)
    };
  });
}

const wanted = ['Import', 'Export', 'Export plates', 'Attachments', 'Generate Flat Pattern', 'Dimensional Drawing', 'Slice', 'Layer view', 'Send to Bambu Studio', 'Note'];

const page = await editor({ width: 1440, height: 900 }, 'light');
let state = await layout(page);
check('five tabs', state.tabs.join(',') === 'Home,Create,Modify,Arrange,View', state.tabs.join(','));
check('pinned tools sit after View', state.pinsAfterView && wanted.every((name) => state.pins.includes(name)), state.pins.join(' | '));
check('undo and redo left Home', state.homeUndo === 0);
check('undo and redo sit beside the project name', state.besideName && state.header.length === 2 && state.header[0].label === 'Undo' && state.header[1].label === 'Redo', JSON.stringify(state.header));
check('undo starts disabled', state.header[0].disabled && /Undo/.test(state.header[0].title));
check('desktop canvas meets the footer', state.canvas, JSON.stringify(state.gap));
await page.screenshot({ path: 'docs/shots/pin-manage-undo/desktop-light-home.png' });

await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
await page.waitForTimeout(250);
state = await layout(page);
check('pinned tools stay on Create', wanted.every((name) => state.pins.includes(name)), state.pins.join(' | '));
await page.screenshot({ path: 'docs/shots/pin-manage-undo/desktop-light-create.png' });

await page.locator('.pc-ribbon-chevron').click();
await page.waitForTimeout(250);
state = await layout(page);
check('pinned tools stay when the tool row is collapsed', wanted.every((name) => state.pins.includes(name)) && state.canvas, state.pins.join(' | '));
await page.locator('.pc-ribbon-chevron').click();
await page.waitForTimeout(200);

await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
await page.locator('[data-pc-key="shape:Box"]').click();
const canvas = page.locator('canvas').first();
const box = await canvas.boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(400);
const added = await page.evaluate(() => window.__pcScene.shapes.length);
check('shape added', added === 1, String(added));
await page.locator('[data-pc-history="undo"]').click();
await page.waitForTimeout(300);
const undone = await page.evaluate(() => window.__pcScene.shapes.length);
check('header Undo removes the shape', undone === 0, String(undone));
await page.locator('[data-pc-history="redo"]').click();
await page.waitForTimeout(300);
const redone = await page.evaluate(() => window.__pcScene.shapes.length);
check('header Redo restores the shape', redone === 1, String(redone));
check('desktop page errors', page._errors.length === 0, page._errors.join(' | '));

const dark = await editor({ width: 1440, height: 900 }, 'dark');
const darkState = await layout(dark);
check('dark theme keeps the five tabs and pinned tools', darkState.tabs.join(',') === 'Home,Create,Modify,Arrange,View' && wanted.every((name) => darkState.pins.includes(name)), darkState.pins.join(' | '));
check('dark header has Undo and Redo', darkState.besideName && darkState.header.length === 2);
check('dark canvas meets the footer', darkState.canvas, String(darkState.gap));
await dark.screenshot({ path: 'docs/shots/pin-manage-undo/desktop-dark.png' });
check('dark page errors', dark._errors.length === 0, dark._errors.join(' | '));

const ipad = await editor({ width: 1024, height: 768 }, 'light');
const ipadState = await layout(ipad);
check('iPad has five tabs', ipadState.tabs.join(',') === 'Home,Create,Modify,Arrange,View', ipadState.tabs.join(','));
check('iPad keeps pinned tools or a More menu', ipadState.pins.length > 0 && (ipadState.more || wanted.every((name) => ipadState.pins.includes(name))), JSON.stringify({ pins: ipadState.pins, more: ipadState.more }));
check('iPad header keeps Undo and Redo beside the name', ipadState.besideName && ipadState.header.length === 2);
check('iPad canvas meets the footer', ipadState.canvas, String(ipadState.gap));
const headerFit = await ipad.evaluate(() => {
  const row = document.querySelector('.toolbar-title-row').getBoundingClientRect();
  const bits = [...document.querySelectorAll('.toolbar-title-row .pc-header-history-btn, .toolbar-project-name, .pc-header-drive, .pc-header-settings')].map((el) => el.getBoundingClientRect());
  const overlap = bits.some((a, i) => bits.slice(i + 1).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
  const clipped = bits.some((b) => b.right > row.right + 1 || b.left < row.left - 1);
  return { overlap, clipped };
});
check('iPad header does not overlap or clip', !headerFit.overlap && !headerFit.clipped, JSON.stringify(headerFit));
await ipad.screenshot({ path: 'docs/shots/pin-manage-undo/ipad-light.png' });
check('iPad page errors', ipad._errors.length === 0, ipad._errors.join(' | '));

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
