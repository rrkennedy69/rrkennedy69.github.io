/** Settings picker for pinned top header tools, version 1.0.15. */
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
await mkdir('docs/shots/header-tools-picker', { recursive: true });

async function editor(viewport, theme) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((mode) => {
    localStorage.setItem('layerling.theme', mode);
    localStorage.setItem('layerling.welcomeHidden', mode === 'light' ? '0' : '1');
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
  await page.waitForSelector('.dashboard-action-icon', { timeout: 15000 });
  await page.waitForSelector('.project-empty', { timeout: 15000 });
  page._homeText = await page.evaluate(() => document.body.innerText);
  page._homePolish = await page.evaluate(() => {
    const rgb = (value) => {
      const m = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };
    const warm = (value) => {
      const p = rgb(value);
      if (!p) return false;
      const [r, g, b] = p;
      return r > g + 8 && g + 4 >= b && r - b >= 16 && r < 210 && b < 170;
    };
    const sample = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return { selector, missing: true };
      const color = getComputedStyle(el).color;
      return { selector, color, warm: warm(color) };
    };
    const icons = [...document.querySelectorAll('.dashboard-action-icon')].map((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, shadow: cs.boxShadow, border: cs.borderTopWidth };
    });
    return {
      colors: [
        sample('.design-tabs-heading'),
        sample('.project-empty strong'),
        sample('.project-empty span'),
        sample('.dashboard-welcome-summary-title'),
        sample('footer a'),
        sample('.dashboard-legal-dot')
      ],
      iconsClear: icons.length > 0 && icons.every((icon) => (icon.bg === 'rgba(0, 0, 0, 0)' || icon.bg === 'transparent') && icon.shadow === 'none' && icon.border === '0px')
    };
  });
  await page.locator('button', { hasText: 'Create new 3D design' }).click();
  await page.waitForSelector('.three-workplane-host canvas', { timeout: 20000 });
  await page.waitForSelector('.pc-header-history-btn', { timeout: 10000 });
  await page.waitForTimeout(400);
  return page;
}

async function headerKeys(page) {
  return page.evaluate(() => [...document.querySelectorAll('.pc-header-history [data-pc-history]:not([hidden])')].map((b) => b.dataset.pcHistory));
}

async function headerStyle(page) {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.pc-header-history [data-pc-history]:not([hidden])')];
    const gaps = [];
    for (let i = 1; i < buttons.length; i++) {
      gaps.push(Math.round(buttons[i].getBoundingClientRect().left - buttons[i - 1].getBoundingClientRect().right));
    }
    const icons = buttons.map((b) => Math.round((b.querySelector('svg') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width));
    const labels = buttons.map((b) => (b.textContent || '').trim());
    const redo = buttons[buttons.length - 1].getBoundingClientRect();
    const drive = document.querySelector('.pc-header-drive').getBoundingClientRect();
    const name = document.querySelector('.toolbar-project-name').getBoundingClientRect();
    const actions = document.querySelector('.toolbar-title-row-actions').getBoundingClientRect();
    const first = buttons[0].getBoundingClientRect();
    return {
      gaps, icons, labels,
      driveGap: Math.round(drive.left - redo.right),
      clearOfName: first.left >= name.right - 1,
      clearOfActions: redo.right <= actions.left + 1,
      oneRow: buttons.every((b) => Math.abs(b.getBoundingClientRect().top - first.top) < 2)
    };
  });
}

async function closeSettings(page) {
  const close = page.locator('.workspace-modal:not(.shortcuts-modal) button[aria-label="Close"], .workspace-modal:not(.shortcuts-modal) .workspace-modal-close, .workspace-modal:not(.shortcuts-modal) button[title="Close"]');
  if (await close.count()) await close.first().click();
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  if (await page.locator('.workspace-modal:not(.shortcuts-modal)').count()) {
    await page.evaluate(() => {
      const modal = document.querySelector('.workspace-modal:not(.shortcuts-modal)');
      const btn = modal && [...modal.querySelectorAll('button')].find((b) => /close/i.test(b.getAttribute('aria-label') || b.title || b.textContent || ''));
      if (btn) btn.click();
    });
    await page.waitForTimeout(200);
  }
}

async function openPicker(page) {
  await page.locator('.pc-header-settings').click();
  await page.waitForSelector('.workspace-modal:not(.shortcuts-modal)');
  await page.locator('[data-pc-header-nav]').click();
  await page.waitForSelector('.pc-header-tools');
  await page.waitForTimeout(200);
}

const light = await editor({ width: 1440, height: 900 }, 'light');
check('default header matches 1.0.14', (await headerKeys(light)).join(',') === 'delete,add-shape,undo,redo', (await headerKeys(light)).join(','));
check('home screen shows version 1.0.15', light._homeText.includes('Version 1.0.15'));
check('home headings, empty state, and footer stay cool slate', light._homePolish.colors.every((c) => !c.missing && !c.warm), JSON.stringify(light._homePolish.colors));
check('home action icons have no boxed wrapper', light._homePolish.iconsClear);
await openPicker(light);
const catalog = await light.evaluate(() => {
  const groups = [...document.querySelectorAll('.pc-header-tools-group')].map((g) => g.textContent);
  const tools = [...document.querySelectorAll('.pc-header-tools-row')].map((r) => r.dataset.pcTool);
  return { groups, tools, search: !!document.querySelector('.pc-header-tools-search'), reset: !!document.querySelector('.pc-header-tools-reset') };
});
check('picker lists ribbon and Manage groups', ['Home', 'Create', 'Modify', 'Arrange', 'View', 'Manage'].every((g) => catalog.groups.includes(g)), catalog.groups.join(','));
check('picker includes tools from several tabs', ['mirror', 'align', 'import', 'slice', 'settings', 'shape:Box'].every((k) => catalog.tools.includes(k)), catalog.tools.slice(0, 12).join(','));
check('picker has filter and reset', catalog.search && catalog.reset);
await light.screenshot({ path: 'docs/shots/header-tools-picker/settings-light.png' });

await light.locator('.pc-header-tools-search').fill('mirror');
await light.waitForTimeout(100);
const filtered = await light.evaluate(() => [...document.querySelectorAll('.pc-header-tools-row')].map((r) => r.dataset.pcTool));
check('filter narrows the tool list', filtered.length >= 1 && filtered.every((k) => /mirror/i.test(k) || k === 'mirror'), filtered.join(','));
await light.locator('.pc-header-tools-search').fill('');
await light.locator('.pc-header-tools-row[data-pc-tool="command-search"]').click();
await light.locator('.pc-header-tools-row[data-pc-tool="import"]').click();
await light.waitForTimeout(200);
const pinned = await headerKeys(light);
check('pinning updates the header live', pinned.includes('command-search') && pinned.includes('import'), pinned.join(','));
const style = await headerStyle(light);
check('pinned tools keep 20px icons, labels, and equal gaps', style.icons.every((n) => n === 20) && style.labels.every((t) => t.length > 0) && style.gaps.every((g) => g === style.gaps[0] && g >= 4), JSON.stringify(style));
const chrome = await light.evaluate(() => {
  const title = document.querySelector('.toolbar-title-row').getBoundingClientRect();
  const tabs = document.querySelector('.pc-ribbon-tabs').getBoundingClientRect();
  const tray = document.querySelector('.toolbar-mode-content');
  const trayBox = tray.getBoundingClientRect();
  const tool = document.querySelector('.toolbar-mode-content [data-pc-on="1"]');
  const classic = getComputedStyle(tool);
  const tab = document.querySelector('.pc-ribbon-tab[aria-selected="true"]');
  const pressed = getComputedStyle(tab);
  const canvas = document.querySelector('canvas').getBoundingClientRect();
  const foot = document.querySelector('footer').getBoundingClientRect();
  return {
    title: Math.round(title.height),
    tabs: Math.round(tabs.height),
    tray: Math.round(trayBox.height),
    toolH: Math.round(tool.getBoundingClientRect().height),
    classicShadow: classic.boxShadow,
    classicBg: classic.backgroundColor,
    pressedShadow: pressed.boxShadow,
    canvasGap: Math.round(foot.top - canvas.bottom),
    canvasTop: Math.round(canvas.top),
    trayBottom: Math.round(trayBox.bottom)
  };
});
check('Option C header, tabs, and tray are thicker', chrome.title >= 64 && chrome.title <= 66 && chrome.tabs >= 42 && chrome.tabs <= 44 && chrome.tray >= 100 && chrome.toolH >= 40, JSON.stringify(chrome));
check('Classic tools are raised and the active tab is recessed', /rgba?\(/.test(chrome.classicShadow) && chrome.classicShadow !== 'none' && chrome.pressedShadow.includes('inset'), JSON.stringify({ classic: chrome.classicShadow, pressed: chrome.pressedShadow }));
check('canvas starts below the carved tray and meets the footer', chrome.canvasTop >= chrome.trayBottom - 1 && Math.abs(chrome.canvasGap) <= 2, JSON.stringify(chrome));
const rows = await light.evaluate(() => {
  const measure = (nodes) => nodes.filter((el) => el.getBoundingClientRect().height > 0).map((el) => {
    const r = el.getBoundingClientRect();
    return { h: Math.round(r.height), top: Math.round(r.top) };
  });
  const same = (items) => items.length > 1 && items.every((item) => Math.abs(item.h - items[0].h) <= 1 && Math.abs(item.top - items[0].top) <= 2);
  const header = measure([...document.querySelectorAll('.toolbar-title-row button, .toolbar-project-name')]);
  const tabs = measure([...document.querySelectorAll('.pc-ribbon-tabs button')]);
  const tray = measure([...document.querySelectorAll('.toolbar-mode-content button')].filter((b) => b.dataset.pcOn !== '0' && b.dataset.pcOverflow !== '1' && !b.hidden));
  const rail = measure([...document.querySelectorAll('.camera-controls button')]);
  const railOk = rail.length > 1 && rail.every((item) => Math.abs(item.h - rail[0].h) <= 1);
  return { header, tabs, tray, rail, headerOk: same(header), tabsOk: same(tabs), trayOk: same(tray), railOk };
});
check('header controls share one height and top', rows.headerOk, JSON.stringify(rows.header));
check('tab row buttons share one height and top', rows.tabsOk, JSON.stringify(rows.tabs));
check('ribbon tray buttons share one height and top', rows.trayOk, JSON.stringify(rows.tray));
check('left toolbar buttons share one height', rows.railOk, JSON.stringify(rows.rail));
const polish = await light.evaluate(() => {
  const rgb = (value) => {
    const m = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const warm = (value) => {
    const p = rgb(value);
    if (!p) return false;
    const [r, g, b] = p;
    return r > g + 8 && g + 4 >= b && r - b >= 16 && r < 210 && b < 170;
  };
  const cool = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return { selector, missing: true };
    const color = getComputedStyle(el).color;
    return { selector, color, warm: warm(color) };
  };
  const wrappers = [...document.querySelectorAll('button span, button .toolbar-short-label, .dashboard-action-icon')].filter((el) => !el.closest('.workspace-modal')).map((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, shadow: cs.boxShadow, border: cs.borderTopWidth };
  });
  const rail = document.querySelector('.camera-controls');
  const railButtons = [...rail.querySelectorAll('button')].map((b) => {
    const cs = getComputedStyle(b);
    const box = b.getBoundingClientRect();
    return {
      w: Math.round(box.width),
      h: Math.round(box.height),
      border: cs.borderTopWidth,
      shadow: cs.boxShadow,
      bg: cs.backgroundImage === 'none' ? cs.backgroundColor : cs.backgroundImage
    };
  });
  return {
    colors: [
      cool('.toolbar-brand-tagline'),
      cool('.grid-settings'),
      cool('.snap-row'),
      cool('footer a')
    ],
    wrappersClear: wrappers.every((w) => (w.bg === 'rgba(0, 0, 0, 0)' || w.bg === 'transparent') && w.shadow === 'none' && w.border === '0px'),
    railBg: getComputedStyle(rail).backgroundColor,
    railSquare: railButtons.every((b) => b.w === b.h && b.w >= 28 && b.border === '0px' && b.shadow !== 'none')
  };
});
check('editor chrome text stays cool slate', polish.colors.every((c) => !c.missing && !c.warm), JSON.stringify(polish.colors));
check('button icon and label wrappers stay transparent', polish.wrappersClear);
check('left toolbar uses the cool rail and square neumorphic buttons', polish.railBg === 'rgb(232, 236, 244)' && polish.railSquare, JSON.stringify({ bg: polish.railBg, square: polish.railSquare }));
await closeSettings(light);
await light.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
await light.waitForTimeout(150);
await light.locator('[data-pc-history="command-search"]').click();
await light.waitForTimeout(250);
const searchOpen = await light.evaluate(() => !!document.querySelector('[role="dialog"] input, .command-search, input[placeholder*="Search"], input[aria-label*="Search"]'));
check('header Search runs while Create is showing', searchOpen);
await light.keyboard.press('Escape');
await light.mouse.move(700, 500);
await light.waitForTimeout(1200);
await light.evaluate(() => document.querySelectorAll('.pc-activity-label').forEach((el) => { el.textContent = ''; }));
await light.screenshot({ path: 'docs/shots/header-tools-picker/desktop-light.png' });

await light.reload({ waitUntil: 'domcontentloaded' });
await light.waitForSelector('.pc-header-history-btn', { timeout: 15000 });
await light.waitForTimeout(400);
const afterReload = await headerKeys(light);
check('pinned tools survive a reload', afterReload.includes('command-search') && afterReload.includes('import'), afterReload.join(','));
await openPicker(light);
await light.locator('.pc-header-tools-reset').click();
await light.waitForTimeout(200);
check('reset restores the default header', (await headerKeys(light)).join(',') === 'delete,add-shape,undo,redo', (await headerKeys(light)).join(','));
check('desktop page errors', light._errors.length === 0, light._errors.join(' | '));

const ipad = await editor({ width: 1024, height: 768 }, 'light');
await openPicker(ipad);
for (const key of ['mirror', 'align', 'import', 'export', 'slice', 'note', 'duplicate', 'group']) {
  await ipad.locator('.pc-header-tools-search').fill(key);
  await ipad.waitForTimeout(50);
  const row = ipad.locator('.pc-header-tools-row[data-pc-tool="' + key + '"]');
  if (await row.count()) await row.click();
}
await closeSettings(ipad);
await ipad.waitForTimeout(250);
const ipadFit = await headerStyle(ipad);
const ipadMore = await ipad.evaluate(() => {
  const more = document.querySelector('.pc-header-more');
  return { more: !!(more && !more.hidden), actionsRight: Math.round(document.querySelector('.toolbar-title-row-actions').getBoundingClientRect().right) };
});
check('iPad header stays on one row and clear of the name and Drive', ipadFit.oneRow && ipadFit.clearOfName && (ipadFit.clearOfActions || ipadMore.more), JSON.stringify({ ipadFit, ipadMore }));
check('iPad header actions stay on screen', ipadMore.actionsRight <= 1024, String(ipadMore.actionsRight));
await ipad.evaluate(() => {
  const d = document.querySelector('.pc-header-drive');
  if (d && d.textContent.trim() === 'Sign in') d.textContent = 'Drive';
  document.querySelectorAll('.pc-activity-label').forEach((el) => { el.textContent = ''; });
});
await ipad.screenshot({ path: 'docs/shots/header-tools-picker/ipad-light.png' });
check('iPad page errors', ipad._errors.length === 0, ipad._errors.join(' | '));

const dark = await editor({ width: 1440, height: 900 }, 'dark');
await openPicker(dark);
await dark.locator('.pc-header-tools-row[data-pc-tool="duplicate"]').click();
await dark.waitForTimeout(150);
await dark.screenshot({ path: 'docs/shots/header-tools-picker/desktop-dark.png' });
check('dark picker pins a tool', (await headerKeys(dark)).includes('duplicate'));
check('dark page errors', dark._errors.length === 0, dark._errors.join(' | '));

const version = await light.evaluate(async () => fetch('/version.json', { cache: 'no-store' }).then((r) => r.json()));
check('version.json is 1.0.15', version.version === '1.0.15' && version.build === '202612261800-v1015', JSON.stringify(version));

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
