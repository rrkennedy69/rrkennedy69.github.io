/* Drop files from the computer onto the 3D workplane to import them.
   Uses the same hidden file input as the Import button, so the formats and
   the failure messages stay the ones the editor already has. */
(function () {
  var ACCEPT = [".stl", ".obj", ".mtl", ".zip", ".3mf", ".step", ".stp", ".svg", ".dxf", ".png", ".jpg", ".jpeg", ".lyl", ".skf"];
  var TYPES = { "image/svg+xml": 1, "image/png": 1, "image/jpeg": 1 };
  var CSS = ".pc-drop{position:absolute;inset:10px;z-index:30;display:flex;align-items:center;justify-content:center;pointer-events:none;border:2px dashed #3d7ab5;border-radius:14px;background:rgba(61,122,181,.14);box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}" +
    ".pc-drop[hidden]{display:none}" +
    ".pc-drop span{background:rgba(255,255,255,.94);color:#1c2836;font:600 14px/1.2 system-ui,sans-serif;padding:8px 16px;border-radius:999px;box-shadow:0 6px 20px rgba(20,40,70,.16)}" +
    "html[data-theme='dark'] .pc-drop{border-color:#9ec1f0;background:rgba(120,168,230,.18);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}" +
    "html[data-theme='dark'] .pc-drop span{background:rgba(22,28,36,.92);color:#e7eef6;box-shadow:0 6px 20px rgba(0,0,0,.35)}";

  function isFileDrag(e) {
    var dt = e.dataTransfer;
    if (!dt || !dt.types) return false;
    for (var i = 0; i < dt.types.length; i++) if (dt.types[i] === "Files") return true;
    return false;
  }
  function hostOf(node) {
    return node && node.closest ? node.closest(".three-workplane-host") : null;
  }
  function overlay(host) {
    var el = host.querySelector(":scope > .pc-drop");
    if (el) return el;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    el = document.createElement("div");
    el.className = "pc-drop";
    el.hidden = true;
    el.setAttribute("role", "status");
    el.innerHTML = "<span>Drop to import</span>";
    host.appendChild(el);
    return el;
  }
  function show(host) {
    if (!host) return;
    overlay(host).hidden = false;
  }
  function hide() {
    var nodes = document.querySelectorAll(".pc-drop");
    for (var i = 0; i < nodes.length; i++) nodes[i].hidden = true;
  }
  function extOf(name) {
    var n = String(name || "").toLowerCase();
    var dot = n.lastIndexOf(".");
    return dot >= 0 ? n.slice(dot) : "";
  }
  function accepted(file) {
    return ACCEPT.indexOf(extOf(file && file.name)) >= 0 || TYPES[(file && file.type || "").toLowerCase()] === 1;
  }
  function importFiles(list) {
    var files = [];
    for (var i = 0; i < list.length; i++) if (accepted(list[i])) files.push(list[i]);
    if (!files.length) return;
    var input = document.querySelector('input.hidden-file-input[multiple][accept*=".stl"]');
    if (!input || typeof DataTransfer === "undefined") return;
    var dt = new DataTransfer();
    files.forEach(function (file) { dt.items.add(file); });
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  if (!document.getElementById("pc-drop-css")) {
    var style = document.createElement("style");
    style.id = "pc-drop-css";
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  document.addEventListener("dragenter", function (e) {
    if (!isFileDrag(e)) return;
    var host = hostOf(e.target);
    if (!host) return;
    e.preventDefault();
    show(host);
  }, true);
  document.addEventListener("dragover", function (e) {
    if (!isFileDrag(e)) return;
    var host = hostOf(e.target);
    if (!host) { hide(); return; }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    show(host);
  }, true);
  document.addEventListener("dragleave", function (e) {
    if (!isFileDrag(e)) return;
    if (hostOf(e.relatedTarget)) return;
    hide();
  }, true);
  document.addEventListener("drop", function (e) {
    if (!isFileDrag(e)) return;
    var host = hostOf(e.target);
    hide();
    if (!host) return;
    e.preventDefault();
    e.stopPropagation();
    try { importFiles(e.dataTransfer.files); } catch (err) {}
  }, true);
  window.addEventListener("blur", hide);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") hide(); });
})();
