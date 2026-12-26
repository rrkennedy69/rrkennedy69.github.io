/** Design C ribbon: tabs, one tool row, existing handlers. */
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
await mkdir('docs/shots/ribbon', { recursive: true });

async function editor(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    localStorage.setItem('layerling.theme', 'dark');
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.removeItem('printcaddy.ribbonCollapsed');
  });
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
  await page.waitForSelector('.pc-ribbon-tabs', { timeout: 20000 });
  await page.waitForTimeout(300);
  return page;
}

async function rowOk(page) {
  return page.evaluate(() => {
    const mode = document.querySelector('.toolbar-mode-content');
    const mr = mode.getBoundingClientRect();
    const title = document.querySelector('.toolbar-title-row').getBoundingClientRect();
    const items = [...mode.querySelectorAll('button')].filter((b) => b.dataset.pcOn !== '0' && b.dataset.pcOverflow !== '1' && b.getBoundingClientRect().height > 0 && !b.closest('.shape-menu-dropdown'));
    items.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    let overlap = false;
    const ys = new Set();
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      ys.add(Math.round(r.top / 4));
      if (r.right > mr.right + 2 || r.bottom > mr.bottom + 2) return { ok: false, why: 'clipped', n: items.length };
      if (i) {
        const p = items[i - 1].getBoundingClientRect();
        if (Math.abs(r.top - p.top) < 10 && r.left < p.right - 2) overlap = true;
      }
    }
    return { ok: !overlap && ys.size <= 2 && title.height > 30 && title.top < 5, n: items.length, ys: ys.size };
  });
}

const page = await editor(1440, 900);
check('header is still the title row', await page.locator('.toolbar-title-row').isVisible());
check('3D Editor and Sketch header buttons are removed', await page.locator('.toolbar-workspace-tabs').evaluate((el) => getComputedStyle(el).display === 'none'));
async function canvasFills(p) {
  return p.evaluate(() => {
    const c = document.querySelector('canvas');
    const host = document.querySelector('.three-workplane-host');
    const foot = document.querySelector('footer');
    if (!c || !host || !foot) return { ok: false };
    const gap = foot.getBoundingClientRect().top - c.getBoundingClientRect().bottom;
    const hostGap = host.clientHeight - c.clientHeight;
    return { ok: Math.abs(gap) <= 2 && Math.abs(hostGap) <= 2, gap: Math.round(gap), hostGap: Math.round(hostGap) };
  });
}
await page.waitForTimeout(400);
check('canvas fills to the footer', (await canvasFills(page)).ok, JSON.stringify(await canvasFills(page)));
const tabs = await page.locator('.pc-ribbon-tab').allTextContents();
check('five tabs', tabs.join(',') === 'Home,Create,Modify,Arrange,View', tabs.join(','));
check('home row', (await rowOk(page)).ok, JSON.stringify(await rowOk(page)));
await page.screenshot({ path: 'docs/shots/ribbon/home.png' });

for (const name of ['Create', 'Modify', 'Arrange', 'View']) {
  await page.locator('.pc-ribbon-tab', { hasText: name }).click();
  await page.waitForTimeout(200);
  const state = await rowOk(page);
  check(name + ' row', state.ok, JSON.stringify(state));
  await page.screenshot({ path: 'docs/shots/ribbon/' + name.toLowerCase() + '.png' });
}

await page.locator('.pc-ribbon-tab', { hasText: 'Home' }).click();
await page.waitForTimeout(150);
check('tab is remembered', await page.evaluate(() => localStorage.getItem('printcaddy.ribbonTab')) === 'home');
await page.locator('.pc-ribbon-tab', { hasText: 'Modify' }).click();
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.pc-ribbon-tab[aria-selected="true"]');
check('last tab restored', (await page.locator('.pc-ribbon-tab[aria-selected="true"]').textContent()) === 'Modify');

await page.locator('.pc-ribbon-chevron').click();
await page.waitForTimeout(150);
const collapsed = await page.evaluate(() => {
  const mode = document.querySelector('.toolbar-mode-content').getBoundingClientRect();
  const tools = [...document.querySelectorAll('.toolbar-mode-content [data-pc-key]')].filter((b) => b.dataset.pcOn !== '0' && b.dataset.pcOverflow !== '1' && b.getBoundingClientRect().height > 0);
  return { h: Math.round(mode.height), tools: tools.length, flag: document.documentElement.dataset.pcRibbonCollapsed };
});
check('ribbon collapses', collapsed.flag === '1' && collapsed.tools === 0 && collapsed.h <= 48, JSON.stringify(collapsed));
await page.waitForTimeout(300);
check('collapsed canvas still fills', (await canvasFills(page)).ok, JSON.stringify(await canvasFills(page)));
await page.screenshot({ path: 'docs/shots/ribbon/collapsed.png' });
await page.locator('.pc-ribbon-chevron').click();
await page.waitForTimeout(150);

await page.locator('.pc-ribbon-tab', { hasText: 'Home' }).click();
await page.locator('[data-pc-history="add-shape"]').click();
await page.waitForSelector('.shape-menu-dropdown', { timeout: 5000 });
const menu = await page.locator('.shape-menu-dropdown').boundingBox();
const trigger = await page.locator('[data-pc-history="add-shape"]').boundingBox();
check('add shape menu opens under the button', menu && trigger && menu.y >= trigger.y + trigger.height - 4 && menu.height > 80, JSON.stringify({ menu, trigger }));
await page.screenshot({ path: 'docs/shots/ribbon/add-shape.png' });
await page.keyboard.press('Escape');
await page.locator('[data-pc-history="add-shape"]').click();
await page.waitForTimeout(100);

await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
await page.waitForTimeout(200);
const before = await page.evaluate(() => (window.__pcScene && window.__pcScene.shapes || []).length);
await page.locator('[data-pc-key="shape:Box"]').click();
await page.waitForTimeout(400);
const canvas = page.locator('canvas').first();
const box = await canvas.boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(400);
const after = await page.evaluate(() => (window.__pcScene && window.__pcScene.shapes || []).length);
check('box shortcut adds a shape', after === before + 1, before + ' -> ' + after);
check('undo enables after the shape', await page.locator('[data-pc-history="undo"]:not(:disabled)').count() === 1);

const ipad = await editor(1024, 768);
const ipadState = await rowOk(ipad);
check('iPad row fits', ipadState.ok, JSON.stringify(ipadState));
await ipad.waitForTimeout(400);
check('iPad canvas fills', (await canvasFills(ipad)).ok, JSON.stringify(await canvasFills(ipad)));
await ipad.locator('.pc-ribbon-chevron').click();
await ipad.waitForTimeout(300);
check('iPad collapsed canvas fills', (await canvasFills(ipad)).ok, JSON.stringify(await canvasFills(ipad)));
await ipad.locator('.pc-ribbon-chevron').click();
await ipad.waitForTimeout(200);
await ipad.screenshot({ path: 'docs/shots/ribbon/ipad.png' });
await ipad.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
await ipad.waitForTimeout(200);
check('iPad create row fits', (await rowOk(ipad)).ok, JSON.stringify(await rowOk(ipad)));

const missing = await page.evaluate(() => {
  const map = window.PrintCADRibbon.mapping();
  const keys = [...document.querySelectorAll('.toolbar-mode-content button')].map((b) => b.dataset.pcKey).filter(Boolean);
  return [...new Set(keys)].filter((k) => !map[k]);
});
check('every toolbar button is on a tab', missing.length === 0, missing.join(','));

check('no new page errors', page._errors.length === 0 && ipad._errors.length === 0, page._errors.concat(ipad._errors).join(' | '));
await browser.close();
