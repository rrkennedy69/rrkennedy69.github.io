/* PrintCADSync: Google sign-in + Google Drive backup. No dependencies.
 * Two places: "folder" is a normal folder in My Drive (scope drive.file: only files this app made), "hidden" is Drive's
 * app data area, where designs were kept before. A signed-in device without a place is one from before: hidden. */
(function (root) {
  'use strict';
  var HIDDEN = 'https://www.googleapis.com/auth/drive.appdata', FILES = 'https://www.googleapis.com/auth/drive.file';
  var API = 'https://www.googleapis.com/drive/v3/files';
  var UP = 'https://www.googleapis.com/upload/drive/v3/files';
  var GIS = 'https://accounts.google.com/gsi/client';
  var S = { clientId: '', appName: 'PrintCAD', debounce: 2000, token: null, exp: 0, gisP: null,
    pend: null, queue: {}, timer: null, listeners: [], status: 'signed-out', ids: {}, hint: '' };
  var LS = 'printcad.gsync';
  function ls(k, v) { try { var o = JSON.parse(root.localStorage.getItem(LS) || '{}'); if (v === undefined) return o[k]; o[k] = v; root.localStorage.setItem(LS, JSON.stringify(o)); } catch (e) {} }
  function emit(st, detail) { S.status = st; S.listeners.slice().forEach(function (cb) { try { cb(st, detail); } catch (e) {} }); }
  var DESK = !!(root.navigator && /Electron/i.test(root.navigator.userAgent || ''));
  var IOS = !!(root.navigator && (/iP(hone|ad|od)/.test(root.navigator.userAgent || '') || (root.navigator.platform === 'MacIntel' && root.navigator.maxTouchPoints > 1)));
  function saveTok() { ls('tok', S.token ? { t: S.token, e: S.exp } : null); }
  function loadTok() { var o = ls('tok'); if (o && o.t && o.e > Date.now() + 30000) { S.token = o.t; S.exp = o.e; return true; } return false; }
  function fresh() { return !!S.token && Date.now() < S.exp; }
  /* Google's pass lasts an hour. The desktop app renews it by itself; a browser may only do so right after a tap (see
   * renewOnTap), so there the end of the pass is told when it comes. */
  function schedule() {
    clearTimeout(S.rt); if (!S.token) return;
    var ms = Math.max(1000, S.exp - Date.now() + (DESK ? -5 * 60000 : 50));
    S.rt = setTimeout(function () {
      if (DESK) getToken().then(function () { emit('signed-in'); }, function () {});
      else if (!fresh() && !fromOtherTab()) emit('signed-out', { reconnect: true });
    }, Math.min(ms, 2147483000)); if (S.rt && S.rt.unref) S.rt.unref();
  }
  /* Another tab of this browser may have renewed the pass already. */
  function fromOtherTab() { if (fresh()) return true; if (!wantsDrive() || !loadTok()) return false; schedule(); return true; }
  function fetchHint() {
    if (S.hint) return;
    root.fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: 'Bearer ' + S.token } })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { var m = j && j.user && j.user.emailAddress; if (m) { S.hint = m; ls('hint', m); } }).catch(function () {});
  }
  function online() { return !root.navigator || root.navigator.onLine !== false; }

  function loadGIS() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (S.gisP) return S.gisP;
    S.gisP = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = GIS; s.async = true;
      s.onload = function () { ok(); };
      s.onerror = function () { S.gisP = null; no(new Error('Could not load Google sign-in')); };
      document.head.appendChild(s);
    });
    return S.gisP;
  }
  function place() { return ls('place') || 'hidden'; }
  function scopeNow() { return place() === 'folder' ? FILES : HIDDEN; }
  /* One question to Google at a time. Resolves with { token, exp, scope } and changes nothing here. */
  function ask(scope, cfg) {
    if (!S.clientId) return Promise.reject(new Error('PrintCADSync.init({clientId}) not called'));
    return loadGIS().then(function () {
      return new Promise(function (ok, no) {
        if (S.pend) S.pend.no(new Error('superseded'));
        var mine = S.pend = { ok: ok, no: no };
        function done() { if (S.pend === mine) S.pend = null; }
        var tc = root.google.accounts.oauth2.initTokenClient({ client_id: S.clientId, scope: scope, callback: function (r) {
          done();
          if (r && r.access_token) ok({ token: r.access_token, exp: Date.now() + ((r.expires_in || 3600) - 60) * 1000, scope: r.scope || scope });
          else no(new Error((r && r.error) || 'Sign-in failed'));
        }, error_callback: function (e) { done(); no(new Error((e && e.type) || 'Sign-in cancelled')); } });
        tc.requestAccessToken(cfg);
      });
    });
  }
  function use(got) { S.token = got.token; S.exp = got.exp; saveTok(); schedule(); try { fetchHint(); } catch (e) {} return got.token; }
  /* Whoever needs the pass while Google is being asked waits for that one answer. A tap long after it asks anew: a
   * window of Google's that was put away on an iPad may never answer. */
  function getToken() {
    if (S.getting && Date.now() - S.gettingAt < 8000) return S.getting;
    var cfg = { prompt: '' }; if (S.hint) cfg.login_hint = S.hint;
    var mine = ask(scopeNow(), cfg).then(use).catch(function (e) {
      if (S.getting && S.getting !== mine) return S.getting;
      throw e;
    });
    S.getting = mine; S.gettingAt = Date.now();
    var over = function () { if (S.getting === mine) S.getting = null; };
    mine.then(over, over);
    return mine;
  }
  /* A request that never ends (the iPad slept, the train went into a tunnel) must not hold up all the others. */
  function limited(url, opt) {
    if (typeof AbortController === 'undefined') return root.fetch(url, opt);
    var size = (opt.body && (opt.body.size || opt.body.length)) || 0, stop = new AbortController();
    var t = setTimeout(function () { stop.abort(); }, (S.patience || 45000) + size / 40); // 40 KB a second at the least
    var read = function (r) { // the clock runs until the answer is read whole
      return r.blob().then(function (b) { clearTimeout(t); return new Response(r.status === 204 || r.status === 205 || r.status === 304 ? null : b, { status: r.status, statusText: r.statusText, headers: r.headers }); });
    };
    return root.fetch(url, Object.assign({}, opt, { signal: stop.signal })).then(function (r) { return r.blob && r.status >= 200 ? read(r) : r; })
      .catch(function (e) { clearTimeout(t); if (e && e.name === 'AbortError') throw new Error('Google Drive did not answer'); throw e; });
  }
  /* Google asks for patience now and then. A new file is only sent again where Google surely did not take it. */
  function patient(url, opt, turn) {
    turn = turn || 0;
    var again = function (sure) { return turn < 3 && online() && (sure || (opt.method || 'GET') !== 'POST'); };
    var wait = function () { return new Promise(function (ok) { setTimeout(ok, (S.pause || 1000) * Math.pow(3, turn) * (0.8 + Math.random() * 0.4)); }).then(function () { return patient(url, opt, turn + 1); }); };
    return limited(url, opt).then(function (r) {
      if (r.status === 429 && again(true)) return wait();
      if (r.status === 403 && again(true)) return r.clone().text().then(function (t) { return /rateLimit/i.test(t) ? wait() : r; });
      if (r.status >= 500 && again(false)) return wait();
      return r;
    }, function (e) { if (again(false)) return wait(); throw e; });
  }
  function gfetch(url, opt, retried) {
    opt = opt || {};
    var tk = fromOtherTab() || fresh() ? Promise.resolve(S.token) : (S.getting || (DESK || userGesture() ? getToken() : Promise.reject(needReconnect())));
    return tk.then(function (t) {
      var h = Object.assign({}, opt.headers || {}, { Authorization: 'Bearer ' + t });
      return patient(url, Object.assign({}, opt, { headers: h }));
    }).then(function (r) {
      if (r.status === 401 && !retried) { S.token = null; S.exp = 0; saveTok(); return gfetch(url, opt, true); }
      if (!r.ok) { var e = new Error('Drive HTTP ' + r.status); e.status = r.status; throw e; }
      return r;
    });
  }
  function userGesture() { var u = root.navigator && root.navigator.userActivation; return !!(u && u.isActive); }
  function needReconnect() { var e = new Error('Drive needs reconnecting – tap Reconnect Drive'); e.reconnect = true; emit('signed-out', { reconnect: true }); return e; }
  function esc(n) { return String(n).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
  function findByName(name) {
    if (S.ids[name]) return Promise.resolve(S.ids[name]);
    return gfetch(API + '?spaces=appDataFolder&q=' + encodeURIComponent("name='" + esc(name) + "' and trashed=false") + '&fields=files(id,name)')
      .then(function (r) { return r.json(); }).then(function (j) { var f = j.files && j.files[0]; if (f) S.ids[name] = f.id; return f ? f.id : null; });
  }
  function toBody(data) {
    if (typeof Blob !== 'undefined' && data instanceof Blob) return { body: data, type: data.type || 'application/octet-stream' };
    if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return { body: data, type: 'application/octet-stream' };
    if (typeof data === 'string') return { body: data, type: 'text/plain' };
    return { body: JSON.stringify(data), type: 'application/json' };
  }
  function upload(name, data) {
    var b = toBody(data);
    return findByName(name).then(function (id) {
      var meta = id ? { name: name, mimeType: b.type } : { name: name, mimeType: b.type, parents: ['appDataFolder'], appProperties: { app: S.appName } };
      var bd = 'pcad' + Math.random().toString(36).slice(2);
      var body = new Blob(['--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\nContent-Type: ' + b.type + '\r\n\r\n', b.body, '\r\n--' + bd + '--'], { type: 'multipart/related; boundary=' + bd });
      var url = id ? UP + '/' + encodeURIComponent(id) + '?uploadType=multipart&fields=id,name,modifiedTime,size' : UP + '?uploadType=multipart&fields=id,name,modifiedTime,size';
      return gfetch(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body: body });
    }).then(function (r) { return r.json(); }).then(function (f) { S.ids[name] = f.id; return f; });
  }
  function flush() {
    clearTimeout(S.timer); S.timer = null;
    var names = Object.keys(S.queue); if (!names.length) return Promise.resolve([]);
    if (!isSignedIn()) { emit('signed-out', { pending: names.length, reconnect: wantsDrive() }); return Promise.resolve([]); }
    if (!online()) { emit('offline', { pending: names.length }); return Promise.resolve([]); }
    var q = S.queue; S.queue = {}; emit('saving');
    return Promise.all(names.map(function (n) { return upload(n, q[n]); })).then(function (res) {
      ls('last', Date.now()); emit('saved', { files: res }); return res;
    }, function (e) {
      names.forEach(function (n) { if (!(n in S.queue)) S.queue[n] = q[n]; });
      emit(online() ? 'error' : 'offline', { error: e }); throw e;
    });
  }
  function isSignedIn() { return fresh() || fromOtherTab(); }
  /* A tap on a button is the moment a browser lets Google be asked, so an ordinary tap renews the pass before it runs
   * out, or gets a new one. In a design on an iPad it does not: Google's window would cover the drawing for a moment.
   * There the changes wait on the device until Home is tapped. After a no it is quiet for a while. */
  function renewOnTap() {
    if (DESK || !root.document || !root.document.addEventListener) return;
    var quiet = 0, doc = root.document;
    function start() { return !!doc.body && doc.body.dataset.printcadView === 'start'; }
    function renew(margin) {
      if (!wantsDrive() || S.held || !S.clientId || S.getting || Date.now() < quiet || !online()) return;
      if (fromOtherTab() && S.exp - Date.now() > margin) return;
      if (!(root.google && root.google.accounts && root.google.accounts.oauth2)) { loadGIS().catch(function () {}); return; }
      API_.reconnect().catch(function () { quiet = Date.now() + 10 * 60000; });
    }
    doc.addEventListener('click', function (e) {
      if (!e.isTrusted) return;
      var hit = e.target && e.target.closest && e.target.closest('button, a, [role=button], summary, label');
      if (!hit || hit.closest('[data-role=drive], .pcd-settings, .pcs-dlg, .pc-welcome, .workplane-stage')) return;
      if (start()) renew(20 * 60000); else if (!IOS) renew(5 * 60000);
    }, true);
    root.addEventListener('printcad:view', function () { if (start() && userGesture()) renew(20 * 60000); });
    root.addEventListener('storage', function (e) { if (e.key === LS && !fresh() && fromOtherTab()) emit('signed-in'); });
    var wake = function () {
      if (doc.visibilityState === 'hidden' || !wantsDrive()) return;
      loadGIS().catch(function () {});
      if (!fromOtherTab() && S.status !== 'connecting' && S.status !== 'signed-out') emit('signed-out', { reconnect: true });
    };
    doc.addEventListener('visibilitychange', wake); root.addEventListener('online', wake);
  }
  function wantsDrive() { return !!ls('on'); }

  /* fetch with a fixed token, for the other Drive while designs are copied. */
  function plainFetch(got) {
    return function (url, opt) {
      if (Date.now() >= got.exp) return Promise.reject(new Error('The sign-in ran out. Start again; designs already copied are kept.'));
      opt = opt || {};
      return root.fetch(url, Object.assign({}, opt, { headers: Object.assign({}, opt.headers || {}, { Authorization: 'Bearer ' + got.token }) })).then(function (r) {
        if (!r.ok) { var e = new Error('Drive HTTP ' + r.status); e.status = r.status; throw e; }
        return r;
      });
    };
  }
  var FOLDER = 'application/vnd.google-apps.folder';
  /* The files of one Drive. get: fetch with that Drive's token; where: 'hidden' or 'folder'. */
  function connection(get, where) {
    function top() { return where() === 'folder' ? 'root' : 'appDataFolder'; }
    var C = {
      place: where,
      about: function () {
        return get('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then(function (r) { return r.json(); }).then(function (j) { return (j && j.user && j.user.emailAddress) || ''; });
      },
      load: function (id, as) {
        return get(API + '/' + encodeURIComponent(id) + '?alt=media').then(function (r) {
          if (as === 'blob') return r.blob(); if (as === 'arraybuffer') return r.arrayBuffer();
          return r.text().then(function (t) { if (as === 'text') return t; try { return JSON.parse(t); } catch (e) { return t; } });
        });
      },
      /* In the visible folder a removed file goes to Drive's bin, where it can be taken back. */
      remove: function (id) {
        var url = API + '/' + encodeURIComponent(id);
        return get(url, where() === 'folder' ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' } : { method: 'DELETE' }).then(function () {
          Object.keys(S.ids).forEach(function (n) { if (S.ids[n] === id) delete S.ids[n]; }); return true;
        });
      },
      /* Files with their appProperties and parents (all pages). q is an extra Drive query, ANDed with trashed=false. */
      listMeta: function (q) {
        var out = [], space = where() === 'folder' ? 'drive' : 'appDataFolder';
        function page(tok) {
          var url = API + '?spaces=' + space + '&q=' + encodeURIComponent('trashed=false' + (q ? ' and (' + q + ')' : '')) +
            '&fields=' + encodeURIComponent('nextPageToken,files(id,name,mimeType,modifiedTime,size,md5Checksum,appProperties,parents)') + '&pageSize=1000' + (tok ? '&pageToken=' + encodeURIComponent(tok) : '');
          return get(url).then(function (r) { return r.json(); }).then(function (j) {
            (j.files || []).forEach(function (f) { out.push({ id: f.id, name: f.name, mimeType: f.mimeType || '', md5: f.md5Checksum || '', modifiedTime: f.modifiedTime, size: f.size != null ? Number(f.size) : 0, appProperties: f.appProperties || {}, parents: f.parents || [] }); });
            return j.nextPageToken ? page(j.nextPageToken) : out;
          });
        }
        return page(null);
      },
      /* Create (id null) or overwrite file id with data + appProperties. parent: folder id for new files. */
      putFile: function (id, name, data, props, parent) {
        var b = toBody(data), meta = { name: name, mimeType: b.type, appProperties: props || {} };
        if (!id) meta.parents = [parent || top()];
        var bd = 'pcad' + Math.random().toString(36).slice(2);
        var body = new Blob(['--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\nContent-Type: ' + b.type + '\r\n\r\n', b.body, '\r\n--' + bd + '--'], { type: 'multipart/related; boundary=' + bd });
        var f = '&fields=' + encodeURIComponent('id,name,modifiedTime,size,md5Checksum,appProperties,parents');
        return get(id ? UP + '/' + encodeURIComponent(id) + '?uploadType=multipart' + f : UP + '?uploadType=multipart' + f,
          { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body: body }).then(function (r) { return r.json(); });
      },
      /* Metadata-only change: rename, appProperties, and/or move between folders (nothing is deleted). */
      updateMeta: function (id, meta, addParent, removeParents) {
        var qs = '?fields=' + encodeURIComponent('id,name,modifiedTime,appProperties,parents') + (addParent ? '&addParents=' + encodeURIComponent(addParent) : '') + (removeParents && removeParents.length ? '&removeParents=' + encodeURIComponent(removeParents.join(',')) : '');
        return get(API + '/' + encodeURIComponent(id) + qs, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta || {}) }).then(function (r) { return r.json(); });
      },
      createFolder: function (name, props, parent) {
        return get(API + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, mimeType: FOLDER, parents: [parent || top()], appProperties: props || {} }) })
          .then(function (r) { return r.json(); }).then(function (j) { return j.id; });
      },
      /* A folder in the hidden area, made once. */
      ensureFolder: function (name) {
        var key = 'folder:' + name; if (S.ids[key]) return Promise.resolve(S.ids[key]);
        return C.listMeta("mimeType='" + FOLDER + "' and name='" + esc(name) + "'").then(function (fs) {
          if (fs.length) return (S.ids[key] = fs[0].id);
          return C.createFolder(name).then(function (id) { return (S.ids[key] = id); });
        });
      }
    };
    return C;
  }
  /* First sign-in on this device: designs still in the hidden area stay in use there, anything else gets the folder. */
  function findPlace(got) {
    var has = function (scope) { return got.scope.indexOf(scope) >= 0; };
    if (!has(FILES) && !has(HIDDEN)) return Promise.reject(new Error('Google did not give PrintCaddy permission to save files. Try again and leave the Google Drive boxes ticked.'));
    if (!has(HIDDEN)) return Promise.resolve('folder');
    if (!has(FILES)) return Promise.resolve('hidden');
    var get = plainFetch(got);
    return connection(get, function () { return 'folder'; }).listMeta("appProperties has { key='kind' and value='home' }").then(function (homes) {
      if (homes.length) return 'folder';
      return connection(get, function () { return 'hidden'; }).listMeta().then(function (fs) {
        var moved = fs.some(function (f) { return f.appProperties.kind === 'moved'; });
        return !moved && fs.some(function (f) { return f.appProperties.kind === 'design' || /\.lyl$/.test(f.name); }) ? 'hidden' : 'folder';
      });
    });
  }

  var API_ = Object.assign(connection(gfetch, place), {
    init: function (o) {
      o = o || {}; S.clientId = o.clientId || ''; if (o.appName) S.appName = o.appName; if (o.debounceMs != null) S.debounce = o.debounceMs;
      S.hint = ls('hint') || '';
      if (!S.tapping) { S.tapping = true; renewOnTap(); }
      if (root.addEventListener) root.addEventListener('online', function () { if (Object.keys(S.queue).length) flush().catch(function () {}); });
      if (ls('on') && S.clientId) {
        if (loadTok()) { schedule(); emit('signed-in'); loadGIS().catch(function () {}); return flush().then(function () { return true; }, function () { return true; }); }
        if (!DESK) { // web: GIS needs a popup, which iOS/most browsers block without a tap. Don't nag; offer Reconnect.
          loadGIS().catch(function () {});
          emit('signed-out', { reconnect: true }); return Promise.resolve(false);
        }
        emit('connecting');
        return getToken().then(function () { emit('signed-in'); return flush(); }).then(function () { return true; }, function () { emit('signed-out', { reconnect: true }); return false; });
      }
      emit('signed-out'); return Promise.resolve(false);
    },
    reconnect: function () { // call from a tap: silent (prompt:'') re-grant using the remembered account
      emit('connecting');
      // Without an answer it is said again that Drive waits; an answer that comes late still counts.
      clearTimeout(S.ct); S.ct = setTimeout(function () { if (S.status === 'connecting') emit(fresh() ? 'signed-in' : 'signed-out', { reconnect: true }); }, S.answerMs || 20000);
      return getToken().then(function () { emit('signed-in'); return flush(); }).then(function () { return true; },
        function (e) { if (fresh()) emit('signed-in'); else emit('signed-out', { reconnect: true, error: e }); throw e; });
    },
    /* While the welcome screen asks for the passcode it sees to the connection itself. */
    hold: function (on) { S.held = !!on; },
    /* How long the pass still lasts, in ms. */
    remaining: function () { return fromOtherTab() || fresh() ? S.exp - Date.now() : 0; },
    /* True once connected; waits for Google's answer while it is being asked, for so long at most. */
    whenConnected: function (ms) {
      if (isSignedIn()) return Promise.resolve(true);
      if (!S.getting) return Promise.resolve(false);
      return Promise.race([S.getting.then(function () { return true; }, function () { return false; }), new Promise(function (ok) { setTimeout(function () { ok(isSignedIn()); }, ms); })]);
    },
    wantsDrive: wantsDrive,
    signIn: function () {
      emit('connecting');
      var cfg = { prompt: 'select_account' };
      return ask(FILES + ' ' + HIDDEN, cfg).then(function (got) {
        return findPlace(got).then(function (where) { ls('place', where); use(got); ls('on', true); emit('signed-in'); return flush(); });
      }).then(function () { return true; },
        function (e) { emit('error', { error: e }); throw e; });
    },
    signOut: function () {
      /* The permission itself is not taken back at Google: PrintCaddy would lose sight of the files it made in the folder. */
      S.token = null; S.exp = 0; S.ids = {}; ls('on', false); ls('tok', null); ls('hint', ''); ls('place', ''); S.hint = ''; clearTimeout(S.rt);
      emit('signed-out');
    },
    isSignedIn: isSignedIn,
    save: function (name, data) {
      S.queue[name] = data; clearTimeout(S.timer);
      S.timer = setTimeout(function () { flush().catch(function () {}); }, S.debounce);
      emit('pending');
    },
    saveNow: function () { return flush(); },
    list: function () {
      return gfetch(API + '?spaces=appDataFolder&q=' + encodeURIComponent('trashed=false') + '&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=100')
        .then(function (r) { return r.json(); }).then(function (j) {
          return (j.files || []).map(function (f) { S.ids[f.name] = S.ids[f.name] || f.id; return { id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: f.size != null ? Number(f.size) : 0 }; });
        });
    },
    place: place,
    account: function () { return S.hint || ''; },
    /* A second sign-in beside the current one, for copying from one Drive to the other. Call it from a tap.
     * Nothing changes on this device until adopt() is called with what it returns. */
    connectOther: function (o) {
      o = o || {}; var cfg = { prompt: 'select_account' }; if (o.hint) cfg.login_hint = o.hint;
      return ask(FILES, cfg).then(function (got) {
        if (got.scope.indexOf(FILES) < 0) throw new Error('Google did not give PrintCaddy permission to save files. Try again and leave the Google Drive box ticked.');
        var other = connection(plainFetch(got), function () { return 'folder'; });
        other.got = got;
        return other.about().then(function (who) { other.email = who; return other; });
      });
    },
    adopt: function (other) {
      S.ids = {}; S.hint = other.email || ''; ls('hint', S.hint); ls('place', 'folder'); ls('on', true); use(other.got); emit('signed-in');
    },
    onStatus: function (cb) { S.listeners.push(cb); cb(S.status); return function () { S.listeners = S.listeners.filter(function (x) { return x !== cb; }); }; },
    status: function () { return S.status; },
    lastSaved: function () { return ls('last') || null; }
  });
  root.PrintCADSync = API_;
  if (typeof module !== 'undefined' && module.exports) module.exports = API_;
})(typeof window !== 'undefined' ? window : globalThis);
