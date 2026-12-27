/* Generate Flat Pattern. The unfold engine is loaded only when this tool opens. */
(function () {
  var LABEL = "Generate Flat Pattern";
  var PAPER = { A4: [210, 297], Letter: [215.9, 279.4] };
  var engine = null, loading = null, panel = null, prepared = null, faceMode = "mesh", clusters = [], cad = null, picked = null;

  function loadEngine() {
    if (engine) return Promise.resolve(engine);
    if (window.PrintCADUnfold) { engine = window.PrintCADUnfold; return Promise.resolve(engine); }
    if (!loading) loading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/vendor/unfold/unfold.min.js";
      s.async = true;
      s.onload = function () {
        engine = window.PrintCADUnfold;
        if (!engine) { loading = null; reject(new Error("Unfold engine did not start")); return; }
        resolve(engine);
      };
      s.onerror = function () { loading = null; reject(new Error("Could not load the unfold engine")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function fileName(name, ext) {
    var n = String(name || "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/\s+/g, " ").replace(/[. ]+$/g, "").slice(0, 120);
    return (n || "PrintCaddy design") + "." + ext;
  }

  function meshInput(mesh) {
    var positions = new Float32Array(mesh.vertices.length * 3);
    var indices = new Uint32Array(mesh.faces.length * 3);
    mesh.vertices.forEach(function (v, i) { positions[i * 3] = v[0]; positions[i * 3 + 1] = v[1]; positions[i * 3 + 2] = v[2]; });
    mesh.faces.forEach(function (f, i) { indices[i * 3] = f[0]; indices[i * 3 + 1] = f[1]; indices[i * 3 + 2] = f[2]; });
    return { positions: positions, indices: indices };
  }

  function options() {
    var paper = panel.querySelector("[data-paper]").value;
    var sheet = PAPER[paper] || [num("[data-sheet-w]", 210), num("[data-sheet-h]", 297)];
    return {
      tabs: panel.querySelector("[data-tabs]").checked,
      tabMm: num("[data-tab-mm]", 6),
      numbers: panel.querySelector("[data-numbers]").checked,
      scalePct: num("[data-scale]", 100),
      sheetW: sheet[0],
      sheetH: sheet[1],
      gapMm: 4,
      name: (window.__pcFlat && window.__pcFlat.name) || "net",
      unitMm: 1
    };
  }
  function num(sel, fallback) {
    var v = Number(panel.querySelector(sel).value);
    return Number.isFinite(v) ? v : fallback;
  }

  function selectedInput(pm) {
    if (!picked) return null;
    var out = [];
    if (faceMode === "cad") {
      for (var i = 0; i < cad.triangleFaces.length; i++) if (picked.has(cad.triangleFaces[i])) out.push(i);
      return out;
    }
    for (var n = 0; n < pm.toMesh.length; n++) {
      var w = pm.toMesh[n];
      if (w >= 0 && picked[w]) out.push(n);
    }
    return out;
  }

  function cluster(pm, angle) {
    var m = pm.mesh, seen = new Uint8Array(m.nT), faces = [];
    for (var t = 0; t < m.nT; t++) {
      if (seen[t]) continue;
      var mark = new Uint8Array(m.nT);
      engine.floodSelect(m, t, angle, mark, 1, true);
      var tris = [];
      for (var i = 0; i < m.nT; i++) if (mark[i]) { seen[i] = 1; tris.push(i); }
      if (tris.length) faces.push(tris);
    }
    return faces;
  }

  function meshPick() {
    if (picked && picked.length) return picked;
    picked = new Uint8Array(prepared.mesh.nT);
    return picked;
  }

  function syncChecks() {
    panel.querySelectorAll("[data-face]").forEach(function (box) {
      var id = Number(box.getAttribute("data-face"));
      if (faceMode === "cad") box.checked = !!(picked && picked.has(id));
      else {
        var tris = clusters[id] || [];
        box.checked = !!picked && tris.length > 0 && tris.every(function (t) { return picked[t]; });
      }
    });
  }

  function status(text, bad) {
    var el = panel.querySelector("[data-status]");
    el.textContent = text;
    el.dataset.bad = bad ? "1" : "0";
  }

  function draw(fp) {
    var host = panel.querySelector("[data-preview]");
    var svg = fp.toSVG().replace(/^<\?xml[^>]*>\s*/, "");
    host.innerHTML = svg;
    var node = host.querySelector("svg");
    if (node) { node.style.width = "100%"; node.style.height = "auto"; node.style.background = "#fff"; }
    panel.dataset.triangles = String(fp.stats.faces);
    panel.dataset.pieces = String(fp.stats.pieces);
    status(fp.stats.faces + " triangles · " + fp.stats.pieces + " piece" + (fp.stats.pieces === 1 ? "" : "s") + " · " + fp.sizeMm[0].toFixed(1) + " × " + fp.sizeMm[1].toFixed(1) + " mm");
  }

  function currentPattern() {
    var chosen = selectedInput(prepared);
    if (chosen && !chosen.length) throw new Error("Select at least one face, or clear the selection to unfold the whole body");
    return engine.generateFlatPattern(prepared, chosen, options());
  }

  function refresh() {
    if (!prepared || !panel) return;
    try { draw(currentPattern()); }
    catch (e) { status(e.message || String(e), true); }
  }

  function renderFaces() {
    var list = panel.querySelector("[data-faces]");
    list.innerHTML = "";
    var rows = faceMode === "cad" ? cad.list : clusters;
    rows.forEach(function (face, i) {
      var label = document.createElement("label");
      label.className = "pc-flat-face";
      var box = document.createElement("input");
      box.type = "checkbox";
      box.setAttribute("data-face", String(i));
      box.addEventListener("change", function () {
        if (faceMode === "cad") {
          if (!picked) picked = new Set();
          if (box.checked) picked.add(i); else picked.delete(i);
          if (!picked.size) picked = null;
        } else {
          meshPick();
          clusters[i].forEach(function (t) { picked[t] = box.checked ? 1 : 0; });
          if (!Array.prototype.some.call(picked, function (v) { return v; })) picked = null;
        }
        refresh();
      });
      label.appendChild(box);
      var count = faceMode === "cad" ? cadCount(i) : face.length;
      label.appendChild(document.createTextNode(" Face " + (i + 1) + " · " + count + " triangles"));
      list.appendChild(label);
    });
    panel.querySelector("[data-mesh-tools]").hidden = faceMode === "cad";
  }
  function cadCount(id) {
    var n = 0;
    for (var i = 0; i < cad.triangleFaces.length; i++) if (cad.triangleFaces[i] === id) n++;
    return n;
  }

  async function build(shape) {
    var api = window.PrintCADMesh;
    if (!api || !api.meshForShape) throw new Error("The editor mesh is not available");
    var body = api.meshForShape(shape);
    if (!body || !body.faces || !body.faces.length) throw new Error("This solid has no triangles");
    faceMode = "mesh";
    cad = null;
    picked = null;
    if (shape.cadBrep) {
      var ctx = window.__pcFlat;
      if (ctx && ctx.loadFaces) {
        try {
          var loaded = await ctx.loadFaces();
          var faces = loaded && loaded.response && loaded.response.faces;
          if (faces && faces.mesh && faces.list && faces.list.length) {
            faceMode = "cad";
            cad = { list: faces.list, triangleFaces: faces.mesh.triangleFaces };
            prepared = engine.prepareMesh({ positions: faces.mesh.positions, indices: faces.mesh.indices });
            renderFaces();
            refresh();
            return;
          }
        } catch (e) { /* fall back to the placed mesh */ }
      }
    }
    prepared = engine.prepareMesh(meshInput(body));
    clusters = cluster(prepared, num("[data-angle]", 1));
    renderFaces();
    refresh();
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    if (text != null) node.textContent = text;
    return node;
  }

  function field(label, control) {
    var row = el("label", { class: "pc-flat-row" });
    row.appendChild(el("span", null, label));
    row.appendChild(control);
    return row;
  }

  function openPanel() {
    if (panel) { panel.hidden = false; return panel; }
    panel = el("div", { class: "top-action-panel export-action-panel pc-flat-panel", role: "dialog", "aria-label": LABEL });
    var head = el("header");
    var title = el("div", { class: "top-action-heading" });
    title.appendChild(el("strong", null, LABEL));
    title.appendChild(el("span", null, "Unfold one solid"));
    var close = el("button", { type: "button", "aria-label": "Close" }, "×");
    close.onclick = function () { panel.hidden = true; };
    head.appendChild(title); head.appendChild(close);
    var body = el("div", { class: "top-action-body" });
    var faces = el("section", { class: "export-setting-section" });
    faces.appendChild(el("strong", null, "Faces"));
    faces.appendChild(el("p", { class: "pc-flat-note" }, "Leave every face off to unfold the whole solid."));
    faces.appendChild(el("div", { "data-faces": "" }));
    var tools = el("div", { "data-mesh-tools": "", class: "pc-flat-tools" });
    tools.appendChild(field("Angle °", el("input", { "data-angle": "", type: "number", min: "0", max: "180", step: "0.5", value: "1" })));
    [["Select by angle", "angle"], ["Grow", "grow"], ["Shrink", "shrink"], ["Whole body", "all"]].forEach(function (pair) {
      var b = el("button", { type: "button", "data-act": pair[1] }, pair[0]);
      tools.appendChild(b);
    });
    faces.appendChild(tools);
    var opts = el("section", { class: "export-setting-section" });
    opts.appendChild(el("strong", null, "Sheet"));
    var tabs = el("input", { "data-tabs": "", type: "checkbox" }); tabs.checked = true;
    var numbers = el("input", { "data-numbers": "", type: "checkbox" }); numbers.checked = true;
    opts.appendChild(field("Glue tabs", tabs));
    opts.appendChild(field("Tab width mm", el("input", { "data-tab-mm": "", type: "number", min: "0", step: "0.5", value: "6" })));
    opts.appendChild(field("Edge numbers", numbers));
    opts.appendChild(field("Scale %", el("input", { "data-scale": "", type: "number", min: "1", step: "1", value: "100" })));
    var paper = el("select", { "data-paper": "" });
    [["A4", "A4"], ["Letter", "Letter"], ["custom", "Custom"]].forEach(function (pair) {
      var o = el("option", { value: pair[0] }, pair[1]); paper.appendChild(o);
    });
    opts.appendChild(field("Paper", paper));
    var custom = el("div", { "data-custom": "", class: "pc-flat-custom" });
    custom.hidden = true;
    custom.appendChild(field("Width mm", el("input", { "data-sheet-w": "", type: "number", min: "1", step: "1", value: "210" })));
    custom.appendChild(field("Height mm", el("input", { "data-sheet-h": "", type: "number", min: "1", step: "1", value: "297" })));
    opts.appendChild(custom);
    var preview = el("section", { class: "export-setting-section" });
    preview.appendChild(el("strong", null, "Preview"));
    preview.appendChild(el("div", { "data-preview": "", class: "pc-flat-preview" }));
    body.appendChild(preview); body.appendChild(faces); body.appendChild(opts);
    body.appendChild(el("p", { "data-status": "", class: "pc-flat-status", role: "status" }, "Working…"));
    var foot = el("div", { class: "export-dialog-footer pc-flat-foot" });
    var lbrn = el("button", { type: "button", class: "export-shared-button", "data-export": "lbrn2" }, "Export LightBurn (.lbrn2)");
    var svg = el("button", { type: "button", class: "export-primary-button", "data-export": "svg" }, "Export SVG");
    foot.appendChild(lbrn); foot.appendChild(svg);
    panel.appendChild(head); panel.appendChild(body); panel.appendChild(foot);
    panel.addEventListener("change", function (e) {
      if (e.target && e.target.getAttribute("data-paper") != null) custom.hidden = e.target.value !== "custom";
      if (e.target && e.target.getAttribute("data-face") == null) refresh();
    });
    panel.addEventListener("click", function (e) {
      var act = e.target && e.target.getAttribute && e.target.getAttribute("data-act");
      if (act) onAct(act);
      var kind = e.target && e.target.getAttribute && e.target.getAttribute("data-export");
      if (kind) exportFile(kind);
    });
    document.body.appendChild(panel);
    return panel;
  }

  function onAct(act) {
    if (!prepared) return;
    if (act === "all") { picked = null; syncChecks(); refresh(); return; }
    if (faceMode === "cad") return;
    if (act === "angle") {
      var angle = num("[data-angle]", 1);
      clusters = cluster(prepared, angle);
      var seeds = [];
      if (picked) for (var i = 0; i < picked.length; i++) if (picked[i]) seeds.push(i);
      if (!seeds.length) seeds = clusters[0] ? [clusters[0][0]] : [];
      picked = new Uint8Array(prepared.mesh.nT);
      seeds.forEach(function (t) { engine.floodSelect(prepared.mesh, t, angle, picked, 1, true); });
      renderFaces(); syncChecks(); refresh(); return;
    }
    meshPick();
    if (act === "grow") engine.grow(prepared.mesh, picked);
    if (act === "shrink") engine.shrink(prepared.mesh, picked);
    if (!Array.prototype.some.call(picked, function (v) { return v; })) picked = null;
    syncChecks(); refresh();
  }

  function exportFile(kind) {
    var ctx = window.__pcFlat;
    if (!ctx || !ctx.save) { status("Export is not available", true); return; }
    var fp;
    try { fp = currentPattern(); }
    catch (e) { status(e.message || String(e), true); return; }
    var name = fileName(ctx.name, kind === "svg" ? "svg" : "lbrn2");
    var body = kind === "svg" ? fp.toSVG() : fp.toLBRN2();
    var mime = kind === "svg" ? "image/svg+xml;charset=utf-8" : "application/xml";
    window.PrintCADFlatPattern.lastSVG = kind === "svg" ? body : window.PrintCADFlatPattern.lastSVG;
    window.PrintCADFlatPattern.lastLBRN = kind === "lbrn2" ? body : window.PrintCADFlatPattern.lastLBRN;
    Promise.resolve(ctx.save(name, body, mime, false)).then(function () {
      status("Saved " + name);
    }, function (e) { status(e.message || String(e), true); });
  }

  function open() {
    var ctx = window.__pcFlat;
    var shape = ctx && ctx.shape;
    openPanel();
    panel.hidden = false;
    if (!shape) { status("Select one solid", true); return; }
    status("Unfolding…");
    loadEngine().then(function () { return build(shape); }).catch(function (e) { status(e.message || String(e), true); });
  }

  window.PrintCADFlatPattern = {
    open: open,
    loadEngine: loadEngine,
    fromShape: function (shape, opts) {
      return loadEngine().then(function (U) {
        var mesh = window.PrintCADMesh.meshForShape(shape);
        return U.generateFlatPattern(U.prepareMesh(meshInput(mesh)), null, opts || { tabs: false, numbers: false, sheetW: 10, sheetH: 10 });
      });
    }
  };

  if (!document.getElementById("pc-flat-style")) {
    var css = document.createElement("style");
    css.id = "pc-flat-style";
    css.textContent = ".pc-flat-panel{display:flex;flex-direction:column;max-height:calc(100vh - var(--editor-toolbar-height, 120px) - 24px);overflow:hidden}.pc-flat-panel .top-action-body{flex:1 1 auto;min-height:0;overflow:auto;padding:8px 12px 12px}.pc-flat-panel .export-setting-section{display:grid;gap:8px;margin:0 0 12px}.pc-flat-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}.pc-flat-row input,.pc-flat-row select{width:108px}.pc-flat-face{display:flex;align-items:center;gap:6px;font-size:13px}.pc-flat-tools{display:flex;flex-wrap:wrap;gap:6px}.pc-flat-tools button{border:1px solid #c8b8a4;border-radius:6px;background:transparent;color:inherit;padding:4px 8px;cursor:pointer}.pc-flat-note,.pc-flat-status{margin:0;font-size:12px;opacity:.8}.pc-flat-preview{min-height:90px;max-height:160px;border:1px solid rgba(127,127,127,.35);border-radius:6px;overflow:hidden;background:#fff}.pc-flat-panel .export-dialog-footer{flex:none;position:relative}.pc-flat-status[data-bad='1']{color:#b4441c}";
    document.head.appendChild(css);
  }

  function tune(btn) {
    if (!btn || btn.dataset.pcFlatTuned) return;
    btn.dataset.pcFlatTuned = "1";
    var span = btn.querySelector(".toolbar-short-label");
    if (span) span.textContent = "Flat pattern";
  }
  function watch() {
    document.querySelectorAll('[data-printcaddy-tool="flatPattern"]').forEach(tune);
  }
  if (document.body) watch();
  new MutationObserver(watch).observe(document.documentElement, { childList: true, subtree: true });
})();
