/* Version 1.0.17: Settings language, Apple Pencil Quick Menu, and Z-lift stays in CSS. */
(function () {
  var PENCIL_KEY = "printcaddy.applePencilQuickMenu";
  var QUICK_KEY = "printcaddy.quickMenu";
  var QUICK_DEFAULT = ["undo", "redo", "delete", "duplicate", "group", "ungroup", "add-shape", "align", "toggle-hidden"];
  var QUICK_LABELS = {
    undo: "Undo",
    redo: "Redo",
    delete: "Delete",
    duplicate: "Duplicate",
    group: "Group",
    ungroup: "Ungroup",
    "add-shape": "Add shape",
    align: "Align",
    "toggle-hidden": "Hide selected",
    copy: "Copy",
    paste: "Paste",
    mirror: "Mirror",
    drop: "Drop",
    "layFlat": "Lay flat"
  };
  var QUICK_SHORT = {
    undo: "Undo",
    redo: "Redo",
    delete: "Delete",
    duplicate: "Duplicate",
    group: "Group",
    ungroup: "Ungroup",
    "add-shape": "Add",
    align: "Align",
    "toggle-hidden": "Hide",
    copy: "Copy",
    paste: "Paste",
    mirror: "Mirror",
    drop: "Drop",
    "layFlat": "Lay flat"
  };
  var QUICK_ICONS = {
    undo: "<path d='M9 8H5V4'/><path d='M5 8a7 7 0 1 1 1.4 7.2'/>",
    redo: "<path d='M15 8h4V4'/><path d='M19 8a7 7 0 1 0-1.4 7.2'/>",
    delete: "<path d='M5 7h14'/><path d='M9 7V5h6v2'/><path d='M8 7l1 12h6l1-12'/>",
    duplicate: "<rect x='8' y='8' width='11' height='11' rx='2'/><path d='M5 16V6a2 2 0 0 1 2-2h10'/>",
    group: "<rect x='4' y='4' width='7' height='7' rx='1.4'/><rect x='13' y='13' width='7' height='7' rx='1.4'/><path d='M11 7.5h2.5V10'/>",
    ungroup: "<rect x='4' y='4' width='7' height='7' rx='1.4'/><rect x='13' y='13' width='7' height='7' rx='1.4'/>",
    "add-shape": "<rect x='5' y='5' width='14' height='14' rx='2'/><path d='M12 9v6M9 12h6'/>",
    align: "<path d='M4 6h16M4 12h10M4 18h13'/>",
    "toggle-hidden": "<path d='M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z'/><circle cx='12' cy='12' r='2.4'/><path d='M4 4l16 16'/>",
    copy: "<rect x='8' y='8' width='11' height='11' rx='2'/><path d='M5 15V6a2 2 0 0 1 2-2h9'/>",
    paste: "<path d='M8 5h8v3H8z'/><rect x='6' y='7' width='12' height='13' rx='2'/>",
    mirror: "<path d='M12 4v16'/><path d='M8 8L4 12l4 4'/><path d='M16 8l4 4-4 4'/>",
    drop: "<path d='M12 4v12'/><path d='M8 12l4 4 4-4'/><path d='M5 20h14'/>",
    layFlat: "<path d='M4 16h16'/><path d='M7 16l5-9 5 9'/>",
    more: "<circle cx='6' cy='12' r='1.5'/><circle cx='12' cy='12' r='1.5'/><circle cx='18' cy='12' r='1.5'/>"
  };
  function arcMax() {
    return window.innerWidth < 1100 ? 7 : 8;
  }
  var QUICK_GROUPS = [
    { name: "Edit", keys: ["undo", "redo", "delete", "duplicate", "copy", "paste"] },
    { name: "Arrange", keys: ["group", "ungroup", "align", "mirror", "drop", "layFlat"] },
    { name: "Create", keys: ["add-shape", "toggle-hidden"] }
  ];
  var langPage = false;
  var pencilPage = false;
  var holdId = null;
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

  function sourceButton(key) {
    var header = document.querySelector('.pc-header-history [data-pc-history="' + key + '"]');
    if (header) return header;
    var nodes = document.querySelectorAll("[data-pc-key]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].dataset.pcKey === key) return nodes[i];
    }
    var labels = { delete: "Delete", undo: "Undo", redo: "Redo", duplicate: "Duplicate", group: "Group", ungroup: "Ungroup", align: "Align", "toggle-hidden": "Hide selected", "add-shape": "Add shape" };
    var want = labels[key];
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
    btn.setAttribute("data-testid", "quick-hold");
    btn.textContent = "";
    document.body.appendChild(btn);
    btn.addEventListener("pointerdown", function (e) {
      if (!pencilOn()) return;
      e.preventDefault();
      holdId = e.pointerId;
      btn.setPointerCapture(e.pointerId);
      btn.setAttribute("aria-pressed", "true");
      openMenu();
    });
    btn.addEventListener("pointerup", function (e) {
      if (e.pointerId !== holdId) return;
      releaseHold();
    });
    btn.addEventListener("pointercancel", function (e) {
      if (e.pointerId !== holdId) return;
      releaseHold();
    });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    return btn;
  }
  function releaseHold() {
    holdId = null;
    var btn = document.querySelector(".pc-quick-hold");
    if (btn) btn.setAttribute("aria-pressed", "false");
    closeMenu();
  }
  function syncHold() {
    var editor = document.querySelector(".secondary-toolbar, .layerling-editor, .workplane-stage");
    document.documentElement.dataset.pcPencil = pencilOn() ? "1" : "0";
    if (!editor) {
      var stale = document.querySelector(".pc-quick-hold");
      if (stale) stale.remove();
      return;
    }
    var btn = ensureHold();
    var on = pencilOn();
    btn.hidden = !on;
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
    track.setAttribute("stroke", "rgba(55, 57, 62, 0.18)");
    track.setAttribute("stroke-width", String(geom.stroke));
    track.setAttribute("stroke-linecap", "round");
    var edge = document.createElementNS("http://www.w3.org/2000/svg", "path");
    edge.setAttribute("class", "pc-quick-arc-edge");
    edge.setAttribute("d", d);
    svg.appendChild(track);
    svg.appendChild(edge);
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
    try { menu.focus({ preventScroll: true }); } catch (e) { menu.focus(); }
  }
  function closeMenu() {
    var menu = document.querySelector(".pc-quick-menu");
    var backdrop = document.querySelector(".pc-quick-backdrop");
    moreOpen = false;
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
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    nav.appendChild(btn);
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
    var list = page.querySelector(".pc-quick-tools-list");
    var query = ((page.querySelector(".pc-quick-tools-search") || {}).value || "").trim().toLowerCase();
    var selected = readQuick();
    list.innerHTML = "";
    QUICK_GROUPS.forEach(function (group) {
      var keys = group.keys.filter(function (key) {
        return !query || (QUICK_LABELS[key] || key).toLowerCase().indexOf(query) >= 0 || key.indexOf(query) >= 0;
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
      e.stopPropagation();
      langPage = true;
      pencilPage = false;
      modal.dataset.pcLangPage = "1";
      delete modal.dataset.pcPencilPage;
      delete modal.dataset.pcHeaderPage;
      markNav(nav, e.currentTarget);
      renderLanguagePage();
    });
    addNav(nav, "data-pc-pencil-nav", "Apple Pencil", function (e) {
      e.preventDefault();
      e.stopPropagation();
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
      pencil.innerHTML = '<div class="workspace-section-heading"><strong>Apple Pencil</strong><span>Show the bottom-left hold button and choose Quick Menu actions.</span></div>'
        + '<label class="pc-pencil-toggle"><span><strong>Apple Pencil Quick Menu</strong><small>Show the hold button in the editor. Off hides it completely.</small></span><input type="checkbox" data-pc-pencil-toggle></label>'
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
    window.addEventListener("pointerup", function (e) {
      if (holdId != null && e.pointerId === holdId) releaseHold();
    });
    window.addEventListener("pointercancel", function (e) {
      if (holdId != null && e.pointerId === holdId) releaseHold();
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
