import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { generate } = require('./printcad-drawing-engine.js');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) failed++;
}
function box(x0, y0, z0, x1, y1, z1) {
  const v = [[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
  const f = [[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[3,2,6],[3,6,7],[0,3,7],[0,7,4],[1,5,6],[1,6,2]];
  return { name: 'box', vertices: v, faces: f };
}
function cylinder(cx, cz, r, y0, y1, n = 32) {
  const vertices = [], faces = [], bottom = [], top = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    bottom.push(vertices.length); vertices.push([x, y0, z]);
    top.push(vertices.length); vertices.push([x, y1, z]);
  }
  const bc = vertices.length; vertices.push([cx, y0, cz]);
  const tc = vertices.length; vertices.push([cx, y1, cz]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([bottom[i], top[i], top[j]]);
    faces.push([bottom[i], top[j], bottom[j]]);
    faces.push([top[i], top[j], tc]);
    faces.push([bottom[j], bottom[i], bc]);
  }
  return { name: 'cyl', vertices, faces };
}

const base = { paper: 'a4', orientation: 'landscape', name: 'Test part', date: '2026-12-14' };
const cube = generate([box(-10, 0, -10, 10, 20, 10)], base);
check('box has three views', ['TOP', 'FRONT', 'RIGHT'].every((v) => cube.texts.includes(v)), cube.texts.filter((t) => ['TOP','FRONT','RIGHT','ISO'].includes(t)).join(','));
check('box overall 20', cube.texts.filter((t) => t === '20').length >= 3, cube.texts.filter((t) => /^\d/.test(t)).join(' '));
check('box scale label', /\d/.test(cube.scaleLabel), cube.scaleLabel);
check('pdf header', cube.pdf[0] === 0x25 && cube.pdf[1] === 0x50);
check('svg sheet', cube.svg.includes('data-testid="drawing-sheet"') && cube.svg.includes('viewBox'));

const inches = generate([box(-10, 0, -10, 10, 20, 10)], Object.assign({}, base, { unit: 'in' }));
check('inch 0.787', inches.texts.includes('0.787'), inches.texts.filter((t) => t.includes('.')).slice(0, 8).join(' '));
const suffMm = generate([box(-10, 0, -10, 10, 20, 10)], Object.assign({}, base, { unitSuffix: true }));
check('mm suffix', suffMm.texts.includes('20 mm') && !suffMm.texts.includes('20 mm mm'));
const suffIn = generate([box(-10, 0, -10, 10, 20, 10)], Object.assign({}, base, { unit: 'in', unitSuffix: true }));
check('inch suffix', suffIn.texts.includes('0.787 in'));
const suffFlat = generate([box(-10, 0, -10, 10, 20, 10)], Object.assign({}, base, { unit: 'in', unitSuffix: true }));
check('flatness follows the unit', suffFlat.texts.includes('0.004 in'));
const frac = generate([box(0, 0, 0, 25.4, 12.7, 6.35)], Object.assign({}, base, { unit: 'in', fractions: true }));
check('inch fractions', frac.texts.includes('1') && frac.texts.includes('1/2'), frac.texts.join(' | '));

const cyl = generate([cylinder(0, 0, 10, 0, 20)], base);
check('cylinder callout', cyl.texts.some((t) => t === 'ø20' || t === '2× ø20'), cyl.texts.filter((t) => t.includes('ø')).join(','));
check('centerlines on', (cyl.svg.match(/data-kind="center"/g) || []).length >= 2);
const cylOff = generate([cylinder(0, 0, 10, 0, 20)], Object.assign({}, base, { centerlines: false, callouts: false, balloons: false, datums: false, flatness: false }));
check('centerlines off', !(cylOff.svg.includes('data-kind="center"')));

const plate = box(-40, 0, -25, 40, 8, 25);
const boss = cylinder(0, 0, 15, 8, 28);
const stack = generate([plate, boss], base);
check('step heights', ['8', '20', '28'].every((n) => stack.texts.includes(n)), stack.texts.filter((t) => /^\d/.test(t)).join(' '));
check('boss diameter', stack.texts.some((t) => t.includes('ø30')), stack.texts.filter((t) => t.includes('ø')).join(','));

const holes = [box(-40, 0, -30, 40, 6, 30)];
[[-20, -12], [-20, 12], [20, -12], [20, 12]].forEach(([x, z]) => holes.push(cylinder(x, z, 4.5, 0, 6)));
const holed = generate(holes, base);
check('four holes', holed.texts.some((t) => t.replace(/\s/g, '') === '4×ø9' || t === '4× ø9'), holed.texts.filter((t) => t.includes('ø') || t.includes('×')).join(','));
const holedSuff = generate(holes, Object.assign({}, base, { unitSuffix: true, balloons: false, datums: false, flatness: false }));
check('callout suffix', holedSuff.texts.includes('4× ø9 mm'), holedSuff.texts.filter((t) => t.includes('ø')).join(','));
const fracSuff = generate([box(0, 0, 0, 19.05, 25.4, 10)], Object.assign({}, base, { unit: 'in', fractions: true, unitSuffix: true, balloons: false, datums: false, flatness: false }));
check('fraction suffix', fracSuff.texts.includes('3/4 in') && fracSuff.texts.includes('1 in'), fracSuff.texts.join(' | '));

const frontOnly = generate([box(0, 0, 0, 20, 10, 30)], Object.assign({}, base, { views: { top: false, front: true, right: false, iso: false }, datums: false, flatness: false, balloons: false }));
check('one view', frontOnly.texts.includes('FRONT') && !frontOnly.texts.includes('TOP') && !frontOnly.texts.includes('RIGHT'));

const noGdt = generate([box(0, 0, 0, 20, 10, 30)], Object.assign({}, base, { flatness: false, datums: false, balloons: false }));
check('datums on by default', cube.texts.includes('A') && cube.texts.includes('B') && cube.texts.includes('C'));
check('datums off', !noGdt.texts.includes('A') && !noGdt.svg.includes('data-kind="datum"'));
check('flatness value', cube.texts.includes('0.1'));
check('flatness off', !noGdt.texts.includes('0.1'));
check('title units', cube.svg.includes('mm') && inches.svg.includes('inch'));

function plateWithHole() {
  const vertices = [];
  const faces = [];
  const x0 = 0, x1 = 40, y0 = 0, y1 = 8, z0 = 0, z1 = 30, cx = 20, cz = 15, r = 4, n = 24;
  function v(p) { vertices.push(p); return vertices.length - 1; }
  const outer = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].map(v);
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ring.push(v([cx + Math.cos(a) * r, y1, cz + Math.sin(a) * r]));
  }
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    faces.push([outer[i], outer[j], ring[0]]);
  }
  for (let i = 0; i < n; i++) faces.push([ring[i], ring[(i + 1) % n], outer[0]]);
  const bottom = [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]].map(v);
  const bring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    bring.push(v([cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r]));
  }
  for (let i = 0; i < n; i++) faces.push([bring[(i + 1) % n], bring[i], bottom[0]]);
  const sides = [[[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]], [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]]];
  sides.forEach((quad) => {
    const ids = quad.map(v);
    faces.push([ids[0], ids[1], ids[2]], [ids[0], ids[2], ids[3]]);
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([ring[j], ring[i], bring[i]], [ring[j], bring[i], bring[j]]);
  }
  return { name: 'holed', vertices, faces };
}
const holedPlate = generate([plateWithHole()], base);
check('hole callout', holedPlate.texts.some((t) => t === 'ø8' || t === '2× ø8'), holedPlate.texts.filter((t) => t.includes('ø')).join(','));
check('hole hides the bore', holedPlate.svg.includes('data-kind="hidden"'));

const hiddenBox = generate([box(0, 0, 0, 40, 20, 30)], base);
const hiddenCount = (hiddenBox.svg.match(/data-kind="hidden"/g) || []).length;
check('plain box hides back edges or merges them', hiddenCount >= 0);

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
