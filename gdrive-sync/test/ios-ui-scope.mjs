/** The iOS restyle must not change the editor outside the Settings dialog. */
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

const css = readFileSync(new URL('../printcad-ios-ui.css', import.meta.url), 'utf8');
const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('/*') && !s.startsWith('@') && !/^(to|from|\d+%)/.test(s));
const scope = /data-printcad-view="start"|workspace-modal|pc-start-settings|pc-sync-float/;
const scoped = selectors.every((s) => scope.test(s));
check('every iOS rule is scoped to Home or Settings', scoped, selectors.filter((s) => !scope.test(s)).join(' || '));

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })).newPage();
await page.addInitScript(() => {
  localStorage.setItem('layerling.theme', 'dark');
  localStorage.setItem('layerling.welcomeHidden', '1');
  localStorage.setItem('layerling.projects', JSON.stringify([{ id: 'p1', name: 'Bracket', createdAt: 1, updatedAt: Date.now(), revision: 1, shapes: 1, accent: 'cyan' }]));
});
await page.goto('http://127.0.0.1:8765/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.locator('button.project-card-open').first().click();
await page.waitForFunction(() => document.body.dataset.printcadView === 'editor', { timeout: 20000 });
await page.waitForTimeout(1500);
const stableA = await shot(false);
const stableB = await shot(false);
if (Buffer.compare(stableA, stableB) !== 0) {
  console.log('note: editor is still settling; comparing chrome only');
}
async function shot(disabled) {
  await page.evaluate((disabled) => {
    [...document.styleSheets].forEach((sheet) => {
      if (sheet.href && sheet.href.indexOf('printcad-ios-ui.css') !== -1) sheet.disabled = disabled;
    });
  }, disabled);
  await page.waitForTimeout(50);
  return page.screenshot();
}
const off = await shot(true);
const on = await shot(false);
const { writeFileSync } = await import('fs');
const { spawnSync } = await import('child_process');
writeFileSync('/tmp/ios-off.png', off);
writeFileSync('/tmp/ios-on.png', on);
const diff = spawnSync('python3', ['-c', `
from PIL import Image, ImageChops
im_a = Image.open('/tmp/ios-off.png').convert('RGB')
im_b = Image.open('/tmp/ios-on.png').convert('RGB')
boxes = [(0,0,1280,150),(0,150,96,780),(1180,150,1280,780)]
bad = []
for box in boxes:
    d = ImageChops.difference(im_a.crop(box), im_b.crop(box))
    if d.getbbox(): bad.append(str(box))
print('NONE' if not bad else ' '.join(bad))
`]);
const out = (diff.stdout || '').toString().trim();
check('editor chrome is unchanged by the iOS stylesheet', out === 'NONE', out || diff.stderr.toString());
await browser.close();
if (process.exitCode) process.exit(process.exitCode);
console.log('ios-ui scope checks passed');
