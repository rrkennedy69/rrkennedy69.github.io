/** iPad trackpad pinch routing, and touch pinch while Apple Pencil mode is on. */
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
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

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});

async function editor(pencil) {
  const ctx = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    serviceWorkers: 'block',
    hasTouch: true
  });
  await ctx.addInitScript((pencilOn) => {
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.setItem('printcad.pencilMode.v1', pencilOn ? '1' : '0');
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
  }, pencil);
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
  await page.waitForTimeout(400);
  return page;
}

async function addBox(page) {
  await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
  await page.locator('[data-pc-key="shape:Box"]').click();
  const canvas = page.locator('.three-workplane-host canvas');
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(350);
}

async function shot(page, name) {
  const path = '/tmp/ipad-' + name + '.png';
  await page.locator('.three-workplane-host canvas').screenshot({ path });
  return spanOf(path);
}

async function canvasCenter(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('.three-workplane-host canvas');
    const r = canvas.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

async function freshBox(name) {
  const page = await editor(false);
  await addBox(page);
  const before = await shot(page, name + '-before');
  return { page, before };
}

async function expectZoom(name, fn, keep) {
  const { page, before } = await freshBox(name);
  await page.evaluate(fn);
  await page.waitForTimeout(240);
  const after = await shot(page, name + '-after');
  check(name, after > before + 6, before + ' -> ' + after);
  if (!keep) await page.context().close();
  return page;
}

await expectZoom('canvas ctrl-wheel zooms', () => {
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -280,
    clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
  }));
});

await expectZoom('window ctrl-wheel with canvas coordinates zooms', () => {
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  window.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -280,
    clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
  }));
});

await expectZoom('window ctrl-wheel at 0,0 still zooms the view', () => {
  window.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -280, clientX: 0, clientY: 0
  }));
});

const page = await expectZoom('document ctrl-wheel with no coordinates zooms', () => {
  document.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -280
  }));
}, true);

const windowWheelError = await page.evaluate(() => {
  try {
    window.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, ctrlKey: true, deltaY: -40, clientX: 20, clientY: 200
    }));
    return null;
  } catch (err) {
    return String(err);
  }
});
check('window-targeted ctrl-wheel does not throw', windowWheelError === null, windowWheelError || '');

await expectZoom('gesture on window with coordinates zooms', () => {
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1; startEv.clientX = x; startEv.clientY = y;
  window.dispatchEvent(startEv);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.4; change.clientX = x; change.clientY = y;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});

await expectZoom('gesture with missing coordinates zooms', () => {
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1;
  window.dispatchEvent(startEv);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.35;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});

await expectZoom('gesture with clientX 0 zooms', () => {
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1; startEv.clientX = 0; startEv.clientY = 0;
  window.dispatchEvent(startEv);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.35; change.clientX = 0; change.clientY = 0;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});

const both = await freshBox('both');
await both.page.evaluate(() => {
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1; startEv.clientX = x; startEv.clientY = y;
  window.dispatchEvent(startEv);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.35; change.clientX = x; change.clientY = y;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});
await both.page.waitForTimeout(240);
const gestureOnly = await shot(both.page, 'gesture-only');
const gestureDelta = gestureOnly - both.before;

const both2 = await freshBox('both2');
await both2.page.evaluate(() => {
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1; startEv.clientX = x; startEv.clientY = y;
  window.dispatchEvent(startEv);
  canvas.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -280, clientX: x, clientY: y
  }));
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.35; change.clientX = x; change.clientY = y;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});
await both2.page.waitForTimeout(240);
const afterBoth = await shot(both2.page, 'both');
const bothDelta = afterBoth - both2.before;
check('gesture plus ctrl-wheel does not apply two full zooms', bothDelta > 4 && bothDelta < gestureDelta * 1.6, `gesture ${gestureDelta}px, both ${bothDelta}px`);
await both.page.context().close();
await both2.page.context().close();

const bare = await freshBox('bare');
await bare.page.evaluate(() => {
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1;
  window.dispatchEvent(startEv);
  const canvas = document.querySelector('.three-workplane-host canvas');
  const r = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -280,
    clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
  }));
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});
await bare.page.waitForTimeout(240);
const afterBare = await shot(bare.page, 'bare-after');
check('ctrl-wheel still zooms if gesturestart never changes scale', afterBare > bare.before + 6, bare.before + ' -> ' + afterBare);
await bare.page.context().close();

await page.evaluate(() => window.PrintCADSketch.open());
await page.waitForSelector('.pcsk-c', { timeout: 8000 });
const sketchBefore = await page.evaluate(() => window.PrintCADSketch._state().view.s);
await page.waitForTimeout(320);
await page.evaluate(() => {
  window.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, ctrlKey: true, deltaY: -240, clientX: 0, clientY: 0
  }));
});
await page.waitForTimeout(80);
const sketchWheel = await page.evaluate(() => window.PrintCADSketch._state().view.s);
check('sketch window ctrl-wheel at 0,0 zooms', sketchWheel > sketchBefore * 1.02, sketchBefore + ' -> ' + sketchWheel);
await page.waitForTimeout(320);
await page.evaluate(() => {
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1;
  window.dispatchEvent(startEv);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.3;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
});
await page.waitForTimeout(80);
const sketchGesture = await page.evaluate(() => window.PrintCADSketch._state().view.s);
check('sketch gesture with missing coordinates zooms', sketchGesture > sketchWheel * 1.02, sketchWheel + ' -> ' + sketchGesture);
await page.evaluate(() => window.PrintCADSketch.close());
check('3D page errors', page._errors.length === 0, page._errors.join(' | '));

const pencil = await editor(true);
await addBox(pencil);
const pencilBefore = await shot(pencil, 'pencil-before');
const center = await canvasCenter(pencil);

const session = await pencil.context().newCDPSession(pencil);
async function touchPinch(spreadFrom, spreadTo) {
  const x = center.x, y = center.y;
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: x - spreadFrom, y, id: 1 }, { x: x + spreadFrom, y, id: 2 }]
  });
  for (let i = 1; i <= 8; i++) {
    const spread = spreadFrom + (spreadTo - spreadFrom) * (i / 8);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x - spread, y, id: 1 }, { x: x + spread, y, id: 2 }]
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const pinchDone = await Promise.race([
  touchPinch(30, 94).then(() => true),
  new Promise((_, reject) => setTimeout(() => reject(new Error('pencil pinch timed out')), 5000))
]);
await pencil.waitForTimeout(280);
const pencilAfter = await shot(pencil, 'pencil-after');
check('pencil mode touch pinch finishes without freezing', pinchDone === true);
check('pencil mode touch pinch zooms in', pencilAfter > pencilBefore + 6, pencilBefore + ' -> ' + pencilAfter);
await touchPinch(94, 28);
await pencil.waitForTimeout(280);
const pencilBack = await shot(pencil, 'pencil-back');
check('pencil mode touch pinch zooms out', pencilBack < pencilAfter - 6, pencilAfter + ' -> ' + pencilBack);
await pencil.waitForTimeout(320);
await pencil.evaluate(({ x, y }) => {
  const startEv = new Event('gesturestart', { bubbles: true, cancelable: true });
  startEv.scale = 1; startEv.clientX = x; startEv.clientY = y;
  window.dispatchEvent(startEv);
  const change = new Event('gesturechange', { bubbles: true, cancelable: true });
  change.scale = 1.25; change.clientX = x; change.clientY = y;
  window.dispatchEvent(change);
  window.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
}, center);
await pencil.waitForTimeout(220);
const pencilGesture = await shot(pencil, 'pencil-gesture');
check('pencil mode still zooms from a Safari gesture', pencilGesture !== pencilBack, pencilBack + ' -> ' + pencilGesture);

const alive = await Promise.race([
  pencil.evaluate(() => document.querySelector('.three-workplane-host canvas') !== null),
  new Promise((_, reject) => setTimeout(() => reject(new Error('viewport frozen')), 3000))
]);
check('viewport stays responsive after pencil-mode pinch', alive === true);

const orbitBefore = await shot(pencil, 'orbit-before');
await pencil.mouse.move(center.x, center.y);
await pencil.mouse.down();
await pencil.mouse.move(center.x + 80, center.y + 30, { steps: 6 });
await pencil.mouse.up();
await pencil.waitForTimeout(250);
const orbitAfter = await shot(pencil, 'orbit-after');
check('orbit still changes the view after pencil-mode pinch', Math.abs(orbitAfter - orbitBefore) > 4, orbitBefore + ' -> ' + orbitAfter);

await pencil.locator('[data-pc-history="undo"]').click();
await pencil.waitForTimeout(200);
if (await pencil.evaluate(() => window.__pcScene.shapes.length) > 0) {
  await pencil.locator('[data-pc-history="undo"]').click();
  await pencil.waitForTimeout(200);
}
const shapesAfterUndo = await pencil.evaluate(() => window.__pcScene.shapes.length);
check('header Undo still works after pencil-mode pinch', shapesAfterUndo === 0, String(shapesAfterUndo));
check('pencil page errors', pencil._errors.length === 0, pencil._errors.join(' | '));

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
