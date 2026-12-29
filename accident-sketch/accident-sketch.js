/* Accident Sketch: turns an overhead photo into a line drawing. Runs fully offline: no network, no dependencies.
   const s = AccidentSketch.mount(element, { photo: fileOrUrl, onSave({ type, blob, data }) {} });
   await s.openPhoto(fileOrUrl) (first trace in seconds, done after the closer look) · s.toSVG() · await s.toPNG() · s.getData() · s.setData(data) · s.destroy()
   Drawing units: the photo is always 1000 wide.
   Keep the ai folder beside this file: it holds the shape finder (30 MB, loaded on first use). Pass ai: false to do without it. */
(() => {
const Trace = (() => {
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  function blur(src, w, h, r) { // box blur, 2 passes
    const out = new Float32Array(src.length), tmp = new Float32Array(src.length);
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
    return out;
  }
  // Evens out contrast tile by tile, with a limit on the gain (CLAHE), so faint paint and shaded curbs show.
  function clahe(v, w, h, tiles = 8, limit = 2.5) {
    const tw = w / tiles, ny = Math.max(1, Math.round(h / tw)), th = h / ny, maps = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < tiles; i++) { const H = new Float32Array(256); let n = 0; for (let y = Math.floor(j * th); y < Math.floor((j + 1) * th); y++) for (let x = Math.floor(i * tw); x < Math.floor((i + 1) * tw); x++) { H[Math.min(255, v[y * w + x] | 0)]++; n++; }
      const cap = limit * n / 256; let over = 0; for (let k = 0; k < 256; k++) if (H[k] > cap) { over += H[k] - cap; H[k] = cap; } let a = 0; for (let k = 0; k < 256; k++) { a += H[k] + over / 256; H[k] = a / n * 255; } maps.push(H); }
    const out = new Float32Array(w * h), clamp = (q, m) => Math.max(0, Math.min(m, q));
    for (let y = 0; y < h; y++) { const fy = clamp((y + 0.5) / th - 0.5, ny - 1), j = Math.min(ny - 1, fy | 0), j1 = Math.min(ny - 1, j + 1), b = fy - j; for (let x = 0; x < w; x++) { const fx = clamp((x + 0.5) / tw - 0.5, tiles - 1), i = fx | 0, i1 = Math.min(tiles - 1, i + 1), a = fx - i, k = Math.min(255, v[y * w + x] | 0); out[y * w + x] = (maps[j * tiles + i][k] * (1 - a) + maps[j * tiles + i1][k] * a) * (1 - b) + (maps[j1 * tiles + i][k] * (1 - a) + maps[j1 * tiles + i1][k] * a) * b; } }
    return out;
  }
  function prepare(rgba, w, h) {
    const n = w * h, c = [0, 1, 2].map(k => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rgba[i * 4 + k]; return a; });
    const [r, g, b] = c.map(a => blur(blur(a, w, h, 1), w, h, 1)), lum = new Float32Array(n), raw = new Float32Array(n);
    for (let i = 0; i < n; i++) { lum[i] = (r[i] + g[i] + b[i]) / 3; raw[i] = (c[0][i] + c[1][i] + c[2][i]) / 3; }
    // Pure white buttons of a map app are not part of the scene.
    const white = new Uint8Array(n), skip = new Float32Array(n); for (let i = 0; i < n; i++) white[i] = raw[i] > 251 ? 1 : 0;
    for (const c of components(white, w, h, true)) if (c.size > n * 0.0012) for (const p of c.px) skip[p] = 1;
    return { w, h, r, g, b, lum, raw, skip: blur(skip, w, h, Math.round(w / 60)) };
  }
  function components(mask, w, h, want) {
    const id = new Int32Array(w * h), list = [], q = new Int32Array(w * h);
    for (let s = 0; s < w * h; s++) if (!id[s] && !!mask[s] === want) {
      let a = 0, z = 0; q[z++] = s; id[s] = list.length + 1; let edge = false;
      while (a < z) { const p = q[a++], x = p % w, y = (p / w) | 0; if (!x || !y || x === w - 1 || y === h - 1) edge = true; for (const [t, ok] of [[p - 1, x > 0], [p + 1, x < w - 1], [p - w, y > 0], [p + w, y < h - 1]]) if (ok && !id[t] && !!mask[t] === want) { id[t] = list.length + 1; q[z++] = t; } }
      list.push({ size: z, px: q.slice(0, z), edge });
    }
    return list;
  }
  const smoothMask = (m, w, h, r, t = 0.5) => { const f = blur(blur(Float32Array.from(m), w, h, r), w, h, r); return Uint8Array.from(f, v => v > t); };
  // Closed outlines of a mask, walked along pixel edges, inside on the right.
  function contours(m, w, h) {
    const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x], next = new Map(), W = w + 1, add = (a, b) => { const l = next.get(a); l ? l.push(b) : next.set(a, [b]); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) { const p = y * W + x; if (!at(x, y - 1)) add(p, p + 1); if (!at(x + 1, y)) add(p + 1, p + 1 + W); if (!at(x, y + 1)) add(p + 1 + W, p + W); if (!at(x - 1, y)) add(p + W, p); }
    const out = []; for (const s of next.keys()) while (next.get(s).length) { const l = []; let p = s; do { l.push([p % W, (p / W) | 0]); p = next.get(p).pop(); } while (p !== s); out.push(l); }
    return out;
  }
  function simplify(p, eps) {
    if (p.length < 3) return p; const a = p[0], b = p[p.length - 1], l = dist(a, b); let k = 0, m = 0;
    for (let i = 1; i < p.length - 1; i++) { const d = l ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / l : dist(a, p[i]); if (d > m) { m = d; k = i; } }
    return m > eps ? [...simplify(p.slice(0, k + 1), eps).slice(0, -1), ...simplify(p.slice(k), eps)] : [a, b];
  }
  // The best-turned box around most of the points, so stray bits do not stretch it.
  function roofBox(pts, cut = 0.03, turned) {
    let best = null; const st = Math.max(1, Math.floor(pts.length / 3000)), P = pts.filter((_, i) => i % st === 0), at = Math.floor(P.length * cut);
    for (let d = 0; d < 90; d += turned === undefined ? 1.5 : 90) { const a = turned ?? d * Math.PI / 180, c = Math.cos(a), k = Math.sin(a), u = P.map(p => p[0] * c + p[1] * k).sort((x, y) => x - y), t = P.map(p => p[1] * c - p[0] * k).sort((x, y) => x - y), u0 = u[at], u1 = u[u.length - 1 - at], t0 = t[at], t1 = t[t.length - 1 - at], area = (u1 - u0) * (t1 - t0);
      if (!best || area < best.area) best = { area, pts: [[u0, t0], [u1, t0], [u1, t1], [u0, t1]].map(([x, y]) => [x * c - y * k, x * k + y * c]) }; }
    return best.pts;
  }
  function grassMask(im, sens = 0.5) {
    const { w, h, r, g, b, lum } = im, m = new Uint8Array(w * h), t = 0.085 - 0.07 * sens;
    for (let i = 0; i < m.length; i++) { const s = r[i] + g[i] + b[i] + 1; m[i] = (2 * g[i] - r[i] - b[i]) / s > t && g[i] > r[i] ? 1 : 0; }
    // Bare dirt is browner and darker than this photo's pavement. Only large areas count.
    const tan = [], lums = []; for (let i = 0; i < m.length; i += 37) if (!m[i] && lum[i] > 60) { tan.push((r[i] - b[i]) / lum[i]); lums.push(lum[i]); }
    if (tan.length > 50) { const mt = median(tan), ml = median(lums), d = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) if (!m[i] && (r[i] - b[i]) / (lum[i] + 1) > mt + 0.1 && lum[i] < ml * 0.95) d[i] = 1; for (const c of components(smoothMask(d, w, h, Math.round(w / 200)), w, h, true)) if (c.size > w * h * 0.012) for (const i of c.px) m[i] = 1; }
    let s = smoothMask(m, w, h, Math.max(2, Math.round(w / 200))); const min = w * h * 0.004;
    for (const c of components(s, w, h, true)) if (c.size < min) for (const p of c.px) s[p] = 0;
    for (const c of components(s, w, h, false)) if (c.size < min) for (const p of c.px) s[p] = 1;
    return s;
  }
  // Pale concrete roads among dark roofs and shadows: the largest bright area. Null if this photo is not like that.
  function paleRoad(im, g) {
    const { w, h, lum } = im, H = new Array(256).fill(0); let n = 0, sum = 0; for (let i = 0; i < g.length; i++) if (!g[i]) { const v = Math.min(255, lum[i] | 0); H[v]++; n++; sum += v; }
    let a = 0, sa = 0, top = 0, cut = 0, lo = 0, hi = 0; for (let v = 0; v < 255; v++) { a += H[v]; sa += v * H[v]; if (!a || a === n) continue; const ma = sa / a, mb = (sum - sa) / (n - a), q = a * (n - a) * (mb - ma) ** 2; if (q > top) { top = q; cut = v; lo = ma; hi = mb; } }
    im.pale = [lo, hi, cut]; if (hi < lo * 2 || hi < 140) return null;
    const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = !g[i] && lum[i] > cut ? 1 : 0; const big = components(fillGaps(smoothMask(m, w, h, 3), w, h, w / 160), w, h, true).sort((x, y) => y.size - x.size)[0]; if (!big || big.size < w * h * 0.12) return null;
    const out = new Uint8Array(w * h).fill(1); for (const i of big.px) out[i] = 0; return out;
  }
  // The box around the even-colored area under a tap: a roof.
  function region(im, x, y, tol = 16) {
    const { w, h, r, g, b } = im, s = (y | 0) * w + (x | 0), c = [0, 0, 0]; let n = 0;
    for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) { const i = s + u + v * w; if (r[i] === undefined) continue; c[0] += r[i]; c[1] += g[i]; c[2] += b[i]; n++; } c.forEach((v, i) => c[i] = v / n);
    const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = Math.max(Math.abs(r[i] - c[0]), Math.abs(g[i] - c[1]), Math.abs(b[i] - c[2])) < tol ? 1 : 0;
    const k = smoothMask(m, w, h, 3, 0.62), comp = components(k, w, h, true).find(q => q.px.includes(s)); if (!comp) return null;
    const pts = [...comp.px].map(i => [i % w, (i / w) | 0]), box = roofBox(pts, 0.015);
    return { box, share: comp.size / (w * h) };
  }
  const lineAt = (o, u, t) => [o[0] + u[0] * t, o[1] + u[1] * t], mean = a => a.reduce((s, v) => s + v, 0) / a.length, median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  // The straight line through points, ignoring the worst quarter: { c: center, u: direction }.
  function fitLine(p) {
    let q = p, c, u; for (let k = 0; k < 3; k++) {
      c = [mean(q.map(v => v[0])), mean(q.map(v => v[1]))]; let a = 0, b = 0, d = 0; for (const v of q) { const x = v[0] - c[0], y = v[1] - c[1]; a += x * x; b += x * y; d += y * y; }
      const t = Math.atan2(2 * b, a - d) / 2; u = [Math.cos(t), Math.sin(t)]; const off = v => Math.abs((v[0] - c[0]) * u[1] - (v[1] - c[1]) * u[0]); if (k < 2) q = [...p].sort((x, y) => off(x) - off(y)).slice(0, Math.max(2, Math.ceil(p.length * 0.75)));
    }
    return { c, u };
  }
  const ends = p => { const { c, u } = fitLine(p), t = p.map(v => (v[0] - c[0]) * u[0] + (v[1] - c[1]) * u[1]); return [lineAt(c, u, Math.min(...t)), lineAt(c, u, Math.max(...t))]; };
  const angle = ([a, b]) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 360) % 180, turn = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };
  // Painted stripes: a bright ridge with darker ground on both sides, averaged along its own direction so faint paint shows.
  function stripes(im, sens = 0.5, boost = 0) {
    const { w, h, raw } = im, N = 24, clear = boost ? im.clear ||= clahe(raw, w, h) : raw, f = blur(boost ? Float32Array.from(raw, (v, i) => v + boost * (clear[i] - v)) : raw, w, h, 1), g = im.grass, best = new Float32Array(w * h), dir = new Uint8Array(w * h), T = 11 - 9 * sens, R = Math.round(w / 55), step = Math.max(1, R / 5), M = R + 11, bg = blur(f, w, h, 9);
    const K = []; for (let a = 0; a < N; a++) { const c = Math.cos(a * Math.PI / N), s = Math.sin(a * Math.PI / N), k = []; for (let t = -R; t <= R; t += step) k.push([0, 5, -5, 9, -9].map(d => Math.round(t * c - d * s) + Math.round(t * s + d * c) * w)); K.push(k); }
    for (let y = M; y < h - M; y++) for (let x = M; x < w - M; x++) {
      const i = y * w + x; if (g[i] || im.skip[i] > 0.01 || f[i] < bg[i] + 1) continue;
      for (let a = 0; a < N; a++) { let s = 0, z = 0; for (const o of K[a]) { const v = f[i + o[0]]; s += Math.min(25, Math.max(-10, Math.min(v - f[i + o[1]], v - f[i + o[2]]))); z += Math.min(25, Math.max(-10, Math.min(v - f[i + o[3]], v - f[i + o[4]]))); } s = Math.max(s, z) / K[a].length; if (s > best[i]) { best[i] = s; dir[i] = a; } }
    }
    const keep = new Uint8Array(w * h), done = new Uint8Array(w * h), segs = [];
    for (let i = 3 * w; i < w * (h - 3); i++) if (best[i] > T) { const a = dir[i] * Math.PI / N, nx = -Math.sin(a), ny = Math.cos(a); if ([1, 2, 3].every(d => { const o = Math.round(nx * d) + Math.round(ny * d) * w; return best[i] >= best[i + o] && best[i] >= best[i - o]; })) keep[i] = 1; }
    for (let s = 0; s < w * h; s++) if (keep[s] && !done[s]) {
      const q = [s]; done[s] = 1; for (let k = 0; k < q.length; k++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const t = q[k] + dx + dy * w; if (keep[t] && !done[t]) { const e = Math.abs(dir[t] - dir[s]); if (Math.min(e, N - e) <= 2) { done[t] = 1; q.push(t); } } }
      if (q.length < w / 50) continue; const p = q.map(i => [i % w, (i / w) | 0]), e = ends(p), l = dist(...e); if (l < w / 36 || q.length < l * 0.55) continue;
      let dark = 0; for (const i of q) { let v = 255; for (let a = -4; a <= 4; a++) v = Math.min(v, raw[i + a], raw[i + a * w]); if (v < 62) dark++; } if (dark > q.length * 0.3) continue;
      segs.push({ p: e, l, s: mean(q.map(i => best[i])) });
    }
    // Join pieces of one stripe.
    segs.sort((a, b) => b.l - a.l); for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i].p, b = segs[j].p, u = [(a[1][0] - a[0][0]) / segs[i].l, (a[1][1] - a[0][1]) / segs[i].l], at = v => [(v[0] - a[0][0]) * u[0] + (v[1] - a[0][1]) * u[1], (v[0] - a[0][0]) * u[1] - (v[1] - a[0][1]) * u[0]], [t0, o0] = at(b[0]), [t1, o1] = at(b[1]), lo = Math.min(t0, t1), hi = Math.max(t0, t1), gap = Math.max(lo - segs[i].l, -hi);
      const near = w / 130; if (Math.abs(o0) > near || Math.abs(o1) > near || gap > Math.min(w / 8, segs[i].l * 0.6)) continue;
      const s = Math.min(0, lo), e = Math.max(segs[i].l, hi), n = [lineAt(a[0], u, s), lineAt(a[0], u, e)]; segs[i] = { p: n, l: e - s, s: Math.max(segs[i].s, segs[j].s) }; segs.splice(j, 1); j = i;
    }
    return segs;
  }
  const covers = (r, s, k) => { const m = [(s.p[0][0] + s.p[1][0]) / 2 - r.p[0][0], (s.p[0][1] + s.p[1][1]) / 2 - r.p[0][1]], L = dist(...r.p), u = [(r.p[1][0] - r.p[0][0]) / L, (r.p[1][1] - r.p[0][1]) / L], t = m[0] * u[0] + m[1] * u[1]; return t > -9 && t < L + 9 && Math.abs(m[0] * u[1] - m[1] * u[0]) < Math.hypot(...r.v) * k; };
  // 3 or more even, parallel stripes are a parking row.
  function rows(im, segs) {
    const { w } = im, out = [], pool = segs.filter(s => s.l > w / 32 && s.l < w / 4.5); let left = new Set(pool);
    for (;;) {
      let top = null; const S = [...left];
      for (const a of S) for (const b of S) if (a !== b && turn(angle(a.p), angle(b.p)) < 9) {
        const m = s => [(s.p[0][0] + s.p[1][0]) / 2, (s.p[0][1] + s.p[1][1]) / 2], A = m(a), B = m(b), L = dist(A, B), t = angle(a.p), lean = turn(angle([A, B]), t); if (L < w / 60 || L > w / 7 || lean < 40 || Math.max(a.l, b.l) < L * 1.15) continue;
        const u = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], hit = S.map(s => { const q = m(s), x = (q[0] - A[0]) * u[0] + (q[1] - A[1]) * u[1], y = (q[0] - A[0]) * u[1] - (q[1] - A[1]) * u[0], k = Math.round(x / L); return Math.abs(x / L - k) < 0.17 && Math.abs(y) < Math.max(a.l, b.l) * 0.35 && turn(angle(s.p), t) < 11 && s.l > a.l * 0.35 && s.l < a.l * 2.2 ? { s, k, q } : null; }).filter(Boolean);
        const ks = [...new Set(hit.map(v => v.k))].sort((x, y) => x - y); let run = [ks[0]], bestRun = run; for (const k of ks.slice(1)) { if (k - run[run.length - 1] > 5) run = []; run.push(k); if (run.length > bestRun.length) bestRun = run; }
        const n = bestRun.length, span = bestRun[n - 1] - bestRun[0], score = n * n / (span + 1); if (n >= 3 && n >= span * 0.5 && (!top || score > top.score)) top = { score, hit: hit.filter(v => bestRun.includes(v.k)), k0: bestRun[0], k1: bestRun[n - 1] };
      }
      if (!top) return out;
      const { c, u } = fitLine(top.hit.map(v => v.q)), H = top.hit.map(v => ({ ...v, t: (v.q[0] - c[0]) * u[0] + (v.q[1] - c[1]) * u[1] })), kb = mean(H.map(v => v.k)), tb = mean(H.map(v => v.t)), g = H.reduce((s, v) => s + (v.k - kb) * (v.t - tb), 0) / H.reduce((s, v) => s + (v.k - kb) ** 2, 0);
      const long = H.sort((x, y) => y.s.l - x.s.l)[Math.floor(H.length / 4)].s.l, vs = H.map(v => { let d = [v.s.p[1][0] - v.s.p[0][0], v.s.p[1][1] - v.s.p[0][1]], l = Math.hypot(...d); if (d[1] < 0 || (Math.abs(d[1]) < l * 0.2 && d[0] < 0)) d = [-d[0], -d[1]]; return [d[0] / l, d[1] / l]; }), v = [median(vs.map(x => x[0])) * long / 2, median(vs.map(x => x[1])) * long / 2];
      const p = [lineAt(c, u, tb + (top.k0 - kb) * g), lineAt(c, u, tb + (top.k1 - kb) * g)], spine = segs.find(s => s.l > w / 14 && turn(angle(s.p), angle(p)) < 8 && Math.abs((s.p[0][0] - c[0]) * u[1] - (s.p[0][1] - c[1]) * u[0]) < long * 0.45);
      if (spine) { const m = lineAt(...(({ c, u }) => [c, u, 0])(fitLine(spine.p))), o = (m[0] - c[0]) * u[1] - (m[1] - c[1]) * u[0], k = o / (v[0] * u[1] - v[1] * u[0]); for (const q of p) { q[0] += v[0] * k; q[1] += v[1] * k; } }
      out.push({ p, v, hits: top.hit.length, n: top.k1 - top.k0, spine: !!spine, used: [...top.hit.map(x => x.s), ...(spine ? [spine] : [])] });
left = new Set([...left].filter(s => !top.hit.some(x => x.s === s) && !covers(out[out.length - 1], s, 0.55)));
    }
  }
  // Straight runs joined at corners, which are rounded when drawn. Small wobbles go.
  function smooth(loop, closed, w) {
    const e = w / 48; let k; if (closed) { let far = 0; loop.forEach((p, i) => { if (dist(p, loop[0]) > dist(loop[far], loop[0])) far = i; }); let b = 0; loop.forEach((p, i) => { if (dist(p, loop[far]) > dist(loop[b], loop[far])) b = i; }); loop = [...loop.slice(b), ...loop.slice(0, b + 1)]; far = 0; loop.forEach((p, i) => { if (dist(p, loop[0]) > dist(loop[far], loop[0])) far = i; }); k = [...simplify(loop.slice(0, far + 1), e), ...simplify(loop.slice(far), e).slice(1)]; } else k = simplify(loop, e);
    const at = k.map(p => loop.indexOf(p)); at[at.length - 1] = loop.length - 1; const L = [];
    for (let i = 1; i < k.length; i++) { const run = loop.slice(at[i - 1], at[i] + 1), c = Math.floor(run.length * 0.12); L.push({ ...fitLine(run.length > 8 ? run.slice(c, run.length - c) : run), a: k[i - 1], b: k[i], l: dist(k[i - 1], k[i]) }); }
    const on = (s, p) => lineAt(s.c, s.u, (p[0] - s.c[0]) * s.u[0] + (p[1] - s.c[1]) * s.u[1]), meet = (s, t, p) => { const d = s.u[0] * t.u[1] - s.u[1] * t.u[0], m = [(on(s, p)[0] + on(t, p)[0]) / 2, (on(s, p)[1] + on(t, p)[1]) / 2]; if (Math.abs(d) < 0.12) return m; const q = lineAt(s.c, s.u, ((t.c[0] - s.c[0]) * t.u[1] - (t.c[1] - s.c[1]) * t.u[0]) / d); return dist(q, p) < w / 14 ? q : m; };
    const out = []; for (let i = 0; i < L.length; i++) if (i) out.push(meet(L[i - 1], L[i], L[i].a)); else out.push(closed ? meet(L[L.length - 1], L[0], L[0].a) : on(L[0], L[0].a)); if (!closed) out.push(on(L[L.length - 1], L[L.length - 1].b));
    // Drop corners that barely turn or sit too close together.
    for (let i = closed ? 0 : 1; out.length > (closed ? 4 : 2) && i < out.length - (closed ? 0 : 1); i++) { const n = out.length, a = out[(i + n - 1) % n], b = out[i], c = out[(i + 1) % n]; if (turn(angle([a, b]), angle([b, c])) < 6 && dist(a, c) > dist(a, b) || dist(a, b) < w / 60) { out.splice(i, 1); i = Math.max(closed ? -1 : 0, i - 2); } }
    // A thin finger, such as a driveway, ends square and not in a spike.
    for (let i = closed ? 0 : 1; i < out.length - (closed ? 0 : 1); i++) { const n = out.length, a = out[(i + n - 1) % n], v = out[i], c = out[(i + 1) % n], b = dist(a, c), m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]; if (b > w / 9 || dist(m, v) < b * 0.8 || Math.max(dist(a, v), dist(c, v)) > 2.2 * Math.min(dist(a, v), dist(c, v))) continue; const d = [v[0] - m[0], v[1] - m[1]]; if (closed && n < 7) continue; out.splice(i, 1, [a[0] + d[0], a[1] + d[1]], [c[0] + d[0], c[1] + d[1]]); i++; }
    return out;
  }
  // Grow a mask by d pixels.
  function grow(m, w, h, d) {
    const f = new Float32Array(w * h).fill(1e6), D = 1.36; for (let i = 0; i < f.length; i++) if (m[i]) f[i] = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x) f[i] = Math.min(f[i], f[i - 1] + 1); if (y) { f[i] = Math.min(f[i], f[i - w] + 1); if (x) f[i] = Math.min(f[i], f[i - w - 1] + D); if (x < w - 1) f[i] = Math.min(f[i], f[i - w + 1] + D); } }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) f[i] = Math.min(f[i], f[i + 1] + 1); if (y < h - 1) { f[i] = Math.min(f[i], f[i + w] + 1); if (x) f[i] = Math.min(f[i], f[i + w - 1] + D); if (x < w - 1) f[i] = Math.min(f[i], f[i + w + 1] + D); } }
    return Uint8Array.from(f, v => v <= d ? 1 : 0);
  }
  const not = m => Uint8Array.from(m, v => 1 - v), fillGaps = (m, w, h, d) => not(grow(not(grow(m, w, h, d)), w, h, d));
  // Cut across side trips: where the line wanders off and comes back close by, go straight on.
  function cutInlets(p, closed, w) {
    for (let again = true; again;) { again = false; const n = p.length;
      // At a dead end the curb turns back. That is the street itself, not a side trip.
      const back = (i, j) => { const a = closed ? p[(i + n - 1) % n] : p[i - 1], b = p[i], c = p[j % n], d = closed ? p[(j + 1) % n] : p[j + 1]; return a && d && (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) < -0.5 * dist(a, b) * dist(c, d); };
      for (let i = 0; i < n && !again; i++) for (let k = Math.min(6, n - (closed ? 3 : 1)); k >= 2; k--) { if (!closed && i + k >= n) continue; let l = 0; for (let j = i; j < i + k; j++) l += dist(p[j % n], p[(j + 1) % n]); const c = dist(p[i], p[(i + k) % n]); if (c < w / 7 && l > c * 1.35 && l < w / 2.4 && !back(i, i + k) && !(closed && n - k < 4)) { const drop = new Set(); for (let j = i + 1; j < i + k; j++) drop.add(j % n); p = p.filter((_, j) => !drop.has(j)); again = true; break; } }
    }
    return p;
  }
  // After a cut, take out corners that hardly turn.
  const smooth2 = (p, w) => { for (let i = 1; i < p.length - 1; i++) if (turn(angle([p[i - 1], p[i]]), angle([p[i], p[i + 1]])) < 11 || dist(p[i - 1], p[i]) < w / 45) { p.splice(i, 1); i = Math.max(0, i - 2); } return p; };
  // Long curbs that run almost the same way are made parallel.
  function straighten(curbs, w) {
    const S = []; for (const c of curbs) c.s = c.p.map((a, i) => { const b = c.p[i + 1] || (c.closed ? c.p[0] : null); if (!b) return null; const s = { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a: angle([a, b]), l: dist(a, b) }; if (s.l > w / 9) S.push(s); return s; }).filter(Boolean);
    S.sort((a, b) => b.l - a.l); const lead = []; for (const s of S) { const t = lead.find(q => turn(q.a, s.a) < 5); if (t) s.a = t.a; else lead.push(s); }
    return curbs.map(c => { const n = c.p.length, U = c.s.map(s => ({ c: s.c, u: [Math.cos(s.a * Math.PI / 180), Math.sin(s.a * Math.PI / 180)], a: s.a })), on = (s, p) => lineAt(s.c, s.u, (p[0] - s.c[0]) * s.u[0] + (p[1] - s.c[1]) * s.u[1]);
      return { closed: c.closed, p: c.p.map((p, i) => { const A = U[c.closed ? (i + n - 1) % n : i - 1], B = U[i]; if (!A || !B) return on(A || B, p); if (turn(A.a, B.a) < 9) return p; const d = A.u[0] * B.u[1] - A.u[1] * B.u[0], q = lineAt(A.c, A.u, ((B.c[0] - A.c[0]) * B.u[1] - (B.c[1] - A.c[1]) * B.u[0]) / d); return dist(q, p) < w / 25 ? q : p; }) }; });
  }
  // Short stripes in one line with even gaps are a dashed lane line.
  function dashes(segs, w) {
    const out = [], pool = new Set(segs.filter(s => s.l < w / 7)); for (const s of [...pool]) { if (!pool.has(s)) continue; const u = [(s.p[1][0] - s.p[0][0]) / s.l, (s.p[1][1] - s.p[0][1]) / s.l], c = lineAt(s.p[0], u, s.l / 2), at = q => { const m = [(q.p[0][0] + q.p[1][0]) / 2 - c[0], (q.p[0][1] + q.p[1][1]) / 2 - c[1]]; return [m[0] * u[0] + m[1] * u[1], Math.abs(m[0] * u[1] - m[1] * u[0])]; };
      const L = [...pool].filter(q => turn(angle(q.p), angle(s.p)) < 7 && q.l > s.l * 0.5 && q.l < s.l * 2).map(q => ({ q, t: at(q) })).filter(v => v.t[1] < w / 160 + Math.abs(v.t[0]) * 0.05).sort((a, b) => a.t[0] - b.t[0]); if (L.length < 4 || mean(L.map(v => v.q.s)) < 12) continue;
      const gaps = L.slice(1).map((v, i) => v.t[0] - L[i].t[0]), g = Math.min(...gaps); if (g < s.l * 1.3 || g > s.l * 7 || !gaps.every(v => Math.abs(v / g - Math.round(v / g)) < 0.22 && v / g < 3.4)) continue;
      L.forEach(v => pool.delete(v.q)); out.push({ p: ends(L.flatMap(v => v.q.p)), used: L.map(v => v.q) }); }
    return out;
  }
  // Painted lines that stop just short of a curb or another line, or just past it, end on it.
  function flush(lines, curbs, w) {
    const T = w / 38, segs = [...lines.map(p => ({ p, own: p })), ...curbs.flatMap(c => c.p.map((a, i) => { const b = c.p[i + 1] || (c.closed && c.p[0]); return b && { p: [a, b] }; }).filter(Boolean))];
    for (const l of lines) for (const e of [0, 1]) { const a = l[1 - e], b = l[e], L = dist(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let top = null;
      for (const s of segs) { if (s.own === l) continue; const [q, t] = s.p, M = dist(q, t) || 1, v = [(t[0] - q[0]) / M, (t[1] - q[1]) / M], d = u[0] * v[1] - u[1] * v[0]; if (Math.abs(d) < 0.5) continue; const k = ((q[0] - b[0]) * v[1] - (q[1] - b[1]) * v[0]) / d, m = ((q[0] - b[0]) * u[1] - (q[1] - b[1]) * u[0]) / d; if (Math.abs(k) < T && Math.abs(k) < L / 3 && m > -T && m < M + T && (!top || Math.abs(k) < Math.abs(top))) top = k; }
      if (top !== null) l[e] = lineAt(b, u, top); }
    return lines;
  }
  function analyze(im, o = {}) {
    const { w, h, lum } = im, curb = [], roof = []; let g = grassMask(im, o.grass ?? 0.5); im.grass = g; const blobs = [], clutter = [];
    // Shapes found by the model (see ai/). Here they get a meaning: grass, small things to ignore, or perhaps a roof.
    if (o.shapes) { const { sw, sh, list } = o.shapes, Z = w / sw; for (const q of list) {
      const px = []; let n = 0, x0 = sw, x1 = 0, y0 = sh, y1 = 0; for (let i = 0; i < q.m.length; i++) if (q.m[i]) { const x = i % sw, y = (i / sw) | 0; if (y * Z >= h) continue; px.push(i); n += g[Math.min(h - 1, Math.round(y * Z)) * w + Math.round(x * Z)]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const share = px.length / (sw * sh), green = n / (px.length || 1); if (green > 0.6 && share < 0.3) { for (let y = Math.ceil(y0 * Z); y < Math.min(h, (y1 + 1) * Z); y++) for (let x = Math.ceil(x0 * Z); x < Math.min(w, (x1 + 1) * Z); x++) if (q.m[Math.min(sh - 1, (y / Z) | 0) * sw + ((x / Z) | 0)]) g[y * w + x] = 1; }
      else if (green < 0.3) { blobs.push({ px, sw, Z }); // cars and map labels are small and not long; crosswalk stripes are long
        if (share < 0.012 && px.length > 12) { const b = roofBox(px.map(i => [i % sw, (i / sw) | 0]), 0.02), a = dist(b[0], b[1]), c = dist(b[1], b[2]); if (Math.min(a, c) > sw / 60 && Math.max(a, c) < 3 * Math.min(a, c)) clutter.push(q.m); } } } }
    const road = paleRoad(im, g);
    const g0 = g.slice(); // for telling a roof from a whole city block
    // Buildings: solid blocks that fill a rectangle. Two looks: what is left between the grass, and even color grown from seeds.
    const center = b => [mean(b.map(v => v[0])), mean(b.map(v => v[1]))], within = (p, b) => near(p, b, 0), cand = [];
    const block = (px, grow, W = w, z = 1, sure = 1) => { // z: how many photo pixels wide 1 pixel of the search image is
      const size = px.length * z * z; if (size < w * h * 0.006 || size > w * h * 0.13) return; let x0 = w, x1 = 0, y0 = h, y1 = 0, tan = 0; const p = []; for (const i of px) { const x = (i % W) * z, y = ((i / W) | 0) * z, k = y * w + x; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); tan += (im.r[k] - im.b[k]) / (lum[k] + 1); p.push([x, y]); }
      const cut = [x0 < 9, x1 > w - 10, y0 < 9, y1 > h - 10]; if ((cut[0] && cut[1]) || (cut[2] && cut[3]) || tan / px.length > 0.16) return;
      // Turn the box to the longest straight edge that is not the edge of the photo.
      const m1 = new Uint8Array(W * Math.ceil(h / z)); for (const i of px) m1[i] = 1; const loop = contours(m1, W, Math.ceil(h / z)).sort((a, b) => b.length - a.length)[0].map(v => [v[0] * z, v[1] * z]), k = simplify(loop.slice(0, -1), w / 90); let top = null;
      for (let i = 1; i < k.length; i++) { const a = k[i - 1], b = k[i], out = (q, o) => q < 9 || q > o - 10; if ((out(a[0], w) && out(b[0], w)) || (out(a[1], h) && out(b[1], h))) continue; if (!top || dist(a, b) > dist(...top)) top = [a, b]; } if (!top) return;
      const T = Math.atan2(top[1][1] - top[0][1], top[1][0] - top[0][0]), b = roofBox(p, 0.012, cut.some(Boolean) ? T : undefined), s1 = dist(b[0], b[1]), s2 = dist(b[1], b[2]), at = (u, v) => [b[0][0] + (b[1][0] - b[0][0]) * u + (b[3][0] - b[0][0]) * v, b[0][1] + (b[1][1] - b[0][1]) * u + (b[3][1] - b[0][1]) * v], ok = q => q[0] >= 0 && q[1] >= 0 && q[0] < w && q[1] < h;
      let seen = 0; for (let u = 0.025; u < 1; u += 0.05) for (let v = 0.025; v < 1; v += 0.05) if (ok(at(u, v))) seen++; const fill = size / (s1 * s2 * seen / 400); if (fill < 0.74 || Math.min(s1, s2) < w / 14 || Math.max(s1, s2) > 4 * Math.min(s1, s2)) return;
      // Two sides must show. A street that cuts a corner of the photo shows only one.
      const shows = [0, 1, 2, 3].map(k => { const a = b[k], c = b[(k + 1) % 4]; let v = 0; for (let t = 0.02; t < 1; t += 0.04) { const q = lineAt(a, [c[0] - a[0], c[1] - a[1]], t); if (q[0] > 9 && q[1] > 9 && q[0] < w - 10 && q[1] < h - 10) v++; } return v / 25 * dist(a, c); }); if (cut.some(Boolean) && Math.min(Math.max(shows[0], shows[2]), Math.max(shows[1], shows[3])) < w * 0.09) return;
      // A roof is edged by its shadow or by grass. A patch of road is edged by more road.
      if (o.shapes) { const at = [], P = Math.max(1, px.length >> 11); let n = 0; for (let j = 0; j < px.length; j += P) { const i = Math.min(h - 1, Math.round(((i => (i / W) | 0)(px[j])) * z)) * w + Math.round((px[j] % W) * z); at.push(lum[i]); n += g0[i]; } const top = [...at].sort((a, b) => b - a)[at.length >> 3]; if (n > at.length * 0.07 || at.filter(q => q < top * 0.45).length > at.length * 0.2) return; } // grass inside, or part of it is shadow
      let L = 0; for (const i of px) L += lum[((i / W) | 0) * z * w + (i % W) * z]; L /= px.length; if (road && L < im.pale[1] * 0.45) return; let all = 0, edged = 0; // that dark is a shadow
      for (let t = 0; t <= 1; t += 0.04) for (const [u, v, du, dv] of [[t, 0, 0, -1], [t, 1, 0, 1], [0, t, -1, 0], [1, t, 1, 0]]) { let n = 0, hit = 0, pale = 0; for (const d of [w / 90, w / 55, w / 38]) { const q = at(u + du * d / s1, v + dv * d / s2); if (!ok(q)) continue; n++; const i = (q[1] | 0) * w + (q[0] | 0); if (g[i] || lum[i] < L * 0.66) hit = 1; if (road && !road[i]) pale = 1; } if (pale) hit = 1;  if (n) { all++; edged += hit; } }
      if (edged < all * 0.42) return;
      const m = center(b), box = b.map(v => { const d = dist(v, m), k = (d + grow * 1.4) / d; return [m[0] + (v[0] - m[0]) * k, m[1] + (v[1] - m[1]) * k]; });
      // A building that is cut off by the photo runs on past its edge.
      [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach((n, i) => { if (!cut[i]) return; let e = 0, best = -2, d; for (let k = 0; k < 4; k++) { const c = [(box[k][0] + box[(k + 1) % 4][0]) / 2 - m[0], (box[k][1] + box[(k + 1) % 4][1]) / 2 - m[1]], l = Math.hypot(...c), v = (c[0] * n[0] + c[1] * n[1]) / l; if (v > best) { best = v; e = k; d = [c[0] / l, c[1] / l]; } } for (const k of [e, (e + 1) % 4]) box[k] = lineAt(box[k], d, w / 12); });
      cand.push({ score: fill * Math.sqrt(size) * (0.5 + edged / all) * sure, m, b: box });
    };
    // In a photo of pale roads the shadows are far darker than any roof, so cut them off.
    for (const q of blobs) { let px = q.px; if (road) { const sun = px.filter(i => lum[Math.min(h - 1, Math.round(((i / q.sw) | 0) * q.Z)) * w + Math.round((i % q.sw) * q.Z)] > im.pale[1] * 0.45); if (sun.length < px.length * 0.88) { const m = new Uint8Array(q.sw * o.shapes.sh); for (const i of sun) m[i] = 1; const big = components(smoothMask(m, q.sw, o.shapes.sh, 2), q.sw, o.shapes.sh, true).sort((a, b) => b.size - a.size)[0]; if (!big || big.size < px.length * 0.25) continue; px = [...big.px]; } } block(px, 0, q.sw, q.Z, 1.6); }
    const inv = Uint8Array.from(g, v => 1 - v); for (const c of components(smoothMask(inv, w, h, Math.round(w / 32), 0.7), w, h, true)) block(c.px, w / 60);
    const z = 4, sw = Math.floor(w / z), sh = Math.floor(h / z), n = sw * sh, soft = [im.r, im.g, im.b].map(c => { const f = blur(c, w, h, 2), o = new Float32Array(n); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) o[y * sw + x] = f[y * z * w + x * z]; return o; }), wall = new Uint8Array(n);
    for (let y = 1; y < sh - 1; y++) for (let x = 1; x < sw - 1; x++) { const i = y * sw + x; if (Math.hypot(soft[0][i + 1] - soft[0][i - 1], soft[0][i + sw] - soft[0][i - sw]) > 15) wall[i] = 1; }
    for (let i = 0; i < n; i++) { const k = ((i / sw) | 0) * z * w + (i % sw) * z; if (g[k] || im.skip[k] > 0.01) wall[i] = 1; }
    for (const tol of [11, 17, 26, 36]) { const tried = new Uint8Array(n); for (let sy = 3; sy < sh; sy += 8) for (let sx = 3; sx < sw; sx += 8) {
      const s = sy * sw + sx; if (wall[s] || tried[s] || false) continue; const C = soft.map(c => c[s]), m = new Uint8Array(n), q = [s]; m[s] = 1;
      for (let k = 0; k < q.length && q.length < n * 0.15; k++) { const i = q[k], x = i % sw; for (const t of [x > 0 ? i - 1 : -1, x < sw - 1 ? i + 1 : -1, i - sw, i + sw]) if (t >= 0 && t < n && !m[t] && !wall[t] && Math.max(Math.abs(soft[0][t] - C[0]), Math.abs(soft[1][t] - C[1]), Math.abs(soft[2][t] - C[2])) < tol) { m[t] = 1; q.push(t); } }
      for (const t of q) tried[t] = 1; if (q.length >= n * 0.15 || q.length < n * 0.006) continue; const big = components(smoothMask(m, sw, sh, 2, 0.55), sw, sh, true).sort((a, b) => b.size - a.size)[0]; if (big) block(big.px, w / 130, sw, z);
    } }
    const paint = stripes(im, o.paint ?? 0.5), isLane = b => paint.filter(s => s.s > 14 && s.l > w / 16 && s.p.every(p => near(p, b, w / 40))).length > 2; // painted on 3 sides or more: a lane, not a roof
    cand.sort((a, b) => b.score - a.score); for (const c of cand) if (!isLane(c.b) && !roof.some(b => within(c.m, b) || within(center(b), c.b) || c.b.some(p => within(p, b)) && c.b.filter(p => within(p, b)).length > 1)) roof.push(c.b);
    function near(p, b, r) { const m = [mean(b.map(v => v[0])), mean(b.map(v => v[1]))]; let s = 0; return b.every((a, i) => { const c = b[(i + 1) % 4], l = dist(a, c), d = ((c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0])) / l, q = Math.sign((c[0] - a[0]) * (m[1] - a[1]) - (c[1] - a[1]) * (m[0] - a[0])); return d * q > -r; }); };
    if (road) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!road[y * w + x] && roof.some(b => near([x, y], b, w / 90))) road[y * w + x] = 1;
    let G = smoothMask(road || g, w, h, Math.round(w / 110)); if (!o.drives) { G = fillGaps(G, w, h, w / 38); G = not(fillGaps(not(G), w, h, w / 70)); } const min = w * h * 0.005;
    for (const c of components(G, w, h, true)) { let s = 0; for (const i of c.px) s += lum[i]; if (c.size < min || (c.size < w * h * 0.03 && !road && !c.edge && s / c.size < 84)) for (const i of c.px) G[i] = 0; } // small dark round blobs are trees
    for (const c of components(G, w, h, false)) if (c.size < min) for (const i of c.px) G[i] = 1;
    for (const loop of contours(G, w, h)) {
      const bad = p => p[0] <= 2 || p[1] <= 2 || p[0] >= w - 2 || p[1] >= h - 2 || im.skip[p[1] * w + p[0]] > 0.01 || (!road && roof.some(b => near(p, b, w / 26))), k = loop.findIndex(bad);
      if (k < 0) { const p = smooth(loop, true, w); /* islands keep their shape */ if (p.length > 2) curb.push({ p, closed: true }); continue; }
      let run = []; const flush = () => { if (run.length > w / 9) { let p = smooth(run, false, w); if (!o.drives) p = smooth2(simplify(cutInlets(p, false, w), w / 48), w); if ([0, 1].some(k => p.every(q => q[k] < w / 50) || p.every(q => q[k] > (k ? h : w) - w / 50))) { run = []; return; } /* only the photo's own edge */ const cutOff = [run[0], run[run.length - 1]].some(q => roof.some(b => near(q, b, w / 20))); if (dist(p[0], p[p.length - 1]) > w / 16 && !(cutOff && run.length < w * 0.62 && ![run[0], run[run.length - 1]].some(q => q[0] < 5 || q[1] < 5 || q[0] > w - 6 || q[1] > h - 6))) curb.push({ p, closed: false }); } run = []; };
      for (const p of [...loop.slice(k), ...loop.slice(0, k + 1)]) bad(p) ? flush() : run.push(p); flush();
    }
    const offRoof = s => !roof.some(b => s.p.every(p => near(p, b, w / 40))), offGrass = r => { let n = 0, k = 0; for (let i = 0; i <= 20; i++) for (let j = -4; j <= 4; j++) { const x = Math.round(r.p[0][0] + (r.p[1][0] - r.p[0][0]) * i / 20 + r.v[0] * j / 4), y = Math.round(r.p[0][1] + (r.p[1][1] - r.p[0][1]) * i / 20 + r.v[1] * j / 4); if (x < 0 || y < 0 || x >= w || y >= h) continue; n++; k += g[y * w + x]; } return k < n * 0.25; };
    const all = paint.filter(offRoof), park = rows(im, all).filter(offGrass);
    // Faint paint: a second look with the contrast evened out may add whole rows, but only where the first look found none.
    const seen = park.filter(t => t.hits > 3);
    for (const r of rows(im, stripes(im, o.paint ?? 0.5, 0.35).filter(offRoof)).filter(offGrass)) {
      // Stalls do not cross grass: keep the longest stretch that is clear of it.
      const at = i => [0, 1].map(k => r.p[0][k] + (r.p[1][k] - r.p[0][k]) * i / r.n); let run = null, top = null; for (let i = 0; i <= r.n; i++) { const q = at(i); let n = 0; for (let j = -5; j <= 5; j++) { const x = Math.round(q[0] + r.v[0] * j / 5), y = Math.round(q[1] + r.v[1] * j / 5); if (x >= 0 && y >= 0 && x < w && y < h) n += g[y * w + x]; } if (n > 3) run = null; else { run = run ? [run[0], i] : [i, i]; if (!top || run[1] - run[0] > top[1] - top[0]) top = run; } }
      if (!top || top[1] - top[0] < 3) continue; r.whole = { ...r }; if (top[1] - top[0] < r.n) { r.p = top.map(at); r.n = top[1] - top[0]; }
      if (r.hits < 5 || dist(...r.p) < w / 5 || Math.hypot(...r.v) < w / 30) continue; let n = 0; for (let i = 0; i <= 10; i++) for (const j of [-0.8, 0, 0.8]) { const q = [0, 1].map(k => r.p[0][k] + (r.p[1][k] - r.p[0][k]) * i / 10 + r.v[k] * j); if (seen.some(t => covers(t, { p: [q, q] }, 1.15))) n++; }
      if (r.whole) seen.push(r.whole); if (n < 4) park.push({ ...r, used: [] });
    }
    const few = new Set(park.filter(r => r.hits < 4).flatMap(r => r.used)), used = new Set(park.filter(r => r.hits > 3).flatMap(r => r.used)), touch = (a, b) => a.p.some(p => { const [q, r] = b.p, l = b.l, t = ((p[0] - q[0]) * (r[0] - q[0]) + (p[1] - q[1]) * (r[1] - q[1])) / l, d = Math.abs((p[0] - q[0]) * (r[1] - q[1]) - (p[1] - q[1]) * (r[0] - q[0])) / l; return t > -w / 45 && t < l + w / 45 && d < w / 45; });
    const inRow = s => park.some(r => r.hits > 3 && covers(r, s, 1.1));
    const segDist = (p, a, b) => { const l = dist(a, b) || 1, t = Math.max(0, Math.min(l, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l)); return dist(p, lineAt(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l], t)); };
    // A bright strip beside a curb is the curb itself.
    const beside = s => { const m = lineAt(s.p[0], [s.p[1][0] - s.p[0][0], s.p[1][1] - s.p[0][1]], 0.5); return curb.some(c => c.p.some((a, i) => { const b = c.p[i + 1] || (c.closed && c.p[0]); return b && turn(angle([a, b]), angle(s.p)) < 14 && segDist(m, a, b) < w / 28; })); };
    const lane = dashes(all.filter(s => !used.has(s) && !inRow(s)), w), dash = lane.map(d => d.p); for (const d of lane) d.used.forEach(s => used.add(s));
    const onRoad = s => { if (!road) return true; let n = 0; for (let t = 0.1; t < 1; t += 0.1) { const q = lineAt(s.p[0], [s.p[1][0] - s.p[0][0], s.p[1][1] - s.p[0][1]], t); n += G[(q[1] | 0) * w + (q[0] | 0)]; } return n < 3; };
    const onThing = s => clutter.some(m => { const { sw, sh } = o.shapes; let n = 0; for (let t = 0.05; t < 1; t += 0.1) { const q = lineAt(s.p[0], [s.p[1][0] - s.p[0][0], s.p[1][1] - s.p[0][1]], t); n += m[Math.min(sh - 1, (q[1] / w * sw) | 0) * sw + ((q[0] / w * sw) | 0)]; } return n > 5; });
    const free = all.filter(s => !onThing(s)).filter(s => !used.has(s) && !inRow(s) && !beside(s) && onRoad(s)), big = free.filter(s => s.l > w / 8 && s.s > 15), line = free.filter(s => few.has(s) || (s.s > 22 - 14 * (o.paint ?? 0.5) && s.l > w / 8) || (s.l > w / 22 && big.some(b => turn(angle(b.p), angle(s.p)) > 60 && (touch(s, b) || touch(b, s)))));
    // Every row gets its line: down the middle of a double row, or along the closed end of a single one.
    const row = park.filter(r => r.hits > 3), side = (r, k) => { let n = 0; for (let i = 0; i <= 12; i++) for (const d of [1.15, 1.4, 1.7]) { const x = Math.round(r.p[0][0] + (r.p[1][0] - r.p[0][0]) * i / 12 + r.v[0] * k * d), y = Math.round(r.p[0][1] + (r.p[1][1] - r.p[0][1]) * i / 12 + r.v[1] * k * d); if (x >= 0 && y >= 0 && x < w && y < h) n += g[y * w + x]; } return n; };
    for (const r of row) { r.both = r.spine || Math.hypot(...r.v) * 2 > 3.1 * dist(...r.p) / r.n; if (r.both) continue; let k = side(r, 1) - side(r, -1); if (!k) { const m = lineAt(r.p[0], [r.p[1][0] - r.p[0][0], r.p[1][1] - r.p[0][1]], 0.5); k = (m[0] - w / 2) * r.v[0] + (m[1] - h / 2) * r.v[1]; } k = Math.sign(k) || 1; r.p = r.p.map(q => [q[0] + r.v[0] * k, q[1] + r.v[1] * k]); r.v = r.v.map(q => -2 * k * q); }
    const tidy = straighten(curb, w); return { curb: tidy, roof, row, line: flush(line.map(s => s.p), tidy, w), dash };
  }
  return { prepare, analyze, region, dist, clahe, roofBox };
})();
(() => {
  // The model files load on first use, from the ai folder beside this file. Without them the simple tracer still works.
  const HERE = document.currentScript && document.currentScript.src; let eyes = null;
  const openEyes = base => eyes ||= (async () => { if (!window.AccidentEyes) await Promise.all(["engine", "see", "outline"].map(f => new Promise((ok, no) => { const s = document.createElement("script"); s.src = new URL(f + ".js", base); s.onload = ok; s.onerror = () => no(Error("Missing " + f + ".js")); document.head.append(s); }))); return AccidentEyes.open(); })().catch(e => { eyes = null; throw e; });
  const NS = "http://www.w3.org/2000/svg", W = 1000, { dist } = Trace;
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), n1 = v => +v.toFixed(1), P = p => n1(p[0]) + " " + n1(p[1]), copy = o => JSON.parse(JSON.stringify(o));
  // key: [button, taps it takes (0 = until Done), hint]
  const TOOLS = {
    select: ["Select", 1, "Tap a line to edit it. Drag to move around the photo."],
    curb: ["Curb", 0, "Tap along the road edge, then Done. Corners are rounded for you."], line: ["Thin line", 0, "Tap each point of a lane line, sidewalk or driveway, then Done."],
    roof: ["Roof", 1, "Tap the middle of a roof to box it. If it misses, use Box."], box: ["Box", 3, "Tap 3 corners of the building, in order."],
    row: ["Parking row", 2, "Tap the first and last stall lines, along the curb or center line."], name: ["Street name", 2, "Tap where the name starts, then where it ends."],
    car: ["Car", 1, "Tap to place it."], truck: ["Truck", 1, "Tap to place it."], moto: ["Motorcycle", 1, "Tap to place it."], ped: ["Pedestrian", 1, "Tap to place it."], impact: ["Impact", 1, "Tap the point of impact."],
    arrow: ["Travel path", 0, "Tap along the path, then Done."], skid: ["Skid marks", 0, "Tap along the marks, then Done."] };
  const isPoint = o => ["car", "truck", "moto", "ped", "impact"].includes(o.t);

  // Straight runs with rounded corners, as in the sample sketches.
  function pathD(p, closed, R) {
    const n = p.length; if (n < 3) return "M" + p.map(P).join("L");
    const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; let d = "";
    for (let i = 0; i < n; i++) {
      if (!closed && (!i || i === n - 1)) { d += (i ? "L" : "M") + P(p[i]); continue; }
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n], c = p[i], la = dist(a, c) || 1, lb = dist(c, b) || 1, q = Math.min(R, 0.42 * Math.min(la, lb)), s = mix(c, a, q / la), e = mix(c, b, q / lb);
      d += (d ? "L" : "M") + P(s) + (R ? "Q" + P(c) + " " + P(e) : "");
    }
    return d + (closed ? "Z" : "");
  }
  const text = (x, y, s, size, more = "") => s ? `<text x="${n1(x)}" y="${n1(y)}" font-size="${n1(size)}" text-anchor="middle" dominant-baseline="central" ${more}>${esc(s)}</text>` : "";
  const mid = p => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
  function draw(o, car, hit) {
    const st = (w, more = "") => `fill="none" stroke="${o.t === "impact" ? "#c8102e" : "#000"}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}`;
    const grab = d => hit ? `<path d="${d}" fill="none" stroke="transparent" stroke-width="26" pointer-events="stroke"/>` : "";
    if (o.t === "curb" || o.t === "line" || o.t === "box") { const d = pathD(o.p, o.closed, o.round || 0); return grab(d) + `<path d="${d}" ${st(o.t === "curb" ? 3.6 : o.t === "box" ? 3 : 2.4, o.dash ? 'stroke-dasharray="26 30"' : "")}/>` + (o.t === "box" ? text(...mid(o.p), o.label, 22) : ""); }
    if (o.t === "row") {
      const [a, b] = o.p, n = o.n, v = o.v; let d = "", m = o.open ? "" : `M${P(a)}L${P(b)}`;
      for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; d += `M${P(o.both ? [x - v[0], y - v[1]] : [x, y])}L${P([x + v[0], y + v[1]])}`; }
      return grab(m + d) + `<path d="${m + d}" ${st(2.4)}/>`;
    }
    if (o.t === "name") { const [a, b] = o.p, c = mid(o.p); return `<g transform="translate(${P(c)}) rotate(${n1(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI)})">${text(0, 0, o.label || "Street", o.size || 26, hit ? 'pointer-events="bounding-box"' : "")}</g>`; }
    if (o.t === "arrow") { const p = o.p, a = p[p.length - 2], b = p[p.length - 1], g = Math.atan2(b[1] - a[1], b[0] - a[0]), q = (r, t) => P([b[0] + Math.cos(g + t) * r, b[1] + Math.sin(g + t) * r]), d = pathD(p, false, 40); return grab(d) + `<path d="${d}" ${st(3, 'stroke-dasharray="14 9"')}/><path d="M${P(b)}L${q(24, 2.7)}L${q(24, -2.7)}Z"/>`; }
    if (o.t === "skid") { const s = car * 0.16, off = k => o.p.map((q, i) => { const a = o.p[Math.max(0, i - 1)], b = o.p[Math.min(o.p.length - 1, i + 1)], l = dist(a, b) || 1; return [q[0] - (b[1] - a[1]) / l * k, q[1] + (b[0] - a[0]) / l * k]; }); return grab(pathD(o.p, false, 40)) + [s, -s].map(k => `<path d="${pathD(off(k), false, 40)}" ${st(4, 'stroke-linecap="butt" stroke-dasharray="10 4"')}/>`).join(""); }
    const S = 'fill="#fff" stroke="#000" stroke-width=".22"', up = s => `<g transform="rotate(${-(o.r || 0)})">${s}</g>`; let s = ""; // drawn in metres; a car is 4.8 long
    if (o.t === "car") s = `<path d="M-2.4 -.7Q-2.4 -.95 -2.1 -.95H1.7Q2.4 -.9 2.4 0Q2.4 .9 1.7 .95H-2.1Q-2.4 .95 -2.4 .7Z" ${S}/><path d="M.95 -.8L.45 -.65V.65L.95 .8M-1.7 -.75L-1.3 -.6V.6L-1.7 .75" fill="none" stroke="#000" stroke-width=".16"/>` + `<g transform="translate(-.4 0)">${up(text(0, 0, o.label, 1.3, 'font-weight="700"'))}</g>`;
    if (o.t === "truck") s = `<rect x="-6" y="-1.3" width="9" height="2.6" ${S}/><path d="M3.3 -1.2H5.2Q6 -1.1 6 0Q6 1.1 5.2 1.2H3.3Z" ${S}/><g transform="translate(-1.5 0)">${up(text(0, 0, o.label, 1.7, 'font-weight="700"'))}</g>`;
    if (o.t === "moto") s = `<circle r="1.5" fill="transparent"/><path d="M-1.1 0H1.1M.6 -.45V.45" stroke="#000" stroke-width=".35" stroke-linecap="round"/><circle r=".32" ${S}/>` + up(text(0, 1.8, o.label, 1.5));
    if (o.t === "ped") s = up(`<circle r="1.5" fill="transparent"/><circle cy="-.9" r=".4" ${S}/><path d="M0 -.5V.5M-.6 -.1H.6M0 .5L-.5 1.4M0 .5L.5 1.4" fill="none" stroke="#000" stroke-width=".22"/>` + text(0, 2.4, o.label, 1.5));
    if (o.t === "impact") s = `<circle r="1.5" fill="transparent"/><path d="M-1 -1L1 1M1 -1L-1 1" ${st(0.45)}/>` + up(text(0, 2.1, o.label, 1.5));
    return `<g transform="translate(${P(o.p[0])}) rotate(${n1(o.r || 0)}) scale(${n1(car / 4.8 * 10) / 10})">${s}</g>`;
  }

  const CSS = `:host{display:block;height:700px;font:15px/1.3 system-ui,sans-serif;color:#14202b}*{box-sizing:border-box}[hidden]{display:none!important}
.app{display:flex;flex-direction:column;height:100%;background:#eef1f4;overflow:hidden}.bar{display:flex;gap:6px;padding:8px;align-items:center;overflow-x:auto;flex:none}.bar>*{flex:none}
button,.file,input[type=text]{font:inherit;min-height:42px;padding:0 13px;border:1px solid #a9b4be;border-radius:7px;background:#fff;color:inherit;display:inline-flex;align-items:center;white-space:nowrap;cursor:pointer}input[type=text]{width:150px;font-size:16px;cursor:text}
button:hover,.file:hover{border-color:#14202b}button:focus-visible,input:focus-visible,.file:focus-within{outline:3px solid #2b7de0;outline-offset:1px}button.on,.go{background:#14202b;color:#fff;border-color:#14202b}button:disabled{opacity:.4;cursor:default}.file input{position:absolute;opacity:0;width:1px;height:1px}
.stage{position:relative;flex:1;min-height:0;background:#cdd4da}svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none;user-select:none;-webkit-user-select:none}.empty{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;text-align:center;padding:24px;background:#eef1f4}
.check .items [stroke="#000"]{stroke:#ff1a1a}.check .items text{fill:#ff1a1a}.check .photo{opacity:1!important}
label{display:inline-flex;gap:7px;align-items:center}input[type=range]{width:110px}.status{padding:4px 10px 8px;min-height:32px;flex:none}.status.err{color:#a3121f;font-weight:600}`;

  function mount(host, opt = {}) {
    const root = host.shadowRoot || host.attachShadow({ mode: "open" }), file = t => `<label class="file go">${t}<input type="file" accept="image/*"></label>`;
    root.innerHTML = `<style>${CSS}</style><div class="app"><div class="bar"><span class="again" hidden>${file("New photo")}</span><button data-a="auto">Auto trace</button><button data-a="clear">Clear</button><button data-a="undo">Undo</button><label>Photo <input type="range" name="fade" min="0" max="1" step=".05" value=".6"></label><button data-a="clear-view">Contrast grid</button><button data-a="check">Check in red</button><button data-a="png">Save PNG</button><button data-a="svg">Save SVG</button></div>
<div class="bar tools" role="toolbar" aria-label="Drawing tools">${Object.entries(TOOLS).map(([k, t]) => `<button data-t="${k}">${t[0]}</button>`).join("")}</div>
<div class="stage"><svg xmlns="${NS}" font-family="Georgia, 'Times New Roman', serif"><rect class="paper" fill="#fff"/><image class="photo" width="${W}"/><g class="grid" pointer-events="none"></g><g class="items"></g><g class="over"></g></svg><div class="empty"><strong>Start with an overhead photo of the scene</strong><span>It stays on this device.</span>${file("Choose photo")}<button data-a="blank">Draw without a photo</button></div></div>
<div class="bar tune" hidden><label>Grass edges <input type="range" name="grass" min="0" max="1" step=".05" value=".5"></label><label>Painted lines <input type="range" name="paint" min="0" max="1" step=".05" value=".5"></label><label><input type="checkbox" name="drives"> Show driveways</label></div>
<div class="bar pend" hidden><button class="go" data-a="done">Done</button><button data-a="close">Close shape</button><button data-a="back">Remove last point</button></div>
<div class="bar props" hidden><button data-a="del">Delete</button><label data-for="label">Label <input type="text" name="label"></label><label data-for="n">Stalls <input type="range" name="n" min="1" max="40"></label><button data-a="both">Both sides</button><button data-a="spine">Center line</button><button data-a="flip">Flip side</button><label data-for="round">Corner <input type="range" name="round" min="0" max="200"></label><button data-a="kind">Make thin</button><button data-a="dash">Dashed</button><label data-for="size">Size <input type="range" name="size" min="14" max="60"></label><label data-for="r">Turn <input type="range" name="r" min="-180" max="180"></label><label data-for="car">Vehicle size <input type="range" name="car" min="25" max="220"></label><button data-a="dup">Duplicate</button></div>
<div class="status" role="status"></div></div>`;
    const $ = q => root.querySelector(q), svg = $("svg"), blank = () => ({ h: 1200, car: 85, items: [] });
    let seen = null, shot = 0;
    let data = blank(), im = null, view = { x: 0, y: 0, w: W, h: 1200 }, tool = "select", sel = -1, pend = [], undo = [], busy = false;
    const say = (s, err) => { $(".status").textContent = s; $(".status").classList.toggle("err", !!err); };
    const push = (snap = JSON.stringify(data)) => { undo.push(snap); if (undo.length > 80) undo.shift(); };
    const box = () => svg.getBoundingClientRect(), pt = e => { const b = box(); return [view.x + (e.clientX - b.left) / b.width * view.w, view.y + (e.clientY - b.top) / b.height * view.h]; };
    const setView = () => { const b = box(); if (!b.width) return; view.h = view.w * b.height / b.width; svg.setAttribute("viewBox", [view.x, view.y, view.w, view.h].map(n1).join(" ")); over(); };
    const fit = () => { const b = box(); if (!b.width) return; const w = Math.max(W, data.h * b.width / b.height) * 1.02; view = { x: (W - w) / 2, w, h: w * b.height / b.width }; view.y = (data.h - view.h) / 2; setView(); };
    const zoom = (k, c) => { const w = Math.min(4000, Math.max(80, view.w * k)); k = w / view.w; view = { x: c[0] - (c[0] - view.x) * k, y: c[1] - (c[1] - view.y) * k, w, h: view.h * k }; setView(); };
    const handles = o => isPoint(o) ? [] : o.t === "row" ? [...o.p, [o.p[0][0] + o.v[0], o.p[0][1] + o.v[1]]] : o.p;
    function over() {
      const k = view.w / (box().width || 800), o = data.items[sel]; let s = "";
      if (o) { const b = $(`.items [data-i="${sel}"]`).getBBox(); s = isPoint(o) ? `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="none" stroke="#2b7de0" stroke-width="${2 * k}" pointer-events="none"/>` : handles(o).map((p, i) => `<circle data-h="${i}" cx="${p[0]}" cy="${p[1]}" r="${10 * k}" fill="#2b7de0" fill-opacity=".7" stroke="#fff" stroke-width="${1.5 * k}"/>`).join(""); }
      if (pend.length) s += `<path d="M${pend.map(P).join("L")}" fill="none" stroke="#e0342b" stroke-width="${2.5 * k}"/>` + pend.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="${5 * k}" fill="#e0342b"/>`).join("");
      $(".over").innerHTML = s;
    }
    function render() {
      $(".items").innerHTML = data.items.map((o, i) => `<g data-i="${i}">${draw(o, data.car, true)}</g>`).join("");
      const o = data.items[sel], f = n => root.querySelector(`.props [name=${n}]`), show = { label: o && (o.t === "name" || o.t === "box" || isPoint(o)), n: o && o.t === "row", round: o && (o.t === "curb" || o.t === "line"), size: o && o.t === "name", r: o && isPoint(o), car: o && isPoint(o) };
      $(".props").hidden = !o; $(".pend").hidden = !pend.length || TOOLS[tool][1] !== 0; $("[data-a=undo]").disabled = !undo.length && !pend.length; $("[data-a=auto]").disabled = !im || busy; $("[data-a=close]").hidden = !["curb", "line"].includes(tool);
      for (const k in show) root.querySelector(`[data-for=${k}]`).hidden = !show[k];
      $("[data-a=both]").hidden = $("[data-a=spine]").hidden = $("[data-a=flip]").hidden = !show.n; $("[data-a=kind]").hidden = $("[data-a=dash]").hidden = !show.round;
      if (o) { if (root.activeElement !== f("label")) f("label").value = o.label || ""; f("n").value = o.n || 1; f("round").value = o.round || 0; f("size").value = o.size || 26; f("r").value = o.r || 0; f("car").value = data.car; $("[data-a=both]").textContent = o.both ? "One side" : "Both sides"; $("[data-a=kind]").textContent = o.t === "curb" ? "Make thin" : "Make curb"; $("[data-a=dash]").textContent = o.dash ? "Solid" : "Dashed"; }
      over();
    }
    const paper = () => { for (const [k, v] of Object.entries({ width: W, height: data.h })) $(".paper").setAttribute(k, v); $(".photo").setAttribute("height", data.h); };
    const setTool = (t, keep) => { tool = t; pend = []; if (!keep) sel = -1; root.querySelectorAll("[data-t]").forEach(b => { b.classList.toggle("on", b.dataset.t === t); b.setAttribute("aria-pressed", b.dataset.t === t); }); if (t !== "select") $(".tune").hidden = true; say(TOOLS[t][2]); render(); };

    // The photo is read here, in the browser. It is never uploaded, saved or exported.
    async function openPhoto(src) {
      const url = typeof src === "string" ? src : URL.createObjectURL(src), i = new Image(); i.src = url;
      try { await i.decode(); } catch { say("That file could not be opened as a photo.", true); throw Error("Not an image"); }
      const h = Math.round(W * i.naturalHeight / i.naturalWidth), c = document.createElement("canvas"), draw = w => { c.width = w; c.height = Math.round(h * w / W); const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, c.width, c.height); return x; };
      draw(Math.min(2000, i.naturalWidth)); const shown = c.toDataURL("image/jpeg", 0.88), x = draw(800); im = Trace.prepare(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (typeof src !== "string") URL.revokeObjectURL(url);
      data = { ...blank(), h, px: [i.naturalWidth, i.naturalHeight] }; seen = null; shot++; shots = { plain: shown }; undo = []; look(false); $(".empty").hidden = true; $(".again").hidden = false; paper(); fit(); setTool("select"); await autoTrace(); draw(Math.min(1600, i.naturalWidth)); return lookCloser(c);
    }
    // The photo with its contrast evened out, under a grid marked in the photo's own pixels. For measuring by eye.
    let shots = {}, clear = false;
    async function look(on) {
      clear = on; if (on && !shots.clear) { const i = new Image(); i.src = shots.plain; await i.decode(); const c = document.createElement("canvas"), w = c.width = i.width, h = c.height = i.height, x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, w, h), a = d.data, v = new Float32Array(w * h); for (let k = 0; k < v.length; k++) v[k] = (a[k * 4] + a[k * 4 + 1] + a[k * 4 + 2]) / 3; const o = Trace.clahe(v, w, h, 8, 3); for (let k = 0; k < v.length; k++) for (let q = 0; q < 3; q++) a[k * 4 + q] += o[k] - v[k]; x.putImageData(d, 0, 0); shots.clear = c.toDataURL("image/jpeg", 0.88); }
      if (shots.plain) $(".photo").setAttribute("href", clear ? shots.clear : shots.plain); $("[data-a=clear-view]").classList.toggle("on", clear); let g = ""; if (clear && data.px) { const k = W / data.px[0]; for (const [n, horiz] of [[data.px[0], 0], [data.px[1], 1]]) for (let v = 50; v < n; v += 50) { const q = n1(v * k), big = v % 100 === 0; g += `<path d="${horiz ? `M0 ${q}H${W}` : `M${q} 0V${data.h}`}" stroke="#0ff" stroke-width="${big ? 1.2 : 0.5}"/>`; if (big) g += `<text x="${horiz ? 3 : q + 2}" y="${horiz ? q - 4 : 20}" font-size="21" fill="#0ff" stroke="#000" stroke-width="4" paint-order="stroke">${v}</text>`; } } $(".grid").innerHTML = g;
    }
    // The model looks at the photo, then the trace is drawn again with what it saw. If the drawing was changed meanwhile, it is left alone.
    async function lookCloser(photo) {
      const mine = shot, was = JSON.stringify(data.items), base = opt.ai === false ? null : opt.ai || (HERE && new URL("ai/", HERE).href); if (!base) return;
      const note = s => { if (mine === shot && !busy) say(s); };
      try { note("First trace is ready. Looking closer…"); const e = await openEyes(base); if (mine !== shot) return; await e.look(photo); if (mine !== shot) return; const f = await e.shapes(k => note(`First trace is ready. Looking closer… ${Math.round(k * 100)}%`)); if (mine !== shot) return; seen = { e, f }; if (!pend.length && JSON.stringify(data.items) === was) await autoTrace(); else say("A closer look is ready. Your changes were kept. Press Auto trace to use it."); }
      catch (e) { console.warn("Accident Sketch:", e); note("The closer look is not available here, so this is the simple trace."); }
    }
    async function autoTrace() {
      if (!im || busy) return; busy = true; say("Tracing the photo…"); render(); await new Promise(r => setTimeout(r, 30));
      const k = W / im.w, up = p => p.map(q => [q[0] * k, q[1] * k]); let f;
      try { f = Trace.analyze(im, { grass: +$("[name=grass]").value, paint: +$("[name=paint]").value, drives: $("[name=drives]").checked, shapes: seen && seen.f }); } finally { busy = false; }
      push(); const found = [...f.curb.map(c => ({ t: "curb", p: c.closed ? up(c.p) : toEdge(up(c.p)), closed: c.closed, round: 70, auto: 1 })), ...f.line.map(p => ({ t: "line", p: toEdge(up(p)), auto: 1 })), ...f.dash.map(p => ({ t: "line", p: toEdge(up(p)), dash: true, auto: 1 })), ...f.row.map(r => ({ t: "row", p: up(r.p), v: r.v.map(q => q * k), n: r.n, both: r.both, auto: 1 })), ...f.roof.map(p => ({ t: "box", p: up(p), closed: true, auto: 1 }))];
      data.items = [...found, ...data.items.filter(o => !o.auto)]; sel = -1; $(".tune").hidden = false; render();
      say(found.length ? `Traced ${f.roof.length} buildings, ${f.row.length} parking rows, ${f.curb.length} curbs and ${f.line.length + f.dash.length} lines. Tap anything wrong to fix or delete it.` : "Nothing clear enough to trace. Draw it with the tools above.");
    }
    // Lines that stop just short of the photo's edge run on to it.
    function toEdge(p) {
      for (const [i, j] of [[0, 1], [p.length - 1, p.length - 2]]) { const [x, y] = p[i], dx = x - p[j][0], dy = y - p[j][1], k = Math.min(...[[-x, dx], [W - x, dx], [-y, dy], [data.h - y, dy]].map(([g, d]) => g / d).filter(v => v >= 0)); if (Math.hypot(dx, dy) * k < 42) p[i] = [x + dx * k, y + dy * k]; }
      return p;
    }
    // A boxed building replaces the rough outline that auto trace left around it.
    function tidy(b) {
      const c = mid(b), big = b.map(p => { const d = dist(p, c) || 1, k = (d + 32) / d; return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]; });
      const inside = q => { let s = 0; return big.every((a, i) => { const e = big[(i + 1) % 4], v = Math.sign((e[0] - a[0]) * (q[1] - a[1]) - (e[1] - a[1]) * (q[0] - a[0])); s = s || v; return v === s || !v; }); };
      data.items = data.items.filter(o => { if (!o.auto) return true; let n = 0, m = 0; const p = o.closed ? [...o.p, o.p[0]] : o.p; for (let i = 1; i < p.length; i++) { const l = Math.ceil(dist(p[i - 1], p[i]) / 8); for (let j = 0; j < l; j++) { n++; if (inside([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * j / l, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * j / l])) m++; } } return m < n * 0.65; });
    }
    function finish(closed) {
      const t = tool, p = pend, o = { t, p }; if (p.length < 2) return say("Tap at least 2 points.", true);
      if ((t === "curb" || t === "line") && !closed) toEdge(p);
      if (t === "curb") Object.assign(o, { round: 60, closed: closed && p.length > 2 }); if (t === "line") Object.assign(o, { round: 0, closed: closed && p.length > 2 });
      if (t === "box") { const [a, b, c] = p, l = dist(a, b) || 1, u = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], d = (c[0] - b[0]) * u[0] + (c[1] - b[1]) * u[1]; Object.assign(o, { p: [a, b, [b[0] + u[0] * d, b[1] + u[1] * d], [a[0] + u[0] * d, a[1] + u[1] * d]], closed: true }); }
      if (t === "row") { const l = dist(...p) || 1, d = data.car * 1.1; Object.assign(o, { v: [-(p[1][1] - p[0][1]) / l * d, (p[1][0] - p[0][0]) / l * d], n: Math.max(1, Math.round(l / (data.car * 0.56))) }); }
      if (t === "name") Object.assign(o, { label: "", size: 26 });
      push(); if (t === "box") tidy(o.p); data.items.push(o); sel = data.items.length - 1; setTool("select", true);
      say(t === "row" ? "Set the stall count. Drag the blue dots to fit the row and its angle." : "Drag the blue dots to adjust it."); if (t === "name") $("[name=label]").focus();
    }
    // The most box-like shape under a tap.
    async function roofAt(p) {
      const { sw, sh, list } = await seen.e.at([p[0] / W, p[1] / data.h]); let top = null;
      for (const q of list) { const px = []; for (let i = 0; i < q.m.length; i++) if (q.m[i]) px.push([i % sw, (i / sw) | 0]); if (px.length < sw * sh * 0.002 || px.length > sw * sh * 0.3) continue; const b = Trace.roofBox(px, 0.01), fill = px.length / (dist(b[0], b[1]) * dist(b[1], b[2]) || 1), s = Math.min(fill, 1) * q.score; if (fill > 0.6 && (!top || s > top.s)) top = { s, b }; }
      if (!top) return say("No clear roof there. Use Box and tap 3 corners.", true); const b = top.b.map(q => q.map(v => v * W / sw)); push(); tidy(b); data.items.push({ t: "box", p: b, closed: true }); render(); say("Roof boxed. Tap the next one, or Select to adjust.");
    }
    function tap(p, e) {
      if (tool === "select") { const g = e.target.closest(".items [data-i]"); sel = g ? +g.dataset.i : -1; return render(); }
      if (tool === "roof" && seen && p[0] > 0 && p[1] > 0 && p[0] < W && p[1] < data.h) return void roofAt(p).catch(() => say("That roof could not be read. Use Box and tap 3 corners.", true));
      if (tool === "roof") {
        const k = im && im.w / W, r = im && p[0] > 0 && p[1] > 0 && p[0] < W && p[1] < data.h ? Trace.region(im, p[0] * k, p[1] * k) : null; if (!r || r.share < 0.002 || r.share > 0.3) return say("No clear roof there. Use Box and tap 3 corners.", true);
        push(); tidy(r.box.map(q => [q[0] / k, q[1] / k])); data.items.push({ t: "box", p: r.box.map(q => [q[0] / k, q[1] / k]), closed: true }); say("Roof boxed. Tap the next one, or Select to adjust."); return render();
      }
      pend.push(p); if (TOOLS[tool][1] === pend.length) { if (!isPoint({ t: tool })) return finish(); const cars = ["car", "truck", "moto"]; push(); data.items.push({ t: tool, p: pend, r: 0, label: cars.includes(tool) ? String(1 + data.items.filter(o => cars.includes(o.t)).length) : "" }); sel = data.items.length - 1; setTool("select", true); return say("Drag it into place. Use Turn to rotate it."); }
      render();
    }

    // Taps act, drags move the page, and only a selected item can be dragged.
    const fingers = new Map(); let act = null;
    svg.addEventListener("pointerdown", e => {
      if (e.button) return; e.preventDefault(); svg.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e);
      if (fingers.size > 1) { if (act && act.snap && act.moved) data = JSON.parse(act.snap), render(); const [a, b] = [...fingers.values()]; act = { pinch: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }; return; }
      const h = e.target.closest("[data-h]"), g = e.target.closest(".items [data-i]"), o = data.items[sel]; act = { e, from: pt(e), x: e.clientX, y: e.clientY, v: { ...view } };
      if (tool === "select" && o && (h || (g && +g.dataset.i === sel))) Object.assign(act, { h: h ? +h.dataset.h : -1, o0: copy(o), snap: JSON.stringify(data) });
    });
    svg.addEventListener("pointermove", e => {
      if (!fingers.has(e.pointerId) || !act) return; fingers.set(e.pointerId, e);
      if (act.pinch) { if (fingers.size < 2) return; const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (d > 10) { zoom(act.pinch / d, pt({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 })); act.pinch = d; } return; }
      if (!act.moved && Math.hypot(e.clientX - act.x, e.clientY - act.y) < 7) return; if (!act.moved && act.snap) push(act.snap); act.moved = true;
      if (!act.snap) { const b = box(); view.x = act.v.x - (e.clientX - act.x) / b.width * view.w; view.y = act.v.y - (e.clientY - act.y) / b.height * view.h; return setView(); }
      const p = pt(e), o = data.items[sel], q = act.o0, d = [p[0] - act.from[0], p[1] - act.from[1]], mv = a => [a[0] + d[0], a[1] + d[1]]; delete o.auto;
      if (act.h < 0) o.p = q.p.map(mv); else if (act.h >= q.p.length) o.v = mv(q.v); else o.p = q.p.map((a, i) => i === act.h ? mv(a) : a); render();
    });
    const up = e => { if (!fingers.delete(e.pointerId) || !act) return; if (act.pinch) { if (!fingers.size) act = null; return; } const a = act; act = null; if (!a.moved && e.type === "pointerup") tap(a.from, a.e); };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0015), pt(e)); }, { passive: false });

    const toSVG = () => `<svg xmlns="${NS}" viewBox="0 0 ${W} ${data.h}" width="${data.px ? data.px[0] : W * 1.6}" height="${data.px ? data.px[1] : Math.round(data.h * 1.6)}" font-family="Georgia, 'Times New Roman', serif"><rect width="${W}" height="${data.h}" fill="#fff"/>${data.items.map(o => draw(o, data.car)).join("")}</svg>`;
    const toPNG = () => new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(new Blob([toSVG()], { type: "image/svg+xml" })); i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; c.getContext("2d").drawImage(i, 0, 0); URL.revokeObjectURL(u); c.toBlob(b => b ? ok(b) : no(Error("No image")), "image/png"); }; i.onerror = no; i.src = u; });
    const save = async type => { const blob = type === "png" ? await toPNG() : new Blob([toSVG()], { type: "image/svg+xml" }); if (opt.onSave) { await opt.onSave({ type, blob, data: copy(data) }); return say("Saved."); } const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "accident-sketch." + type; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    const del = () => { if (data.items[sel]) { push(); data.items.splice(sel, 1); sel = -1; render(); } };
    const back = () => { if (pend.length) pend.pop(); else if (undo.length) { data = JSON.parse(undo.pop()); sel = -1; paper(); } render(); };
    let editing = "";
    root.addEventListener("input", e => {
      const k = e.target.name, v = e.target.type === "range" ? +e.target.value : e.target.value, o = data.items[sel]; if (e.target.type === "file") return;
      if (k === "fade") { $(".photo").style.opacity = v; return; } if (k === "grass" || k === "paint" || k === "drives") return;
      if (!o) return; if (editing !== k + sel) { push(); editing = k + sel; } delete o.auto; if (k === "car") data.car = v; else o[k] = v; render();
    });
    root.addEventListener("change", e => { editing = ""; if (["grass", "paint", "drives"].includes(e.target.name)) autoTrace(); if (e.target.type === "file" && e.target.files[0]) { openPhoto(e.target.files[0]).catch(() => {}); e.target.value = ""; } });
    root.addEventListener("keydown", e => { if (e.target.type === "text") { if (e.key === "Enter") e.target.blur(); return; } if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); del(); } if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); back(); } if (e.key === "Escape") setTool("select"); });
    root.addEventListener("click", e => {
      const b = e.target.closest("button"), o = data.items[sel]; if (!b) return; if (b.dataset.t) return setTool(b.dataset.t); const a = b.dataset.a;
      if (a === "undo" || a === "back") back(); if (a === "del") del(); if (a === "clear") { if (data.items.length) push(); data.items = []; pend = []; sel = -1; render(); say("Cleared. Undo brings it back."); } if (a === "done") finish(); if (a === "close") finish(true); if (a === "auto") { setTool("select"); autoTrace(); }
      if (a === "blank") { data = blank(); im = null; shots = {}; $(".photo").removeAttribute("href"); look(false); $(".empty").hidden = true; $(".again").hidden = false; paper(); fit(); setTool("select"); say("Blank page. Pick a tool to start."); }
      if (a === "check") b.classList.toggle("on", svg.classList.toggle("check")); if (a === "clear-view" && im) look(!clear);
      if (a === "png" || a === "svg") save(a).catch(() => say("The sketch could not be saved.", true));
      if (o && ["both", "spine", "flip", "kind", "dash", "dup"].includes(a)) { push(); delete o.auto; if (a === "both") o.both = !o.both; if (a === "spine") o.open = !o.open; if (a === "flip") o.v = o.v.map(v => -v); if (a === "kind") o.t = o.t === "curb" ? "line" : "curb"; if (a === "dash") o.dash = !o.dash; if (a === "dup") { const c = copy(o); c.p = c.p.map(q => [q[0] + 30, q[1] + 30]); data.items.push(c); sel = data.items.length - 1; } render(); }
    });
    $(".photo").style.opacity = 0.6; const ro = new ResizeObserver(fit); ro.observe(svg); paper(); setTool("select"); if (opt.photo) openPhoto(opt.photo).catch(() => {}); if (opt.data) setData(opt.data);
    function setData(d) { shot++; seen = null; data = { ...blank(), ...copy(d) }; undo = []; sel = -1; $(".empty").hidden = true; $(".again").hidden = false; paper(); fit(); render(); }
    return { openPhoto, autoTrace, toSVG, toPNG, getData: () => copy(data), setData, destroy() { shot++; ro.disconnect(); root.innerHTML = ""; } };
  }
  window.AccidentSketch = { mount };
})();
})();
