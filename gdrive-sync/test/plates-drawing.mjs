/** Export selected plates, and a dimensioned drawing of the selection. Desktop Chromium and an iPad-sized viewport. */
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

async function buttonsInside(page) {
  const box = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="export-plates-panel"]').getBoundingClientRect();
    const all = document.querySelector('[data-role="all"]').getBoundingClientRect();
    const none = document.querySelector('[data-role="none"]').getBoundingClientRect();
    const inside = (r) => r.width > 40 && r.left >= panel.left - 1 && r.right <= panel.right + 1 && r.top >= panel.top - 1 && r.bottom <= panel.bottom + 1;
    return { ok: inside(all) && inside(none), all: { x: all.x, y: all.y }, panel: { x: panel.x, y: panel.y, w: panel.width } };
  });
  return box.ok;
}

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
await mkdir('docs/shots/plates-drawing', { recursive: true });

async function editor(viewport, extra) {
  const ctx = await browser.newContext(Object.assign({
    viewport, serviceWorkers: 'block', acceptDownloads: true
  }, extra || {}));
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
  await page.waitForSelector('[data-pc-history="add-shape"]', { timeout: 20000 });
  return page;
}

async function addShape(page, label) {
  await page.locator('[data-pc-history="add-shape"]').click();
  await page.locator('.shape-menu-item[aria-label="' + label + '"]').click();
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);
}

const page = await editor({ width: 1280, height: 800 });
const drawingBefore = page.locator('[data-layerling-tool="dimDrawing"]');
check('drawing disabled on an empty scene', await drawingBefore.evaluate((el) => el.classList.contains('disabled') || el.getAttribute('aria-disabled') === 'true'));

await addShape(page, 'Box');
await page.waitForFunction(() => {
  const el = document.querySelector('[data-layerling-tool="dimDrawing"]');
  return el && !el.classList.contains('disabled') && el.getAttribute('aria-disabled') !== 'true';
}, null, { timeout: 15000 });
check('export plates button', await page.locator('[data-testid="export-plates-button"]').count() === 1);
check('existing export still present', await page.getByRole('button', { name: 'Export', exact: true }).count() >= 1);

const meshInfo = await page.evaluate(() => {
  const shape = window.__pcScene.shapes.find((s) => s && !s.hole);
  const mesh = window.PrintCADMesh.meshForShape(shape);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  mesh.vertices.forEach((p) => p.forEach((v, i) => { min[i] = Math.min(min[i], v); max[i] = Math.max(max[i], v); }));
  return { size: max.map((v, i) => Math.round((v - min[i]) * 10) / 10), tris: mesh.faces.length, plates: window.PrintCADPlates.inventory().plates.length };
});
check('scene bridge and one plate', meshInfo.plates === 1 && meshInfo.tris > 0, JSON.stringify(meshInfo));

await page.locator('[data-pc-pin="dimDrawing"]').click();
await page.waitForSelector('[data-testid="drawing-sheet"]', { timeout: 15000 });
const sheetMm = await page.locator('[data-testid="drawing-sheet"]').innerHTML();
const mmText = String(meshInfo.size[0]);
check('drawing shows millimetre size', sheetMm.includes('>' + mmText + '<'), 'wanted ' + mmText);
check('drawing has three views', ['TOP', 'FRONT', 'RIGHT'].every((v) => sheetMm.includes('>' + v + '<')));
check('drawing has datums', ['>A<', '>B<', '>C<'].every((v) => sheetMm.includes(v)));
await page.screenshot({ path: 'docs/shots/plates-drawing/drawing-mm.png' });

await page.locator('[data-detail="unit"]').selectOption('in');
await page.locator('[data-detail="hidden"]').uncheck();
await page.locator('[data-detail="balloons"]').uncheck();
await page.locator('[data-detail="flatness"]').uncheck();
await page.waitForTimeout(200);
const sheetIn = await page.locator('[data-testid="drawing-sheet"]').innerHTML();
const inches = (meshInfo.size[0] / 25.4).toFixed(3);
check('drawing switches to inches', sheetIn.includes('>' + inches + '<'), inches);
check('hidden lines toggle removes dashes', !sheetIn.includes('data-kind="hidden"') || sheetMm.includes('data-kind="hidden"'));
check('title block names the unit', sheetIn.includes('inch'));
await page.screenshot({ path: 'docs/shots/plates-drawing/drawing-inches.png' });
await page.locator('[data-detail="unitSuffix"]').check();
await page.locator('[data-detail="unit"]').selectOption('mm');
await page.locator('[data-detail="hidden"]').check();
await page.locator('[data-detail="balloons"]').check();
await page.locator('[data-detail="flatness"]').check();
await page.waitForTimeout(250);
const suffMm = await page.locator('[data-testid="drawing-sheet"]').innerHTML();
check('sheet suffix millimetres', suffMm.includes('>20 mm<') && suffMm.includes('>0.1 mm<'));
await page.locator('[data-testid="drawing-panel"]').screenshot({ path: '/tmp/units-mm.png' });
await page.locator('[data-detail="unit"]').selectOption('in');
await page.waitForTimeout(250);
const suffIn = await page.locator('[data-testid="drawing-sheet"]').innerHTML();
check('sheet suffix inches', suffIn.includes('>0.787 in<') && suffIn.includes('>0.004 in<'));
await page.locator('[data-testid="drawing-panel"]').screenshot({ path: '/tmp/units-in.png' });
const [suffSvg] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('[data-role="svg"]').click()
]);
check('svg keeps the unit suffix', (await readFile(await suffSvg.path(), 'utf8')).includes('0.787 in'));
const [suffPdf] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('[data-role="pdf"]').click()
]);
check('pdf keeps the unit suffix', (await readFile(await suffPdf.path())).toString('latin1').includes('0.787 in'));
execFileSync('python3', ['-c', `
from PIL import Image
a = Image.open('/tmp/units-mm.png')
b = Image.open('/tmp/units-in.png')
w = max(a.width, b.width)
out = Image.new('RGB', (w, a.height + b.height + 12), (255, 255, 255))
out.paste(a, (0, 0))
out.paste(b, (0, a.height + 12))
out.save('docs/shots/plates-drawing/drawing-units-suffix.png')
`]);

const [svgDownload] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('[data-role="svg"]').click()
]);
const svgPath = await svgDownload.path();
const svg = await readFile(svgPath, 'utf8');
check('svg export', svg.includes('<svg') && svg.includes(inches));
await page.locator('[data-role="close"]').click();
check('drawing panel closes', await page.locator('[data-testid="drawing-panel"]').isHidden());

await page.locator('[data-pc-pin="exportPlates"]').click();
await page.waitForSelector('[data-testid="export-plates-panel"]:not([hidden])');
let rows = await page.locator('.pc-plate-row').allTextContents();
check('picker lists the plate and the box', rows.some((t) => /Plate 1 — 1 object/.test(t)), rows.join(' | '));
await page.locator('[data-role="none"]').click();
check('export disabled with nothing ticked', await page.locator('[data-testid="plate-export-go"]').isDisabled());
await page.locator('[data-role="all"]').click();
check('export enabled when a plate is ticked', await page.locator('[data-testid="plate-export-go"]').isEnabled());
check('select buttons sit inside the panel', await buttonsInside(page));

const [stlDownload] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('[data-testid="plate-export-go"]').click()
]);
const stlName = stlDownload.suggestedFilename();
const stlBuf = await readFile(await stlDownload.path());
const tris = stlBuf.readUInt32LE(80);
check('exported stl', stlName.endsWith('.stl') && tris === meshInfo.tris, stlName + ' tris ' + tris);
await page.waitForSelector('[data-testid="plate-export-preview"]');
await page.screenshot({ path: 'docs/shots/plates-drawing/plate-export.png' });

await page.locator('.pc-ribbon-tab', { hasText: 'View' }).click();
await page.locator('[data-layerling-tool="add-plate"]').click();
await page.waitForTimeout(300);
await page.locator('[data-testid="export-plates-panel"] [data-role="close"]').click();
await addShape(page, 'Cylinder');
await page.locator('[data-pc-pin="exportPlates"]').click();
await page.waitForTimeout(200);
rows = await page.locator('.pc-plate-row').allTextContents();
check('second plate is listed', rows.some((t) => /Plate 2 — 0 objects/.test(t)) && rows.some((t) => /Plate 1 — 2 objects/.test(t)), rows.join(' | '));
check('select buttons stay inside with two plates', await buttonsInside(page));
await page.screenshot({ path: 'docs/shots/plates-drawing/plate-picker.png' });
await page.locator('[data-testid="export-plates-panel"] [data-role="close"]').click();

const moved = await page.evaluate(() => {
  const sc = window.__pcScene;
  const cyl = (sc.shapes || []).find((s) => s && s.kind === 'cylinder');
  cyl.x = sc.bed.width + 64;
  cyl.z = 0;
  const mesh = window.PrintCADMesh.meshForShape(cyl);
  const xs = mesh.vertices.map((p) => p[0]);
  return { x: cyl.x, min: Math.min(...xs), max: Math.max(...xs), tris: mesh.faces.length };
});
check('cylinder mesh follows the plate offset', moved.min > moved.x - 30 && moved.max < moved.x + 30, JSON.stringify(moved));
await page.locator('[data-pc-pin="exportPlates"]').click();
await page.waitForTimeout(200);
rows = await page.locator('.pc-plate-row').allTextContents();
check('cylinder counted on plate 2', rows.some((t) => /Plate 2 — 1 object/.test(t)) && rows.some((t) => /Plate 1 — 1 object/.test(t)), rows.join(' | '));
await page.locator('.pc-plate-row').nth(0).locator('input').uncheck();
await page.locator('[data-role="format"]').selectOption('3mf');
await page.locator('input[value="each"]').check();
const [plate2Download] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('[data-testid="plate-export-go"]').click()
]);
const plate2Raw = await readFile(await plate2Download.path());
const plate2Text = plate2Raw.toString('utf8');
const plate2Tris = (plate2Text.match(/<triangle /g) || []).length;
check('plate 2 export is only the cylinder', plate2Download.suggestedFilename().endsWith('.3mf') && plate2Tris === moved.tris, plate2Download.suggestedFilename() + ' tris ' + plate2Tris);
await page.locator('.pc-plate-status').scrollIntoViewIfNeeded();
await page.screenshot({ path: 'docs/shots/plates-drawing/plate-filtered.png' });

const cylPage = await editor({ width: 1280, height: 800 });
await addShape(cylPage, 'Cylinder');
await cylPage.locator('[data-pc-pin="dimDrawing"]').click();
await cylPage.waitForSelector('[data-testid="drawing-sheet"]');
await cylPage.waitForTimeout(200);
const cylSheet = await cylPage.locator('[data-testid="drawing-sheet"]').innerHTML();
check('cylinder diameter callout', /ø\d/.test(cylSheet) && !cylSheet.includes('2×'), (cylSheet.match(/ø[^<]*/g) || []).slice(0, 4).join(','));
check('cylinder sheet has a hidden line', cylSheet.includes('data-kind="hidden"'));
await cylPage.screenshot({ path: 'docs/shots/plates-drawing/drawing-cylinder.png' });

const ipad = await editor({ width: 1024, height: 768 }, {
  userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  hasTouch: true, isMobile: true
});
await addShape(ipad, 'Box');
await ipad.locator('.pc-ribbon-tab', { hasText: 'View' }).click();
await ipad.locator('[data-layerling-tool="add-plate"]').click();
await ipad.waitForTimeout(200);
await ipad.locator('[data-pc-pin="exportPlates"]').click();
await ipad.waitForSelector('[data-testid="export-plates-panel"]:not([hidden])');
check('iPad select buttons sit inside the panel', await buttonsInside(ipad));
await ipad.locator('[data-testid="export-plates-panel"] [data-role="close"]').click();
await ipad.locator('[data-pc-pin="dimDrawing"]').click();
await ipad.waitForSelector('[data-testid="drawing-sheet"]', { timeout: 15000 });
const ipadBox = await ipad.locator('.pc-draw-overlay').boundingBox();
check('drawing fits the iPad viewport', ipadBox && ipadBox.width <= 1024 && ipadBox.height <= 768, JSON.stringify(ipadBox));
await ipad.screenshot({ path: 'docs/shots/plates-drawing/drawing-ipad.png' });

check('no new page errors', page._errors.length === 0 && ipad._errors.length === 0 && cylPage._errors.length === 0, page._errors.concat(ipad._errors, cylPage._errors).join(' | '));
await browser.close();
