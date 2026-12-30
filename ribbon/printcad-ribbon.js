/* Word-style ribbon over the existing editor toolbar. Buttons stay in place; only visibility, order and chrome change. */
(function () {
  var TABS = [
    { id: "home", label: "Home" },
    { id: "create", label: "Create" },
    { id: "modify", label: "Modify" },
    { id: "arrange", label: "Arrange" },
    { id: "view", label: "View" }
  ];
  var PINNED = ["import", "export", "exportPlates", "attachments", "flatPattern", "dimDrawing", "slice", "layers", "bambu", "note"];
  /** A tool that stands in the row of tabs itself, right of View: it is always in reach. */
  var ROW_TOOL = "graveyard";
  var LISTS = {
    home: ["home-dash", "paste", "copy", "duplicate", "|", "send-to-graveyard", "|", "history", "|", "outliner", "toggle-hidden", "visibility-options", "|", "group", "bundle", "ungroup", "|", "command-search", "guide", "shortcuts", "interactive-help", "ai"],
    create: ["add-shape", "|", "shape:Box", "shape:Rounded Box", "shape:Cylinder", "shape:Sphere", "shape:Cone", "|", "sketch-mode", "keyClone", "photoCopy", "floorPlan", "loftSketches", "|", "shape:Torus", "shape:Counterbore", "shape:Countersink", "shape:Thread", "shape:Spring", "|", "shape:Text", "shape:Name tag", "shape:Icon tag", "shape:QR code"],
    modify: ["mirror", "pivot", "array", "holePattern", "|", "faceTool", "split", "flexi", "cookieCutter", "|", "chamfer", "fillet", "|", "hollow", "offset", "deleteFace", "|", "paint", "surfaceTexture", "moulding", "|", "lid", "cableChannel", "mold", "supportRib", "stencilBridges", "|", "simplify", "makeExact"],
    arrange: ["align", "snap", "drop", "layFlat", "mateFaces", "center", "|", "group", "bundle", "ungroup", "|", "intersect", "cutOut", "hull", "punch", "blend", "ruin", "adapter", "intersect-preview"],
    view: ["outliner", "toggle-hidden", "visibility-options", "|", "send-to-graveyard", "|", "collision", "gravity", "add-plate", "|", "print-check", "layer-check", "clearance-check", "|", "fullscreen", "|", "settings"]
  };
  var NAMES = {
    "home-dash": "Dashboard",
    "add-shape": "Add shape",
    outliner: "Object list",
    "toggle-hidden": "Hide selected",
    "visibility-options": "",
    "send-to-graveyard": "Send to Graveyard",
    graveyard: "Graveyard",
    "command-search": "Search",
    guide: "Guide",
    shortcuts: "Shortcuts",
    "interactive-help": "Help",
    ai: "AI",
    pivot: "Pivot",
    array: "Pattern",
    holePattern: "Hole pattern",
    faceTool: "Face",
    flexi: "Flexi joints",
    cookieCutter: "Cookie cutter",
    deleteFace: "Delete face",
    flatPattern: "Unfold",
    dimDrawing: "Drawing",
    keyClone: "Key Clone",
    photoCopy: "Photo Copy",
    floorPlan: "Floor Plan",
    simplify: "Simplify",
    surfaceTexture: "Texture",
    paint: "Paint",
    moulding: "Moulding",
    lid: "Lid",
    cableChannel: "Cable channel",
    mold: "Mold & die",
    supportRib: "Support rib",
    stencilBridges: "Stencil bridges",
    makeExact: "Make exact",
    punch: "Punch",
    blend: "Blend",
    ruin: "Ruin",
    adapter: "Adapter",
    "print-check": "Print check",
    "layer-check": "Print analysis",
    "clearance-check": "Clearance",
    snap: "Snap to grid",
    drop: "Drop",
    layFlat: "Lay flat",
    mateFaces: "Align faces",
    center: "Center",
    intersect: "Intersect",
    cutOut: "Cut out",
    "intersect-preview": "Common part",
    exportPlates: "Plates",
    slice: "Slice",
    layers: "Layers",
    bambu: "To Bambu",
    "add-plate": "Add plate",
    fullscreen: "Full screen",
    settings: "Settings",
    loftSketches: "Loft sketches",
    "sketch-mode": "Sketch"
  };
  var TAB_KEY = "printcaddy.ribbonTab";
  var COLLAPSE_KEY = "printcaddy.ribbonCollapsed";
  var tab = "home";
  var collapsed = false;
  try {
    var saved = localStorage.getItem(TAB_KEY);
    if (saved === "export" || saved === "manage") tab = "home";
    else if (LISTS[saved]) tab = saved;
    collapsed = localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch (e) {}

  function svg(body) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + body + "</svg>";
  }
  var SHAPE_ICON = {
    Box: svg("<rect x='4' y='4' width='16' height='16'/>"),
    "Rounded Box": svg("<rect x='4' y='4' width='16' height='16' rx='4'/>"),
    Cylinder: svg("<ellipse cx='12' cy='6' rx='7' ry='3'/><path d='M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6'/>"),
    Sphere: svg("<circle cx='12' cy='12' r='8'/><ellipse cx='12' cy='12' rx='8' ry='3'/>"),
    Cone: svg("<ellipse cx='12' cy='18' rx='7' ry='2.5'/><path d='M5 18 L12 4 L19 18'/>"),
    Torus: svg("<ellipse cx='12' cy='12' rx='8' ry='3.2'/><ellipse cx='12' cy='12' rx='3' ry='1.2'/>"),
    Counterbore: svg("<circle cx='12' cy='12' r='4'/><circle cx='12' cy='12' r='8'/>"),
    Countersink: svg("<path d='M4 16 L12 6 L20 16'/><path d='M8 16h8'/>"),
    Thread: svg("<path d='M8 4h8M7 8h10M8 12h8M7 16h10M8 20h8'/>"),
    Spring: svg("<path d='M8 4c6 2 6 4 0 6s-6 4 0 6 6 4 0 6'/>"),
    Text: svg("<path d='M5 6h14M12 6v12M8 18h8'/>"),
    "Name tag": svg("<rect x='3' y='7' width='18' height='12' rx='2'/><path d='M8 7v-2h8v2'/>"),
    "Icon tag": svg("<rect x='4' y='4' width='16' height='16' rx='2'/><circle cx='12' cy='12' r='3'/>"),
    "QR code": svg("<path d='M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z'/>")
  };
  var SKETCH_ICON = svg("<path d='M4 16l8-8 4 4-8 8H4v-4z'/><path d='M12 8l3-3 4 4-3 3'/>");

  function keyOf(btn) {
    var id = btn.getAttribute("data-printcaddy-tool");
    if (id === "exportPlates") return "exportPlates";
    if (id) return id;
    var label = (btn.getAttribute("aria-label") || "").trim();
    var map = {
      "Add shape": "add-shape",
      "Visibility options": "visibility-options",
      "Note": "note",
      "Import": "import",
      "Export": "export",
      "Attachments": "attachments",
      "Slice": "slice",
      "Layer view": "layers",
      "Send to Bambu Studio": "bambu",
      "AI helper": "ai",
      "Workspace settings": "settings",
      "Quick guide": "guide",
      "Keyboard shortcuts": "shortcuts",
      "Home dashboard": "home-dash"
    };
    return map[label] || "";
  }

  function plan(mode) {
    var order = {};
    var group = {};
    var used = {};
    TABS.forEach(function (t) {
      var g = 0, n = 0;
      (LISTS[t.id] || []).forEach(function (item) {
        if (item === "|") { g++; return; }
        if (!order[item]) order[item] = {};
        order[item][t.id] = n++;
        group[item] = group[item] || {};
        group[item][t.id] = g;
        used[item] = true;
      });
    });
    return { order: order, group: group, used: used };
  }

  function buttons(mode) {
    return Array.prototype.slice.call(mode.querySelectorAll("button")).filter(function (btn) {
      if (btn.closest(".pc-ribbon-tabs, .pc-ribbon-more-menu, .shape-menu-dropdown, .visibility-dropdown")) return false;
      if (btn.classList.contains("pc-ribbon-extra") || btn.classList.contains("pc-ribbon-more")) return false;
      return btn.classList.contains("toolbar-icon") || btn.classList.contains("action-icon-button") || btn.classList.contains("shape-menu-trigger");
    });
  }

  function ensureExtras(mode) {
    var host = mode.querySelector(".pc-ribbon-extras");
    if (!host) {
      host = document.createElement("div");
      host.className = "pc-ribbon-extras";
      mode.appendChild(host);
    }
    if (host.childElementCount) return host;
    function add(key, label, icon, onClick) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toolbar-icon pc-ribbon-extra";
      btn.dataset.pcKey = key;
      btn.setAttribute("aria-label", label);
      btn.innerHTML = icon + '<span class="toolbar-short-label">' + label + "</span>";
      btn.addEventListener("click", onClick);
      host.appendChild(btn);
    }
    Object.keys(SHAPE_ICON).forEach(function (name) {
      add("shape:" + name, name, SHAPE_ICON[name], function () { pickShape(name); });
    });
    add("sketch-mode", "Sketch", SKETCH_ICON, function () {
      var tabs = document.querySelectorAll(".toolbar-workspace-tabs button");
      if (tabs[1] && !tabs[1].disabled) tabs[1].click();
    });
    return host;
  }

  function pickShape(name) {
    var trigger = document.querySelector(".toolbar-mode-content .shape-menu-trigger");
    if (!trigger) return;
    document.documentElement.setAttribute("data-pc-shape-quiet", "1");
    if (!document.querySelector(".shape-menu-dropdown")) trigger.click();
    var tries = 0;
    var timer = setInterval(function () {
      var item = Array.prototype.slice.call(document.querySelectorAll(".shape-menu-item")).filter(function (b) {
        return (b.getAttribute("aria-label") || "").trim() === name;
      })[0];
      tries++;
      if (item) {
        clearInterval(timer);
        item.click();
        document.documentElement.removeAttribute("data-pc-shape-quiet");
      } else if (tries > 20) {
        clearInterval(timer);
        document.documentElement.removeAttribute("data-pc-shape-quiet");
        if (document.querySelector(".shape-menu-dropdown")) trigger.click();
      }
    }, 40);
  }

  function ensureChrome(mode) {
    var bar = mode.parentElement;
    if (!bar) return;
    var tabs = bar.querySelector(".pc-ribbon-tabs");
    if (!tabs) {
      tabs = document.createElement("div");
      tabs.className = "pc-ribbon-tabs";
      tabs.setAttribute("role", "tablist");
      tabs.setAttribute("aria-label", "Ribbon");
      TABS.forEach(function (t) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "pc-ribbon-tab";
        b.dataset.pcTab = t.id;
        b.setAttribute("role", "tab");
        b.textContent = t.label;
        b.addEventListener("click", function () { setTab(t.id); });
        tabs.appendChild(b);
      });
      var rowTool = document.createElement("button");
      rowTool.type = "button";
      rowTool.className = "pc-ribbon-tab pc-ribbon-row-tool";
      rowTool.dataset.pcRowTool = ROW_TOOL;
      rowTool.addEventListener("click", function () {
        var src = sourceButton(ROW_TOOL);
        if (src && !isOff(src)) src.click();
      });
      tabs.appendChild(rowTool);
      var chevron = document.createElement("button");
      chevron.type = "button";
      chevron.className = "pc-ribbon-chevron";
      chevron.innerHTML = svg("<path d='M6 14l6-6 6 6'/>");
      chevron.addEventListener("click", function () { setCollapsed(!collapsed); });
      var pins = document.createElement("div");
      pins.className = "pc-ribbon-pins";
      var split = document.createElement("span");
      split.className = "pc-ribbon-pin-split";
      split.setAttribute("aria-hidden", "true");
      pins.appendChild(split);
      PINNED.forEach(function (key) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pc-ribbon-pin";
        btn.dataset.pcPin = key;
        btn.addEventListener("click", function () {
          var src = sourceButton(key);
          if (src && !isOff(src)) src.click();
        });
        pins.appendChild(btn);
      });
      var pinMore = document.createElement("button");
      pinMore.type = "button";
      pinMore.className = "pc-ribbon-pin-more";
      pinMore.setAttribute("aria-label", "More tools");
      pinMore.textContent = "More";
      pinMore.hidden = true;
      pinMore.addEventListener("click", function (e) {
        e.stopPropagation();
        togglePinMenu(pinMore);
      });
      pins.appendChild(pinMore);
      tabs.appendChild(pins);
      tabs.appendChild(chevron);
      bar.appendChild(tabs);
    }
    var more = mode.querySelector(":scope > .pc-ribbon-more");
    if (!more) {
      more = document.createElement("button");
      more.type = "button";
      more.className = "toolbar-icon pc-ribbon-more";
      more.setAttribute("aria-label", "More tools");
      more.innerHTML = svg("<circle cx='6' cy='12' r='1.2'/><circle cx='12' cy='12' r='1.2'/><circle cx='18' cy='12' r='1.2'/>") + '<span class="toolbar-short-label">More</span>';
      more.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleMore(mode, more);
      });
      mode.appendChild(more);
    }
    ensureExtras(mode);
  }

  function setTab(id) {
    if (!LISTS[id]) return;
    tab = id;
    try { localStorage.setItem(TAB_KEY, id); } catch (e) {}
    closeMore();
    apply();
  }
  function setCollapsed(on) {
    collapsed = !!on;
    try { localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0"); } catch (e) {}
    closeMore();
    apply();
  }

  function sourceButton(key) {
    var mode = document.querySelector(".toolbar-mode-content");
    if (!mode) return null;
    var found = null;
    Array.prototype.forEach.call(mode.querySelectorAll("button"), function (btn) {
      if (!found && (btn.dataset.pcKey || keyOf(btn)) === key) found = btn;
    });
    return found;
  }
  function isOff(btn) {
    return !btn || btn.disabled || btn.classList.contains("disabled") || btn.getAttribute("aria-disabled") === "true";
  }
  function copyFace(dest, src, key) {
    if (!src) return;
    var icon = src.querySelector("svg, img");
    var label = labelFor(src, key);
    dest.setAttribute("aria-label", src.getAttribute("aria-label") || label);
    dest.title = src.getAttribute("title") || label;
    dest.disabled = isOff(src);
    var face = (icon ? icon.outerHTML : "") + (label ? '<span class="toolbar-short-label">' + label + "</span>" : "");
    if (dest.dataset.pcFace !== face) {
      dest.innerHTML = face;
      dest.dataset.pcFace = face;
    }
  }
  var HEADER_DEFAULT = ["delete", "add-shape", "undo", "redo"];
  var HEADER_KEY = "printcaddy.headerTools";
  var headerMore = null;
  var headerPage = false;
  function knownTool(key) {
    if (key === "delete" || key === "undo" || key === "redo") return true;
    if (key === ROW_TOOL || PINNED.indexOf(key) >= 0) return true;
    return TABS.some(function (t) { return LISTS[t.id].indexOf(key) >= 0; });
  }
  function readHeader() {
    try {
      var raw = JSON.parse(localStorage.getItem(HEADER_KEY) || "null");
      if (Array.isArray(raw)) {
        var seen = {};
        return raw.filter(function (key) {
          if (typeof key !== "string" || !knownTool(key) || seen[key]) return false;
          seen[key] = true;
          return true;
        });
      }
    } catch (e) {}
    return HEADER_DEFAULT.slice();
  }
  function writeHeader(keys) {
    try { localStorage.setItem(HEADER_KEY, JSON.stringify(keys)); } catch (e) {}
    syncHistory();
    fitHeader();
    renderHeaderPicker();
  }
  function invokeTool(key) {
    var src = sourceButton(key);
    if (src && !isOff(src)) src.click();
  }
  function syncHistory() {
    var name = document.querySelector(".toolbar-project-name");
    if (!name || !name.parentElement) return;
    var box = name.parentElement.querySelector(".pc-header-history");
    if (!box) {
      box = document.createElement("div");
      box.className = "pc-header-history";
      name.insertAdjacentElement("afterend", box);
    }
    var keys = readHeader();
    var have = Array.prototype.map.call(box.querySelectorAll("[data-pc-history]"), function (b) { return b.dataset.pcHistory; }).join(",");
    if (have !== keys.join(",")) {
      box.textContent = "";
      keys.forEach(function (key) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pc-header-history-btn";
        btn.dataset.pcHistory = key;
        btn.addEventListener("click", function () { invokeTool(key); });
        box.appendChild(btn);
      });
      var more = document.createElement("button");
      more.type = "button";
      more.className = "pc-header-history-btn pc-header-more";
      more.setAttribute("aria-label", "More header tools");
      more.textContent = "More";
      more.hidden = true;
      more.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleHeaderMore(more);
      });
      box.appendChild(more);
    }
    keys.forEach(function (key) {
      copyFace(box.querySelector('[data-pc-history="' + key + '"]'), sourceButton(key), key);
    });
  }
  function closeHeaderMore() {
    if (headerMore) { headerMore.remove(); headerMore = null; }
  }
  function toggleHeaderMore(anchor) {
    if (headerMore) { closeHeaderMore(); return; }
    var hidden = Array.prototype.slice.call(document.querySelectorAll(".pc-header-history [data-pc-history][hidden]"));
    if (!hidden.length) return;
    headerMore = document.createElement("div");
    headerMore.className = "pc-ribbon-more-menu";
    headerMore.setAttribute("role", "menu");
    hidden.forEach(function (src) {
      var item = document.createElement("button");
      item.type = "button";
      item.className = "pc-ribbon-more-item";
      item.disabled = src.disabled;
      item.textContent = (src.textContent || "").trim();
      item.addEventListener("click", function () {
        closeHeaderMore();
        invokeTool(src.dataset.pcHistory);
      });
      headerMore.appendChild(item);
    });
    document.body.appendChild(headerMore);
    var r = anchor.getBoundingClientRect();
    headerMore.style.top = Math.round(r.bottom + 6) + "px";
    headerMore.style.left = Math.max(8, Math.round(Math.min(r.left, window.innerWidth - headerMore.offsetWidth - 8))) + "px";
  }
  function fitHeader() {
    var box = document.querySelector(".pc-header-history");
    var actions = document.querySelector(".toolbar-title-row-actions");
    var name = document.querySelector(".toolbar-project-name");
    if (!box || !actions || !name) return;
    var more = box.querySelector(".pc-header-more");
    var items = Array.prototype.slice.call(box.querySelectorAll("[data-pc-history]"));
    items.forEach(function (b) { b.hidden = false; });
    if (more) more.hidden = true;
    function over() {
      var actionsBox = actions.getBoundingClientRect();
      var limit = (actionsBox.right <= window.innerWidth + 1 ? actionsBox.left : window.innerWidth - actionsBox.width) - 8;
      var hit = items.some(function (b) { return !b.hidden && b.getBoundingClientRect().right > limit; });
      if (more && !more.hidden && more.getBoundingClientRect().right > limit) hit = true;
      if (box.getBoundingClientRect().left < name.getBoundingClientRect().right + 4) hit = true;
      if (actions.getBoundingClientRect().right > window.innerWidth + 1) hit = true;
      return hit;
    }
    if (!over() || !more) return;
    more.hidden = false;
    for (var i = items.length - 1; i >= 0 && over(); i--) items[i].hidden = true;
    if (!items.some(function (b) { return b.hidden; })) more.hidden = true;
  }
  function toolGroups() {
    var seen = {};
    var groups = [];
    function add(id, label, keys) {
      var list = [];
      keys.forEach(function (key) {
        if (!key || key === "|" || seen[key] || !knownTool(key)) return;
        seen[key] = true;
        list.push(key);
      });
      if (list.length) groups.push({ id: id, label: label, keys: list });
    }
    TABS.forEach(function (t) { add(t.id, t.label, t.id === "home" ? LISTS.home.concat(ROW_TOOL) : LISTS[t.id]); });
    add("manage", "Manage", PINNED);
    add("header", "Header", ["delete", "undo", "redo"]);
    return groups;
  }
  function toolLabel(key) {
    var src = sourceButton(key);
    var label = src ? labelFor(src, key) : "";
    if (label) return label;
    if (src) {
      var aria = (src.getAttribute("aria-label") || src.getAttribute("title") || "").trim();
      if (aria) return aria.replace(/\s*\([^)]*\)\s*$/, "");
    }
    return NAMES[key] || key;
  }
  function renderHeaderPicker() {
    var panel = document.querySelector(".pc-header-tools");
    if (!panel) return;
    var pinned = readHeader();
    var query = (panel.querySelector(".pc-header-tools-search") || {}).value || "";
    query = query.trim().toLowerCase();
    var list = panel.querySelector(".pc-header-tools-list");
    if (!list) return;
    list.textContent = "";
    toolGroups().forEach(function (group) {
      var keys = group.keys.filter(function (key) {
        return !query || toolLabel(key).toLowerCase().indexOf(query) >= 0 || key.toLowerCase().indexOf(query) >= 0;
      });
      if (!keys.length) return;
      var head = document.createElement("div");
      head.className = "pc-header-tools-group";
      head.textContent = group.label;
      list.appendChild(head);
      keys.forEach(function (key) {
        var row = document.createElement("button");
        row.type = "button";
        row.className = "pc-header-tools-row";
        row.dataset.pcTool = key;
        row.setAttribute("aria-pressed", pinned.indexOf(key) >= 0 ? "true" : "false");
        var src = sourceButton(key);
        var icon = src && src.querySelector("svg, img");
        row.innerHTML = (icon ? icon.outerHTML : "") + "<span>" + toolLabel(key) + "</span><i aria-hidden=\"true\"></i>";
        row.addEventListener("click", function () {
          var next = readHeader();
          var at = next.indexOf(key);
          if (at >= 0) next.splice(at, 1);
          else next.push(key);
          writeHeader(next);
        });
        list.appendChild(row);
      });
    });
  }
  function ensureHeaderPicker(modal) {
    var nav = modal.querySelector(".workspace-settings-nav");
    var content = modal.querySelector(".workspace-modal-content");
    if (!nav || !content) return;
    if (!nav.querySelector("[data-pc-header-nav]")) {
      var navBtn = document.createElement("button");
      navBtn.type = "button";
      navBtn.dataset.pcHeaderNav = "1";
      navBtn.innerHTML = "<i class=\"pc-nav-ico\" aria-hidden=\"true\"></i><span>Header tools</span>";
      navBtn.addEventListener("click", function (e) {
        e.preventDefault();
        headerPage = true;
        modal.dataset.pcHeaderPage = "1";
        Array.prototype.forEach.call(nav.querySelectorAll("button"), function (b) {
          b.classList.toggle("active", b === navBtn);
          if (b === navBtn) b.setAttribute("aria-current", "page");
          else b.removeAttribute("aria-current");
        });
        renderHeaderPicker();
      });
      (nav.querySelector('[data-pc-nav-slot="header"]') || nav).appendChild(navBtn);
      nav.addEventListener("click", function (e) {
        var btn = e.target.closest && e.target.closest("button");
        if (btn && !btn.dataset.pcHeaderNav) { headerPage = false; delete modal.dataset.pcHeaderPage; }
      });
    }
    if (!content.querySelector(".pc-header-tools")) {
      var panel = document.createElement("section");
      panel.className = "pc-header-tools";
      panel.innerHTML = '<div class="workspace-section-heading"><strong>Top header tools</strong><span>Pin any ribbon or Manage tool beside the project name.</span></div>'
        + '<input class="pc-header-tools-search" type="search" placeholder="Filter tools" aria-label="Filter tools">'
        + '<div class="pc-header-tools-list"></div>'
        + '<button type="button" class="pc-header-tools-reset">Reset to defaults</button>';
      panel.querySelector(".pc-header-tools-search").addEventListener("input", renderHeaderPicker);
      panel.querySelector(".pc-header-tools-reset").addEventListener("click", function () {
        writeHeader(HEADER_DEFAULT.slice());
      });
      content.appendChild(panel);
      renderHeaderPicker();
    }
  }
  function syncSettings() {
    var modal = document.querySelector(".workspace-modal:not(.shortcuts-modal)");
    if (!modal) { headerPage = false; return; }
    ensureHeaderPicker(modal);
    if (modal.dataset.pcLangPage === "1" || modal.dataset.pcPencilPage === "1") headerPage = false;
    if (headerPage) modal.dataset.pcHeaderPage = "1";
    else delete modal.dataset.pcHeaderPage;
  }
  var pinMenu = null;
  function closePinMenu() {
    if (pinMenu) { pinMenu.remove(); pinMenu = null; }
  }
  function syncPins() {
    var tabs = document.querySelector(".pc-ribbon-tabs");
    if (!tabs) return;
    var pins = tabs.querySelector(".pc-ribbon-pins");
    if (!pins) return;
    var rowTool = tabs.querySelector(".pc-ribbon-row-tool");
    if (rowTool) copyFace(rowTool, sourceButton(ROW_TOOL), ROW_TOOL);
    PINNED.forEach(function (key) {
      var btn = pins.querySelector('[data-pc-pin="' + key + '"]');
      if (btn) copyFace(btn, sourceButton(key), key);
    });
  }
  function fitPins() {
    var tabs = document.querySelector(".pc-ribbon-tabs");
    if (!tabs || tabs.hidden) return;
    var pins = tabs.querySelector(".pc-ribbon-pins");
    var chevron = tabs.querySelector(".pc-ribbon-chevron");
    if (!pins || !chevron) return;
    var more = pins.querySelector(".pc-ribbon-pin-more");
    var items = Array.prototype.slice.call(pins.querySelectorAll(".pc-ribbon-pin"));
    items.forEach(function (b) { b.hidden = false; });
    more.hidden = true;
    var limit = chevron.getBoundingClientRect().left - 6;
    function over() {
      var hit = items.some(function (b) { return !b.hidden && b.getBoundingClientRect().right > limit; });
      if (!more.hidden && more.getBoundingClientRect().right > limit) hit = true;
      return hit;
    }
    if (!over()) return;
    more.hidden = false;
    for (var i = items.length - 1; i >= 0 && over(); i--) items[i].hidden = true;
  }
  function togglePinMenu(anchor) {
    if (pinMenu) { closePinMenu(); return; }
    var pins = document.querySelector(".pc-ribbon-pins");
    if (!pins) return;
    var hidden = Array.prototype.slice.call(pins.querySelectorAll(".pc-ribbon-pin[hidden]"));
    if (!hidden.length) return;
    pinMenu = document.createElement("div");
    pinMenu.className = "pc-ribbon-more-menu";
    pinMenu.setAttribute("role", "menu");
    hidden.forEach(function (pin) {
      var key = pin.dataset.pcPin;
      var src = sourceButton(key);
      var item = document.createElement("button");
      item.type = "button";
      item.className = "pc-ribbon-more-item";
      item.disabled = isOff(src);
      item.textContent = labelFor(src || pin, key);
      item.addEventListener("click", function () {
        closePinMenu();
        if (src && !isOff(src)) src.click();
      });
      pinMenu.appendChild(item);
    });
    document.body.appendChild(pinMenu);
    var r = anchor.getBoundingClientRect();
    pinMenu.style.top = Math.round(r.bottom + 6) + "px";
    pinMenu.style.left = Math.max(8, Math.round(Math.min(r.left, window.innerWidth - pinMenu.offsetWidth - 8))) + "px";
  }

  function labelFor(btn, key) {
    if (Object.prototype.hasOwnProperty.call(NAMES, key) && NAMES[key]) return NAMES[key];
    var span = btn.querySelector(".toolbar-short-label");
    if (span && span.textContent) return span.textContent.trim();
    var aria = (btn.getAttribute("aria-label") || "").trim();
    return aria.replace(/\s*\([^)]*\)\s*$/, "");
  }

  function applyLabels(btn, key) {
    var span = btn.querySelector(".toolbar-short-label");
    var name = Object.prototype.hasOwnProperty.call(NAMES, key) ? NAMES[key] : "";
    if (!name && (!span || !span.textContent.trim())) name = (btn.getAttribute("aria-label") || "").replace(/\s*\([^)]*\)\s*$/, "");
    if (!name) return;
    if (!span) {
      span = document.createElement("span");
      span.className = "toolbar-short-label";
      btn.appendChild(span);
    }
    if (span.dataset.pcRibbonLabel === name) return;
    span.textContent = name;
    span.dataset.pcRibbonLabel = name;
  }

  var placed = {}, watcher = null, sizes = null, sized = new WeakSet();
  /** Lays the ribbon out. What it changes itself is no reason to do it again: without this it ran on every frame for ever. */
  function apply() {
    layOut();
    if (watcher) watcher.takeRecords();
    watchSizes();
  }
  /** Room gained or lost without a change in the page (a font that arrives, a longer name) is noticed by size. */
  function watchSizes() {
    if (!window.ResizeObserver) return;
    if (!sizes) sizes = new ResizeObserver(schedule);
    Array.prototype.forEach.call(document.querySelectorAll(".secondary-toolbar, .toolbar-title-row-actions, .toolbar-project-name"), function (el) {
      if (!sized.has(el)) { sized.add(el); sizes.observe(el); }
    });
  }
  var PARTS = ".secondary-toolbar, .workspace-modal, .shape-menu-dropdown, .three-workplane-host";
  /** Whether a change in the page can matter to the ribbon: the many in the 3D view and the side panels cannot. */
  function matters(m) {
    if (m.target.closest && m.target.closest(".secondary-toolbar, .workspace-modal")) return true;
    if (m.type !== "childList") return false;
    function part(n) { return n.nodeType === 1 && (n.matches(PARTS) || !!n.querySelector(PARTS)); }
    return Array.prototype.some.call(m.addedNodes, part) || Array.prototype.some.call(m.removedNodes, part);
  }
  function layOut() {
    var mode = document.querySelector(".toolbar-mode-content");
    if (!mode) return;
    document.documentElement.dataset.pcRibbon = "on";
    var sketch = mode.classList.contains("sketch");
    document.documentElement.dataset.pcRibbonMode = sketch ? "sketch" : "geometry";
    document.documentElement.dataset.pcRibbonCollapsed = collapsed ? "1" : "0";
    ensureChrome(mode);
    var tabs = mode.parentElement.querySelector(".pc-ribbon-tabs");
    if (tabs) {
      tabs.hidden = sketch;
      Array.prototype.forEach.call(tabs.querySelectorAll(".pc-ribbon-tab[data-pc-tab]"), function (b) {
        var on = b.dataset.pcTab === tab;
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      var chevron = tabs.querySelector(".pc-ribbon-chevron");
      if (chevron) {
        chevron.setAttribute("aria-expanded", collapsed ? "false" : "true");
        chevron.setAttribute("aria-label", collapsed ? "Expand ribbon" : "Collapse ribbon");
        chevron.classList.toggle("is-collapsed", collapsed);
      }
    }
    var spec = plan();
    var seen = {};
    buttons(mode).concat(Array.prototype.slice.call(mode.querySelectorAll(".pc-ribbon-extra"))).forEach(function (btn) {
      var key = btn.dataset.pcKey || keyOf(btn);
      if (!key) return;
      btn.dataset.pcKey = key;
      applyLabels(btn, key);
      if (key === "undo" || key === "redo" || key === "delete" || key === ROW_TOOL || PINNED.indexOf(key) >= 0) {
        btn.dataset.pcOn = "0";
        btn.hidden = false;
        btn.dataset.pcOverflow = "0";
        btn.style.order = "";
        btn.classList.remove("pc-ribbon-split");
        if (!seen[key]) {
          seen[key] = true;
          placed[key] = { label: labelFor(btn, key), tabs: key === "undo" || key === "redo" || key === "delete" ? ["header"] : key === ROW_TOOL ? ["row"] : ["pin"] };
        }
        return;
      }
      if (sketch) {
        var extra = btn.classList.contains("pc-ribbon-extra");
        btn.dataset.pcOn = !extra && !collapsed ? "1" : "0";
        btn.hidden = false;
        btn.dataset.pcOverflow = "0";
        btn.style.order = "";
        btn.classList.remove("pc-ribbon-split");
        return;
      }
      var show = !!(spec.order[key] && spec.order[key][tab] !== undefined) && !collapsed;
      btn.dataset.pcOn = show ? "1" : "0";
      btn.hidden = false;
      btn.dataset.pcOverflow = "0";
      if (show) {
        btn.style.order = String(spec.order[key][tab]);
        btn.classList.toggle("pc-ribbon-split", spec.group[key][tab] > 0 && spec.order[key][tab] === firstInGroup(spec, key));
      } else btn.classList.remove("pc-ribbon-split");
      if (!seen[key]) {
        seen[key] = true;
        var homes = [];
        TABS.forEach(function (t) { if (spec.order[key] && spec.order[key][t.id] !== undefined) homes.push(t.id); });
        if (!homes.length) homes = leftoverTab(btn);
        placed[key] = { label: labelFor(btn, key), tabs: homes };
      }
    });
    var more = mode.querySelector(":scope > .pc-ribbon-more");
    if (more) {
      more.hidden = true;
      more.dataset.pcOn = "1";
      more.style.order = "10000";
    }
    if (moreMenu && (sketch || collapsed)) closeMore();
    if (!sketch && !collapsed) fitOverflow(mode);
    if (moreMenu) {
      var openKeys = Array.prototype.map.call(moreMenu.querySelectorAll(".pc-ribbon-more-item"), function (item) { return item.dataset.pcKey || item.textContent; }).join("\n");
      var liveKeys = Array.prototype.map.call(mode.querySelectorAll('[data-pc-overflow="1"]'), function (src) {
        return src.dataset.pcKey || labelFor(src, "");
      }).join("\n");
      if (!liveKeys || openKeys !== liveKeys) closeMore();
    }
    syncHistory();
    syncPins();
    fitPins();
    fitHeader();
    syncSettings();
    placeShapeMenu();
    document.documentElement.style.setProperty("--editor-toolbar-tools-height", mode.offsetHeight + "px");
    syncViewSoon();
  }

  var viewObserver = null;
  function syncView() {
    var host = document.querySelector(".three-workplane-host");
    var canvas = host && host.querySelector("canvas");
    if (!host || !canvas) return;
    if (Math.abs(host.clientHeight - canvas.clientHeight) <= 1 && Math.abs(host.clientWidth - canvas.clientWidth) <= 1) return;
    window.dispatchEvent(new Event("resize"));
  }
  function syncViewSoon() {
    syncView();
    requestAnimationFrame(function () {
      syncView();
      requestAnimationFrame(syncView);
    });
    watchViewport();
  }
  function watchViewport() {
    var host = document.querySelector(".three-workplane-host");
    var body = document.querySelector(".editor-body");
    if (!host || !body || viewObserver) return;
    viewObserver = new ResizeObserver(syncView);
    viewObserver.observe(host);
    viewObserver.observe(body);
  }

  function firstInGroup(spec, key) {
    var g = spec.group[key][tab];
    var best = spec.order[key][tab];
    Object.keys(spec.order).forEach(function (other) {
      if (!spec.group[other] || spec.group[other][tab] !== g) return;
      if (spec.order[other][tab] < best) best = spec.order[other][tab];
    });
    return best;
  }

  function leftoverTab(btn) {
    var section = btn.closest(".toolbar-section");
    var g = section ? section.getAttribute("data-group") : "";
    var id = { home: "home", clipboard: "home", history: "home", shapes: "create", visibility: "view", combine: "arrange", modify: "modify", arrange: "arrange", print: "export", manage: "export", help: "home" }[g] || "view";
    return [id];
  }

  function fitOverflow(mode) {
    var more = mode.querySelector(":scope > .pc-ribbon-more");
    var items = Array.prototype.slice.call(mode.querySelectorAll('[data-pc-on="1"]')).filter(function (b) {
      return !b.classList.contains("pc-ribbon-more");
    });
    items.forEach(function (b) { b.dataset.pcOverflow = "0"; });
    if (more) { more.hidden = true; more.dataset.pcOverflow = "0"; }
    items.sort(function (a, b) { return (parseInt(a.style.order, 10) || 0) - (parseInt(b.style.order, 10) || 0); });
    function past() {
      var limit = mode.getBoundingClientRect().right - 12;
      var over = items.filter(function (b) { return b.dataset.pcOverflow !== "1" && b.getBoundingClientRect().right > limit; });
      if (more && !more.hidden && more.getBoundingClientRect().right > limit) over.push(more);
      return over;
    }
    if (!past().length || !more) return;
    more.hidden = false;
    for (var i = items.length - 1; i >= 0 && past().length; i--) items[i].dataset.pcOverflow = "1";
    if (!items.some(function (b) { return b.dataset.pcOverflow === "1"; })) more.hidden = true;
  }

  var moreMenu = null;
  function toggleMore(mode, anchor) {
    if (moreMenu) { closeMore(); return; }
    var items = Array.prototype.slice.call(mode.querySelectorAll('[data-pc-overflow="1"]'));
    if (!items.length) return;
    moreMenu = document.createElement("div");
    moreMenu.className = "pc-ribbon-more-menu";
    moreMenu.setAttribute("role", "menu");
    items.forEach(function (src) {
      var item = document.createElement("button");
      item.type = "button";
      item.className = "pc-ribbon-more-item";
      item.dataset.pcKey = src.dataset.pcKey || "";
      item.disabled = src.disabled || src.classList.contains("disabled") || src.getAttribute("aria-disabled") === "true";
      item.textContent = labelFor(src, src.dataset.pcKey || "");
      item.addEventListener("click", function () {
        closeMore();
        src.dataset.pcOverflow = "0";
        src.click();
        src.dataset.pcOverflow = "1";
      });
      moreMenu.appendChild(item);
    });
    document.body.appendChild(moreMenu);
    var r = anchor.getBoundingClientRect();
    moreMenu.style.top = Math.round(r.bottom + 6) + "px";
    moreMenu.style.left = Math.max(8, Math.round(Math.min(r.left, window.innerWidth - moreMenu.offsetWidth - 8))) + "px";
  }
  function closeMore() {
    if (moreMenu) { moreMenu.remove(); moreMenu = null; }
  }

  function placeShapeMenu() {
    var menu = document.querySelector(".shape-menu-dropdown");
    var btn = null;
    Array.prototype.forEach.call(document.querySelectorAll(".toolbar-mode-content .shape-menu-trigger"), function (candidate) {
      if (!candidate.hidden && candidate.getBoundingClientRect().width > 40) btn = candidate;
    });
    if (!menu || !btn) return;
    if (document.documentElement.hasAttribute("data-pc-shape-quiet")) {
      menu.style.visibility = "hidden";
      return;
    }
    var r = btn.getBoundingClientRect();
    menu.style.position = "fixed";
    menu.style.visibility = "visible";
    menu.style.top = Math.round(r.bottom + 6) + "px";
    menu.style.left = Math.max(8, Math.min(Math.round(r.left), window.innerWidth - Math.min(menu.offsetWidth || 360, window.innerWidth - 16) - 8)) + "px";
    menu.style.zIndex = "80";
  }

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () { scheduled = false; apply(); });
  }

  function boot() {
    var css = document.getElementById("pc-ribbon-style");
    if (!css) {
      css = document.createElement("style");
      css.id = "pc-ribbon-style";
      css.textContent = [
        "html[data-pc-ribbon]{--editor-toolbar-tools-height:108px}",
        "html[data-pc-ribbon-collapsed='1']{--editor-toolbar-tools-height:44px}",
        "html[data-pc-ribbon] .toolbar-mode-content{display:flex !important;flex-flow:row nowrap !important;align-items:center !important;align-content:center !important;height:108px !important;min-height:108px !important;max-height:108px !important;overflow:visible !important;padding:51px 18px 8px !important;column-gap:8px !important;row-gap:0 !important}",
        "html[data-pc-ribbon-collapsed='1'] .toolbar-mode-content{height:44px !important;min-height:44px !important;max-height:44px !important}",
        "html[data-pc-ribbon] .toolbar-mode-content .tool-group,html[data-pc-ribbon] .toolbar-mode-content .toolbar-section,html[data-pc-ribbon] .toolbar-mode-content .toolbar-section-tools,html[data-pc-ribbon] .toolbar-mode-content .action-buttons,html[data-pc-ribbon] .pc-ribbon-extras{display:contents !important}",
        "html[data-pc-ribbon] .toolbar-mode-content .toolbar-section-label,html[data-pc-ribbon] .toolbar-mode-content .toolbar-row-break,html[data-pc-ribbon] .toolbar-mode-content .toolbar-spacer{display:none !important;flex-basis:0 !important;width:0 !important;height:0 !important;margin:0 !important;padding:0 !important;order:0 !important}",
        "html[data-pc-ribbon] .visibility-trigger-wrap{display:contents !important}",
        "html[data-pc-ribbon] .pc-ribbon-tabs{position:absolute;top:var(--editor-toolbar-title-height);left:0;right:0;z-index:4;display:flex;align-items:center;height:43px;padding:0 12px;background:transparent;border-bottom:0}",
        "html[data-pc-ribbon-mode='sketch'] .pc-ribbon-tabs{display:none !important}",
        "html[data-pc-ribbon-mode='sketch']{--editor-toolbar-tools-height:64px}html[data-pc-ribbon-mode='sketch'] .toolbar-mode-content{height:64px !important;min-height:64px !important;max-height:64px !important;padding-top:8px !important}",
        "html[data-pc-ribbon] .pc-ribbon-tab{appearance:none;background:transparent;border:0;color:#8A98A6;font:600 13px/1 var(--font-ui, Arial, sans-serif);padding:0 12px;cursor:pointer;border-radius:0}",
        "html[data-pc-ribbon] .pc-ribbon-tab[aria-selected='true']{color:#fff;box-shadow:inset 0 -2px 0 #0A84FF}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .pc-ribbon-tab[aria-selected='true']{color:#0A84FF}",
        "html[data-pc-ribbon] .pc-ribbon-chevron{margin-left:auto;display:grid;width:28px;height:28px;place-items:center;align-self:center;background:transparent;border:0;color:#8A98A6;cursor:pointer;border-radius:6px}",
        "html[data-pc-ribbon] .pc-ribbon-pins{display:flex;align-items:center;min-width:0;flex:1 1 auto;overflow:hidden}",
        "html[data-pc-ribbon] .pc-ribbon-pin-split{width:1px;height:16px;margin:0 8px 0 4px;background:rgba(138,152,166,.5);flex:0 0 auto}",
        "html[data-pc-ribbon] .pc-ribbon-pin,html[data-pc-ribbon] .pc-ribbon-pin-more{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;height:26px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:#8A98A6;font:600 12px/1 var(--font-ui,Arial,sans-serif);cursor:pointer;white-space:nowrap}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .pc-ribbon-pin,html[data-pc-ribbon]:not([data-theme=dark]) .pc-ribbon-pin-more{color:#5c6a78}",
        "html[data-pc-ribbon] .pc-ribbon-pin:hover:not(:disabled),html[data-pc-ribbon] .pc-ribbon-pin-more:hover{background:rgba(138,152,166,.16);color:#d5dde4}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .pc-ribbon-pin:hover:not(:disabled),html[data-pc-ribbon]:not([data-theme=dark]) .pc-ribbon-pin-more:hover{background:rgba(15,23,32,.06);color:#243140}",
        "html[data-pc-ribbon] .pc-ribbon-pin:disabled{opacity:.62;cursor:default}",
        "html[data-pc-ribbon] .pc-ribbon-pin[hidden],html[data-pc-ribbon] .pc-ribbon-pin-more[hidden]{display:none !important}",
        "html[data-pc-ribbon] .pc-ribbon-pin svg,html[data-pc-ribbon] .pc-ribbon-pin img{width:16px;height:16px;flex:none}",
        "html[data-pc-ribbon] .pc-ribbon-pin .toolbar-short-label{display:inline !important;font-size:12px;font-weight:600;color:inherit;white-space:nowrap}",
        "html[data-pc-ribbon] .toolbar-title-row{flex-wrap:nowrap}",
        "html[data-pc-ribbon] .toolbar-project-name{min-width:168px;flex:0 1 220px}",
        "html[data-pc-ribbon] .toolbar-project-name input{min-width:0;width:100%}",
        "@media (max-width:1100px){html[data-pc-ribbon] .toolbar-brand-text{display:none}html[data-pc-ribbon] .toolbar-brand{padding-inline:8px;gap:0}html[data-pc-ribbon] .toolbar-workspace-tabs button{padding-inline:8px}html[data-pc-ribbon] .theme-switch-label{display:none}html[data-pc-ribbon] .theme-switch-button,html[data-pc-ribbon] .language-switch button{padding-inline:6px}html[data-pc-ribbon] .toolbar-project-name{flex:0 0 180px;min-width:180px}html[data-pc-ribbon] .toolbar-project-name input{padding-inline:8px}}",
        "html[data-pc-ribbon] .pc-header-history{display:inline-flex;align-items:center;gap:6px;margin-left:8px;margin-right:10px;flex:0 0 auto}",
        "html[data-pc-ribbon] .pc-header-history-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:auto;height:43px;padding:0 12px;border:0;border-radius:12px;background:transparent;color:#8A98A6;cursor:pointer;font:650 13px/1 var(--font-ui,Arial,sans-serif)}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .pc-header-history-btn{color:#5c6a78}",
        "html[data-pc-ribbon] .pc-header-history-btn:hover:not(:disabled){background:rgba(138,152,166,.16);color:#d5dde4}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .pc-header-history-btn:hover:not(:disabled){background:rgba(15,23,32,.06);color:#243140}",
        "html[data-pc-ribbon] .pc-header-history-btn:disabled{opacity:.62;cursor:default}",
        "html[data-pc-ribbon] .pc-header-history-btn svg,html[data-pc-ribbon] .pc-header-history-btn img{width:20px;height:20px;flex:none}",
        "html[data-pc-ribbon] .pc-header-history-btn .toolbar-short-label{display:inline !important;font-size:13px;font-weight:600;color:inherit;white-space:nowrap}",
        "html[data-pc-ribbon] .pc-header-history-btn[hidden],html[data-pc-ribbon] .pc-header-more[hidden]{display:none !important}",
        "html[data-pc-ribbon] .pc-ribbon-chevron:hover{background:rgba(138,152,166,.16);color:#d5dde4}",
        "html[data-pc-ribbon] .pc-ribbon-chevron.is-collapsed svg{transform:scaleY(-1)}",
        "html[data-pc-ribbon] .toolbar-mode-content .toolbar-icon,html[data-pc-ribbon] .toolbar-mode-content .action-icon-button,html[data-pc-ribbon] .toolbar-mode-content .shape-menu-trigger{display:inline-flex !important;flex:0 0 auto !important;flex-direction:row !important;align-items:center !important;justify-content:flex-start !important;gap:6px !important;width:auto !important;min-width:max-content !important;max-width:none !important;height:42px !important;min-height:0 !important;padding:0 12px !important;margin:0 !important;overflow:visible !important}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .toolbar-mode-content .toolbar-icon,html[data-pc-ribbon]:not([data-theme=dark]) .toolbar-mode-content .action-icon-button,html[data-pc-ribbon]:not([data-theme=dark]) .toolbar-mode-content .shape-menu-trigger{color:#2a3140 !important}",
        "html[data-pc-ribbon] .toolbar-mode-content .toolbar-icon:hover:not(.disabled):not([aria-disabled='true']),html[data-pc-ribbon] .toolbar-mode-content .action-icon-button:hover:not(.disabled),html[data-pc-ribbon] .toolbar-mode-content .shape-menu-trigger:hover{background:rgba(138,152,166,.16) !important;color:#d5dde4 !important}",
        "html[data-pc-ribbon]:not([data-theme=dark]) .toolbar-mode-content .toolbar-icon:hover:not(.disabled),html[data-pc-ribbon]:not([data-theme=dark]) .toolbar-mode-content .action-icon-button:hover,html[data-pc-ribbon]:not([data-theme=dark]) .toolbar-mode-content .shape-menu-trigger:hover{background:rgba(15,23,32,.06) !important;color:#243140 !important}",
        "html[data-pc-ribbon] .toolbar-mode-content [data-pc-on='0'],html[data-pc-ribbon] .toolbar-mode-content [data-pc-overflow='1'],html[data-pc-ribbon] .toolbar-mode-content [hidden]{display:none !important}",
        "html[data-pc-ribbon] .toolbar-mode-content .toolbar-icon.disabled,html[data-pc-ribbon] .toolbar-mode-content .toolbar-icon[aria-disabled='true'],html[data-pc-ribbon] .toolbar-mode-content .action-icon-button[aria-disabled='true']{opacity:.62 !important}",
        "html[data-pc-ribbon] .toolbar-mode-content .toolbar-icon.active,html[data-pc-ribbon] .toolbar-mode-content .shape-menu-trigger.active{color:inherit}",
        "html[data-pc-ribbon] .toolbar-mode-content svg,html[data-pc-ribbon] .toolbar-mode-content img{width:18px !important;height:18px !important;flex:none}",
        "html[data-pc-ribbon] .toolbar-mode-content .toolbar-short-label{display:inline !important;margin:0 !important;max-width:none !important;width:auto !important;font-size:12.5px !important;font-weight:600 !important;line-height:1 !important;white-space:nowrap !important;text-align:left !important;color:inherit !important}",
        
        
        "html[data-pc-ribbon] .pc-ribbon-split{margin-left:6px !important}",
        "html[data-pc-ribbon] .shape-menu-dropdown{position:fixed !important;z-index:80 !important}",
        "html[data-pc-shape-quiet] .shape-menu-dropdown{visibility:hidden !important}",
        "html[data-pc-ribbon] .pc-ribbon-more-menu{position:fixed;z-index:85;display:grid;gap:2px;min-width:180px;max-height:70vh;overflow:auto;padding:6px;background:var(--toolbar-bg,#2b2116);color:#d5dde4;border:1px solid var(--toolbar-edge,#544434);border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,.35)}",
        "html[data-pc-ribbon] .pc-ribbon-more-item{display:block;width:100%;text-align:left;background:transparent;border:0;color:inherit;font:600 13px/1.2 var(--font-ui,Arial,sans-serif);padding:7px 8px;border-radius:6px;cursor:pointer}",
        "html[data-pc-ribbon] .pc-ribbon-more-item:hover:not(:disabled){background:rgba(138,152,166,.16)}",
        "html[data-pc-ribbon] .pc-ribbon-more-item:disabled{opacity:.62;cursor:default}"
      ].join("");
      document.head.appendChild(css);
    }
    apply();
    var root = document.querySelector(".printcaddy-editor") || document.body;
    watcher = new MutationObserver(function (list) { if (list.some(matters)) schedule(); });
    watcher.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "aria-disabled", "disabled", "aria-label", "title"] });
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-pc-shape-quiet", "data-theme", "lang"] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    document.addEventListener("click", function (e) {
      if (moreMenu && !moreMenu.contains(e.target) && !(e.target.closest && e.target.closest(".pc-ribbon-more"))) closeMore();
      if (pinMenu && !pinMenu.contains(e.target) && !(e.target.closest && e.target.closest(".pc-ribbon-pin-more"))) closePinMenu();
      if (headerMore && !headerMore.contains(e.target) && !(e.target.closest && e.target.closest(".pc-header-more"))) closeHeaderMore();
    });
    window.addEventListener("resize", function () { closeMore(); schedule(); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeMore(); closePinMenu(); closeHeaderMore(); }
    });
  }

  window.PrintCADRibbon = {
    setTab: setTab,
    setCollapsed: setCollapsed,
    mapping: function () { apply(); return placed; },
    tab: function () { return tab; }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
