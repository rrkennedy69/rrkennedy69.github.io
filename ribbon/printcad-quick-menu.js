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
  var QUICK_GROUPS = [
    { name: "Edit", keys: ["undo", "redo", "delete", "duplicate", "copy", "paste"] },
    { name: "Arrange", keys: ["group", "ungroup", "align", "mirror", "drop", "layFlat"] },
    { name: "Create", keys: ["add-shape", "toggle-hidden"] }
  ];
  var langPage = false;
  var pencilPage = false;
  var holdId = null;
  var menuOpen = false;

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
    btn.innerHTML = "<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 5v14\"/><path d=\"M5 12h14\"/></svg>";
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

  function ensureMenu() {
    var menu = document.querySelector(".pc-quick-menu");
    if (menu) return menu;
    var backdrop = document.createElement("div");
    backdrop.className = "pc-quick-backdrop";
    document.body.appendChild(backdrop);
    menu = document.createElement("div");
    menu.className = "pc-quick-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Quick Menu");
    menu.setAttribute("data-testid", "quick-menu");
    document.body.appendChild(menu);
    renderMenuItems();
    return menu;
  }
  function renderMenuItems() {
    var menu = document.querySelector(".pc-quick-menu");
    if (!menu) return;
    menu.innerHTML = "";
    readQuick().forEach(function (key) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.pcQuick = key;
      btn.setAttribute("role", "menuitem");
      btn.textContent = QUICK_LABELS[key] || key;
      btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        fire(key);
        closeMenu();
      });
      menu.appendChild(btn);
    });
  }
  function openMenu() {
    var menu = ensureMenu();
    var backdrop = document.querySelector(".pc-quick-backdrop");
    renderMenuItems();
    menu.classList.remove("is-closing");
    menu.classList.add("is-open");
    if (backdrop) backdrop.classList.add("is-open");
    menuOpen = true;
  }
  function closeMenu() {
    var menu = document.querySelector(".pc-quick-menu");
    var backdrop = document.querySelector(".pc-quick-backdrop");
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
    window.addEventListener("resize", placeHold);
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
