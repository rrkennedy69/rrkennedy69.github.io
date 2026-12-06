/** Home header icons, and grid versus list thumbnails. Desktop Chromium and iPad size. */
import { createRequire } from 'module';
import { mkdir } from 'fs/promises';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
await mkdir('docs/shots/home-icons', { recursive: true });

async function open(viewport, theme, scale) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', deviceScaleFactor: scale || 1 });
  await ctx.addInitScript(({ theme, png }) => {
    localStorage.clear();
    localStorage.setItem('layerling.theme', theme);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.setItem('layerling.projects', JSON.stringify([
      { id: 'p1', name: 'Bracket', createdAt: 1, updatedAt: Date.now(), revision: 1, shapes: 4, accent: 'cyan', thumbnailUrl: png },
      { id: 'p2', name: 'Empty', createdAt: 1, updatedAt: Date.now() - 1000, revision: 1, shapes: 0, accent: 'gold' }
    ]));
  }, { theme, png: PNG });
  const page = await ctx.newPage();
  page._ctx = ctx;
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('.project-card', { timeout: 20000 });
  await page.waitForSelector('.dashboard-topbar .pc-check-updates', { timeout: 8000 });
  return page;
}

async function shot(page, name) {
  await page.screenshot({ path: 'docs/shots/home-icons/' + name + '.png' });
}

async function iconCrop(page, name) {
  const clip = await page.evaluate(() => {
    const drive = document.querySelector('.dashboard-topbar [data-role=drive]');
    const updates = document.querySelector('.dashboard-topbar .pc-check-updates');
    const a = drive.getBoundingClientRect();
    const b = updates.getBoundingClientRect();
    const pad = 10;
    return {
      x: Math.max(0, a.x - pad),
      y: Math.max(0, a.y - pad),
      width: b.x + b.width - a.x + pad * 2,
      height: Math.max(a.height, b.height) + pad * 2
    };
  });
  await page.screenshot({ path: 'docs/shots/home-icons/' + name + '.png', clip });
}

const desk = { width: 1280, height: 800 };
const ipad = { width: 1024, height: 768 };
const page = await open(desk, 'dark');
const header = await page.evaluate(() => {
  const updates = document.querySelector('.dashboard-topbar .pc-check-updates');
  const drive = document.querySelector('.dashboard-topbar [data-role=drive]');
  const floatBtn = document.querySelector('.pc-build-bar .pc-check-updates, .pc-build-bar button');
  const order = [...document.querySelector('.dashboard-topbar-actions').children].map((n) => n.className);
  const svg = updates && updates.querySelector('svg');
  const paint = svg ? [...svg.querySelectorAll('path')].map((p) => (p.getAttribute('fill') || '') + ' ' + (p.getAttribute('stroke') || '')) : [];
  const driveSvg = drive && drive.querySelector('svg');
  const updatesBox = updates.getBoundingClientRect();
  const driveBox = drive.getBoundingClientRect();
  const style = updates && getComputedStyle(updates);
  const driveStyle = drive && getComputedStyle(drive);
  return {
    updates: !!(updates && updates.getAttribute('aria-label') === 'Check for updates' && svg),
    beside: !!(updates && drive && updates.previousElementSibling === drive),
    noFloat: !floatBtn,
    cloud: !!(drive && drive.querySelector('.pc-drive-ico')),
    label: drive && drive.getAttribute('aria-label'),
    currentColor: paint.length > 0 && paint.every((v) => v.indexOf('currentColor') !== -1),
    paint,
    filter: style && style.filter,
    color: style && style.color,
    driveColor: driveStyle && driveStyle.color,
    sameFrame: !!(style && driveStyle && style.borderRadius === driveStyle.borderRadius && style.backgroundColor === driveStyle.backgroundColor),
    iconSize: driveSvg && svg ? [svg.getBoundingClientRect().width, driveSvg.getBoundingClientRect().width] : [],
    buttonSize: [updatesBox.width, driveBox.width]
  };
});
check('updates button is in the header beside Drive', header.updates && header.beside, JSON.stringify(header));
check('updates icon is an SVG painted with currentColor', header.currentColor && header.filter === 'none' && header.color === header.driveColor, JSON.stringify(header));
check('the two icon buttons share a frame and the same icon size', header.sameFrame && Math.abs(header.iconSize[0] - header.iconSize[1]) < 0.5 && header.iconSize[0] >= 22, JSON.stringify(header));
check('the floating update button is gone', header.noFloat);
check('Drive uses the cloud icon and Sign in is still available', header.cloud && /Sign in/.test(header.label || ''), JSON.stringify(header));

await page.locator('[aria-label="Grid view"]').click();
await page.waitForSelector('.project-grid .project-thumbnail-image');
const grid = await page.evaluate(() => {
  const img = document.querySelector('.project-grid .project-thumbnail-image');
  const box = img.getBoundingClientRect();
  const empty = document.querySelector('.project-grid .preview-empty-mark');
  return { w: box.width, h: box.height, src: img.getAttribute('src') || '', emptyHidden: empty ? getComputedStyle(empty).fontSize === '0px' : false };
});
check('grid cards show thumbnail previews', grid.w > 80 && grid.h > 40 && /^(blob:|data:image)/.test(grid.src), JSON.stringify(grid));
await shot(page, 'home-dark-grid-desktop');

await page.locator('[aria-label="List view"]').click();
await page.waitForSelector('.project-list .project-preview');
const list = await page.evaluate(() => {
  const preview = document.querySelector('.project-list .project-card .project-preview');
  return preview.getBoundingClientRect().height;
});
check('list thumbnails are at least 56px tall', list >= 56, String(list));
await shot(page, 'home-dark-list-desktop');

const zoomDark = await open(desk, 'dark', 3);
await iconCrop(zoomDark, 'header-icons-dark');
const light = await open(desk, 'light');
const zoomLight = await open(desk, 'light', 3);
await iconCrop(zoomLight, 'header-icons-light');
await light.locator('[aria-label="Grid view"]').click();
await shot(light, 'home-light-grid-desktop');
await light.locator('[aria-label="List view"]').click();
await shot(light, 'home-light-list-desktop');

const pad = await open(ipad, 'dark');
await pad.locator('[aria-label="Grid view"]').click();
await shot(pad, 'home-dark-grid-ipad');
await pad.locator('[aria-label="List view"]').click();
await shot(pad, 'home-dark-list-ipad');
const padLight = await open(ipad, 'light');
await padLight.locator('[aria-label="Grid view"]').click();
await shot(padLight, 'home-light-grid-ipad');
await padLight.locator('[aria-label="List view"]').click();
await shot(padLight, 'home-light-list-ipad');

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('home header icon checks passed');
