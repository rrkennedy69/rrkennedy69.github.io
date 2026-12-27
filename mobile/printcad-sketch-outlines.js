/* Top-down outlines for the sketch grid. Loaded only when Sketch opens.
   Meshes are millimetres, Y-up, transforms already applied. The plate is the XZ plane. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PrintCADSketchOutlines = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var host = typeof globalThis !== "undefined" ? globalThis : window;
  var cache = new Map();

  function boxOf(shape) {
    var rot = ((shape && shape.rotation) || 0) * Math.PI / 180;
    var c = Math.cos(rot), s = Math.sin(rot);
    var hx = ((shape && shape.width) || 0) / 2, hz = ((shape && shape.depth) || 0) / 2;
    var x = (shape && shape.x) || 0, z = (shape && shape.z) || 0;
    return { pts: [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(function (p) {
      return [x + p[0] * c + p[1] * s, z - p[0] * s + p[1] * c];
    }), fallback: true };
  }

  function signature(shape, depth) {
    if (!shape || depth > 5) return "";
    var bits = [shape.id || "", shape.kind || ""];
    Object.keys(shape).sort().forEach(function (k) {
      if (k === "groupedShapes" || k === "importedMesh" || k === "children") return;
      var v = shape[k];
      if (typeof v === "number" && isFinite(v)) bits.push(k + "=" + Math.round(v * 1000));
      else if (typeof v === "boolean") bits.push(k + (v ? "1" : "0"));
      else if (typeof v === "string" && v.length < 80) bits.push(k + ":" + v);
    });
    if (shape.importedMesh && shape.importedMesh.positions) bits.push("m" + shape.importedMesh.positions.length);
    if (shape.groupedShapes && shape.groupedShapes.length) bits.push("g" + shape.groupedShapes.map(function (s) { return signature(s, depth + 1); }).join("&"));
    return bits.join("|");
  }

  function area(pts) {
    var s = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s / 2;
  }

  function rdp(pts, eps) {
    if (pts.length < 3) return pts.slice();
    var keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    var stack = [[0, pts.length - 1]];
    while (stack.length) {
      var seg = stack.pop(), i0 = seg[0], i1 = seg[1];
      var a = pts[i0], b = pts[i1], dmax = 0, idx = -1;
      var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9;
      for (var i = i0 + 1; i < i1; i++) {
        var p = pts[i];
        var d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L;
        if (d > dmax) { dmax = d; idx = i; }
      }
      if (idx >= 0 && dmax > eps) { keep[idx] = 1; stack.push([i0, idx], [idx, i1]); }
    }
    var out = [];
    for (var j = 0; j < pts.length; j++) if (keep[j]) out.push(pts[j]);
    return out;
  }

  function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
    var c1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    var c2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
    var c3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
    var neg = c1 < -1e-7 || c2 < -1e-7 || c3 < -1e-7;
    var pos = c1 > 1e-7 || c2 > 1e-7 || c3 > 1e-7;
    return !(neg && pos);
  }

  function closeGaps(grid, cols, rows) {
    var dil = new Uint8Array(grid.length);
    var y, x, dy, dx, xx, yy, on;
    for (y = 0; y < rows; y++) {
      for (x = 0; x < cols; x++) {
        on = 0;
        for (dy = -1; dy <= 1 && !on; dy++) {
          for (dx = -1; dx <= 1; dx++) {
            xx = x + dx; yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < cols && yy < rows && grid[yy * cols + xx]) { on = 1; break; }
          }
        }
        dil[y * cols + x] = on;
      }
    }
    var out = new Uint8Array(grid.length);
    for (y = 0; y < rows; y++) {
      for (x = 0; x < cols; x++) {
        on = 1;
        for (dy = -1; dy <= 1 && on; dy++) {
          for (dx = -1; dx <= 1; dx++) {
            xx = x + dx; yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= cols || yy >= rows || !dil[yy * cols + xx]) { on = 0; break; }
          }
        }
        out[y * cols + x] = on;
      }
    }
    return out;
  }

  function fromMesh(mesh, tolerance) {
    if (!mesh || !mesh.vertices || !mesh.faces || mesh.faces.length < 1) return null;
    var tris = [];
    var minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (var fi = 0; fi < mesh.faces.length; fi++) {
      var f = mesh.faces[fi];
      var A = mesh.vertices[f[0]], B = mesh.vertices[f[1]], C = mesh.vertices[f[2]];
      if (!A || !B || !C) continue;
      var a = [A[0], A[2]], b = [B[0], B[2]], c = [C[0], C[2]];
      var cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(cross) < 1e-4) continue;
      tris.push([a, b, c]);
      [a, b, c].forEach(function (p) {
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
      });
    }
    if (!tris.length || !isFinite(minX)) return null;
    var span = Math.max(maxX - minX, maxZ - minZ, 1);
    var cell = Math.max(tolerance || 0.45, span / (tris.length > 8000 ? 180 : tris.length > 2000 ? 240 : 320));
    var cols = Math.max(2, Math.ceil((maxX - minX) / cell) + 2);
    var rows = Math.max(2, Math.ceil((maxZ - minZ) / cell) + 2);
    if (cols * rows > 420 * 420) {
      cell = Math.max(maxX - minX, maxZ - minZ) / 400;
      cols = Math.ceil((maxX - minX) / cell) + 2;
      rows = Math.ceil((maxZ - minZ) / cell) + 2;
    }
    var ox = minX - cell, oz = minZ - cell;
    var grid = new Uint8Array(cols * rows);
    for (var t = 0; t < tris.length; t++) {
      var tri = tris[t];
      var xs = tri.map(function (p) { return (p[0] - ox) / cell; });
      var zs = tri.map(function (p) { return (p[1] - oz) / cell; });
      var c0 = Math.max(0, Math.floor(Math.min(xs[0], xs[1], xs[2])));
      var c1 = Math.min(cols - 1, Math.ceil(Math.max(xs[0], xs[1], xs[2])));
      var r0 = Math.max(0, Math.floor(Math.min(zs[0], zs[1], zs[2])));
      var r1 = Math.min(rows - 1, Math.ceil(Math.max(zs[0], zs[1], zs[2])));
      for (var r = r0; r <= r1; r++) {
        for (var c = c0; c <= c1; c++) {
          if (pointInTri(c + 0.5, r + 0.5, xs[0], zs[0], xs[1], zs[1], xs[2], zs[2])) grid[r * cols + c] = 1;
        }
      }
    }
    grid = closeGaps(grid, cols, rows);
    var edges = new Map();
    function addEdge(x1, y1, x2, y2) {
      var k = x1 + "," + y1;
      var list = edges.get(k);
      if (!list) edges.set(k, list = []);
      list.push(x2, y2);
    }
    function filled(x, y) { return x >= 0 && y >= 0 && x < cols && y < rows && grid[y * cols + x]; }
    for (var y = 0; y < rows; y++) {
      for (var x = 0; x < cols; x++) {
        if (!filled(x, y)) continue;
        if (!filled(x, y - 1)) addEdge(x + 1, y, x, y);
        if (!filled(x + 1, y)) addEdge(x + 1, y + 1, x + 1, y);
        if (!filled(x, y + 1)) addEdge(x, y + 1, x + 1, y + 1);
        if (!filled(x - 1, y)) addEdge(x, y, x, y + 1);
      }
    }
    var used = new Set();
    var loops = [];
    edges.forEach(function (flat, key) {
      for (var i = 0; i < flat.length; i += 2) {
        var start = key.split(",").map(Number);
        var to = [flat[i], flat[i + 1]];
        var mark = start[0] + "," + start[1] + ">" + to[0] + "," + to[1];
        if (used.has(mark)) continue;
        var loop = [start.slice()];
        var cur = start, next = to, guard = 0;
        var closed = false;
        while (guard++ < cols * rows * 8) {
          used.add(cur[0] + "," + cur[1] + ">" + next[0] + "," + next[1]);
          loop.push(next.slice());
          if (next[0] === start[0] && next[1] === start[1]) { closed = true; break; }
          var opts = edges.get(next[0] + "," + next[1]);
          if (!opts) break;
          var step = null;
          for (var k = 0; k < opts.length; k += 2) {
            var dest = [opts[k], opts[k + 1]];
            var id = next[0] + "," + next[1] + ">" + dest[0] + "," + dest[1];
            if (!used.has(id)) { step = dest; break; }
          }
          if (!step) break;
          cur = next;
          next = step;
        }
        if (closed && loop.length > 4) loops.push(loop);
      }
    });
    var tol = Math.max(cell * 1.7, tolerance || 0.35);
    var rings = [];
    loops.forEach(function (loop) {
      var world = loop.map(function (p) { return [ox + p[0] * cell, oz + p[1] * cell]; });
      if (world.length > 1 && world[0][0] === world[world.length - 1][0] && world[0][1] === world[world.length - 1][1]) world.pop();
      var simple = rdp(world, tol);
      if (simple.length >= 3 && Math.abs(area(simple)) > cell * cell * 1.5) rings.push(simple.map(function (p) {
        return [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
      }));
    });
    if (!rings.length) return null;
    rings.sort(function (a, b) { return Math.abs(area(b)) - Math.abs(area(a)); });
    return { pts: rings[0], loops: rings };
  }

  function footprints(shapes) {
    var out = [];
    (shapes || []).forEach(function (shape) {
      if (!shape || shape.hidden) return;
      var sig = signature(shape, 0);
      var hit = shape.id && cache.get(shape.id);
      if (hit && hit.sig === sig) { hit.value.forEach(function (v) { out.push(v); }); return; }
      var value = null;
      try {
        var mesh = host.PrintCADMesh && host.PrintCADMesh.meshForShape && host.PrintCADMesh.meshForShape(shape);
        var outline = fromMesh(mesh, 0.35);
        if (outline) value = [outline];
      } catch (e) { value = null; }
      if (!value) value = [boxOf(shape)];
      if (shape.id && host.PrintCADMesh) cache.set(shape.id, { sig: sig, value: value });
      value.forEach(function (v) { out.push(v); });
    });
    return out;
  }

  /** The same, exact: worked out by the editor's own geometry, one body at a time. onStep gets the list as far as it is. */
  function exact(shapes, onStep) {
    var api = host.PrintCADMesh, list = (shapes || []).filter(function (s) { return s && !s.hidden; });
    if (!api || !api.silhouette) return Promise.resolve(false);
    return list.reduce(function (before, shape) {
      return before.then(function () {
        var sig = signature(shape, 0), hit = cache.get(shape.id);
        if (hit && hit.sig === sig && hit.exact) return;
        return api.silhouette(shape).then(function (loops) {
          if (!loops || !loops.length) return;
          cache.set(shape.id, { sig: sig, exact: true, value: [{ pts: loops[0], loops: loops, exact: true }] });
          if (onStep) onStep(footprints(shapes));
          return new Promise(function (next) { setTimeout(next, 0); });
        }).catch(function () {});
      });
    }, Promise.resolve()).then(function () { return true; });
  }

  return { exact: exact, footprints: footprints, fromMesh: fromMesh, boxOf: boxOf, clear: function () { cache.clear(); } };
});
