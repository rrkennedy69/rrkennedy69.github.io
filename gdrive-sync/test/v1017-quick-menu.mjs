/** Version 1.0.17: Z-lift handle, header cleanup, Settings, Apple Pencil Quick Menu. */
import { createRequire } from 'module';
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
await mkdir('/opt/cursor/artifacts', { recursive: true });

async function editor(viewport, theme, extra) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript((opts) => {
    localStorage.setItem('layerling.theme', opts.theme);
    localStorage.setItem('layerling.welcomeHidden', '1');
    localStorage.setItem('layerling.updateDismissed', '1');
    localStorage.setItem('layerling.lastSeenVersion', '1.120.0');
    localStorage.setItem('layerling.installHintDismissed', '1');
    if (opts.pencil) localStorage.setItem('printcaddy.applePencilQuickMenu', '1');
    else localStorage.removeItem('printcaddy.applePencilQuickMenu');
  }, { theme, pencil: !!(extra && extra.pencil) });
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
  await page.waitForSelector('.pc-ribbon-tab', { timeout: 20000 });
  await page.waitForTimeout(300);
  return page;
}

async function addBox(page) {
  await page.locator('.pc-ribbon-tab', { hasText: 'Create' }).click();
  await page.waitForTimeout(150);
  await page.locator('[data-pc-key="shape:Box"]').click();
  await page.waitForTimeout(300);
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);
}

async function closeSettings(page) {
  const close = page.locator('.workspace-modal:not(.shortcuts-modal) button[aria-label="Close"], .workspace-modal:not(.shortcuts-modal) .workspace-modal-close, .workspace-modal:not(.shortcuts-modal) button[title="Close"]');
  if (await close.count()) await close.first().click();
  else {
    await page.evaluate(() => {
      const modal = document.querySelector('.workspace-modal:not(.shortcuts-modal)');
      const btn = modal && [...modal.querySelectorAll('button')].find((b) => /close/i.test(b.getAttribute('aria-label') || b.title || b.textContent || ''));
      if (btn) btn.click();
    });
  }
  await page.waitForTimeout(200);
  if (await page.locator('.workspace-modal:not(.shortcuts-modal)').count()) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }
}

function settingsPad(page) {
  return page.evaluate(() => {
    const modal = document.querySelector('.workspace-modal:not(.shortcuts-modal)');
    const rows = [...modal.querySelectorAll('.workspace-toggle, .workspace-select, .pc-header-tools-row, .pc-language-row, .pc-quick-tools-row, .pc-quick-order-row, .pc-pencil-toggle')].filter((el) => {
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && box.height >= 8 && box.width >= 8;
    });
    const cramped = rows.filter((el) => {
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return box.height < 44 || parseFloat(cs.paddingLeft) < 12;
    }).map((el) => (el.textContent || '').trim().slice(0, 32));
    const visible = rows.filter((el) => {
      const box = el.getBoundingClientRect();
      const modalBox = modal.getBoundingClientRect();
      const clip = (el.closest('.pc-quick-order, .pc-quick-tools-list, .pc-language-list') || modal).getBoundingClientRect();
      return box.height > 8 && box.bottom > modalBox.top && box.top < modalBox.bottom && box.bottom > clip.top + 2 && box.top < clip.bottom - 2 && box.bottom > 0 && box.top < innerHeight;
    });
    const overlaps = [];
    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        const a = visible[i].getBoundingClientRect();
        const b = visible[j].getBoundingClientRect();
        if (visible[i].contains(visible[j]) || visible[j].contains(visible[i])) continue;
        if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
          overlaps.push((visible[i].textContent || '').trim().slice(0, 20));
        }
      }
    }
    return { cramped, overlaps, rows: rows.length };
  });
}

async function audit(viewport, theme) {
  const page = await editor(viewport, theme);
  const tag = theme + '-' + viewport.width;
  const header = await page.evaluate(() => {
    const tabs = document.querySelector('.toolbar-workspace-tabs');
    const lang = document.querySelector('.toolbar-title-row .language-switch');
    const hold = document.querySelector('.pc-quick-hold');
    return {
      tabsHidden: !tabs || getComputedStyle(tabs).display === 'none',
      langHidden: !lang || getComputedStyle(lang).opacity === '0' || lang.getBoundingClientRect().width <= 2,
      holdHidden: !hold || hold.hidden || getComputedStyle(hold).display === 'none',
      editor: [...document.querySelectorAll('.toolbar-title-row button, .toolbar-title-row span')].some((el) => /3D EDITOR|SKETCH/.test((el.textContent || '').trim()) && el.getBoundingClientRect().width > 8)
    };
  });
  check(tag + ' removes 3D Editor and Sketch header buttons', header.tabsHidden && !header.editor, JSON.stringify(header));
  check(tag + ' hides the top-right EN selector', header.langHidden, JSON.stringify(header));
  check(tag + ' hides the hold button while Apple Pencil is off', header.holdHidden, JSON.stringify(header));

  await addBox(page);
  const lift = await page.evaluate(() => {
    const el = document.querySelector('.transform-handle.height-lift');
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      w: box.width, h: box.height,
      borderBottom: cs.borderBottomWidth,
      visible: box.width >= 10 && box.height >= 10 && parseFloat(cs.borderBottomWidth) >= 10 && cs.visibility !== 'hidden' && cs.opacity !== '0'
    };
  });
  check(tag + ' selected object shows the Z-lift grab handle', lift.visible, JSON.stringify(lift));

  if (theme === 'light' && viewport.width === 1440) {
    await page.screenshot({ path: '/opt/cursor/artifacts/v1017-z-lift-header.png' });
  }

  await page.locator('.pc-header-settings').click();
  await page.waitForSelector('.workspace-settings-nav');
  await page.waitForTimeout(200);
  const nav = await page.evaluate(() => [...document.querySelectorAll('.workspace-settings-nav button')].map((b) => b.textContent.trim()));
  check(tag + ' Settings includes Language and Apple Pencil', nav.includes('Language') && nav.includes('Apple Pencil'), nav.join(','));

  for (const name of nav) {
    const btn = page.locator('.workspace-settings-nav button', { hasText: name }).first();
    if (await btn.count()) {
      await btn.click();
      await page.waitForTimeout(80);
      const pad = await settingsPad(page);
      check(tag + ' ' + name + ' rows keep padding and stay separate', pad.cramped.length === 0 && pad.overlaps.length === 0, JSON.stringify(pad));
    }
  }

  await page.locator('[data-pc-lang-nav]').click();
  await page.waitForTimeout(150);
  check(tag + ' Language page lists languages', await page.locator('.pc-language-row').count() >= 10);
  if (theme === 'light' && viewport.width === 1440) {
    await page.screenshot({ path: '/opt/cursor/artifacts/v1017-settings-language.png' });
  }
  await page.locator('.pc-language-row[data-pc-lang="de"]').click();
  await page.waitForTimeout(700);
  check(tag + ' Language selector switches the app language', await page.evaluate(() => document.documentElement.lang === 'de' && localStorage.getItem('layerling.language') === 'de'));
  await page.locator('[data-pc-lang-nav]').click();
  await page.waitForTimeout(100);
  await page.locator('.pc-language-row[data-pc-lang="en"]').click();
  await page.waitForTimeout(700);

  await page.locator('[data-pc-pencil-nav]').click();
  await page.waitForTimeout(150);
  check(tag + ' Quick Menu picker lists default actions', await page.locator('.pc-quick-tools-row[data-pc-quick-tool="undo"]').count() === 1);
  await page.locator('.pc-quick-tools-search').fill('align');
  await page.waitForTimeout(80);
  const filtered = await page.evaluate(() => [...document.querySelectorAll('.pc-quick-tools-row')].map((r) => r.dataset.pcQuickTool));
  check(tag + ' Quick Menu filter narrows the list', filtered.length >= 1 && filtered.every((k) => /align/i.test(k) || k === 'mateFaces'), filtered.join(','));
  await page.locator('.pc-quick-tools-search').fill('');
  await page.locator('.pc-quick-tools-row[data-pc-quick-tool="copy"]').click();
  await page.waitForTimeout(80);
  check(tag + ' Quick Menu customization persists', await page.evaluate(() => JSON.parse(localStorage.getItem('printcaddy.quickMenu') || '[]').includes('copy')));
  await page.locator('.pc-quick-tools-reset').click();
  await page.waitForTimeout(80);
  check(tag + ' Quick Menu reset restores defaults', await page.evaluate(() => {
    const keys = JSON.parse(localStorage.getItem('printcaddy.quickMenu') || '[]');
    return keys.includes('undo') && !keys.includes('copy');
  }));

  if (theme === 'light' && viewport.width === 1440) {
    await page.locator('[data-pc-pencil-toggle]').check();
    await page.waitForTimeout(100);
    await page.screenshot({ path: '/opt/cursor/artifacts/v1017-settings-apple-pencil.png' });
  } else {
    await page.locator('[data-pc-pencil-toggle]').check();
  }
  await closeSettings(page);
  check(tag + ' Settings closes before the hold-button check', await page.locator('.workspace-modal:not(.shortcuts-modal)').count() === 0);
  check(tag + ' Apple Pencil toggle shows the hold button', await page.locator('.pc-quick-hold').isVisible());
  const holdFace = await page.evaluate(() => {
    const hold = document.querySelector('.pc-quick-hold');
    if (!hold) return { missing: true };
    const text = (hold.textContent || '').trim();
    return {
      label: hold.getAttribute('aria-label'),
      text,
      svg: hold.querySelectorAll('svg').length,
      plus: text === '+' || hold.innerHTML.includes('+') || !!hold.querySelector('svg')
    };
  });
  check(tag + ' hold button face is blank and keeps its aria-label', holdFace.label === 'Quick Menu' && holdFace.text === '' && holdFace.svg === 0 && !holdFace.plus, JSON.stringify(holdFace));

  const hold = page.locator('.pc-quick-hold');
  const box = await hold.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(250);
  const menu = await page.evaluate(() => {
    const el = document.querySelector('.pc-quick-menu');
    const path = document.querySelector('.pc-quick-arc-track');
    const box = el.getBoundingClientRect();
    const nodes = [...el.querySelectorAll('.pc-quick-slot')];
    const slots = nodes.map((slot) => {
      const r = slot.getBoundingClientRect();
      const label = slot.querySelector('span');
      return {
        key: slot.dataset.pcQuick,
        aria: slot.getAttribute('aria-label'),
        label: (label && label.textContent || '').trim(),
        svg: slot.querySelectorAll('svg').length,
        icon: (() => {
          const icon = slot.querySelector('svg');
          if (!icon) return 0;
          const box = icon.getBoundingClientRect();
          return Math.round(Math.min(box.width, box.height));
        })(),
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2),
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        upright: Math.abs(new DOMMatrix(getComputedStyle(slot).transform).b) < 0.05
      };
    });
    const svg = document.querySelector('.pc-quick-arc');
    const svgBox = svg.getBoundingClientRect();
    const radius = Number(el.dataset.arcRadius || 0);
    const arcCx = svgBox.left + Number(el.dataset.arcCx || 0) * (svgBox.width / Math.max(1, svg.viewBox.baseVal.width));
    const arcCy = svgBox.top + Number(el.dataset.arcCy || 0) * (svgBox.height / Math.max(1, svg.viewBox.baseVal.height));
    const stroke = Number(el.dataset.arcStroke || 0);
    const onArc = slots.map((slot) => {
      const dist = Math.hypot(slot.x - arcCx, slot.y - arcCy);
      return {
        key: slot.key,
        dist: Math.round(dist * 10) / 10,
        delta: Math.round(Math.abs(dist - radius) * 10) / 10,
        insideTrack: slot.y >= svgBox.top - 1 && slot.y <= svgBox.bottom + 1 && Math.abs(dist - radius) <= 6
      };
    });
    const pathMid = (() => {
      if (!path) return null;
      const len = path.getTotalLength();
      const p = path.getPointAtLength(len / 2);
      const ctm = path.getScreenCTM();
      return { x: ctm.a * p.x + ctm.c * p.y + ctm.e, y: ctm.b * p.x + ctm.d * p.y + ctm.f };
    })();
    const mid = slots[Math.floor(slots.length / 2)];
    const overlaps = [];
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        if (a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2) {
          overlaps.push(a.key + '/' + b.key);
        }
      }
    }
    return {
      open: el.classList.contains('is-open'),
      cx: Math.round(box.left + box.width / 2),
      cy: Math.round(box.top + box.height / 2),
      path: path && path.getAttribute('d'),
      cap: path && path.getAttribute('stroke-linecap'),
      sweep: Number(el.dataset.arcSweep || 0),
      scrim: !!document.querySelector('.pc-quick-backdrop.is-open'),
      inspectorClear: (() => {
        const inspector = document.querySelector('.shape-inspector');
        if (!inspector) return true;
        const ib = inspector.getBoundingClientRect();
        return slots.every((s) => s.x + 28 < ib.left);
      })(),
      slots,
      convex: !!(mid && slots.length >= 3 && mid.y < slots[0].y - 6 && mid.y < slots[slots.length - 1].y - 6),
      spreadX: slots.length ? Math.max(...slots.map((s) => s.x)) - Math.min(...slots.map((s) => s.x)) : 0,
      icons: slots.every((s) => s.svg === 1 && s.icon >= 26 && s.label && s.aria && s.upright),
      overlaps,
      onArc,
      pathMidY: pathMid && Math.round(pathMid.y),
      trackTop: Math.round(svgBox.top),
      trackBottom: Math.round(svgBox.bottom),
      stroke
    };
  });
  check(tag + ' tapping the button opens a centered Quick Menu', menu.open && Math.abs(menu.cx - viewport.width / 2) < 40 && Math.abs(menu.cy - viewport.height / 2) < 80, JSON.stringify({ cx: menu.cx, cy: menu.cy, open: menu.open }));
  check(tag + ' Quick Menu is a centered convex arc', !!menu.path && menu.path.includes('A ') && menu.cap === 'round' && menu.sweep >= 75 && menu.sweep <= 95 && menu.convex && menu.spreadX > 220 && menu.scrim && menu.inspectorClear, JSON.stringify({ path: menu.path, sweep: menu.sweep, convex: menu.convex, spreadX: menu.spreadX, scrim: menu.scrim, inspectorClear: menu.inspectorClear }));
  check(tag + ' every arc slot has an SVG icon and a short label', menu.icons && menu.slots.length >= 2 && menu.overlaps.length === 0, JSON.stringify({ slots: menu.slots, overlaps: menu.overlaps }));
  check(tag + ' every slot sits on the frosted arc centerline', menu.onArc.every((s) => s.insideTrack && s.delta <= 6) && menu.pathMidY < menu.slots[0].y && menu.path.includes(' 0 0 1 '), JSON.stringify({ onArc: menu.onArc, pathMidY: menu.pathMidY, firstY: menu.slots[0].y, path: menu.path, trackTop: menu.trackTop, trackBottom: menu.trackBottom }));
  if (await page.locator('.pc-quick-slot[data-pc-quick="more"]').count()) {
    await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
    await page.waitForTimeout(80);
  }
  const labels = await page.evaluate(() => [...document.querySelectorAll('.pc-quick-menu [data-pc-quick]')].map((el) => el.getAttribute('aria-label') || '').filter((name) => name && name !== 'More'));
  check(tag + ' Quick Menu shows the default actions', ['Undo', 'Redo', 'Delete', 'Duplicate', 'Group', 'Ungroup', 'Add shape', 'Align', 'Hide selected'].every((name) => labels.includes(name)), labels.join(','));

  if (theme === 'light' && viewport.width === 1440) {
    if (await page.locator('.pc-quick-overflow.is-open').count()) {
      await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
      await page.waitForTimeout(60);
    }
    await page.screenshot({ path: '/opt/cursor/artifacts/v1017-arc-quick-menu-light-icons.png' });
    await page.screenshot({ path: '/opt/cursor/artifacts/v1017-arc-quick-menu-light.png' });
  }
  if (theme === 'dark' && viewport.width === 1024) {
    if (await page.locator('.pc-quick-overflow.is-open').count()) {
      await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
      await page.waitForTimeout(60);
    }
    await page.screenshot({ path: '/opt/cursor/artifacts/v1017-arc-quick-menu-dark-ipad.png' });
  }

  await page.waitForTimeout(250);
  check(tag + ' Quick Menu stays open after the tap ends', await page.locator('.pc-quick-menu.is-open').count() === 1);

  await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="undo"]').click());
  await page.waitForTimeout(250);
  check(tag + ' choosing a Quick Menu action dismisses the menu', await page.locator('.pc-quick-menu.is-open').count() === 0);

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(tag + ' Escape closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('.pc-quick-backdrop').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7 })));
  await page.waitForTimeout(200);
  check(tag + ' clicking outside the arc closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  check(tag + ' tapping the button again closes the Quick Menu', await page.locator('.pc-quick-menu.is-open').count() === 0);

  await page.locator('.pc-header-settings').click();
  await page.locator('[data-pc-pencil-nav]').click();
  await page.locator('.pc-quick-tools-row[data-pc-quick-tool="copy"]').click();
  await closeSettings(page);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(200);
  if (await page.locator('.pc-quick-slot[data-pc-quick="more"]').count()) {
    await page.evaluate(() => document.querySelector('.pc-quick-slot[data-pc-quick="more"]').click());
    await page.waitForTimeout(80);
  }
  check(tag + ' Settings customization appears on the arc', await page.locator('.pc-quick-menu [data-pc-quick="copy"]').count() === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.locator('.pc-header-settings').click();
  await page.locator('[data-pc-pencil-nav]').click();
  await page.locator('.pc-quick-tools-reset').click();
  await closeSettings(page);

  await page.locator('.pc-header-settings').click();
  await page.locator('[data-pc-pencil-nav]').click();
  await page.locator('[data-pc-pencil-toggle]').uncheck();
  await closeSettings(page);
  check(tag + ' turning Apple Pencil off hides the hold button', await page.locator('.pc-quick-hold').isHidden());
  check(tag + ' page errors', page._errors.length === 0, page._errors.join(' | '));
  await page.context().close();
}

await audit({ width: 1440, height: 900 }, 'light');
await audit({ width: 1024, height: 768 }, 'light');
await audit({ width: 1440, height: 900 }, 'dark');
await audit({ width: 1024, height: 768 }, 'dark');

const versionPage = await browser.newPage();
await versionPage.goto(BASE, { waitUntil: 'domcontentloaded' });
const versionInfo = await versionPage.evaluate(async () => fetch('/version.json', { cache: 'no-store' }).then((r) => r.json()));
check('version.json is 1.0.18', versionInfo.version === '1.0.18' && versionInfo.build === '202612262130-v1018', JSON.stringify(versionInfo));
await versionPage.close();

await browser.close();
console.log(process.exitCode ? 'failed' : 'all passed');
