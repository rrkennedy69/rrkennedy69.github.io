import { Mesh, dist3 } from './mesh';
import { PolyGrid, convexOverlap, convexHull, bboxOf, rot, Pt } from './geom2d';

/** Raw unfolded island in model units, y-up. p[f] = [x0,y0,x1,y1,x2,y2] per triangle corner slot. */
export interface RawIsland { faces: number[]; p: Float64Array[] }

/**
 * Greedy distortion-free unfold. Each island grows Prim-style from a seed, always attaching the
 * flattest shared edge next (so flat / gently curved neighbours stay together). A triangle that would
 * overlap anything already in the island is not attached there; it may attach through another edge or
 * start a new island. Every triangle keeps its exact 3D edge lengths.
 */
export function unfold(m: Mesh, faces: number[], tabRoom = 0, careful: Set<number> | null = null, flatRad = -1): RawIsland[] {
  const ekey = (a: number, b: number) => a < b ? a * m.nV + b : b * m.nV + a;
  const inSel = new Map<number, number>(); faces.forEach((f, i) => inSel.set(f, i));
  const placed = new Int32Array(faces.length).fill(-1);
  const diag = Math.hypot(m.bbox[3] - m.bbox[0], m.bbox[4] - m.bbox[1], m.bbox[5] - m.bbox[2]) || 1;
  const eps = diag * 1e-7;
  let meanEdge = 0; for (const f of faces) meanEdge += Math.sqrt(m.area[f] * 2); meanEdge = (meanEdge / Math.max(1, faces.length)) || 1;
  // seeds: larger faces first
  const order = faces.map((_, i) => i).sort((a, b) => m.area[faces[b]] - m.area[faces[a]]);
  const islands: RawIsland[] = [];
  const slot = (g: number, va: number, vb: number) => { for (let s = 0; s < 3; s++) { const a = m.tris[g * 3 + s], b = m.tris[g * 3 + (s + 1) % 3]; if ((a === va && b === vb) || (a === vb && b === va)) return s; } return -1; };
  for (const si of order) {
    if (placed[si] >= 0) continue;
    const isl: RawIsland = { faces: [], p: [] }; const id = islands.length; islands.push(isl);
    const grid = new PolyGrid(meanEdge * 2);
    const zones = new PolyGrid(meanEdge * 2); const zoneKey: number[] = []; const zoneOf = new Map<number, number>(); const dead = new Set<number>();
    const local = new Map<number, Float64Array>();
    const P = (p: Float64Array, s: number): Pt => [p[s * 2], p[s * 2 + 1]];
    /** Tab zones this face needs on its open edges (edges toward selected faces that are not already joined), or null if one is blocked. */
    const plan = (g: number, p: Float64Array, viaEdge: number) => {
      const add: [number, number[]][] = []; const kill: number[] = [];
      if (tabRoom <= 0) return { add, kill };
      for (let k = 0; k < 3; k++) {
        const h = m.adj[g * 3 + k]; if (h < 0 || !inSel.has(h)) continue;
        if (h === viaEdge) { const ks = slot(h, m.tris[g * 3 + k], m.tris[g * 3 + (k + 1) % 3]); kill.push(h * 3 + ks); continue; }
        const q = local.get(h);
        if (q) { // neighbour already in this island: joined if the shared edge coincides
          const ks = slot(h, m.tris[g * 3 + k], m.tris[g * 3 + (k + 1) % 3]);
          const a = P(p, k), b = P(p, (k + 1) % 3); const qa = m.tris[h * 3 + ks] === m.tris[g * 3 + k] ? P(q, ks) : P(q, (ks + 1) % 3); const qb = m.tris[h * 3 + ks] === m.tris[g * 3 + k] ? P(q, (ks + 1) % 3) : P(q, ks);
          if (Math.hypot(a[0] - qa[0], a[1] - qa[1]) < eps * 100 && Math.hypot(b[0] - qb[0], b[1] - qb[1]) < eps * 100) { kill.push(h * 3 + ks); continue; }
        }
        if (careful && !careful.has(ekey(m.tris[g * 3 + k], m.tris[g * 3 + (k + 1) % 3]))) continue;
        const z = tabPoly(P(p, k), P(p, (k + 1) % 3), P(p, (k + 2) % 3), tabRoom, 0.2).poly.flat();
        if (grid.hits(z, eps).length) return null;
        add.push([g * 3 + k, z]);
      }
      return { add, kill };
    };
    const put = (li: number, p: Float64Array, pl: { add: [number, number[]][]; kill: number[] }) => {
      placed[li] = id; isl.faces.push(faces[li]); isl.p.push(p); local.set(faces[li], p); grid.add(p);
      for (const k of pl.kill) { const z = zoneOf.get(k); if (z !== undefined) dead.add(z); }
      for (const [k, z] of pl.add) { zoneOf.set(k, zones.add(z)); zoneKey.push(k); }
    };
    const r = rootTri(m, faces[si]); put(si, r, plan(faces[si], r, -1) ?? { add: [], kill: [] });
    // heap of candidate edges [weight, parentFace, slot]
    const heap = new Heap();
    const pushEdges = (f: number) => { for (let k = 0; k < 3; k++) { const g = m.adj[f * 3 + k]; if (g < 0) continue; const gi = inSel.get(g); if (gi === undefined || placed[gi] >= 0) continue; heap.push(edgeWeight(m, f, k), f, k); } };
    pushEdges(faces[si]);
    while (heap.size) {
      const [, f, k] = heap.pop(); const g = m.adj[f * 3 + k]; const gi = inSel.get(g)!; if (placed[gi] >= 0) continue;
      const p = unfoldAcross(m, f, k, local.get(f)!, g);
      if (grid.hits(p, eps).length) continue; // would overlap: leave it for another edge or another island
      // flat neighbours always stay joined (never split a flat area just to make room for a tab)
      const flatJoin = m.dihedral[f * 3 + k] <= flatRad;
      const pl = plan(g, p, f) ?? (flatJoin ? { add: [], kill: [] } : null); if (!pl) continue;
      if (tabRoom > 0 && !flatJoin) { const kill = new Set(pl.kill.map(k => zoneOf.get(k))); if (zones.hits(p, eps, false).some(z => !dead.has(z) && !kill.has(z))) continue; }
      put(gi, p, pl); pushEdges(g);
    }
  }
  return islands;
}

export const W = { mode: 0, lam: 0.5 };
function edgeWeight(m: Mesh, f: number, k: number) {
  const d = m.dihedral[f * 3 + k]; if (W.mode === 0) return d;
  const L = dist3(m, m.tris[f * 3 + k], m.tris[f * 3 + (k + 1) % 3]); const s = Math.sqrt(m.area[f] * 2) || 1;
  if (W.mode === 1) return d - W.lam * L / s;           // prefer keeping long edges as folds
  if (W.mode === 2) return d * L / s;                    // bend weighted by length
  return d;
}

function rootTri(m: Mesh, f: number): Float64Array {
  const [a, b, c] = [m.tris[f * 3], m.tris[f * 3 + 1], m.tris[f * 3 + 2]];
  const lab = dist3(m, a, b), lac = dist3(m, a, c), lbc = dist3(m, b, c);
  const x = (lac * lac - lbc * lbc + lab * lab) / (2 * lab); const y = Math.sqrt(Math.max(0, lac * lac - x * x));
  return new Float64Array([0, 0, lab, 0, x, y]);
}

/** Place neighbour g of f across f's edge k, on the opposite side from f's third corner. */
export function unfoldAcross(m: Mesh, f: number, k: number, pf: Float64Array, g: number): Float64Array {
  const va = m.tris[f * 3 + k], vb = m.tris[f * 3 + (k + 1) % 3];
  const A = [pf[k * 2], pf[k * 2 + 1]], B = [pf[((k + 1) % 3) * 2], pf[((k + 1) % 3) * 2 + 1]], C = [pf[((k + 2) % 3) * 2], pf[((k + 2) % 3) * 2 + 1]];
  let sa = -1, sb = -1, sc = -1; for (let s = 0; s < 3; s++) { const v = m.tris[g * 3 + s]; if (v === va) sa = s; else if (v === vb) sb = s; else sc = s; }
  const vc = m.tris[g * 3 + sc];
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]); const da = dist3(m, va, vc), db = dist3(m, vb, vc);
  const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L; const x = (da * da - db * db + L * L) / (2 * L); const h = Math.sqrt(Math.max(0, da * da - x * x));
  let px = -uy, py = ux; if ((C[0] - A[0]) * px + (C[1] - A[1]) * py > 0) { px = -px; py = -py; }
  const out = new Float64Array(6);
  out[sa * 2] = A[0]; out[sa * 2 + 1] = A[1]; out[sb * 2] = B[0]; out[sb * 2 + 1] = B[1];
  out[sc * 2] = A[0] + ux * x + px * h; out[sc * 2 + 1] = A[1] + uy * x + py * h;
  return out;
}

class Heap {
  w: number[] = []; a: number[] = []; b: number[] = [];
  get size() { return this.w.length; }
  push(w: number, a: number, b: number) { this.w.push(w); this.a.push(a); this.b.push(b); let i = this.w.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (this.w[p] <= this.w[i]) break; this.sw(i, p); i = p; } }
  pop(): [number, number, number] { const r: [number, number, number] = [this.w[0], this.a[0], this.b[0]]; const n = this.w.length - 1; this.sw(0, n); this.w.pop(); this.a.pop(); this.b.pop(); let i = 0; for (;;) { const l = i * 2 + 1, rr = l + 1; let s = i; if (l < n && this.w[l] < this.w[s]) s = l; if (rr < n && this.w[rr] < this.w[s]) s = rr; if (s === i) break; this.sw(i, s); i = s; } return r; }
  private sw(i: number, j: number) { [this.w[i], this.w[j]] = [this.w[j], this.w[i]]; [this.a[i], this.a[j]] = [this.a[j], this.a[i]]; [this.b[i], this.b[j]] = [this.b[j], this.b[i]]; }
}

// ===================== Net building (mm, y-down sheet coordinates) =====================
export interface NetOptions {
  unitMm: number;      // mm per model unit (1 for mm STLs, 25.4 for inch)
  scalePct: number;    // extra scale %
  tabs: boolean; tabMm: number; fit: 'pieces' | 'balanced' | 'tabs'; // fewest pieces / balance / split until every tab fits
  numbers: boolean; labelMm: number;
  mergeFlat: boolean; flatDeg: number;
  sheetW: number; sheetH: number; gapMm: number;
  thicknessMm: number; // note only
  name: string;
}
export const defaultOptions = (): NetOptions => ({ unitMm: 1, scalePct: 100, tabs: true, tabMm: 6, fit: 'balanced', numbers: true, labelMm: 3, mergeFlat: true, flatDeg: 0.5, sheetW: 400, sheetH: 400, gapMm: 4, thicknessMm: 0, name: 'net' });

export interface Fold { a: Pt; b: Pt; kind: 'm' | 'v' | 'tab'; deg: number }
export interface Label { x: number; y: number; rot: number; size: number; text: string }
export interface Island {
  faces: number[]; tri: Float64Array[];   // mm, y-down, local
  cuts: Pt[][];                           // polylines (closed loops where possible)
  folds: Fold[]; tabs: Pt[][]; labels: Label[]; tabAreas: Pt[][]; noTab: [Pt, Pt][]; // paired cut edges where no tab fit
  hull: Pt[]; c: Pt;                      // local hull and rotation centre
  rot: number; x: number; y: number;      // placement on sheet: p' = R(rot)(p - c) + (x, y)
}
export interface Net { islands: Island[]; failedKeys: number[]; flatCuts: number; pairs: number; tabsPlaced: number; tabsSkipped: number; scale: number }

export function buildNet(m: Mesh, raw: RawIsland[], o: NetOptions): Net {
  const s = o.unitMm * o.scalePct / 100;
  const islands: Island[] = raw.map(r => ({ faces: r.faces, tri: r.p.map(p => new Float64Array([p[0] * s, -p[1] * s, p[2] * s, -p[3] * s, p[4] * s, -p[5] * s])), cuts: [], folds: [], tabs: [], labels: [], tabAreas: [], noTab: [], hull: [], c: [0, 0], rot: 0, x: 0, y: 0 }));
  const where = new Map<number, [number, number]>(); islands.forEach((isl, i) => isl.faces.forEach((f, j) => where.set(f, [i, j])));
  const eps = 1e-4;
  const flat = o.flatDeg * Math.PI / 180;
  type Side = { i: number; j: number; k: number; A: Pt; B: Pt; C: Pt };
  const pairs = new Map<number, Side[]>(); const pairOrder: number[] = [];
  const segs: [Pt, Pt][][] = islands.map(() => []);
  const cutEdgeKey = (i: number, a: Pt, b: Pt) => `${i}|${a[0].toFixed(4)},${a[1].toFixed(4)}|${b[0].toFixed(4)},${b[1].toFixed(4)}`;
  const tabbed = new Map<string, Pt[]>(); // cut edge -> replacement polyline
  islands.forEach((isl, i) => isl.faces.forEach((f, j) => {
    const p = isl.tri[j];
    for (let k = 0; k < 3; k++) {
      const k1 = (k + 1) % 3, k2 = (k + 2) % 3;
      const A: Pt = [p[k * 2], p[k * 2 + 1]], B: Pt = [p[k1 * 2], p[k1 * 2 + 1]], C: Pt = [p[k2 * 2], p[k2 * 2 + 1]];
      const g = m.adj[f * 3 + k]; const w = g >= 0 ? where.get(g) : undefined;
      if (w && w[0] === i) {
        const q = isl.tri[w[1]]; const va = m.tris[f * 3 + k], vb = m.tris[f * 3 + k1];
        let qa: Pt | null = null, qb: Pt | null = null; for (let t = 0; t < 3; t++) { const v = m.tris[g * 3 + t]; if (v === va) qa = [q[t * 2], q[t * 2 + 1]]; if (v === vb) qb = [q[t * 2], q[t * 2 + 1]]; }
        if (qa && qb && Math.hypot(qa[0] - A[0], qa[1] - A[1]) < eps * 10 && Math.hypot(qb[0] - B[0], qb[1] - B[1]) < eps * 10) {
          if (f < g) { const d = m.dihedral[f * 3 + k]; if (!(o.mergeFlat && d <= flat)) isl.folds.push({ a: A, b: B, kind: m.convex[f * 3 + k] < 0 ? 'v' : 'm', deg: d * 180 / Math.PI }); }
          continue;
        }
      }
      segs[i].push([A, B]);
      if (w) {
        const va = m.tris[f * 3 + k], vb = m.tris[f * 3 + k1]; const key = va < vb ? va * m.nV + vb : vb * m.nV + va;
        let l = pairs.get(key); if (!l) { pairs.set(key, l = []); pairOrder.push(key); } l.push({ i, j, k, A, B, C });
      }
    }
  }));
  // tabs + numbers
  const grids = islands.map(isl => { let me = 0; isl.tri.forEach(p => me += Math.hypot(p[2] - p[0], p[3] - p[1])); const g = new PolyGrid(Math.max(1, me / Math.max(1, isl.tri.length)) * 2); isl.tri.forEach(p => g.add(p)); return g; });
  let n = 0, placedTabs = 0, skipped = 0, flatCuts = 0; const failedKeys: number[] = [];
  for (const key of pairOrder) {
    const sides = pairs.get(key)!; if (sides.length !== 2) continue; n++;
    { const sd = sides[0]; const f0 = islands[sd.i].faces[sd.j]; if (m.dihedral[f0 * 3 + sd.k] <= Math.max(flat, 1e-4)) flatCuts++; }
    if (o.tabs && o.tabMm > 0) {
      let done = false;
      // try full-length tabs first, then shorter / narrower ones centred on the edge
      for (const [wf, trim] of [[1, 0], [0.6, 0], [1, 0.2], [0.6, 0.25], [0.4, 0.3]]) {
        for (const sd of sides) {
          const tp = tabPoly(sd.A, sd.B, sd.C, o.tabMm * wf, trim); const flatp = tp.poly.flat();
          if (grids[sd.i].hits(flatp, eps).length) continue;
          grids[sd.i].add(flatp); islands[sd.i].tabs.push(tp.outline); islands[sd.i].tabAreas.push(tp.poly); islands[sd.i].folds.push({ a: tp.hinge[0], b: tp.hinge[1], kind: 'tab', deg: 0 });
          tabbed.set(cutEdgeKey(sd.i, sd.A, sd.B), tp.outline); done = true; break;
        }
        if (done) break;
      }
      if (!done) { failedKeys.push(key); for (const sd of sides) islands[sd.i].noTab.push([sd.A, sd.B]); }
      if (done) placedTabs++; else skipped++;
    }
    if (o.numbers) for (const sd of sides) { const lb = edgeLabel(sd.A, sd.B, sd.C, String(n), o.labelMm); if (lb) islands[sd.i].labels.push(lb); }
  }
  islands.forEach((isl, i) => {
    // tabbed edges become score lines; the tab outline (isl.tabs, open A..B polyline) is cut instead
    isl.cuts = chain(segs[i].filter(([a, b]) => !tabbed.has(cutEdgeKey(i, a, b))).map(s => [s[0], s[1]]));
    const pts: number[] = []; isl.tri.forEach(p => pts.push(...p)); isl.tabs.forEach(t => t.forEach(q => pts.push(q[0], q[1])));
    isl.hull = convexHull(pts); const bb = bboxOf(pts); isl.c = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
    isl.rot = islandRotation(isl);
  });
  const net: Net = { islands, failedKeys, flatCuts, pairs: n, tabsPlaced: placedTabs, tabsSkipped: skipped, scale: s };
  arrange(net, o);
  return net;
}

/** Trapezoid glue tab outside edge AB (away from C). trim = fraction of the edge left untabbed at each end. */
/**
 * Unfold, then make room for glue tabs: edges whose tab didn't fit are re-unfolded with space reserved
 * beside them (a few rounds), so pieces only split where a tab really needs the room.
 */
export function autoUnfold(m: Mesh, faces: number[], o: NetOptions): { raw: RawIsland[]; net: Net; rounds: number; strategy: string } {
  // try a few edge-preference strategies and keep the best result
  const strategies: [number, number][] = faces.length > 20000 ? [[0, 0]] : faces.length > 4000 ? [[0, 0], [2, 0]] : [[0, 0], [1, 0.3], [1, 3], [2, 0]];
  const cost = (n: Net) => o.fit === 'tabs' ? n.tabsSkipped * 1e6 + n.islands.length : o.fit === 'pieces' ? n.islands.length * 1e6 + n.tabsSkipped : n.islands.length + 2 * n.tabsSkipped + n.tabsSkipped * 1e-3;
  let best: ReturnType<typeof autoUnfold1> & { strategy: string } | null = null; let rounds = 0;
  const c2 = (n: Net) => cost(n) + n.flatCuts * 0.75; // splitting a flat area (e.g. a slit in a lid) counts against a layout
  for (const rigid of [true, false]) for (const [mode, lam] of strategies) {
    W.mode = mode; W.lam = lam; const r = autoUnfold1(m, faces, o, rigid); rounds += r.rounds;
    if (!best || c2(r.net) < c2(best.net)) best = { ...r, strategy: `${mode}/${lam}${rigid ? '/rigid' : ''}` };
  }
  W.mode = 0;
  return { ...best!, rounds };
}
function autoUnfold1(m: Mesh, faces: number[], o: NetOptions, rigid: boolean): { raw: RawIsland[]; net: Net; rounds: number } {
  const room = o.tabs && o.fit !== 'pieces' ? o.tabMm / (o.unitMm * o.scalePct / 100) : 0;
  const flatRad = rigid ? Math.max(o.flatDeg, 0.01) * Math.PI / 180 : -1;
  const raw0 = unfold(m, faces); const net0 = buildNet(m, raw0, o);
  if (!room || !net0.tabsSkipped) return { raw: raw0, net: net0, rounds: 1 };
  const cands: { raw: RawIsland[]; net: Net }[] = [{ raw: raw0, net: net0 }];
  const careful = new Set<number>(net0.failedKeys); let last = net0;
  for (let i = 0; i < 6 && last.tabsSkipped; i++) {
    const r = unfold(m, faces, room, careful, flatRad); last = buildNet(m, r, o); cands.push({ raw: r, net: last });
    last.failedKeys.forEach(k => careful.add(k));
  }
  if (last.tabsSkipped) { const r = unfold(m, faces, room, null, flatRad); cands.push({ raw: r, net: buildNet(m, r, o) }); }
  const cost = (n: Net) => o.fit === 'tabs' ? n.tabsSkipped * 1e6 + n.islands.length : n.islands.length + 2 * n.tabsSkipped + n.tabsSkipped * 1e-3;
  const best = cands.reduce((x, y) => cost(y.net) < cost(x.net) ? y : x);
  return { ...best, rounds: cands.length };
}

function tabPoly(A: Pt, B: Pt, C: Pt, w: number, trim: number): { outline: Pt[]; poly: Pt[]; hinge: [Pt, Pt] } {
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]); const tx = (B[0] - A[0]) / L, ty = (B[1] - A[1]) / L;
  let nx = -ty, ny = tx; if ((C[0] - A[0]) * nx + (C[1] - A[1]) * ny > 0) { nx = -nx; ny = -ny; }
  const A2: Pt = [A[0] + tx * L * trim, A[1] + ty * L * trim], B2: Pt = [B[0] - tx * L * trim, B[1] - ty * L * trim]; const L2 = L * (1 - 2 * trim);
  const ww = Math.min(w, L2 * 0.45); const ins = Math.min(ww * 0.9, L2 * 0.3);
  const poly: Pt[] = [A2, [A2[0] + nx * ww + tx * ins, A2[1] + ny * ww + ty * ins], [B2[0] + nx * ww - tx * ins, B2[1] + ny * ww - ty * ins], B2];
  const outline = trim > 0 ? [A, ...poly, B] : poly;
  return { outline, poly, hinge: [A2, B2] };
}
function edgeLabel(A: Pt, B: Pt, C: Pt, text: string, size: number): Label | null {
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]); const tx = (B[0] - A[0]) / L, ty = (B[1] - A[1]) / L;
  let nx = -ty, ny = tx; const hC = (C[0] - A[0]) * nx + (C[1] - A[1]) * ny; if (hC < 0) { nx = -nx; ny = -ny; }
  const h = Math.abs(hC); let sz = Math.min(size, h * 0.45, L * 0.8 / (0.62 * text.length)); if (sz < 1.5) return null;
  const off = Math.min(h * 0.12, 1) + sz / 2;
  let ang = Math.atan2(ty, tx) * 180 / Math.PI;
  // text "up" in y-down coords for rotation ang is (sin, -cos); make it point into the face
  const r = ang * Math.PI / 180; if (Math.sin(r) * nx - Math.cos(r) * ny < 0) ang += 180;
  return { x: (A[0] + B[0]) / 2 + nx * off, y: (A[1] + B[1]) / 2 + ny * off, rot: ((ang % 360) + 360) % 360, size: sz, text };
}
/** Join segments/polylines into longer polylines by matching endpoints. */
export function chain(polys: Pt[][]): Pt[][] {
  const key = (p: Pt) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  const ends = new Map<string, number[]>(); polys.forEach((p, i) => { for (const e of [p[0], p[p.length - 1]]) { const k = key(e); let l = ends.get(k); if (!l) ends.set(k, l = []); l.push(i); } });
  const used = new Uint8Array(polys.length); const out: Pt[][] = [];
  for (let i = 0; i < polys.length; i++) {
    if (used[i]) continue; used[i] = 1; let line = polys[i].slice();
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const endK = key(line[line.length - 1]); if (endK === key(line[0]) && line.length > 2) break;
        const nxt = (ends.get(endK) ?? []).find(j => !used[j]); if (nxt === undefined) break;
        used[nxt] = 1; let q = polys[nxt]; if (key(q[0]) !== endK) q = q.slice().reverse(); line = line.concat(q.slice(1));
      }
      if (key(line[line.length - 1]) === key(line[0])) break;
      line.reverse();
    }
    out.push(line);
  }
  return out;
}
/** Minimum-area bounding rectangle: for a convex hull one side lies on a hull edge (rotating calipers). */
function minAreaRotation(hull: Pt[], c: Pt): number {
  let best = 0, bestA = Infinity;
  const cands = new Set<number>([0]);
  for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; cands.add(-Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI); }
  for (const r of cands) { const [w, h] = rotBox(hull, c, r); const area = w * h; if (area < bestA - 1e-6) { bestA = area; best = r; } }
  return ((best % 360) + 360) % 360;
}
function longestStraightAngle(isl: Island): number {
  let bestL = 0, best = 0;
  const consider = (a: Pt, b: Pt) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L > bestL + 1e-6) { bestL = L; best = Math.atan2(dy, dx); }
  };
  for (const c of isl.cuts) for (let i = 1; i < c.length; i++) consider(c[i - 1], c[i]);
  for (const f of isl.folds) if (f.kind !== 'tab') consider(f.a, f.b);
  return best;
}
/** Caliper orientation, then snap so the longest cut or fold is horizontal or vertical. */
function islandRotation(isl: Island): number {
  const caliper = minAreaRotation(isl.hull, isl.c);
  const edge = longestStraightAngle(isl) * 180 / Math.PI;
  const horiz = -edge, vert = horiz + 90;
  const norm = (a: number) => ((a % 360) + 360) % 360;
  const dist = (a: number, b: number) => { let d = Math.abs(norm(a) - norm(b)) % 360; if (d > 180) d = 360 - d; return d; };
  const pick = dist(horiz, caliper) <= dist(vert, caliper) ? horiz : vert;
  return norm(pick);
}
function rotBox(hull: Pt[], c: Pt, r: number): [number, number, number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of hull) { const q = rot(p[0] - c[0], p[1] - c[1], r); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  return [x1 - x0, y1 - y0, x0, y0, x1, y1];
}
/** Shelf-pack islands onto the sheet (keeps each island's rotation). */
export function arrange(net: Net, o: NetOptions) {
  const g = o.gapMm; const items = net.islands.map(isl => ({ isl, b: rotBox(isl.hull, isl.c, isl.rot) })).sort((a, b) => b.b[1] - a.b[1]);
  let x = g, y = g, rowH = 0;
  for (const it of items) {
    const [w, h, x0, y0] = it.b;
    if (x > g && x + w > o.sheetW - g) { x = g; y += rowH + g; rowH = 0; }
    it.isl.x = x - x0; it.isl.y = y - y0; x += w + g; rowH = Math.max(rowH, h);
  }
}
export const toSheet = (isl: Island, p: Pt): Pt => { const q = rot(p[0] - isl.c[0], p[1] - isl.c[1], isl.rot); return [q[0] + isl.x, q[1] + isl.y]; };
export function islandBox(isl: Island): [number, number, number, number] { const b = rotBox(isl.hull, isl.c, isl.rot); return [b[2] + isl.x, b[3] + isl.y, b[4] + isl.x, b[5] + isl.y]; }
export function netBox(net: Net): [number, number, number, number] {
  let r: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const isl of net.islands) { const b = islandBox(isl); r = [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[2]), Math.max(r[3], b[3])]; }
  return r;
}
/** Overlap report in sheet coordinates: pairs [islandA, islandB] whose pieces (faces or tabs) overlap. a===b means self-overlap. */
export function findOverlaps(net: Net, eps = 1e-3): [number, number][] {
  const polys: { i: number; p: number[] }[] = [];
  net.islands.forEach((isl, i) => {
    isl.tri.forEach(t => { const q: number[] = []; for (let k = 0; k < 3; k++) q.push(...toSheet(isl, [t[k * 2], t[k * 2 + 1]])); polys.push({ i, p: q }); });
    isl.tabAreas.forEach(t => polys.push({ i, p: t.flatMap(v => toSheet(isl, v)) }));
  });
  let me = 0; polys.forEach(p => { const b = bboxOf(p.p); me += Math.max(b[2] - b[0], b[3] - b[1]); });
  const grid = new PolyGrid(Math.max(0.5, me / Math.max(1, polys.length)) * 2); const found = new Set<string>();
  for (const P of polys) {
    for (const h of grid.hits(P.p, eps, false)) { const o = polys[h]; const k = Math.min(o.i, P.i) + ',' + Math.max(o.i, P.i); found.add(k); }
    grid.add(P.p);
  }
  return [...found].map(s => s.split(',').map(Number) as [number, number]);
}
void convexOverlap;
