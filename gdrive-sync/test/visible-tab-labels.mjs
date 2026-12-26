/** Selectable labels stay painted and readable on every ribbon tab, version 1.0.16. */
import { createRequire } from 'module';
import { mkdir, writeFile } from 'fs/promises';
import { spawnSync } from 'child_process';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright-core');
const BASE = 'http://127.0.0.1:8765/';

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

function paintedContrast(pngPath, boxes) {
  const script = `
import json, sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
boxes = json.loads(sys.argv[2])
def lum(p):
    def f(c):
        c = c / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = f(p[0]), f(p[1]), f(p[2])
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
def contrast(a, b):
    la, lb = lum(a), lum(b)
    lighter, darker = max(la, lb), min(la, lb)
    return (lighter + 0.05) / (darker + 0.05)
out = []
w, h = im.size
for box in boxes:
    x0 = max(0, int(box["x"]))
    y0 = max(0, int(box["y"]))
    x1 = min(w, int(box["x"] + box["w"]))
    y1 = min(h, int(box["y"] + box["h"]))
    if x1 - x0 < 2 or y1 - y0 < 2:
        out.append({"name": box["name"], "ratio": 0, "samples": 0})
        continue
    pixels = [im.getpixel((x, y)) for y in range(y0, y1) for x in range(x0, x1)]
    pixels.sort(key=lum)
    bg = pixels[len(pixels) // 2]
    ink = max(pixels, key=lambda p: contrast(p, bg))
    marked = sum(1 for p in pixels if contrast(p, bg) >= 1.6)
    out.append({"name": box["name"], "ratio": round(contrast(ink, bg), 2), "marked": marked, "samples": len(pixels)})
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script, pngPath, JSON.stringify(boxes)], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || 'contrast check failed');
  return JSON.parse(result.stdout);
}

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
await mkdir('/tmp/label-audit', { recursive: true });

async function openEditor(viewport, theme) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((mode) => {
    localStorage.setItem('layerling.theme', mode);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    localStorage.setItem('printcaddy.ribbonTab', 'home');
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
  await page.waitForSelector('.dashboard-action-tile, button', { timeout: 15000 });
  return page;
}

async function collect(page, rootSelector) {
  return page.evaluate((rootSelector) => {
    const root = document.querySelector(rootSelector) || document.body;
    const nodes = [...root.querySelectorAll('button, [role="button"], .shape-menu-item, .pc-ribbon-more-item, .pc-header-tools-row, .pc-draw-overlay label, .pcsk button, .pcsk label')];
    const clippedByScroll = (el, box) => {
      let node = el.parentElement;
      while (node && node !== document.body) {
        const cs = getComputedStyle(node);
        const clips = /(auto|scroll|hidden|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY);
        if (clips) {
          const r = node.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) {
            node = node.parentElement;
            continue;
          }
          if (box.left < r.left - 1 || box.right > r.right + 1 || box.top < r.top - 1 || box.bottom > r.bottom + 1) return true;
        }
        node = node.parentElement;
      }
      return false;
    };
    return nodes.filter((el) => {
      if (el.classList.contains('workspace-color-trigger')) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const onScreen = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
      return onScreen && r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && !clippedByScroll(el, r);
    }).map((el, index) => {
      const label = el.querySelector('.toolbar-short-label, .dashboard-action-icon + span, span');
      const labelCs = label ? getComputedStyle(label) : null;
      const labelBox = label ? label.getBoundingClientRect() : null;
      const box = el.getBoundingClientRect();
      const text = ((label && labelCs.display !== 'none' && label.textContent) || el.textContent || el.getAttribute('aria-label') || '').trim();
      const iconOnly = !label || labelCs.display === 'none' || !label.textContent.trim();
      const target = !iconOnly && labelBox && labelBox.width > 1 ? labelBox : box;
      return {
        name: (el.getAttribute('aria-label') || text || el.className || 'item').toString().slice(0, 40),
        text,
        iconOnly,
        disabled: el.disabled || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('disabled'),
        display: getComputedStyle(el).display,
        visibility: getComputedStyle(el).visibility,
        opacity: Number(getComputedStyle(el).opacity),
        color: getComputedStyle(el).color,
        labelDisplay: labelCs ? labelCs.display : '',
        labelVisibility: labelCs ? labelCs.visibility : '',
        labelOpacity: labelCs ? Number(labelCs.opacity) : 1,
        clipped: !iconOnly && labelBox ? (labelBox.left < box.left - 1 || labelBox.right > box.right + 1 || labelBox.top < box.top - 1 || labelBox.bottom > box.bottom + 1) : false,
        x: target.left,
        y: target.top,
        w: target.width,
        h: target.height,
        index
      };
    });
  }, rootSelector);
}

async function auditSurface(page, title, rootSelector) {
  const items = await collect(page, rootSelector);
  const visible = items.filter((item) => item.display !== 'none' && item.visibility !== 'hidden' && item.opacity > 0 && item.w > 1 && item.h > 1);
  const hiddenText = items.filter((item) => !item.iconOnly && (item.labelDisplay === 'none' || item.labelVisibility === 'hidden' || item.labelOpacity <= 0));
  const clipped = items.filter((item) => item.clipped);
  const shot = '/tmp/label-audit/' + title.replace(/[^a-z0-9]+/gi, '-') + '.png';
  await page.screenshot({ path: shot });
  const ratios = paintedContrast(shot, visible.map((item) => ({ name: item.name, x: item.x, y: item.y, w: item.w, h: item.h })));
  const weak = ratios.filter((row, i) => {
    const item = visible[i];
    const min = item && item.disabled ? 1.45 : 2.2;
    return row.ratio < min || row.marked < 6;
  });
  check(title + ' has selectable items', items.length > 0, String(items.length));
  check(title + ' labels stay displayed', hiddenText.length === 0, hiddenText.map((i) => i.name).slice(0, 8).join(', '));
  check(title + ' labels stay inside their controls', clipped.length === 0, clipped.map((i) => i.name).slice(0, 8).join(', '));
  check(title + ' labels paint with contrast', weak.length === 0, weak.slice(0, 8).map((row) => row.name + ':' + row.ratio + '/' + row.marked).join(', '));
  return { items, weak };
}

async function auditEditor(viewport, theme) {
  const page = await openEditor(viewport, theme);
  const tag = theme + '-' + viewport.width;
  await page.locator('button', { hasText: 'Create new 3D design' }).click();
  await page.waitForSelector('.pc-ribbon-tab', { timeout: 20000 });
  await page.waitForTimeout(400);

  for (const tab of ['Home', 'Create', 'Modify', 'Arrange', 'View']) {
    await page.locator('.pc-ribbon-tab', { hasText: tab }).click();
    await page.waitForTimeout(250);
    await auditSurface(page, tag + ' ' + tab + ' tray', '.toolbar-mode-content');
    const more = page.locator('.pc-ribbon-more:not([hidden])');
    if (await more.count() && await more.isVisible()) {
      await more.click();
      await page.waitForTimeout(150);
      check(tag + ' ' + tab + ' more menu opens', await page.locator('.pc-ribbon-more-menu').count() > 0);
      if (await page.locator('.pc-ribbon-more-menu').count()) {
        await auditSurface(page, tag + ' ' + tab + ' more', '.pc-ribbon-more-menu');
        await page.keyboard.press('Escape');
        await page.locator('.pc-ribbon-tab', { hasText: tab }).click();
      }
    }
  }

  await auditSurface(page, tag + ' header', '.toolbar-title-row');
  await auditSurface(page, tag + ' pins', '.pc-ribbon-tabs');
  await auditSurface(page, tag + ' left rail', '.camera-controls');

  const pinMore = page.locator('.pc-ribbon-pin-more:not([hidden])');
  if (await pinMore.count() && await pinMore.isVisible()) {
    await pinMore.click();
    await page.waitForTimeout(150);
    check(tag + ' header More menu opens', await page.locator('.pc-ribbon-more-menu').count() > 0);
    if (await page.locator('.pc-ribbon-more-menu').count()) {
      await auditSurface(page, tag + ' header More', '.pc-ribbon-more-menu');
      await page.keyboard.press('Escape');
    }
  }

  await page.locator('.pc-header-history [data-pc-history="add-shape"], .toolbar-mode-content [data-pc-key="add-shape"]').locator('visible=true').first().click();
  await page.waitForTimeout(200);
  if (await page.locator('.shape-menu-dropdown').count()) {
    await auditSurface(page, tag + ' Add shape menu', '.shape-menu-dropdown');
    await page.keyboard.press('Escape');
  } else {
    check(tag + ' Add shape menu opens', false);
  }

  await page.locator('.pc-ribbon-tab', { hasText: 'View' }).click();
  await page.waitForTimeout(150);
  const visibility = page.locator('[data-pc-key="visibility-options"]');
  if (await visibility.count()) {
    await visibility.click();
    await page.waitForTimeout(200);
    if (await page.locator('.visibility-dropdown').count()) {
      await auditSurface(page, tag + ' Visibility options', '.visibility-dropdown');
      await page.keyboard.press('Escape');
    } else {
      check(tag + ' Visibility options menu opens', false);
    }
  }

  await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
  await page.waitForTimeout(150);
  const sketchBtn = page.locator('[data-pc-key="sketch-mode"]');
  if (await sketchBtn.count()) {
    await sketchBtn.click();
    await page.waitForTimeout(300);
    await auditSurface(page, tag + ' Sketch tray', '.toolbar-mode-content');
    await page.evaluate(() => {
      const tabs = document.querySelectorAll('.toolbar-workspace-tabs button');
      if (tabs[0]) tabs[0].click();
    });
    await page.waitForTimeout(250);
  }

  await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
  await page.waitForTimeout(150);
  const box = page.locator('.toolbar-mode-content button', { hasText: 'Box' }).first();
  if (await box.count()) {
    await box.click();
    await page.waitForTimeout(400);
    await page.mouse.click(Math.round(viewport.width / 2), Math.round(viewport.height / 2));
    await page.waitForTimeout(300);
  }
  if (await page.evaluate(() => !!(window.PrintCADSketch && window.PrintCADSketch.open))) {
    await page.evaluate(() => window.PrintCADSketch.open());
    await page.waitForSelector('.pcsk', { timeout: 10000 });
    await page.waitForTimeout(250);
    await auditSurface(page, tag + ' Sketch editor', '.pcsk');
    await page.evaluate(() => window.PrintCADSketch.close());
    await page.waitForTimeout(200);
  }
  const drawing = page.locator('.pc-ribbon-pin', { hasText: 'Drawing' });
  if (await drawing.count() && await drawing.isEnabled()) {
    await drawing.click();
    await page.waitForTimeout(400);
    if (await page.locator('.pc-draw-overlay').count()) {
      await auditSurface(page, tag + ' Drawing', '.pc-draw-overlay');
      const drawingLabels = await page.evaluate(() => [...document.querySelectorAll('.pc-draw-overlay label')].map((el) => el.textContent.trim()).filter(Boolean));
      check(tag + ' Drawing lists datum and balloon options', drawingLabels.some((t) => /datum/i.test(t)) && drawingLabels.some((t) => /balloon/i.test(t)), drawingLabels.join(', '));
      await page.keyboard.press('Escape');
    }
  }

  await page.locator('.pc-header-settings').click();
  await page.waitForSelector('.workspace-modal:not(.shortcuts-modal)');
  await page.waitForTimeout(200);
  const headerPanelHidden = await page.evaluate(() => {
    const panel = document.querySelector('.pc-header-tools');
    return !panel || getComputedStyle(panel).display === 'none';
  });
  check(tag + ' Settings hides the header tools panel until that page is opened', headerPanelHidden);
  await auditSurface(page, tag + ' Settings', '.workspace-modal:not(.shortcuts-modal)');
  const settingsBody = page.locator('.workspace-modal:not(.shortcuts-modal) .workspace-modal-body');
  if (await settingsBody.count()) {
    const steps = await settingsBody.evaluate((el) => Math.max(1, Math.ceil(el.scrollHeight / Math.max(120, el.clientHeight - 40))));
    for (let step = 1; step <= steps; step++) {
      await settingsBody.evaluate((el, frac) => { el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * frac); }, step / steps);
      await page.waitForTimeout(80);
      await auditSurface(page, tag + ' Settings scroll ' + step, '.workspace-modal:not(.shortcuts-modal)');
    }
    const resetSeen = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.workspace-modal button')].find((b) => /Reset light and shadows/.test(b.textContent));
      if (!btn) return false;
      btn.scrollIntoView({ block: 'center' });
      const r = btn.getBoundingClientRect();
      return r.height > 8 && getComputedStyle(btn).color !== getComputedStyle(btn).backgroundColor;
    });
    check(tag + ' Reset light and shadows stays readable', resetSeen);
  }
  const headerNav = page.locator('[data-pc-header-nav]');
  if (await headerNav.count()) {
    await headerNav.click();
    await page.waitForSelector('.pc-header-tools');
    await auditSurface(page, tag + ' Header tools', '.pc-header-tools');
    const list = page.locator('.pc-header-tools-list');
    if (await list.count()) {
      const steps = await list.evaluate((el) => Math.max(1, Math.ceil(el.scrollHeight / Math.max(80, el.clientHeight - 20))));
      for (let step = 1; step <= steps; step++) {
        await list.evaluate((el, frac) => { el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * frac); }, step / steps);
        await page.waitForTimeout(80);
        await auditSurface(page, tag + ' Header tools scroll ' + step, '.pc-header-tools');
      }
    }
    const pickerLabel = await page.evaluate(() => {
      const row = document.querySelector('.pc-header-tools-row[data-pc-tool="visibility-options"]');
      return row ? row.textContent.trim() : '';
    });
    if (pickerLabel) check(tag + ' Header tools names Visibility options', /visibility options/i.test(pickerLabel), pickerLabel);
  }
  check(tag + ' page errors', page._errors.length === 0, page._errors.join(' | '));
  await page.context().close();
}

for (const theme of ['light', 'dark']) {
  const home = await openEditor({ width: 1280, height: 800 }, theme);
  await home.waitForSelector('.dashboard-action-tile');
  if (theme === 'light') check('home screen shows version 1.0.17', (await home.evaluate(() => document.body.innerText)).includes('Version 1.0.17'));
  await auditSurface(home, theme + ' home', 'body');
  await home.context().close();
}

await auditEditor({ width: 1440, height: 900 }, 'light');
await auditEditor({ width: 1024, height: 768 }, 'light');
await auditEditor({ width: 1440, height: 900 }, 'dark');
await auditEditor({ width: 1024, height: 768 }, 'dark');

const version = await (await browser.newPage()).evaluate(async () => {
  // version is fetched from a fresh page below
  return null;
});
const versionPage = await browser.newPage();
await versionPage.goto(BASE, { waitUntil: 'domcontentloaded' });
const versionInfo = await versionPage.evaluate(async () => fetch('/version.json', { cache: 'no-store' }).then((r) => r.json()));
check('version.json is 1.0.17', versionInfo.version === '1.0.17' && versionInfo.build === '202612262000-v1017', JSON.stringify(versionInfo));
await versionPage.close();

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
