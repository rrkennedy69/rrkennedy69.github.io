/* Menus of liquid glass. A menu runs out of the button that opens it, as one piece of glass: button and menu are one outline with
   soft inner corners. The menus themselves stay the app's own; this draws the glass behind them and moves it. */
(function () {
  "use strict";
  var MENUS = ".shape-menu-dropdown, .sketch-shape-menu-dropdown, .theme-dropdown-menu, .visibility-dropdown, .pc-ribbon-more-menu, .shape-context-menu, .snap-menu";
  var PAD = 5, ROUND = 26, INNER = 30, MARGIN = 44;
  var SVG = "http://www.w3.org/2000/svg";
  var last = null, open = [], running = false, uid = 0;
  var calm = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  // The button that was pressed last, by hand or by key: the menu that appears next belongs to it.
  // Pressing the button of an open Shapes panel closes the panel already on the way down; its click must not open it again.
  var pressed = null;
  window.addEventListener("pointerdown", function (e) {
    var button = e.target && e.target.closest && e.target.closest("[data-pc-liquid-trigger]");
    pressed = button && open.some(function (g) { return g.trigger === button && !g.closing && g.menu.classList.contains("shape-menu-dropdown"); }) ? button : null;
  }, true);
  window.addEventListener("click", function (e) {
    var again = pressed && pressed.contains(e.target); pressed = null;
    if (again && !document.querySelector(".shape-menu-dropdown")) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!e.isTrusted || !e.target || !e.target.closest) return;
    var button = e.target.closest("button, [role=button]");
    last = button && !button.closest(MENUS) ? { button: button, at: Date.now() } : null;
  }, true);

  function box(el) { var r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }
  /** The glass of a menu: a little larger than the menu itself, except round the Shapes panel, which has its own margins. */
  function around(menu) {
    var b = box(menu), m = menu.classList.contains("shape-menu-dropdown") ? 0 : 4;
    return { l: b.l - m, r: b.r + m, t: b.t - m, b: b.b + m };
  }
  function shown(el) { if (!el || !el.isConnected) return false; var r = el.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.bottom > 0 && r.right > 0 && r.left < innerWidth && r.top < innerHeight; }
  function triggerOf(menu) {
    if (menu.classList.contains("shape-context-menu")) return null;
    if (last && Date.now() - last.at < 700 && shown(last.button)) return last.button;
    if (menu.classList.contains("theme-dropdown-menu")) return menu.parentElement && menu.parentElement.querySelector("button");
    if (menu.classList.contains("shape-menu-dropdown")) {
      var all = document.querySelectorAll('[data-pc-history="add-shape"], .shape-menu-trigger');
      for (var i = 0; i < all.length; i++) if (shown(all[i])) return all[i];
    }
    return null;
  }

  /** One outline round the button (T) and the menu (P); without T, or with T somewhere else, round the menu alone. */
  function outline(T, P, joined, round) {
    var n = function (v) { return Math.round(v * 100) / 100; };
    var w = Math.max(2, P.r - P.l), h = Math.max(2, P.b - P.t), rp = Math.min(round, w / 2, h / 2);
    if (!joined) {
      return "M" + n(P.l + rp) + " " + n(P.t) + "H" + n(P.r - rp) + "A" + n(rp) + " " + n(rp) + " 0 0 1 " + n(P.r) + " " + n(P.t + rp) + "V" + n(P.b - rp) + "A" + n(rp) + " " + n(rp) + " 0 0 1 " + n(P.r - rp) + " " + n(P.b) +
        "H" + n(P.l + rp) + "A" + n(rp) + " " + n(rp) + " 0 0 1 " + n(P.l) + " " + n(P.b - rp) + "V" + n(P.t + rp) + "A" + n(rp) + " " + n(rp) + " 0 0 1 " + n(P.l + rp) + " " + n(P.t) + "Z";
    }
    // A menu above its button is the same outline upside down.
    var s = joined, top = s > 0 ? T.t : -T.b, bottom = s > 0 ? P.b : -P.t, t = s > 0 ? P.t : -P.b;
    var rt = Math.min(18, (T.r - T.l) / 2, (T.b - T.t) / 2);
    t = Math.max(t, top + rt + 1); bottom = Math.max(bottom, t + 2);
    var l = Math.min(P.l, T.l), r = Math.max(P.r, T.r);
    rp = Math.min(round, (r - l) / 2, (bottom - t) / 2);
    var cl = Math.min(INNER, t - top - rt, (T.l - l) / 2), cr = Math.min(INNER, t - top - rt, (r - T.r) / 2);
    var pl = Math.min(rp, T.l - l - cl), pr = Math.min(rp, r - T.r - cr);
    var out = s > 0 ? 1 : 0, y = function (v) { return n(s * v); };
    var arc = function (q, sweep, x, v) { return "A" + n(Math.max(q, 0.01)) + " " + n(Math.max(q, 0.01)) + " 0 0 " + (sweep ? out : 1 - out) + " " + n(x) + " " + y(v); };
    return "M" + n(T.l + rt) + " " + y(top) + "H" + n(T.r - rt) + arc(rt, 1, T.r, top + rt) + "V" + y(t - cr) + arc(cr, 0, T.r + cr, t) + "H" + n(r - pr) + arc(pr, 1, r, t + pr) +
      "V" + y(bottom - rp) + arc(rp, 1, r - rp, bottom) + "H" + n(l + rp) + arc(rp, 1, l, bottom - rp) + "V" + y(t + pl) + arc(pl, 1, l + pl, t) +
      "H" + n(T.l - cl) + arc(cl, 0, T.l, t - cl) + "V" + y(top + rt) + arc(rt, 1, T.l + rt, top) + "Z";
  }
  function joins(T, P) {
    if (!T || P.l > T.l + 18 || P.r < T.r - 18) return 0;
    if (P.t >= T.b - PAD - 6 && P.t - T.b < 30) return 1;
    if (P.b <= T.t + PAD + 6 && T.t - P.b < 30) return -1;
    return 0;
  }

  /** The Add shape panel and the visibility list hang from their button, unless the panel was put somewhere else by hand. */
  function dock(menu, trigger) {
    if (!trigger || !menu.matches(".shape-menu-dropdown, .visibility-dropdown")) return;
    // (The visibility list brings a place of its own, but that of a button the ribbon has taken away.)
    if (menu.classList.contains("shape-menu-dropdown") && (menu.style.left || menu.style.top)) return;
    if (document.documentElement.classList.contains("printcad-phone") && menu.classList.contains("shape-menu-dropdown")) return;
    var T = box(trigger), zoom = parseFloat(getComputedStyle(menu).zoom) || 1, w = menu.getBoundingClientRect().width;
    var top = T.b + PAD + 10, left = Math.max(10, Math.min((T.l + T.r) / 2 - w / 2, innerWidth - w - 10));
    menu.style.setProperty("--pc-liquid-left", left / zoom + "px");
    menu.style.setProperty("--pc-liquid-top", top / zoom + "px");
    menu.style.setProperty("--pc-liquid-height", (innerHeight - top - 14) / zoom + "px");
    menu.setAttribute("data-pc-liquid-dock", "");
    // What the place counts from can be a part of the page and not the window: put right by what comes out.
    var got = menu.getBoundingClientRect();
    menu.style.setProperty("--pc-liquid-left", (2 * left - got.left) / zoom + "px");
    menu.style.setProperty("--pc-liquid-top", (2 * top - got.top) / zoom + "px");
  }

  function label(trigger, T, host) {
    var style = getComputedStyle(trigger), copy = document.createElement("div");
    copy.className = "pc-liquid-label";
    [].forEach.call(trigger.childNodes, function (n) { copy.appendChild(n.cloneNode(true)); });
    [].forEach.call(copy.querySelectorAll("[id]"), function (n) { n.removeAttribute("id"); });
    // The pictures and words keep the size they have in the button.
    var a = trigger.querySelectorAll("*"), b = copy.querySelectorAll("*");
    for (var i = 0; i < a.length && i < b.length; i++) {
      var c = getComputedStyle(a[i]);
      ["display", "width", "height", "font", "letterSpacing", "opacity", "stroke", "fill", "strokeWidth", "position", "margin", "whiteSpace", "visibility", "boxSizing", "flex", "alignSelf", "textAlign", "lineHeight", "maxWidth", "minWidth", "overflow", "overflowWrap", "webkitBoxOrient", "webkitLineClamp", "top", "left", "right", "bottom", "transform"].forEach(function (k) { b[i].style.setProperty(k.replace(/^webkit/, "-webkit").replace(/[A-Z]/g, function (l) { return "-" + l.toLowerCase(); }), c[k], "important"); });
    }
    ["font", "letterSpacing", "color", "display", "flexDirection", "alignItems", "justifyContent", "gap", "padding", "gridTemplateColumns", "gridAutoFlow", "placeItems", "whiteSpace", "textAlign"].forEach(function (k) { copy.style[k] = style[k]; });
    copy.style.width = T.r - T.l + "px"; copy.style.height = T.b - T.t + "px";
    host.appendChild(copy);
    return copy;
  }

  function attach(menu) {
    if (menu.hasAttribute("data-pc-liquid") || !menu.isConnected || !menu.parentElement) return;
    if (document.documentElement.hasAttribute("data-pc-shape-quiet")) return;
    var trigger = triggerOf(menu);
    // The same menu opened again while it was still running back.
    open.slice().forEach(function (g) { if ((g.closing || !g.menu.isConnected) && g.trigger === trigger) end(g); });
    menu.setAttribute("data-pc-liquid", "");
    dock(menu, trigger);
    var z = parseInt(getComputedStyle(menu).zIndex, 10) || 60, id = "pc-liquid-" + ++uid;
    var glass = document.createElement("div");
    glass.className = "pc-liquid-glass"; glass.setAttribute("aria-hidden", "true"); glass.style.zIndex = String(z - 1);
    glass.innerHTML = '<svg class="pc-liquid-shadow"><path/></svg><div class="pc-liquid-fill"></div><svg class="pc-liquid-rim"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" class="a"/><stop offset="0.45" class="b"/><stop offset="1" class="c"/></linearGradient><clipPath id="' + id + '-c"><path/></clipPath></defs><path class="lens" clip-path="url(#' + id + '-c)"/><path class="edge" stroke="url(#' + id + ')"/></svg>';
    menu.parentElement.insertBefore(glass, menu);
    var g = { menu: menu, trigger: trigger, glass: glass, fill: glass.children[1], svgs: glass.querySelectorAll("svg"), paths: glass.querySelectorAll("path"), shadow: glass.querySelector(".pc-liquid-shadow"), start: performance.now(), before: 0, key: "" };
    var P = around(menu), T = trigger ? box(trigger) : null;
    if (T) { T.l -= PAD; T.r += PAD; T.t -= PAD; T.b += PAD; }
    g.T = T; g.joined = joins(T, P);
    if (g.joined) {
      trigger.setAttribute("data-pc-liquid-trigger", "");
      var host = document.createElement("div");
      host.className = "pc-liquid-host"; host.setAttribute("aria-hidden", "true"); host.style.zIndex = String(z + 1);
      menu.parentElement.insertBefore(host, menu);
      g.host = host; g.label = label(trigger, box(trigger), host);
    }
    var from = T || { l: P.l, r: P.l + 40, t: P.t, b: P.t + 40 };
    g.now = calm.matches ? copyBox(P) : copyBox(from);
    g.speed = { l: 0, r: 0, t: 0, b: 0 };
    g.goal = P;
    if (!calm.matches) menu.setAttribute("data-pc-liquid-opening", "");
    open.push(g);
    draw(g, true);
    if (!running) { running = true; requestAnimationFrame(tick); }
  }
  function copyBox(b) { return { l: b.l, r: b.r, t: b.t, b: b.b }; }

  // How each side follows: down first, then to the sides with a little too much swing, as a drop does.
  var OPEN = { t: [430, 38, 0], b: [330, 29, 0], l: [270, 24, 0.055], r: [270, 24, 0.055] };
  var CLOSE = { t: [1000, 62, 0], b: [900, 58, 0], l: [1100, 64, 0], r: [1100, 64, 0] };
  function move(g, dt, age) {
    var law = g.closing ? CLOSE : OPEN, still = true;
    ["l", "r", "t", "b"].forEach(function (k) {
      if (age < law[k][2]) { still = false; return; }
      for (var n = Math.max(1, Math.ceil(dt / 0.004)), i = 0; i < n; i++) {
        g.speed[k] += (law[k][0] * (g.goal[k] - g.now[k]) - law[k][1] * g.speed[k]) * dt / n;
        g.now[k] += g.speed[k] * dt / n;
      }
      if (Math.abs(g.goal[k] - g.now[k]) > 0.3 || Math.abs(g.speed[k]) > 6) still = false;
    });
    if (still) g.now = copyBox(g.goal);
    return still;
  }

  /** While the glass still spreads, the contents show only where it has got to. (A mask, not a clip: a quick tap must still reach the menu.) */
  function reveal(g) {
    var style = g.menu.style, names = ["mask", "-webkit-mask"];
    if (g.settled || g.closing) { names.forEach(function (n) { style.removeProperty(n); }); g.masked = false; return; }
    var zoom = parseFloat(getComputedStyle(g.menu).zoom) || 1, m = box(g.menu);
    var l = Math.max(0, g.now.l - m.l), t = Math.max(0, g.now.t - m.t), w = Math.max(0, Math.min(g.now.r, m.r) - m.l - l), h = Math.max(0, Math.min(g.now.b, m.b) - m.t - t);
    var value = "linear-gradient(#000, #000) " + l / zoom + "px " + t / zoom + "px / " + w / zoom + "px " + h / zoom + "px no-repeat border-box";
    names.forEach(function (n) { style.setProperty(n, value); });
    g.masked = true;
  }

  function draw(g, force) {
    var P = g.now, T = g.joined ? g.T : null;
    var key = [P.l, P.r, P.t, P.b, T && T.l, T && T.t, innerWidth].map(function (v) { return Math.round((v || 0) * 10); }).join();
    if (!g.closing && !calm.matches && (!g.settled || g.masked)) reveal(g);
    if (!force && key === g.key) return;
    g.key = key;
    var goal = g.goal, a = T || goal;
    var x = Math.min(goal.l, a.l, P.l) - MARGIN, y = Math.min(goal.t, a.t, P.t) - MARGIN, w = Math.max(goal.r, a.r, P.r) + MARGIN - x, h = Math.max(goal.b, a.b, P.b) + MARGIN - y;
    // What "fixed" counts from can be a part of the page and not the window.
    g.glass.style.left = "0px"; g.glass.style.top = "0px";
    var zero = g.glass.getBoundingClientRect();
    g.glass.style.left = x - zero.left + "px"; g.glass.style.top = y - zero.top + "px"; g.glass.style.width = w + "px"; g.glass.style.height = h + "px";
    var put = function (b) { return { l: b.l - x, r: b.r - x, t: b.t - y, b: b.b - y }; };
    var size = Math.min(P.r - P.l, P.b - P.t), full = Math.min(goal.r - goal.l, goal.b - goal.t) || 1;
    var d = outline(T && put(T), put(P), g.joined, ROUND + 40 * Math.max(0, 1 - size / full));
    for (var i = 0; i < g.svgs.length; i++) { g.svgs[i].setAttribute("width", w); g.svgs[i].setAttribute("height", h); }
    for (i = 0; i < g.paths.length; i++) g.paths[i].setAttribute("d", d);
    g.fill.style.clipPath = 'path("' + d + '")';
    if (g.label && T) {
      g.host.style.left = "0px"; g.host.style.top = "0px";
      var at = g.host.getBoundingClientRect();
      g.host.style.left = T.l + PAD - at.left + "px"; g.host.style.top = T.t + PAD - at.top + "px";
    }
  }

  function end(g) {
    open.splice(open.indexOf(g), 1);
    g.glass.remove(); if (g.host) g.host.remove();
    if (g.trigger) g.trigger.removeAttribute("data-pc-liquid-trigger");
  }

  function tick(time) {
    open.slice().forEach(function (g) {
      var dt = Math.min(0.12, g.before ? (time - g.before) / 1000 : 0.016); g.before = time;
      var here = g.menu.isConnected && g.menu.getClientRects().length > 0;
      if (!here && !g.closing) {
        g.closing = true; g.settled = false; g.start = time;
        g.goal = g.joined ? copyBox(g.T) : { l: g.now.l + 24, r: g.now.r - 24, t: g.now.t + 8, b: g.now.b - 24 };
        if (g.joined) g.goal[g.joined > 0 ? "t" : "b"] = g.joined > 0 ? g.T.b - 2 : g.T.t + 2;
        g.glass.classList.add("closing");
        if (calm.matches) return end(g);
      }
      if (!g.closing) {
        // The menu can be dragged, pulled larger, or shift with the window: the glass goes with it.
        g.goal = around(g.menu);
        if (g.trigger) { var T = box(g.trigger); g.T = { l: T.l - PAD, r: T.r + PAD, t: T.t - PAD, b: T.b + PAD }; }
        var joined = shown(g.trigger) ? joins(g.T, g.goal) : 0;
        if (joined !== g.joined && g.settled) {
          g.joined = joined;
          if (g.host) g.host.style.display = joined ? "" : "none";
          if (g.trigger) { if (joined && g.host) g.trigger.setAttribute("data-pc-liquid-trigger", ""); else g.trigger.removeAttribute("data-pc-liquid-trigger"); }
        }
      }
      if (g.settled && !g.closing) g.now = copyBox(g.goal);
      else if (move(g, dt, (time - g.start) / 1000) || (!g.closing && time - g.start > 800)) {
        if (!g.closing) g.now = copyBox(g.goal);
        if (g.closing) return end(g);
        g.settled = true; g.glass.classList.add("settled"); g.menu.removeAttribute("data-pc-liquid-opening");
      }
      if (g.closing && time - g.start > 260) return end(g);
      draw(g);
    });
    if (open.length) requestAnimationFrame(tick); else running = false;
  }

  new MutationObserver(function (list) {
    list.forEach(function (m) {
      [].forEach.call(m.addedNodes, function (n) {
        if (n.nodeType !== 1) return;
        var menus = n.matches(MENUS) ? [n] : n.querySelectorAll ? n.querySelectorAll(MENUS) : [];
        // Its place may still be set by the code that opened it, before the next picture.
        [].forEach.call(menus, function (menu) { Promise.resolve().then(function () { attach(menu); }); });
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
