import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { fromMesh, footprints, clear } = require('./printcad-sketch-outlines.js');

function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) process.exitCode = 1;
}
function rect(x0, z0, x1, z1) {
  const v = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]];
  return { vertices: v, faces: [[0, 1, 2], [0, 2, 3]] };
}
function merge(a, b) {
  const vertices = a.vertices.concat(b.vertices);
  const faces = a.faces.concat(b.faces.map((f) => f.map((i) => i + a.vertices.length)));
  return { vertices, faces };
}
function ring(cx, cz, r0, r1, n) {
  const vertices = [], faces = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    vertices.push([cx + Math.cos(a) * r0, 0, cz + Math.sin(a) * r0]);
    vertices.push([cx + Math.cos(a) * r1, 0, cz + Math.sin(a) * r1]);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const i0 = i * 2, i1 = i * 2 + 1, j0 = j * 2, j1 = j * 2 + 1;
    faces.push([i0, j0, j1], [i0, j1, i1]);
  }
  return { vertices, faces };
}
function bounds(loops) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  loops.forEach((p) => p.forEach((q) => {
    minX = Math.min(minX, q[0]); minZ = Math.min(minZ, q[1]);
    maxX = Math.max(maxX, q[0]); maxZ = Math.max(maxZ, q[1]);
  }));
  return { minX, minZ, maxX, maxZ, w: maxX - minX, d: maxZ - minZ };
}

const square = fromMesh(rect(0, 0, 40, 20), 0.4);
check('square has one loop', square && square.loops.length === 1, square && square.loops.length);
const sb = bounds(square.loops);
check('square size', Math.abs(sb.w - 40) < 2 && Math.abs(sb.d - 20) < 2, JSON.stringify(sb));

const L = fromMesh(merge(rect(0, 0, 80, 16), rect(0, 0, 16, 70)), 0.4);
check('L is not a bounding rectangle', L && L.loops[0].length >= 6, L && L.loops[0].length);
const lb = bounds(L.loops);
check('L bounds', lb.w > 70 && lb.w < 86 && lb.d > 60 && lb.d < 76, JSON.stringify(lb));
const corner = L.loops[0].some((p) => p[0] > 30 && p[1] > 30);
check('L does not fill the outer corner', !corner);

const annulus = fromMesh(ring(0, 0, 8, 20, 48), 0.35);
check('annulus has a hole', annulus && annulus.loops.length >= 2, annulus && annulus.loops.length);
const ab = bounds(annulus.loops);
check('annulus outer size', Math.abs(ab.w - 40) < 3 && Math.abs(ab.d - 40) < 3, JSON.stringify(ab));

function rot(mesh, deg, ox, oz) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return {
    vertices: mesh.vertices.map((p) => [ox + (p[0]) * c + (p[2]) * s, p[1], oz - (p[0]) * s + (p[2]) * c]),
    faces: mesh.faces
  };
}
const slant = fromMesh({
  vertices: [[0, 0, 0], [60, 0, 8], [70, 0, 22], [8, 0, 18]],
  faces: [[0, 1, 2], [0, 2, 3]]
}, 0.35);
check('slanted quad stays simple', slant && slant.loops.length === 1 && slant.loops[0].length <= 8, slant && slant.loops[0].length);

const turned = fromMesh(rot(rect(-20, -5, 20, 5), 40, 30, -10), 0.4);
const tb = bounds(turned.loops);
check('rotated part is offset', Math.abs((tb.minX + tb.maxX) / 2 - 30) < 3 && Math.abs((tb.minZ + tb.maxZ) / 2 + 10) < 3, JSON.stringify(tb));
check('rotated part is longer on the diagonal', tb.w > 22 && tb.d > 15, JSON.stringify(tb));

clear();
globalThis.PrintCADMesh = { meshForShape() { throw new Error('mesh failed'); } };
const fallen = footprints([{ id: 'box', x: 10, z: -4, width: 20, depth: 8, rotation: 0, hidden: false }]);
check('failed mesh falls back to the box', fallen.length === 1 && fallen[0].fallback && fallen[0].pts.length === 4, JSON.stringify(fallen[0] && fallen[0].pts));
check('fallback box stays put', Math.abs(fallen[0].pts[0][0] - 0) < 1e-6 && Math.abs(fallen[0].pts[1][0] - 20) < 1e-6);
const hidden = footprints([{ id: 'hide', hidden: true, width: 10, depth: 10, x: 0, z: 0 }]);
check('hidden object is omitted', hidden.length === 0);
let calls = 0;
globalThis.PrintCADMesh = { meshForShape() { calls++; return rect(0, 0, 30, 12); } };
clear();
const once = footprints([{ id: 'c', kind: 'box', x: 0, z: 0, width: 30, depth: 12 }]);
const twice = footprints([{ id: 'c', kind: 'box', x: 0, z: 0, width: 30, depth: 12 }]);
check('outline is cached', calls === 1 && twice[0].loops.length === 1, 'calls ' + calls);
footprints([{ id: 'c', kind: 'box', x: 5, z: 0, width: 30, depth: 12 }]);
check('cache drops when the object moves', calls === 2, 'calls ' + calls);
check('cached outline is not a rectangle of four corners only when the mesh is not', once[0].pts.length >= 4);

console.log(process.exitCode ? 'failed' : 'all passed');
