/** Generate Flat Pattern: a box unfolds in true millimetres, two faces are smaller, an import does not crash. Desktop Chromium. */
import { createRequire } from 'module';
import { mkdir, readFile, writeFile } from 'fs/promises';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

function lengths(svg) {
  const out = [];
  for (const d of svg.matchAll(/\bd="([^"]+)"/g)) {
    const nums = d[1].match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 2; i + 1 < nums.length; i += 2) {
      out.push(Math.hypot(nums[i] - nums[i - 2], nums[i + 1] - nums[i - 1]));
    }
  }
  return out;
}
function hasLen(list, want) {
  return list.some((n) => Math.abs(n - want) < 0.15);
}
function svgAxis(svg) {
  const cut = svg.split('id="tabs"')[0];
  const pts = [];
  let tilted = 0, straight = 0;
  for (const d of cut.matchAll(/\bd="([^"]+)"/g)) {
    const n = d[1].match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
    for (let i = 2; i + 1 < n.length; i += 2) {
      const dx = n[i] - n[i - 2], dy = n[i + 1] - n[i - 1], L = Math.hypot(dx, dy);
      if (L < 8) continue;
      let a = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI) % 180;
      const off = Math.min(a, Math.abs(a - 90), 180 - a);
      if (off > 3) tilted++; else straight++;
    }
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const short = Math.min(w, h), long = Math.max(w, h);
  return { ok: tilted === 0 && short >= 58 && short <= 78 && long >= 78 && long <= 100 && long - short > 12, w, h, tilted, straight };
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
await mkdir('docs/shots/flat-pattern', { recursive: true });

async function openEditor(theme) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', acceptDownloads: true });
  await ctx.addInitScript((theme) => {
    localStorage.setItem('layerling.theme', theme);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
  }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page._errors = errors;
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.locator('button', { hasText: 'Create new 3D design' }).click();
  await page.waitForSelector('[data-group="shapes"] button', { timeout: 20000 });
  await page.locator('[data-group="shapes"] button').first().click();
  await page.getByLabel('Box', { exact: true }).click();
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('[data-layerling-tool="flatPattern"]:not(.disabled)', { timeout: 15000 });
  return page;
}

const page = await openEditor('dark');
const ribbon = await page.locator('[data-group="modify"]').boundingBox();
await page.screenshot({
  path: 'docs/shots/flat-pattern/ribbon-dark.png',
  clip: { x: Math.max(0, ribbon.x - 8), y: Math.max(0, ribbon.y - 8), width: Math.min(900, ribbon.width + 16), height: ribbon.height + 16 }
});
const order = await page.evaluate(() => [...document.querySelectorAll('[data-group="modify"] [data-layerling-tool]')].map((n) => n.getAttribute('data-layerling-tool')));
const del = order.indexOf('deleteFace'), flat = order.indexOf('flatPattern');
check('Flat pattern sits after Delete face in Modify', del >= 0 && flat === del + 1, order.join(','));
const tip = await page.locator('[data-layerling-tool="flatPattern"]').getAttribute('title');
check('the button tooltip names the tool', tip === 'Generate Flat Pattern', tip);
const icon = await page.evaluate(() => {
  const svg = document.querySelector('[data-layerling-tool="flatPattern"] svg');
  const stroke = svg && (svg.getAttribute('stroke') || '');
  const dashed = [...svg.querySelectorAll('path')].some((p) => p.getAttribute('stroke-dasharray'));
  return { stroke, dashed };
});
check('the ribbon icon is a currentColor stroke net', icon.stroke === 'currentColor' && icon.dashed, JSON.stringify(icon));
const noise = (e) => e.includes('Minified React error #418') || e.includes('window is not defined');
check('editor load has no page errors', page._errors.filter((e) => !noise(e)).length === 0, page._errors.filter((e) => !noise(e)).join(' | '));

await page.locator('[data-layerling-tool="flatPattern"]').click();
await page.waitForSelector('.pc-flat-panel [data-preview] svg', { timeout: 20000 });
await page.screenshot({ path: 'docs/shots/flat-pattern/panel-dark.png' });
const whole = await page.evaluate(() => ({
  tris: document.querySelector('.pc-flat-panel').dataset.triangles,
  faces: document.querySelectorAll('.pc-flat-panel [data-face]').length,
  cut: document.querySelectorAll('.pc-flat-panel #cut path').length,
  score: document.querySelectorAll('.pc-flat-panel #score path').length,
  dashed: (document.querySelector('.pc-flat-panel #score') || {}).getAttribute ? document.querySelector('.pc-flat-panel #score').getAttribute('stroke-dasharray') : ''
}));
check('a box unfolds into 6 faces and 12 triangles', whole.faces === 6 && whole.tris === '12', JSON.stringify(whole));
check('the preview draws solid cuts and dashed folds', whole.cut > 0 && whole.score > 0 && !!whole.dashed, JSON.stringify(whole));

const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('[data-export="svg"]').click()
]);
const svg = await readFile(await download.path(), 'utf8');
await writeFile('docs/shots/flat-pattern/box-net.svg', svg);
check('the SVG file is in millimetres', /width="[\d.]+mm"/.test(svg) && /height="[\d.]+mm"/.test(svg), svg.slice(0, 220));
const size = await page.evaluate(() => {
  const m = window.PrintCADMesh.meshForShape(window.__pcFlat.shape);
  let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  m.vertices.forEach((v) => v.forEach((n, i) => { min[i] = Math.min(min[i], n); max[i] = Math.max(max[i], n); }));
  return { w: max[0] - min[0], h: max[1] - min[1], d: max[2] - min[2] };
});
const segs = lengths(svg);
check('cut and fold lengths match the box', hasLen(segs, size.w) && hasLen(segs, size.h) && hasLen(segs, size.d), JSON.stringify(size));
const aligned = svgAxis(svg);
check('the 20 mm box net is axis-aligned, about 80 by 60 mm plus tabs', aligned.ok, JSON.stringify(aligned));
const footer = await page.evaluate(() => {
  const panel = document.querySelector('.pc-flat-panel').getBoundingClientRect();
  const buttons = [...document.querySelectorAll('.pc-flat-panel .export-dialog-footer [data-export]')].map((n) => {
    const r = n.getBoundingClientRect();
    return { label: n.textContent, h: r.height, inside: r.top >= panel.top - 1 && r.bottom <= panel.bottom + 1 && r.left >= panel.left - 1 && r.right <= panel.right + 1 };
  });
  return { buttons };
});
check('export buttons sit inside the panel footer', footer.buttons.length === 2 && footer.buttons.every((b) => b.inside && b.h >= 30), JSON.stringify(footer));

await page.locator('.pc-flat-panel [data-face="0"]').check();
await page.locator('.pc-flat-panel [data-face="1"]').check();
await page.waitForFunction(() => document.querySelector('.pc-flat-panel').dataset.triangles === '4');
const two = await page.locator('.pc-flat-panel [data-status]').innerText();
check('two faces unfold to fewer triangles', /4 triangles/.test(two), two);

const light = await openEditor('light');
await light.locator('[data-layerling-tool="flatPattern"]').click();
await light.waitForSelector('.pc-flat-panel [data-preview] svg', { timeout: 20000 });
await light.screenshot({ path: 'docs/shots/flat-pattern/panel-light.png' });

const imported = await page.evaluate(async () => {
  const w = 20, h = 10, d = 12;
  const positions = [];
  const v = [[-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, 0, d / 2], [-w / 2, 0, d / 2], [-w / 2, h, -d / 2], [w / 2, h, -d / 2], [w / 2, h, d / 2], [-w / 2, h, d / 2]];
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  faces.forEach((f) => f.forEach((i) => positions.push(...v[i])));
  const shape = { kind: 'mesh', name: 'Import', width: w, depth: d, height: h, x: 0, z: 0, elevation: 0, rotation: 0, importedMesh: { positions, baseWidth: w, baseHeight: h, baseDepth: d, triangleCount: 12 } };
  const fp = await window.PrintCADFlatPattern.fromShape(shape, { tabs: false, numbers: false, sheetW: 10, sheetH: 10 });
  return { faces: fp.stats.faces, svg: fp.toSVG().slice(0, 80) };
});
check('an imported mesh unfolds instead of crashing', imported.faces === 12 && imported.svg.includes('<svg'), JSON.stringify(imported));
check('no page errors after export', page._errors.filter((e) => !noise(e)).length === 0, page._errors.filter((e) => !noise(e)).join(' | '));

await page.setContent(svg, { waitUntil: 'domcontentloaded' });
await page.screenshot({ path: 'docs/shots/flat-pattern/exported-svg.png', fullPage: true });

await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('flat pattern checks passed');
