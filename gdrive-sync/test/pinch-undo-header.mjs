/** Trackpad pinch zoom, and labeled Undo/Redo in the header. */
import { createRequire } from 'module';
import { mkdir } from 'fs/promises';
import { execFileSync } from 'child_process';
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
await mkdir('docs/shots/pinch-undo-header', { recursive: true });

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
  await page.waitForSelector('.three-workplane-host canvas', { timeout: 20000 });
  await page.waitForSelector('.pc-header-history-btn', { timeout: 10000 });
  await page.waitForTimeout(500);
  return page;
}

async function addBox(page) {
  await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
  await page.locator('[data-pc-key="shape:Box"]').click();
  const canvas = page.locator('.three-workplane-host canvas');
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);
}

function spanOf(path) {
  const out = execFileSync('python3', ['-c', `
from PIL import Image
im = Image.open(${JSON.stringify(path)}).convert('RGB')
w, h = im.size
pix = im.load()
xs = []
for y in range(h):
    for x in range(w):
        r, g, b = pix[x, y]
        if abs(r - 52) < 28 and abs(g - 146) < 28 and abs(b - 182) < 28:
            xs.append(x)
print(0 if not xs else max(xs) - min(xs))
`], { encoding: 'utf8' }).trim();
  return Number(out);
}

async function canvasShot(page, path) {
  await page.locator('.three-workplane-host canvas').screenshot({ path });
  return spanOf(path);
}

async function header(page) {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll('[data-pc-history="undo"], [data-pc-history="redo"]')].map((b) => ({
      label: (b.textContent || '').trim(),
      disabled: b.disabled,
      title: b.title,
      icon: Math.round((b.querySelector('svg') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width)
    }));
    const redo = document.querySelector('[data-pc-history="redo"]').getBoundingClientRect();
    const drive = document.querySelector('.pc-header-drive').getBoundingClientRect();
    const name = document.querySelector('.toolbar-project-name').getBoundingClientRect();
    const undo = document.querySelector('[data-pc-history="undo"]').getBoundingClientRect();
    const canvas = document.querySelector('canvas');
    const host = document.querySelector('.three-workplane-host');
    const foot = document.querySelector('footer');
    const gap = foot.getBoundingClientRect().top - canvas.getBoundingClientRect().bottom;
    return {
      buttons,
      besideName: undo.left >= name.right - 2,
      driveGap: Math.round(drive.left - redo.right),
      canvas: Math.abs(gap) <= 2 && Math.abs(host.clientHeight - canvas.clientHeight) <= 2
    };
  });
}

async function pinch(page, kind, amount) {
  return page.evaluate(({ kind, amount }) => {
    const canvas = document.querySelector('.three-workplane-host canvas');
    const r = canvas.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (kind === 'wheel') {
      const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: amount, clientX: x, clientY: y });
      canvas.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented };
    }
    const fire = (type, scale) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      ev.scale = scale; ev.clientX = x; ev.clientY = y;
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    fire('gesturestart', 1);
    const prevented = fire('gesturechange', amount);
    fire('gestureend', amount);
    return { prevented };
  }, { kind, amount });
}

const page = await editor({ width: 1440, height: 900 }, 'light');
await addBox(page);
const before = await canvasShot(page, '/tmp/pinch-before.png');
const wheelIn = await pinch(page, 'wheel', -360);
await page.waitForTimeout(250);
const afterWheelIn = await canvasShot(page, '/tmp/pinch-wheel-in.png');
const wheelOut = await pinch(page, 'wheel', 360);
await page.waitForTimeout(250);
const afterWheelOut = await canvasShot(page, '/tmp/pinch-wheel-out.png');
check('ctrl-wheel pinch in enlarges the box', afterWheelIn > before + 8, `${before} -> ${afterWheelIn}`);
check('ctrl-wheel pinch out shrinks the box', afterWheelOut < afterWheelIn - 8, `${afterWheelIn} -> ${afterWheelOut}`);

const gestureBefore = afterWheelOut;
const gesture = await pinch(page, 'gesture', 1.35);
await page.waitForTimeout(250);
const afterGestureIn = await canvasShot(page, '/tmp/pinch-gesture-in.png');
await pinch(page, 'gesture', 0.75);
await page.waitForTimeout(250);
const afterGestureOut = await canvasShot(page, '/tmp/pinch-gesture-out.png');
check('gesture pinch is prevented from zooming the page', gesture.prevented === true);
check('gesture pinch out enlarges the box', afterGestureIn > gestureBefore + 8, `${gestureBefore} -> ${afterGestureIn}`);
check('gesture pinch in shrinks the box', afterGestureOut < afterGestureIn - 8, `${afterGestureIn} -> ${afterGestureOut}`);

const bothBefore = afterGestureOut;
await page.evaluate(() => {
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const start = new Event('gesturestart', { bubbles: true, cancelable: true });
  start.scale = 1; start.clientX = x; start.clientY = y;
  window.dispatchEvent(start);
  canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -360, clientX: x, clientY: y }));
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.35; change.clientX = x; change.clientY = y;
  window.dispatchEvent(change);
  const end = new Event('gestureend', { bubbles: true, cancelable: true });
  end.scale = 1.35; window.dispatchEvent(end);
});
await page.waitForTimeout(250);
const afterBoth = await canvasShot(page, '/tmp/pinch-both.png');
const gestureOnly = afterGestureIn - gestureBefore;
const bothDelta = afterBoth - bothBefore;
check('gesture plus ctrl-wheel does not double the zoom', bothDelta < gestureOnly * 1.45 && bothDelta > 2, `gesture ${gestureOnly}px, both ${bothDelta}px`);

await page.locator('[data-pc-history="undo"]').click();
await page.waitForTimeout(250);
check('header Undo removes the box', await page.evaluate(() => window.__pcScene.shapes.length) === 0);
await page.locator('[data-pc-history="redo"]').click();
await page.waitForTimeout(250);
check('header Redo restores the box', await page.evaluate(() => window.__pcScene.shapes.length) === 1);

const light = await header(page);
check('Undo and Redo show labels and larger icons', light.buttons.every((b) => /Undo|Redo/.test(b.label) && b.icon >= 18), JSON.stringify(light.buttons));
check('header buttons stay clear of Drive', light.besideName && light.driveGap >= 16, JSON.stringify(light));
check('desktop canvas meets the footer', light.canvas);
await page.mouse.move(700, 500);
await page.waitForTimeout(200);
await page.screenshot({ path: 'docs/shots/pinch-undo-header/desktop-light.png' });
check('desktop page errors', page._errors.length === 0, page._errors.join(' | '));

const dark = await editor({ width: 1440, height: 900 }, 'dark');
const darkHead = await header(dark);
check('dark header shows labeled Undo and Redo', darkHead.buttons.every((b) => /Undo|Redo/.test(b.label)) && darkHead.driveGap >= 16, JSON.stringify(darkHead));
check('dark canvas meets the footer', darkHead.canvas);
await dark.mouse.move(700, 500);
await dark.waitForTimeout(150);
await dark.screenshot({ path: 'docs/shots/pinch-undo-header/desktop-dark.png' });
check('dark page errors', dark._errors.length === 0, dark._errors.join(' | '));

const ipad = await editor({ width: 1024, height: 768 }, 'light');
await ipad.evaluate(() => { document.querySelector('.pc-header-drive').textContent = 'Drive'; });
const ipadHead = await header(ipad);
check('iPad header stays clear of Drive', ipadHead.besideName && ipadHead.driveGap >= 12 && ipadHead.buttons.every((b) => /Undo|Redo/.test(b.label)), JSON.stringify(ipadHead));
const nameFit = await ipad.evaluate(() => {
  const input = document.querySelector('[aria-label="Design name"]');
  return { width: Math.round(input.getBoundingClientRect().width), scroll: input.scrollWidth, text: input.value };
});
check('iPad project name is not clipped', nameFit.width + 1 >= nameFit.scroll, JSON.stringify(nameFit));
check('iPad canvas meets the footer', ipadHead.canvas);
await ipad.mouse.move(500, 400);
await ipad.waitForTimeout(150);
await ipad.screenshot({ path: 'docs/shots/pinch-undo-header/ipad-light.png' });
check('iPad page errors', ipad._errors.length === 0, ipad._errors.join(' | '));

await page.evaluate(() => window.PrintCADSketch.open());
await page.waitForSelector('.pcsk-c', { timeout: 8000 });
const sketchBefore = await page.evaluate(() => window.PrintCADSketch._state().view.s);
await page.evaluate(() => {
  const svg = document.querySelector('.pcsk-c');
  const r = svg.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const start = new Event('gesturestart', { bubbles: true, cancelable: true });
  start.scale = 1; start.clientX = x; start.clientY = y;
  window.dispatchEvent(start);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.4; change.clientX = x; change.clientY = y;
  window.dispatchEvent(change);
  const end = new Event('gestureend', { bubbles: true, cancelable: true });
  window.dispatchEvent(end);
});
await page.waitForTimeout(100);
const sketchAfter = await page.evaluate(() => window.PrintCADSketch._state().view.s);
check('sketch gesture pinch zooms the sketch view', sketchAfter > sketchBefore * 1.05, `${sketchBefore} -> ${sketchAfter}`);
await page.evaluate(() => window.PrintCADSketch.close());

console.log(JSON.stringify({ before, afterWheelIn, afterWheelOut, gestureBefore, afterGestureIn, afterGestureOut, bothBefore, afterBoth, sketchBefore, sketchAfter }));
await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
