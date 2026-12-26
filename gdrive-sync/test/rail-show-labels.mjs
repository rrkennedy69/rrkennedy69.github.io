/** Left rail Show Labels expands into equal neumorphic rows, version 1.0.16. */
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
  await ctx.addInitScript((mode) => {
    localStorage.setItem('layerling.theme', mode);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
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
  await page.waitForSelector('[data-testid="rail-handle"]', { timeout: 20000 });
  await page.waitForTimeout(300);
  return page;
}

async function railState(page) {
  return page.evaluate(() => {
    const rail = document.querySelector('.camera-controls');
    const railBox = rail.getBoundingClientRect();
    const footer = document.querySelector('footer');
    const footTop = footer ? footer.getBoundingClientRect().top : innerHeight;
    const buttons = [...rail.querySelectorAll(':scope > button, :scope > div > button')].map((btn) => {
      const box = btn.getBoundingClientRect();
      const after = getComputedStyle(btn, '::after');
      return {
        label: btn.getAttribute('aria-label') || '',
        w: Math.round(box.width),
        h: Math.round(box.height),
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        after: after.content,
        color: getComputedStyle(btn).color
      };
    });
    const overlap = buttons.some((a, i) => buttons.slice(i + 1).some((b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1));
    const inside = buttons.every((b) => b.left >= railBox.left - 1 && b.right <= railBox.right + 1 && b.top >= railBox.top - 1 && b.bottom <= railBox.bottom + 1);
    const onScreen = buttons.every((b) => b.left >= 0 && b.right <= innerWidth && b.bottom <= footTop + 1);
    return {
      expanded: rail.classList.contains('expanded'),
      railW: Math.round(railBox.width),
      buttons,
      overlap,
      inside,
      onScreen,
      sameSize: buttons.length > 1 && buttons.every((b) => Math.abs(b.w - buttons[0].w) <= 1 && Math.abs(b.h - buttons[0].h) <= 1)
    };
  });
}

async function audit(viewport, theme) {
  const page = await editor(viewport, theme);
  const tag = theme + '-' + viewport.width;
  const collapsed = await railState(page);
  check(tag + ' starts compact', !collapsed.expanded && collapsed.railW <= 46, JSON.stringify({ railW: collapsed.railW, expanded: collapsed.expanded }));
  check(tag + ' compact buttons are equal squares', collapsed.sameSize && collapsed.buttons.every((b) => b.w === b.h && b.w >= 28 && b.w <= 32), JSON.stringify(collapsed.buttons.map((b) => b.w + 'x' + b.h)));
  check(tag + ' compact rail hides label text', collapsed.buttons.every((b) => !b.after || b.after === 'none' || b.after === 'normal'), collapsed.buttons.map((b) => b.after).join(','));

  await page.locator('[data-testid="rail-handle"]').click();
  await page.waitForTimeout(200);
  const open = await railState(page);
  const labels = open.buttons.map((b) => b.label);
  check(tag + ' Show Labels expands the rail', open.expanded && open.railW > collapsed.railW + 80, JSON.stringify({ railW: open.railW }));
  check(tag + ' expanded rows share one size', open.sameSize && open.buttons.every((b) => b.h >= 28 && b.w > b.h), JSON.stringify(open.buttons.map((b) => b.label + ':' + b.w + 'x' + b.h)));
  check(tag + ' expanded labels are visible', ['Home', 'Zoom in', 'Rulers', 'Section view'].every((name) => open.buttons.some((b) => b.label === name && b.after.includes(name))), labels.join(', '));
  check(tag + ' expanded rows stay inside the rail', open.inside && !open.overlap && open.onScreen, JSON.stringify({ inside: open.inside, overlap: open.overlap, onScreen: open.onScreen }));
  check(tag + ' expanded labels use cool slate', open.buttons.every((b) => b.color === (theme === 'dark' ? 'rgb(231, 237, 246)' : 'rgb(42, 49, 64)')), open.buttons[0] && open.buttons[0].color);

  if (theme === 'light' && viewport.width === 1440) {
    await page.screenshot({ path: '/opt/cursor/artifacts/left-rail-show-labels.png' });
  }

  await page.locator('[data-testid="rail-handle"]').click();
  await page.waitForTimeout(200);
  const closed = await railState(page);
  check(tag + ' Compact rail restores square buttons', !closed.expanded && closed.railW <= 46 && closed.sameSize && closed.buttons.every((b) => b.w === b.h), JSON.stringify({ railW: closed.railW, size: closed.buttons[0] }));
  check(tag + ' page errors', page._errors.length === 0, page._errors.join(' | '));
  await page.context().close();
}

await audit({ width: 1440, height: 900 }, 'light');
await audit({ width: 1024, height: 768 }, 'light');
await audit({ width: 1440, height: 900 }, 'dark');
await audit({ width: 1024, height: 768 }, 'dark');

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
