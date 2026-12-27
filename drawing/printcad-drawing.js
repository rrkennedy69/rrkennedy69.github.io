/* Dimensional drawing panel. The projection engine loads the first time it opens. */
(function () {
  var enginePromise = null;
  var state = {
    top: true, front: true, right: true, iso: false,
    hidden: true, centerlines: true, overall: true, features: true, callouts: true, unitSuffix: false,
    datums: true, balloons: true, flatness: true, title: true,
    unit: "mm", fractions: false, paper: "a4", orientation: "landscape"
  };
  var panel, last;

  function loadEngine() {
    if (window.PrintCADDrawingEngine) return Promise.resolve(window.PrintCADDrawingEngine);
    if (enginePromise) return enginePromise;
    enginePromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = "/drawing/printcad-drawing-engine.js";
      script.onload = function () {
        if (window.PrintCADDrawingEngine) resolve(window.PrintCADDrawingEngine);
        else { enginePromise = null; reject(new Error("Drawing engine missing")); }
      };
      script.onerror = function () { enginePromise = null; reject(new Error("Could not load the drawing engine")); };
      document.head.appendChild(script);
    });
    return enginePromise;
  }

  function solids() {
    var scene = window.__pcScene || {};
    var picked = (scene.selected || []).filter(function (shape) { return shape && !shape.hole; });
    var list = picked.length ? picked : (scene.shapes || []);
    return list.filter(function (shape) { return shape && !shape.hole; });
  }

  function meshesOf(shapes) {
    if (!window.PrintCADMesh || !window.PrintCADMesh.meshForShape) throw new Error("Mesh library is not ready");
    var out = [];
    shapes.forEach(function (shape) {
      try {
        var mesh = window.PrintCADMesh.meshForShape(shape);
        if (mesh && mesh.faces && mesh.faces.length) out.push(mesh);
      } catch (e) { /* non-solids */ }
    });
    return out;
  }

  function pageRule(result) {
    var paper = {
      a4: ["210mm", "297mm"],
      letter: ["8.5in", "11in"],
      tabloid: ["11in", "17in"],
      a3: ["297mm", "420mm"]
    }[state.paper] || ["210mm", "297mm"];
    var size = state.orientation === "portrait" ? paper[0] + " " + paper[1] : paper[1] + " " + paper[0];
    return "@media print{@page{size:" + size + ";margin:0}body:has(#pc-draw-sheet) *{visibility:hidden !important}#pc-draw-sheet,#pc-draw-sheet *{visibility:visible !important}#pc-draw-sheet{position:absolute !important;left:0 !important;top:0 !important;width:" + result.page.w + "mm !important;height:" + result.page.h + "mm !important;background:#fff !important}}";
  }

  function rebuild() {
    var host = panel.querySelector("[data-role='sheet']");
    var status = panel.querySelector("[data-role='status']");
    status.textContent = "Drawing…";
    loadEngine().then(function (engine) {
      var shapes = solids();
      var meshes = meshesOf(shapes);
      var scene = window.__pcScene || {};
      var name = shapes.length === 1 && shapes[0].name ? shapes[0].name : (scene.name || "Part");
      last = engine.generate(meshes, {
        views: { top: state.top, front: state.front, right: state.right, iso: state.iso },
        hidden: state.hidden, centerlines: state.centerlines, overall: state.overall,
        features: state.features, callouts: state.callouts, unitSuffix: state.unitSuffix, datums: state.datums,
        balloons: state.balloons, flatness: state.flatness, title: state.title,
        unit: state.unit, fractions: state.fractions, paper: state.paper,
        orientation: state.orientation, name: name,
        date: new Date().toISOString().slice(0, 10)
      });
      host.innerHTML = last.svg;
      var style = document.getElementById("pc-draw-print");
      if (!style) { style = document.createElement("style"); style.id = "pc-draw-print"; document.head.appendChild(style); }
      style.textContent = pageRule(last);
      status.textContent = meshes.length ? ("Scale " + last.scaleLabel) : "No solid to draw";
    }).catch(function (e) { status.textContent = e.message || String(e); });
  }

  function bind() {
    panel.querySelectorAll("[data-detail]").forEach(function (input) {
      var key = input.dataset.detail;
      if (input.type === "checkbox") input.checked = !!state[key];
      input.addEventListener("change", function () {
        state[key] = input.type === "checkbox" ? input.checked : input.value;
        if (key === "unit") panel.querySelector("[data-detail='fractions']").disabled = state.unit !== "in";
        rebuild();
      });
    });
    panel.querySelector("[data-detail='fractions']").disabled = state.unit !== "in";
  }

  function download(name, bytes, type) {
    var blob = new Blob([bytes], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name; a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function mount() {
    panel = document.createElement("section");
    panel.className = "pc-draw-overlay";
    panel.dataset.testid = "drawing-panel";
    panel.hidden = true;
    panel.innerHTML = ''
      + '<header><strong>Dimensional drawing</strong><button type="button" aria-label="Close" data-role="close">×</button></header>'
      + '<div class="pc-draw-body"><div class="pc-draw-controls">'
      + '<fieldset><legend>Views</legend>'
      + box("top", "Top") + box("front", "Front") + box("right", "Right") + box("iso", "Isometric")
      + '</fieldset><fieldset><legend>Details</legend>'
      + box("hidden", "Hidden lines") + box("centerlines", "Centrelines")
      + box("overall", "Overall dimensions") + box("features", "Feature and hole dimensions")
      + box("callouts", "Hole callouts") + box("unitSuffix", "Show units on dimensions") + box("datums", "Datum boxes")
      + box("balloons", "Balloons") + box("flatness", "Flatness frame")
      + box("title", "Title block")
      + '</fieldset><fieldset><legend>Sheet</legend>'
      + '<label>Units <select data-detail="unit"><option value="mm">Metric (mm)</option><option value="in">SAE (inch)</option></select></label>'
      + box("fractions", "Inch fractions")
      + '<label>Paper <select data-detail="paper"><option value="a4">A4</option><option value="letter">Letter</option><option value="tabloid">Tabloid (11×17)</option><option value="a3">A3</option></select></label>'
      + '<label>Orientation <select data-detail="orientation"><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>'
      + '</fieldset><p class="pc-draw-note">Round holes and bosses are read from circular edges. Threads, countersinks and non-round pockets are not detected. Separate parts are not boolean-cut unless they are already one mesh.</p>'
      + '<p data-role="status"></p></div>'
      + '<div class="pc-draw-sheet-wrap" data-role="sheet"></div></div>'
      + '<div class="export-dialog-footer"><button type="button" class="export-shared-button" data-role="print">Print</button>'
      + '<button type="button" class="export-shared-button" data-role="pdf">Export PDF</button>'
      + '<button type="button" class="export-shared-button" data-role="svg">Export SVG</button>'
      + '<button type="button" class="export-primary-button" data-role="close2">Close</button></div>';
    document.body.appendChild(panel);
    bind();
    panel.querySelector("[data-role='close']").addEventListener("click", close);
    panel.querySelector("[data-role='close2']").addEventListener("click", close);
    panel.querySelector("[data-role='print']").addEventListener("click", function () { window.print(); });
    panel.querySelector("[data-role='pdf']").addEventListener("click", function () {
      if (!last) return;
      download(fileBase() + ".pdf", last.pdf, "application/pdf");
    });
    panel.querySelector("[data-role='svg']").addEventListener("click", function () {
      if (!last) return;
      download(fileBase() + ".svg", new TextEncoder().encode(last.svg), "image/svg+xml");
    });
    if (!document.getElementById("pc-draw-style")) {
      var css = document.createElement("style");
      css.id = "pc-draw-style";
      css.textContent = ".pc-draw-overlay{position:fixed;inset:12px;z-index:70;display:flex;flex-direction:column;color:#573f25;background:#fff;border:1px solid #ded0c2;border-radius:12px;box-shadow:0 18px 55px rgba(55,38,19,.28)}.pc-draw-overlay[hidden]{display:none}.pc-draw-overlay header{display:flex;align-items:center;justify-content:space-between;height:48px;padding:0 10px 0 14px;border-bottom:1px solid #f0e8db}.pc-draw-overlay header strong{font-size:17px}.pc-draw-overlay header button{display:grid;width:32px;height:32px;place-items:center;background:transparent;color:#78644f;cursor:pointer}.pc-draw-body{flex:1 1 auto;min-height:0;display:flex}.pc-draw-controls{width:248px;overflow:auto;padding:8px 12px 12px;border-right:1px solid #f0e8db}.pc-draw-controls fieldset{border:0;margin:0 0 8px;padding:0;display:grid;gap:4px}.pc-draw-controls legend{font-size:12px;font-weight:800;margin-bottom:2px}.pc-draw-controls label{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}.pc-draw-controls select{width:132px}.pc-draw-note,.pc-draw-controls [data-role='status']{margin:6px 0 0;font-size:12px;opacity:.8}.pc-draw-sheet-wrap{flex:1 1 auto;min-width:0;overflow:auto;background:#d7dde4;padding:12px}.pc-draw-sheet-wrap svg{display:block;width:100%;height:auto;background:#fff;box-shadow:0 8px 24px rgba(0,0,0,.18)}.pc-draw-overlay .export-dialog-footer{flex:none;position:relative}html[data-theme=dark] .pc-draw-overlay{color:#ede4d4;background:rgba(40,30,20,.98);border-color:#5b4b3a}html[data-theme=dark] .pc-draw-overlay header,html[data-theme=dark] .pc-draw-controls{border-color:#5b4b3a}html[data-theme=dark] .pc-draw-sheet-wrap{background:#1c1814}@media (max-width:900px){.pc-draw-body{flex-direction:column}.pc-draw-controls{width:auto;max-height:42%;border-right:0;border-bottom:1px solid #f0e8db}}";
      document.head.appendChild(css);
    }
  }

  function box(key, label) {
    return '<label>' + label + '<input type="checkbox" data-detail="' + key + '"></label>';
  }

  function fileBase() {
    var scene = window.__pcScene || {};
    return String(scene.name || "drawing").replace(/[^\w.-]+/g, "-") || "drawing";
  }

  function open() {
    if (!panel) mount();
    panel.hidden = false;
    rebuild();
  }

  function close() {
    if (panel) panel.hidden = true;
    var style = document.getElementById("pc-draw-print");
    if (style) style.textContent = "";
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel && !panel.hidden) close();
  });

  function tune(btn) {
    if (!btn || btn.dataset.pcDrawTuned) return;
    btn.dataset.pcDrawTuned = "1";
    var span = btn.querySelector(".toolbar-short-label");
    if (span) span.textContent = "Drawing";
  }
  function watch() { document.querySelectorAll('[data-printcaddy-tool="dimDrawing"]').forEach(tune); }
  if (document.body) watch();
  new MutationObserver(watch).observe(document.documentElement, { childList: true, subtree: true });

  window.PrintCADDrawing = { open: open, close: close, loadEngine: loadEngine };
})();
