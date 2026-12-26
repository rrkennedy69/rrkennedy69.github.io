/** Version 1.0.18: tap Quick Menu, full catalog, reorder, no arc hairline. */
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
await mkdir('/opt/cursor/artifacts', { recursive: true });

async function editor(viewport, theme) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((opts) => {
    localStorage.setItem('layerling.theme', opts.theme);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.setItem('printcaddy.applePencilQuickMenu', '1');
  }, { theme });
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
  await page.waitForSelector('.pc-ribbon-tab', { timeout: 20000 });
  await page.waitForTimeout(300);
  return page;
}

async function closeSettings(page) {
  await page.evaluate(() => {
    const modal = document.querySelector('.workspace-modal:not(.shortcuts-modal)');
    if (!modal) return;
    const btn = [...modal.querySelectorAll('button')].find((b) => /close/i.test(b.getAttribute('aria-label') || b.title || b.textContent || '') || (b.textContent || '').trim() === '×');
    if (btn) btn.click();
  });
  await page.waitForTimeout(200);
  if (await page.locator('.workspace-modal:not(.shortcuts-modal)').count()) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }
  if (await page.locator('.workspace-modal:not(.shortcuts-modal)').count()) {
    await page.evaluate(() => {
      const modal = document.querySelector('.workspace-modal:not(.shortcuts-modal)');
      const btn = modal && modal.querySelector('button[aria-label="Close"], .workspace-modal-close');
      if (btn) btn.click();
    });
    await page.waitForTimeout(200);
  }
}

async function tapHold(page) {
  const hold = page.locator('.pc-quick-hold');
  const box = await hold.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(220);
  return box;
}

async function audit(viewport, theme) {
  const page = await editor(viewport, theme);
  const tag = theme + '-' + viewport.width;

  await page.locator('.pc-header-settings').click();
  await page.waitForSelector('[data-pc-pencil-nav]');
  await page.locator('[data-pc-pencil-nav]').click();
  await page.waitForTimeout(150);
  const catalog = await page.evaluate(() => [...document.querySelectorAll('.pc-quick-tools-row')].map((r) => r.dataset.pcQuickTool));
  check(tag + ' catalog includes Create shapes', ['shape:Box', 'shape:Rounded Box', 'shape:Cylinder', 'shape:Sphere', 'shape:Cone', 'shape:Torus', 'shape:Text', 'sketch-mode'].every((key) => catalog.includes(key)), catalog.filter((k) => k.startsWith('shape:') || k === 'sketch-mode').join(','));
  check(tag + ' catalog includes Manage and Modify tools', ['import', 'export', 'exportPlates', 'flatPattern', 'dimDrawing', 'fillet', 'hollow', 'mirror'].every((key) => catalog.includes(key)), catalog.length + ' tools');
  check(tag + ' selected order list is visible', await page.locator('.pc-quick-order-row').count() >= 8);

  await page.locator('.pc-quick-tools-search').fill('cylinder');
  await page.waitForTimeout(80);
  check(tag + ' catalog filter finds Cylinder', await page.locator('.pc-quick-tools-row[data-pc-quick-tool="shape:Cylinder"]').count() === 1);
  await page.locator('.pc-quick-tools-search').fill('');
  await page.locator('.pc-quick-tools-reset').click();
  await page.waitForTimeout(80);
  await page.locator('.pc-quick-tools-row[data-pc-quick-tool="shape:Box"]').click();
  await page.waitForTimeout(80);
  check(tag + ' adding Box persists in Quick Menu', await page.evaluate(() => JSON.parse(localStorage.getItem('printcaddy.quickMenu') || '[]').includes('shape:Box')));

  const before = await page.evaluate(() => [...document.querySelectorAll('.pc-quick-order-row')].map((r) => r.dataset.pcQuickOrder));
  await page.locator('.pc-quick-order-row[data-pc-quick-order="shape:Box"] [data-pc-quick-move="up"]').click();
  await page.waitForTimeout(80);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('printcaddy.quickMenu') || '[]'));
  check(tag + ' Move Up reorders Box ahead of Hide selected', after.indexOf('shape:Box') === after.indexOf('toggle-hidden') - 1, JSON.stringify({ before, after }));

  if (theme === 'light' && viewport.width === 1440) {
    await page.locator('.pc-quick-tools-search').fill('box');
    await page.waitForTimeout(80);
    await page.evaluate(() => {
      document.querySelectorAll('.workspace-modal-body, .workspace-modal-content, .pc-pencil-page, .pc-quick-order, .pc-quick-tools-list').forEach((el) => { el.scrollTop = 0; });
    });
    await page.screenshot({ path: '/opt/cursor/artifacts/v1018-settings-apple-pencil.png' });
    await page.locator('.pc-quick-tools-search').fill('');
    await page.waitForTimeout(80);
  }
  for (let i = 0; i < 4; i++) {
    await page.locator('.pc-quick-order-row[data-pc-quick-order="shape:Box"] [data-pc-quick-move="up"]').click();
    await page.waitForTimeout(40);
  }
  await closeSettings(page);
  check(tag + ' Settings closes before opening the Quick Menu', await page.locator('.workspace-modal:not(.shortcuts-modal)').count() === 0);

  await tapHold(page);
  check(tag + ' single tap opens the Quick Menu and keeps it open', await page.locator('.pc-quick-menu.is-open').count() === 1);
  const arc = await page.evaluate(() => {
    const edge = document.querySelector('.pc-quick-arc-edge');
    const paths = [...document.querySelectorAll('.pc-quick-arc path')];
    const visibleStroke = paths.filter((p) => {
      const stroke = (p.getAttribute('stroke') || getComputedStyle(p).stroke || '').replace(/\s/g, '');
      return stroke && stroke !== 'transparent' && stroke !== 'none' && stroke !== 'rgba(0,0,0,0)';
    }).map((p) => p.getAttribute('class') + ':' + (p.getAttribute('stroke') || ''));
    return {
      edge: !!edge,
      visibleStroke,
      keys: [...document.querySelectorAll('.pc-quick-slot')].map((s) => s.dataset.pcQuick),
      boxIcon: !!document.querySelector('.pc-quick-slot[data-pc-quick="shape:Box"] svg, .pc-quick-overflow-item[data-pc-quick="shape:Box"] svg')
    };
  });
  check(tag + ' Quick Menu arc has no hairline stroke', !arc.edge && arc.visibleStroke.length === 0, JSON.stringify(arc));
  if (await page.locator('.pc-quick-slot[data-pc-quick="more"]').count()) {
    await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
    await page.waitForTimeout(80);
  }
  const order = await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('printcaddy.quickMenu') || '[]');
    const shown = [...document.querySelectorAll('.pc-quick-menu [data-pc-quick]')].map((el) => el.dataset.pcQuick).filter((k) => k && k !== 'more');
    return { stored, shown };
  });
  check(tag + ' arc and More follow the saved left-to-right order', order.stored.join(',') === order.shown.join(','), JSON.stringify(order));
  check(tag + ' Box appears on the Quick Menu with an icon', await page.locator('.pc-quick-menu [data-pc-quick="shape:Box"] svg').count() === 1);

  if (theme === 'light' && viewport.width === 1440) {
    if (await page.locator('.pc-quick-overflow.is-open').count()) {
      await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
      await page.waitForTimeout(60);
    }
    await page.screenshot({ path: '/opt/cursor/artifacts/v1018-arc-quick-menu-light.png' });
  }
  if (theme === 'dark' && viewport.width === 1024) {
    if (await page.locator('.pc-quick-overflow.is-open').count()) {
      await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
      await page.waitForTimeout(60);
    }
    await page.screenshot({ path: '/opt/cursor/artifacts/v1018-arc-quick-menu-dark-ipad.png' });
  }

  if (await page.locator('.pc-quick-menu [data-pc-quick="shape:Box"]').count() === 0 && await page.locator('.pc-quick-slot[data-pc-quick="more"]').count()) {
    await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
    await page.waitForTimeout(80);
  }
  await page.evaluate(() => document.querySelector('.pc-quick-menu [data-pc-quick="shape:Box"]').click());
  await page.waitForTimeout(1000);
  check(tag + ' tapping Box closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);
  const canvas = page.locator('canvas').first();
  const cb = await canvas.boundingBox();
  await page.mouse.click(cb.x + cb.width / 2 + 40, cb.y + cb.height / 2 + 20);
  await page.waitForTimeout(500);
  const placed = await page.evaluate(() => {
    const inspector = document.querySelector('.shape-inspector');
    const text = (inspector && inspector.textContent) || '';
    return { placed: /box/i.test(text), text: text.replace(/\s+/g, ' ').trim().slice(0, 80) };
  });
  check(tag + ' tapping Box on the arc triggers the Box tool', placed.placed, JSON.stringify(placed));

  await tapHold(page);
  await tapHold(page);
  check(tag + ' tapping the button again closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);

  await tapHold(page);
  await page.evaluate(() => document.querySelector('.pc-quick-backdrop').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9 })));
  await page.waitForTimeout(200);
  check(tag + ' tapping outside closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);

  await tapHold(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(tag + ' Escape closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);
  check(tag + ' page errors', page._errors.length === 0, page._errors.join(' | '));
  await page.context().close();
}

await audit({ width: 1440, height: 900 }, 'light');
await audit({ width: 1024, height: 768 }, 'light');
await audit({ width: 1440, height: 900 }, 'dark');
await audit({ width: 1024, height: 768 }, 'dark');

const versionPage = await browser.newPage();
await versionPage.goto(BASE, { waitUntil: 'domcontentloaded' });
const versionInfo = await versionPage.evaluate(async () => fetch('/version.json', { cache: 'no-store' }).then((r) => r.json()));
check('version.json is 1.0.18', versionInfo.version === '1.0.18' && versionInfo.build === '202612262130-v1018', JSON.stringify(versionInfo));
await versionPage.close();

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
