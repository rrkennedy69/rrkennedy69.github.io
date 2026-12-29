/* Accident Sketch: turns an overhead photo into a line drawing. Runs fully offline: no network, no dependencies.
   const s = AccidentSketch.mount(element, { photo: fileOrUrl, onSave({ type, blob, data }) {} });
   s.openPhoto(fileOrUrl) · s.toSVG() · await s.toPNG() · s.getData() · s.setData(data) · s.destroy()
   Drawing units: the photo is always 1000 wide. */
(() => {
const Trace = (() => {
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  function blur(src, w, h, r) { // box blur, 2 passes
    const out = new Float32Array(src.length), tmp = new Float32Array(src.length);
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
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
  function boxOf(pts) {
    const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = l => { const h = []; for (const p of l) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    const hull = [...half(s), ...half(s.reverse())]; let best = null;
    hull.forEach((p, i) => { const q = hull[(i + 1) % hull.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), k = Math.sin(a), u = hull.map(v => v[0] * c + v[1] * k), t = hull.map(v => v[1] * c - v[0] * k), u0 = Math.min(...u), u1 = Math.max(...u), t0 = Math.min(...t), t1 = Math.max(...t), area = (u1 - u0) * (t1 - t0);
      if (!best || area < best.area) best = { area, pts: [[u0, t0], [u1, t0], [u1, t1], [u0, t1]].map(([x, y]) => [x * c - y * k, x * k + y * c]) }; });
    return best;
  }
  // The best-turned box around most of the points, so stray bits do not stretch it.
  function roofBox(pts, cut = 0.03) {
    let best = null; const st = Math.max(1, Math.floor(pts.length / 3000)), P = pts.filter((_, i) => i % st === 0), at = Math.floor(P.length * cut);
    for (let d = 0; d < 90; d += 1.5) { const a = d * Math.PI / 180, c = Math.cos(a), k = Math.sin(a), u = P.map(p => p[0] * c + p[1] * k).sort((x, y) => x - y), t = P.map(p => p[1] * c - p[0] * k).sort((x, y) => x - y), u0 = u[at], u1 = u[u.length - 1 - at], t0 = t[at], t1 = t[t.length - 1 - at], area = (u1 - u0) * (t1 - t0);
      if (!best || area < best.area) best = { area, pts: [[u0, t0], [u1, t0], [u1, t1], [u0, t1]].map(([x, y]) => [x * c - y * k, x * k + y * c]) }; }
    return best.pts;
  }
  function grassMask(im, sens = 0.5) {
    const { w, h, r, g, b } = im, m = new Uint8Array(w * h), t = 0.085 - 0.07 * sens;
    for (let i = 0; i < m.length; i++) { const s = r[i] + g[i] + b[i] + 1; m[i] = (2 * g[i] - r[i] - b[i]) / s > t && g[i] > r[i] ? 1 : 0; }
    let s = smoothMask(m, w, h, Math.max(2, Math.round(w / 200))); const min = w * h * 0.004;
    for (const c of components(s, w, h, true)) if (c.size < min) for (const p of c.px) s[p] = 0;
    for (const c of components(s, w, h, false)) if (c.size < min) for (const p of c.px) s[p] = 1;
    return s;
  }
  // Curbs: the edges between grass and pavement, open where they leave the photo.
  function curbs(im, sens) {
    const { w, h } = im, m = grassMask(im, sens), out = [], e = w / 75;
    for (const loop of contours(m, w, h)) {
      const rim = p => p[0] <= 2 || p[1] <= 2 || p[0] >= w - 2 || p[1] >= h - 2 || im.skip[p[1] * w + p[0]] > 0.01, k = loop.findIndex(rim);
      if (k < 0) { let far = 0; loop.forEach((p, i) => { if (dist(p, loop[0]) > dist(loop[far], loop[0])) far = i; }); const a = simplify(loop.slice(0, far + 1), e), b = simplify([...loop.slice(far), loop[0]], e); const pts = [...a, ...b.slice(1, -1)], area = pts.reduce((t, p, i) => { const q = pts[(i + 1) % pts.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2, box = boxOf(pts);
        // A solid block of non-grass inside grass is a building: draw its box.
        out.push(area < 0 && -area / box.area > 0.66 && -area < w * h * 0.12 ? { pts: roofBox(loop), closed: true, roof: true } : { pts, closed: true }); continue; }
      let run = []; for (const p of [...loop.slice(k), ...loop.slice(0, k + 1)]) { if (rim(p)) { if (run.length > w / 14) out.push({ pts: simplify([...run, p], e), closed: false }); run = [p]; } else run.push(p); }
    }
    return out;
  }
  // Paint: thin bright strokes, found by a Hough vote.
  function paint(im, sens = 0.5) {
    const { w, h, raw } = im, f = blur(raw, w, h, 1), bg = blur(blur(raw, w, h, Math.round(w / 60)), w, h, Math.round(w / 60)), g = grassMask(im), m = new Uint8Array(w * h), T = 30 - 22 * sens, d = Math.max(4, Math.round(w / 100));
    for (let y = d; y < h - d; y++) for (let x = d; x < w - d; x++) { const i = y * w + x; if (g[i] || im.skip[i] > 0.01 || f[i] - bg[i] < T / 2) continue; const v = f[i]; if ([[d, 0], [0, d], [d * 0.7 | 0, d * 0.7 | 0], [d * 0.7 | 0, -(d * 0.7 | 0)]].some(([a, b]) => v - f[i + a + b * w] > T && v - f[i - a - b * w] > T)) m[i] = 1; }
    const pts = []; for (let i = 0; i < m.length; i++) if (m[i]) pts.push(i);
    const N = 180, R = Math.ceil(Math.hypot(w, h)), acc = new Int32Array(N * (2 * R + 1)), C = [], S = []; for (let t = 0; t < N; t++) { C.push(Math.cos(t * Math.PI / N)); S.push(Math.sin(t * Math.PI / N)); }
    const vote = (i, s) => { const x = i % w, y = (i / w) | 0; for (let t = 0; t < N; t++) acc[t * (2 * R + 1) + Math.round(x * C[t] + y * S[t]) + R] += s; };
    const label = px => { let n = 0; for (const i of px) { let v = 255; for (let a = -3; a <= 3; a++) v = Math.min(v, raw[i + a] ?? 255, raw[i + a * w] ?? 255); if (v < 62) n++; } return n / px.length > 0.3; }; // map text has a black rim
    pts.forEach(i => vote(i, 1)); const out = [], min = w / 13;
    for (let k = 0; k < 160; k++) {
      let b = 0; for (let i = 1; i < acc.length; i++) if (acc[i] > acc[b]) b = i; if (acc[b] < min * 0.8) break;
      const t = (b / (2 * R + 1)) | 0, rho = b - t * (2 * R + 1) - R, near = []; for (const i of pts) if (m[i]) { const x = i % w, y = (i / w) | 0; if (Math.abs(x * C[t] + y * S[t] - rho) <= 3) near.push([-x * S[t] + y * C[t], i]); }
      near.sort((a, b) => a[0] - b[0]); let best = [], run = []; for (const p of near) { if (run.length && p[0] - run[run.length - 1][0] > w / 80) { if (run.length > best.length) best = run; run = []; } run.push(p); } if (run.length > best.length) best = run;
      if (!best.length) { acc[b] = 0; continue; }
      const a = best[0][0], z = best[best.length - 1][0], L = z - a, fill = new Set(best.map(p => Math.round(p[0]))).size / (L + 1);
      if (L >= min && fill > 0.8 && !label(best.map(p => p[1]))) out.push({ pts: [[rho * C[t] - a * S[t], rho * S[t] + a * C[t]], [rho * C[t] - z * S[t], rho * S[t] + z * C[t]]], width: best.length / (L + 1) });
      for (const p of best) { m[p[1]] = 0; vote(p[1], -1); }
    }
    // One stripe can vote twice: keep the longer of 2 lines that lie on each other.
    const len = l => dist(...l.pts); out.sort((a, b) => len(b) - len(a));
    const off = (p, [a, b]) => { const l = dist(a, b), t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l; return t < -5 || t > l + 5 ? 99 : Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l; };
    return out.filter((l, i) => !out.slice(0, i).some(k => l.pts.every(p => off(p, k.pts) < w / 90)));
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
  return { prepare, curbs, paint, region, simplify, boxOf, dist };
})();
(() => {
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
      const a = p[(i + n - 1) % n], b = p[(i + 1) % n], c = p[i], la = dist(a, c) || 1, lb = dist(c, b) || 1, s = mix(c, a, Math.min(0.5, R / la)), e = mix(c, b, Math.min(0.5, R / lb));
      d += (d ? "L" : "M") + P(s) + (R ? "Q" + P(c) + " " + P(e) : "");
    }
    return d + (closed ? "Z" : "");
  }
  const text = (x, y, s, size, more = "") => s ? `<text x="${n1(x)}" y="${n1(y)}" font-size="${n1(size)}" text-anchor="middle" dominant-baseline="central" ${more}>${esc(s)}</text>` : "";
  const mid = p => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
  function draw(o, car, hit) {
    const st = (w, more = "") => `fill="none" stroke="${o.t === "impact" ? "#c8102e" : "#000"}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}`;
    const grab = d => hit ? `<path d="${d}" fill="none" stroke="transparent" stroke-width="26" pointer-events="stroke"/>` : "";
    if (o.t === "curb" || o.t === "line" || o.t === "box") { const d = pathD(o.p, o.closed, o.round || 0); return grab(d) + `<path d="${d}" ${st(o.t === "curb" ? 3.6 : o.t === "box" ? 3 : 2.4)}/>` + (o.t === "box" ? text(...mid(o.p), o.label, 22) : ""); }
    if (o.t === "row") {
      const [a, b] = o.p, n = o.n, v = o.v; let d = "", m = `M${P(a)}L${P(b)}`;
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
label{display:inline-flex;gap:7px;align-items:center}input[type=range]{width:110px}.status{padding:4px 10px 8px;min-height:32px;flex:none}.status.err{color:#a3121f;font-weight:600}`;

  function mount(host, opt = {}) {
    const root = host.shadowRoot || host.attachShadow({ mode: "open" }), file = t => `<label class="file go">${t}<input type="file" accept="image/*"></label>`;
    root.innerHTML = `<style>${CSS}</style><div class="app"><div class="bar"><span class="again" hidden>${file("New photo")}</span><button data-a="auto">Auto trace</button><button data-a="clear">Clear</button><button data-a="undo">Undo</button><label>Photo <input type="range" name="fade" min="0" max="1" step=".05" value=".6"></label><button data-a="png">Save PNG</button><button data-a="svg">Save SVG</button></div>
<div class="bar tools" role="toolbar" aria-label="Drawing tools">${Object.entries(TOOLS).map(([k, t]) => `<button data-t="${k}">${t[0]}</button>`).join("")}</div>
<div class="stage"><svg xmlns="${NS}" font-family="Georgia, 'Times New Roman', serif"><rect class="paper" fill="#fff"/><image class="photo" width="${W}"/><g class="items"></g><g class="over"></g></svg><div class="empty"><strong>Start with an overhead photo of the scene</strong><span>It stays on this device.</span>${file("Choose photo")}<button data-a="blank">Draw without a photo</button></div></div>
<div class="bar tune" hidden><label>Grass edges <input type="range" name="grass" min="0" max="1" step=".05" value=".5"></label><label>Painted lines <input type="range" name="paint" min="0" max="1" step=".05" value=".5"></label></div>
<div class="bar pend" hidden><button class="go" data-a="done">Done</button><button data-a="close">Close shape</button><button data-a="back">Remove last point</button></div>
<div class="bar props" hidden><button data-a="del">Delete</button><label data-for="label">Label <input type="text" name="label"></label><label data-for="n">Stalls <input type="range" name="n" min="1" max="40"></label><button data-a="both">Both sides</button><button data-a="flip">Flip side</button><label data-for="round">Corner <input type="range" name="round" min="0" max="200"></label><button data-a="kind">Make thin</button><label data-for="size">Size <input type="range" name="size" min="14" max="60"></label><label data-for="r">Turn <input type="range" name="r" min="-180" max="180"></label><label data-for="car">Vehicle size <input type="range" name="car" min="25" max="220"></label><button data-a="dup">Duplicate</button></div>
<div class="status" role="status"></div></div>`;
    const $ = q => root.querySelector(q), svg = $("svg"), blank = () => ({ h: 1200, car: 85, items: [] });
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
      $("[data-a=both]").hidden = $("[data-a=flip]").hidden = !show.n; $("[data-a=kind]").hidden = !show.round;
      if (o) { if (root.activeElement !== f("label")) f("label").value = o.label || ""; f("n").value = o.n || 1; f("round").value = o.round || 0; f("size").value = o.size || 26; f("r").value = o.r || 0; f("car").value = data.car; $("[data-a=both]").textContent = o.both ? "One side" : "Both sides"; $("[data-a=kind]").textContent = o.t === "curb" ? "Make thin" : "Make curb"; }
      over();
    }
    const paper = () => { for (const [k, v] of Object.entries({ width: W, height: data.h })) $(".paper").setAttribute(k, v); $(".photo").setAttribute("height", data.h); };
    const setTool = (t, keep) => { tool = t; pend = []; if (!keep) sel = -1; root.querySelectorAll("[data-t]").forEach(b => { b.classList.toggle("on", b.dataset.t === t); b.setAttribute("aria-pressed", b.dataset.t === t); }); if (t !== "select") $(".tune").hidden = true; say(TOOLS[t][2]); render(); };

    // The photo is read here, in the browser. It is never uploaded, saved or exported.
    async function openPhoto(src) {
      const url = typeof src === "string" ? src : URL.createObjectURL(src), i = new Image(); i.src = url;
      try { await i.decode(); } catch { say("That file could not be opened as a photo.", true); throw Error("Not an image"); }
      const h = Math.round(W * i.naturalHeight / i.naturalWidth), c = document.createElement("canvas"), draw = w => { c.width = w; c.height = Math.round(h * w / W); const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, c.width, c.height); return x; };
      draw(Math.min(2000, i.naturalWidth)); const shown = c.toDataURL("image/jpeg", 0.88), x = draw(600); im = Trace.prepare(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (typeof src !== "string") URL.revokeObjectURL(url);
      data = { ...blank(), h }; undo = []; $(".photo").setAttribute("href", shown); $(".empty").hidden = true; $(".again").hidden = false; paper(); fit(); setTool("select"); autoTrace();
    }
    function autoTrace(first = true) {
      if (!im) return; if (first) push(); const k = W / im.w, up = p => p.map(q => [q[0] * k, q[1] * k]), g = +$("[name=grass]").value, w = +$("[name=paint]").value;
      const found = [...Trace.curbs(im, g).map(c => c.roof ? { t: "box", p: up(c.pts), closed: true, auto: 1 } : { t: "curb", p: up(c.pts), closed: c.closed, round: 45, auto: 1 }), ...Trace.paint(im, w).map(l => ({ t: "line", p: up(l.pts), auto: 1 }))];
      data.items = [...found, ...data.items.filter(o => !o.auto)]; sel = -1; $(".tune").hidden = false; render();
      say(found.length ? "First draft traced. Tap wrong lines to delete them, then add roofs, parking rows and names." : "Nothing clear enough to trace. Draw it with the tools above.");
    }
    // A boxed building replaces the rough outline that auto trace left around it.
    function tidy(b) {
      const c = mid(b), big = b.map(p => { const d = dist(p, c) || 1, k = (d + 32) / d; return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]; });
      const inside = q => { let s = 0; return big.every((a, i) => { const e = big[(i + 1) % 4], v = Math.sign((e[0] - a[0]) * (q[1] - a[1]) - (e[1] - a[1]) * (q[0] - a[0])); s = s || v; return v === s || !v; }); };
      data.items = data.items.filter(o => { if (!o.auto) return true; let n = 0, m = 0; const p = o.closed ? [...o.p, o.p[0]] : o.p; for (let i = 1; i < p.length; i++) { const l = Math.ceil(dist(p[i - 1], p[i]) / 8); for (let j = 0; j < l; j++) { n++; if (inside([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * j / l, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * j / l])) m++; } } return m < n * 0.65; });
    }
    function finish(closed) {
      const t = tool, p = pend, o = { t, p }; if (p.length < 2) return say("Tap at least 2 points.", true);
      if ((t === "curb" || t === "line") && !closed) for (const [i, j] of [[0, 1], [p.length - 1, p.length - 2]]) { // run on to the edge of the page when it ends close by
        const [x, y] = p[i], dx = x - p[j][0], dy = y - p[j][1], k = Math.min(...[[-x, dx], [W - x, dx], [-y, dy], [data.h - y, dy]].map(([g, d]) => g / d).filter(v => v >= 0)); if (Math.hypot(dx, dy) * k < 40) p[i] = [x + dx * k, y + dy * k];
      }
      if (t === "curb") Object.assign(o, { round: 60, closed: closed && p.length > 2 }); if (t === "line") Object.assign(o, { round: 0, closed: closed && p.length > 2 });
      if (t === "box") { const [a, b, c] = p, l = dist(a, b) || 1, u = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], d = (c[0] - b[0]) * u[0] + (c[1] - b[1]) * u[1]; Object.assign(o, { p: [a, b, [b[0] + u[0] * d, b[1] + u[1] * d], [a[0] + u[0] * d, a[1] + u[1] * d]], closed: true }); }
      if (t === "row") { const l = dist(...p) || 1, d = data.car * 1.1; Object.assign(o, { v: [-(p[1][1] - p[0][1]) / l * d, (p[1][0] - p[0][0]) / l * d], n: Math.max(1, Math.round(l / (data.car * 0.56))) }); }
      if (t === "name") Object.assign(o, { label: "", size: 26 });
      push(); if (t === "box") tidy(o.p); data.items.push(o); sel = data.items.length - 1; setTool("select", true);
      say(t === "row" ? "Set the stall count. Drag the blue dots to fit the row and its angle." : "Drag the blue dots to adjust it."); if (t === "name") $("[name=label]").focus();
    }
    function tap(p, e) {
      if (tool === "select") { const g = e.target.closest(".items [data-i]"); sel = g ? +g.dataset.i : -1; return render(); }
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

    const toSVG = () => `<svg xmlns="${NS}" viewBox="0 0 ${W} ${data.h}" width="${W * 1.6}" height="${Math.round(data.h * 1.6)}" font-family="Georgia, 'Times New Roman', serif"><rect width="${W}" height="${data.h}" fill="#fff"/>${data.items.map(o => draw(o, data.car)).join("")}</svg>`;
    const toPNG = () => new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(new Blob([toSVG()], { type: "image/svg+xml" })); i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; c.getContext("2d").drawImage(i, 0, 0); URL.revokeObjectURL(u); c.toBlob(b => b ? ok(b) : no(Error("No image")), "image/png"); }; i.onerror = no; i.src = u; });
    const save = async type => { const blob = type === "png" ? await toPNG() : new Blob([toSVG()], { type: "image/svg+xml" }); if (opt.onSave) { await opt.onSave({ type, blob, data: copy(data) }); return say("Saved."); } const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "accident-sketch." + type; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    const del = () => { if (data.items[sel]) { push(); data.items.splice(sel, 1); sel = -1; render(); } };
    const back = () => { if (pend.length) pend.pop(); else if (undo.length) { data = JSON.parse(undo.pop()); sel = -1; paper(); } render(); };
    let editing = "";
    root.addEventListener("input", e => {
      const k = e.target.name, v = e.target.type === "range" ? +e.target.value : e.target.value, o = data.items[sel]; if (e.target.type === "file") return;
      if (k === "fade") { $(".photo").style.opacity = v; return; } if (k === "grass" || k === "paint") return;
      if (!o) return; if (editing !== k + sel) { push(); editing = k + sel; } delete o.auto; if (k === "car") data.car = v; else o[k] = v; render();
    });
    root.addEventListener("change", e => { editing = ""; if (e.target.name === "grass" || e.target.name === "paint") autoTrace(); if (e.target.type === "file" && e.target.files[0]) { openPhoto(e.target.files[0]).catch(() => {}); e.target.value = ""; } });
    root.addEventListener("keydown", e => { if (e.target.type === "text") { if (e.key === "Enter") e.target.blur(); return; } if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); del(); } if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); back(); } if (e.key === "Escape") setTool("select"); });
    root.addEventListener("click", e => {
      const b = e.target.closest("button"), o = data.items[sel]; if (!b) return; if (b.dataset.t) return setTool(b.dataset.t); const a = b.dataset.a;
      if (a === "undo" || a === "back") back(); if (a === "del") del(); if (a === "clear") { if (data.items.length) push(); data.items = []; pend = []; sel = -1; render(); say("Cleared. Undo brings it back."); } if (a === "done") finish(); if (a === "close") finish(true); if (a === "auto") { setTool("select"); autoTrace(); }
      if (a === "blank") { data = blank(); im = null; $(".empty").hidden = true; $(".again").hidden = false; paper(); fit(); setTool("select"); say("Blank page. Pick a tool to start."); }
      if (a === "png" || a === "svg") save(a).catch(() => say("The sketch could not be saved.", true));
      if (o && ["both", "flip", "kind", "dup"].includes(a)) { push(); delete o.auto; if (a === "both") o.both = !o.both; if (a === "flip") o.v = o.v.map(v => -v); if (a === "kind") o.t = o.t === "curb" ? "line" : "curb"; if (a === "dup") { const c = copy(o); c.p = c.p.map(q => [q[0] + 30, q[1] + 30]); data.items.push(c); sel = data.items.length - 1; } render(); }
    });
    $(".photo").style.opacity = 0.6; const ro = new ResizeObserver(fit); ro.observe(svg); paper(); setTool("select"); if (opt.photo) openPhoto(opt.photo).catch(() => {}); if (opt.data) setData(opt.data);
    function setData(d) { data = { ...blank(), ...copy(d) }; undo = []; sel = -1; $(".empty").hidden = true; $(".again").hidden = false; paper(); fit(); render(); }
    return { openPhoto, autoTrace, toSVG, toPNG, getData: () => copy(data), setData, destroy() { ro.disconnect(); root.innerHTML = ""; } };
  }
  window.AccidentSketch = { mount };
})();
})();
