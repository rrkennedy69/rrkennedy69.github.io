/* The welcome screen: who you are, your passcode or Face ID, and then Google Drive is brought up to date. It is there
 * each time PrintCaddy is opened anew. The tap that opens it is also what a browser needs before Google may be asked,
 * so Drive is connected from the start. The passcode keeps others out of this app on this device; it does not encrypt
 * the designs. It is kept as a salted hash, and Face ID never leaves the device: PrintCaddy only hears yes or no. */
(function () {
  "use strict";
  var KEY = "printcaddy.profile", OPEN = "printcaddy.unlocked", LEN = 4, ROUNDS = 150000;
  var S = window.PrintCADSync, cfg = window.PRINTCAD_CONFIG || {};
  if (!S || !cfg.googleClientId || !window.crypto || !crypto.subtle) return;
  function read() { try { var o = JSON.parse(localStorage.getItem(KEY) || "null"); return o && o.pass && o.salt ? o : null; } catch (e) { return null; } }
  function write(o) { try { if (o) localStorage.setItem(KEY, JSON.stringify(o)); else localStorage.removeItem(KEY); } catch (e) {} }
  function opened() { try { return sessionStorage.getItem(OPEN) === "1"; } catch (e) { return false; } }
  function setOpened(on) { try { if (on) sessionStorage.setItem(OPEN, "1"); else sessionStorage.removeItem(OPEN); } catch (e) {} }

  /* ---------- Avatars ---------- */
  var eyes = '<circle cx="24" cy="32" r="3" fill="#22282b"/><circle cx="40" cy="32" r="3" fill="#22282b"/>', dark = "#22282b";
  var AVATARS = [
    ["cube", "Print cube", "#bfe3d3", '<path d="M32 14 50 23v19L32 51 14 42V23z" fill="#2e9e6b"/><path d="M32 14 50 23 32 32 14 23z" fill="#7fd4ae"/><path d="M32 32v19L14 42V23z" fill="#51bb8b"/><circle cx="20" cy="35" r="2.2" fill="' + dark + '"/><circle cx="27" cy="38" r="2.2" fill="' + dark + '"/><path d="M20 40q3 4 7 3" stroke="' + dark + '" stroke-width="1.8" fill="none" stroke-linecap="round"/>'],
    ["robot", "Robot", "#cfe0f5", '<path d="M32 12v7" stroke="#5b6b7b" stroke-width="3"/><circle cx="32" cy="11" r="3.5" fill="#e0574c"/><rect x="14" y="19" width="36" height="29" rx="8" fill="#8fa3b8"/><rect x="19" y="25" width="26" height="13" rx="6" fill="#22303c"/><circle cx="26" cy="31.500" r="3" fill="#7fe3ff"/><circle cx="38" cy="31.500" r="3" fill="#7fe3ff"/><path d="M25 43h14" stroke="#22303c" stroke-width="2.500" stroke-linecap="round"/>'],
    ["cat", "Cat", "#ffe1c2", '<path d="M15 14 28 22H36L49 14V38Q49 52 32 52T15 38z" fill="#f0964a"/><path d="M18 19 25 23 18 28zM46 19 39 23 46 28z" fill="#ffd0a8"/>' + eyes + '<path d="M30 38h4l-2 2.500z" fill="#b2433b"/><path d="M32 41q-3 4-6 1M32 41q3 4 6 1M12 36h8M12 41l8-1M52 36h-8M52 41l-8-1" stroke="' + dark + '" stroke-width="1.600" fill="none" stroke-linecap="round"/>'],
    ["dog", "Dog", "#e6dccf", '<ellipse cx="32" cy="34" rx="16" ry="18" fill="#c99a63"/><path d="M18 18Q8 20 10 38q6 4 10-6zM46 18q10 2 8 20-6 4-10-6z" fill="#7a5230"/>' + eyes + '<ellipse cx="32" cy="42" rx="8" ry="6.500" fill="#f3e2c8"/><ellipse cx="32" cy="39" rx="3.500" ry="2.500" fill="' + dark + '"/><path d="M32 41v4" stroke="' + dark + '" stroke-width="1.600"/>'],
    ["fox", "Fox", "#d5ecd9", '<path d="M12 14 26 21H38L52 14 48 38 32 53 16 38z" fill="#e8703a"/><path d="M16 38 28 36 32 53zM48 38 36 36 32 53z" fill="#fff3e6"/><circle cx="24" cy="31" r="2.800" fill="' + dark + '"/><circle cx="40" cy="31" r="2.800" fill="' + dark + '"/><circle cx="32" cy="50" r="3" fill="' + dark + '"/>'],
    ["owl", "Owl", "#dcd3ee", '<path d="M16 14 26 18H38L48 14V40Q46 53 32 53T16 40z" fill="#7b62a8"/><circle cx="24" cy="30" r="8" fill="#fff"/><circle cx="40" cy="30" r="8" fill="#fff"/><circle cx="25" cy="30" r="3.500" fill="' + dark + '"/><circle cx="39" cy="30" r="3.500" fill="' + dark + '"/><path d="M29 36h6l-3 5z" fill="#f2b33d"/><path d="M25 45q3 3 7 0 4 3 7 0" stroke="#c9b8ea" stroke-width="2" fill="none"/>'],
    ["astronaut", "Astronaut", "#c9d3f2", '<circle cx="32" cy="31" r="19" fill="#f4f6fa"/><rect x="17" y="20" width="30" height="21" rx="10.500" fill="#24324f"/><path d="M21 27q3-4 9-4" stroke="#8fb7ff" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="10" y="27" width="5" height="9" rx="2.500" fill="#e0574c"/><rect x="49" y="27" width="5" height="9" rx="2.500" fill="#e0574c"/><path d="M22 50h20" stroke="#aab6c8" stroke-width="4" stroke-linecap="round"/>'],
    ["dragon", "Dragon", "#f6d3d3", '<path d="M18 12 24 21H40L46 12 47 34Q46 53 32 53T17 34z" fill="#c8453f"/><path d="M28 21l4-8 4 8z" fill="#f2b33d"/><circle cx="24" cy="30" r="4" fill="#ffe28a"/><circle cx="40" cy="30" r="4" fill="#ffe28a"/><path d="M24 27v6M40 27v6" stroke="' + dark + '" stroke-width="2"/><ellipse cx="32" cy="43" rx="9" ry="6" fill="#e8706a"/><circle cx="29" cy="42" r="1.500" fill="' + dark + '"/><circle cx="35" cy="42" r="1.500" fill="' + dark + '"/>'],
    ["octopus", "Octopus", "#cdeef0", '<path d="M16 32Q16 13 32 13T48 32V46q-3 6-6 0-3 6-6 0-4 6-8 0-3 6-6 0-3 6-6 0-3 3-4 0z" fill="#e07aa6"/>' + eyes + '<path d="M28 38q4 4 8 0" stroke="' + dark + '" stroke-width="2" fill="none" stroke-linecap="round"/>'],
    ["ghost", "Ghost", "#3b3f54", '<path d="M16 32Q16 12 32 12T48 32V52L42.600 47 37.300 52 32 47 26.700 52 21.400 47 16 52z" fill="#f6f7fb"/>' + eyes + '<ellipse cx="32" cy="40" rx="3" ry="4" fill="' + dark + '"/>'],
    ["pumpkin", "Pumpkin", "#453a52", '<path d="M32 20q0-8 6-9" stroke="#5c8a3a" stroke-width="4" fill="none" stroke-linecap="round"/><ellipse cx="21" cy="35" rx="10" ry="15" fill="#e07a22"/><ellipse cx="43" cy="35" rx="10" ry="15" fill="#e07a22"/><ellipse cx="32" cy="35" rx="11" ry="16" fill="#f3933a"/><path d="M21 28l7 4h-8zM43 28l-7 4h8zM20 39l5 3 4-2 3 3 3-3 4 2 5-3q-3 9-12 9t-12-9z" fill="' + dark + '"/>'],
    ["rocket", "Rocket", "#fbe6b5", '<path d="M32 9Q44 20 42 40H22Q20 20 32 9z" fill="#f4f6fa"/><path d="M32 9q7 6 9 14H23q2-8 9-14z" fill="#e0574c"/><circle cx="32" cy="29" r="5" fill="#2f80d8" stroke="#24324f" stroke-width="2"/><path d="M22 32 14 44l8-2zM42 32l8 12-8-2z" fill="#e0574c"/><path d="M27 42h10l-5 13z" fill="#f2a33d"/>']
  ];
  function avatar(id) {
    var a = AVATARS.filter(function (x) { return x[0] === id; })[0] || AVATARS[0];
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="' + a[2] + '"/>' + a[3] + "</svg>";
  }

  /* ---------- Passcode and Face ID ---------- */
  function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))); }
  function unb64(t) { return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); }); }
  function hash(code, salt) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"])
      .then(function (k) { return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(salt), iterations: ROUNDS }, k, 256); }).then(b64);
  }
  function withPass(p, code) { var salt = b64(crypto.getRandomValues(new Uint8Array(16))); return hash(code, salt).then(function (h) { return Object.assign({}, p, { salt: salt, pass: h, wrong: 0, until: 0 }); }); }
  var APPLE = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var FACE = APPLE ? "Face ID" : "face or fingerprint";
  function canFace() {
    var P = window.PublicKeyCredential;
    if (!P || !navigator.credentials || !P.isUserVerifyingPlatformAuthenticatorAvailable) return Promise.resolve(false);
    return P.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
  }
  function makeFace(p) {
    return navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: "PrintCaddy" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: p.name || "PrintCaddy", displayName: p.name || "PrintCaddy" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" }, attestation: "none", timeout: 60000
    } }).then(function (c) { return b64(c.rawId); });
  }
  function askFace(p) {
    return navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id: unb64(p.face), transports: ["internal"] }], userVerification: "required", timeout: 60000 } })
      .then(function (c) { // the device says itself that it knew the person, not only that somebody was there
        if (!(new Uint8Array(c.response.authenticatorData)[32] & 4)) throw new Error("not verified");
      });
  }

  /* ---------- The screen ---------- */
  var root = null, card = null, typed = "", onDigits = null, busy = false, stilled = [], watch = null, turn = 0;
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(text, fn, cls) { var b = el("button", cls || "pcw-main", text); b.type = "button"; b.addEventListener("click", fn); return b; }
  function still(n) { if (n !== root && n.nodeType === 1 && !/^(SCRIPT|STYLE|LINK)$/.test(n.tagName) && !n.inert) { n.inert = true; stilled.push(n); } }
  function keys(e) {
    if (!root) return;
    e.stopImmediatePropagation();
    var field = e.target && e.target.tagName === "INPUT";
    if (field) { if (e.key === "Enter") { var go = card.querySelector(".pcw-main"); if (go) { e.preventDefault(); go.click(); } } return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (onDigits && /^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (onDigits && e.key === "Backspace") { e.preventDefault(); press("back"); }
    else if (!/^(Tab|Enter| |Shift|F5|F12)$/.test(e.key)) e.preventDefault();
  }
  function show() {
    if (root) return;
    root = el("div", "pc-welcome"); root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Welcome to PrintCaddy");
    card = el("div", "pcw-card"); root.appendChild(card); document.body.appendChild(root);
    [].forEach.call(document.body.children, still);
    watch = new MutationObserver(function (list) { list.forEach(function (m) { [].forEach.call(m.addedNodes, still); }); }); watch.observe(document.body, { childList: true });
    window.addEventListener("keydown", keys, true);
    S.hold(true);
  }
  function leave() {
    if (!root) return;
    turn++; setOpened(true); S.hold(false); onDigits = null;
    var gone = root; root = null;
    window.removeEventListener("keydown", keys, true); if (watch) watch.disconnect();
    stilled.forEach(function (n) { n.inert = false; }); stilled = [];
    gone.classList.add("pcw-leaving"); setTimeout(function () { gone.remove(); }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420);
  }
  /* One page of the screen: its picture, words and what is below. */
  function page(o) {
    turn++; card.textContent = ""; onDigits = null; typed = ""; busy = false;
    if (o.logo) { var i = el("img", "pcw-logo"); i.src = "/assets/brand/app-icon-192.png"; i.alt = ""; card.appendChild(i); }
    if (o.face) { var f = el(o.faceTap ? "button" : "div", "pcw-face"); f.innerHTML = avatar(o.face); if (o.faceTap) { f.type = "button"; f.setAttribute("aria-label", o.faceLabel); f.addEventListener("click", o.faceTap); } card.appendChild(f); }
    var h = el("h1", "", o.title); card.appendChild(h);
    var t = el("p", "pcw-text", o.text || ""); t.setAttribute("role", "status"); card.appendChild(t);
    (o.body || []).forEach(function (n) { if (n) { card.appendChild(n); if (n.digits) onDigits = n.digits; } });
    return { say: function (m, bad) { t.textContent = m; t.classList.toggle("pcw-bad", !!bad); }, turn: turn };
  }
  function row() { var r = el("div", "pcw-row"); [].forEach.call(arguments, function (n) { if (n) r.appendChild(n); }); return r; }
  function pad(done, corner) {
    var w = el("div", "pcw-pad-wrap"), dots = el("div", "pcw-dots"), grid = el("div", "pcw-pad");
    dots.setAttribute("aria-hidden", "true");
    for (var i = 0; i < LEN; i++) dots.appendChild(el("i"));
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "corner", "0", "back"].forEach(function (k) {
      if (k === "corner") { grid.appendChild(corner || el("span")); return; }
      var b = btn(k === "back" ? "⌫" : k, function () { press(k); }, "pcw-key"); if (k === "back") b.setAttribute("aria-label", "Delete the last digit"); grid.appendChild(b);
    });
    w.appendChild(dots); w.appendChild(grid); w.digits = done; w.dots = dots; pad.now = w; return w;
  }
  function paint() { [].forEach.call(pad.now.dots.children, function (d, i) { d.className = i < typed.length ? "on" : ""; }); }
  function press(k) {
    if (busy || !onDigits) return;
    if (k === "back") typed = typed.slice(0, -1); else if (typed.length < LEN) typed += k;
    paint();
    if (typed.length === LEN) { var code = typed; typed = ""; onDigits(code); }
  }
  function shake() { var d = pad.now; d.classList.remove("pcw-shake"); void d.offsetWidth; d.classList.add("pcw-shake"); setTimeout(paint, 350); }
  function app() { return window.PrintCADApp; }
  function until(ok, ms) { return new Promise(function (yes, no) { var end = Date.now() + ms; (function look() { if (ok()) yes(); else if (Date.now() > end) no(new Error("slow")); else setTimeout(look, 80); })(); }); }

  /* ---------- Opening: connect, bring Drive up to date, go in ---------- */
  function connect(p) {
    var P = page({ face: p && p.avatar, logo: !p, title: p && p.name ? "Hello, " + p.name : "Hello", text: "Connecting to Google Drive…", body: [el("div", "pcw-bar"), btn("Open without waiting", leave, "pcw-link")] });
    var mine = P.turn, here = function () { return root && mine === turn; };
    if (!S.wantsDrive()) { leave(); return; }
    if (navigator.onLine === false) { P.say("You are offline. Changes stay on this device and sync later."); setTimeout(function () { if (here()) leave(); }, 1400); return; }
    (S.remaining() > 40 * 60000 ? Promise.resolve() : S.reconnect()).then(function () {
      if (here()) P.say("Syncing your designs…");
      return until(function () { return app() && window.PrintCADDrive; }, 20000).then(function () { return window.PrintCADDrive.fullSync(); });
    }).then(function () {
      if (!here()) return;
      card.classList.add("pcw-done"); P.say("Everything is up to date."); setTimeout(function () { if (here()) leave(); card.classList.remove("pcw-done"); }, 650);
    }, function (e) {
      if (!here()) return;
      var blocked = /popup_failed/.test(e && e.message || ""), on = S.isSignedIn();
      page({ face: p && p.avatar, logo: !p, title: blocked ? "One more tap" : on ? "The sync did not finish" : "Google Drive did not connect",
        text: blocked ? "Your browser wants a tap before it connects Google Drive." : "Nothing is lost. Changes stay on this device and are sent later.",
        body: [btn(blocked ? "Connect and Open" : "Try Again", function () { connect(p); }), btn("Open Anyway", leave, "pcw-link")] });
    });
  }

  /* ---------- Coming back ---------- */
  function lockPage() {
    var p = read(); if (!p) { hello(); return; }
    var P, faceBtn = null, timer = 0;
    function face() {
      if (busy) return; busy = true; P.say("Waiting for " + FACE + "…");
      askFace(p).then(function () { p = Object.assign(read() || p, { wrong: 0, until: 0 }); write(p); connect(p); }, function () { busy = false; P.say("That did not work. Enter your passcode.", true); });
    }
    if (p.face) { faceBtn = btn("", face, "pcw-key pcw-faceid"); faceBtn.setAttribute("aria-label", "Use " + FACE); faceBtn.innerHTML = FACE_ICON; }
    function waitOut() {
      clearTimeout(timer); var left = Math.ceil(((p.until || 0) - Date.now()) / 1000);
      if (left <= 0) { busy = false; P.say("Enter your passcode."); return; }
      busy = true; P.say("Too many wrong tries. Wait " + left + " s.", true); timer = setTimeout(function () { if (root && P.turn === turn) waitOut(); }, 1000);
    }
    P = page({ face: p.avatar, faceTap: p.face ? face : null, faceLabel: "Use " + FACE, title: "Welcome back" + (p.name ? ", " + p.name : ""),
      text: p.face ? "Tap your picture for " + FACE + ", or enter your passcode." : "Enter your passcode.",
      body: [pad(function (code) {
        busy = true;
        hash(code, p.salt).then(function (h) {
          if (h === p.pass) { p = Object.assign(p, { wrong: 0, until: 0 }); write(p); connect(p); return; }
          p.wrong = (p.wrong || 0) + 1; if (p.wrong >= 5) p.until = Date.now() + Math.min(600, 30 * Math.pow(2, p.wrong - 5)) * 1000; write(p);
          shake(); busy = false; if (p.until > Date.now()) waitOut(); else P.say("That is not your passcode.", true);
        });
      }, faceBtn), btn("Forgot passcode?", function () { forgot(p); }, "pcw-link")] });
    if (p.until > Date.now()) waitOut();
  }
  function forgot(p) {
    var P = page({ face: p.avatar, title: "Forgot your passcode?", text: "Sign in to " + (p.email || "the Google account you use here") + " and choose a new one.",
      body: [btn("Sign in with Google", function () {
        P.say("Waiting for Google…");
        S.connectOther({ hint: p.email }).then(function (other) {
          if (!root) return;
          if (!other.email || (p.email && other.email !== p.email)) { P.say("That is another account" + (p.email ? ". Use " + p.email + "." : "."), true); return; }
          choosePass(p, function (q) { write(q); connect(q); });
        }, function () { P.say("Google did not confirm it. Try again.", true); });
      }), btn("Back", lockPage, "pcw-link")] });
  }

  /* ---------- The first time ---------- */
  function hello() {
    var known = S.wantsDrive(), who = S.account();
    var P = page({ logo: true, title: "Welcome to PrintCaddy", text: known ? "Set up your welcome screen: a picture, a passcode, and " + FACE + " if your device has it." : "Sign in with Google and your designs are backed up and on all your devices.",
      body: [btn(known && who ? "Continue as " + who : "Sign in with Google", function () {
        P.say("Waiting for Google…"); var mine = P.turn;
        (known ? (S.remaining() > 60000 ? Promise.resolve() : S.reconnect()) : S.signIn()).then(function () { return S.about(); }).then(function (mail) { if (root && mine === turn) chooseFace({ email: mail || who || "" }); },
          function () { if (root && mine === turn) P.say("Google did not connect. Try again.", true); });
      }), btn("Use Without Signing In", leave, "pcw-link")] });
  }
  function chooseFace(p, done) {
    var grid = el("div", "pcw-avatars"), pick = p.avatar || "cube"; grid.setAttribute("role", "group"); grid.setAttribute("aria-label", "Pictures");
    AVATARS.forEach(function (a) {
      var b = btn("", function () { pick = a[0]; [].forEach.call(grid.children, function (n) { n.setAttribute("aria-pressed", String(n === b)); }); }, "pcw-avatar");
      b.innerHTML = avatar(a[0]); b.setAttribute("aria-label", a[1]); b.setAttribute("aria-pressed", String(a[0] === pick)); grid.appendChild(b);
    });
    var name = el("input", "pcw-name"); name.type = "text"; name.maxLength = 24; name.placeholder = "Your name (optional)"; name.setAttribute("aria-label", "Your name"); name.value = p.name || ""; name.autocomplete = "given-name";
    page({ title: "Choose your picture", body: [grid, name, btn(done ? "Save" : "Next", function () {
      var q = Object.assign({}, p, { avatar: pick, name: name.value.trim() });
      if (done) done(q); else choosePass(q, faceStep);
    }), done ? btn("Cancel", leave, "pcw-link") : null] });
  }
  function choosePass(p, done, cancel) {
    var first = "";
    var P = page({ face: p.avatar, title: "Choose a passcode", text: "4 digits you will remember.", body: [pad(function (code) {
      if (!first) { first = code; busy = true; setTimeout(function () { busy = false; paint(); P.say("Once more, to be sure."); }, 180); return; }
      if (code !== first) { first = ""; shake(); P.say("Those were not the same. Choose again.", true); return; }
      busy = true; withPass(p, code).then(done);
    }), cancel ? btn("Cancel", leave, "pcw-link") : null] });
  }
  function faceStep(p) {
    canFace().then(function (can) {
      if (!can) { write(p); connect(p); return; }
      var P = page({ face: p.avatar, title: "Use " + FACE + "?", text: "Open PrintCaddy with a look. Your passcode still works.", body: [btn("Turn On", function () {
        P.say("Waiting for " + FACE + "…");
        makeFace(p).then(function (id) { p = Object.assign({}, p, { face: id }); write(p); connect(p); }, function () { P.say("It was not turned on. Try again, or go on without it.", true); });
      }), btn("Not Now", function () { write(p); connect(p); }, "pcw-link")] });
    });
  }

  /* ---------- Settings ---------- */
  function panel() {
    var w = el("div", "pcd-settings pcw-settings"), head = el("div", "pcd-settings-head"), r = el("div", "pcd-row"), said = el("div", "pcd-where");
    function fill() {
      var p = read(); head.innerHTML = "<strong>Welcome screen</strong>"; head.appendChild(el("span", "", p ? "Asks for your passcode each time PrintCaddy is opened, then syncs." : "Choose a picture and a passcode after signing in with Google.")); r.textContent = "";
      if (!p) { r.appendChild(btn("Set up", function () { show(); hello(); }, " ")); return; }
      var i = el("span", "pcw-mini"); i.innerHTML = avatar(p.avatar); r.appendChild(i);
      r.appendChild(btn("Change picture or name", function () { show(); chooseFace(read(), function (q) { write(q); leave(); fill(); }); }, " "));
      r.appendChild(btn("Change passcode", function () { show(); choosePass(read(), function (q) { write(q); leave(); fill(); }, true); }, " "));
      var f = btn(p.face ? "Turn off " + FACE : "Turn on " + FACE, function () {
        var now = read(); if (!now) return;
        if (now.face) { delete now.face; write(now); fill(); return; }
        makeFace(now).then(function (id) { write(Object.assign(read(), { face: id })); fill(); }, function () { said.textContent = FACE + " was not turned on."; });
      }, " "); f.hidden = !p.face; r.appendChild(f); canFace().then(function (can) { if (can) f.hidden = false; });
      r.appendChild(btn("Lock now", lock, " "));
    }
    fill(); w.appendChild(head); w.appendChild(r); w.appendChild(said); return w;
  }
  function lock() { if (!read()) return; setOpened(false); show(); lockPage(); }

  var FACE_ICON = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" aria-hidden="true"><path d="M3 8V5.500A2.500 2.500 0 0 1 5.500 3H8M16 3h2.500A2.500 2.500 0 0 1 21 5.500V8M21 16v2.500a2.500 2.500 0 0 1-2.500 2.500H16M8 21H5.500A2.500 2.500 0 0 1 3 18.500V16M8.500 9v1.500M15.500 9v1.500M12 9v4h-1M8.800 15.800a4.800 4.800 0 0 0 6.400 0"/></svg>';
  S.onStatus(function (st) { if (st === "signed-out" && !S.wantsDrive() && read()) write(null); }); // signed out in the settings: the next opening starts afresh
  window.PrintCaddyWelcome = { panel: panel, lock: lock, isOpen: function () { return !!root; } };
  if (!opened()) { show(); if (read()) lockPage(); else hello(); }
})();
