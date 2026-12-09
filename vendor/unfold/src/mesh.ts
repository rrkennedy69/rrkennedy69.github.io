/** Welded triangle mesh with edge adjacency. Units are whatever the STL used (normally mm). */
export interface Mesh {
  nV: number; nT: number;
  pos: Float64Array;      // nV*3
  tris: Uint32Array;      // nT*3
  srcTri: Uint32Array;    // original STL triangle index per kept triangle
  normal: Float64Array;   // nT*3 unit face normals
  area: Float64Array;     // nT
  cent: Float64Array;     // nT*3
  adj: Int32Array;        // nT*3: neighbour across edge k = (v[k], v[k+1]); -1 = open/non-manifold
  dihedral: Float64Array; // nT*3: angle between the two face normals, radians (0 = flat)
  convex: Int8Array;      // nT*3: 1 convex (mountain seen from outside), -1 concave, 0 flat/none
  bbox: [number, number, number, number, number, number];
  openEdges: number; nonManifoldEdges: number;
}

export function weld(soup: Float32Array): Mesh {
  const nIn = soup.length / 9;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < soup.length; i += 3) for (let k = 0; k < 3; k++) { const v = soup[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  const diag = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1;
  const tol = Math.max(diag * 1e-6, 1e-6);
  const grid = new Map<string, number>(); const P: number[] = [];
  const idx = (x: number, y: number, z: number) => {
    const gx = Math.round(x / tol), gy = Math.round(y / tol), gz = Math.round(z / tol);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const j = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
      if (j !== undefined && Math.abs(P[j * 3] - x) <= tol && Math.abs(P[j * 3 + 1] - y) <= tol && Math.abs(P[j * 3 + 2] - z) <= tol) return j;
    }
    const j = P.length / 3; P.push(x, y, z); grid.set(`${gx},${gy},${gz}`, j); return j;
  };
  const T: number[] = []; const src: number[] = [];
  for (let t = 0; t < nIn; t++) {
    const a = idx(soup[t * 9], soup[t * 9 + 1], soup[t * 9 + 2]), b = idx(soup[t * 9 + 3], soup[t * 9 + 4], soup[t * 9 + 5]), c = idx(soup[t * 9 + 6], soup[t * 9 + 7], soup[t * 9 + 8]);
    if (a === b || b === c || a === c) continue;
    T.push(a, b, c); src.push(t);
  }
  const pos = new Float64Array(P); const nV = P.length / 3;
  // drop zero-area triangles
  const keep: number[] = [], ks: number[] = [];
  for (let t = 0; t < T.length / 3; t++) {
    const n = triNormal(pos, T[t * 3], T[t * 3 + 1], T[t * 3 + 2]);
    if (n[3] > tol * tol) { keep.push(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]); ks.push(src[t]); }
  }
  const tris = new Uint32Array(keep); const nT = tris.length / 3;
  const normal = new Float64Array(nT * 3), area = new Float64Array(nT), cent = new Float64Array(nT * 3);
  for (let t = 0; t < nT; t++) {
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]]; const n = triNormal(pos, a, b, c);
    normal[t * 3] = n[0]; normal[t * 3 + 1] = n[1]; normal[t * 3 + 2] = n[2]; area[t] = n[3] / 2;
    for (let k = 0; k < 3; k++) cent[t * 3 + k] = (pos[a * 3 + k] + pos[b * 3 + k] + pos[c * 3 + k]) / 3;
  }
  const adj = new Int32Array(nT * 3).fill(-1), dihedral = new Float64Array(nT * 3), convex = new Int8Array(nT * 3);
  const edges = new Map<number, number[]>();
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
    const a = tris[t * 3 + k], b = tris[t * 3 + (k + 1) % 3]; const key = a < b ? a * nV + b : b * nV + a;
    let l = edges.get(key); if (!l) edges.set(key, l = []); l.push(t * 3 + k);
  }
  let openEdges = 0, nonManifoldEdges = 0;
  for (const l of edges.values()) {
    if (l.length === 1) { openEdges++; continue; }
    if (l.length > 2) { nonManifoldEdges++; continue; }
    const [e1, e2] = l; const t1 = (e1 / 3) | 0, t2 = (e2 / 3) | 0;
    adj[e1] = t2; adj[e2] = t1;
    const d = normal[t1 * 3] * normal[t2 * 3] + normal[t1 * 3 + 1] * normal[t2 * 3 + 1] + normal[t1 * 3 + 2] * normal[t2 * 3 + 2];
    const ang = Math.acos(Math.max(-1, Math.min(1, d))); dihedral[e1] = dihedral[e2] = ang;
    // convexity: is t2's opposite vertex below t1's plane?
    const k2 = e2 % 3; const opp = tris[t2 * 3 + (k2 + 2) % 3]; const a1 = tris[t1 * 3];
    const s = (pos[opp * 3] - pos[a1 * 3]) * normal[t1 * 3] + (pos[opp * 3 + 1] - pos[a1 * 3 + 1]) * normal[t1 * 3 + 1] + (pos[opp * 3 + 2] - pos[a1 * 3 + 2]) * normal[t1 * 3 + 2];
    const cv = ang < 1e-4 ? 0 : s < 0 ? 1 : -1; convex[e1] = convex[e2] = cv;
  }
  const bb: [number, number, number, number, number, number] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nV; i++) for (let k = 0; k < 3; k++) { bb[k] = Math.min(bb[k], pos[i * 3 + k]); bb[k + 3] = Math.max(bb[k + 3], pos[i * 3 + k]); }
  return { nV, nT, pos, tris, srcTri: new Uint32Array(ks), normal, area, cent, adj, dihedral, convex, bbox: bb, openEdges, nonManifoldEdges };
}

function triNormal(p: Float64Array, a: number, b: number, c: number): [number, number, number, number] {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz);
  return l > 0 ? [nx / l, ny / l, nz / l, l] : [0, 0, 1, 0];
}

export const dist3 = (m: Mesh, a: number, b: number) => Math.hypot(m.pos[a * 3] - m.pos[b * 3], m.pos[a * 3 + 1] - m.pos[b * 3 + 1], m.pos[a * 3 + 2] - m.pos[b * 3 + 2]);

// ---------- selection helpers (sel: Uint8Array of length nT, 1 = selected) ----------
export function floodSelect(m: Mesh, seed: number, maxDeg: number, sel: Uint8Array, value = 1, relativeToSeed = false) {
  const thr = maxDeg * Math.PI / 180 + 1e-9; const seen = new Uint8Array(m.nT); const q = [seed]; seen[seed] = 1;
  const sn = [m.normal[seed * 3], m.normal[seed * 3 + 1], m.normal[seed * 3 + 2]];
  while (q.length) {
    const t = q.pop()!; sel[t] = value;
    for (let k = 0; k < 3; k++) {
      const g = m.adj[t * 3 + k]; if (g < 0 || seen[g]) continue;
      let ok = m.dihedral[t * 3 + k] <= thr;
      if (ok && relativeToSeed) ok = Math.acos(Math.max(-1, Math.min(1, sn[0] * m.normal[g * 3] + sn[1] * m.normal[g * 3 + 1] + sn[2] * m.normal[g * 3 + 2]))) <= thr;
      if (ok) { seen[g] = 1; q.push(g); }
    }
  }
}
export function brushSelect(m: Mesh, seed: number, hit: [number, number, number], radius: number, sel: Uint8Array, value: number) {
  sel[seed] = value; if (radius <= 0) return;
  const seen = new Set([seed]); const q = [seed]; const r2 = radius * radius;
  while (q.length) {
    const t = q.pop()!;
    for (let k = 0; k < 3; k++) {
      const g = m.adj[t * 3 + k]; if (g < 0 || seen.has(g)) continue; seen.add(g);
      const dx = m.cent[g * 3] - hit[0], dy = m.cent[g * 3 + 1] - hit[1], dz = m.cent[g * 3 + 2] - hit[2];
      if (dx * dx + dy * dy + dz * dz <= r2) { sel[g] = value; q.push(g); }
    }
  }
}
export function grow(m: Mesh, sel: Uint8Array) {
  const add: number[] = [];
  for (let t = 0; t < m.nT; t++) if (sel[t]) for (let k = 0; k < 3; k++) { const g = m.adj[t * 3 + k]; if (g >= 0 && !sel[g]) add.push(g); }
  for (const g of add) sel[g] = 1;
}
export function shrink(m: Mesh, sel: Uint8Array) {
  const rem: number[] = [];
  for (let t = 0; t < m.nT; t++) if (sel[t]) for (let k = 0; k < 3; k++) { const g = m.adj[t * 3 + k]; if (g >= 0 && !sel[g]) { rem.push(t); break; } }
  for (const t of rem) sel[t] = 0;
}
