/* PrintCAD <-> Google Drive glue. Listens to the app's "printcad:design-saved" event
 * (fired after every local save of a design, i.e. after every edit) and mirrors the
 * .lyl bytes to Google Drive via PrintCADSync. Also draws the sign-in /
 * backup / restore widget. The app exposes window.PrintCADApp (listDesigns,
 * designBytes, restoreDesigns) from the start page component. */
(function () {
  "use strict";
  var S = window.PrintCADSync;
  var cfg = window.PRINTCAD_CONFIG || {};
  if (!S) { console.warn("PrintCAD: Drive sync module missing"); return; }
  var restoring = false;
  /* De-dup engine (printcad-drive-merge.js): one Drive file per design id, newest lastModified wins,
   * older copies go to appData/old-duplicates instead of being deleted. */
  var engineP = null;
  function engine() {
    if (engineP) return engineP;
    engineP = new Promise(function (ok, no) {
      if (window.PrintCADDriveMerge) return ok();
      var sc = document.createElement("script"); sc.src = "/gdrive-sync/printcad-drive-merge.js"; sc.async = true;
      sc.onload = function () { ok(); }; sc.onerror = function () { engineP = null; no(new Error("Drive merge module missing")); };
      document.head.appendChild(sc);
    }).then(function () {
      return makeEngine(S);
    });
    return engineP;
  }
  function makeEngine(drive) {
      return window.PrintCADDriveMerge.createEngine(drive, {
        listDesigns: function () { var a = app(); return a ? a.listDesigns() : []; },
        designBytes: function (id) { var a = app(); return a ? a.designBytes(id) : Promise.resolve(null); },
        inspectDesign: function (b) { var a = app(); return a && a.inspectDesign ? a.inspectDesign(b) : Promise.resolve(null); },
        upsertDesign: function (o) { var a = app(); if (!a || !a.upsertDesign) return Promise.reject(new Error("Open the start page first"));
          restoring = true; return Promise.resolve(a.upsertDesign(o)).finally(function () { setTimeout(function () { restoring = false; }, 3000); }); },
        deleteDesigns: function (ids) { var a = app(); return a && a.deleteDesigns ? a.deleteDesigns(ids) : Promise.resolve(); }
      }, { log: function (m) { try { console.info("PrintCaddy Drive:", m); } catch (e) {} } });
  }
  function thumbBytes(id) {
    var a = app(); if (!a || !a.designThumbnail) return Promise.resolve(null);
    return a.designThumbnail(id).then(dataUrlBytes).catch(function () { return null; });
  }
  /* A moment after an edit the design is written to this device. The timer sends what was written to Drive. */
  var waiting = {}, syncing = null, switching = false;
  var SAVE_KEY = "printcad.saveSettings";
  function loadSaveSettings() {
    var s = { intervalMs: 60000, saveEveryEdit: true, onlyWhenChanged: true, syncDrive: true, saveOnHome: true, saveOnLeave: true };
    try {
      var o = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}");
      var ok = { 0: 1, 30000: 1, 60000: 1, 120000: 1, 300000: 1, 600000: 1 };
      if (o && ok[o.intervalMs] || (o && o.intervalMs === 0)) s.intervalMs = o.intervalMs;
      ["saveEveryEdit", "onlyWhenChanged", "syncDrive", "saveOnHome", "saveOnLeave"].forEach(function (k) { if (o && typeof o[k] === "boolean") s[k] = o[k]; });
      // Before v2 "off" was only what the app started with, and an edit could sit unsaved for a whole interval.
      if (!o || o.v !== 2) s.saveEveryEdit = true;
    } catch (e) {}
    return s;
  }
  var saveSettings = loadSaveSettings();
  var deviceDirty = false, forcing = false, commitBusy = null, tickTimer = 0, editTimer = 0, savePanel = null;
  function hold() {
    if (forcing) { forcing = false; return false; }
    // Leaving the page: there is no later. The app writes it now.
    if (document.visibilityState === "hidden" && saveSettings.saveOnLeave) { deviceDirty = false; clearTimeout(editTimer); return false; }
    deviceDirty = true;
    if (saveSettings.saveEveryEdit) armEdit();
    return true;
  }
  function armEdit() { clearTimeout(editTimer); editTimer = setTimeout(function () { commitNow("edit"); }, 1500); }
  function sendWaiting() {
    if (!saveSettings.syncDrive || !S.isSignedIn() || !Object.keys(waiting).length) return Promise.resolve(false);
    return flushAll().then(function () { return true; });
  }
  function commitNow(why) {
    if (commitBusy) {
      if (why === "edit") { armEdit(); return commitBusy; }
      return commitBusy.then(function (did) { return deviceDirty || Object.keys(waiting).length ? commitNow(why) : did; });
    }
    // Already written here: only Drive is left to do.
    if (why !== "now" && saveSettings.onlyWhenChanged && !deviceDirty) return sendWaiting();
    clearTimeout(editTimer);
    if (!window.__pcRunSave || !window.__pcPendingSave) return Promise.resolve(false);
    forcing = true; deviceDirty = false;
    var saved = new Promise(function (ok) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; ok(false); } }, 8000);
      function finish() { if (done) return; done = true; clearTimeout(t); window.removeEventListener("printcad:design-saved", finish); ok(true); }
      window.addEventListener("printcad:design-saved", finish);
      try { window.__pcRunSave(window.__pcPendingSave); }
      catch (e) { if (!done) { done = true; clearTimeout(t); window.removeEventListener("printcad:design-saved", finish); ok(false); } }
    });
    commitBusy = saved.then(function (wrote) {
      if (!wrote) { deviceDirty = true; return false; }
      if (why === "edit") return true; // Drive follows with the timer
      if (saveSettings.syncDrive && S.isSignedIn()) return flushAll().then(function () { return true; });
      return true;
    }).then(function (v) { commitBusy = null; return v; }, function () { commitBusy = null; deviceDirty = true; return false; });
    return commitBusy;
  }
  function armTimer() {
    clearInterval(tickTimer); tickTimer = 0;
    window.__pcTimerMs = saveSettings.intervalMs || 0;
    if (!saveSettings.intervalMs) return;
    tickTimer = setInterval(function () { commitNow("tick"); }, saveSettings.intervalMs);
  }
  function writeSaveSettings(next) {
    next = next || {};
    saveSettings = {
      intervalMs: next.intervalMs == null ? saveSettings.intervalMs : next.intervalMs,
      saveEveryEdit: next.saveEveryEdit == null ? saveSettings.saveEveryEdit : !!next.saveEveryEdit,
      onlyWhenChanged: next.onlyWhenChanged == null ? saveSettings.onlyWhenChanged : !!next.onlyWhenChanged,
      syncDrive: next.syncDrive == null ? saveSettings.syncDrive : !!next.syncDrive,
      saveOnHome: next.saveOnHome == null ? saveSettings.saveOnHome : !!next.saveOnHome,
      saveOnLeave: next.saveOnLeave == null ? saveSettings.saveOnLeave : !!next.saveOnLeave
    };
    var ok = { 0: 1, 30000: 1, 60000: 1, 120000: 1, 300000: 1, 600000: 1 };
    if (!ok[saveSettings.intervalMs] && saveSettings.intervalMs !== 0) saveSettings.intervalMs = 60000;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(Object.assign({ v: 2 }, saveSettings))); } catch (e) {}
    armTimer(); paintSave();
    if (window.PrintCADDrive) window.PrintCADDrive.syncEveryMs = saveSettings.intervalMs;
  }
  function paintSave() {
    var labels = { 0: "Off", 30000: "30 s", 60000: "1 min", 120000: "2 min", 300000: "5 min", 600000: "10 min" };
    [].forEach.call(document.querySelectorAll(".pc-save-settings"), function (panel) {
      var sel = panel.querySelector("select"); if (sel) sel.value = String(saveSettings.intervalMs);
      ["saveEveryEdit", "onlyWhenChanged", "syncDrive", "saveOnHome", "saveOnLeave"].forEach(function (k) {
        var el = panel.querySelector('[data-k="' + k + '"]'); if (el) el.checked = !!saveSettings[k];
      });
    });
    [].forEach.call(document.querySelectorAll("[data-pc-sync-value]"), function (el) {
      el.textContent = labels[saveSettings.intervalMs] || "1 min";
    });
  }
  window.PrintCADSaveSettings = {
    hold: hold,
    skipThumb: function () { return !saveSettings.saveEveryEdit; },
    get: function () { return { intervalMs: saveSettings.intervalMs, saveEveryEdit: saveSettings.saveEveryEdit, onlyWhenChanged: saveSettings.onlyWhenChanged, syncDrive: saveSettings.syncDrive, saveOnHome: saveSettings.saveOnHome, saveOnLeave: saveSettings.saveOnLeave }; },
    dirty: function () { return deviceDirty; }
  };
  armTimer();
  function actBegin(id, label, progress) { var A = window.PrintCADActivity; if (A) A.begin(id, label, progress); }
  function actUpdate(id, progress, label) { var A = window.PrintCADActivity; if (A) A.update(id, progress, label); }
  function actEnd(id, saved) { var A = window.PrintCADActivity; if (A) A.end(id, saved ? { saved: true, label: "Saved" } : null); }
  /* The designs whose last change is not on Drive yet, kept over a restart: they are sent as soon as Drive is there. */
  var OWED = "printcad.driveWaiting";
  function owed() { try { var o = JSON.parse(localStorage.getItem(OWED) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
  function owe(id, time) { var o = owed(); o[id] = Math.max(Number(o[id]) || 0, time || Date.now()); try { localStorage.setItem(OWED, JSON.stringify(o)); } catch (e) {} }
  function paid(id, time) { var o = owed(); if (!(id in o) || o[id] > time) return; delete o[id]; try { localStorage.setItem(OWED, JSON.stringify(o)); } catch (e) {} }
  /* Sends what was changed here while Drive was away, one design after the other so that only one is in memory. */
  function catchUp(times) {
    var a = app(); if (!a || !saveSettings.syncDrive) return Promise.resolve(0);
    var o = owed(), sent = 0, enough = false;
    var list = a.listDesigns().filter(function (d) {
      if (waiting[d.id]) return false;
      return d.id in o || (times && d.id in times && (d.updatedAt || 0) > times[d.id] + 1);
    });
    Object.keys(o).forEach(function (id) { if (!a.listDesigns().some(function (d) { return d.id === id; })) paid(id, Infinity); });
    if (list.length) setStatus("saving");
    return list.reduce(function (p, d) {
      return p.then(function () { return enough || !S.isSignedIn() ? null : Promise.all([engine(), a.designBytes(d.id), thumbBytes(d.id)]); }).then(function (r) {
        if (!r) return;
        if (!r[1]) { paid(d.id, Infinity); return; }
        var one = { id: d.id, name: d.name, createdAt: d.createdAt, lastModified: d.updatedAt || Date.now(), bytes: r[1], thumb: r[2], objectCount: d.shapes };
        // Changed on both sides: the person is asked about that one, and the rest waits for the answer.
        return r[0].saveDesign(one).then(function (res) { if (res && res.status === "remote-newer") enough = true; else sent++; paid(d.id, one.lastModified); return saved(one, res); });
      });
    }, Promise.resolve()).then(function () { if (list.length) setStatus("saved"); return sent; }, function (e) { setStatus(navigator.onLine === false ? "offline" : "error"); retrySoon(); throw e; });
  }
  /* After a failure it tries again by itself, less and less often. */
  var retryTimer = 0, failures = 0;
  function retrySoon() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () { if (S.isSignedIn() && navigator.onLine !== false) { flushAll(); if (Object.keys(owed()).length && !Object.keys(waiting).length) catchUp().catch(function () {}); } }, Math.min(300000, 10000 * Math.pow(2, failures++)));
  }
  function queue(id, name, bytes, lastModified) {
    owe(id, lastModified);
    waiting[id] = { id: id, name: name, bytes: bytes, lastModified: lastModified || Date.now() };
  }
  function flushOne(id) {
    var d = waiting[id]; if (!d) return Promise.resolve(); delete waiting[id];
    var info = (app() && app().listDesigns().filter(function (x) { return x.id === id; })[0]) || {};
    d.createdAt = info.createdAt;
    if (info.shapes != null) d.objectCount = info.shapes;
    setStatus("saving");
    return Promise.all([engine(), thumbBytes(id)]).then(function (r) { d.thumb = r[1]; return r[0].saveDesign(d); }).then(function (res) { return saved(d, res); })
      .then(function (res) { failures = 0; paid(id, d.lastModified); setStatus("saved"); return res; }, function (e) {
        if (!waiting[id]) waiting[id] = d; // keep it dirty for the next try
        setStatus(!S.isSignedIn() ? "signed-out" : navigator.onLine === false ? "offline" : "error"); retrySoon(); throw e;
      });
  }
  function flushAll() {
    if (switching) return Promise.resolve(); // what waits goes to the new Drive
    if (syncing) return syncing.then(function () { return Object.keys(waiting).length ? flushAll() : null; });
    if (!Object.keys(waiting).length || !S.isSignedIn()) return Promise.resolve();
    var run = Promise.all(Object.keys(waiting).map(function (id) { return flushOne(id).catch(function () {}); }));
    syncing = run.then(function () { syncing = null; }, function () { syncing = null; });
    return syncing;
  }
  function syncTick() {
    if (!saveSettings.intervalMs) return Promise.resolve(false);
    return commitNow("tick");
  }
  window.addEventListener("online", function () { if (S.isSignedIn() && saveSettings.syncDrive) flushAll(); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden" && saveSettings.saveOnLeave) commitNow("leave"); });
  window.addEventListener("pagehide", function () { if (saveSettings.saveOnLeave) commitNow("leave"); });

  window.addEventListener("printcad:design-saved", function (e) {
    var d = e.detail || {};
    if (restoring || !d.projectId || !d.bytes) return;
    if (!saveSettings.syncDrive || !S.wantsDrive()) return;
    if (!S.isSignedIn()) { owe(d.projectId, d.updatedAt); return; } // sent once Drive is connected again
    queue(d.projectId, d.name, d.bytes, d.updatedAt);
    if (document.visibilityState === "hidden" && saveSettings.saveOnLeave) flushAll();
  });

  function dataUrlBytes(url) {
    if (!url || url.indexOf("data:image/png;base64,") !== 0) return null;
    var bin = atob(url.slice(22)), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function app() { return window.PrintCADApp; }

  function backupAll() {
    var a = app(); if (!a) return Promise.reject(new Error("Open the start page first"));
    var list = a.listDesigns();
    var done = 0, sent = 0;
    actBegin("backup-all", "Saving to Drive…", list.length ? 0 : 1);
    return engine().then(function (E) {
      return list.reduce(function (p, d) {
        return p.then(function () { return Promise.all([a.designBytes(d.id), thumbBytes(d.id)]).then(function (r) {
          if (!r[0]) return;
          sent++;
          var one = { id: d.id, name: d.name, createdAt: d.createdAt, lastModified: d.updatedAt || Date.now(), bytes: r[0], thumb: r[1], objectCount: d.shapes };
          return E.saveDesign(one).then(function (res) { return saved(one, res); });
        }).then(function () { done++; actUpdate("backup-all", done / (list.length || 1), "Saving to Drive…"); }); });
      }, Promise.resolve());
    }).then(function () { actEnd("backup-all", true); return sent; }, function (e) { actEnd("backup-all"); throw e; });
  }

  /* Restore picked Drive designs: merged by design id, newest edit wins, never a second local copy. */
  function restore(files, all) {
    if (!app()) return Promise.reject(new Error("Open the start page first"));
    actBegin("drive-restore", "Restoring…");
    return engine().then(function (E) { return E.restoreFiles(files, all || files); }).then(function (r) { actEnd("drive-restore", true); return r; }, function (e) { actEnd("drive-restore"); throw e; });
  }
  var CLEAN = "printcad.drive.cleanup.v1";
  function cleanup() { return engine().then(function (E) { return E.cleanupAll(); }).then(function (r) { try { localStorage.setItem(CLEAN, String(Date.now())); } catch (e) {} return r; }); }
  /* After sign-in: compare the index only. Package bytes wait until the user opens a design or chooses Sync. */
  var synced = false;
  var CLOUD = "printcad.cloudOnly", adopting = false;
  function readProjects() { try { var a = JSON.parse(localStorage.getItem("layerling.projects") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function readBook() { try { var o = JSON.parse(localStorage.getItem(CLOUD) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function writeBook(o) { try { localStorage.setItem(CLOUD, JSON.stringify(o)); } catch (e) {} }
  function writeProjects(list) {
    var raw = JSON.stringify(list);
    adopting = true;
    try { localStorage.setItem("layerling.projects", raw); } finally { adopting = false; }
    try { window.dispatchEvent(new StorageEvent("storage", { key: "layerling.projects", newValue: raw })); } catch (e) {}
  }
  function blobUrlToData(blob) {
    return new Promise(function (ok) {
      var r = new FileReader();
      r.onload = function () { ok(typeof r.result === "string" ? r.result : ""); };
      r.onerror = function () { ok(""); };
      r.readAsDataURL(blob);
    });
  }
  function adoptRemote(items) {
    if (!items || !items.length) return Promise.resolve();
    var book = readBook(), projects = readProjects(), known = {};
    projects.forEach(function (p) { if (p && p.id) known[p.id] = 1; });
    var fresh = items.filter(function (it) { return it && it.id && !known[it.id] && !book[it.id]; });
    items.forEach(function (it) { if (it && it.id && !known[it.id]) book[it.id] = { fileId: it.fileId, thumbId: it.thumbId || "", updatedAt: it.updatedAt || 0 }; });
    writeBook(book);
    if (!fresh.length) return Promise.resolve();
    return fresh.reduce(function (p, it) {
      return p.then(function () {
        if (!it.thumbId || !S.load) return "";
        return S.load(it.thumbId, "blob").then(blobUrlToData).catch(function () { return ""; });
      }).then(function (url) {
        projects.push({
          id: it.id, name: it.name || "Untitled", createdAt: it.createdAt || it.updatedAt || Date.now(),
          updatedAt: it.updatedAt || Date.now(), revision: it.updatedAt || Date.now(),
          shapes: it.shapes || 0, accent: "cyan", thumbnailUrl: url || null
        });
      });
    }, Promise.resolve()).then(function () { writeProjects(projects); });
  }
  function onProjectListWrite(raw) {
    if (adopting) return;
    var ids = {};
    try { JSON.parse(raw || "[]").forEach(function (p) { if (p && p.id) ids[p.id] = 1; }); } catch (e) { return; }
    var book = readBook(), changed = false;
    Object.keys(book).forEach(function (id) {
      if (ids[id] || book[id].removing) return;
      var rec = book[id];
      rec.removing = true;
      changed = true;
      if (rec.fileId && S.isSignedIn()) {
        S.remove(rec.fileId).catch(function () {}).then(function () {
          if (rec.thumbId) return S.remove(rec.thumbId).catch(function () {});
        }).then(function () {
          var next = readBook();
          delete next[id];
          writeBook(next);
        });
      }
    });
    if (changed) writeBook(book);
  }
  function watchProjectList() {
    try {
      var proto = Object.getPrototypeOf(localStorage);
      if (!proto || !proto.setItem || proto.setItem.__pcCloud) return;
      var orig = proto.setItem;
      var wrapped = function (key, value) {
        var out = orig.apply(this, arguments);
        if (key === "layerling.projects") onProjectListWrite(value);
        return out;
      };
      wrapped.__pcCloud = true;
      proto.setItem = wrapped;
    } catch (e) {}
  }
  /* Which version of each design Drive holds, for the backup notices of the start page (lib/driveCover.ts). */
  function noteOnDrive(times, whole) {
    try {
      if (times) localStorage.setItem("printcad.onDrive", JSON.stringify(whole ? times : Object.assign(JSON.parse(localStorage.getItem("printcad.onDrive") || "{}") || {}, times)));
      else localStorage.removeItem("printcad.onDrive");
    } catch (e) {}
    tellCover();
  }
  function tellCover() { window.dispatchEvent(new Event("printcaddy:drive-cover")); }
  function saved(d, res) {
    var t = {}, M = window.PrintCADDriveMerge;
    if (res && res.status === "remote-newer") { if (!res.file || !M) return res; t[d.id] = M.lastMod(res.file); } else t[d.id] = d.lastModified;
    noteOnDrive(t);
    return res;
  }
  /* Compares the list. Folders that came twice, or carry an old name, are put right on the way. */
  function lookAtDrive(E) {
    return E.syncIndex({ onlyExisting: true }).then(function (r) {
      if (r && r.times) noteOnDrive(r.times, true);
      if (!r || !r.untidy) return r;
      return E.tidy().catch(function (e) { console.warn("PrintCaddy Drive tidy:", e); }).then(function () { return r; });
    });
  }
  var looking = null;
  function fullSync() {
    if (looking) return looking;
    if (switching || !S.isSignedIn() || !app()) return Promise.reject(new Error("Google Drive is not connected"));
    synced = true;
    looking = flushAll().then(engine).then(lookAtDrive)
      .then(function (r) { noticeMoved(r); return adoptRemote(r && r.remoteOnly).then(function () { return catchUp(r && r.times); }).then(function () { return r; }); });
    var over = function () { looking = null; };
    looking.then(over, over);
    return looking;
  }
  function autoSync() {
    if (synced || switching || !S.isSignedIn() || !app()) return;
    fullSync().catch(function (e) { synced = false; retryLook(); console.warn("PrintCaddy Drive sync:", e); });
  }
  var lookTimer = 0;
  function retryLook() { clearTimeout(lookTimer); lookTimer = setTimeout(autoSync, 30000); }
  function setStatus(st) {
    render(st);
    if (st === "saving") actBegin("pcd-status", "Saving to Drive…");
    else if (st === "pending") actBegin("pcd-status", "Syncing…");
    else if (st === "saved") actEnd("pcd-status", true);
    else if (st === "error" || st === "offline" || st === "signed-out") actEnd("pcd-status");
  }
  /* Back on the start page: send saves that are already queued, then compare Drive's index.
   * Package bytes are not downloaded here. At most once every 10 s. */
  var lastHome = 0, homeBusy = false;
  function onStart() { return document.body.dataset.printcadView === "start"; }
  function homeSync(why) {
    var flushed = saveSettings.saveOnHome ? commitNow("home") : Promise.resolve(false);
    var now = Date.now();
    if (homeBusy || switching || now - lastHome < 10000) return flushed.then(function () { return false; });
    if (!S.isSignedIn() || !app() || (typeof navigator !== "undefined" && navigator.onLine === false)) return Promise.resolve(false);
    lastHome = now; homeBusy = true;
    var dot = document.querySelector(".pcd-home-sync");
    if (!dot) { dot = document.createElement("div"); dot.className = "pcd-home-sync"; dot.setAttribute("role", "status"); dot.setAttribute("aria-label", "Syncing with Google Drive"); dot.setAttribute("data-testid", "home-sync-indicator"); document.body.appendChild(dot); }
    dot.hidden = false;
    actBegin("home-sync", "Syncing…");
    return new Promise(function (ok) { setTimeout(ok, 400); }) // let the design being left finish saving
      .then(fullSync)
      .then(function (r) { window.dispatchEvent(new CustomEvent("printcad:home-synced", { detail: { why: why, result: r } })); return true; },
        function (e) { try { console.info("PrintCaddy Drive home sync skipped:", e && e.message || e); } catch (x) {} return false; })
      .finally(function () { homeBusy = false; dot.hidden = true; actEnd("home-sync"); });
  }
  var wasStart = false;
  window.addEventListener("printcad:app-ready", function () { var st = onStart(); if (st && !wasStart && document.body.dataset.printcadSeen) homeSync("home"); wasStart = st; document.body.dataset.printcadSeen = "1"; });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState !== "visible") return; if (onStart()) homeSync("visible"); else sendWaiting(); });
  window.addEventListener("pageshow", function (e) { if (e.persisted && onStart()) homeSync("pageshow"); });


  /* ---------- UI ---------- */
  var el = {}, statusText = {
    "signed-out": "Not signed in", reconnect: "Drive waits. Changes are safe on this device and go up when it reconnects.", connecting: "Connecting…", "signed-in": "Google Drive on",
    pending: "Changes waiting…", saving: "Saving to Drive…", saved: "Saved to Drive", error: "Drive error", offline: "Offline – will retry"
  };
  function btn(label, fn, cls) { var b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = fn; if (cls) b.className = cls; return b; }
  var panels = [], lastSt = "signed-out";
  var headerStatus = { "signed-in": "Drive on", pending: "Waiting…", saving: "Saving…", saved: "Saved", error: "Drive error", offline: "Offline", reconnect: "Paused" };
  function syncHeader() {
    actBegin("header-sync", "Syncing…");
    return commitNow("now").then(function (did) {
      if (!did && S.isSignedIn()) return flushAll();
    }).then(function () { actEnd("header-sync", true); }, function () { actEnd("header-sync"); throw new Error("sync"); });
  }
  var openHomeSettings = function () {};
  function openSettings() {
    if (document.body.dataset.printcadView === "editor") {
      window.dispatchEvent(new CustomEvent("printcaddy:open-workspace-settings"));
      return;
    }
    openHomeSettings();
  }
  function makeHeaderCluster() {
    var w = document.createElement("div"); w.className = "pc-header-sync"; w.setAttribute("data-printcad-header", "");
    var status = document.createElement("span"); status.className = "pc-header-status"; status.setAttribute("data-role", "status");
    var drive = document.createElement("button"); drive.type = "button"; drive.className = "pc-header-btn pc-header-drive"; drive.setAttribute("data-role", "drive");
    drive.addEventListener("click", function () {
      if (S.isSignedIn()) syncHeader().catch(function () {});
      else (S.wantsDrive && S.wantsDrive() ? S.reconnect().then(syncHeader) : S.signIn()).catch(function (e) { console.warn("PrintCAD sign-in:", e); });
    });
    var settings = document.createElement("button"); settings.type = "button"; settings.className = "pc-header-btn pc-header-settings"; settings.textContent = "Settings"; settings.setAttribute("aria-label", "Settings");
    settings.addEventListener("click", openSettings);
    w.appendChild(status); w.appendChild(drive); w.appendChild(settings);
    return w;
  }
  function placeHeaders() {
    var added = false;
    [].forEach.call(document.querySelectorAll(".dashboard-topbar-actions, .toolbar-title-row-actions"), function (bar) {
      if (bar.querySelector("[data-printcad-header]")) return;
      var theme = bar.querySelector(".theme-switch:not(.language-switch)") || bar.querySelector(".theme-switch");
      var cluster = makeHeaderCluster();
      if (theme) bar.insertBefore(cluster, theme); else bar.appendChild(cluster);
      added = true;
    });
    if (added) render();
  }
  function render(st) {
    lastSt = st = st || lastSt;
    var on = S.isSignedIn(), rc = !on && S.wantsDrive && S.wantsDrive();
    if (st === "signed-out" && rc) st = "reconnect";
    panels = panels.filter(function (P) { return document.body.contains(P.w); });
    panels.forEach(function (P) {
      P.w.className = "pcd-settings pcs-" + st;
      if (!P.busy) P.txt.textContent = statusText[st] || st;
      P.inB.style.display = on ? "none" : "";
      P.inB.textContent = rc ? "Reconnect Drive" : "Sign in with Google";
      P.outB.style.display = P.allB.style.display = P.resB.style.display = P.cleanB.style.display = on ? "" : "none";
      P.chB.style.display = on || rc ? "" : "none";
      P.where.textContent = !on ? "" : (S.account() ? S.account() + " · " : "") + (S.place() === "folder" ? "My Drive › PrintCaddy" : "Hidden storage. Change Google Drive puts your designs in a folder you can see.");
      P.allB.disabled = P.resB.disabled = P.cleanB.disabled = !app();
    });
    var DRIVE_ICON = '<svg class="pc-drive-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" d="M17.6 18.6H9.2a6.2 6.2 0 0 1-1.2-12.2A6.4 6.4 0 0 1 16.2 8a4.6 4.6 0 0 1 1.4 10.6z"/><g class="pc-drive-arrows" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8.7 12.3a3.15 3.15 0 0 1 5.3-1.5"/><path d="M13.15 9.35l1.15 1.55-1.85.15"/><path d="M15.3 13.5a3.15 3.15 0 0 1-5.3 1.5"/><path d="M10.85 16.4l-1.15-1.55 1.85-.15"/></g></svg>';
    [].forEach.call(document.querySelectorAll("[data-printcad-header]"), function (w) {
      var status = w.querySelector("[data-role=status]"), drive = w.querySelector("[data-role=drive]");
      if (!status || !drive) return;
      var home = !!w.closest(".dashboard-topbar");
      var tip = on ? (headerStatus[st] || statusText[st] || "Drive on") : (rc ? "Sync with Google Drive" : "Sign in to Google Drive");
      // The button itself tells the state: green when everything is on Drive, red after an error, plain otherwise.
      status.hidden = true;
      drive.setAttribute("data-sync", !on ? "" : st === "error" ? "error" : st === "saved" || st === "signed-in" ? "ok" : "");
      if (home) {
        if (!drive.querySelector(".pc-drive-ico")) drive.innerHTML = DRIVE_ICON;
        drive.classList.toggle("is-on", !!on);
        drive.classList.toggle("is-syncing", st === "saving" || st === "pending" || st === "connecting");
      } else {
        var word = on || rc ? "Sync" : "Sign in";
        if (drive.textContent !== word || drive.querySelector("svg")) drive.textContent = word;
        drive.classList.remove("is-on", "is-syncing");
      }
      drive.title = tip;
      drive.setAttribute("aria-label", tip);
    });
  }
  function dialog(all) {
    var files = all.filter(function (x) { return /\.lyl$/.test(x.name); }), pngs = {};
    all.forEach(function (x) { if (/\.png$/.test(x.name)) pngs[(x.appProperties && x.appProperties.designId) || x.name] = x; });
    var d = document.createElement("div"); d.className = "pcs-dlg";
    var box = document.createElement("div"); box.className = "pcs-box";
    box.innerHTML = "<h3 style='margin:0 0 8px'>Your designs on Google Drive</h3>";
    if (!files.length) box.appendChild(document.createTextNode("No designs on Drive yet."));
    var ul = document.createElement("ul"); ul.style.cssText = "list-style:none;padding:0;margin:0 0 10px";
    files.forEach(function (f) {
      var li = document.createElement("li"), lab = document.createElement("label"), cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = true; cb.value = f.id; lab.appendChild(cb);
      var png = pngs[window.PrintCADDriveMerge.designId(f)] || pngs[f.name.replace(/\.lyl$/, ".png")];
      if (png) {
        var img = document.createElement("img"); img.alt = ""; img.className = "pcd-thumb";
        S.load(png.id, "blob").then(function (b) { img.src = URL.createObjectURL(b); }).catch(function () {});
        lab.appendChild(img);
      }
      lab.appendChild(document.createTextNode(" " + ((f.appProperties && f.appProperties.name) || window.PrintCADDriveMerge.parseName(f.name).name)));
      var meta = document.createElement("span"); meta.style.color = "#777";
      meta.textContent = new Date(f.modifiedTime).toLocaleString() + " · " + Math.max(1, Math.round(f.size / 1024)) + " KB";
      li.appendChild(lab); li.appendChild(meta); ul.appendChild(li);
    });
    box.appendChild(ul);
    var msg = document.createElement("div"); msg.style.margin = "6px 0";
    var go = btn("Restore selected", function () {
      var ids = [].slice.call(ul.querySelectorAll("input:checked")).map(function (c) { return c.value; });
      var pick = files.filter(function (f) { return ids.indexOf(f.id) >= 0; });
      if (!pick.length) return;
      go.disabled = true; msg.textContent = "Downloading " + pick.length + "…";
      restore(pick, all).then(function (r) { msg.textContent = "Added " + r.added + ", updated " + r.updated + ", already up to date " + (r.skipped + r.uploaded) + "."; setTimeout(function () { d.remove(); }, 2500); }, function (e) { go.disabled = false; msg.textContent = "Failed: " + (e && e.message || e); });
    });
    box.appendChild(msg); box.appendChild(go); box.appendChild(document.createTextNode(" "));
    box.appendChild(btn("Close", function () { d.remove(); }));
    d.appendChild(box); d.onclick = function (e) { if (e.target === d) d.remove(); };
    document.body.appendChild(d);
  }
  /* ---------- Change Google Drive ----------
   * Copies every design straight from the Drive in use to the PrintCaddy folder of the one picked, checks each, and only
   * then changes over. Until that moment nothing has changed; the copies in the old Drive stay either way. */
  function plural(n) { return n + (n === 1 ? " design" : " designs"); }
  function changeDrive(hint) {
    if (document.querySelector(".pcd-change")) return;
    var d = document.createElement("div"); d.className = "pcs-dlg pcd-change";
    var box = document.createElement("div"); box.className = "pcs-box"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Change Google Drive");
    d.appendChild(box); document.body.appendChild(d);
    var busy = false, stop = false, off = null, from = "";
    function shut() { if (busy) return; if (off) off(); document.removeEventListener("keydown", key, true); d.remove(); }
    function key(e) { if (e.key === "Escape") { e.stopPropagation(); shut(); } }
    document.addEventListener("keydown", key, true);
    d.addEventListener("click", function (e) { if (e.target === d) shut(); });
    function show(title, lines, buttons, bar) {
      box.textContent = "";
      var h = document.createElement("h3"); h.textContent = title; box.appendChild(h);
      lines.forEach(function (t) { var p = document.createElement("p"); p.textContent = t; box.appendChild(p); });
      if (bar) box.appendChild(bar);
      var row = document.createElement("div"); row.className = "pcd-change-row"; buttons.forEach(function (b) { row.appendChild(b); }); box.appendChild(row);
      if (buttons[0]) buttons[0].focus({ preventScroll: true });
    }
    function first(problem) {
      if (!S.isSignedIn()) {
        show("Change Google Drive", [problem || "First sign in to the Google Drive you use now, so its designs can be copied."], [
          btn(S.wantsDrive() ? "Reconnect Drive" : "Sign in with Google", function () { (S.wantsDrive() ? S.reconnect() : S.signIn()).catch(function (e) { first("That did not work: " + (e && e.message || e)); }); }, "pcd-main"),
          btn("Cancel", shut)]);
        return;
      }
      show("Change Google Drive", (problem ? [problem] : []).concat([
        S.place() === "hidden" ? "Pick the Google account to use from now on. To stay with this account and only get the folder, pick the same one again." : "Pick the Google account to use from now on.",
        "PrintCaddy makes a folder named PrintCaddy in its Google Drive, with one folder for each design, and copies all your designs there. It can only see files it made itself.",
        "Your designs in the Drive you use now" + (from ? " (" + from + ")" : "") + " stay there as they are."
      ]), [btn("Choose Google account", pick, "pcd-main"), btn("Cancel", shut)]);
    }
    function pick() {
      if (!window.PrintCADDriveMerge) return;
      show("Change Google Drive", ["Waiting for Google…"], [btn("Cancel", shut)]);
      S.connectOther({ hint: hint }).then(function (other) {
        if (!d.isConnected) return;
        if (S.place() === "folder" && other.email && other.email === from) { first("PrintCaddy already uses the Drive of " + from + "."); return; }
        return copy(other);
      }).catch(function (e) {
        busy = switching = false;
        if (!d.isConnected) return;
        var m = e && e.message || String(e);
        first(m === "stopped" ? "Stopped. PrintCaddy still uses the Drive you had." :
          /popup_closed|cancel/i.test(m) ? "No account was chosen." : "PrintCaddy still uses the Drive you had. " + m);
      });
    }
    function copy(other) {
      busy = true; stop = false;
      var bar = document.createElement("progress"), what = document.createElement("p"); bar.max = 1; bar.value = 0; what.setAttribute("role", "status");
      var holder = document.createElement("div"); holder.appendChild(bar); holder.appendChild(what);
      show("Copying your designs", ["To the PrintCaddy folder" + (other.email ? " of " + other.email : "") + ". Keep this page open."], [btn("Stop", function () { stop = true; what.textContent = "Stopping…"; })], holder);
      var target = makeEngine(other), result;
      return commitNow("now").then(flushAll).then(function () {
        switching = true;
        return engine();
      }).then(function (E) {
        return target.copyFrom(E, function (n, all, name) {
          if (stop) throw new Error("stopped");
          bar.max = all || 1; bar.value = n; what.textContent = name ? (n + 1) + " of " + all + ": " + name : "Checking…";
        }).then(function (r) {
          if (stop) throw new Error("stopped");
          result = r;
          return target.clearSign().catch(function () {}).then(function () { return E.leaveSign(other.email).catch(function () {}); });
        });
      }).then(function () {
        // Cards whose design has not been fetched here yet now point at the copy.
        var book = readBook();
        Object.keys(book).forEach(function (id) { if (result.map[id]) book[id] = Object.assign({}, book[id], result.map[id]); });
        writeBook(book);
        engineP = null; synced = false; switching = false;
        S.adopt(other);
        what.textContent = "Adding what was only on this device…";
        return backupAll().then(function () { return ""; }, function () { return "Some designs that are only on this device could not be copied yet. Use “Back up all” to try again."; });
      }).then(function (left) {
        busy = false; from = other.email;
        show("Google Drive changed", ["PrintCaddy now saves to the PrintCaddy folder" + (other.email ? " of " + other.email : "") + ". " +
          plural(result.total) + (result.total === 1 ? " was" : " were") + " checked there."].concat(left ? [left] : [], ["On your other devices, open PrintCaddy and it will offer to change over too."]), [btn("Done", shut, "pcd-main")]);
        render();
      });
    }
    off = S.onStatus(function () { if (!busy && box.querySelector(".pcd-main") && box.dataset.on !== String(S.isSignedIn())) { box.dataset.on = String(S.isSignedIn()); first(); } });
    box.dataset.on = String(S.isSignedIn());
    first();
    engine().catch(function () {});
    if (S.isSignedIn()) S.about().then(function (m) { from = m; if (!busy && box.textContent.indexOf("Pick the Google account") >= 0) first(); }, function () {});
  }
  /* Another device has changed over; this one still saves to the Drive that was left. */
  var toldMoved = false;
  function noticeMoved(r) {
    if (!r || !r.moved || toldMoved || document.querySelector(".pcd-change")) return;
    toldMoved = true;
    var n = document.createElement("div"); n.className = "pcd-moved"; n.setAttribute("role", "status");
    var t = document.createElement("span");
    t.textContent = "Your designs moved to the PrintCaddy folder" + (r.moved.to ? " in the Google Drive of " + r.moved.to : "") + ". This device still uses the old place.";
    n.appendChild(t);
    n.appendChild(btn("Change this device too", function () { n.remove(); changeDrive(r.moved.to); }, "pcd-main"));
    n.appendChild(btn("Not now", function () { n.remove(); }));
    document.body.appendChild(n);
  }
  function makePanel(corner) {
    var P = { corner: corner }, w = P.w = document.createElement("div");
    w.setAttribute("role", "region"); w.setAttribute("aria-label", "Google Drive backup");
    var dot = document.createElement("span"); dot.className = "pcs-dot";
    P.txt = document.createElement("span"); P.txt.className = "pcd-txt";
    P.inB = btn("Sign in with Google", function () { (S.wantsDrive && S.wantsDrive() ? S.reconnect() : S.signIn()).catch(function (e) { console.warn("PrintCAD sign-in:", e); }); }, "pcd-signin");
    P.allB = btn("Back up all", function () {
      P.allB.disabled = true; P.busy = true;
      backupAll().then(function (n) { P.txt.textContent = "Backed up " + n + " designs"; }, function (e) { P.txt.textContent = "Backup failed: " + (e && e.message || e); })
        .finally(function () { P.allB.disabled = false; setTimeout(function () { P.busy = false; }, 4000); });
    }, "pcd-all");
    P.resB = btn("Drive designs…", function () { engine().then(function (E) { return E.listLive(); }).then(function (L) { dialog(L.files); }, function (e) { P.txt.textContent = "List failed: " + (e && e.message || e); }); }, "pcd-restore");
    P.cleanB = btn("Clean up duplicates", function () {
      P.cleanB.disabled = true; P.busy = true; P.txt.textContent = "Looking for duplicates…";
      cleanup().then(function (r) { P.txt.textContent = "Moved " + r.drive.moved + " older Drive copies to old-duplicates, removed " + r.local.removed.length + " local copies"; },
        function (e) { P.txt.textContent = "Clean-up failed: " + (e && e.message || e); })
        .finally(function () { P.cleanB.disabled = false; setTimeout(function () { P.busy = false; }, 6000); });
    }, "pcd-clean");
    P.chB = btn("Change Google Drive…", function () { changeDrive(); }, "pcd-changer");
    P.outB = btn("Sign out", function () {
      var only = Object.keys(readBook()).length;
      if (only && !P.sure) {
        P.sure = true; P.busy = true; P.outB.textContent = "Sign out anyway";
        P.txt.textContent = plural(only) + (only === 1 ? " is" : " are") + " only in this Google Drive and will not open while signed out. To use another account, choose Change Google Drive instead.";
        setTimeout(function () { P.sure = P.busy = false; P.outB.textContent = "Sign out"; render(); }, 12000);
        return;
      }
      P.sure = P.busy = false; P.outB.textContent = "Sign out"; S.signOut();
    }, "pcd-signout");
    if (!corner) {
      var h = document.createElement("div"); h.className = "pcd-settings-head";
      h.innerHTML = "<strong>Google account &amp; Drive backup</strong><span>While signed in, a saved design is copied to your Google Drive.</span>";
      w.appendChild(h);
    }
    var row = document.createElement("div"); row.className = "pcd-row";
    [dot, P.txt].forEach(function (n) { row.appendChild(n); }); w.appendChild(row);
    var bar = document.createElement("div"); bar.className = "pcd-row";
    P.where = document.createElement("div"); P.where.className = "pcd-where"; w.appendChild(P.where);
    [P.inB, P.allB, P.resB, P.cleanB, P.chB, P.outB].forEach(function (n) { bar.appendChild(n); }); w.appendChild(bar);
    if (!cfg.googleClientId) { P.inB.disabled = true; }
    panels.push(P); return P;
  }
  function mount() {
    render("signed-out");
    placeHeaders();
    /* Settings dialog: the app leaves an empty [data-printcad-drive-settings] slot to fill. */
    function row(title, hint, control) {
      var lab = document.createElement("label"); lab.className = "workspace-toggle";
      var copy = document.createElement("span"); copy.className = "workspace-toggle-copy";
      var strong = document.createElement("span"); strong.textContent = title; copy.appendChild(strong);
      if (hint) { var small = document.createElement("small"); small.textContent = hint; copy.appendChild(small); }
      lab.appendChild(copy); lab.appendChild(control); return lab;
    }
    function makeSaveSection() {
      var w = document.createElement("div"); w.className = "pc-save-settings";
      var head = document.createElement("div"); head.className = "workspace-section-heading";
      head.innerHTML = "<strong>Sync &amp; saving</strong><span>Edits are saved on this device, then copied to Google Drive.</span>";
      w.appendChild(head);
      var sel = document.createElement("select"); sel.setAttribute("aria-label", "Auto-save interval");
      [["30000", "30 s"], ["60000", "1 min"], ["120000", "2 min"], ["300000", "5 min"], ["600000", "10 min"], ["0", "Off (manual only)"]].forEach(function (o) {
        var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op);
      });
      w.appendChild(row("Auto-save interval", "How often saved changes are copied to Google Drive.", sel));
      function box(k) { var i = document.createElement("input"); i.type = "checkbox"; i.dataset.k = k; return i; }
      w.appendChild(row("Save after every edit", "Saves on this device a moment after each edit. Off waits for the interval.", box("saveEveryEdit")));
      w.appendChild(row("Only save when something changed", "Off saves and syncs on every tick, even if nothing changed.", box("onlyWhenChanged")));
      w.appendChild(row("Sync to Google Drive", "Off keeps the save on this device.", box("syncDrive")));
      w.appendChild(row("Save when going Home", "Writes the open design before the start page.", box("saveOnHome")));
      w.appendChild(row("Save when closing or leaving the tab", "Best effort when the tab is hidden or closed.", box("saveOnLeave")));
      var now = document.createElement("button"); now.type = "button"; now.className = "pc-save-now"; now.textContent = "Save now";
      now.addEventListener("click", function () { commitNow("now"); });
      w.appendChild(now);
      w.addEventListener("change", function (e) {
        var t = e.target, patch = {};
        if (t.tagName === "SELECT") patch.intervalMs = Number(t.value);
        else if (t.dataset && t.dataset.k) patch[t.dataset.k] = !!t.checked;
        else return;
        writeSaveSettings(Object.assign({}, saveSettings, patch));
      });
      savePanel = w; paintSave(); return w;
    }
    openHomeSettings = function () {
      if (document.querySelector(".pc-start-settings")) return;
      var overlay = document.createElement("div"); overlay.className = "pc-start-settings";
      var box = document.createElement("div"); box.className = "pc-start-settings-box";
      box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Settings");
      var head = document.createElement("div"); head.className = "pc-start-settings-head";
      var title = document.createElement("strong"); title.textContent = "Settings";
      var close = document.createElement("button"); close.type = "button"; close.className = "pc-header-btn"; close.textContent = "Close";
      close.addEventListener("click", function () { overlay.remove(); });
      head.appendChild(title); head.appendChild(close);
      box.appendChild(head); box.appendChild(makeSaveSection()); box.appendChild(makePanel(false).w); if (window.PrintCaddyWelcome) box.appendChild(window.PrintCaddyWelcome.panel());
      /* The whole settings window works without a design open too: what it changes is the default for new designs. */
      var all = document.createElement("button"); all.type = "button"; all.className = "pc-header-btn pc-start-settings-all"; all.textContent = "All settings";
      all.addEventListener("click", function () { overlay.remove(); window.dispatchEvent(new Event("printcaddy:open-start-settings")); });
      box.appendChild(all);
      overlay.appendChild(box);
      paintSave();
      overlay.addEventListener("click", function (e) { if (e.target === overlay) overlay.remove(); });
      document.body.appendChild(overlay);
      render();
    };
    function fill() {
      [].forEach.call(document.querySelectorAll("[data-printcad-drive-settings]"), function (slot) {
        var added = false;
        if (!slot.querySelector(".pc-save-settings")) { slot.insertBefore(makeSaveSection(), slot.firstChild); added = true; }
        if (!slot.querySelector(".pcd-settings")) { slot.appendChild(makePanel(false).w); if (window.PrintCaddyWelcome) slot.appendChild(window.PrintCaddyWelcome.panel()); added = true; }
        if (added) render();
      });
      paintSave();
    }
    var syncBtn = null;
    function syncButton() {
      if (syncBtn && syncBtn.isConnected) return syncBtn;
      syncBtn = document.createElement("button");
      syncBtn.type = "button";
      syncBtn.setAttribute("data-pc-sync-nav", "");
      syncBtn.innerHTML = "<i class=\"pc-nav-ico\" aria-hidden=\"true\"></i><span>Sync &amp; saving</span><span class=\"pc-sync-nav-value\"></span>";
      syncBtn.addEventListener("click", function () {
        var modal = document.querySelector(".workspace-modal:not(.shortcuts-modal)");
        var nav = modal && modal.querySelector(".workspace-settings-nav");
        if (!modal || !nav) return;
        modal.__pcSyncLock = true;
        if (!modal.querySelector("[data-printcad-drive-settings]")) {
          var appearance = nav.querySelector("button:not([data-pc-sync-nav])");
          if (appearance) appearance.click();
        }
        modal.dataset.pcSyncPage = "1";
        modal.__pcSyncLock = false;
        placeSyncBtn();
      });
      return syncBtn;
    }
    function placeSyncBtn() {
      var labels = { 0: "Off", 30000: "30 s", 60000: "1 min", 120000: "2 min", 300000: "5 min", 600000: "10 min" };
      var modal = document.querySelector(".workspace-modal:not(.shortcuts-modal)");
      var nav = modal && modal.querySelector(".workspace-settings-nav");
      if (!modal || !nav) return;
      syncBtn = syncButton();
      // The first entry of the menu itself, so it scrolls and lines up with the others.
      var place = nav.querySelector('[data-pc-nav-slot="sync"]') || nav;
      if (syncBtn.parentNode !== place) place.insertBefore(syncBtn, place.firstChild);
      var on = modal.dataset.pcSyncPage === "1";
      if (syncBtn.classList.contains("active") !== on) syncBtn.classList.toggle("active", on);
      var value = syncBtn.querySelector(".pc-sync-nav-value");
      var text = labels[saveSettings.intervalMs] || "1 min";
      if (value.textContent !== text) value.textContent = text;
      if (!nav.__pcSyncWatch) {
        nav.__pcSyncWatch = true;
        nav.addEventListener("click", function (e) {
          if (modal.__pcSyncLock || (e.target.closest && e.target.closest("[data-pc-sync-nav]"))) return;
          delete modal.dataset.pcSyncPage;
          placeSyncBtn();
        });
      }
    }
    new MutationObserver(function () { placeHeaders(); fill(); placeSyncBtn(); }).observe(document.body, { childList: true, subtree: true });
    fill();
  }
  S.onStatus(function (st) { render(st); if (st === "signed-out" && !S.wantsDrive()) noteOnDrive(null); else tellCover(); if (st === "signed-out") synced = false; if (st === "signed-in") { autoSync(); flushAll(); } });
  window.addEventListener("printcad:app-ready", function () { render(S.isSignedIn() ? "signed-in" : "signed-out"); autoSync(); });
  window.addEventListener("printcad:view", function () { render(); });

  function start() {
    mount();
    if (!cfg.googleClientId) { statusText["signed-out"] = "Drive sync not configured"; render(); return; }
    S.init({ clientId: cfg.googleClientId, appName: "PrintCAD", debounceMs: 2000 }).catch(function () {});
  }
  watchProjectList();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.PrintCADDrive = { changeDrive: changeDrive, backupAll: backupAll, restore: restore, cleanup: cleanup, engine: engine, homeSync: homeSync, syncEveryMs: saveSettings.intervalMs, fullSync: fullSync, owed: function () { return Object.keys(owed()).length; }, runSyncTick: syncTick, saveNow: function () { return commitNow("now"); }, getSaveSettings: function () { return window.PrintCADSaveSettings.get(); }, setSaveSettings: writeSaveSettings, dirtyCount: function () { return deviceDirty ? 1 : Object.keys(waiting).length; } };
})();
