/* PrintCaddy Drive de-duplication + merge engine (no DOM; unit-tested with a mocked Drive).
 * Every design has a stable designId (the app's project id) and a lastModified time (ms, updated on every edit).
 * Drive design files carry both in appProperties: { kind:'design'|'thumb', designId, lastModified, createdAt, name }.
 * Legacy files have no appProperties: their id comes from the "<name>__<id>.lyl" file name, or, failing that, the name.
 * Rules: one Drive file per design; the newest lastModified wins; older copies are MOVED into the appData folder
 * "old-duplicates" (never deleted); a restore reuses the design's id, so it never makes a second local copy.
 * In a visible Drive the files lie in My Drive / PrintCaddy / <design name> /, one folder per design. Files are always
 * found by their appProperties, so a person may move or rename them. */
(function (root) {
  'use strict';
  var BACKUP = 'old-duplicates';
  function safe(n) { return String(n || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80).trim() || 'Untitled'; }
  /* A property holds 124 bytes with its key, and an accented letter or an emoji takes several. */
  function clip(n) { var out = Array.from(String(n || '')); while (unescape(encodeURIComponent(out.join(''))).length > 90) out.pop(); return out.join(''); }
  /* The name of a design's folder and files in the visible Drive. */
  function folderName(n) { return clip(safe(n)).trim() || 'Untitled'; }
  function fileName(id, name) { return safe(name) + '__' + id + '.lyl'; }
  function parseName(f) { var m = /^(.*)__([^_].*)\.(lyl|png)$/.exec(f); return m ? { name: m[1], id: m[2] } : { name: String(f).replace(/\.(lyl|png)$/, ''), id: null }; }
  function props(f) { return f.appProperties || {}; }
  function isLyl(f) { return /\.lyl$/.test(f.name) || props(f).kind === 'design'; }
  function isPng(f) { return /\.png$/.test(f.name) || props(f).kind === 'thumb'; }
  function designId(f) { return props(f).designId || parseName(f.name).id || null; }
  function baseName(f) { return props(f).name ? safe(props(f).name) : parseName(f.name).name; }
  function lastMod(f) { var p = Number(props(f).lastModified); return p > 0 ? p : (Date.parse(f.modifiedTime) || 0); }
  function createdAt(f) { var c = Number(props(f).createdAt); return c > 0 ? c : null; }
  function newer(a, b) { return lastMod(a) - lastMod(b) || (Date.parse(a.modifiedTime) || 0) - (Date.parse(b.modifiedTime) || 0) || (a.id < b.id ? 1 : -1); }
  function newestFirst(list) { return list.slice().sort(function (a, b) { return newer(b, a); }); }

  /* Group live design files into "same design" sets: same designId; or no id and same name;
   * or same name + same createdAt (one design that got a second id on another device). Union-find. */
  function groupDuplicates(files) {
    var parent = {}, by = {};
    function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function join(a, b) { a = find(a); b = find(b); if (a !== b) parent[a] = b; }
    files.forEach(function (f) {
      parent[f.id] = f.id;
      var id = designId(f), keys = [id ? 'id:' + id : 'name:' + baseName(f)];
      if (createdAt(f)) keys.push('lin:' + baseName(f) + '|' + createdAt(f));
      keys.forEach(function (k) { if (by[k]) join(f.id, by[k]); else by[k] = f.id; });
    });
    var groups = {};
    files.forEach(function (f) { var r = find(f.id); (groups[r] = groups[r] || []).push(f); });
    return Object.keys(groups).map(function (k) { return newestFirst(groups[k]); });
  }
  /* Local designs: same id can't happen; same name + same createdAt = a copy made by an older restore. */
  function groupLocal(designs) {
    var g = {};
    designs.forEach(function (d) { var k = safe(d.name) + '|' + (d.createdAt || 'x:' + d.id); (g[k] = g[k] || []).push(d); });
    return Object.keys(g).map(function (k) { return g[k].slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }); });
  }

  function createEngine(drive, app, opts) {
    opts = opts || {};
    var log = opts.log || function () {};
    var locks = {}, all = Promise.resolve();
    /* Saves of one design run one at a time; a cleanup/sync runs alone. */
    function withLock(key, fn) {
      var prev = Promise.all([locks[key] || Promise.resolve(), all]).catch(function () {});
      var p = prev.then(fn); locks[key] = p.catch(function () {}); return p;
    }
    function exclusive(fn) {
      var pend = Object.keys(locks).map(function (k) { return locks[k]; });
      var p = Promise.all(pend.concat([all])).catch(function () {}).then(fn); all = p.catch(function () {}); return p;
    }
    var folderP = null, FOLDER = 'application/vnd.google-apps.folder', making = {};
    function visible() { return !!(drive.place && drive.place() === 'folder'); }
    function backupFolder() {
      if (visible()) return listLive().then(function (L) { return homeFolder(L).then(function (home) { return folder(L, 'old', '', 'Older copies', home); }); });
      return folderP || (folderP = drive.ensureFolder(BACKUP).catch(function (e) { folderP = null; throw e; }));
    }
    /* Our folders of one kind (and one design), the one in use first: that with the most in it. Every device picks the same. */
    function foldersOf(L, kind, id) {
      function inside(d) { return L.files.concat(L.folders).filter(function (f) { return (f.parents || []).indexOf(d.id) >= 0; }).length; }
      return (L.folders || []).filter(function (f) { return props(f).kind === kind && (props(f).designId || '') === id; })
        .map(function (f) { return { f: f, n: inside(f) }; }).sort(function (a, b) { return b.n - a.n || (a.f.id < b.f.id ? -1 : 1); }).map(function (x) { return x.f; });
    }
    /* One of our folders in the visible Drive. A list can be minutes old by the time it is used (a long copy, a slow
     * line), so before a folder is made Drive is asked again, and the new one goes into the list. */
    function folder(L, kind, id, name, parent) {
      var there = foldersOf(L, kind, id)[0];
      if (there) {
        // The design has a new name; a folder a person has named keeps that name.
        if (kind === 'design-folder' && there.name === props(there).name && there.name !== name) {
          there.name = name;
          return drive.updateMeta(there.id, { name: name, appProperties: Object.assign({}, props(there), { name: name }) }).then(function () { return there.id; });
        }
        return Promise.resolve(there.id);
      }
      var key = kind + ':' + id;
      if (making[key]) return making[key].then(function (made) { note(made); return made; });
      function note(made) { if (!L.folders.some(function (f) { return f.id === made; })) L.folders.push({ id: made, name: name, mimeType: FOLDER, appProperties: p, parents: [parent || 'root'] }); }
      var p = { kind: kind, name: name }; if (id) p.designId = id;
      var made = making[key] = drive.listMeta("mimeType='" + FOLDER + "'").then(function (now) {
        var there = foldersOf({ files: [], folders: now }, kind, id)[0];
        return there ? there.id : drive.createFolder(name, p, parent);
      }).then(function (newId) { note(newId); return newId; });
      function forget() { if (making[key] === made) delete making[key]; }
      made.then(function () { var t = setTimeout(forget, 20000); if (t && t.unref) t.unref(); }, forget);
      return made;
    }
    function homeFolder(L) { return folder(L, 'home', '', 'PrintCaddy'); }
    function designFolder(L, id, name) { return homeFolder(L).then(function (home) { return folder(L, 'design-folder', id, folderName(name), home); }); }
    /* Writes a design's file and its picture: over target, or as new files where they belong. */
    function writeDesign(L, target, d, p, thumb, thumbProps, thumbOf) {
      var plain = visible(), base = plain ? folderName(d.name) : fileName(d.id, d.name).replace(/\.lyl$/, '');
      return (plain ? designFolder(L, d.id, d.name) : Promise.resolve(null)).then(function (home) {
        return drive.putFile(target ? target.id : null, base + '.lyl', d.bytes, p, target ? undefined : home || undefined).then(function (f) {
          if (!thumb) return { file: f, thumb: null };
          var old = target || thumbOf ? thumbsOf(target || thumbOf, L.files)[0] : null;
          return drive.putFile(old ? old.id : null, base + '.png', thumb, thumbProps, old ? undefined : home || undefined).then(function (t) { return { file: f, thumb: t }; });
        });
      });
    }
    function live(files, folder) {
      return files.filter(function (f) { return f.mimeType !== 'application/vnd.google-apps.folder' && props(f).kind !== 'old-duplicate' && (f.parents || []).indexOf(folder) < 0 && f.name !== BACKUP; });
    }
    function listLive() {
      if (visible()) return drive.listMeta().then(function (fs) {
        return { folder: null, folders: fs.filter(function (f) { return f.mimeType === FOLDER; }), files: fs.filter(function (f) { return f.mimeType !== FOLDER && props(f).kind !== 'old-duplicate'; }) };
      });
      return backupFolder().then(function (folder) { return drive.listMeta().then(function (fs) { return { folder: folder, files: live(fs, folder) }; }); });
    }
    function thumbsOf(file, files) {
      var id = designId(file), png = file.name.replace(/\.lyl$/, '.png');
      return files.filter(function (f) { return isPng(f) && (id && props(f).designId ? props(f).designId === id : f.name === png); });
    }
    /* Keep the data: move into old-duplicates and tag it. Nothing is ever deleted from Drive here. */
    function retire(f, folder) {
      if (!folder) return backupFolder().then(function (id) { return retire(f, id); });
      var p = Object.assign({}, props(f), { kind: 'old-duplicate', retiredAt: String(Date.now()) });
      return drive.updateMeta(f.id, { appProperties: p }, folder, (f.parents || []).filter(function (x) { return x !== folder; }));
    }
    function retireGroup(group, files, folder) {
      var keep = group[0], moved = [];
      return group.slice(1).reduce(function (p, f) {
        return p.then(function () { return retire(f, folder); }).then(function () { moved.push(f);
          return Promise.all(thumbsOf(f, files).filter(function (t) { return thumbsOf(keep, files).indexOf(t) < 0; }).map(function (t) { return retire(t, folder); })); });
      }, Promise.resolve()).then(function () { return { keep: keep, moved: moved }; });
    }

    /* Upload one local design: overwrite its one Drive file only if the local copy is newer. */
    function saveDesign(d) { return withLock(d.id, function () { return saveDesignInner(d); }); }
    function saveDesignInner(d) {
      {
        return listLive().then(function (L) {
          var mine = L.files.filter(function (f) { return isLyl(f) && (designId(f) === d.id || (!designId(f) && baseName(f) === safe(d.name))); });
          var g = newestFirst(mine), target = g[0] || null;
          var chain = g.length > 1 ? retireGroup(g, L.files, L.folder) : Promise.resolve();
          return chain.then(function () {
            var guard = root.PrintCADSyncGuard;
            if (!d.force && guard && guard.refuseUpload && guard.refuseUpload({ id: d.id, bytes: d.bytes, remoteTime: target ? lastMod(target) : 0, remoteHash: target && props(target).contentHash || '' })) {
              log('refuse clobber ' + d.id);
              try { if (guard.onUploadRefused) guard.onUploadRefused({ id: d.id, name: d.name, bytes: d.bytes, remoteTime: target ? lastMod(target) : 0, file: target }); } catch (e) {}
              return { status: 'remote-newer', file: target };
            }
            if (target && lastMod(target) >= d.lastModified && !d.force) { log('skip ' + d.id + ': Drive copy is as new or newer'); return { status: 'remote-newer', file: target }; }
            var p = { kind: 'design', designId: d.id, lastModified: String(d.lastModified), name: clip(d.name) };
            if (d.createdAt) p.createdAt = String(d.createdAt);
            if (d.objectCount != null && isFinite(Number(d.objectCount))) p.objectCount = String(d.objectCount);
            if (guard && guard.hashBytes && d.bytes) { try { p.contentHash = guard.hashBytes(d.bytes); } catch (e) {} }
            return writeDesign(L, target, d, p, d.thumb, { kind: 'thumb', designId: d.id, lastModified: String(d.lastModified) }).then(function (w) {
              var f = w.file;
              return afterWrite(d.id, f).then(function () {
                try { if (guard && guard.noteUploaded) guard.noteUploaded({ id: d.id, remoteTime: Number(p.lastModified) || d.lastModified, localTime: d.lastModified, hash: p.contentHash || '' }); } catch (e) {}
                return { status: target ? 'updated' : 'created', file: f };
              });
            });
          });
        });
      }
    }
    /* Another device may have created the same design at the same moment: keep the newest, move the rest. */
    function afterWrite(id, f) {
      return listLive().then(function (L) {
        var same = newestFirst(L.files.filter(function (x) { return isLyl(x) && designId(x) === id; }));
        if (same.length > 1) return retireGroup(same, L.files, L.folder);
      });
    }

    /* Bring Drive designs into this device. Never makes a second local copy: the design's id is reused and a local
     * copy (same id, or same name with no id / same name+created) is overwritten only when Drive's is newer. */
    function restoreFiles(files, allFiles, ro) {
      var locals = app.listDesigns(), res = { added: 0, updated: 0, skipped: 0, uploaded: 0 };
      return files.reduce(function (p, f) {
        return p.then(function () {
          var id = designId(f), cr = createdAt(f);
          var local = (id && locals.filter(function (d) { return d.id === id; })[0]) ||
            locals.filter(function (d) { return safe(d.name) === baseName(f) && (!id || (cr && d.createdAt === cr)); })[0] || null;
          if (!local && ro && ro.onlyExisting) { res.skipped++; return; }
          var force = !!(ro && ro.force); // the person chose the Drive copy, even over a newer one here
          if (local && !force && root.PrintCADSyncGuard && root.PrintCADSyncGuard.blockRemoteOverwrite && root.PrintCADSyncGuard.blockRemoteOverwrite(local.id)) { res.skipped++; return; }
          if (local && !force && (local.updatedAt || 0) >= lastMod(f)) {
            if ((local.updatedAt || 0) === lastMod(f)) { res.skipped++; return; }
            if (root.PrintCADSyncGuard && root.PrintCADSyncGuard.refuseUpload && root.PrintCADSyncGuard.refuseUpload({ id: local.id, remoteTime: lastMod(f), remoteHash: props(f).contentHash || '' })) { res.skipped++; return; }
            return app.designBytes(local.id).then(function (b) { if (!b) return;
              res.uploaded++; return saveDesignInner({ id: local.id, name: local.name, createdAt: local.createdAt, lastModified: local.updatedAt, bytes: b }); });
          }
          return drive.load(f.id, 'arraybuffer').then(function (buf) {
            var thumb = thumbsOf(f, allFiles || files)[0];
            return (thumb ? drive.load(thumb.id, 'arraybuffer').catch(function () { return null; }) : Promise.resolve(null)).then(function (tb) {
              var useId = id || (local && local.id) || null;
              return app.upsertDesign({ id: useId, bytes: new Uint8Array(buf), updatedAt: lastMod(f), thumbnail: tb ? new Uint8Array(tb) : null, force: force,
                replaceIds: local && local.id !== useId ? [local.id] : [] });
            }).then(function (r) {
              if (!r || r.status === 'skipped') { res.skipped++; return; }
              if (local) res.updated++; else res.added++;
              if (!id || props(f).designId !== r.id) { // backfill the id on a legacy Drive file
                var p = Object.assign({}, props(f), { kind: 'design', designId: r.id, lastModified: String(lastMod(f)), name: baseName(f) });
                return drive.updateMeta(f.id, visible() ? { appProperties: p } : { name: fileName(r.id, baseName(f)), appProperties: p });
              }
            });
          });
        });
      }, Promise.resolve()).then(function () { return res; });
    }
    /* The name a design should have on Drive: that of the card here if it was renamed since, or else what the file says. */
    function rightName(f, locals) {
      var here = locals.filter(function (d) { return d.id === designId(f); })[0], there = props(f).name || parseName(f.name).name;
      return here && here.name && (here.updatedAt || 0) > lastMod(f) ? here.name : there;
    }
    function wrongNames(L, locals) {
      return L.files.filter(isLyl).filter(function (f) {
        var id = designId(f), name = rightName(f, locals), dir = foldersOf(L, 'design-folder', id)[0];
        return id && props(f).kind === 'design' && (clip(name) !== props(f).name || (dir && dir.name === props(dir).name && dir.name !== folderName(name)));
      });
    }
    function extraFolders(L) {
      var seen = {}, out = [];
      L.folders.forEach(function (f) {
        var kind = props(f).kind, id = props(f).designId || '', key = kind + ':' + id;
        if (['home', 'old', 'design-folder'].indexOf(kind) < 0 || seen[key]) return;
        seen[key] = true;
        var all = foldersOf(L, kind, id);
        all.slice(1).forEach(function (x) { out.push({ from: x, to: all[0] }); });
      });
      return out;
    }
    /* One PrintCaddy folder, one folder per design in it, each named like its design. What lies in a second one is moved
     * over; the second one goes to Drive's bin only when a new look shows it empty. */
    function tidyInner() {
      if (!visible()) return Promise.resolve({ merged: 0, renamed: 0 });
      function each(list, fn) { return list.reduce(function (p, x) { return p.then(function () { return fn(x); }); }, Promise.resolve()); }
      function merge(round, done) {
        return listLive().then(function (L) {
          var extra = extraFolders(L);
          if (!extra.length || !round) return { L: L, done: done };
          return each(extra, function (x) {
            return each(L.files.concat(L.folders).filter(function (f) { return (f.parents || []).indexOf(x.from.id) >= 0; }), function (f) {
              return drive.updateMeta(f.id, {}, x.to.id, [x.from.id]);
            });
          }).then(listLive).then(function (after) {
            return each(extra, function (x) {
              var full = after.files.concat(after.folders).some(function (f) { return (f.parents || []).indexOf(x.from.id) >= 0; });
              if (full) return null;
              done++;
              return drive.remove(x.from.id);
            });
          }).then(function () { return merge(round - 1, done); });
        });
      }
      return merge(4, 0).then(function (r) {
        var wrong = wrongNames(r.L, app.listDesigns()), locals = app.listDesigns();
        return each(wrong, function (f) {
          var id = designId(f), name = rightName(f, locals), dir = foldersOf(r.L, 'design-folder', id)[0];
          return drive.updateMeta(f.id, { name: folderName(name) + '.lyl', appProperties: Object.assign({}, props(f), { name: clip(name) }) }).then(function () {
            return each(thumbsOf(f, r.L.files), function (t) { return drive.updateMeta(t.id, { name: folderName(name) + '.png' }); });
          }).then(function () { return dir ? folder(r.L, 'design-folder', id, folderName(name)) : null; });
        }).then(function () { return { merged: r.done, renamed: wrong.length }; });
      });
    }
    function tidy() { return exclusive(tidyInner); }
    /* Copies every design of another Drive into this one, file by file, and checks each. Nothing is changed over there.
     * A design that is here already is left alone unless the other Drive has a newer one, so it can be run again. */
    function copyFrom(source, onProgress) {
      return exclusive(function () {
        var map = {}, copied = 0, kept = 0;
        return Promise.all([source.listLive(), listLive()]).then(function (both) {
          var from = both[0], L = both[1];
          // By id only: two designs that merely look alike both go along.
          var newest = {};
          from.files.filter(isLyl).forEach(function (f) { var id = designId(f) || ('drive-' + f.id); if (!newest[id] || newer(f, newest[id]) > 0) newest[id] = f; });
          var designs = Object.keys(newest).map(function (id) { return newest[id]; });
          var say = function (n, name) { if (onProgress) onProgress(n, designs.length, name); };
          return designs.reduce(function (p, f, i) {
            return p.then(function () {
              var id = designId(f) || ('drive-' + f.id), name = props(f).name || parseName(f.name).name, when = lastMod(f);
              say(i, name);
              var here = newestFirst(L.files.filter(function (x) { return isLyl(x) && designId(x) === id; }))[0] || null;
              if (here && (lastMod(here) > when || (lastMod(here) === when && (!f.size || here.size === f.size)))) {
                kept++;
                var t = thumbsOf(here, L.files)[0];
                map[id] = { fileId: here.id, thumbId: t ? t.id : '', updatedAt: lastMod(here) };
                return;
              }
              var pic = thumbsOf(f, from.files)[0];
              return Promise.all([source.load(f.id, 'arraybuffer'), pic ? source.load(pic.id, 'arraybuffer').catch(function () { return null; }) : null]).then(function (got) {
                var bytes = new Uint8Array(got[0]);
                if (!bytes.length || (f.size && bytes.length !== f.size)) throw new Error('"' + name + '" did not download completely.');
                var p2 = Object.assign({}, props(f), { kind: 'design', designId: id, lastModified: String(when), name: clip(name) });
                // An older one that is here is not written over: it goes to the older copies once the new one is safe.
                return writeDesign(L, null, { id: id, name: name, bytes: bytes }, p2, got[1] && new Uint8Array(got[1]), { kind: 'thumb', designId: id, lastModified: String(when) }, here).then(function (w) {
                  var sum = w.file.md5Checksum || w.file.md5;
                  if ((f.md5 && sum && f.md5 !== sum) || (w.file.size != null && Number(w.file.size) !== bytes.length)) throw new Error('"' + name + '" did not arrive unchanged.');
                  copied++;
                  map[id] = { fileId: w.file.id, thumbId: w.thumb ? w.thumb.id : '', updatedAt: when };
                  return here ? retire(here, null) : null;
                });
              });
            });
          }, Promise.resolve()).then(function () { say(designs.length, ''); return tidyInner(); }).then(listLive).then(function (after) {
            // Looked at once more as a whole: every design has to be in the new place, as new as over there.
            var lost = designs.filter(function (f) {
              var id = designId(f) || ('drive-' + f.id);
              return !after.files.some(function (x) { return isLyl(x) && designId(x) === id && lastMod(x) >= lastMod(f); });
            });
            if (lost.length) throw new Error('Missing after copying: ' + lost.map(baseName).join(', '));
            return { total: designs.length, copied: copied, kept: kept, map: map };
          });
        });
      });
    }
    function sync(ro) {
      return exclusive(function () { return cleanupDrive(); }).then(function (c) {
        return exclusive(function () { return listLive().then(function (L) { return restoreFiles(L.files.filter(isLyl), L.files, ro); }); })
          .then(function (r) { r.cleanup = c; return r; });
      });
    }
    /* Metadata only. Does not download or upload package bytes and does not parse them. */
    function syncIndex(ro) {
      ro = ro || {};
      return listLive().then(function (L) {
        var locals = app.listDesigns(), res = { compared: 0, remoteNewer: 0, localNewer: 0, same: 0, skipped: 0, downloaded: 0, remoteOnly: [], moved: null, times: {} };
        var sign = L.files.filter(function (f) { return props(f).kind === 'moved'; })[0];
        if (sign) res.moved = { to: props(sign).to || '' };
        res.untidy = visible() && (extraFolders(L).length > 0 || wrongNames(L, locals).length > 0);
        L.files.filter(isLyl).forEach(function (f) {
          var id = designId(f), cr = createdAt(f);
          var local = (id && locals.filter(function (d) { return d.id === id; })[0]) ||
            locals.filter(function (d) { return safe(d.name) === baseName(f) && (!id || (cr && d.createdAt === cr)); })[0] || null;
          if (!local) {
            var thumb = thumbsOf(f, L.files)[0];
            var count = Number(props(f).objectCount);
            res.remoteOnly.push({
              id: id || ('drive-' + f.id),
              name: props(f).name || baseName(f),
              updatedAt: lastMod(f),
              createdAt: cr || lastMod(f),
              shapes: isFinite(count) ? count : 0,
              fileId: f.id,
              thumbId: thumb ? thumb.id : null
            });
            res.remoteNewer++;
            res.times[id || ('drive-' + f.id)] = lastMod(f);
            return;
          }
          res.compared++;
          var remoteT = lastMod(f), localT = local.updatedAt || 0;
          res.times[local.id] = Math.max(remoteT, res.times[local.id] || 0);
          if (remoteT > localT + 1) res.remoteNewer++;
          else if (localT > remoteT + 1) res.localNewer++;
          else res.same++;
        });
        return res;
      });
    }

    /* One-time cleanup. Backfills ids/created times on legacy Drive files, then keeps the newest of each set. */
    function cleanupDrive() {
      return listLive().then(function (L) {
        var need = L.files.filter(function (f) { return isLyl(f) && (!props(f).designId || !createdAt(f)); });
        return need.reduce(function (p, f) {
          return p.then(function () {
            return drive.load(f.id, 'arraybuffer').then(function (b) { return app.inspectDesign ? app.inspectDesign(new Uint8Array(b)) : null; }).then(function (info) {
              var id = designId(f) || (info && info.id) || (opts.newId ? opts.newId() : 'project-' + Math.random().toString(36).slice(2));
              var p2 = Object.assign({}, props(f), { kind: 'design', designId: id, lastModified: String(lastMod(f)), name: (info && info.name) || baseName(f) });
              if (info && info.createdAt) p2.createdAt = String(info.createdAt);
              f.appProperties = p2;
              return drive.updateMeta(f.id, { appProperties: p2 });
            }).catch(function (e) { log('backfill failed ' + f.name + ': ' + e); });
          });
        }, Promise.resolve()).then(function () {
          var groups = groupDuplicates(L.files.filter(isLyl)).filter(function (g) { return g.length > 1; }), moved = 0;
          return groups.reduce(function (p, g) { return p.then(function () { return retireGroup(g, L.files, L.folder).then(function (r) { moved += r.moved.length; }); }); }, Promise.resolve())
            .then(function () { return { groups: groups.length, moved: moved }; });
        });
      });
    }
    /* Local copies of one design (same name + same created time): keep the newest edited; the older ones are first
     * copied into Drive's old-duplicates folder, and are only removed here once that copy is safely up. */
    function cleanupLocal() {
      return exclusive(function () {
        var groups = groupLocal(app.listDesigns()).filter(function (g) { return g.length > 1; }), removed = [];
        if (!groups.length) return { groups: 0, removed: [] };
        return backupFolder().then(function (folder) {
          return groups.reduce(function (p, g) {
            return p.then(function () {
              return g.slice(1).reduce(function (q, d) {
                return q.then(function () { return app.designBytes(d.id); }).then(function (b) {
                  if (!b) return;
                  return drive.putFile(null, fileName(d.id, d.name), b, { kind: 'old-duplicate', designId: d.id, lastModified: String(d.updatedAt || 0), keptAs: g[0].id }, folder)
                    .then(function () { removed.push(d.id); });
                });
              }, Promise.resolve());
            });
          }, Promise.resolve()).then(function () { return removed.length ? app.deleteDesigns(removed) : null; })
            .then(function () { return { groups: groups.length, removed: removed }; });
        });
      });
    }
    function cleanupAll() { return exclusive(cleanupDrive).then(function (d) { return cleanupLocal().then(function (l) { return { drive: d, local: l }; }); }); }

    /* A note in the Drive that was left, for this person's other devices. */
    function leaveSign(to) {
      return listLive().then(function (L) {
        var sign = L.files.filter(function (f) { return props(f).kind === 'moved'; })[0];
        return drive.putFile(sign ? sign.id : null, 'Moved to another place.txt', 'PrintCaddy now keeps these designs in another place on Google Drive.', { kind: 'moved', to: String(to || '').slice(0, 110) });
      });
    }
    /* Back in use: the note is out of date. */
    function clearSign() {
      return listLive().then(function (L) {
        return Promise.all(L.files.filter(function (f) { return props(f).kind === 'moved'; }).map(function (f) { return drive.remove(f.id); }));
      });
    }

    return { saveDesign: saveDesign, copyFrom: copyFrom, tidy: tidy, load: function (id, as) { return drive.load(id, as); }, leaveSign: leaveSign, clearSign: clearSign, restoreFiles: function (f, a, ro) { return exclusive(function () { return restoreFiles(f, a, ro); }); }, sync: sync, syncIndex: syncIndex,
      cleanupDrive: function () { return exclusive(cleanupDrive); }, cleanupLocal: cleanupLocal, cleanupAll: cleanupAll, listLive: listLive };
  }
  var M = { createEngine: createEngine, groupDuplicates: groupDuplicates, groupLocal: groupLocal, fileName: fileName, parseName: parseName, safe: safe, designId: designId, lastMod: lastMod, BACKUP: BACKUP };
  root.PrintCADDriveMerge = M;
  if (typeof module !== 'undefined' && module.exports) module.exports = M;
})(typeof window !== 'undefined' ? window : globalThis);
