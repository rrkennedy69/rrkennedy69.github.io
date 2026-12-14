/* Orthographic dimensioned drawing. Meshes are millimetres, Y-up, transforms already applied.
   Loaded only when the Dimensional Drawing panel opens. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PrintCADDrawingEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len(a) { return Math.hypot(a[0], a[1], a[2]); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  var PAPERS = { a4: [210, 297], letter: [215.9, 279.4], tabloid: [279.4, 431.8], a3: [297, 420] };

  function weld(meshes) {
    var vertices = [], faces = [], map = new Map();
    function id(p) {
      var k = (Math.round(p[0] * 20) / 20) + "," + (Math.round(p[1] * 20) / 20) + "," + (Math.round(p[2] * 20) / 20);
      if (map.has(k)) return map.get(k);
      var i = vertices.length;
      vertices.push([p[0], p[1], p[2]]);
      map.set(k, i);
      return i;
    }
    (meshes || []).forEach(function (m) {
      if (!m || !m.vertices || !m.faces) return;
      m.faces.forEach(function (f) {
        if (!m.vertices[f[0]] || !m.vertices[f[1]] || !m.vertices[f[2]]) return;
        var a = id(m.vertices[f[0]]), b = id(m.vertices[f[1]]), c = id(m.vertices[f[2]]);
        if (a !== b && b !== c && a !== c) faces.push([a, b, c]);
      });
    });
    return { vertices: vertices, faces: faces };
  }

  function prepare(geom) {
    var edgeMap = new Map(), normals = [];
    function key(a, b) { return a < b ? a + "," + b : b + "," + a; }
    geom.faces.forEach(function (f, fi) {
      var a = geom.vertices[f[0]], b = geom.vertices[f[1]], c = geom.vertices[f[2]];
      var n = norm(cross(sub(b, a), sub(c, a)));
      normals.push(n[0] || n[1] || n[2] ? n : [0, 1, 0]);
      for (var k = 0; k < 3; k++) {
        var i = f[k], j = f[(k + 1) % 3], kk = key(i, j);
        var e = edgeMap.get(kk);
        if (!e) { e = { a: Math.min(i, j), b: Math.max(i, j), faces: [] }; edgeMap.set(kk, e); }
        e.faces.push(fi);
      }
    });
    return { vertices: geom.vertices, faces: geom.faces, edges: Array.from(edgeMap.values()), normals: normals };
  }

  function crease(edge, normals) {
    if (edge.faces.length !== 2) return true;
    var d = dot(normals[edge.faces[0]], normals[edge.faces[1]]);
    return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI > 22;
  }

  function planeAxes(n) {
    var hint = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    var u = norm(cross(hint, n));
    var v = cross(n, u);
    return [u, v];
  }

  function newell(pts) {
    var n = [0, 0, 0];
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    return norm(n);
  }

  function findCircles(geom) {
    var creases = geom.edges.filter(function (e) { return crease(e, geom.normals); });
    var adj = new Map();
    creases.forEach(function (e) {
      if (!adj.has(e.a)) adj.set(e.a, []);
      if (!adj.has(e.b)) adj.set(e.b, []);
      adj.get(e.a).push(e);
      adj.get(e.b).push(e);
    });
    var used = new Set(), circles = [];
    creases.forEach(function (start) {
      if (used.has(start)) return;
      var loop = [start.a], edges = [start];
      used.add(start);
      var prev = start.a, cur = start.b, guard = 0;
      while (cur !== start.a && guard++ < 8000) {
        loop.push(cur);
        var next = null, list = adj.get(cur) || [];
        for (var i = 0; i < list.length; i++) {
          if (used.has(list[i])) continue;
          next = list[i];
          break;
        }
        if (!next) break;
        used.add(next);
        edges.push(next);
        prev = cur;
        cur = next.a === cur ? next.b : next.a;
      }
      if (cur !== start.a || loop.length < 8) return;
      var pts = loop.map(function (i) { return geom.vertices[i]; });
      var c = [0, 0, 0];
      pts.forEach(function (p) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; });
      c = mul(c, 1 / pts.length);
      var n = newell(pts);
      var rs = [], maxPlane = 0;
      pts.forEach(function (p) {
        var d = sub(p, c);
        maxPlane = Math.max(maxPlane, Math.abs(dot(d, n)));
        rs.push(Math.hypot(d[0], d[1], d[2]));
      });
      var r = rs.reduce(function (s, v) { return s + v; }, 0) / rs.length;
      var variance = rs.reduce(function (s, v) { return s + (v - r) * (v - r); }, 0) / rs.length;
      if (r < 0.4 || maxPlane > Math.max(0.25, r * 0.03) || Math.sqrt(variance) > r * 0.045) return;
      var mark = new Set(edges);
      circles.push({ center: c, normal: n, r: r, edges: mark });
    });
    var skip = new Set();
    circles.forEach(function (c) { c.edges.forEach(function (e) { skip.add(e); }); });
    return { circles: circles, skip: skip };
  }

  function project(p, view) { return [dot(p, view.right), dot(p, view.up)]; }
  function depth(p, view) { return dot(p, view.dir); }

  function bases() {
    return {
      TOP: { name: "TOP", dir: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
      FRONT: { name: "FRONT", dir: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
      RIGHT: { name: "RIGHT", dir: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
      ISO: (function () {
        var dir = norm([1, 1, 1]);
        var right = norm(cross([0, 1, 0], dir));
        var up = norm(cross(dir, right));
        return { name: "ISO", dir: dir, right: right, up: up };
      })()
    };
  }

  function rayTri(orig, dir, v0, v1, v2) {
    var e1 = sub(v1, v0), e2 = sub(v2, v0);
    var p = cross(dir, e2);
    var det = dot(e1, p);
    if (Math.abs(det) < 1e-8) return null;
    var inv = 1 / det;
    var tvec = sub(orig, v0);
    var u = dot(tvec, p) * inv;
    if (u < -1e-4 || u > 1 + 1e-4) return null;
    var q = cross(tvec, e1);
    var v = dot(dir, q) * inv;
    if (v < -1e-4 || u + v > 1 + 1e-4) return null;
    var t = dot(e2, q) * inv;
    return t > 0.05 ? t : null;
  }

  function gridFor(geom, view) {
    var cell = 8, cells = new Map();
    geom.faces.forEach(function (f, fi) {
      var ps = [0, 1, 2].map(function (k) { return project(geom.vertices[f[k]], view); });
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      ps.forEach(function (p) {
        minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]);
        maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]);
      });
      for (var x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x++) {
        for (var y = Math.floor(minY / cell); y <= Math.floor(maxY / cell); y++) {
          var k = x + "," + y;
          var bucket = cells.get(k);
          if (!bucket) { bucket = []; cells.set(k, bucket); }
          bucket.push(fi);
        }
      }
    });
    return function (p2) {
      return cells.get(Math.floor(p2[0] / cell) + "," + Math.floor(p2[1] / cell)) || [];
    };
  }

  function occluded(point, skip, view, geom, near) {
    var origin = add(point, mul(view.dir, 0.6));
    var p2 = project(origin, view);
    var list = near(p2);
    for (var i = 0; i < list.length; i++) {
      var fi = list[i];
      if (skip && skip.has(fi)) continue;
      var f = geom.faces[fi];
      if (rayTri(origin, view.dir, geom.vertices[f[0]], geom.vertices[f[1]], geom.vertices[f[2]])) return true;
    }
    return false;
  }

  function paperOf(view, x, y) {
    return [view.ox + (x - view.minX) * view.scale, view.oy + (y - view.minY) * view.scale];
  }

  function fmtNumber(mm, opt) {
    var text;
    if (opt.unit === "in") {
      var inch = mm / 25.4;
      text = opt.fractions ? fractionInch(inch) : inch.toFixed(3);
    } else {
      var r = Math.round(mm * 10) / 10;
      text = Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1);
    }
    if (opt.unitSuffix) text += opt.unit === "in" ? " in" : " mm";
    return text;
  }

  function fractionInch(inch) {
    var sign = inch < 0 ? "-" : "";
    var a = Math.abs(inch);
    var whole = Math.floor(a + 1e-6);
    var num = Math.round((a - whole) * 16);
    if (num === 16) { whole += 1; num = 0; }
    if (num === 0) return sign + String(whole);
    var d = 16;
    while (num % 2 === 0 && d % 2 === 0) { num /= 2; d /= 2; }
    var frac = num + "/" + d;
    return sign + (whole ? whole + " " + frac : frac);
  }

  function scaleLabel(s) {
    if (!isFinite(s) || s <= 0) return "—";
    function trim(n) {
      if (n >= 10) return String(Math.round(n));
      var t = Math.round(n * 10) / 10;
      return Math.abs(t - Math.round(t)) < 0.05 ? String(Math.round(t)) : t.toFixed(1);
    }
    if (s >= 0.999) return trim(s) + ":1";
    return "1:" + trim(1 / s);
  }

  function pushPath(items, pts, dash, sw, kind) {
    if (pts.length < 2) return;
    items.push({ op: "path", pts: pts, dash: dash, sw: sw, kind: kind });
  }

  function arrow(items, x, y, ang) {
    var L = 2.3, W = 0.62;
    var x1 = x - Math.cos(ang) * L, y1 = y - Math.sin(ang) * L;
    var px = Math.cos(ang + Math.PI / 2) * W, py = Math.sin(ang + Math.PI / 2) * W;
    items.push({ op: "poly", pts: [[x, y], [x1 + px, y1 + py], [x1 - px, y1 - py]], fill: 1, kind: "dim" });
  }

  function dimLine(items, x1, y1, x2, y2, text) {
    var dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy);
    if (L < 0.8 || !text) return;
    var ang = Math.atan2(dy, dx);
    pushPath(items, [[x1, y1], [x2, y2]], false, 0.22, "dim");
    if (L >= 7) { arrow(items, x1, y1, ang + Math.PI); arrow(items, x2, y2, ang); }
    else { arrow(items, x1, y1, ang); arrow(items, x2, y2, ang + Math.PI); }
    var mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    var ox = -Math.sin(ang) * 1.7, oy = Math.cos(ang) * 1.7;
    var rotate = Math.abs(Math.sin(ang)) > 0.7;
    items.push({ op: "text", x: mx + ox, y: my + oy, text: text, size: 3.1, anchor: "middle", rotate: rotate ? ang : 0, kind: "dim" });
  }

  function extension(items, x1, y1, x2, y2) {
    pushPath(items, [[x1, y1], [x2, y2]], false, 0.16, "dim");
  }

  function drawEdges(items, geom, view, near, skip) {
    geom.edges.forEach(function (e) {
      if (skip.has(e)) return;
      var n1, n2, d1 = 0, d2 = 0, ang = 0, sil = false;
      if (e.faces.length === 2) {
        n1 = geom.normals[e.faces[0]]; n2 = geom.normals[e.faces[1]];
        d1 = dot(n1, view.dir); d2 = dot(n2, view.dir);
        ang = Math.acos(Math.max(-1, Math.min(1, dot(n1, n2)))) * 180 / Math.PI;
        sil = d1 * d2 < -1e-4;
      }
      var boundary = e.faces.length !== 2;
      if (!boundary && !sil && ang < 22) return;
      var a = geom.vertices[e.a], b = geom.vertices[e.b];
      var pa = project(a, view), pb = project(b, view);
      if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < 0.35) return;
      var steps = 4, pts = [], hid = [];
      var skipFaces = new Set(e.faces);
      for (var i = 0; i <= steps; i++) {
        var p = lerp(a, b, i / steps);
        var q = project(p, view);
        pts.push(paperOf(view, q[0], q[1]));
        hid.push(!!near && occluded(p, skipFaces, view, geom, near));
      }
      var run = [pts[0]];
      var hidden = hid[0] && hid[1];
      for (var s = 1; s <= steps; s++) {
        var segHidden = hid[s - 1] && hid[s];
        if (segHidden !== hidden) {
          pushPath(items, run, hidden, hidden ? 0.25 : 0.42, hidden ? "hidden" : "visible");
          run = [pts[s - 1], pts[s]];
          hidden = segHidden;
        } else run.push(pts[s]);
      }
      pushPath(items, run, hidden, hidden ? 0.25 : 0.42, hidden ? "hidden" : "visible");
    });
  }

  function drawCircles(items, circles, view, geom, near, opt) {
    var facing = [];
    circles.forEach(function (c) {
      var axes = planeAxes(c.normal);
      var N = 36, world = [], paper = [], flags = [];
      for (var i = 0; i <= N; i++) {
        var t = (i / N) * Math.PI * 2;
        var p = add(c.center, add(mul(axes[0], Math.cos(t) * c.r), mul(axes[1], Math.sin(t) * c.r)));
        world.push(p);
        paper.push(paperOf(view, project(p, view)[0], project(p, view)[1]));
      }
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      paper.forEach(function (p) {
        minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]);
        maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]);
      });
      var minor = Math.min(maxX - minX, maxY - minY);
      var major = Math.max(maxX - minX, maxY - minY);
      if (minor < Math.max(0.45, major * 0.18)) {
        var i0 = 0, i1 = 0, best = -1;
        for (var i = 0; i < paper.length; i++) {
          for (var j = i + 1; j < paper.length; j++) {
            var d = Math.hypot(paper[i][0] - paper[j][0], paper[i][1] - paper[j][1]);
            if (d > best) { best = d; i0 = i; i1 = j; }
          }
        }
        var mid = world[Math.floor(N / 2)];
        var hid = occluded(mid, null, view, geom, near);
        pushPath(items, [paper[i0], paper[i1]], hid, hid ? 0.25 : 0.42, hid ? "hidden" : "visible");
        return;
      }
      for (var s = 0; s < N; s++) flags.push(!!near && occluded(world[s], null, view, geom, near) && occluded(world[s + 1], null, view, geom, near));
      var pc = paperOf(view, project(c.center, view)[0], project(c.center, view)[1]);
      facing.push({ c: c, paper: pc, pts: paper, flags: flags, minor: minor, major: major, closer: depth(c.center, view), r: c.r });
    });
    var drop = new Set();
    facing.forEach(function (f, i) {
      facing.forEach(function (g, j) {
        if (j <= i) return;
        if (Math.hypot(f.paper[0] - g.paper[0], f.paper[1] - g.paper[1]) < 1.4 && Math.abs(f.r - g.r) < 0.4) drop.add(f.closer < g.closer ? i : j);
      });
    });
    facing.forEach(function (f, i) {
      if (drop.has(i)) return;
      var run = [f.pts[0]], hidden = f.flags[0];
      for (var s = 0; s < f.flags.length; s++) {
        if (f.flags[s] !== hidden) {
          pushPath(items, run, hidden, hidden ? 0.25 : 0.42, hidden ? "hidden" : "visible");
          run = [f.pts[s], f.pts[s + 1]];
          hidden = f.flags[s];
        } else run.push(f.pts[s + 1]);
      }
      pushPath(items, run, hidden, hidden ? 0.25 : 0.42, hidden ? "hidden" : "visible");
      if (opt.centerlines !== false && f.minor > f.major * 0.75) {
        var arm = f.r * view.scale * 1.35;
        pushPath(items, [[f.paper[0] - arm, f.paper[1]], [f.paper[0] + arm, f.paper[1]]], "center", 0.18, "center");
        pushPath(items, [[f.paper[0], f.paper[1] - arm], [f.paper[0], f.paper[1] + arm]], "center", 0.18, "center");
      }
    });
    facing = facing.filter(function (_, i) { return !drop.has(i); });
    var kept = [];
    facing.forEach(function (f) {
      var hit = kept.find(function (k) { return Math.hypot(k.paper[0] - f.paper[0], k.paper[1] - f.paper[1]) < 1.2 && Math.abs(k.r - f.r) < 0.35; });
      if (!hit) kept.push(f);
      else if (f.closer > hit.closer) { hit.closer = f.closer; hit.hidden = f.hidden; }
    });
    return kept;
  }

  function yLevels(geom) {
    var ys = [];
    geom.edges.forEach(function (e) {
      if (!crease(e, geom.normals)) return;
      var a = geom.vertices[e.a], b = geom.vertices[e.b];
      if (Math.abs(a[1] - b[1]) > 0.4) return;
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 1) return;
      ys.push((a[1] + b[1]) / 2);
    });
    ys.sort(function (a, b) { return a - b; });
    var out = [];
    ys.forEach(function (y) { if (!out.length || y - out[out.length - 1] > 0.6) out.push(y); });
    return out;
  }

  function layout(geom, opt) {
    var all = bases();
    var order = ["FRONT", "TOP", "RIGHT", "ISO"];
    var views = order.filter(function (n) { return opt.views[n.toLowerCase()] !== false && (n !== "ISO" || opt.views.iso); }).map(function (n) { return Object.assign({}, all[n]); });
    if (!views.length) views = [Object.assign({}, all.FRONT)];
    views.forEach(function (v) {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      geom.vertices.forEach(function (p) {
        var q = project(p, v);
        minX = Math.min(minX, q[0]); minY = Math.min(minY, q[1]);
        maxX = Math.max(maxX, q[0]); maxY = Math.max(maxY, q[1]);
      });
      if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 10; maxY = 10; }
      v.minX = minX; v.minY = minY; v.maxX = maxX; v.maxY = maxY;
      v.mw = Math.max(0.1, maxX - minX); v.mh = Math.max(0.1, maxY - minY);
    });
    var spec = PAPERS[opt.paper] || PAPERS.a4;
    var pw = spec[0], ph = spec[1];
    if (opt.orientation !== "portrait") { var tmp = pw; pw = ph; ph = tmp; }
    var titleH = opt.title === false ? 0 : 26;
    var gutter = 18, margin = 8, gap = 20;
    var left = margin + gutter, right = pw - margin - gutter;
    var bottom = margin + titleH + gutter, top = ph - margin - 10;
    var byName = {};
    views.forEach(function (v) { byName[v.name] = v; });
    var front = byName.FRONT, topv = byName.TOP, rightv = byName.RIGHT, iso = byName.ISO;
    var col1 = Math.max(front ? front.mw : 0, topv ? topv.mw : 0);
    var col2 = Math.max(rightv ? rightv.mw : 0, iso ? iso.mw : 0);
    var row0 = Math.max(front ? front.mh : 0, rightv ? rightv.mh : 0);
    var row1 = Math.max(topv ? topv.mh : 0, iso ? iso.mh : 0);
    var gapsX = col1 > 0 && col2 > 0 ? gap : 0;
    var gapsY = row0 > 0 && row1 > 0 ? gap : 0;
    var availW = Math.max(20, right - left - gapsX);
    var availH = Math.max(20, top - bottom - gapsY);
    var modelW = Math.max(0.1, col1 + col2);
    var modelH = Math.max(0.1, row0 + row1);
    var scale = Math.min(availW / modelW, availH / modelH);
    if (!isFinite(scale) || scale <= 0) scale = 1;
    var usedW = modelW * scale + gapsX, usedH = modelH * scale + gapsY;
    var x0 = left + Math.max(0, (right - left - usedW) / 2);
    var y0 = bottom + Math.max(0, (top - bottom - usedH) / 2);
    var xCol2 = x0 + col1 * scale + (col1 > 0 && col2 > 0 ? gap : 0);
    var yRow1 = y0 + row0 * scale + (row0 > 0 && row1 > 0 ? gap : 0);
    function placeOrthoPair(a, b, yBase, ySpan) {
      if (!a && !b) return;
      var yMin = Math.min(a ? a.minY : Infinity, b ? b.minY : Infinity);
      if (a) { a.ox = x0 + (a.minX - Math.min(a.minX, (byName.TOP && a.name === "FRONT" && byName.TOP.minX) || a.minX)) * scale; a.oy = yBase + (a.minY - yMin) * scale; a.scale = scale; }
      if (b) { b.ox = xCol2; b.oy = yBase + (b.minY - yMin) * scale; b.scale = scale; }
    }
    if (front && topv) {
      var xMin = Math.min(front.minX, topv.minX);
      var yMin = front.minY;
      front.ox = x0 + (front.minX - xMin) * scale;
      front.oy = y0;
      front.scale = scale;
      topv.ox = x0 + (topv.minX - xMin) * scale;
      topv.oy = yRow1;
      topv.scale = scale;
    } else if (front) { front.ox = x0; front.oy = y0; front.scale = scale; }
    else if (topv) { topv.ox = x0; topv.oy = row0 > 0 ? yRow1 : y0; topv.scale = scale; }
    if (rightv) {
      var yMinR = front ? Math.min(front.minY, rightv.minY) : rightv.minY;
      rightv.ox = col1 > 0 ? xCol2 : x0;
      rightv.oy = (front ? y0 : y0) + (rightv.minY - yMinR) * scale;
      if (front) front.oy = y0 + (front.minY - yMinR) * scale;
      rightv.scale = scale;
    }
    if (iso) {
      iso.ox = col1 > 0 && col2 > 0 ? xCol2 : (col1 > 0 ? x0 + col1 * scale + gap : x0);
      iso.oy = row0 > 0 && row1 > 0 ? yRow1 : y0;
      iso.scale = scale;
      if (!rightv && !topv) { iso.ox = col1 > 0 ? xCol2 : x0; iso.oy = row0 > 0 ? yRow1 : y0; }
    }
    views.forEach(function (v) { if (!v.scale) { v.ox = x0; v.oy = y0; v.scale = scale; } });
    return { views: views, page: { w: pw, h: ph, margin: margin, titleH: titleH }, scale: scale };
  }

  function generate(meshes, options) {
    var opt = options || {};
    opt.views = Object.assign({ top: true, front: true, right: true, iso: false }, opt.views || {});
    opt.unit = opt.unit === "in" ? "in" : "mm";
    var geom0 = weld(meshes);
    var empty = geom0.faces.length === 0;
    var geom = prepare(geom0);
    var found = empty ? { circles: [], skip: new Set() } : findCircles(geom);
    var lay = layout(geom, opt);
    var items = [];
    var page = lay.page;
    items.push({ op: "rect", x: page.margin, y: page.margin, w: page.w - page.margin * 2, h: page.h - page.margin * 2, sw: 0.45, kind: "border" });
    function text(item) { items.push(item); }
    if (empty) {
      text({ op: "text", x: page.w / 2, y: page.h / 2, text: "Nothing to draw", size: 5, anchor: "middle", kind: "title" });
    }
    var levels = empty ? [] : yLevels(geom);
    var balloonN = 1;
    lay.views.forEach(function (view) {
      view.scale = lay.scale;
      if (empty) return;
      var near = opt.hidden === false ? function () { return []; } : gridFor(geom, view);
      var edges = [];
      drawEdges(edges, geom, view, near, found.skip);
      edges.filter(function (it) { return it.kind === "hidden"; }).forEach(function (it) { items.push(it); });
      edges.filter(function (it) { return it.kind !== "hidden"; }).forEach(function (it) { items.push(it); });
      var shown = drawCircles(items, found.circles, view, geom, opt.hidden === false ? function () { return []; } : near, opt);
      text({ op: "text", x: view.ox + view.mw * view.scale / 2, y: view.oy + view.mh * view.scale + 4.2, text: view.name, size: 3.3, anchor: "middle", kind: "label" });
      if (view.name === "ISO" || opt.overall === false) {
        /* isometric stays undimensioned; it is a picture, not a measured view */
      } else if (opt.overall !== false) {
        var x1 = view.ox, x2 = view.ox + view.mw * view.scale;
        var y1 = view.oy, y2 = view.oy + view.mh * view.scale;
        var below = y1 - 9, left = x1 - 14;
        extension(items, x1, y1 - 1.2, x1, below - 1.4);
        extension(items, x2, y1 - 1.2, x2, below - 1.4);
        dimLine(items, x1, below, x2, below, fmtNumber(view.mw, opt));
        extension(items, x1 - 1.2, y1, left - 1.4, y1);
        extension(items, x1 - 1.2, y2, left - 1.4, y2);
        dimLine(items, left, y1, left, y2, fmtNumber(view.mh, opt));
      }
      if (opt.features !== false && (view.name === "FRONT" || (view.name === "RIGHT" && opt.views.front === false)) && levels.length >= 3) {
        var chain = levels.slice();
        for (var i = 0; i < chain.length - 1 && i < 5; i++) {
          var ya = view.oy + (chain[i] - view.minY) * view.scale;
          var yb = view.oy + (chain[i + 1] - view.minY) * view.scale;
          var x = view.ox + view.mw * view.scale + 9;
          extension(items, view.ox + view.mw * view.scale + 1.2, ya, x + 1.4, ya);
          extension(items, view.ox + view.mw * view.scale + 1.2, yb, x + 1.4, yb);
          dimLine(items, x, ya, x, yb, fmtNumber(chain[i + 1] - chain[i], opt));
        }
      }
      if (opt.callouts !== false || opt.features !== false || opt.balloons !== false) {
        var groups = [];
        var features = [];
        shown.forEach(function (s) {
          if (s.minor < s.major * 0.72) return;
          var twin = features.find(function (g) {
            var d = sub(g.c.center, s.c.center);
            var along = dot(d, s.c.normal);
            var perp2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] - along * along;
            return Math.abs(g.r - s.r) < 0.4 && perp2 < 0.6;
          });
          if (!twin) features.push(s);
          else if (s.closer > twin.closer) features[features.indexOf(twin)] = s;
        });
        features.forEach(function (s) {
          var key = Math.round(s.r * 4) / 4;
          var g = groups.find(function (g) { return g.key === key; });
          if (!g) { g = { key: key, r: s.r, n: 0, items: [] }; groups.push(g); }
          g.n++; g.items.push(s); g.r = (g.r * (g.n - 1) + s.r) / g.n;
        });
        groups.forEach(function (g) {
          var host = g.items[0];
          if (opt.callouts !== false) {
            var label = (g.n > 1 ? g.n + "× ø" : "ø") + fmtNumber(g.r * 2, opt);
            var tx = host.paper[0] + host.r * view.scale + 8;
            var ty = host.paper[1] + host.r * view.scale + 6;
            pushPath(items, [[host.paper[0] + 1.5, host.paper[1] + 1.5], [tx - 1, ty - 1]], false, 0.18, "dim");
            text({ op: "text", x: tx, y: ty, text: label, size: 3.2, anchor: "start", kind: "callout" });
          }
          if (opt.features !== false && view.name !== "ISO" && g.n <= 4) {
            g.items.forEach(function (s, idx) {
              if (idx > 2) return;
              var pcx = project(s.c.center, view);
              var dx = pcx[0] - view.minX, dy = pcx[1] - view.minY;
              var offCenterX = Math.abs(dx - view.mw / 2) > Math.max(1.5, view.mw * 0.12);
              var offCenterY = Math.abs(dy - view.mh / 2) > Math.max(1.5, view.mh * 0.12);
              if (offCenterX && dx > 0.8 && view.mw - dx > 0.8) {
                var y = view.oy - 15 - idx * 5;
                var xh = view.ox + dx * view.scale;
                extension(items, view.ox, view.oy - 1, view.ox, y - 1);
                extension(items, xh, s.paper[1], xh, y - 1);
                dimLine(items, view.ox, y, xh, y, fmtNumber(dx, opt));
              }
              if (offCenterY && dy > 0.8 && view.mh - dy > 0.8) {
                var x = view.ox - 15 - idx * 5;
                var yh = view.oy + dy * view.scale;
                extension(items, view.ox - 1, view.oy, x - 1, view.oy);
                extension(items, s.paper[0], yh, x - 1, yh);
                dimLine(items, x, view.oy, x, yh, fmtNumber(dy, opt));
              }
            });
          }
          if (opt.balloons !== false) {
            var bx = host.paper[0] + host.r * view.scale + 4;
            var by = host.paper[1] - host.r * view.scale - 8;
            items.push({ op: "circle", cx: bx, cy: by, r: 3.1, sw: 0.3, kind: "balloon" });
            text({ op: "text", x: bx, y: by - 1.1, text: String(balloonN++), size: 3, anchor: "middle", kind: "balloon" });
            pushPath(items, [[bx, by + 3.1], [host.paper[0], host.paper[1]]], false, 0.18, "balloon");
          }
        });
      }
      if (opt.datums !== false && view.name === "FRONT") {
        datum(items, text, view.ox + view.mw * view.scale * 0.32, view.oy, view.ox + view.mw * view.scale * 0.32, view.oy - 7, "A", "down");
        datum(items, text, view.ox, view.oy + view.mh * view.scale * 0.86, view.ox - 8, view.oy + view.mh * view.scale * 0.86, "B", "left");
      }
      if (opt.datums !== false && view.name === "RIGHT") {
        datum(items, text, view.ox + view.mw * view.scale, view.oy + view.mh * view.scale * 0.35, view.ox + view.mw * view.scale + 7, view.oy + view.mh * view.scale * 0.35, "C", "right");
      }
      if (opt.flatness !== false && view.name === "FRONT") {
        var tol = fmtNumber(0.1, opt);
        var fx = view.ox + Math.min(view.mw * view.scale * 0.72, view.mw * view.scale - 24);
        var fy = view.oy - 18;
        flatness(items, text, fx, fy, tol);
        pushPath(items, [[fx + 4, view.oy], [fx + 4, fy]], false, 0.18, "gdt");
      }
      if (opt.balloons !== false && view.name === "FRONT") {
        var bx = view.ox + view.mw * view.scale + 6, by = view.oy + view.mh * view.scale + 2;
        items.push({ op: "circle", cx: bx, cy: by, r: 3.1, sw: 0.3, kind: "balloon" });
        text({ op: "text", x: bx, y: by - 1.1, text: String(balloonN++), size: 3, anchor: "middle", kind: "balloon" });
        pushPath(items, [[bx - 3.1, by - 1], [view.ox + view.mw * view.scale, view.oy + view.mh * view.scale * 0.7]], false, 0.18, "balloon");
      }
    });
    if (opt.title !== false) {
      var tbW = 78, tbH = 24;
      var tx = page.w - page.margin - tbW, ty = page.margin;
      items.push({ op: "rect", x: tx, y: ty, w: tbW, h: tbH, sw: 0.35, kind: "title" });
      items.push({ op: "path", pts: [[tx, ty + 8], [tx + tbW, ty + 8]], sw: 0.2, kind: "title" });
      items.push({ op: "path", pts: [[tx, ty + 16], [tx + tbW, ty + 16]], sw: 0.2, kind: "title" });
      text({ op: "text", x: tx + 2, y: ty + 18.2, text: String(opt.name || "Part"), size: 3.4, anchor: "start", kind: "title" });
      text({ op: "text", x: tx + 2, y: ty + 10.2, text: (opt.date || "") + "   " + scaleLabel(lay.scale), size: 2.8, anchor: "start", kind: "title" });
      var unitName = opt.unit === "in" ? "inch" : "mm";
      text({ op: "text", x: tx + 2, y: ty + 2.4, text: unitName + "   " + paperName(opt) + "   " + (opt.orientation === "portrait" ? "portrait" : "landscape"), size: 2.7, anchor: "start", kind: "title" });
    }
    var texts = items.filter(function (it) { return it.op === "text"; }).map(function (it) { return it.text; });
    return {
      svg: toSVG(items, page),
      pdf: toPDF(items, page),
      scale: lay.scale,
      scaleLabel: scaleLabel(lay.scale),
      page: page,
      texts: texts,
      circles: found.circles.length
    };
  }

  function paperName(opt) {
    return { a4: "A4", letter: "Letter", tabloid: "Tabloid", a3: "A3" }[opt.paper] || "A4";
  }

  function datum(items, text, x0, y0, x1, y1, letter, side) {
    pushPath(items, [[x0, y0], [x1, y1]], false, 0.22, "datum");
    var s = 2.1;
    var tri;
    if (side === "down") tri = [[x0, y0], [x0 - s, y0 - s], [x0 + s, y0 - s]];
    else if (side === "left") tri = [[x0, y0], [x0 - s, y0 - s], [x0 - s, y0 + s]];
    else tri = [[x0, y0], [x0 + s, y0 - s], [x0 + s, y0 + s]];
    items.push({ op: "poly", pts: tri, fill: 1, kind: "datum" });
    var bx = x1 - 2.6, by = y1 - 2.6;
    if (side === "down") { bx = x1 - 2.6; by = y1 - 6; }
    if (side === "left") { bx = x1 - 6; by = y1 - 2.6; }
    if (side === "right") { bx = x1; by = y1 - 2.6; }
    items.push({ op: "rect", x: bx, y: by, w: 5.2, h: 5.2, sw: 0.3, kind: "datum" });
    text({ op: "text", x: bx + 2.6, y: by + 1.2, text: letter, size: 3, anchor: "middle", kind: "datum" });
  }

  function flatness(items, text, x, y, tol) {
    var w = 22, h = 6;
    items.push({ op: "rect", x: x, y: y - h, w: w, h: h, sw: 0.3, kind: "gdt" });
    items.push({ op: "path", pts: [[x + 8, y - h], [x + 8, y]], sw: 0.25, kind: "gdt" });
    items.push({ op: "poly", pts: [[x + 1.6, y - 4.4], [x + 3.3, y - 1.6], [x + 6.4, y - 1.6], [x + 4.7, y - 4.4]], sw: 0.25, kind: "gdt" });
    text({ op: "text", x: x + 15, y: y - 4.6, text: tol, size: 2.8, anchor: "middle", kind: "gdt" });
  }

  function toSVG(items, page) {
    function n(v) { return Math.round(v * 100) / 100; }
    function sy(y) { return page.h - y; }
    var o = ['<svg xmlns="http://www.w3.org/2000/svg" id="pc-draw-sheet" data-testid="drawing-sheet" width="' + n(page.w) + 'mm" height="' + n(page.h) + 'mm" viewBox="0 0 ' + n(page.w) + ' ' + n(page.h) + '" font-family="Arial, Helvetica, sans-serif">'];
    o.push('<rect width="100%" height="100%" fill="#ffffff"/>');
    items.forEach(function (it) {
      var kind = it.kind ? '" data-kind="' + it.kind : "";
      if (it.op === "path" && it.pts && it.pts.length > 1) {
        var d = it.pts.map(function (p, i) { return (i ? "L" : "M") + n(p[0]) + " " + n(sy(p[1])); }).join(" ");
        var dash = it.dash === "center" ? ' stroke-dasharray="4 1.1 0.5 1.1"' : it.dash ? ' stroke-dasharray="2.2 1.15"' : "";
        o.push('<path d="' + d + '" fill="none" stroke="#161616" stroke-width="' + (it.sw || 0.3) + '" stroke-linecap="round" stroke-linejoin="round"' + dash + ' data-kind="' + (it.kind || "") + '"/>');
      } else if (it.op === "poly") {
        var d = it.pts.map(function (p, i) { return (i ? "L" : "M") + n(p[0]) + " " + n(sy(p[1])); }).join(" ") + " Z";
        o.push('<path d="' + d + '" fill="' + (it.fill ? "#161616" : "none") + '" stroke="#161616" stroke-width="0.2" data-kind="' + (it.kind || "") + '"/>');
      } else if (it.op === "rect") {
        o.push('<rect x="' + n(it.x) + '" y="' + n(sy(it.y + it.h)) + '" width="' + n(it.w) + '" height="' + n(it.h) + '" fill="none" stroke="#161616" stroke-width="' + (it.sw || 0.3) + '" data-kind="' + (it.kind || "") + '"/>');
      } else if (it.op === "circle") {
        o.push('<circle cx="' + n(it.cx) + '" cy="' + n(sy(it.cy)) + '" r="' + n(it.r) + '" fill="none" stroke="#161616" stroke-width="' + (it.sw || 0.3) + '" data-kind="' + (it.kind || "") + '"/>');
      } else if (it.op === "text") {
        var anchor = it.anchor || "start";
        var extra = "";
        if (it.rotate) {
          var deg = -it.rotate * 180 / Math.PI;
          extra = ' transform="rotate(' + n(deg) + ' ' + n(it.x) + ' ' + n(sy(it.y)) + ')"';
        }
        o.push('<text x="' + n(it.x) + '" y="' + n(sy(it.y)) + '" font-size="' + (it.size || 3) + '" text-anchor="' + anchor + '" fill="#161616"' + extra + ' data-kind="' + (it.kind || "") + '">' + escapeXml(it.text) + '</text>');
      }
    });
    o.push("</svg>");
    return o.join("");
  }

  function escapeXml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function pdfText(s) {
    var o = "";
    var map = { "ø": "\\370", "×": "\\327", "—": "-", "–": "-" };
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (map[ch]) o += map[ch];
      else if (ch === "(" || ch === ")" || ch === "\\") o += "\\" + ch;
      else if (ch.charCodeAt(0) < 128) o += ch;
      else o += "?";
    }
    return o;
  }

  function toPDF(items, page) {
    var k = 72 / 25.4;
    function f(v) { return (Math.round(v * k * 100) / 100).toFixed(2); }
    var lines = ["0 0 0 RG", "0 0 0 rg"];
    items.forEach(function (it) {
      if (it.op === "path" && it.pts && it.pts.length > 1) {
        lines.push(it.dash === "center" ? "[8 2 1 2] 0 d" : it.dash ? "[4 2] 0 d" : "[] 0 d");
        lines.push(((it.sw || 0.3) * k).toFixed(2) + " w");
        lines.push(f(it.pts[0][0]) + " " + f(it.pts[0][1]) + " m");
        for (var i = 1; i < it.pts.length; i++) lines.push(f(it.pts[i][0]) + " " + f(it.pts[i][1]) + " l");
        lines.push("S");
      } else if (it.op === "poly" && it.pts) {
        lines.push("[] 0 d");
        lines.push(f(it.pts[0][0]) + " " + f(it.pts[0][1]) + " m");
        for (var i = 1; i < it.pts.length; i++) lines.push(f(it.pts[i][0]) + " " + f(it.pts[i][1]) + " l");
        lines.push(it.fill ? "f" : "S");
      } else if (it.op === "rect") {
        lines.push("[] 0 d " + ((it.sw || 0.3) * k).toFixed(2) + " w");
        lines.push(f(it.x) + " " + f(it.y) + " " + f(it.w) + " " + f(it.h) + " re S");
      } else if (it.op === "circle") {
        lines.push("[] 0 d " + ((it.sw || 0.3) * k).toFixed(2) + " w");
        var cx = it.cx * k, cy = it.cy * k, r = it.r * k, c = 0.551784 * r;
        lines.push(cx + " " + (cy + r).toFixed(2) + " m");
        lines.push((cx + c).toFixed(2) + " " + (cy + r).toFixed(2) + " " + (cx + r).toFixed(2) + " " + (cy + c).toFixed(2) + " " + (cx + r).toFixed(2) + " " + cy.toFixed(2) + " c");
        lines.push((cx + r).toFixed(2) + " " + (cy - c).toFixed(2) + " " + (cx + c).toFixed(2) + " " + (cy - r).toFixed(2) + " " + cx.toFixed(2) + " " + (cy - r).toFixed(2) + " c");
        lines.push((cx - c).toFixed(2) + " " + (cy - r).toFixed(2) + " " + (cx - r).toFixed(2) + " " + (cy - c).toFixed(2) + " " + (cx - r).toFixed(2) + " " + cy.toFixed(2) + " c");
        lines.push((cx - r).toFixed(2) + " " + (cy + c).toFixed(2) + " " + (cx - c).toFixed(2) + " " + (cy + r).toFixed(2) + " " + cx.toFixed(2) + " " + (cy + r).toFixed(2) + " c");
        lines.push("S");
      } else if (it.op === "text") {
        var size = (it.size || 3) * k;
        var x = it.x * k, y = it.y * k;
        lines.push("BT /F1 " + size.toFixed(2) + " Tf");
        if (it.rotate) {
          var c0 = Math.cos(it.rotate), s0 = Math.sin(it.rotate);
          lines.push(c0.toFixed(4) + " " + s0.toFixed(4) + " " + (-s0).toFixed(4) + " " + c0.toFixed(4) + " " + x.toFixed(2) + " " + y.toFixed(2) + " Tm");
        } else lines.push("1 0 0 1 " + x.toFixed(2) + " " + y.toFixed(2) + " Tm");
        lines.push("(" + pdfText(it.text) + ") Tj ET");
      }
    });
    var stream = lines.join("\n");
    var W = (page.w * k).toFixed(2), H = (page.h * k).toFixed(2);
    var objects = [];
    objects.push("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n");
    objects.push("2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n");
    objects.push("3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n");
    objects.push("4 0 obj << /Length " + stream.length + " >> stream\n" + stream + "\nendstream endobj\n");
    objects.push("5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n");
    var body = "%PDF-1.4\n";
    var xref = [0];
    objects.forEach(function (obj) { xref.push(body.length); body += obj; });
    var start = body.length;
    body += "xref\n0 " + xref.length + "\n";
    body += "0000000000 65535 f \n";
    for (var i = 1; i < xref.length; i++) body += String(xref[i]).padStart(10, "0") + " 00000 n \n";
    body += "trailer << /Size " + xref.length + " /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF";
    var out = new Uint8Array(body.length);
    for (var i = 0; i < body.length; i++) out[i] = body.charCodeAt(i) & 255;
    return out;
  }

  return { generate: generate, fmtNumber: fmtNumber };
});
