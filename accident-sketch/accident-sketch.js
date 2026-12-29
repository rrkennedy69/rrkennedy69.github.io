/* Accident Sketch: an embeddable scene-diagram editor. No dependencies.
   const s = AccidentSketch.mount(element, { lat, lon, onSave(result) {} });
   s.load(lat, lon) · s.search(text) · s.toSVG() · await s.toPNG() · s.getData() · s.setData(data)
   Coordinates are metres: x east, y south, from the scene's centre. */
(() => {
  const FT = 0.3048, NS = "http://www.w3.org/2000/svg";
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const n2 = v => +v.toFixed(2);
  const LANES = { motorway: 4, trunk: 4, primary: 4, secondary: 2, tertiary: 2, residential: 2, unclassified: 2, living_street: 2, service: 1 };
  const TOOLS = [["select", "Select"], ["car", "Car"], ["truck", "Truck"], ["moto", "Motorcycle"], ["ped", "Pedestrian"], ["impact", "Impact"],
    ["path", "Travel path"], ["skid", "Skid marks"], ["measure", "Measure"], ["parking", "Parking row"], ["road", "Road"], ["line", "Line"],
    ["stop", "Stop line"], ["cross", "Crosswalk"], ["building", "Building"], ["sign", "Stop sign"], ["signal", "Signal"], ["text", "Text"]];
  const DRAG = new Set(["path", "skid", "measure", "parking", "road", "line", "stop", "cross", "building"]);
  const HINT = { select: "Tap an item to edit it. Drag empty space to move the map.", parking: "Drag along the curb. Stalls open to the right of your drag." };

  // ---------- geometry ----------
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const length = p => p.slice(1).reduce((s, q, i) => s + dist(p[i], q), 0);
  const cutStart = (p, d) => {
    for (let i = 1; i < p.length; i++) {
      const l = dist(p[i - 1], p[i]);
      if (l > d) { const k = d / l; return [[p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k], ...p.slice(i)]; }
      d -= l;
    }
    return [];
  };
  const trim = (p, a, b) => cutStart(cutStart(p, a).reverse(), b).reverse();
  const offset = (p, d) => p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = dist(a, b) || 1;
    return [q[0] - (b[1] - a[1]) / l * d, q[1] + (b[0] - a[0]) / l * d];
  });
  // The smallest rotated rectangle around a footprint: every building becomes a box.
  const boxOf = pts => {
    const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const h = []; for (const p of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    const hull = [...half(s), ...half(s.reverse())];
    let best = null;
    hull.forEach((p, i) => {
      const q = hull[(i + 1) % hull.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), k = Math.sin(a);
      const u = hull.map(v => v[0] * c + v[1] * k), w = hull.map(v => v[1] * c - v[0] * k);
      const u0 = Math.min(...u), u1 = Math.max(...u), w0 = Math.min(...w), w1 = Math.max(...w), area = (u1 - u0) * (w1 - w0);
      if (!best || area < best.area) best = { area, w: u1 - u0, h: w1 - w0, r: a * 180 / Math.PI, x: (u0 + u1) / 2 * c - (w0 + w1) / 2 * k, y: (u0 + u1) / 2 * k + (w0 + w1) / 2 * c };
    });
    return best;
  };

  // ---------- OpenStreetMap -> scene ----------
  function parseOSM(json, lat, lon) {
    const kx = 111320 * Math.cos(lat * Math.PI / 180), xy = g => [(g.lon - lon) * kx, (lat - g.lat) * 110950];
    const roads = [], buildings = [], lots = [], stalls = [], crossings = [], signs = [];
    for (const e of json.elements || []) {
      const t = e.tags || {};
      if (e.type === "node") {
        if (t.highway === "crossing" && t.crossing !== "unmarked" && t["crossing:markings"] !== "no") crossings.push(e.id);
        else if (t.highway === "stop" || t.highway === "traffic_signals") { const [x, y] = xy(e); signs.push({ t: t.highway === "stop" ? "sign" : "signal", x, y }); }
        continue;
      }
      if (!e.geometry || e.geometry.some(g => !g)) continue;
      const pts = e.geometry.map(xy);
      if (t.building) { const b = boxOf(pts); if (b) buildings.push({ ...b, label: t.name || t["addr:housenumber"] || "" }); }
      else if (t.amenity === "parking") lots.push(pts);
      else if (t.amenity === "parking_space") stalls.push(pts);
      else if (t.highway) {
        const kind = t.highway.replace("_link", ""); if (!(kind in LANES)) continue;
        const oneway = t.oneway === "yes" || t.junction === "roundabout" || (kind === "motorway" && t.oneway !== "no");
        const lanes = Math.min(10, parseInt(t.lanes) || (oneway ? Math.max(1, LANES[kind] / 2) : LANES[kind])), wide = parseFloat(t.width);
        roads.push({ pts, nodes: e.nodes || [], name: t.name || "", lanes, oneway, service: kind === "service", w: wide > 2 && wide < 60 && !/['f]/.test(t.width) ? wide : kind === "service" ? 6 : lanes * 3.5 + 1 });
      }
    }
    // Lane lines stop where streets meet. Driveways do not interrupt them.
    const at = new Map();
    for (const r of roads) if (!r.service) r.nodes.forEach((id, i) => { const o = at.get(id) || { deg: 0, half: 0 }; o.deg += i && i < r.nodes.length - 1 ? 2 : 1; o.half = Math.max(o.half, r.w / 2); at.set(id, o); });
    for (const r of roads) {
      r.marks = []; if (r.service) continue;
      let from = 0; const cut = i => { const o = at.get(r.nodes[i]); return o && o.deg > 2 ? o.half + 3 : 0; };
      for (let i = 1; i < r.pts.length; i++) if (i === r.pts.length - 1 || cut(i)) { const p = trim(r.pts.slice(from, i + 1), cut(from), cut(i)); if (p.length > 1) r.marks.push(p); from = i; }
    }
    const zebra = [];
    for (const id of crossings) for (const r of roads) {
      const i = r.nodes.indexOf(id); if (i < 0 || r.service) continue;
      const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(r.pts.length - 1, i + 1)], l = dist(a, b) || 1, nx = -(b[1] - a[1]) / l * r.w / 2, ny = (b[0] - a[0]) / l * r.w / 2, [x, y] = r.pts[i];
      zebra.push({ t: "cross", x: x - nx, y: y - ny, x2: x + nx, y2: y + ny }); break;
    }
    return { roads: roads.map(({ nodes, ...r }) => r), lots, stalls, items: [...buildings.map(b => ({ t: "box", ...b })), ...zebra, ...signs] };
  }

  // ---------- drawing ----------
  const poly = p => p.map(q => n2(q[0]) + "," + n2(q[1])).join(" ");
  const pl = (p, w, color = "#111", extra = "") => `<polyline points="${poly(p)}" fill="none" stroke="${color}" stroke-width="${n2(w)}" ${extra}/>`;
  const seg = (a, b, w = 0.2, extra = "") => pl([a, b], w, "#111", extra);
  const txt = (x, y, s, size, extra = "") => s ? `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" text-anchor="middle" dominant-baseline="central" fill="#111" ${extra}>${esc(s)}</text>` : "";
  const halo = 'stroke="#fff" stroke-width=".6" paint-order="stroke"';
  function drawRoads(roads) {
    const j = 'stroke-linejoin="round" stroke-linecap="butt"', wide = 'stroke-linejoin="round" stroke-linecap="round"';
    let s = roads.map(r => pl(r.pts, r.w + 0.5, "#111", j)).join("") + roads.map(r => pl(r.pts, r.w, "#fff", wide)).join("");
    for (const r of roads) for (const p of r.marks || []) {
      const lane = (r.w - 1) / r.lanes, mid = r.oneway ? -1 : Math.floor(r.lanes / 2);
      for (let i = 1; i < r.lanes; i++) {
        const o = offset(p, -(r.w - 1) / 2 + i * lane);
        if (i === mid) s += pl(offset(o, 0.17), 0.13) + pl(offset(o, -0.17), 0.13);
        else s += pl(o, 0.15, "#111", 'stroke-dasharray="3 9"');
      }
    }
    const named = new Map();
    for (const r of roads) if (r.name) { const l = length(r.pts), o = named.get(r.name); if (!o || l > o.l) named.set(r.name, { r, l }); }
    for (const [name, { r }] of named) {
      let k = 1; r.pts.forEach((q, i) => { if (i && dist(r.pts[i - 1], q) > dist(r.pts[k - 1], r.pts[k])) k = i; });
      const a = r.pts[k - 1], b = r.pts[k], f = 0.3; let g = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; if (g > 90 || g <= -90) g += 180;
      s += `<g transform="translate(${n2(a[0] + (b[0] - a[0]) * f)} ${n2(a[1] + (b[1] - a[1]) * f)}) rotate(${n2(g)})">${txt(0, -r.w / 2 - 2.4, name, 2.6, halo + ' font-weight="600"')}</g>`;
    }
    return s;
  }
  function drawItem(o) {
    if (DRAG.has(o.t)) {
      const a = [o.x, o.y], b = [o.x2, o.y2], l = dist(a, b) || 0.01, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], v = [-u[1], u[0]], at = (d, e) => [a[0] + u[0] * d + v[0] * e, a[1] + u[1] * d + v[1] * e], m = at(l / 2, 0);
      if (o.t === "road") { const w = o.w || 8; return pl([a, b], w + 0.5) + pl([at(-0.3, 0), at(l + 0.3, 0)], w, "#fff") + pl([at(0, 0.17), at(l, 0.17)], 0.13) + pl([at(0, -0.17), at(l, -0.17)], 0.13) + txt(...at(l / 2, -w / 2 - 2), o.label, 2.6, halo); }
      if (o.t === "line") return seg(a, b, 0.2) + txt(...at(l / 2, -1.6), o.label, 2, halo);
      if (o.t === "stop") return seg(a, b, 0.6);
      if (o.t === "skid") return seg(at(0, 0.75), at(l, 0.75), 0.22, 'stroke-dasharray="1 .4"') + seg(at(0, -0.75), at(l, -0.75), 0.22, 'stroke-dasharray="1 .4"') + txt(...at(l / 2, -2.4), o.label, 1.8, halo);
      if (o.t === "path") return seg(a, at(Math.max(0, l - 1.2), 0), 0.25, 'stroke-dasharray="1.6 .8"') + `<polygon points="${poly([b, at(l - 1.8, 0.9), at(l - 1.8, -0.9)])}" fill="#111"/>` + txt(...at(l / 2, -1.6), o.label, 2, halo);
      if (o.t === "measure") return seg(a, b, 0.12) + seg(at(0, 1), at(0, -1), 0.12) + seg(at(l, 1), at(l, -1), 0.12) + txt(m[0] - v[0] * 1.6, m[1] - v[1] * 1.6, o.label || Math.round(l / FT) + " ft", 2, halo);
      if (o.t === "cross") { let s = ""; for (let d = 0.6; d < l - 0.2; d += 1.2) s += seg(at(d, -1.5), at(d, 1.5), 0.5); return s; }
      if (o.t === "building") { const x = Math.min(o.x, o.x2), y = Math.min(o.y, o.y2); return `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(Math.abs(o.x2 - o.x))}" height="${n2(Math.abs(o.y2 - o.y))}" fill="#eee" stroke="#111" stroke-width=".25"/>` + txt(...m, o.label, 2.4); }
      const n = Math.max(1, Math.round(l / (9 * FT))), step = l / n, depth = 18 * FT, lean = Math.tan((90 - (o.angle || 90)) * Math.PI / 180) * depth; let s = seg(a, b, 0.15);
      for (let i = 0; i <= n; i++) s += seg(at(i * step, 0), at(i * step + lean, depth), 0.15);
      return s + txt(...at(l / 2 + lean / 2, depth + 1.8), o.label, 2, halo);
    }
    const S = 'fill="#fff" stroke="#111" stroke-width=".2"', up = s => `<g transform="rotate(${n2(-(o.r || 0))})">${s}</g>`; let s = "";
    if (o.t === "box") s = `<rect x="${n2(-o.w / 2)}" y="${n2(-o.h / 2)}" width="${n2(o.w)}" height="${n2(o.h)}" fill="#eee" stroke="#111" stroke-width=".25"/>` + up(txt(0, 0, o.label, 2.2));
    if (o.t === "car") s = `<path d="M-2.4 -.7Q-2.4 -.95 -2.1 -.95H1.7Q2.4 -.9 2.4 0Q2.4 .9 1.7 .95H-2.1Q-2.4 .95 -2.4 .7Z" ${S}/><path d="M.9 -.8L.4 -.65V.65L.9 .8M-1.7 -.75L-1.3 -.6V.6L-1.7 .75" fill="none" stroke="#111" stroke-width=".14"/>` + up(txt(0, 0, o.label, 1.3, 'font-weight="700"'));
    if (o.t === "truck") s = `<rect x="-6" y="-1.3" width="9" height="2.6" ${S}/><path d="M3.3 -1.2H5.2Q6 -1.1 6 0Q6 1.1 5.2 1.2H3.3Z" ${S}/>` + `<g transform="translate(-1.5 0)">${up(txt(0, 0, o.label, 1.6, 'font-weight="700"'))}</g>`;
    if (o.t === "moto") s = `<path d="M-1.1 0H1.1M.6 -.45V.45" stroke="#111" stroke-width=".35" stroke-linecap="round"/><circle r=".32" ${S}/>` + up(txt(0, 1.7, o.label, 1.4, halo));
    if (o.t === "ped") s = up(`<circle cy="-.9" r=".4" ${S}/><path d="M0 -.5V.5M-.6 -.1H.6M0 .5L-.5 1.4M0 .5L.5 1.4" fill="none" stroke="#111" stroke-width=".2"/>` + txt(0, 2.5, o.label, 1.4, halo));
    if (o.t === "impact") s = up(`<path d="M-1.2 -1.2L1.2 1.2M1.2 -1.2L-1.2 1.2" stroke="#c8102e" stroke-width=".45"/>` + txt(0, 2.6, o.label, 1.8, halo));
    if (o.t === "sign") s = `<polygon points=".5,-1.2 1.2,-.5 1.2,.5 .5,1.2 -.5,1.2 -1.2,.5 -1.2,-.5 -.5,-1.2" ${S}/>` + up(txt(0, 0, "STOP", 0.75, 'font-weight="700"'));
    if (o.t === "signal") s = `<rect x="-.6" y="-1.5" width="1.2" height="3" ${S}/><circle cy="-.9" r=".3" fill="#111"/><circle r=".3" fill="#111"/><circle cy=".9" r=".3" fill="#111"/>`;
    if (o.t === "text") s = txt(0, 0, o.label || "Text", 2.4, halo);
    return `<g transform="translate(${n2(o.x)} ${n2(o.y)}) rotate(${n2(o.r || 0)})">${s}</g>`;
  }
  function drawBase(d) {
    return d.lots.map(p => `<polygon points="${poly(p)}" fill="#fff" stroke="#111" stroke-width=".15" stroke-dasharray="1.5 1"/>`).join("") + drawRoads(d.roads) +
      d.stalls.map(p => `<polygon points="${poly(p)}" fill="none" stroke="#111" stroke-width=".15"/>`).join("");
  }
  // North arrow, scale bar and notes, laid over the view v = {x, y, w, h}.
  function drawFrame(v, credit) {
    const u = v.w / 100, ft = [10, 20, 50, 100, 200, 500].find(f => f * FT > v.w * 0.12) || 1000, L = ft * FT, x = v.x + 3 * u, y = v.y + v.h - 3 * u;
    return `<g><g transform="translate(${n2(v.x + v.w - 5 * u)} ${n2(v.y + 7 * u)}) scale(${u})"><circle cy="-.6" r="4.6" fill="#fff" fill-opacity=".85"/><path d="M0 -3L1.6 2L0 1L-1.6 2Z" fill="#111"/><text y="-3.4" font-size="1.9" text-anchor="middle" font-weight="700">N</text></g>` +
      `<rect x="${n2(x - u)}" y="${n2(y - 5.2 * u)}" width="${n2(Math.max(L + 2 * u, (credit ? 56 : 32) * u))}" height="${n2(6.6 * u)}" fill="#fff" fill-opacity=".85"/>` +
      `<path d="M${n2(x)} ${n2(y - 3.2 * u)}v${n2(u)}h${n2(L)}v${n2(-u)}" fill="none" stroke="#111" stroke-width="${n2(u * 0.2)}"/><text x="${n2(x)}" y="${n2(y - 3.7 * u)}" font-size="${n2(1.5 * u)}">${ft} ft</text>` +
      `<text x="${n2(x)}" y="${n2(y)}" font-size="${n2(1.3 * u)}">Approximate sketch, not a survey.${credit ? " Map data © OpenStreetMap contributors" : ""}</text></g>`;
  }

  const CSS = `:host{display:block;height:640px;font:14px/1.3 system-ui,sans-serif;color:#16202a}*{box-sizing:border-box}[hidden]{display:none!important}
.app{display:flex;flex-direction:column;height:100%;border:1px solid #c5ccd3;background:#f3f5f7}.bar{display:flex;gap:6px;padding:8px;flex-wrap:wrap;align-items:center}
.tools{flex-wrap:nowrap;overflow-x:auto;padding-top:0}.tools button{white-space:nowrap;flex:none}form{display:flex;gap:6px;flex:1 1 260px}input[type=text]{flex:1;min-width:90px}
button,input[type=text]{font:inherit;min-height:38px;padding:0 12px;border:1px solid #aab4bd;border-radius:6px;background:#fff;color:inherit}button{cursor:pointer}button:hover{border-color:#16202a}
button:focus-visible,input:focus-visible{outline:3px solid #2b7de0;outline-offset:1px}button.on{background:#16202a;color:#fff;border-color:#16202a}button:disabled{opacity:.45;cursor:default}
.stage{position:relative;flex:1;min-height:0;background:#fff;border-block:1px solid #c5ccd3}svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none;user-select:none;-webkit-user-select:none}
.zoom{position:absolute;right:8px;bottom:8px;display:grid;gap:6px}.zoom button{width:40px;padding:0;font-size:20px}label{display:flex;gap:6px;align-items:center}.status{padding:8px;min-height:36px}.status.err{color:#a3121f;font-weight:600}`;

  function mount(host, opt = {}) {
    const root = host.shadowRoot || host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${CSS}</style><div class="app"><div class="bar"><form><input type="text" name="q" aria-label="Address or coordinates" placeholder="Address, or latitude, longitude"><button>Load</button></form>
<button data-a="gps">My location</button><button data-a="photo" aria-pressed="false">Photo</button><button data-a="undo">Undo</button><button data-a="png">Save PNG</button><button data-a="svg">Save SVG</button></div>
<div class="bar tools" role="toolbar" aria-label="Drawing tools">${TOOLS.map(([k, n]) => `<button data-t="${k}">${n}</button>`).join("")}</div>
<div class="stage"><svg xmlns="${NS}" font-family="Arial, Helvetica, sans-serif"><g class="photo"></g><g class="base"></g><g class="items"></g><g class="sel"></g><g class="frame"></g></svg><div class="zoom"><button data-a="in" aria-label="Zoom in">+</button><button data-a="out" aria-label="Zoom out">−</button></div></div>
<div class="bar props" hidden><label>Label <input type="text" name="label" size="10"></label><label class="rot">Rotate <input type="range" name="r" min="-180" max="180"></label><label class="wid">Width <input type="range" name="w" min="3" max="30" step=".5"></label><label class="ang">Stall angle <input type="range" name="angle" min="45" max="90" step="5"></label><button data-a="copy">Duplicate</button><button data-a="del">Delete</button></div>
<div class="status" role="status"></div></div>`;
    const $ = q => root.querySelector(q), svg = $("svg"), props = $(".props");
    let data = { roads: [], lots: [], stalls: [], items: [] }, view = { x: -45, y: -45, w: 90, h: 90 }, tool = "select", sel = -1, photo = false, undo = [], job = 0;
    const say = (s, err) => { $(".status").textContent = s; $(".status").classList.toggle("err", !!err); };
    const push = () => { undo.push(JSON.stringify(data)); if (undo.length > 60) undo.shift(); };
    const size = () => { const b = svg.getBoundingClientRect(); return { w: b.width || 800, h: b.height || 500, l: b.left, t: b.top }; };
    const pt = e => { const b = size(); return [view.x + (e.clientX - b.l) / b.w * view.w, view.y + (e.clientY - b.t) / b.h * view.h]; };
    const setView = () => { const b = size(), h = view.w * b.h / b.w; view.y += (view.h - h) / 2; view.h = h; svg.setAttribute("viewBox", [view.x, view.y, view.w, view.h].map(n2).join(" ")); $(".frame").innerHTML = drawFrame(view, data.osm); };
    const zoom = (k, c = [view.x + view.w / 2, view.y + view.h / 2]) => { const w = Math.min(400, Math.max(10, view.w * k)); k = w / view.w; view = { x: c[0] - (c[0] - view.x) * k, y: c[1] - (c[1] - view.y) * k, w, h: view.h * k }; setView(); drawSel(); };
    const drawItems = () => { $(".items").innerHTML = data.items.map((o, i) => `<g data-i="${i}">${drawItem(o)}</g>`).join(""); drawSel(); };
    function drawSel() {
      const o = data.items[sel]; props.hidden = !o; $(".sel").innerHTML = ""; $("[data-a=undo]").disabled = !undo.length; if (!o) return;
      const b = $(`.items [data-i="${sel}"]`).getBBox(), p = view.w / 150, k = view.w / size().w;
      $(".sel").innerHTML = `<rect x="${b.x - p}" y="${b.y - p}" width="${b.width + 2 * p}" height="${b.height + 2 * p}" fill="none" stroke="#2b7de0" stroke-width="${2 * k}" stroke-dasharray="${6 * k} ${4 * k}" pointer-events="none"/>` +
        (DRAG.has(o.t) ? [[o.x, o.y, 1], [o.x2, o.y2, 2]].map(([x, y, h]) => `<circle data-h="${h}" cx="${x}" cy="${y}" r="${11 * k}" fill="#2b7de0" fill-opacity=".75"/>`).join("") : "");
      const field = n => root.querySelector(`.props [name=${n}]`); if (root.activeElement !== field("label")) field("label").value = o.label || "";
      field("r").value = ((o.r || 0) + 540) % 360 - 180; field("w").value = o.w || 8; field("angle").value = o.angle || 90;
      $(".rot").hidden = DRAG.has(o.t); $(".wid").hidden = o.t !== "road"; $(".ang").hidden = o.t !== "parking";
    }
    // The photo is a guide to trace over. It is never part of a saved sketch.
    const drawPhoto = () => {
      const el = $(".photo"), c = data.center; el.innerHTML = ""; $("[data-a=photo]").classList.toggle("on", photo); $("[data-a=photo]").setAttribute("aria-pressed", photo); $(".base").style.opacity = photo ? 0.55 : 1;
      if (!photo || !c) return;
      const R = 125, dy = R / 110950, dx = R / (111320 * Math.cos(c.lat * Math.PI / 180)), i = document.createElementNS(NS, "image");
      i.setAttribute("href", `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${c.lon - dx},${c.lat - dy},${c.lon + dx},${c.lat + dy}&bboxSR=4326&imageSR=3857&size=1600,1600&format=jpg&f=image`);
      for (const [k, v] of Object.entries({ x: -R, y: -R, width: 2 * R, height: 2 * R })) i.setAttribute(k, v);
      i.onload = () => say("Photo shown as a tracing guide. It is left out of saved sketches."); i.onerror = () => say("The aerial photo could not be loaded.", true); say("Loading photo…"); el.append(i);
    };
    const all = () => { $(".base").innerHTML = drawBase(data); setView(); drawItems(); drawPhoto(); };
    const setTool = t => { tool = t; if (t !== "select") sel = -1; root.querySelectorAll("[data-t]").forEach(b => { b.classList.toggle("on", b.dataset.t === t); b.setAttribute("aria-pressed", b.dataset.t === t); }); svg.style.cursor = t === "select" ? "grab" : "crosshair"; say(HINT[t] || (DRAG.has(t) ? "Drag on the sketch to draw it." : "Tap the sketch to place it.")); drawSel(); };

    async function load(lat, lon) {
      const id = ++job; say("Loading streets and buildings…");
      const dy = 130 / 110950, dx = 130 / (111320 * Math.cos(lat * Math.PI / 180)), bb = [lat - dy, lon - dx, lat + dy, lon + dx].map(v => v.toFixed(6)).join(",");
      const q = `[out:json][timeout:25][bbox:${bb}];(way[highway];way[building];way[amenity~"^parking(_space)?$"];node[highway~"^(crossing|stop|traffic_signals)$"];);out geom;`;
      let json, why;
      for (const url of opt.overpass || ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) try {
        const r = await fetch(url, { method: "POST", body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(30000) }); if (!r.ok) throw Error("HTTP " + r.status); json = await r.json(); if (json.remark && !json.elements.length) throw Error("busy"); break;
      } catch (e) { json = null; why = e; }
      if (id !== job) return;
      if (!json) { say("The map service did not answer. Try again in a minute, or draw the scene by hand.", true); throw why; }
      push(); data = { ...parseOSM(json, lat, lon), center: { lat, lon }, osm: true }; sel = -1; view = { x: -45, y: -45, w: 90, h: 90 }; all(); setTool("select");
      if (!photo) say(data.roads.length ? "Loaded. Lane counts and widths can be estimates: check them against the scene." : "No streets are mapped here. Use the Road and Building tools.");
    }
    async function search(text) {
      const m = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/); if (m && Math.abs(m[1]) <= 85 && Math.abs(m[2]) <= 180) return load(+m[1], +m[2]);
      say("Finding the address…"); let hit;
      try { const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" + encodeURIComponent(text)); if (!r.ok) throw Error("HTTP " + r.status); [hit] = await r.json(); }
      catch (e) { say("The address search did not answer. Enter latitude, longitude instead.", true); throw e; }
      if (!hit) return say("No match. Try the street and city, or latitude, longitude.", true);
      return load(+hit.lat, +hit.lon);
    }
    const toSVG = () => `<svg xmlns="${NS}" viewBox="${[view.x, view.y, view.w, view.h].map(n2).join(" ")}" width="1600" height="${Math.round(1600 * view.h / view.w)}" font-family="Arial, Helvetica, sans-serif"><rect x="${n2(view.x)}" y="${n2(view.y)}" width="${n2(view.w)}" height="${n2(view.h)}" fill="#fff"/>${drawBase(data)}${data.items.map(drawItem).join("")}${drawFrame(view, data.osm)}</svg>`;
    const toPNG = () => new Promise((ok, no) => {
      const i = new Image(), u = URL.createObjectURL(new Blob([toSVG()], { type: "image/svg+xml" }));
      i.onload = () => { const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; c.getContext("2d").drawImage(i, 0, 0); URL.revokeObjectURL(u); c.toBlob(b => b ? ok(b) : no(Error("No image")), "image/png"); }; i.onerror = no; i.src = u;
    });
    const getData = () => JSON.parse(JSON.stringify(data));
    const save = async type => {
      const blob = type === "png" ? await toPNG() : new Blob([toSVG()], { type: "image/svg+xml" });
      if (opt.onSave) { await opt.onSave({ type, blob, data: getData() }); return say("Saved."); }
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "accident-sketch." + type; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };

    // ---------- input ----------
    const fingers = new Map(); let act = null;
    svg.addEventListener("pointerdown", e => {
      if (e.button) return; svg.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e);
      if (fingers.size === 2) { if (act && act.made) { data.items.pop(); undo.pop(); sel = -1; drawItems(); } const [a, b] = [...fingers.values()]; act = { pinch: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }; return; }
      if (fingers.size > 2) return;
      const p = pt(e), h = e.target.closest("[data-h]"), g = e.target.closest(".items [data-i]");
      if (tool !== "select") {
        push(); const o = { t: tool, x: p[0], y: p[1] };
        if (DRAG.has(tool)) Object.assign(o, { x2: p[0], y2: p[1] }); else o.r = 0;
        if (["car", "truck", "moto"].includes(tool)) o.label = String(1 + data.items.filter(i => ["car", "truck", "moto"].includes(i.t)).length);
        data.items.push(o); sel = data.items.length - 1; act = { made: true, end: DRAG.has(tool) ? 2 : 0, from: p, o0: { ...o } }; return drawItems();
      }
      if (h) act = { end: +h.dataset.h, from: p, o0: { ...data.items[sel] }, snap: JSON.stringify(data) };
      else if (g) { sel = +g.dataset.i; act = { from: p, o0: { ...data.items[sel] }, snap: JSON.stringify(data) }; drawSel(); }
      else { sel = -1; drawSel(); act = { pan: [e.clientX, e.clientY], v: { ...view } }; }
    });
    svg.addEventListener("pointermove", e => {
      if (!fingers.has(e.pointerId) || !act) return; fingers.set(e.pointerId, e);
      if (act.pinch) { if (fingers.size < 2) return; const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (d > 10) { zoom(act.pinch / d, pt({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 })); act.pinch = d; } return; }
      if (act.pan) { const b = size(); view.x = act.v.x - (e.clientX - act.pan[0]) / b.w * view.w; view.y = act.v.y - (e.clientY - act.pan[1]) / b.h * view.h; return setView(); }
      const p = pt(e), o = data.items[sel], dx = p[0] - act.from[0], dy = p[1] - act.from[1], q = act.o0; if (!o) return;
      if (act.snap && Math.hypot(dx, dy) > view.w / 300) { undo.push(act.snap); act.snap = null; } if (act.snap) return;
      if (act.end === 1) { o.x = p[0]; o.y = p[1]; } else if (act.end === 2) { o.x2 = p[0]; o.y2 = p[1]; } else { o.x = q.x + dx; o.y = q.y + dy; if (DRAG.has(o.t)) { o.x2 = q.x2 + dx; o.y2 = q.y2 + dy; } }
      drawItems();
    });
    const up = e => {
      if (!fingers.delete(e.pointerId)) return; if (act && act.pinch) { if (!fingers.size) act = null; return; }
      if (act && act.made) { const o = data.items[sel], s = sel; if (o && DRAG.has(o.t) && dist([o.x, o.y], [o.x2, o.y2]) < 0.8) { data.items.pop(); undo.pop(); sel = -1; drawItems(); say("Drag to draw this, from one end to the other."); } else { setTool("select"); sel = s; drawSel(); } }
      act = null;
    };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0015), pt(e)); }, { passive: false });
    $("form").addEventListener("submit", e => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) search(q).catch(() => {}); });
    let editing = null;
    props.addEventListener("input", e => { const o = data.items[sel], k = e.target.name; if (!o) return; if (editing !== k + sel) { push(); editing = k + sel; } o[k] = k === "label" ? e.target.value : +e.target.value; drawItems(); });
    props.addEventListener("change", () => { editing = null; });
    const del = () => { if (data.items[sel]) { push(); data.items.splice(sel, 1); sel = -1; drawItems(); } };
    const back = () => { if (undo.length) { data = JSON.parse(undo.pop()); sel = -1; all(); } };
    root.addEventListener("keydown", e => { if (e.target.type === "text") return; if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); del(); } if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); back(); } if (e.key === "Escape") setTool("select"); });
    root.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return; if (b.dataset.t) return setTool(b.dataset.t);
      const a = b.dataset.a; if (a === "in") zoom(0.75); if (a === "out") zoom(1.33); if (a === "del") del(); if (a === "undo") back();
      if (a === "png" || a === "svg") save(a).catch(() => say("The sketch could not be saved.", true));
      if (a === "photo") { if (!data.center) return say("Load a location first.", true); photo = !photo; drawPhoto(); if (!photo) say("Photo hidden."); }
      if (a === "copy") { const o = { ...data.items[sel] }; push(); o.x += 3; o.y += 3; if (DRAG.has(o.t)) { o.x2 += 3; o.y2 += 3; } data.items.push(o); sel = data.items.length - 1; drawItems(); }
      if (a === "gps") { if (!navigator.geolocation) return say("Location is not available here.", true); say("Finding you…"); navigator.geolocation.getCurrentPosition(p => load(p.coords.latitude, p.coords.longitude).catch(() => {}), () => say("Your location is not available. Enter an address.", true), { enableHighAccuracy: true, timeout: 15000 }); }
    });
    const ro = new ResizeObserver(() => { setView(); drawSel(); }); ro.observe(svg);
    if (opt.data) data = { ...data, ...JSON.parse(JSON.stringify(opt.data)) };
    all(); setTool("select"); if (opt.lat != null && opt.lon != null) load(+opt.lat, +opt.lon).catch(() => {});
    return { load, search, toSVG, toPNG, getData, setData(d) { push(); data = { roads: [], lots: [], stalls: [], items: [], ...JSON.parse(JSON.stringify(d)) }; sel = -1; all(); }, destroy() { ro.disconnect(); root.innerHTML = ""; } };
  }
  window.AccidentSketch = { mount, parseOSM };
})();
