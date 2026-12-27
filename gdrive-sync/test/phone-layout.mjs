/** Phones keep the phone layout, nothing in the header is cut off, and no page errors appear. */
import { createRequire } from 'module';
const require = createRequire('/tmp/pw/package.json');
const { chromium, devices } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

for (const name of ['iPhone SE', 'iPhone 13', 'iPhone 13 landscape']) {
  const { defaultBrowserType, ...device } = devices[name];
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('.pc-build-label', { timeout: 20000 });
  await page.waitForTimeout(1500);
  const home = await page.evaluate(() => {
    const hint = document.querySelector('.install-app-hint');
    const text = document.querySelector('.install-app-hint-text');
    const menu = document.querySelector('.pc-quick-menu');
    return {
      phone: document.documentElement.classList.contains('printcad-phone'),
      hintShare: hint ? text.offsetWidth / hint.offsetWidth : 1,
      menuVisibility: menu ? getComputedStyle(menu).visibility : 'hidden'
    };
  });
  check(name + ' keeps the phone class', home.phone);
  check(name + ' install hint text has room', home.hintShare > 0.5, home.hintShare.toFixed(2));
  check(name + ' closed Quick Menu is not focusable', home.menuVisibility === 'hidden', home.menuVisibility);

  await page.locator('button', { hasText: 'Create new 3D design' }).click();
  await page.waitForSelector('.pc-ribbon-tab', { timeout: 20000 });
  await page.waitForTimeout(3000);
  const editor = await page.evaluate(() => {
    const cut = [];
    document.querySelectorAll('.toolbar-title-row button, .toolbar-project-name, .pc-ribbon-chevron').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1) cut.push((el.getAttribute('aria-label') || el.textContent.trim() || el.className) + ' ' + Math.round(r.left) + '-' + Math.round(r.right));
    });
    const bar = document.querySelector('.camera-controls').getBoundingClientRect();
    return { cut, bar: Math.round(bar.width), width: innerWidth };
  });
  check(name + ' header fits the screen', editor.cut.length === 0, editor.cut.join(', '));
  check(name + ' view controls span the screen', editor.bar === editor.width, editor.bar + '/' + editor.width);
  check(name + ' has no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
await browser.close();
