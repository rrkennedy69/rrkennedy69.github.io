/* Progress for load/save, and a guard so an older copy on this device cannot
 * silently replace a newer Google Drive copy. No new OAuth client. */
(function (root) {
  'use strict';
  var LEDGER = 'printcad.sync.ledger';
  var PROJECTS = 'layerling.projects';
  var EPS = 1;

  function num() {
    for (var i = 0; i < arguments.length; i++) {
      var v = Number(arguments[i]);
      if (isFinite(v)) return v;
    }
    return 0;
  }
  function toU8(data) {
    if (!data) return new Uint8Array(0);
    if (typeof Uint8Array !== 'undefined' && data instanceof Uint8Array) return data;
    if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (typeof data === 'string') {
      if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(data);
      var out = new Uint8Array(data.length);
      for (var i = 0; i < data.length; i++) out[i] = data.charCodeAt(i) & 255;
      return out;
    }
    return new Uint8Array(0);
  }
  function hashBytes(data) {
    var bytes = toU8(data);
    var h1 = 0x811c9dc5, h2 = 0x811c9dc5;
    for (var i = 0; i < bytes.length; i++) {
      h1 = Math.imul(h1 ^ bytes[i], 0x01000193);
      h2 = Math.imul(h2 ^ bytes[bytes.length - 1 - i], 0x01000193);
    }
    return (bytes.length >>> 0).toString(16) + ':' + (h1 >>> 0).toString(16) + ':' + (h2 >>> 0).toString(16);
  }
  function formatWhen(ms) {
    var n = Number(ms);
    if (!n || !isFinite(n)) return 'Unknown time';
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
      }).format(new Date(n));
    } catch (e) {
      try { return new Date(n).toString(); } catch (e2) { return 'Unknown time'; }
    }
  }
  function countPhrase(n) {
    if (n == null || n === '' || !isFinite(Number(n))) return 'Object count unavailable';
    n = Number(n);
    return n === 1 ? '1 object' : n + ' objects';
  }

  /* local is {updatedAt}. remote is {lastModified}. rec is the last acknowledged pair. */
  function classify(local, remote, rec) {
    if (!remote) return 'same';
    var L = num(local && local.updatedAt);
    var R = num(remote && remote.lastModified);
    if (rec && rec.diverged) return 'conflict';
    if (rec && (rec.local || rec.remote)) {
      var localDirty = L > num(rec.local) + EPS;
      var remoteDirty = R > num(rec.remote) + EPS;
      if (localDirty && remoteDirty) return 'conflict';
      if (remoteDirty && !localDirty) return 'stale';
      if (localDirty && !remoteDirty) return 'local-newer';
      if (Math.abs(L - R) <= EPS) return 'same';
    }
    if (Math.abs(L - R) <= EPS) return 'same';
    if (R > L) return 'stale';
    if (L > R) return 'local-newer';
    return 'conflict';
  }
  /* 'allow' uploads. 'refuse-silent' drops an unchanged stale save.
   * 'refuse-conflict' needs the person to pick a copy. */
  function decideUpload(rec, info) {
    info = info || {};
    if (!rec) return 'allow';
    if (rec.allowUpload) return 'allow';
    var h = info.hash || '';
    if (rec.diverged) {
      if (rec.hash && h && h === rec.hash) return 'refuse-silent';
      return 'refuse-conflict';
    }
    var remoteT = num(info.remoteTime);
    if (remoteT && rec.remote && remoteT > num(rec.remote) + EPS) {
      if (rec.hash && h && h === rec.hash) return 'refuse-silent';
      return 'refuse-conflict';
    }
    return 'allow';
  }

  function collectDrawShapes(obj) {
    var out = [];
    function consider(node) {
      if (!node || typeof node !== 'object' || Array.isArray(node)) return;
      var kind = node.kind || node.type;
      if (!kind || kind === 'group' || kind === 'base' || kind === 'offset') return;
      var pos = node.position || {};
      var dims = node.dimensions || {};
      var hasPos = typeof node.x === 'number' || typeof pos.x === 'number' || typeof pos.z === 'number';
      var hasSize = typeof node.width === 'number' || typeof node.height === 'number' || typeof node.size === 'number' || typeof dims.width === 'number' || typeof dims.height === 'number' || typeof dims.depth === 'number';
      if (hasPos || hasSize) out.push(node);
    }
    function walk(node, depth) {
      if (!node || depth > 14) return;
      if (Array.isArray(node)) { for (var i = 0; i < node.length; i++) walk(node[i], depth + 1); return; }
      if (typeof node !== 'object') return;
      consider(node);
      var keys = ['shapes', 'groupedShapes', 'children', 'features', 'groups'];
      for (var k = 0; k < keys.length; k++) if (node[keys[k]]) walk(node[keys[k]], depth + 1);
    }
    walk(obj, 0);
    return out;
  }
  function countObjects(obj) {
    if (!obj || typeof obj !== 'object') return 0;
    if (Array.isArray(obj.shapes)) return obj.shapes.length;
    if (Array.isArray(obj.features) && obj.features.length) {
      var n = 0;
      for (var i = 0; i < obj.features.length; i++) {
        var f = obj.features[i];
        if (f && f.kind !== 'group' && f.type !== 'group') n++;
      }
      return n;
    }
    return collectDrawShapes(obj).length;
  }

  function readZip(u8) {
    var entries = [];
    var i = 0;
    while (i + 30 <= u8.length) {
      var sig = (u8[i]) | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24);
      if (sig !== 0x04034b50) break;
      var flags = u8[i + 6] | (u8[i + 7] << 8);
      var method = u8[i + 8] | (u8[i + 9] << 8);
      var compSize = (u8[i + 18]) | (u8[i + 19] << 8) | (u8[i + 20] << 16) | (u8[i + 21] << 24);
      if ((flags & 8) && !compSize) break;
      var nameLen = u8[i + 26] | (u8[i + 27] << 8);
      var extraLen = u8[i + 28] | (u8[i + 29] << 8);
      var nameStart = i + 30;
      var name = '';
      try { name = new TextDecoder().decode(u8.subarray(nameStart, nameStart + nameLen)); }
      catch (e) { name = ''; }
      var dataStart = nameStart + nameLen + extraLen;
      var comp = compSize >>> 0;
      entries.push({ name: name, method: method, data: u8.subarray(dataStart, dataStart + comp) });
      i = dataStart + comp;
    }
    return entries;
  }
  function inflateRaw(data) {
    if (typeof DecompressionStream !== 'undefined' && typeof Response !== 'undefined') {
      var ds = new DecompressionStream('deflate-raw');
      var stream = new Blob([data]).stream().pipeThrough(ds);
      return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
    }
    return new Promise(function (ok, no) {
      try {
        var zlib = typeof require === 'function' ? require('zlib') : null;
        if (!zlib) throw new Error('no inflate');
        ok(new Uint8Array(zlib.inflateRawSync(Buffer.from(data))));
      } catch (e) { no(e); }
    });
  }
  function projectJsonFromBytes(bytes) {
    var u8 = toU8(bytes);
    if (!u8.length) return Promise.resolve(null);
    var preview = '';
    try { preview = new TextDecoder().decode(u8.subarray(0, Math.min(80, u8.length))).trim(); }
    catch (e) { preview = ''; }
    if (preview.charAt(0) === '{') {
      try { return Promise.resolve(JSON.parse(new TextDecoder().decode(u8))); }
      catch (e2) { return Promise.resolve(null); }
    }
    var entries = readZip(u8);
    var entry = null;
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].name === 'project.json' || /project\.json$/.test(entries[i].name)) entry = entries[i];
    }
    if (!entry) return Promise.resolve(null);
    var rawP = entry.method === 0 ? Promise.resolve(entry.data) : inflateRaw(entry.data);
    return rawP.then(function (raw) {
      try { return JSON.parse(new TextDecoder().decode(raw)); }
      catch (e) { return null; }
    }).catch(function () { return null; });
  }

  function clampByte(n) { return Math.max(0, Math.min(255, n | 0)); }
  function shade(color, amt) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(color || ''));
    if (!m) return color || '#d4845a';
    var n = parseInt(m[1], 16);
    return 'rgb(' + clampByte((n >> 16) + amt) + ',' + clampByte(((n >> 8) & 255) + amt) + ',' + clampByte((n & 255) + amt) + ')';
  }
  function toBox(s) {
    if (!s || typeof s !== 'object') return null;
    var p = s.position || {};
    var d = s.dimensions || {};
    var w = num(d.width, s.width, s.size, 12) || 12;
    var dep = num(d.depth, s.depth, s.size, 12) || 12;
    var h = num(d.height, s.height, s.size, 12) || 12;
    return {
      x: num(s.x, p.x, 0), z: num(s.z, p.z, 0), y: num(s.elevation, p.elevation, s.y, 0),
      w: w, d: dep, h: h, color: typeof s.color === 'string' ? s.color : '#d4845a', hole: !!s.hole
    };
  }
  /* Offscreen plate picture. Stored thumbnails are preferred when we have them. */
  function renderThumbnail(shapes) {
    if (typeof document === 'undefined') return '';
    var canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 240;
    var g = canvas.getContext('2d');
    if (!g) return '';
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, 360, 240);
    var boxes = [];
    (shapes || []).forEach(function (s) { var b = toBox(s); if (b) boxes.push(b); });
    var minX = 0, maxX = 220, minZ = 0, maxZ = 220, maxH = 30;
    if (boxes.length) {
      minX = Infinity; maxX = -Infinity; minZ = Infinity; maxZ = -Infinity; maxH = 1;
      boxes.forEach(function (b) {
        minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x + b.w);
        minZ = Math.min(minZ, b.z); maxZ = Math.max(maxZ, b.z + b.d);
        maxH = Math.max(maxH, b.y + b.h);
      });
      minX -= 8; minZ -= 8; maxX += 8; maxZ += 8;
    }
    var spanX = Math.max(20, maxX - minX), spanZ = Math.max(20, maxZ - minZ);
    var scale = Math.min(180 / spanX, 120 / spanZ, 90 / Math.max(maxH, 20));
    function iso(x, z, y) {
      var X = (x - minX) * scale, Z = (z - minZ) * scale, Y = y * scale;
      return { x: 78 + (X - Z) * 0.86, y: 168 + (X + Z) * 0.42 - Y };
    }
    function poly(pts, fill) {
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = 'rgba(138,152,166,.9)';
      g.lineWidth = 1;
      g.stroke();
    }
    poly([iso(minX, minZ, 0), iso(maxX, minZ, 0), iso(maxX, maxZ, 0), iso(minX, maxZ, 0)], '#e7e1d6');
    g.strokeStyle = 'rgba(138,152,166,.45)';
    var step = Math.max(10, Math.round(spanX / 8));
    for (var gx = Math.ceil(minX / step) * step; gx < maxX; gx += step) {
      var a = iso(gx, minZ, 0), b = iso(gx, maxZ, 0);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    for (var gz = Math.ceil(minZ / step) * step; gz < maxZ; gz += step) {
      var c = iso(minX, gz, 0), d = iso(maxX, gz, 0);
      g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(d.x, d.y); g.stroke();
    }
    boxes.sort(function (a, b) { return (a.x + a.z) - (b.x + b.z); });
    boxes.forEach(function (b) {
      var x = b.x, z = b.z, y = b.y, w = b.w, dep = b.d, h = b.h;
      var p = [iso(x, z, y), iso(x + w, z, y), iso(x + w, z + dep, y), iso(x, z + dep, y), iso(x, z, y + h), iso(x + w, z, y + h), iso(x + w, z + dep, y + h), iso(x, z + dep, y + h)];
      function face(ix, col) { poly([p[ix[0]], p[ix[1]], p[ix[2]], p[ix[3]]], col); }
      var base = b.hole ? '#b9b3aa' : (b.color || '#d4845a');
      face([0, 1, 5, 4], shade(base, -18));
      face([1, 2, 6, 5], shade(base, -34));
      face([4, 5, 6, 7], shade(base, 18));
    });
    try { return canvas.toDataURL('image/png'); } catch (e) { return ''; }
  }

  /* ---------- activity bar ---------- */
  var tasks = {};
  var savedTimer = null;
  var barEl = null;
  function ensureBar() {
    if (typeof document === 'undefined') return null;
    if (barEl && barEl.isConnected) return barEl;
    barEl = document.getElementById('pc-activity');
    if (barEl) return barEl;
    if (!document.body) return null; // Loaded in <head>: DOMContentLoaded adds the bar.
    barEl = document.createElement('div');
    barEl.id = 'pc-activity';
    barEl.className = 'pc-activity';
    barEl.setAttribute('data-testid', 'pc-activity');
    barEl.setAttribute('data-mode', 'idle');
    barEl.hidden = true;
    barEl.innerHTML = '<div class="pc-activity-track" aria-hidden="true"><div class="pc-activity-bar"></div></div><p class="pc-activity-label" role="status" aria-live="polite" data-testid="pc-activity-label"></p>';
    (document.body || document.documentElement).appendChild(barEl);
    return barEl;
  }
  function currentTask() {
    var best = null, bestId = null;
    Object.keys(tasks).forEach(function (id) {
      if (!best || tasks[id].t >= best.t) { best = tasks[id]; bestId = id; }
    });
    return best ? { id: bestId, task: best } : null;
  }
  function paint() {
    var el = ensureBar();
    if (!el) return;
    clearTimeout(savedTimer);
    var cur = currentTask();
    if (!cur) { el.hidden = true; el.setAttribute('data-mode', 'idle'); return; }
    el.hidden = false;
    var label = el.querySelector('.pc-activity-label');
    var bar = el.querySelector('.pc-activity-bar');
    if (label) label.textContent = cur.task.label || '';
    if (typeof cur.task.progress === 'number') {
      el.setAttribute('data-mode', 'determinate');
      if (bar) bar.style.width = Math.max(2, Math.min(100, cur.task.progress * 100)) + '%';
    } else {
      el.setAttribute('data-mode', 'indeterminate');
      if (bar) bar.style.width = '';
    }
  }
  function showSaved(label) {
    var el = ensureBar();
    if (!el) return;
    el.hidden = false;
    el.setAttribute('data-mode', 'saved');
    var lab = el.querySelector('.pc-activity-label');
    var bar = el.querySelector('.pc-activity-bar');
    if (lab) lab.textContent = label || 'Saved';
    if (bar) bar.style.width = '100%';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(function () { if (!currentTask()) paint(); }, 1300);
  }
  function begin(id, label, progress) {
    tasks[id] = { label: label || 'Loading project…', progress: typeof progress === 'number' ? progress : null, t: Date.now(), token: {} };
    paint();
  }
  function update(id, progress, label) {
    if (!tasks[id]) return begin(id, label || 'Loading project…', progress);
    if (typeof progress === 'number') tasks[id].progress = progress;
    if (label) tasks[id].label = label;
    tasks[id].t = Date.now();
    paint();
  }
  function end(id, opts) {
    var task = tasks[id];
    opts = opts || {};
    if (!task) { if (opts.saved) showSaved(opts.label || 'Saved'); return; }
    var token = task.token;
    var wait = Math.max(0, 280 - (Date.now() - task.t));
    setTimeout(function () {
      if (!tasks[id] || tasks[id].token !== token) return;
      delete tasks[id];
      if (opts.saved && !currentTask()) showSaved(opts.label || 'Saved');
      else paint();
    }, wait);
  }
  var Activity = { begin: begin, update: update, end: end };

  function readLedger() {
    try {
      var o = JSON.parse(root.localStorage.getItem(LEDGER) || '{}');
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  }
  function writeLedger(all) {
    try { root.localStorage.setItem(LEDGER, JSON.stringify(all)); } catch (e) {}
  }
  function remember(id, patch) {
    var all = readLedger();
    var prev = all[id] || {};
    var next = {
      local: patch.local != null ? num(patch.local) : num(prev.local),
      remote: patch.remote != null ? num(patch.remote) : num(prev.remote),
      hash: patch.hash != null ? String(patch.hash) : (prev.hash || ''),
      diverged: patch.diverged != null ? !!patch.diverged : !!prev.diverged,
      allowUpload: patch.allowUpload != null ? !!patch.allowUpload : !!prev.allowUpload,
      pending: patch.pending != null ? String(patch.pending) : (prev.pending || '')
    };
    all[id] = next;
    writeLedger(all);
    return next;
  }
  function readProjects() {
    try {
      var raw = JSON.parse(root.localStorage.getItem(PROJECTS) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function readProject(id) {
    var list = readProjects();
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    try {
      var app = root.PrintCADApp;
      if (app && app.listDesigns) {
        var hit = app.listDesigns().filter(function (d) { return d.id === id; })[0];
        if (hit) return hit;
      }
    } catch (e) {}
    return null;
  }
  function signedIn() {
    try { return !!(root.PrintCADSync && root.PrintCADSync.isSignedIn && root.PrintCADSync.isSignedIn()); }
    catch (e) { return false; }
  }
  function lastModFile(f) {
    if (!f) return 0;
    try { if (root.PrintCADDriveMerge && root.PrintCADDriveMerge.lastMod) return root.PrintCADDriveMerge.lastMod(f); } catch (e) {}
    var p = f.appProperties && Number(f.appProperties.lastModified);
    if (p > 0) return p;
    var t = Date.parse(f.modifiedTime);
    return isNaN(t) ? 0 : t;
  }
  function designIdOf(f) {
    try { if (root.PrintCADDriveMerge && root.PrintCADDriveMerge.designId) return root.PrintCADDriveMerge.designId(f); } catch (e) {}
    return (f.appProperties && f.appProperties.designId) || null;
  }
  function engine() {
    if (root.PrintCADDrive && root.PrintCADDrive.engine) return root.PrintCADDrive.engine();
    return Promise.reject(new Error('Drive is not ready'));
  }
  function findRemote(id) {
    if (typeof root.__PC_SYNC_REMOTE_LOOKUP === 'function') return Promise.resolve(root.__PC_SYNC_REMOTE_LOOKUP(id));
    return engine().then(function (E) { return E.listLive(); }).then(function (L) {
      var files = (L && L.files) || [];
      var designs = files.filter(function (f) {
        if (designIdOf(f) !== id) return false;
        var kind = f.appProperties && f.appProperties.kind;
        return kind === 'design' || /\.lyl$/.test(f.name || '');
      });
      if (!designs.length) return null;
      designs.sort(function (a, b) { return lastModFile(b) - lastModFile(a); });
      var file = designs[0];
      var props = file.appProperties || {};
      var thumbName = String(file.name || '').replace(/\.lyl$/, '.png');
      var thumb = files.filter(function (f) {
        var kind = f.appProperties && f.appProperties.kind;
        return kind === 'thumb' || /\.png$/.test(f.name || '');
      }).filter(function (f) {
        var own = f.appProperties && f.appProperties.designId;
        return own ? own === id : f.name === thumbName;
      })[0] || null;
      var count = props.objectCount != null && props.objectCount !== '' ? Number(props.objectCount) : null;
      return {
        file: file, all: files, lastModified: lastModFile(file), name: props.name || file.name,
        contentHash: props.contentHash || '', objectCount: isFinite(count) ? count : null, thumb: thumb
      };
    });
  }
  function refuseUpload(info) {
    info = info || {};
    var rec = readLedger()[info.id];
    var h = '';
    try { if (info.bytes) h = hashBytes(info.bytes); } catch (e) {}
    if (!h && info.hash) h = info.hash;
    return decideUpload(rec, { hash: h, remoteTime: info.remoteTime }) !== 'allow';
  }
  function blockRemoteOverwrite(id) {
    var rec = readLedger()[id];
    return !!(rec && rec.diverged && !rec.allowUpload);
  }
  var promptedAt = {};
  function onUploadRefused(info) {
    info = info || {};
    var rec = readLedger()[info.id];
    var h = '';
    try { if (info.bytes) h = hashBytes(info.bytes); } catch (e) {}
    if (decideUpload(rec, { hash: h, remoteTime: info.remoteTime }) !== 'refuse-conflict') return;
    if (Date.now() - (promptedAt[info.id] || 0) < 12000) return;
    promptedAt[info.id] = Date.now();
    var local = readProject(info.id) || { id: info.id, name: info.name, updatedAt: rec && rec.local, shapes: null };
    findRemote(info.id).then(function (remote) {
      if (!remote) return;
      if (info.bytes && !remote.bytes) remote.bytes = info.bytes;
      return prepareViews(local, remote).then(function (views) {
        showConflict(views, function (choice) {
          if (!choice) return;
          applyChoice(local, remote, views, choice).catch(function (err) { showError(err); });
        });
      });
    }).catch(function () {});
  }
  function noteUploaded(info) {
    if (!info || !info.id) return;
    remember(info.id, {
      local: num(info.localTime) || num(info.remoteTime),
      remote: num(info.remoteTime),
      hash: info.hash || '',
      diverged: false,
      allowUpload: false,
      pending: ''
    });
  }

  function goHome() {
    try { if (root.location && root.location.search) root.history.replaceState(null, '', '/'); } catch (e) {}
  }
  function syncDown(local, remote) {
    return engine().then(function (E) { return E.restoreFiles([remote.file], remote.all || [remote.file], { force: true }); }).then(function (res) {
      // Never call this copy synced when the synced version did not replace it: the next save would write over it in Drive.
      if (!res || !(res.updated || res.added)) throw new Error('The synced version could not be loaded, so nothing was changed. Try again.');
      remember(local.id, { local: remote.lastModified, remote: remote.lastModified, hash: remote.contentHash || '', diverged: false, allowUpload: false, pending: '' });
      return res;
    });
  }
  function localBytes(id) {
    try {
      var app = root.PrintCADApp;
      if (app && app.designBytes) return Promise.resolve(app.designBytes(id));
    } catch (e) {}
    return Promise.resolve(null);
  }
  function saveCopy(bytes, updatedAt) {
    var app = root.PrintCADApp;
    if (!app || !app.upsertDesign) return Promise.reject(new Error('The start page is not ready'));
    var id = 'project-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
    var u8 = toU8(bytes);
    return Promise.resolve(app.upsertDesign({ id: id, bytes: u8, updatedAt: updatedAt || Date.now() }));
  }
  function thumbFromBytes(bytes, fallback) {
    if (fallback) return Promise.resolve(fallback);
    if (!bytes) return Promise.resolve(renderThumbnail([]));
    return projectJsonFromBytes(bytes).then(function (json) {
      return renderThumbnail(collectDrawShapes(json || {}));
    }).catch(function () { return renderThumbnail([]); });
  }
  function countFromBytes(bytes, fallback) {
    if (fallback != null && isFinite(Number(fallback))) return Promise.resolve(Number(fallback));
    if (!bytes) return Promise.resolve(null);
    return projectJsonFromBytes(bytes).then(function (json) { return json ? countObjects(json) : null; }).catch(function () { return null; });
  }
  function blobUrl(id) {
    return root.PrintCADSync.load(id, 'blob').then(function (b) { return root.URL.createObjectURL(b); });
  }
  function cloudBytes(remote) {
    if (remote && remote.bytes) return Promise.resolve(toU8(remote.bytes));
    if (remote && remote.file && root.PrintCADSync) return root.PrintCADSync.load(remote.file.id, 'arraybuffer').then(function (b) { return new Uint8Array(b); });
    return Promise.resolve(null);
  }
  function prepareViews(local, remote) {
    begin('conflict-prep', 'Loading project…');
    var appThumb = '';
    try {
      var appApi = root.PrintCADApp;
      if (local && !local.thumbnailUrl && appApi && appApi.designThumbnail) appThumb = appApi.designThumbnail(local.id);
    } catch (e) { appThumb = ''; }
    var remoteThumb = remote && remote.thumb;
    return Promise.all([
      Promise.resolve(appThumb).then(function (url) { return (local && local.thumbnailUrl) || url || renderThumbnail([]); }).catch(function () { return (local && local.thumbnailUrl) || renderThumbnail([]); }),
      remoteThumb ? blobUrl(remoteThumb.id).catch(function () { return renderThumbnail([]); }) : Promise.resolve(renderThumbnail([]))
    ]).then(function (thumbs) {
      end('conflict-prep');
      return {
        local: { title: 'On this device', name: local.name, when: num(local.updatedAt), count: typeof local.shapes === 'number' ? local.shapes : null, thumb: thumbs[0], bytes: null },
        cloud: { title: 'Synced copy', name: remote.name || local.name, when: remote.lastModified, count: remote.objectCount, thumb: thumbs[1], bytes: null }
      };
    }).catch(function (err) { end('conflict-prep'); throw err; });
  }
  function applyChoice(local, remote, views, choice) {
    var copy = !!choice.copy;
    if (choice.keep === 'cloud') {
      begin('sync-' + local.id, 'Syncing…');
      var copied = copy ? localBytes(local.id).then(function (b) { return b ? saveCopy(b, num(local.updatedAt)) : null; }) : Promise.resolve();
      return copied.then(function () { return syncDown(local, remote); }).then(function (res) {
        end('sync-' + local.id, { saved: true, label: 'Saved' });
        return res;
      }, function (err) { end('sync-' + local.id); throw err; });
    }
    begin('sync-' + local.id, 'Saving to Drive…');
    var upload = localBytes(local.id).then(function (b) {
      if (!b) throw new Error('This device does not hold the content of this design, so nothing was changed.');
      remember(local.id, { local: Date.now(), remote: remote.lastModified, hash: b ? hashBytes(b) : '', diverged: false, allowUpload: true, pending: '' });
      return engine().then(function (E) {
        return E.saveDesign({
          id: local.id, name: local.name, createdAt: local.createdAt, lastModified: Date.now(),
          bytes: toU8(b), force: true, objectCount: views.local.count
        });
      });
    });
    var other = copy ? upload.then(function () { return cloudBytes(remote).then(function (b) { return b ? saveCopy(b, remote.lastModified) : null; }); }) : upload;
    return other.then(function (res) {
      end('sync-' + local.id, { saved: true, label: 'Saved' });
      return res;
    }, function (err) { end('sync-' + local.id); throw err; });
  }

  function el(tag, className) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    return n;
  }
  function closeModal(node) { if (node && node.parentNode) node.parentNode.removeChild(node); }
  function modalShell(testId) {
    var overlay = el('div', 'pc-sync-overlay');
    overlay.setAttribute('data-testid', testId);
    overlay.setAttribute('role', 'presentation');
    var box = el('div', 'pc-sync-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    return { overlay: overlay, box: box };
  }
  function showError(err) {
    if (typeof document === 'undefined') return;
    var ui = modalShell('pc-sync-error');
    var h = el('h2');
    h.id = 'pc-sync-error-title';
    h.textContent = 'Could not sync';
    ui.box.setAttribute('aria-labelledby', h.id);
    var p = el('p', 'pc-sync-sub');
    p.textContent = (err && err.message) ? err.message : String(err || 'Something went wrong');
    var row = el('div', 'pc-sync-actions');
    var close = el('button', 'pc-sync-primary');
    close.type = 'button';
    close.textContent = 'Close';
    close.onclick = function () { closeModal(ui.overlay); };
    row.appendChild(close);
    ui.box.appendChild(h);
    ui.box.appendChild(p);
    ui.box.appendChild(row);
    close.focus();
  }
  function showStale(local, remote, done) {
    var ui = modalShell('pc-stale-dialog');
    var h = el('h2');
    h.id = 'pc-stale-title';
    h.textContent = 'This copy on this device is older than your synced version. Synchronize first?';
    ui.box.setAttribute('aria-labelledby', h.id);
    var sub = el('p', 'pc-sync-sub');
    sub.textContent = 'On this device: ' + formatWhen(local.updatedAt) + '. Synced version: ' + formatWhen(remote.lastModified) + '.';
    var row = el('div', 'pc-sync-actions');
    function choice(name) { closeModal(ui.overlay); done(name); }
    var sync = el('button', 'pc-sync-primary');
    sync.type = 'button';
    sync.setAttribute('data-testid', 'pc-sync-first');
    sync.textContent = 'Sync first (recommended)';
    sync.onclick = function () { choice('sync'); };
    var localBtn = el('button');
    localBtn.type = 'button';
    localBtn.setAttribute('data-testid', 'pc-open-local');
    localBtn.textContent = 'Open local anyway';
    localBtn.onclick = function () { choice('local'); };
    var cancel = el('button');
    cancel.type = 'button';
    cancel.setAttribute('data-testid', 'pc-stale-cancel');
    cancel.textContent = 'Cancel';
    cancel.onclick = function () { choice('cancel'); };
    row.appendChild(sync); row.appendChild(localBtn); row.appendChild(cancel);
    ui.box.appendChild(h); ui.box.appendChild(sub); ui.box.appendChild(row);
    ui.overlay.addEventListener('click', function (e) { if (e.target === ui.overlay) choice('cancel'); });
    function onKey(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); choice('cancel'); } }
    document.addEventListener('keydown', onKey);
    sync.focus();
  }
  function card(view, testId) {
    var cardEl = el('article', 'pc-sync-card');
    var h = el('h3');
    h.textContent = view.title;
    var img = el('img');
    img.alt = 'Build plate, ' + view.title.toLowerCase();
    img.src = view.thumb || renderThumbnail([]);
    var time = el('time');
    time.dateTime = view.when ? new Date(view.when).toISOString() : '';
    time.textContent = formatWhen(view.when);
    var count = el('p', 'pc-sync-count');
    count.textContent = countPhrase(view.count);
    var btn = el('button', 'pc-sync-primary');
    btn.type = 'button';
    btn.setAttribute('data-testid', testId);
    btn.textContent = 'Keep this one';
    cardEl.appendChild(h); cardEl.appendChild(img); cardEl.appendChild(time); cardEl.appendChild(count); cardEl.appendChild(btn);
    return { card: cardEl, button: btn };
  }
  function showConflict(views, done) {
    var ui = modalShell('pc-conflict-dialog');
    var h = el('h2');
    h.id = 'pc-conflict-title';
    h.textContent = 'These two copies both changed. Which one do you want to keep?';
    ui.box.setAttribute('aria-labelledby', h.id);
    var sub = el('p', 'pc-sync-sub');
    sub.textContent = 'Times are shown in your local timezone. Keeping one leaves the other on its side unless you also save a copy.';
    var cards = el('div', 'pc-sync-cards');
    var left = card(views.local, 'pc-keep-local');
    var right = card(views.cloud, 'pc-keep-cloud');
    cards.appendChild(left.card); cards.appendChild(right.card);
    var copyLab = el('label', 'pc-sync-copy');
    var copyBox = el('input');
    copyBox.type = 'checkbox';
    copyBox.setAttribute('data-testid', 'pc-keep-copy');
    var copyText = el('span');
    copyText.textContent = 'Save the other version as a copy';
    copyLab.appendChild(copyBox); copyLab.appendChild(copyText);
    var row = el('div', 'pc-sync-actions');
    var cancel = el('button');
    cancel.type = 'button';
    cancel.setAttribute('data-testid', 'pc-conflict-cancel');
    cancel.textContent = 'Cancel';
    function finish(choice) { closeModal(ui.overlay); done(choice); }
    left.button.onclick = function () { finish({ keep: 'local', copy: copyBox.checked }); };
    right.button.onclick = function () { finish({ keep: 'cloud', copy: copyBox.checked }); };
    cancel.onclick = function () { finish(null); };
    row.appendChild(cancel);
    ui.box.appendChild(h); ui.box.appendChild(sub); ui.box.appendChild(cards); ui.box.appendChild(copyLab); ui.box.appendChild(row);
    ui.overlay.addEventListener('click', function (e) { if (e.target === ui.overlay) finish(null); });
    function onKey(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); finish(null); } }
    document.addEventListener('keydown', onKey);
    left.button.focus();
  }

  function cloudBook() {
    try { var o = JSON.parse(root.localStorage.getItem('printcad.cloudOnly') || '{}'); return o && typeof o === 'object' ? o : {}; }
    catch (e) { return {}; }
  }
  function isCloudOnly(id) { return !!(id && cloudBook()[id] && !cloudBook()[id].removing); }
  function clearCloud(id) {
    var book = cloudBook();
    if (!book[id]) return;
    delete book[id];
    try { root.localStorage.setItem('printcad.cloudOnly', JSON.stringify(book)); } catch (e) {}
  }
  /* The designs database, at whatever version the app has raised it to. It is only made here, with all it needs,
   * when this device has none yet: asking for a fixed version fails as soon as the app moves on to a newer one. */
  function openDesigns() {
    var NAME = 'layerling.projectShapes', FIRST = 3;
    function open(version) {
      return new Promise(function (ok, no) {
        var none = false;
        var req = version ? root.indexedDB.open(NAME, version) : root.indexedDB.open(NAME);
        req.onupgradeneeded = function () {
          if (!version) { none = true; req.transaction.abort(); return; }
          ['projectShapes', 'projectShapeResources'].forEach(function (store) {
            if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store, { keyPath: 'id' });
          });
        };
        req.onerror = function (e) { if (none) { if (e && e.preventDefault) e.preventDefault(); ok(null); } else no(req.error || new Error('Could not store the design')); };
        req.onsuccess = function () { var db = req.result; db.onversionchange = function () { db.close(); }; ok(db); };
      });
    }
    return open().then(function (db) {
      if (db && db.objectStoreNames.contains('projectShapes')) return db;
      if (db) db.close();
      return open(FIRST).catch(function (e) { if (e && e.name === 'VersionError') return open(); throw e; });
    });
  }
  function storePackage(id, bytes, updatedAt) {
    return openDesigns().then(function (db) {
      return new Promise(function (ok, no) {
        var tx = db.transaction('projectShapes', 'readwrite');
        tx.objectStore('projectShapes').put({ id: id, revision: updatedAt, lylPackage: bytes, updatedAt: updatedAt });
        function failed() { db.close(); no(tx.error || new Error('Could not store the design')); }
        tx.oncomplete = function () { db.close(); ok(); };
        tx.onerror = failed;
        tx.onabort = failed;
      });
    });
  }
  function materialize(id) {
    var rec = cloudBook()[id];
    if (!rec || !rec.fileId || !root.PrintCADSync) return Promise.resolve();
    return root.PrintCADSync.load(rec.fileId, 'arraybuffer').then(function (buf) {
      var when = num(rec.updatedAt) || Date.now();
      return storePackage(id, new Uint8Array(buf), when).then(function () {
        var list = readProjects();
        list.forEach(function (p) { if (p && p.id === id) { p.updatedAt = when; p.revision = when; } });
        try { root.localStorage.setItem('layerling.projects', JSON.stringify(list)); } catch (e) {}
        clearCloud(id);
      });
    });
  }
  var opening = {};
  function beforeOpen(id, opts, resume) {
    opts = opts || {};
    function go() {
      opening[id] = false;
      resume(Object.assign({}, opts, { __pcGuard: 1, preserveUpdatedAt: true }));
    }
    if (!id || opening[id]) return;
    opening[id] = true;
    if (isCloudOnly(id)) {
      begin('open-' + id, 'Loading project…');
      materialize(id).then(function () {
        end('open-' + id);
        opening[id] = false;
        beforeOpen(id, opts, resume);
      }, function (err) {
        end('open-' + id);
        opening[id] = false;
        showError(err);
      });
      return;
    }
    var local = readProject(id);
    if (!local) { go(); return; }
    if (!signedIn()) {
      // The tap that opens it may just have asked Google: a newer version on Drive must not be missed for a second's wait.
      var sync = root.PrintCADSync;
      if (!sync || !sync.whenConnected) { go(); return; }
      begin('open-' + id, 'Loading project…');
      sync.whenConnected(6000).then(function (on) { end('open-' + id); if (!on) { go(); return; } opening[id] = false; beforeOpen(id, opts, resume); });
      return;
    }
    begin('open-' + id, 'Loading project…');
    findRemote(id).then(function (remote) {
      end('open-' + id);
      if (!remote) {
        remember(id, { local: num(local.updatedAt), remote: 0, diverged: false, allowUpload: false, pending: '' });
        go();
        return;
      }
      var rec = readLedger()[id];
      if (rec && rec.pending === 'cloud') {
        begin('sync-' + id, 'Syncing…');
        syncDown(local, remote).then(function () { end('sync-' + id, { saved: true, label: 'Saved' }); go(); }, function (err) { end('sync-' + id); opening[id] = false; showError(err); });
        return;
      }
      var kind = classify({ updatedAt: num(local.updatedAt) }, { lastModified: remote.lastModified }, rec);
      if (kind === 'same' || kind === 'local-newer') {
        remember(id, { local: num(local.updatedAt), remote: remote.lastModified, hash: (rec && rec.hash) || remote.contentHash || '', diverged: false, allowUpload: false, pending: '' });
        go();
        return;
      }
      if (kind === 'stale') {
        showStale(local, remote, function (choice) {
          if (choice === 'cancel') { opening[id] = false; goHome(); return; }
          if (choice === 'local') {
            remember(id, { local: num(local.updatedAt), remote: remote.lastModified, hash: (rec && rec.hash) || '', diverged: true, allowUpload: false, pending: '' });
            go();
            localBytes(id).then(function (b) {
              if (b) remember(id, { hash: hashBytes(b), diverged: true, allowUpload: false, local: num(local.updatedAt), remote: remote.lastModified });
            }).catch(function () {});
            return;
          }
          begin('sync-' + id, 'Syncing…');
          syncDown(local, remote).then(function () { end('sync-' + id, { saved: true, label: 'Saved' }); go(); }, function (err) { end('sync-' + id); opening[id] = false; showError(err); });
        });
        return;
      }
      prepareViews(local, remote).then(function (views) {
        showConflict(views, function (choice) {
          if (!choice) { opening[id] = false; goHome(); return; }
          applyChoice(local, remote, views, choice).then(function () { go(); }, function (err) { opening[id] = false; showError(err); });
        });
      }).catch(function (err) { opening[id] = false; showError(err); });
    }).catch(function () {
      end('open-' + id);
      go();
    });
  }

  function ensureCss() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('pc-sync-guard-css')) return;
    var link = document.createElement('link');
    link.id = 'pc-sync-guard-css';
    link.rel = 'stylesheet';
    link.href = '/gdrive-sync/printcad-sync-guard.css';
    document.head.appendChild(link);
  }
  function hookStorage() {
    if (!root.localStorage || hookStorage.done) return;
    var proto = Object.getPrototypeOf(root.localStorage);
    if (!proto || !proto.setItem || proto.setItem.__pcAct) { hookStorage.done = true; return; }
    var orig = proto.setItem;
    var wrapped = function (key, value) {
      var watch = key === PROJECTS || key === 'layerling.backupInProgress';
      var id = 'ls-' + key;
      if (watch && root.PrintCADActivity) root.PrintCADActivity.begin(id, key.indexOf('backup') >= 0 ? 'Backing up…' : 'Saving…');
      try { return orig.call(this, key, value); }
      finally { if (watch && root.PrintCADActivity) root.PrintCADActivity.end(id, { saved: key === PROJECTS }); }
    };
    wrapped.__pcAct = true;
    try { proto.setItem = wrapped; hookStorage.done = true; } catch (e) {}
  }
  function hookIDB() {
    if (!root.IDBFactory || root.IDBFactory.prototype.__pcAct) return;
    var interesting = { 'layerling.projectShapes': 1, 'layerling-design-thumbnails': 1, 'layerling-my-shapes': 1, 'layerling-fonts': 1 };
    var origOpen = root.IDBFactory.prototype.open;
    root.IDBFactory.prototype.open = function (name) {
      var req = origOpen.apply(this, arguments);
      if (!interesting[name]) return req;
      var id = 'idb-open-' + name + '-' + Math.random().toString(36).slice(2);
      begin(id, 'Loading project…');
      var finish = function () { end(id); };
      req.addEventListener('success', function () {
        finish();
        try { hookDb(req.result); } catch (e) {}
      });
      req.addEventListener('error', finish);
      return req;
    };
    root.IDBFactory.prototype.__pcAct = true;
  }
  function hookDb(db) {
    if (!db || db.__pcAct || !db.transaction) return;
    var orig = db.transaction.bind(db);
    db.transaction = function (store, mode) {
      var tx = orig(store, mode);
      var write = mode === 'readwrite' || mode === 'readwriteflush' || mode === 'versionchange';
      var id = 'idb-tx-' + Math.random().toString(36).slice(2);
      begin(id, write ? 'Saving…' : 'Loading project…');
      var finish = function () { end(id, write ? { saved: true, label: 'Saved' } : null); };
      tx.addEventListener('complete', finish);
      tx.addEventListener('abort', function () { end(id); });
      tx.addEventListener('error', function () { end(id); });
      return tx;
    };
    db.__pcAct = true;
  }
  function hookUi() {
    if (typeof document === 'undefined' || hookUi.done) return;
    hookUi.done = true;
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || String(t.tagName).toLowerCase() !== 'input' || t.type !== 'file' || !t.files || !t.files.length) return;
      begin('import-file', 'Importing…');
      setTimeout(function () { end('import-file'); }, 8000);
    }, true);
    document.addEventListener('click', function (e) {
      var node = e.target && e.target.closest ? e.target.closest('button,a') : null;
      if (!node || node.closest('.workspace-settings-nav')) return;
      var text = (node.getAttribute('aria-label') || node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      var label = null;
      if (/export/.test(text)) label = 'Exporting…';
      else if (/restore/.test(text)) label = 'Restoring…';
      else if (/import/.test(text)) label = 'Importing…';
      else if (/back\s*up|backup/.test(text)) label = 'Backing up…';
      if (!label) return;
      var id = 'ui-' + label;
      begin(id, label);
      setTimeout(function () { end(id); }, 4000);
    }, true);
    if (typeof root.showSaveFilePicker === 'function' && !root.showSaveFilePicker.__pcAct) {
      var origPick = root.showSaveFilePicker;
      var wrapped = function () {
        begin('export-picker', 'Exporting…');
        return Promise.resolve(origPick.apply(root, arguments)).then(function (handle) {
          end('export-picker', { saved: true, label: 'Saved' });
          return handle;
        }, function (err) { end('export-picker'); throw err; });
      };
      wrapped.__pcAct = true;
      root.showSaveFilePicker = wrapped;
    }
  }
  function install() {
    ensureCss();
    ensureBar();
    hookStorage();
    hookIDB();
    hookUi();
    if (typeof document !== 'undefined') {
      document.addEventListener('DOMContentLoaded', function () { ensureCss(); ensureBar(); });
      setTimeout(ensureCss, 400);
      setTimeout(ensureCss, 1600);
    }
  }
  try { if (typeof document !== 'undefined') install(); } catch (e) {}

  var api = {
    classify: classify,
    decideUpload: decideUpload,
    hashBytes: hashBytes,
    formatWhen: formatWhen,
    countObjects: countObjects,
    collectDrawShapes: collectDrawShapes,
    readZip: readZip,
    projectJsonFromBytes: projectJsonFromBytes,
    renderThumbnail: renderThumbnail,
    beforeOpen: beforeOpen,
    isCloudOnly: isCloudOnly,
    refuseUpload: refuseUpload,
    blockRemoteOverwrite: blockRemoteOverwrite,
    onUploadRefused: onUploadRefused,
    noteUploaded: noteUploaded,
    Activity: Activity
  };
  root.PrintCADSyncGuard = api;
  root.PrintCADActivity = Activity;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
