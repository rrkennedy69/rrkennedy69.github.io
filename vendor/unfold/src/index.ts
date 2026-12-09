/**
 * Net Forge unfolding engine — public API (UI-free, no DOM, no three.js).
 * See UNFOLD_API.md. Everything is plain TypeScript and runs in a browser, a worker, or Node.
 */
import { parseSTL, writeSTL } from './stl';
import { weld, Mesh, floodSelect, brushSelect, grow, shrink } from './mesh';
import { autoUnfold, unfold, buildNet, arrange, defaultOptions, findOverlaps, netBox, islandBox, toSheet, Net, NetOptions, Island, Fold, Label, RawIsland } from './core';
import { toSVG, toLBRN2, sheetGeometry, COLORS, LB_LAYERS, Sheet } from './export';
import type { Pt } from './geom2d';

export type { Mesh, Net, NetOptions, Island, Fold, Label, RawIsland, Pt, Sheet };
export { parseSTL, writeSTL, weld, floodSelect, brushSelect, grow, shrink, autoUnfold, unfold, buildNet, arrange, defaultOptions, findOverlaps, netBox, islandBox, toSheet, toSVG, toLBRN2, sheetGeometry, COLORS, LB_LAYERS };

export interface MeshInput {
  /** xyz coordinates. Without `indices`: a triangle soup, 9 numbers per triangle. With `indices`: one xyz per vertex. */
  positions: ArrayLike<number>;
  /** optional vertex indices, 3 per triangle */
  indices?: ArrayLike<number>;
}
export interface PreparedMesh {
  mesh: Mesh;
  /** input triangle index -> welded triangle index (-1 if the input triangle was degenerate and dropped) */
  toMesh: Int32Array;
}
/** Weld duplicate vertices and build edge adjacency. Do this once per model and reuse it. */
export function prepareMesh(input: MeshInput | ArrayBuffer): PreparedMesh {
  let soup: Float32Array;
  if (input instanceof ArrayBuffer) soup = parseSTL(input);
  else if (input.indices) { const I = input.indices, P = input.positions; soup = new Float32Array(I.length * 3); for (let i = 0; i < I.length; i++) for (let d = 0; d < 3; d++) soup[i * 3 + d] = P[I[i] * 3 + d]; }
  else soup = Float32Array.from(input.positions);
  const mesh = weld(soup); const toMesh = new Int32Array(soup.length / 9).fill(-1); mesh.srcTri.forEach((s, i) => toMesh[s] = i);
  return { mesh, toMesh };
}

export interface PatternIsland {
  /** all coordinates are sheet millimetres, origin top-left, y down (SVG convention) */
  cut: Pt[][];            // cut polylines (closed loops where possible), excluding tabbed edges
  score: { a: Pt; b: Pt; kind: 'm' | 'v' | 'tab'; deg: number }[]; // fold/score lines: m = mountain, v = valley, tab = tab hinge
  tabs: Pt[][];           // glue-tab outlines (cut), open polylines from edge start to edge end
  labels: { x: number; y: number; rot: number; size: number; text: string }[]; // matching edge numbers
  noTab: [Pt, Pt][];      // seams that pair up but where no tab fit
  triangles: Pt[][];      // the unfolded triangles (for drawing a fill)
  faces: number[];        // welded mesh triangle index of each triangle
  bbox: [number, number, number, number];
}
export interface FlatPattern {
  options: NetOptions; net: Net;
  islands: PatternIsland[];
  sizeMm: [number, number];   // overall extent of all pieces
  sheetMm: [number, number];  // document size used by the exporters
  stats: { pieces: number; pairs: number; tabsPlaced: number; tabsSkipped: number; overlaps: number; faces: number };
  toSVG(): string; toLBRN2(): string;
}

/**
 * One call: mesh + selected triangles + options -> laid-out flat pattern with SVG / LightBurn serializers.
 * `selected` are INPUT triangle indices (as in the STL / your index buffer); omit to unfold everything.
 */
export function generateFlatPattern(input: MeshInput | ArrayBuffer | PreparedMesh, selected?: ArrayLike<number> | null, options: Partial<NetOptions> = {}): FlatPattern {
  const pm = 'mesh' in input && 'toMesh' in input ? input as PreparedMesh : prepareMesh(input as MeshInput | ArrayBuffer);
  const m = pm.mesh; const o: NetOptions = { ...defaultOptions(), ...options };
  let faces: number[];
  if (selected == null) faces = [...Array(m.nT).keys()];
  else { const s = new Set<number>(); for (let i = 0; i < selected.length; i++) { const t = pm.toMesh[selected[i]]; if (t >= 0) s.add(t); } faces = [...s]; }
  if (!faces.length) throw new Error('No (non-degenerate) triangles selected');
  const { net } = autoUnfold(m, faces, o);
  return wrapNet(net, o);
}
/** Build the FlatPattern view of a Net (call again after moving/rotating islands in `net.islands`). */
export function wrapNet(net: Net, o: NetOptions): FlatPattern {
  const islands: PatternIsland[] = net.islands.map(isl => {
    const T = (p: Pt) => toSheet(isl, p);
    return {
      cut: isl.cuts.map(c => c.map(T)), score: isl.folds.map(f => ({ a: T(f.a), b: T(f.b), kind: f.kind, deg: f.deg })), tabs: isl.tabs.map(t => t.map(T)),
      labels: isl.labels.map(l => { const [x, y] = T([l.x, l.y]); return { x, y, rot: (l.rot + isl.rot) % 360, size: l.size, text: l.text }; }),
      noTab: isl.noTab.map(([a, b]) => [T(a), T(b)] as [Pt, Pt]), triangles: isl.tri.map(t => [T([t[0], t[1]]), T([t[2], t[3]]), T([t[4], t[5]])]), faces: isl.faces.slice(), bbox: islandBox(isl),
    };
  });
  const b = netBox(net); const sh = sheetGeometry(net, o);
  return {
    options: o, net, islands, sizeMm: [b[2] - b[0], b[3] - b[1]], sheetMm: [sh.w, sh.h],
    stats: { pieces: net.islands.length, pairs: net.pairs, tabsPlaced: net.tabsPlaced, tabsSkipped: net.tabsSkipped, overlaps: findOverlaps(net).length, faces: net.islands.reduce((a, i) => a + i.faces.length, 0) },
    toSVG: () => toSVG(net, o), toLBRN2: () => toLBRN2(net, o),
  };
}
