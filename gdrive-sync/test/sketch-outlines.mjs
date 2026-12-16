/** Sketch references follow each object's top-down outline, including holes and rotation. */
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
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
await mkdir('docs/shots/sketch-outlines', { recursive: true });
await mkdir('/opt/cursor/artifacts', { recursive: true });

async function editor(viewport, extra) {
  const ctx = await browser.newContext(Object.assign({ viewport, serviceWorkers: 'block' }, extra || {}));
  await ctx.addInitScript(() => {
    localStorage.setItem('layerling.theme', 'light');
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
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
  await page.waitForSelector('[data-group="shapes"] button', { timeout: 20000 });
  return page;
}

async function addShape(page, label, fx, fy) {
  await page.keyboard.press('Escape');
  await page.locator('[data-group="shapes"] button').first().click();
  const item = page.locator('.shape-menu-item[aria-label="' + label + '"]');
  await item.waitFor({ state: 'visible', timeout: 8000 });
  await item.click();
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await page.waitForTimeout(500);
}

async function openCard(page, title) {
  const header = page.locator('.property-card-header', { hasText: title }).first();
  if (await header.getAttribute('aria-expanded') !== 'true') await header.click();
}
async function setField(page, label, value) {
  const input = page.locator('.range-property').filter({ has: page.locator('.range-property-name', { hasText: new RegExp('^' + label + '(\\s|$)') }) }).locator('input[type="text"]');
  await input.click();
  await input.fill(String(value));
  await input.press('Enter');
  await page.waitForTimeout(150);
}

const L = [[-36, -28], [42, -34], [50, -16], [-18, -4], [-28, 40], [-42, 30]];

async function build(page) {
  await page.locator('[data-group="shapes"] button').first().click();
  await page.locator('.printcad-sketch-tile').click();
  await page.waitForSelector('.pcsk', { timeout: 10000 });
  await page.evaluate((pts) => {
    window.PrintCADSketch._add(pts);
    window.PrintCADSketch._finish();
  }, L);
  await page.waitForFunction(() => !document.querySelector('.pcsk') && window.__pcScene && window.__pcScene.shapes.length >= 1, { timeout: 20000 });
  await addShape(page, 'Torus', 0.18, 0.22);
  await openCard(page, 'Position');
  await setField(page, 'X', '-62');
  await setField(page, 'Y', '6');
  await addShape(page, 'Box', 0.78, 0.22);
  const keep = page.locator('label', { hasText: 'Keep proportions' }).locator('input[type="checkbox"]');
  if (await keep.count() && await keep.isChecked()) await keep.uncheck();
  await setField(page, 'Length', '56');
  await setField(page, 'Width', '14');
  await setField(page, 'Height', '12');
  await openCard(page, 'Rotation');
  await setField(page, 'About X', '0');
  await setField(page, 'About Y', '0');
  await setField(page, 'About Z', '35');
  await openCard(page, 'Position');
  await setField(page, 'X', '78');
  await setField(page, 'Y', '0');
  await page.waitForTimeout(400);
}

function boundsOf(loops) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  (loops || []).forEach((ring) => ring.forEach((p) => {
    minX = Math.min(minX, p[0]); minZ = Math.min(minZ, p[1]);
    maxX = Math.max(maxX, p[0]); maxZ = Math.max(maxZ, p[1]);
  }));
  return { minX, minZ, maxX, maxZ, w: maxX - minX, d: maxZ - minZ };
}

async function openSketch(page) {
  if (await page.locator('.pcsk').count()) await page.evaluate(() => window.PrintCADSketch.close());
  await page.evaluate(() => window.PrintCADSketch.open());
  await page.waitForSelector('.pcsk', { timeout: 10000 });
  await page.waitForFunction(() => {
    const st = window.PrintCADSketch._state();
    return st && st.refs && st.refs.some((r) => r.loops && r.loops.length);
  }, { timeout: 15000 });
  await page.waitForTimeout(250);
}

async function shotPair(page, prefix) {
  if (await page.locator('.pcsk').count()) await page.evaluate(() => window.PrintCADSketch.close());
  await page.locator('button[aria-label="Top view"]').click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'docs/shots/sketch-outlines/' + prefix + '-top.png' });
  await openSketch(page);
  await page.screenshot({ path: 'docs/shots/sketch-outlines/' + prefix + '-sketch.png' });
  execFileSync('python3', ['-c', `
from PIL import Image
a = Image.open('docs/shots/sketch-outlines/${prefix}-top.png')
b = Image.open('docs/shots/sketch-outlines/${prefix}-sketch.png')
h = max(a.height, b.height)
out = Image.new('RGB', (a.width + b.width + 16, h), (255, 255, 255))
out.paste(a, (0, 0))
out.paste(b, (a.width + 16, 0))
out.save('docs/shots/sketch-outlines/${prefix}-side-by-side.png')
out.save('/opt/cursor/artifacts/sketch-outlines-${prefix}.png')
`]);
}

const page = await editor({ width: 1440, height: 900 });
await build(page);
const scene = await page.evaluate(() => {
  return window.__pcScene.shapes.map((s) => {
    const mesh = window.PrintCADMesh.meshForShape(s);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    mesh.vertices.forEach((p) => {
      minX = Math.min(minX, p[0]); minZ = Math.min(minZ, p[2]);
      maxX = Math.max(maxX, p[0]); maxZ = Math.max(maxZ, p[2]);
    });
    return { id: s.id, kind: s.kind, name: s.name, rotation: s.rotation, rotationX: s.rotationX, rotationY: s.rotationY, rotationZ: s.rotationZ, width: s.width, depth: s.depth, hole: s.hole, tris: mesh.faces.length, minX, minZ, maxX, maxZ };
  });
});
console.log('scene', JSON.stringify(scene, null, 2));
check('three objects', scene.length === 3, String(scene.length));
const box = scene.find((s) => s.kind === 'box');
const torus = scene.find((s) => s.kind === 'torus');
const arm = scene.find((s) => s.kind !== 'box' && s.kind !== 'torus');
check('box was rotated on the plate', box && Math.abs(box.rotation - 35) < 1, JSON.stringify(box && { rotation: box.rotation, rotationX: box.rotationX, rotationZ: box.rotationZ }));
check('box is a long bar', box && Math.max(box.width, box.depth) > 40 && Math.min(box.width, box.depth) < 22, JSON.stringify(box && { width: box.width, depth: box.depth }));

await openSketch(page);
const drawn = await page.evaluate(() => {
  const st = window.PrintCADSketch._state();
  const paths = [...document.querySelectorAll('svg.pcsk-c > g:nth-child(2) path')].map((p) => ({
    dash: p.getAttribute('stroke-dasharray'),
    rule: p.getAttribute('fill-rule'),
    cmds: (p.getAttribute('d').match(/[ML]/g) || []).length
  }));
  return {
    refs: st.refs.map((r) => ({
      fallback: !!r.fallback,
      loops: (r.loops || [r.pts]).map((ring) => ring.length),
      pts: (r.loops || [r.pts]).flat()
    })),
    paths
  };
});
console.log('drawn', JSON.stringify(drawn.refs.map((r) => ({ fallback: r.fallback, loops: r.loops })), null, 2));
check('one outline per visible object', drawn.refs.length === 3, String(drawn.refs.length));
check('outlines are solid even-odd fills', drawn.paths.length === 3 && drawn.paths.every((p) => !p.dash && p.rule === 'evenodd' && p.cmds > 4), JSON.stringify(drawn.paths));

function matchOutline(shape) {
  let best = null, score = Infinity;
  drawn.refs.forEach((r) => {
    const b = boundsOf([r.pts]);
    const dx = Math.abs((b.minX + b.maxX) / 2 - (shape.minX + shape.maxX) / 2);
    const dz = Math.abs((b.minZ + b.maxZ) / 2 - (shape.minZ + shape.maxZ) / 2);
    const dw = Math.abs(b.w - (shape.maxX - shape.minX));
    const dd = Math.abs(b.d - (shape.maxZ - shape.minZ));
    const s = dx + dz + dw + dd;
    if (s < score) { score = s; best = { b, s, loops: r.loops, fallback: r.fallback }; }
  });
  return best;
}
const armHit = matchOutline(arm);
const torusHit = matchOutline(torus);
const boxHit = matchOutline(box);
check('armrest outline sits on the mesh', armHit && armHit.s < 8, JSON.stringify(armHit));
check('armrest outline is not a bounding box', armHit && armHit.loops[0] >= 6, JSON.stringify(armHit && armHit.loops));
check('torus outline sits on the mesh', torusHit && torusHit.s < 8, JSON.stringify(torusHit));
check('torus outline keeps the hole', torusHit && torusHit.loops.length >= 2, JSON.stringify(torusHit && torusHit.loops));
check('rotated bar outline sits on the mesh', boxHit && boxHit.s < 8, JSON.stringify(boxHit));
check('rotated bar is turned in the plate', boxHit && Math.abs(boxHit.b.w - box.width) > 8, JSON.stringify({ outline: boxHit && boxHit.b, width: box && box.width, depth: box && box.depth }));

await shotPair(page, 'desktop');

await page.evaluate(() => window.PrintCADSketch.close());
await page.locator('[data-layerling-tool="toggle-hidden"]').click();
await page.waitForTimeout(300);
const hiddenId = await page.evaluate(() => {
  const hidden = window.__pcScene.shapes.find((s) => s.hidden);
  return hidden ? hidden.id : null;
});
check('a selected object can be hidden', !!hiddenId, hiddenId);
await openSketch(page);
const afterHide = await page.evaluate((id) => {
  const shapes = window.__pcScene.shapes.filter((s) => !s.hidden);
  const refs = window.PrintCADSketch._state().refs;
  return { visible: shapes.length, refs: refs.length, hiddenStillThere: window.__pcScene.shapes.some((s) => s.id === id && s.hidden) };
}, hiddenId);
check('hidden object drops out of the sketch', afterHide.refs === afterHide.visible && afterHide.hiddenStillThere, JSON.stringify(afterHide));

const fallback = await page.evaluate((id) => {
  const orig = window.PrintCADMesh.meshForShape;
  window.PrintCADMesh.meshForShape = (shape) => {
    if (shape.id === id) throw new Error('projection failed');
    return orig(shape);
  };
  window.PrintCADSketchOutlines.clear();
  const refs = window.PrintCADSketchOutlines.footprints(window.__pcScene.shapes);
  window.PrintCADMesh.meshForShape = orig;
  window.PrintCADSketchOutlines.clear();
  const failed = refs.find((r) => r.fallback);
  const others = refs.filter((r) => !r.fallback);
  return { failed: failed ? failed.pts.length : 0, others: others.length, total: refs.length };
}, arm.id);
check('a failed projection falls back to that box only', fallback.failed === 4 && fallback.others >= 1, JSON.stringify(fallback));

check('no new page errors', page._errors.length === 0, page._errors.join(' | '));

const ipad = await editor({ width: 1024, height: 768 }, {
  userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
});
await build(ipad);
await shotPair(ipad, 'ipad');
const ipadRefs = await ipad.evaluate(() => {
  const shapes = window.__pcScene.shapes.map((s) => ({ kind: s.kind, rotation: s.rotation, rotationX: s.rotationX, rotationZ: s.rotationZ, width: s.width, depth: s.depth }));
  const refs = window.PrintCADSketch._state().refs.map((r) => ({ kind: r.fallback ? 'box' : 'outline', loops: (r.loops || [r.pts]).length, pts: (r.loops || [r.pts])[0].length }));
  return { shapes, refs };
});
console.log('ipad', JSON.stringify(ipadRefs));
check('iPad sketch shows the three outlines', ipadRefs.refs.length === 3, JSON.stringify(ipadRefs));
check('iPad still has a holed outline', ipadRefs.refs.some((r) => r.loops >= 2), JSON.stringify(ipadRefs));
check('iPad page errors', ipad._errors.length === 0, ipad._errors.join(' | '));

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
