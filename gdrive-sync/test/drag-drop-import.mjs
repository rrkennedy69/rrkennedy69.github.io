/** Drop a file on the workplane to import it, and the ribbon's Manage tab. */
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

function cubeStl(size) {
  const s = size;
  const v = {
    a: [0, 0, 0], b: [s, 0, 0], c: [s, s, 0], d: [0, s, 0],
    e: [0, 0, s], f: [s, 0, s], g: [s, s, s], h: [0, s, s]
  };
  const tris = [
    [[0, 0, -1], v.a, v.c, v.b], [[0, 0, -1], v.a, v.d, v.c],
    [[0, 0, 1], v.e, v.f, v.g], [[0, 0, 1], v.e, v.g, v.h],
    [[0, -1, 0], v.a, v.b, v.f], [[0, -1, 0], v.a, v.f, v.e],
    [[0, 1, 0], v.d, v.h, v.g], [[0, 1, 0], v.d, v.g, v.c],
    [[-1, 0, 0], v.a, v.e, v.h], [[-1, 0, 0], v.a, v.h, v.d],
    [[1, 0, 0], v.b, v.c, v.g], [[1, 0, 0], v.b, v.g, v.f]
  ];
  let out = 'solid drop-box\n';
  tris.forEach(([n, a, b, c]) => {
    out += `  facet normal ${n.join(' ')}\n    outer loop\n      vertex ${a.join(' ')}\n      vertex ${b.join(' ')}\n      vertex ${c.join(' ')}\n    endloop\n  endfacet\n`;
  });
  return out + 'endsolid drop-box\n';
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
await mkdir('docs/shots/drag-drop', { recursive: true });
await mkdir('/opt/cursor/artifacts', { recursive: true });

async function editor(viewport, theme, savedTab) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((opts) => {
    localStorage.setItem('layerling.theme', opts.theme);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.removeItem('printcaddy.ribbonCollapsed');
    if (opts.savedTab) localStorage.setItem('printcaddy.ribbonTab', opts.savedTab);
  }, { theme, savedTab: savedTab || '' });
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

async function drag(page, kind) {
  return page.evaluate((kind) => {
    const stl = window.__dropStl;
    const file = new File([stl], 'drop-box.stl', { type: 'model/stl' });
    const other = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const dt = new DataTransfer();
    if (kind === 'files') {
      dt.items.add(file);
      dt.items.add(other);
    } else dt.setData('text/plain', 'not a file');
    const canvas = document.querySelector('.three-workplane-host canvas');
    function fire(type) {
      const ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
      canvas.dispatchEvent(ev);
      return { defaultPrevented: ev.defaultPrevented, types: [...dt.types] };
    }
    if (kind === 'leave') {
      fire('dragenter');
      const dt2 = new DataTransfer();
      dt2.items.add(new File([window.__dropStl], 'drop-box.stl', { type: 'model/stl' }));
      const gone = new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: dt2, relatedTarget: document.querySelector('.pc-ribbon-tabs') });
      canvas.dispatchEvent(gone);
      const overlay = document.querySelector('.pc-drop');
      return { hidden: !overlay || overlay.hidden, types: [...(gone.dataTransfer ? gone.dataTransfer.types : [])] };
    }
    const entered = fire('dragenter');
    const over = fire('dragover');
    const overlay = document.querySelector('.pc-drop');
    const box = overlay ? overlay.getBoundingClientRect() : null;
    return {
      entered, over,
      shown: !!(overlay && !overlay.hidden && box && box.width > 40 && box.height > 40),
      label: overlay ? overlay.textContent : ''
    };
  }, kind);
}

const page = await editor({ width: 1440, height: 900 }, 'light');
await page.locator('.pc-ribbon-tab', { hasText: 'Manage' }).click();
await page.waitForTimeout(250);
const tabs = await page.locator('.pc-ribbon-tab').allTextContents();
check('ribbon reads Manage', tabs.join(',') === 'Home,Create,Modify,Arrange,Manage,View', tabs.join(','));
const selected = await page.locator('.pc-ribbon-tab[aria-selected="true"]').textContent();
check('Manage tab is selected', selected === 'Manage', selected);
const tools = await page.evaluate(() => [...document.querySelectorAll('.toolbar-mode-content [data-pc-on="1"]')].map((b) => (b.getAttribute('aria-label') || b.textContent || '').trim()).filter(Boolean));
check('Manage keeps Import and Export', tools.some((t) => t === 'Import') && tools.some((t) => t === 'Export'), tools.join(' | '));
await page.screenshot({ path: 'docs/shots/drag-drop/manage-light.png' });
execFileSync('cp', ['docs/shots/drag-drop/manage-light.png', '/opt/cursor/artifacts/manage-tab-light.png']);

const plain = await drag(page, 'text');
check('a non-file drag does not open the drop zone', plain.shown === false, JSON.stringify(plain));

await page.evaluate((stl) => { window.__dropStl = stl; }, cubeStl(20));
const over = await drag(page, 'files');
check('file drag shows Drop to import', over.shown && over.label === 'Drop to import', JSON.stringify(over));
await page.screenshot({ path: 'docs/shots/drag-drop/drop-overlay.png' });
execFileSync('cp', ['docs/shots/drag-drop/drop-overlay.png', '/opt/cursor/artifacts/drop-overlay.png']);

const left = await drag(page, 'leave');
check('drag leave clears the overlay', left.hidden === true, JSON.stringify(left));

const before = await page.evaluate(() => (window.__pcScene && window.__pcScene.shapes || []).length);
const dropped = await page.evaluate(() => {
  const file = new File([window.__dropStl], 'drop-box.stl', { type: 'model/stl' });
  const junk = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  const dt = new DataTransfer();
  dt.items.add(file);
  dt.items.add(junk);
  const canvas = document.querySelector('.three-workplane-host canvas');
  const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
  canvas.dispatchEvent(ev);
  const overlay = document.querySelector('.pc-drop');
  return { prevented: ev.defaultPrevented, hidden: !overlay || overlay.hidden, files: dt.files.length };
});
check('drop is accepted and the overlay clears', dropped.prevented && dropped.hidden, JSON.stringify(dropped));
await page.waitForFunction(() => window.__pcScene && window.__pcScene.shapes && window.__pcScene.shapes.length > 0, { timeout: 20000 }).catch(() => null);
const imported = await page.evaluate(() => {
  const shapes = (window.__pcScene && window.__pcScene.shapes) || [];
  const shape = shapes[0];
  let tris = 0;
  if (shape && window.PrintCADMesh) {
    try { tris = window.PrintCADMesh.meshForShape(shape).faces.length; } catch (e) { tris = -1; }
  }
  return { count: shapes.length, kind: shape && shape.kind, name: shape && shape.name, tris };
});
check('the dropped STL is on the workplane', imported.count === before + 1 && imported.tris > 0, JSON.stringify(imported));
await page.waitForFunction(() => !/Loading project/.test(document.body.innerText), { timeout: 15000 }).catch(() => null);
await page.mouse.move(720, 520);
await page.waitForTimeout(200);
await page.screenshot({ path: 'docs/shots/drag-drop/imported.png' });
execFileSync('cp', ['docs/shots/drag-drop/imported.png', '/opt/cursor/artifacts/drop-imported.png']);

const canvas = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const host = document.querySelector('.three-workplane-host');
  const foot = document.querySelector('footer');
  if (!c || !host || !foot) return { ok: false };
  const gap = foot.getBoundingClientRect().top - c.getBoundingClientRect().bottom;
  return { ok: Math.abs(gap) <= 2 && Math.abs(host.clientHeight - c.clientHeight) <= 2, gap: Math.round(gap) };
});
check('canvas still fills to the footer', canvas.ok, JSON.stringify(canvas));
check('no new page errors', page._errors.length === 0, page._errors.join(' | '));

const remembered = await editor({ width: 1280, height: 800 }, 'light', 'export');
check('a saved Export tab opens Manage', (await remembered.locator('.pc-ribbon-tab[aria-selected="true"]').textContent()) === 'Manage');

const ipad = await editor({ width: 1024, height: 768 }, 'light');
await ipad.locator('.pc-ribbon-tab', { hasText: 'Manage' }).click();
await ipad.waitForTimeout(200);
check('iPad shows Manage', (await ipad.locator('.pc-ribbon-tab[aria-selected="true"]').textContent()) === 'Manage');
await ipad.screenshot({ path: 'docs/shots/drag-drop/manage-ipad.png' });

const dark = await editor({ width: 1280, height: 800 }, 'dark');
check('dark theme is on', await dark.evaluate(() => document.documentElement.dataset.theme === 'dark'));
await dark.evaluate((stl) => { window.__dropStl = stl; }, cubeStl(20));
const darkOver = await drag(dark, 'files');
check('dark drop overlay shows', darkOver.shown, JSON.stringify(darkOver));
await dark.screenshot({ path: 'docs/shots/drag-drop/drop-overlay-dark.png' });
check('dark page errors', dark._errors.length === 0, dark._errors.join(' | '));

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
