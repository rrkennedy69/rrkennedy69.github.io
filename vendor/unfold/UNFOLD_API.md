# Net Forge unfolding engine — API

Module: `src/unfold/` (entry `src/unfold/index.ts`). Plain TypeScript with no DOM, no three.js and no dependencies. It runs in the browser, in a Web Worker, or in Node.

| File | What it holds |
|---|---|
| `index.ts` | Public API: `prepareMesh`, `generateFlatPattern`, `wrapNet`, plus re-exports |
| `stl.ts` | `parseSTL(ArrayBuffer)` reads binary and ASCII STL into a triangle soup. `writeSTL` |
| `mesh.ts` | `weld` (merges duplicate vertices and builds edge adjacency, normals and dihedral angles). Selection helpers: `floodSelect`, `brushSelect`, `grow`, `shrink` |
| `core.ts` | Unfolding (`unfold`, `autoUnfold`), net building (`buildNet`: cut/fold classification, tabs, numbers), packing (`arrange`), overlap check (`findOverlaps`) |
| `export.ts` | `toSVG`, `toLBRN2`, `sheetGeometry` |
| `geom2d.ts` | 2D helpers: SAT overlap, convex hull, spatial grid |

## Quick use

```ts
import { prepareMesh, generateFlatPattern } from './unfold';     // copy or vendor src/unfold/ into your app

const pm = prepareMesh(stlArrayBuffer);            // or { positions, indices } or a 9-floats-per-triangle soup
const fp = generateFlatPattern(pm, selectedTris, {  // selectedTris = INPUT triangle indices; null = whole model
  tabMm: 6, mergeFlat: true, unitMm: 1, scalePct: 100,
});
fp.stats;        // { pieces, pairs, tabsPlaced, tabsSkipped, overlaps, faces }
fp.sizeMm;       // [w, h] of all pieces
fp.islands[0].cut / .score / .tabs / .labels   // sheet mm, y-down
const svg = fp.toSVG();      // true-mm SVG, layers: cut, score, tabs, labels
const lbrn = fp.toLBRN2();   // LightBurn project, layers: 02 Cut, 01 Score, 03 Tabs, 00 Labels
```

## Input

`prepareMesh(input)`, where `input` is one of:
- an `ArrayBuffer` holding an STL file (binary or ASCII);
- `{ positions, indices }`: an indexed mesh, xyz per vertex and 3 indices per triangle. three.js `geometry.attributes.position.array` together with `geometry.index.array` works;
- `{ positions }`: a triangle soup, 9 numbers per triangle.

It returns `{ mesh, toMesh }`. `toMesh[inputTri]` gives the welded triangle index, or -1 for a degenerate triangle that was dropped. Weld tolerance is 1e-6 × the bounding-box diagonal. Run `prepareMesh` once per model; it is the slow step.

Model units default to mm. Set `unitMm` for other units (25.4 for inches).

## Options (`NetOptions`, all optional in `generateFlatPattern`)

| key | default | meaning |
|---|---|---|
| `unitMm` | 1 | mm per model unit |
| `scalePct` | 100 | extra uniform scale |
| `tabs` | true | add glue tabs to seams that pair up |
| `tabMm` | 6 | tab width in mm. Narrow edges get smaller trapezoids, and crowded edges get a shorter, centred tab |
| `fit` | `'balanced'` | `'pieces'` keeps the fewest pieces (some seams may get no tab). `'tabs'` splits pieces until every tab fits. `'balanced'` scores pieces + 2 × missing tabs |
| `numbers` / `labelMm` | true / 3 | matching edge numbers on both sides of each seam (shrunk to fit; dropped below 1.5 mm) |
| `mergeFlat` / `flatDeg` | true / 0.5 | folds flatter than `flatDeg` are hidden, so flat areas show no triangle lines, and are kept in one piece |
| `sheetW`, `sheetH`, `gapMm` | 400, 400, 4 | sheet used for auto-arrange and as the minimum document size |
| `thicknessMm` | 0 | written as a note in the SVG `<desc>` and in the LightBurn Notes only. No thickness compensation |
| `name` | `'net'` | used in the title and notes |

## Output (`FlatPattern`)

- `islands: PatternIsland[]`: each piece already placed on the sheet. Units are mm, origin top-left, y down. Each piece has:
  - `cut: Pt[][]`: cut polylines, closed loops where possible, not counting tabbed edges;
  - `tabs: Pt[][]`: tab outlines (cut too), each an open polyline from the edge start to the edge end;
  - `score: {a, b, kind: 'm'|'v'|'tab', deg}[]`: fold lines. `m` is a mountain fold seen from the outside, `v` a valley fold, `tab` a tab hinge. `deg` is the bend angle;
  - `labels: {x, y, rot, size, text}[]`: centred text, `rot` in degrees clockwise in SVG terms;
  - `noTab: [Pt, Pt][]`: seams where no tab fit;
  - `triangles`, `faces` (welded triangle indices) and `bbox`.
- `sizeMm`, `sheetMm`, `stats`, `options`.
- `net`: the raw editable layout. Each `net.islands[i]` has `rot` (degrees) and `x, y` (position of its rotation centre `c` on the sheet). Sheet point = R(rot)·(p − c) + (x, y). After you move or rotate pieces, call `wrapNet(net, options)` again, or call `toSVG(net, o)` / `toLBRN2(net, o)` directly. `arrange(net, o)` re-packs the pieces and `findOverlaps(net)` lists any overlapping pairs.

## Guarantees and how it works

- **True lengths.** Every triangle is unfolded rigidly across its shared edge, so each 2D edge equals its 3D length × scale. Tests check this to within 1e-6 mm.
- **No overlaps.** Pieces grow Prim-style from the largest triangle, always attaching the flattest shared edge first. A triangle that would overlap is not attached there; it joins through another edge or starts a new piece. Pieces are rotated to their smallest bounding box and shelf-packed with `gapMm` between them.
- **Tabs.** Each seam gets one tab, on whichever side has room. `autoUnfold` re-unfolds a few times, reserving tab space where tabs failed, and tries several edge-weight strategies. It keeps the best result by the `fit` rule and never cuts a slit into a flat area if it can avoid it.
- Open or non-manifold edges are treated as boundaries (cut, no tab).

## Notes for the LightBurn file

The format matches what Burn Forge writes. Coordinates are Y-up (y_lightburn = sheetH − y_svg). Layer power and speed are **placeholders**; set them for your material in LightBurn. Labels are `Text` shapes in Arial on layer 00.

## Selection helpers (for a picking UI)

`floodSelect(mesh, seedTri, maxDeg, selUint8, value)` selects the smooth region around `seedTri`: it spreads across edges whose bend is at most `maxDeg`. `brushSelect(mesh, tri, hitPoint, radius, sel, value)` selects within a radius, `grow(mesh, sel)` adds one ring of neighbours and `shrink(mesh, sel)` removes one. `sel` is a `Uint8Array(mesh.nT)` indexed by **welded** triangle index.

## Note

`core.ts` keeps a small module-level strategy switch (`W`) that `autoUnfold` sets and resets. It is not re-entrant across threads that share one module instance, which is fine in a worker or on the main thread.
