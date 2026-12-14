/* Export the objects that sit on chosen build plates. STL, 3MF and OBJ. */
(function (root) {
  var GAP = 64;

  function crc32(bytes) {
    var c = ~0;
    for (var i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (var k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
    }
    return ~c >>> 0;
  }

  function concat(parts) {
    var n = 0;
    for (var i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n), off = 0;
    for (var j = 0; j < parts.length; j++) { out.set(parts[j], off); off += parts[j].length; }
    return out;
  }

  function u16(n) { var b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; }
  function u32(n) { var b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; }

  function zipStore(files) {
    var locals = [], central = [], offset = 0;
    files.forEach(function (file) {
      var name = new TextEncoder().encode(file.name);
      var data = file.data;
      var crc = crc32(data);
      var local = concat([
        u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0),
        name, data
      ]);
      locals.push(local);
      central.push(concat([
        u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
        u16(0), u16(0), u32(0), u32(offset), name
      ]));
      offset += local.length;
    });
    var cd = concat(central);
    var eocd = concat([
      u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
      u32(cd.length), u32(offset), u16(0)
    ]);
    return concat(locals.concat([cd, eocd]));
  }

  function stlBytes(meshes) {
    var tris = 0;
    meshes.forEach(function (m) { tris += m.faces.length; });
    var buf = new ArrayBuffer(84 + tris * 50);
    var view = new DataView(buf);
    var header = "PrintCaddy plates";
    for (var h = 0; h < 80 && h < header.length; h++) view.setUint8(h, header.charCodeAt(h));
    view.setUint32(80, tris, true);
    var o = 84;
    meshes.forEach(function (m) {
      m.faces.forEach(function (f) {
        var a = m.vertices[f[0]], b = m.vertices[f[1]], c = m.vertices[f[2]];
        var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        var L = Math.hypot(nx, ny, nz) || 1;
        view.setFloat32(o, nx / L, true); view.setFloat32(o + 4, ny / L, true); view.setFloat32(o + 8, nz / L, true);
        [a, b, c].forEach(function (p, i) {
          view.setFloat32(o + 12 + i * 12, p[0], true);
          view.setFloat32(o + 16 + i * 12, p[1], true);
          view.setFloat32(o + 20 + i * 12, p[2], true);
        });
        o += 50;
      });
    });
    return new Uint8Array(buf);
  }

  function objText(meshes) {
    var lines = ["# PrintCaddy plates"], base = 1;
    meshes.forEach(function (m, mi) {
      lines.push("o " + (m.name || ("part-" + (mi + 1))).replace(/\s+/g, "_"));
      m.vertices.forEach(function (p) { lines.push("v " + p[0] + " " + p[1] + " " + p[2]); });
      m.faces.forEach(function (f) { lines.push("f " + (f[0] + base) + " " + (f[1] + base) + " " + (f[2] + base)); });
      base += m.vertices.length;
    });
    return lines.join("\n") + "\n";
  }

  function xml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  function modelXml(meshes) {
    var verts = [], tris = [], base = 0;
    meshes.forEach(function (m) {
      m.vertices.forEach(function (p) { verts.push('<vertex x="' + p[0] + '" y="' + p[1] + '" z="' + p[2] + '"/>'); });
      m.faces.forEach(function (f) { tris.push('<triangle v1="' + (f[0] + base) + '" v2="' + (f[1] + base) + '" v3="' + (f[2] + base) + '"/>'); });
      base += m.vertices.length;
    });
    return '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">PrintCaddy</metadata><resources><object id="1" type="model"><mesh><vertices>' + verts.join("") + '</vertices><triangles>' + tris.join("") + '</triangles></mesh></object></resources><build><item objectid="1"/></build></model>';
  }

  function threeMf(meshes) {
    var enc = new TextEncoder();
    return zipStore([
      { name: "[Content_Types].xml", data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>') },
      { name: "_rels/.rels", data: enc.encode('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>') },
      { name: "3D/3dmodel.model", data: enc.encode(modelXml(meshes)) }
    ]);
  }

  function layout(extra, width, depth) {
    var slots = [0].concat(extra || []);
    return slots.map(function (slot, i) {
      return {
        slot: slot,
        number: i + 1,
        label: "Plate " + (i + 1),
        offsetX: (slot % 3) * (width + GAP),
        offsetZ: Math.floor(slot / 3) * (depth + GAP)
      };
    });
  }

  function nearest(x, z, plates) {
    var best = 0, dist = Infinity;
    for (var i = 0; i < plates.length; i++) {
      var d = Math.hypot((x || 0) - plates[i].offsetX, (z || 0) - plates[i].offsetZ);
      if (d < dist) { dist = d; best = i; }
    }
    return best;
  }

  function scene() {
    return root.__pcScene || { name: "part", shapes: [], bed: { width: 220, depth: 220 }, projectId: "" };
  }

  function extraSlots(projectId) {
    try {
      var raw = root.localStorage && root.localStorage.getItem("printcaddy.buildPlates." + (projectId || ""));
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(function (n) { return typeof n === "number" && n > 0; }) : [];
    } catch (e) { return []; }
  }

  function inventory() {
    var sc = scene();
    var bed = sc.bed || { width: 220, depth: 220 };
    var width = bed.width || 220, depth = bed.depth || 220;
    var plates = layout(extraSlots(sc.projectId), width, depth);
    var members = plates.map(function () { return []; });
    (sc.shapes || []).forEach(function (shape) {
      if (!shape || shape.hole) return;
      members[nearest(shape.x, shape.z, plates)].push(shape);
    });
    return { name: sc.name || "part", plates: plates, members: members, bed: { width: width, depth: depth } };
  }

  function shiftMesh(mesh, plate) {
    return {
      name: mesh.name,
      faces: mesh.faces,
      vertices: mesh.vertices.map(function (p) { return [p[0] - plate.offsetX, p[1], p[2] - plate.offsetZ]; })
    };
  }

  function meshesOf(shapes, plate) {
    var out = [];
    shapes.forEach(function (shape) {
      if (!root.PrintCADMesh || !root.PrintCADMesh.meshForShape) return;
      try {
        var mesh = root.PrintCADMesh.meshForShape(shape);
        if (!mesh || !mesh.vertices || !mesh.faces || !mesh.faces.length) return;
        mesh.name = mesh.name || shape.name || "part";
        out.push(plate ? shiftMesh(mesh, plate) : mesh);
      } catch (e) { /* sketches and other non-solids have no mesh */ }
    });
    return out;
  }

  function encode(meshes, format) {
    if (format === "obj") return { ext: "obj", type: "text/plain", data: new TextEncoder().encode(objText(meshes)) };
    if (format === "3mf") return { ext: "3mf", type: "model/3mf", data: threeMf(meshes) };
    return { ext: "stl", type: "model/stl", data: stlBytes(meshes) };
  }

  function safe(name) {
    return String(name || "part").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "part";
  }

  function triangles(meshes) {
    return meshes.reduce(function (n, m) { return n + m.faces.length; }, 0);
  }

  var api = { crc32: crc32, zipStore: zipStore, stlBytes: stlBytes, objText: objText, threeMf: threeMf, layout: layout, nearest: nearest, inventory: inventory, encode: encode, meshesOf: meshesOf, triangles: triangles };

  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  var checked = {};
  var panel;

  function download(name, bytes, type) {
    var blob = new Blob([bytes], { type: type || "application/octet-stream" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function wireSvg(meshes) {
    var segs = [], minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    meshes.forEach(function (m) {
      var n = Math.min(m.faces.length, 500);
      for (var i = 0; i < n; i++) {
        var f = m.faces[i], a = m.vertices[f[0]], b = m.vertices[f[1]], c = m.vertices[f[2]];
        [a, b, c].forEach(function (p) {
          minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
          minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
        });
        segs.push([a[0], a[2], b[0], b[2]], [b[0], b[2], c[0], c[2]], [c[0], c[2], a[0], a[2]]);
      }
    });
    if (!segs.length || !isFinite(minX)) return "";
    var pad = 4, w = Math.max(1, maxX - minX), h = Math.max(1, maxZ - minZ);
    var d = segs.slice(0, 1500).map(function (s) {
      return "M" + s[0] + " " + s[1] + "L" + s[2] + " " + s[3];
    }).join("");
    return '<svg data-testid="plate-export-preview" viewBox="' + (minX - pad) + ' ' + (minZ - pad) + ' ' + (w + pad * 2) + ' ' + (h + pad * 2) + '" width="100%" height="120" role="img" aria-label="Top view of the exported plates"><rect x="' + (minX - pad) + '" y="' + (minZ - pad) + '" width="' + (w + pad * 2) + '" height="' + (h + pad * 2) + '" fill="#fff"/><path d="' + d + '" fill="none" stroke="#243040" stroke-width="' + (Math.max(w, h) / 180) + '"/></svg>';
  }

  function render() {
    if (!panel) return;
    var info = inventory();
    var list = panel.querySelector("[data-role='list']");
    list.innerHTML = "";
    info.plates.forEach(function (plate, i) {
      if (checked[plate.number] === undefined) checked[plate.number] = true;
      var count = info.members[i].length;
      var row = document.createElement("label");
      row.className = "pc-plate-row";
      row.innerHTML = '<input type="checkbox" data-plate="' + plate.number + '"' + (checked[plate.number] ? " checked" : "") + '> <span></span>';
      row.querySelector("span").textContent = plate.label + " — " + count + (count === 1 ? " object" : " objects");
      row.querySelector("input").addEventListener("change", function (e) {
        checked[plate.number] = e.target.checked;
        updateGo(info);
      });
      list.appendChild(row);
    });
    updateGo(info);
  }

  function selected(info) {
    return info.plates.map(function (plate, i) {
      return checked[plate.number] ? { plate: plate, shapes: info.members[i] } : null;
    }).filter(Boolean);
  }

  function updateGo(info) {
    var go = panel.querySelector("[data-testid='plate-export-go']");
    var picked = selected(info || inventory());
    var solids = picked.reduce(function (n, p) { return n + p.shapes.length; }, 0);
    go.disabled = picked.length === 0 || solids === 0;
  }

  function setStatus(message, bad) {
    var el = panel.querySelector("[data-role='status']");
    el.textContent = message || "";
    el.dataset.bad = bad ? "1" : "0";
  }

  function exportPlates() {
    var info = inventory();
    var picked = selected(info);
    if (!picked.length) return;
    var format = panel.querySelector("[data-role='format']").value;
    var each = panel.querySelector("input[name='pc-plate-pack']:checked").value === "each";
    var built = picked.map(function (p) {
      return { plate: p.plate, meshes: meshesOf(p.shapes, each ? p.plate : null) };
    }).filter(function (p) { return p.meshes.length; });
    if (!built.length) { setStatus("Nothing on the ticked plates could be meshed.", true); return; }
    var base = safe(info.name);
    if (!each || built.length === 1) {
      var meshes = [];
      built.forEach(function (p) { meshes = meshes.concat(p.meshes); });
      var file = encode(meshes, format);
      var name = base + (built.length === 1 ? "-plate-" + built[0].plate.number : "-plates") + "." + file.ext;
      download(name, file.data, file.type);
      setStatus("Saved " + name + " (" + triangles(meshes) + " triangles).", false);
      panel.querySelector("[data-role='preview']").innerHTML = wireSvg(meshes);
      return;
    }
    var files = built.map(function (p) {
      var file = encode(p.meshes, format);
      return { name: base + "-plate-" + p.plate.number + "." + file.ext, data: file.data, meshes: p.meshes };
    });
    var zip = zipStore(files.map(function (f) { return { name: f.name, data: f.data }; }));
    var zipName = base + "-plates.zip";
    download(zipName, zip, "application/zip");
    var all = [];
    files.forEach(function (f) { all = all.concat(f.meshes); });
    setStatus("Saved " + zipName + " with " + files.length + " files (" + triangles(all) + " triangles).", false);
    panel.querySelector("[data-role='preview']").innerHTML = wireSvg(all);
  }

  function open() {
    if (!panel) mount();
    checked = {};
    panel.hidden = false;
    render();
    setStatus("", false);
    panel.querySelector("[data-role='preview']").innerHTML = "";
  }

  function close() { if (panel) panel.hidden = true; }

  function mount() {
    panel = document.createElement("aside");
    panel.className = "top-action-panel export-action-panel pc-plates-panel";
    panel.dataset.testid = "export-plates-panel";
    panel.hidden = true;
    panel.innerHTML = ''
      + '<header><div class="top-action-heading"><strong>Export plates</strong><span>Objects on the ticked plates</span></div>'
      + '<button type="button" aria-label="Close" data-role="close">×</button></header>'
      + '<div class="top-action-body">'
      + '<div class="pc-plates-pick"><button type="button" class="export-shared-button" data-role="all">Select all</button><button type="button" class="export-shared-button" data-role="none">Select none</button></div>'
      + '<div data-role="list"></div>'
      + '<label class="pc-plate-field">Format <select data-role="format"><option value="stl">STL</option><option value="3mf">3MF</option><option value="obj">OBJ</option></select></label>'
      + '<div class="pc-plate-pack"><label><input type="radio" name="pc-plate-pack" value="combined" checked> One combined file</label>'
      + '<label><input type="radio" name="pc-plate-pack" value="each"> One file per plate (zip)</label></div>'
      + '<p class="pc-plate-note">STL, 3MF and OBJ. STEP, SVG and the project file stay on Export. A combined file keeps each plate where it sits; separate files move each plate to the origin. Grouped holes travel inside their part.</p>'
      + '<div data-role="preview"></div><p class="pc-plate-status" data-role="status"></p>'
      + '</div>'
      + '<div class="export-dialog-footer"><button type="button" class="export-shared-button" data-role="close2">Close</button>'
      + '<button type="button" class="export-primary-button" data-testid="plate-export-go">Export</button></div>';
    document.body.appendChild(panel);
    panel.querySelector("[data-role='close']").addEventListener("click", close);
    panel.querySelector("[data-role='close2']").addEventListener("click", close);
    panel.querySelector("[data-role='all']").addEventListener("click", function () {
      panel.querySelectorAll("[data-plate]").forEach(function (el) { el.checked = true; checked[el.dataset.plate] = true; });
      updateGo();
    });
    panel.querySelector("[data-role='none']").addEventListener("click", function () {
      panel.querySelectorAll("[data-plate]").forEach(function (el) { el.checked = false; checked[el.dataset.plate] = false; });
      updateGo();
    });
    panel.querySelector("[data-testid='plate-export-go']").addEventListener("click", exportPlates);
    if (!document.getElementById("pc-plates-style")) {
      var css = document.createElement("style");
      css.id = "pc-plates-style";
      css.textContent = ".pc-plates-panel{display:flex;flex-direction:column;max-height:calc(100vh - var(--editor-toolbar-height, 120px) - 24px)}.pc-plates-panel .top-action-body{flex:1 1 auto;overflow:auto;padding:10px 14px 12px;display:grid;gap:8px}.pc-plates-panel .export-dialog-footer{flex:none;position:relative}.pc-plates-pick{position:static;display:flex;justify-content:flex-end;gap:8px}.pc-plates-pick .export-shared-button{position:static;display:inline-flex;min-width:0;min-height:30px;align-items:center;justify-content:center;padding:0 10px;border-radius:6px;color:#9f5508;background:#f9f7f2;border:1px solid #ddab78;font-size:12px;font-weight:800;cursor:pointer}.pc-plates-pick .export-shared-button:hover{color:#864706;background:#f6f1e8;border-color:#d0873c}html[data-theme=dark] .pc-plates-pick .export-shared-button{color:#f0d2ad;background:#3a2c1e;border-color:#8a6840}.pc-plate-row{display:flex;align-items:center;gap:8px;font-size:14px;padding:4px 0}.pc-plate-field{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px}.pc-plate-field select{width:120px}.pc-plate-pack{display:grid;gap:4px;font-size:13px}.pc-plate-note,.pc-plate-status{margin:0;font-size:12px;opacity:.8}.pc-plate-status[data-bad='1']{color:#b4441c;opacity:1}.pc-plates-panel [data-role='preview'] svg{display:block;border:1px solid rgba(127,127,127,.35);border-radius:6px;background:#fff}";
      document.head.appendChild(css);
    }
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel && !panel.hidden) close();
  });

  root.PrintCADPlates = { open: open, close: close, inventory: inventory };
})(typeof globalThis !== "undefined" ? globalThis : this);
