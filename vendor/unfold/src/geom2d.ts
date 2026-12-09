export type Pt = [number, number];
/** Convex polygons (flat [x0,y0,x1,y1,...]) overlap with positive area? Touching (within eps) is not overlap. SAT. */
export function convexOverlap(a: ArrayLike<number>, b: ArrayLike<number>, eps: number): boolean {
  return !sepAxis(a, b, eps) && !sepAxis(b, a, eps);
}
function sepAxis(a: ArrayLike<number>, b: ArrayLike<number>, eps: number): boolean {
  const n = a.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n; let ex = a[j * 2] - a[i * 2], ey = a[j * 2 + 1] - a[i * 2 + 1]; const l = Math.hypot(ex, ey); if (l < 1e-15) continue;
    const nx = -ey / l, ny = ex / l;
    let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
    for (let k = 0; k < a.length; k += 2) { const d = a[k] * nx + a[k + 1] * ny; if (d < amin) amin = d; if (d > amax) amax = d; }
    for (let k = 0; k < b.length; k += 2) { const d = b[k] * nx + b[k + 1] * ny; if (d < bmin) bmin = d; if (d > bmax) bmax = d; }
    if (amax <= bmin + eps || bmax <= amin + eps) return true;
  }
  return false;
}
export function bboxOf(p: ArrayLike<number>): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]); }
  return [x0, y0, x1, y1];
}
/** Uniform-grid spatial hash of convex polygons. */
export class PolyGrid {
  cells = new Map<string, number[]>(); polys: ArrayLike<number>[] = [];
  constructor(public cell: number) {}
  private keys(bb: [number, number, number, number]) {
    const out: string[] = []; const c = this.cell;
    const i0 = Math.floor(bb[0] / c), i1 = Math.floor(bb[2] / c), j0 = Math.floor(bb[1] / c), j1 = Math.floor(bb[3] / c);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) return null;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) out.push(i + ',' + j);
    return out;
  }
  big: number[] = [];
  add(p: ArrayLike<number>) {
    const id = this.polys.length; this.polys.push(p); const ks = this.keys(bboxOf(p));
    if (!ks) { this.big.push(id); return id; }
    for (const k of ks) { let l = this.cells.get(k); if (!l) this.cells.set(k, l = []); l.push(id); }
    return id;
  }
  /** ids of polygons overlapping p */
  hits(p: ArrayLike<number>, eps: number, stopAtFirst = true): number[] {
    const ks = this.keys(bboxOf(p)); const seen = new Set<number>(); const out: number[] = [];
    const test = (id: number) => { if (seen.has(id)) return false; seen.add(id); if (convexOverlap(p, this.polys[id], eps)) { out.push(id); return stopAtFirst; } return false; };
    for (const id of this.big) if (test(id)) return out;
    if (!ks) { for (let id = 0; id < this.polys.length; id++) if (test(id)) return out; return out; }
    for (const k of ks) { const l = this.cells.get(k); if (l) for (const id of l) if (test(id)) return out; }
    return out;
  }
}
export function convexHull(pts: ArrayLike<number>): Pt[] {
  const P: Pt[] = []; for (let k = 0; k < pts.length; k += 2) P.push([pts[k], pts[k + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P;
  const cr = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}
export const rot = (x: number, y: number, deg: number): Pt => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [c * x - s * y, s * x + c * y]; };
