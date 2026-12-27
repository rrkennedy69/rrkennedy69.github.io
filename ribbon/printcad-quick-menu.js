/* Version 1.0.18: tap-to-open Quick Menu, full tool catalog, and reorder. */
(function () {
  var PENCIL_KEY = "printcaddy.applePencilQuickMenu";
  var QUICK_KEY = "printcaddy.quickMenu";
  var QUICK_DEFAULT = ["undo", "redo", "delete", "duplicate", "group", "ungroup", "add-shape", "align", "toggle-hidden"];
  var QUICK_TOOLS = [
    { key: "undo", label: "Undo", short: "Undo", group: "Header", icon: "<path d='M9 8H5V4'/><path d='M5 8a7 7 0 1 1 1.4 7.2'/>" },
    { key: "redo", label: "Redo", short: "Redo", group: "Header", icon: "<path d='M15 8h4V4'/><path d='M19 8a7 7 0 1 0-1.4 7.2'/>" },
    { key: "delete", label: "Delete", short: "Delete", group: "Header", icon: "<path d='M5 7h14'/><path d='M9 7V5h6v2'/><path d='M8 7l1 12h6l1-12'/>" },
    { key: "home-dash", label: "Dashboard", short: "Home", group: "Home", icon: "<path d='M4 11.5L12 5l8 6.5'/><path d='M7 10.5V19h10v-8.5'/>" },
    { key: "paste", label: "Paste", short: "Paste", group: "Home", icon: "<path d='M8 5h8v3H8z'/><rect x='6' y='7' width='12' height='13' rx='2'/>" },
    { key: "copy", label: "Copy", short: "Copy", group: "Home", icon: "<rect x='8' y='8' width='11' height='11' rx='2'/><path d='M5 15V6a2 2 0 0 1 2-2h9'/>" },
    { key: "duplicate", label: "Duplicate", short: "Duplicate", group: "Home", icon: "<rect x='8' y='8' width='11' height='11' rx='2'/><path d='M5 16V6a2 2 0 0 1 2-2h10'/>" },
    { key: "outliner", label: "Object list", short: "List", group: "Home", icon: "<path d='M8 7h12M8 12h12M8 17h12'/><circle cx='5' cy='7' r='1'/><circle cx='5' cy='12' r='1'/><circle cx='5' cy='17' r='1'/>" },
    { key: "toggle-hidden", label: "Hide selected", short: "Hide", group: "Home", icon: "<path d='M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z'/><circle cx='12' cy='12' r='2.4'/><path d='M4 4l16 16'/>" },
    { key: "send-to-graveyard", label: "Send to Graveyard", short: "Bury", group: "Home", icon: "<path d='M11 20v-7a4.5 4.5 0 0 1 9 0v7'/><path d='M3 20h18'/><path d='M6 4v10M3 11l3 3 3-3'/>" },
    { key: "graveyard", label: "Graveyard", short: "Graves", group: "Home", icon: "<path d='M6.5 20v-9a5.5 5.5 0 0 1 11 0v9'/><path d='M3 20h18'/><path d='M12 9v6M9.8 11.2h4.4'/>" },
    { key: "visibility-options", label: "Visibility", short: "View", group: "Home", icon: "<path d='M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z'/><circle cx='12' cy='12' r='2.4'/>" },
    { key: "group", label: "Group", short: "Group", group: "Home", icon: "<rect x='4' y='4' width='7' height='7' rx='1.4'/><rect x='13' y='13' width='7' height='7' rx='1.4'/><path d='M11 7.5h2.5V10'/>" },
    { key: "bundle", label: "Bundle", short: "Bundle", group: "Home", icon: "<rect x='5' y='8' width='14' height='11' rx='2'/><path d='M8 8V6h8v2'/>" },
    { key: "ungroup", label: "Ungroup", short: "Ungroup", group: "Home", icon: "<rect x='4' y='4' width='7' height='7' rx='1.4'/><rect x='13' y='13' width='7' height='7' rx='1.4'/>" },
    { key: "command-search", label: "Search", short: "Search", group: "Home", icon: "<circle cx='11' cy='11' r='6'/><path d='M16 16l4 4'/>" },
    { key: "guide", label: "Guide", short: "Guide", group: "Home", icon: "<path d='M6 5h9a3 3 0 0 1 3 3v11H9a3 3 0 0 0-3 3V5z'/><path d='M6 19a3 3 0 0 1 3-3h9'/>" },
    { key: "shortcuts", label: "Shortcuts", short: "Keys", group: "Home", icon: "<rect x='3' y='7' width='18' height='10' rx='2'/><path d='M7 12h2M11 12h2M15 12h2'/>" },
    { key: "interactive-help", label: "Help", short: "Help", group: "Home", icon: "<circle cx='12' cy='12' r='8'/><path d='M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.8.4-1.4 1-1.4 1.9'/><circle cx='12' cy='16.5' r='0.7'/>" },
    { key: "ai", label: "AI", short: "AI", group: "Home", icon: "<path d='M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z'/>" },
    { key: "add-shape", label: "Add shape", short: "Add", group: "Create", icon: "<rect x='5' y='5' width='14' height='14' rx='2'/><path d='M12 9v6M9 12h6'/>" },
    { key: "shape:Box", label: "Box", short: "Box", group: "Create", icon: "<rect x='4' y='4' width='16' height='16'/>" },
    { key: "shape:Rounded Box", label: "Rounded Box", short: "Round", group: "Create", icon: "<rect x='4' y='4' width='16' height='16' rx='4'/>" },
    { key: "shape:Cylinder", label: "Cylinder", short: "Cylinder", group: "Create", icon: "<ellipse cx='12' cy='6' rx='7' ry='3'/><path d='M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6'/>" },
    { key: "shape:Sphere", label: "Sphere", short: "Sphere", group: "Create", icon: "<circle cx='12' cy='12' r='8'/><ellipse cx='12' cy='12' rx='8' ry='3'/>" },
    { key: "shape:Cone", label: "Cone", short: "Cone", group: "Create", icon: "<ellipse cx='12' cy='18' rx='7' ry='2.5'/><path d='M5 18 L12 4 L19 18'/>" },
    { key: "shape:Torus", label: "Torus", short: "Torus", group: "Create", icon: "<ellipse cx='12' cy='12' rx='8' ry='3.2'/><ellipse cx='12' cy='12' rx='3' ry='1.2'/>" },
    { key: "sketch-mode", label: "Sketch", short: "Sketch", group: "Create", icon: "<path d='M4 16l8-8 4 4-8 8H4v-4z'/><path d='M12 8l3-3 4 4-3 3'/>" },
    { key: "loftSketches", label: "Loft sketches", short: "Loft", group: "Create", icon: "<path d='M5 16c3-8 11-8 14 0'/><path d='M7 8c2 4 8 4 10 0'/>" },
    { key: "shape:Counterbore", label: "Counterbore", short: "Cbore", group: "Create", icon: "<circle cx='12' cy='12' r='4'/><circle cx='12' cy='12' r='8'/>" },
    { key: "shape:Countersink", label: "Countersink", short: "Csink", group: "Create", icon: "<path d='M4 16 L12 6 L20 16'/><path d='M8 16h8'/>" },
    { key: "shape:Thread", label: "Thread", short: "Thread", group: "Create", icon: "<path d='M8 4h8M7 8h10M8 12h8M7 16h10M8 20h8'/>" },
    { key: "shape:Spring", label: "Spring", short: "Spring", group: "Create", icon: "<path d='M8 4c6 2 6 4 0 6s-6 4 0 6 6 4 0 6'/>" },
    { key: "shape:Text", label: "Text", short: "Text", group: "Create", icon: "<path d='M5 6h14M12 6v12M8 18h8'/>" },
    { key: "shape:Name tag", label: "Name tag", short: "Name", group: "Create", icon: "<rect x='3' y='7' width='18' height='12' rx='2'/><path d='M8 7v-2h8v2'/>" },
    { key: "shape:Icon tag", label: "Icon tag", short: "Icon", group: "Create", icon: "<rect x='4' y='4' width='16' height='16' rx='2'/><circle cx='12' cy='12' r='3'/>" },
    { key: "shape:QR code", label: "QR code", short: "QR", group: "Create", icon: "<path d='M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z'/>" },
    { key: "mirror", label: "Mirror", short: "Mirror", group: "Modify", icon: "<path d='M12 4v16'/><path d='M8 8L4 12l4 4'/><path d='M16 8l4 4-4 4'/>" },
    { key: "pivot", label: "Pivot", short: "Pivot", group: "Modify", icon: "<circle cx='12' cy='12' r='2'/><path d='M12 4v4M12 16v4M4 12h4M16 12h4'/>" },
    { key: "array", label: "Pattern", short: "Pattern", group: "Modify", icon: "<rect x='4' y='4' width='6' height='6'/><rect x='14' y='4' width='6' height='6'/><rect x='4' y='14' width='6' height='6'/><rect x='14' y='14' width='6' height='6'/>" },
    { key: "holePattern", label: "Hole pattern", short: "Holes", group: "Modify", icon: "<circle cx='7' cy='7' r='2.2'/><circle cx='17' cy='7' r='2.2'/><circle cx='7' cy='17' r='2.2'/><circle cx='17' cy='17' r='2.2'/>" },
    { key: "faceTool", label: "Face", short: "Face", group: "Modify", icon: "<path d='M5 8l7-4 7 4v8l-7 4-7-4z'/>" },
    { key: "split", label: "Split", short: "Split", group: "Modify", icon: "<path d='M12 4v16'/><path d='M5 8h5M14 16h5'/>" },
    { key: "flexi", label: "Flexi joints", short: "Flexi", group: "Modify", icon: "<path d='M4 12h4l2-4 4 8 2-4h4'/>" },
    { key: "cookieCutter", label: "Cookie cutter", short: "Cutter", group: "Modify", icon: "<circle cx='12' cy='12' r='7'/><path d='M8 12h8'/>" },
    { key: "chamfer", label: "Chamfer", short: "Chamfer", group: "Modify", icon: "<path d='M5 19V9l6-4h8v14z'/>" },
    { key: "fillet", label: "Fillet", short: "Fillet", group: "Modify", icon: "<path d='M5 19V11a6 6 0 0 1 6-6h8'/>" },
    { key: "hollow", label: "Hollow", short: "Hollow", group: "Modify", icon: "<rect x='4' y='4' width='16' height='16' rx='2'/><rect x='8' y='8' width='8' height='8' rx='1'/>" },
    { key: "offset", label: "Offset", short: "Offset", group: "Modify", icon: "<rect x='7' y='7' width='10' height='10'/><rect x='4' y='4' width='16' height='16'/>" },
    { key: "deleteFace", label: "Delete face", short: "Face-", group: "Modify", icon: "<path d='M5 8l7-4 7 4v8l-7 4-7-4z'/><path d='M9 9l6 6M15 9l-6 6'/>" },
    { key: "simplify", label: "Simplify", short: "Simple", group: "Modify", icon: "<path d='M5 16l4-8 4 5 6-9'/>" },
    { key: "surfaceTexture", label: "Texture", short: "Texture", group: "Modify", icon: "<path d='M5 7h14M5 12h14M5 17h14'/>" },
    { key: "align", label: "Align", short: "Align", group: "Arrange", icon: "<path d='M4 6h16M4 12h10M4 18h13'/>" },
    { key: "snap", label: "Snap to grid", short: "Snap", group: "Arrange", icon: "<path d='M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4z'/>" },
    { key: "drop", label: "Drop", short: "Drop", group: "Arrange", icon: "<path d='M12 4v12'/><path d='M8 12l4 4 4-4'/><path d='M5 20h14'/>" },
    { key: "layFlat", label: "Lay flat", short: "Lay flat", group: "Arrange", icon: "<path d='M4 16h16'/><path d='M7 16l5-9 5 9'/>" },
    { key: "mateFaces", label: "Align faces", short: "Faces", group: "Arrange", icon: "<path d='M5 7h6v10H5zM13 7h6v10h-6z'/>" },
    { key: "center", label: "Center", short: "Center", group: "Arrange", icon: "<circle cx='12' cy='12' r='3'/><path d='M12 4v3M12 17v3M4 12h3M17 12h3'/>" },
    { key: "intersect", label: "Intersect", short: "Join", group: "Arrange", icon: "<circle cx='9' cy='12' r='5'/><circle cx='15' cy='12' r='5'/>" },
    { key: "cutOut", label: "Cut out", short: "Cut", group: "Arrange", icon: "<rect x='4' y='6' width='10' height='12'/><path d='M14 9h6v9h-8'/>" },
    { key: "hull", label: "Hull", short: "Hull", group: "Arrange", icon: "<path d='M5 16l3-9 5 3 6-4v10z'/>" },
    { key: "intersect-preview", label: "Common part", short: "Common", group: "Arrange", icon: "<circle cx='9' cy='12' r='5'/><circle cx='15' cy='12' r='5'/><path d='M12 8.2a5 5 0 0 1 0 7.6'/>" },
    { key: "collision", label: "Collision", short: "Hit", group: "View", icon: "<path d='M12 4l8 14H4z'/><path d='M12 10v4'/><circle cx='12' cy='16.2' r='0.6'/>" },
    { key: "gravity", label: "Gravity", short: "Gravity", group: "View", icon: "<path d='M12 4v12'/><path d='M8 12l4 4 4-4'/><path d='M6 20h12'/>" },
    { key: "add-plate", label: "Add plate", short: "Plate", group: "View", icon: "<rect x='4' y='8' width='16' height='10' rx='1'/><path d='M12 4v4'/>" },
    { key: "fullscreen", label: "Full screen", short: "Full", group: "View", icon: "<path d='M5 9V5h4M15 5h4v4M19 15v4h-4M9 19H5v-4'/>" },
    { key: "settings", label: "Settings", short: "Settings", group: "View", icon: "<circle cx='12' cy='12' r='3'/><path d='M12 4v2M12 18v2M4 12h2M18 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4'/>" },
    { key: "import", label: "Import", short: "Import", group: "Manage", icon: "<path d='M12 4v10'/><path d='M8 10l4 4 4-4'/><path d='M5 19h14'/>" },
    { key: "export", label: "Export", short: "Export", group: "Manage", icon: "<path d='M12 14V4'/><path d='M8 8l4-4 4 4'/><path d='M5 19h14'/>" },
    { key: "exportPlates", label: "Plates", short: "Plates", group: "Manage", icon: "<rect x='4' y='5' width='7' height='6'/><rect x='13' y='5' width='7' height='6'/><rect x='4' y='13' width='7' height='6'/><rect x='13' y='13' width='7' height='6'/>" },
    { key: "attachments", label: "Attachments", short: "Files", group: "Manage", icon: "<path d='M8 12.5l6.2-6.2a3 3 0 0 1 4.2 4.2L11 18a4 4 0 0 1-5.6-5.6L13 5'/>" },
    { key: "flatPattern", label: "Flat pattern", short: "Flat", group: "Manage", icon: "<path d='M4 8l8-4 8 4-8 4z'/><path d='M4 8v8l8 4 8-4V8'/>" },
    { key: "dimDrawing", label: "Drawing", short: "Draw", group: "Manage", icon: "<rect x='4' y='5' width='16' height='14' rx='1'/><path d='M8 15l3-4 2 2 3-4'/>" },
    { key: "slice", label: "Slice", short: "Slice", group: "Manage", icon: "<path d='M4 8h16M4 12h16M4 16h16'/>" },
    { key: "layers", label: "Layers", short: "Layers", group: "Manage", icon: "<path d='M12 4l8 4-8 4-8-4z'/><path d='M4 12l8 4 8-4'/><path d='M4 16l8 4 8-4'/>" },
    { key: "bambu", label: "To Bambu", short: "Bambu", group: "Manage", icon: "<rect x='5' y='5' width='14' height='14' rx='2'/><path d='M9 12h6M12 9v6'/>" },
    { key: "note", label: "Note", short: "Note", group: "Manage", icon: "<path d='M7 4h8l4 4v12H7z'/><path d='M15 4v4h4'/>" }
  ];
  var QUICK_LABELS = {};
  var QUICK_SHORT = {};
  var QUICK_ICONS = { more: "<circle cx='6' cy='12' r='1.5'/><circle cx='12' cy='12' r='1.5'/><circle cx='18' cy='12' r='1.5'/>" };
  var QUICK_GROUPS = [];
  QUICK_TOOLS.forEach(function (tool) {
    QUICK_LABELS[tool.key] = tool.label;
    QUICK_SHORT[tool.key] = tool.short;
    QUICK_ICONS[tool.key] = tool.icon;
    var group = QUICK_GROUPS.filter(function (g) { return g.name === tool.group; })[0];
    if (!group) {
      group = { name: tool.group, keys: [] };
      QUICK_GROUPS.push(group);
    }
    group.keys.push(tool.key);
  });
  function arcMax() {
    return window.innerWidth < 1100 ? 7 : 8;
  }
  var langPage = false;
  var pencilPage = false;
  var menuOpen = false;
  var moreOpen = false;
  var overflowKeys = [];

  function pencilOn() {
    try { return localStorage.getItem(PENCIL_KEY) === "1"; } catch (e) { return false; }
  }
  function setPencil(on) {
    try { localStorage.setItem(PENCIL_KEY, on ? "1" : "0"); } catch (e) {}
    document.documentElement.dataset.pcPencil = on ? "1" : "0";
    syncHold();
  }
  function readQuick() {
    try {
      var raw = JSON.parse(localStorage.getItem(QUICK_KEY) || "null");
      if (Array.isArray(raw) && raw.length) {
        var seen = {};
        return raw.filter(function (key) {
          if (!QUICK_LABELS[key] || seen[key]) return false;
          seen[key] = true;
          return true;
        });
      }
    } catch (e) {}
    return QUICK_DEFAULT.slice();
  }
  function writeQuick(keys) {
    try { localStorage.setItem(QUICK_KEY, JSON.stringify(keys)); } catch (e) {}
    renderQuickPicker();
    renderMenuItems();
  }
  function moveQuick(key, dir) {
    var keys = readQuick();
    var at = keys.indexOf(key);
    var to = at + dir;
    if (at < 0 || to < 0 || to >= keys.length) return;
    keys.splice(at, 1);
    keys.splice(to, 0, key);
    writeQuick(keys);
  }

  function sourceButton(key) {
    var header = document.querySelector('.pc-header-history [data-pc-history="' + key + '"]');
    if (header) return header;
    var nodes = document.querySelectorAll("[data-pc-key]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].dataset.pcKey === key) return nodes[i];
    }
    var want = QUICK_LABELS[key];
    if (!want) return null;
    var buttons = document.querySelectorAll("button");
    for (var j = 0; j < buttons.length; j++) {
      var text = (buttons[j].getAttribute("aria-label") || buttons[j].textContent || "").trim();
      if (text === want) return buttons[j];
    }
    return null;
  }
  function fire(key) {
    var btn = sourceButton(key);
    if (btn && !btn.disabled && btn.getAttribute("aria-disabled") !== "true") btn.click();
  }

  function ensureHold() {
    var btn = document.querySelector(".pc-quick-hold");
    if (btn) return btn;
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pc-quick-hold";
    btn.setAttribute("aria-label", "Quick Menu");
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("data-testid", "quick-hold");
    btn.textContent = "";
    document.body.appendChild(btn);
    btn.addEventListener("pointerdown", function (e) {
      if (!pencilOn()) return;
      e.preventDefault();
    });
    btn.addEventListener("click", function (e) {
      if (!pencilOn()) return;
      e.preventDefault();
      e.stopPropagation();
      if (menuOpen) closeMenu();
      else openMenu();
    });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    return btn;
  }
  function syncHold() {
    var editor = document.querySelector(".secondary-toolbar, .printcaddy-editor, .workplane-stage");
    document.documentElement.dataset.pcPencil = pencilOn() ? "1" : "0";
    if (!editor) {
      var stale = document.querySelector(".pc-quick-hold");
      if (stale) stale.remove();
      return;
    }
    var btn = ensureHold();
    var on = pencilOn();
    btn.hidden = !on;
    btn.setAttribute("aria-pressed", menuOpen ? "true" : "false");
    placeHold();
  }
  function placeHold() {
    var btn = document.querySelector(".pc-quick-hold");
    if (!btn || btn.hidden) return;
    var rail = document.querySelector(".camera-controls");
    var foot = document.querySelector("footer");
    var left = 64;
    if (rail) left = Math.round(rail.getBoundingClientRect().right + 12);
    var bottom = 52;
    if (foot) bottom = Math.round(window.innerHeight - foot.getBoundingClientRect().top + 12);
    btn.style.left = left + "px";
    btn.style.bottom = bottom + "px";
  }

  function svgIcon(key) {
    return '<svg viewBox="0 0 24 24" width="27" height="27" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' + (QUICK_ICONS[key] || QUICK_ICONS.more) + "</svg>";
  }
  function polar(cx, cy, r, theta) {
    return { x: cx + r * Math.cos(theta), y: cy + r * Math.sin(theta) };
  }
  function splitArc(keys) {
    var max = arcMax();
    if (keys.length <= max) return { slots: keys.slice(), overflow: [] };
    return { slots: keys.slice(0, max - 1), overflow: keys.slice(max - 1) };
  }
  function arcGeom(count) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var sweep = (vw < 1100 ? 90 : 94) * Math.PI / 180;
    var minSpacing = count >= 7 ? 68 : 76;
    var radius = Math.round(Math.max(
      Math.min(vw, vh) * 0.30,
      ((Math.max(count, 2) - 1) * minSpacing) / sweep
    ));
    var leftBound = 24;
    var rightBound = vw - 24;
    var rail = document.querySelector(".camera-controls");
    var inspector = document.querySelector(".shape-inspector");
    if (rail) leftBound = Math.max(leftBound, Math.round(rail.getBoundingClientRect().right + 12));
    if (inspector) {
      var ib = inspector.getBoundingClientRect();
      if (ib.width > 40 && ib.left > vw / 2) rightBound = Math.min(rightBound, Math.round(ib.left - 12));
    }
    var maxHalf = Math.max(120, Math.min(vw / 2 - leftBound, rightBound - vw / 2));
    var maxRadius = Math.floor((maxHalf * 2) / (2 * Math.sin(sweep / 2) + 0.22));
    radius = Math.max(168, Math.min(radius, maxRadius, 340));
    var stroke = vw < 1100 ? 104 : 112;
    var shadow = 48;
    var pad = Math.ceil(stroke / 2 + shadow);
    var start = -Math.PI / 2 - sweep / 2;
    var end = -Math.PI / 2 + sweep / 2;
    var left = polar(0, 0, radius, start);
    var right = polar(0, 0, radius, end);
    var peak = polar(0, 0, radius, -Math.PI / 2);
    var minX = Math.min(left.x, right.x, peak.x) - pad;
    var maxX = Math.max(left.x, right.x, peak.x) + pad;
    var minY = Math.min(left.y, right.y, peak.y) - pad;
    var maxY = Math.max(left.y, right.y, peak.y) + pad + 8;
    return {
      sweep: sweep,
      radius: radius,
      stroke: stroke,
      start: start,
      end: end,
      count: count,
      width: Math.ceil(maxX - minX),
      height: Math.ceil(maxY - minY),
      cx: -minX,
      cy: -minY
    };
  }
  function slotPoint(geom, index, total) {
    var t = total <= 1 ? 0.5 : index / (total - 1);
    var theta = geom.start + (geom.end - geom.start) * t;
    return polar(geom.cx, geom.cy, geom.radius, theta);
  }
  function arcPath(geom) {
    var a = polar(geom.cx, geom.cy, geom.radius, geom.start);
    var b = polar(geom.cx, geom.cy, geom.radius, geom.end);
    return "M " + a.x.toFixed(2) + " " + a.y.toFixed(2) + " A " + geom.radius + " " + geom.radius + " 0 0 1 " + b.x.toFixed(2) + " " + b.y.toFixed(2);
  }
  function bindSlot(btn, key) {
    btn.addEventListener("pointerdown", function (e) {
      e.stopPropagation();
      btn.classList.add("is-active");
    });
    btn.addEventListener("pointerup", function () { btn.classList.remove("is-active"); });
    btn.addEventListener("pointercancel", function () { btn.classList.remove("is-active"); });
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      fire(key);
      closeMenu();
    });
  }
  function makeSlot(key, more) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pc-quick-slot";
    btn.setAttribute("role", "menuitem");
    btn.tabIndex = 0;
    if (more) {
      btn.dataset.pcQuick = "more";
      btn.setAttribute("aria-label", "More");
      btn.setAttribute("aria-haspopup", "menu");
      btn.setAttribute("aria-expanded", moreOpen ? "true" : "false");
      btn.innerHTML = svgIcon("more") + "<span>More</span>";
      btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        moreOpen = !moreOpen;
        renderMenuItems();
      });
      return btn;
    }
    btn.dataset.pcQuick = key;
    btn.setAttribute("aria-label", QUICK_LABELS[key] || key);
    btn.innerHTML = svgIcon(key) + "<span>" + (QUICK_SHORT[key] || QUICK_LABELS[key] || key) + "</span>";
    bindSlot(btn, key);
    return btn;
  }
  function ensureMenu() {
    var menu = document.querySelector(".pc-quick-menu");
    if (menu) return menu;
    var backdrop = document.createElement("div");
    backdrop.className = "pc-quick-backdrop";
    backdrop.setAttribute("data-testid", "quick-scrim");
    document.body.appendChild(backdrop);
    backdrop.addEventListener("pointerdown", function (e) {
      if (!menuOpen) return;
      e.preventDefault();
      closeMenu();
    });
    menu = document.createElement("div");
    menu.className = "pc-quick-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Quick Menu");
    menu.setAttribute("data-testid", "quick-menu");
    menu.tabIndex = -1;
    document.body.appendChild(menu);
    menu.addEventListener("keydown", function (e) {
      var slots = Array.prototype.slice.call(menu.querySelectorAll(".pc-quick-slot"));
      if (!slots.length) return;
      var at = slots.indexOf(document.activeElement);
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        slots[(at + 1 + slots.length) % slots.length].focus();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        slots[(at - 1 + slots.length) % slots.length].focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        slots[0].focus();
      } else if (e.key === "End") {
        e.preventDefault();
        slots[slots.length - 1].focus();
      }
    });
    renderMenuItems();
    return menu;
  }
  function renderMenuItems() {
    var menu = document.querySelector(".pc-quick-menu");
    if (!menu) return;
    var split = splitArc(readQuick());
    overflowKeys = split.overflow;
    var slotKeys = split.slots.slice();
    var hasMore = overflowKeys.length > 0;
    if (hasMore) slotKeys.push("more");
    var geom = arcGeom(slotKeys.length);
    var d = arcPath(geom);
    menu.style.width = geom.width + "px";
    menu.style.height = geom.height + "px";
    menu.dataset.arcSweep = String(Math.round(geom.sweep * 180 / Math.PI));
    menu.dataset.arcRadius = String(geom.radius);
    menu.dataset.arcCx = String(geom.cx);
    menu.dataset.arcCy = String(geom.cy);
    menu.dataset.arcStroke = String(geom.stroke);
    menu.innerHTML = "";
    var glass = document.createElement("div");
    glass.className = "pc-quick-arc-glass";
    var mask = "url(\"data:image/svg+xml;utf8," + encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' width='" + geom.width + "' height='" + geom.height + "' viewBox='0 0 " + geom.width + " " + geom.height + "' overflow='visible'><path d='" + d + "' fill='none' stroke='white' stroke-width='" + geom.stroke + "' stroke-linecap='round'/></svg>"
    ) + "\")";
    glass.style.webkitMaskImage = mask;
    glass.style.maskImage = mask;
    glass.style.webkitMaskRepeat = "no-repeat";
    glass.style.maskRepeat = "no-repeat";
    glass.style.webkitMaskSize = "100% 100%";
    glass.style.maskSize = "100% 100%";
    menu.appendChild(glass);
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "pc-quick-arc");
    svg.setAttribute("viewBox", "0 0 " + geom.width + " " + geom.height);
    svg.setAttribute("overflow", "visible");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("data-testid", "quick-arc");
    var track = document.createElementNS("http://www.w3.org/2000/svg", "path");
    track.setAttribute("class", "pc-quick-arc-track");
    track.setAttribute("d", d);
    track.setAttribute("fill", "none");
    track.setAttribute("stroke", "transparent");
    track.setAttribute("stroke-width", String(geom.stroke));
    track.setAttribute("stroke-linecap", "round");
    svg.appendChild(track);
    menu.appendChild(svg);
    slotKeys.forEach(function (key, index) {
      var btn = makeSlot(key, key === "more");
      var pt = slotPoint(geom, index, slotKeys.length);
      btn.style.left = pt.x + "px";
      btn.style.top = pt.y + "px";
      btn.dataset.arcX = String(Math.round(pt.x));
      btn.dataset.arcY = String(Math.round(pt.y));
      menu.appendChild(btn);
    });
    var overflow = document.createElement("div");
    overflow.className = "pc-quick-overflow" + (moreOpen && hasMore ? " is-open" : "");
    overflow.setAttribute("role", "menu");
    overflow.setAttribute("aria-label", "More Quick Menu actions");
    overflow.setAttribute("data-testid", "quick-more");
    if (hasMore) {
      var morePt = slotPoint(geom, slotKeys.length - 1, slotKeys.length);
      overflow.style.left = Math.min(geom.width - 156, Math.max(8, morePt.x - 40)) + "px";
      overflow.style.top = Math.min(geom.height - 8, morePt.y + 42) + "px";
    }
    overflowKeys.forEach(function (key) {
      var item = document.createElement("button");
      item.type = "button";
      item.className = "pc-quick-overflow-item";
      item.dataset.pcQuick = key;
      item.setAttribute("role", "menuitem");
      item.setAttribute("aria-label", QUICK_LABELS[key] || key);
      item.innerHTML = svgIcon(key) + "<span>" + (QUICK_LABELS[key] || key) + "</span>";
      bindSlot(item, key);
      overflow.appendChild(item);
    });
    menu.appendChild(overflow);
  }
  function openMenu() {
    var menu = ensureMenu();
    var backdrop = document.querySelector(".pc-quick-backdrop");
    moreOpen = false;
    renderMenuItems();
    menu.classList.remove("is-closing");
    menu.classList.add("is-open");
    if (backdrop) backdrop.classList.add("is-open");
    menuOpen = true;
    var hold = document.querySelector(".pc-quick-hold");
    if (hold) hold.setAttribute("aria-pressed", "true");
    try { menu.focus({ preventScroll: true }); } catch (e) { menu.focus(); }
  }
  function closeMenu() {
    var menu = document.querySelector(".pc-quick-menu");
    var backdrop = document.querySelector(".pc-quick-backdrop");
    var hold = document.querySelector(".pc-quick-hold");
    moreOpen = false;
    if (hold) hold.setAttribute("aria-pressed", "false");
    if (!menu || !menuOpen) {
      if (menu) menu.classList.remove("is-open", "is-closing");
      if (backdrop) backdrop.classList.remove("is-open");
      menuOpen = false;
      return;
    }
    menu.classList.remove("is-open");
    menu.classList.add("is-closing");
    if (backdrop) backdrop.classList.remove("is-open");
    menuOpen = false;
    setTimeout(function () { if (menu) menu.classList.remove("is-closing"); }, 180);
  }

  var LANGUAGES = [
    ["en", "English"], ["cs", "Čeština"], ["da", "Dansk"], ["de", "Deutsch"], ["es", "Español"],
    ["fr", "Français"], ["it", "Italiano"], ["hu", "Magyar"], ["nl", "Nederlands"], ["pl", "Polski"],
    ["pt-pt", "Português de Portugal"], ["pt-br", "Português do Brasil"], ["sl", "Slovenščina"],
    ["tr", "Türkçe"], ["ru", "Русский"], ["ar", "العربية"], ["ja", "日本語"], ["zh-cn", "简体中文"], ["zh-tw", "繁體中文"]
  ];
  function currentLanguage() {
    try { return localStorage.getItem("layerling.language") || "en"; } catch (e) { return "en"; }
  }
  function languageItems() {
    var current = currentLanguage();
    return LANGUAGES.map(function (pair) {
      return { lang: pair[0], label: pair[1], checked: pair[0] === current };
    });
  }
  function chooseLanguage(lang) {
    var sw = document.querySelector(".language-switch");
    var btn = sw && sw.querySelector("button");
    if (!btn) {
      try { localStorage.setItem("layerling.language", lang); } catch (e) {}
      location.reload();
      return;
    }
    sw.style.setProperty("pointer-events", "auto", "important");
    if (btn.getAttribute("aria-expanded") !== "true") btn.click();
    var tries = 0;
    var timer = setInterval(function () {
      var item = document.querySelector('.language-dropdown-menu [role="menuitemradio"][lang="' + lang + '"]');
      tries++;
      if (item) {
        clearInterval(timer);
        item.click();
        sw.style.removeProperty("pointer-events");
        setTimeout(renderLanguagePage, 80);
      } else if (tries > 20) {
        clearInterval(timer);
        sw.style.removeProperty("pointer-events");
      }
    }, 30);
  }

  function clearCustomPages(modal) {
    langPage = false;
    pencilPage = false;
    if (!modal) return;
    delete modal.dataset.pcLangPage;
    delete modal.dataset.pcPencilPage;
  }
  function markNav(nav, active) {
    Array.prototype.forEach.call(nav.querySelectorAll("button"), function (b) {
      var on = b === active;
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }
  function addNav(nav, attr, label, onClick) {
    if (nav.querySelector("[" + attr + "]")) return nav.querySelector("[" + attr + "]");
    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute(attr, "1");
    btn.innerHTML = "<i class=\"pc-nav-ico\" aria-hidden=\"true\"></i><span></span>";
    btn.querySelector("span").textContent = label;
    btn.addEventListener("click", onClick);
    (nav.querySelector('[data-pc-nav-slot="' + (attr === "data-pc-lang-nav" ? "language" : "pencil") + '"]') || nav).appendChild(btn);
    return btn;
  }
  function renderLanguagePage() {
    var page = document.querySelector(".pc-language-page");
    if (!page) return;
    var list = page.querySelector(".pc-language-list");
    list.innerHTML = "";
    languageItems().forEach(function (item) {
      var row = document.createElement("button");
      row.type = "button";
      row.className = "pc-language-row";
      row.dataset.pcLang = item.lang;
      row.setAttribute("role", "radio");
      row.setAttribute("aria-checked", item.checked ? "true" : "false");
      row.innerHTML = "<span>" + item.label + "</span><i aria-hidden=\"true\"></i>";
      row.addEventListener("click", function () { chooseLanguage(item.lang); });
      list.appendChild(row);
    });
  }
  function renderQuickPicker() {
    var page = document.querySelector(".pc-pencil-page");
    if (!page) return;
    var toggle = page.querySelector("[data-pc-pencil-toggle]");
    if (toggle) toggle.checked = pencilOn();
    var order = page.querySelector(".pc-quick-order");
    var list = page.querySelector(".pc-quick-tools-list");
    var query = ((page.querySelector(".pc-quick-tools-search") || {}).value || "").trim().toLowerCase();
    var selected = readQuick();
    if (order) {
      order.innerHTML = "";
      selected.forEach(function (key, index) {
        var row = document.createElement("div");
        row.className = "pc-quick-order-row";
        row.dataset.pcQuickOrder = key;
        row.innerHTML = "<span>" + (QUICK_LABELS[key] || key) + "</span>";
        var up = document.createElement("button");
        up.type = "button";
        up.dataset.pcQuickMove = "up";
        up.setAttribute("aria-label", "Move " + (QUICK_LABELS[key] || key) + " up");
        up.textContent = "Up";
        up.disabled = index === 0;
        up.addEventListener("click", function () { moveQuick(key, -1); });
        var down = document.createElement("button");
        down.type = "button";
        down.dataset.pcQuickMove = "down";
        down.setAttribute("aria-label", "Move " + (QUICK_LABELS[key] || key) + " down");
        down.textContent = "Down";
        down.disabled = index === selected.length - 1;
        down.addEventListener("click", function () { moveQuick(key, 1); });
        row.appendChild(up);
        row.appendChild(down);
        order.appendChild(row);
      });
    }
    list.innerHTML = "";
    QUICK_GROUPS.forEach(function (group) {
      var keys = group.keys.filter(function (key) {
        return !query || (QUICK_LABELS[key] || key).toLowerCase().indexOf(query) >= 0 || key.toLowerCase().indexOf(query) >= 0;
      });
      if (!keys.length) return;
      var head = document.createElement("div");
      head.className = "pc-quick-tools-group";
      head.textContent = group.name;
      list.appendChild(head);
      keys.forEach(function (key) {
        var row = document.createElement("button");
        row.type = "button";
        row.className = "pc-quick-tools-row";
        row.dataset.pcQuickTool = key;
        row.setAttribute("aria-pressed", selected.indexOf(key) >= 0 ? "true" : "false");
        row.innerHTML = "<span>" + (QUICK_LABELS[key] || key) + "</span><i aria-hidden=\"true\"></i>";
        row.addEventListener("click", function () {
          var next = readQuick();
          var at = next.indexOf(key);
          if (at >= 0) next.splice(at, 1);
          else next.push(key);
          writeQuick(next);
        });
        list.appendChild(row);
      });
    });
  }
  function ensureSettings(modal) {
    var nav = modal.querySelector(".workspace-settings-nav");
    var content = modal.querySelector(".workspace-modal-content");
    if (!nav || !content) return;
    addNav(nav, "data-pc-lang-nav", "Language", function (e) {
      e.preventDefault();
      langPage = true;
      pencilPage = false;
      modal.dataset.pcLangPage = "1";
      delete modal.dataset.pcPencilPage;
      delete modal.dataset.pcHeaderPage;
      markNav(nav, e.currentTarget);
      renderLanguagePage();
    });
    addNav(nav, "data-pc-pencil-nav", "Quick Menu", function (e) {
      e.preventDefault();
      pencilPage = true;
      langPage = false;
      modal.dataset.pcPencilPage = "1";
      delete modal.dataset.pcLangPage;
      delete modal.dataset.pcHeaderPage;
      markNav(nav, e.currentTarget);
      renderQuickPicker();
    });
    if (!nav.__pcCustomWatch) {
      nav.__pcCustomWatch = true;
      nav.addEventListener("click", function (e) {
        var btn = e.target.closest && e.target.closest("button");
        if (!btn) return;
        if (btn.hasAttribute("data-pc-lang-nav") || btn.hasAttribute("data-pc-pencil-nav")) return;
        clearCustomPages(modal);
        if (!btn.hasAttribute("data-pc-header-nav")) markNav(nav, btn); // also when it was the open page all along
      });
    }
    if (!content.querySelector(".pc-language-page")) {
      var lang = document.createElement("section");
      lang.className = "pc-language-page";
      lang.innerHTML = '<div class="workspace-section-heading"><strong>Language</strong><span>Choose the language for PrintCaddy.</span></div><div class="pc-language-list" role="radiogroup" aria-label="Language"></div>';
      content.appendChild(lang);
    }
    if (!content.querySelector(".pc-pencil-page")) {
      var pencil = document.createElement("section");
      pencil.className = "pc-pencil-page";
      pencil.innerHTML = '<div class="workspace-section-heading"><strong>Quick Menu</strong><span>For the Apple Pencil and fingers: tap the bottom-left button to open the Quick Menu, then choose and reorder actions.</span></div>'
        + '<label class="pc-pencil-toggle"><span><strong>Show the Quick Menu</strong><small>Show the Quick Menu button in the editor. Off hides it completely.</small></span><input type="checkbox" data-pc-pencil-toggle></label>'
        + '<div class="workspace-section-heading"><strong>Order of the tools</strong><span>Move tools up or down. The arc uses this left-to-right order.</span></div>'
        + '<div class="pc-quick-order" data-testid="quick-order"></div>'
        + '<input class="pc-quick-tools-search" type="search" placeholder="Filter actions" aria-label="Filter Quick Menu actions">'
        + '<div class="pc-quick-tools-list"></div>'
        + '<button type="button" class="pc-quick-tools-reset">Reset to defaults</button>';
      pencil.querySelector("[data-pc-pencil-toggle]").addEventListener("change", function (e) {
        setPencil(e.currentTarget.checked);
      });
      pencil.querySelector(".pc-quick-tools-search").addEventListener("input", renderQuickPicker);
      pencil.querySelector(".pc-quick-tools-reset").addEventListener("click", function () {
        writeQuick(QUICK_DEFAULT.slice());
      });
      content.appendChild(pencil);
    }
    if (langPage) modal.dataset.pcLangPage = "1";
    if (pencilPage) modal.dataset.pcPencilPage = "1";
  }
  function syncSettings() {
    var modal = document.querySelector(".workspace-modal:not(.shortcuts-modal)");
    if (!modal) { langPage = false; pencilPage = false; return; }
    ensureSettings(modal);
  }

  function boot() {
    document.documentElement.dataset.pcPencil = pencilOn() ? "1" : "0";
    ensureMenu();
    syncHold();
    syncSettings();
    new MutationObserver(function () {
      syncHold();
      syncSettings();
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", function () {
      placeHold();
      if (menuOpen) renderMenuItems();
    });
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menuOpen) {
        e.preventDefault();
        closeMenu();
      }
    });
  }

  window.PrintCADQuickMenu = {
    open: openMenu,
    close: closeMenu,
    enabled: pencilOn,
    items: readQuick
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
