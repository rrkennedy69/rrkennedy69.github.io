/** Header Delete and Add shape, plus version 1.0.14. */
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
await mkdir('docs/shots/header-delete-add-shape', { recursive: true });

async function editor(viewport, theme) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((mode) => {
    localStorage.setItem('layerling.theme', mode);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.setItem('printcaddy.ribbonTab', 'home');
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
  page._homeText = await page.evaluate(() => document.body.innerText);
  await page.locator('button', { hasText: 'Create new 3D design' }).click();
  await page.waitForSelector('.three-workplane-host canvas', { timeout: 20000 });
  await page.waitForSelector('.pc-header-history-btn', { timeout: 10000 });
  await page.waitForTimeout(400);
  return page;
}

async function header(page) {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.pc-header-history-btn:not(.pc-header-more)')].map((b) => {
      const icon = b.querySelector('svg') || { getBoundingClientRect: () => ({ width: 0, height: 0 }) };
      const box = icon.getBoundingClientRect();
      const stroke = icon.getAttribute ? icon.getAttribute('stroke') : '';
      return {
        key: b.dataset.pcHistory,
        label: (b.textContent || '').trim(),
        disabled: b.disabled,
        title: b.title,
        icon: Math.round(box.width),
        iconH: Math.round(box.height),
        stroke,
        left: Math.round(b.getBoundingClientRect().left),
        right: Math.round(b.getBoundingClientRect().right),
        top: Math.round(b.getBoundingClientRect().top),
        height: Math.round(b.getBoundingClientRect().height)
      };
    });
    const gaps = [];
    for (let i = 1; i < buttons.length; i++) gaps.push(buttons[i].left - buttons[i - 1].right);
    const redo = document.querySelector('[data-pc-history="redo"]').getBoundingClientRect();
    const drive = document.querySelector('.pc-header-drive').getBoundingClientRect();
    const name = document.querySelector('.toolbar-project-name').getBoundingClientRect();
    const input = document.querySelector('[aria-label="Design name"]');
    const canvas = document.querySelector('canvas');
    const host = document.querySelector('.three-workplane-host');
    const foot = document.querySelector('footer');
    const home = [...document.querySelectorAll('.toolbar-mode-content [data-pc-on="1"]')].map((b) => (b.textContent || '').trim());
    return {
      buttons,
      gaps,
      order: buttons.map((b) => b.key).join(','),
      driveGap: Math.round(drive.left - redo.right),
      nameWidth: Math.round(name.width),
      nameScroll: input ? input.scrollWidth : 0,
      nameClient: input ? input.clientWidth : 0,
      rowRight: Math.round(document.querySelector('.toolbar-title-row').getBoundingClientRect().right),
      actionsRight: Math.round(document.querySelector('.toolbar-title-row-actions').getBoundingClientRect().right),
      nameText: input ? input.value : '',
      wrapped: buttons.some((b) => Math.abs(b.top - buttons[0].top) > 2),
      canvas: Math.abs(foot.getBoundingClientRect().top - canvas.getBoundingClientRect().bottom) <= 2
        && Math.abs(host.clientHeight - canvas.clientHeight) <= 2,
      home,
      version: (document.body.innerText.match(/Version\s+[0-9.]+/) || [''])[0]
    };
  });
}

const light = await editor({ width: 1440, height: 900 }, 'light');
const desk = await header(light);
check('header order is Delete, Add shape, Undo, Redo', desk.order === 'delete,add-shape,undo,redo', desk.order);
check('header buttons share Undo size and 20px icons', desk.buttons.every((b) => b.height === desk.buttons[2].height && b.icon === 20 && b.iconH === 20), JSON.stringify(desk.buttons));
check('header buttons use equal gaps', desk.gaps.length === 3 && desk.gaps.every((g) => g === desk.gaps[0]), JSON.stringify(desk.gaps));
check('Delete starts disabled and Add shape is enabled', desk.buttons[0].disabled && !desk.buttons[1].disabled, JSON.stringify(desk.buttons.slice(0, 2)));
check('header stays on one line with room before Drive', !desk.wrapped && desk.driveGap >= 16, JSON.stringify({ wrapped: desk.wrapped, driveGap: desk.driveGap }));
check('project name stays usable', desk.nameClient + 1 >= desk.nameScroll && desk.nameWidth >= 120, JSON.stringify(desk));
check('Delete and Add shape are gone from Home', !desk.home.some((t) => t === 'Delete' || t === 'Add shape'), desk.home.join(' | '));
check('desktop canvas meets the footer', desk.canvas);
check('home screen shows version 1.0.15', light._homeText.includes('Version 1.0.15'));

await light.locator('[data-pc-history="add-shape"]').click();
await light.waitForSelector('.shape-menu-dropdown, .shape-menu-item', { timeout: 4000 }).catch(() => {});
const menuOpen = await light.evaluate(() => !!document.querySelector('.shape-menu-dropdown, .shape-menu-item'));
check('header Add shape opens the shape library', menuOpen);
if (menuOpen) {
  const boxItem = light.locator('.shape-menu-item', { hasText: 'Box' }).first();
  if (await boxItem.count()) await boxItem.click();
  else await light.locator('[data-pc-key="shape:Box"]').click();
}
await light.waitForTimeout(200);
const canvas = light.locator('.three-workplane-host canvas');
const box = await canvas.boundingBox();
await light.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await light.waitForTimeout(400);
const selected = await header(light);
check('Delete enables when a box is selected', selected.buttons[0].disabled === false && /Delete/.test(selected.buttons[0].label), JSON.stringify(selected.buttons[0]));
await light.mouse.move(700, 500);
await light.waitForTimeout(150);
await light.screenshot({ path: 'docs/shots/header-delete-add-shape/desktop-light.png' });
const before = await light.evaluate(() => window.__pcScene.shapes.length);
await light.locator('[data-pc-history="delete"]').click();
await light.waitForTimeout(300);
const after = await light.evaluate(() => window.__pcScene.shapes.length);
check('header Delete removes the selected box', after === before - 1, before + ' -> ' + after);
check('desktop page errors', light._errors.length === 0, light._errors.join(' | '));

const ipad = await editor({ width: 1024, height: 768 }, 'light');
await ipad.evaluate(() => { const d = document.querySelector('.pc-header-drive'); if (d) d.textContent = 'Drive'; });
const ipadHead = await header(ipad);
check('iPad header keeps the same order and equal gaps', ipadHead.order === 'delete,add-shape,undo,redo' && ipadHead.gaps.every((g) => g === ipadHead.gaps[0]) && !ipadHead.wrapped, JSON.stringify(ipadHead));
check('iPad header stays clear of Drive', ipadHead.driveGap >= 12, String(ipadHead.driveGap));
check('iPad project name is not clipped', ipadHead.nameClient + 1 >= ipadHead.nameScroll && ipadHead.actionsRight <= 1024, JSON.stringify(ipadHead));
check('iPad canvas meets the footer', ipadHead.canvas);
check('iPad Home has no Delete or Add shape', !ipadHead.home.some((t) => t === 'Delete' || t === 'Add shape'));
await ipad.mouse.move(500, 400);
await ipad.waitForTimeout(150);
await ipad.screenshot({ path: 'docs/shots/header-delete-add-shape/ipad-light.png' });
check('iPad page errors', ipad._errors.length === 0, ipad._errors.join(' | '));

const dark = await editor({ width: 1440, height: 900 }, 'dark');
const darkHead = await header(dark);
check('dark header matches the light layout', darkHead.order === desk.order && darkHead.gaps.every((g) => g === darkHead.gaps[0]) && darkHead.driveGap >= 16 && !darkHead.wrapped, JSON.stringify(darkHead));
check('dark canvas meets the footer', darkHead.canvas);
await dark.mouse.move(700, 500);
await dark.waitForTimeout(150);
await dark.screenshot({ path: 'docs/shots/header-delete-add-shape/desktop-dark.png' });
check('dark page errors', dark._errors.length === 0, dark._errors.join(' | '));

const versionFiles = await light.evaluate(async () => {
  const v = await fetch('/version.json', { cache: 'no-store' }).then((r) => r.json());
  return v;
});
check('version.json is 1.0.15', versionFiles.version === '1.0.15' && versionFiles.build === '202612261800-v1015', JSON.stringify(versionFiles));

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
