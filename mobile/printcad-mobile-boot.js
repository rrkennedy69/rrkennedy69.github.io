/* PrintCaddy: which layout this device gets, before the first paint. Automatic looks at the device; Settings > Appearance > Device
 * (lib/deviceLayout.ts) can say otherwise. html[data-pc-device] is the layout in use, data-pc-device-auto the one found by itself.
 * html.printcad-phone is the phone layout; html.printcad-tablet clears the status bar of a phone or tablet in the other layouts. */
(function () {
  var root = document.documentElement;
  try {
    var ua = navigator.userAgent || "", points = navigator.maxTouchPoints || 0;
    var isTablet = /iPad|Tablet|SM-T|Nexus (7|9|10)|Kindle|Silk/i.test(ua) || (/Macintosh/.test(ua) && points > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
    var phoneUa = /iPhone|iPod|Android.+Mobile|Windows Phone|Mobile.+Firefox/i.test(ua);
    var touch = points > 0 || (window.matchMedia && matchMedia("(pointer: coarse)").matches);
    var small = Math.min(screen.width || 9999, screen.height || 9999) <= 540 || Math.min(innerWidth, innerHeight) <= 540;
    var phone = !isTablet && (phoneUa || (touch && small)) && !/printcad-desktop=1/.test(location.search);
    var barred = /iPad/.test(ua) || (/Macintosh/.test(ua) && points > 1) || (/Android/.test(ua) && !/Mobile/.test(ua));
    var found = phone ? "phone" : barred || isTablet ? "tablet" : "computer", chosen = null;
    try { chosen = localStorage.getItem("printcaddy.device"); } catch (e) {}
    var use = chosen === "phone" || chosen === "tablet" || chosen === "computer" ? chosen : found;
    root.dataset.pcDevice = use;
    root.dataset.pcDeviceAuto = found;
    if (use === "phone") root.classList.add("printcad-phone");
    else if (barred || phone) root.classList.add("printcad-tablet");
    // A large layout on a phone's screen: the page is laid out as wide as a small tablet and shown smaller, so no button lies outside.
    if (phone && use !== "phone") {
      var fit = function () {
        var want = "width=" + (window.matchMedia && matchMedia("(orientation: landscape)").matches ? 1180 : 820) + ", viewport-fit=cover, user-scalable=no";
        document.querySelectorAll('meta[name="viewport"]').forEach(function (meta) { if (meta.content !== want) meta.content = want; });
      };
      fit();
      // The page brings its own setting, and once more when it wakes up.
      new MutationObserver(fit).observe(document.head, { childList: true });
      window.addEventListener("orientationchange", function () { setTimeout(fit, 100); });
    }
  } catch (e) {}
})();
