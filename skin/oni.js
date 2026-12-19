/* ONICHAN.SITE — runtime layout pass.
   Runs after React hydration (so it never fights the flight payload) and re-applies
   on soft navigation: Túi Mò cards, game tabs trimmed to Liên Quân + Free Fire. */
(function () {
  "use strict";

  var KEEP = { "hack-lien-quan": 1, "hack-free-fire": 1 };
  // only these tools belong to Liên Quân / Free Fire and stay in "Tất cả tool"
  var ALLOWED_TOOLS = [
    "113lq-ace", "113lq-vip", "113lq-max", "113lq-premium", "113ios",
    "aov", "dracula-lq-ios", "hack-map-aimbot", "combo-102game-ios",
    "113ff-vip", "ff-ios-miguild"
  ];
  var busy = false;

  function text(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  function fixLogo() {
    var logos = document.querySelectorAll(".gx-logo-text");
    for (var i = 0; i < logos.length; i++) {
      var el = logos[i];
      if (el.textContent.indexOf(".COM") >= 0) {
        el.innerHTML = "ONICHAN<b>.SITE</b>";
      }
    }
  }

  function fixNav() {
    var links = document.querySelectorAll('a[href="/mua-tai-khoan"], a[href*="/mua-tai-khoan"], a[href="/tui-mo-file"], a[href*="/tui-mo-file"]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      if (a.getAttribute("href") !== "/tui-mo-file") a.setAttribute("href", "/tui-mo-file");
      if (/vip shop/i.test(a.textContent)) text(a, "Túi Mò File");
    }
    var accs = document.querySelectorAll('a[href="/tui-mo-acc"], a[href*="/tui-mo-acc"]');
    for (var k = 0; k < accs.length; k++) {
      if (accs[k].getAttribute("href") !== "/tui-mo-acc") accs[k].setAttribute("href", "/tui-mo-acc");
    }
    var ship = document.querySelectorAll('a[href*="ship-xu"]');
    for (var j = 0; j < ship.length; j++) {
      var s = ship[j];
      var card = s.closest("section[aria-label]");
      if (card && /dịch vụ/i.test(card.getAttribute("aria-label") || "")) continue;
      var li = s.closest("nav li") || s.closest("header li");
      if (li) li.remove();
      else s.remove();
    }
  }

  function fixServiceCards() {
    var cards = document.querySelectorAll('section[aria-label="Dịch vụ khác"] > a, a[href="/tui-mo-acc"], a[href="/tui-mo-file"], a[href*="tui-mo-acc"], a[href*="tui-mo-file"]');
    var refIcon = document.querySelector("svg.lucide-user-square-2");
    for (var i = 0; i < cards.length; i++) {
      var a = cards[i];
      var href = a.getAttribute("href") || "";
      var title = a.querySelector(".font-display");
      var badge = a.querySelector(".gx-chip");
      var sub = a.querySelector("span.mt-1");
      if (!title || !sub) continue;
      var isAcc = href.indexOf("ship-xu") >= 0 || href.indexOf("tui-mo-acc") >= 0 || /túi mò acc/i.test(title.textContent);
      if (isAcc) {
        if (href !== "/tui-mo-acc") a.setAttribute("href", "/tui-mo-acc");
        text(title, "Túi Mò Acc");
        text(badge, "40 sản phẩm");
        text(sub, "Discord, Steam, Gmail... trả bằng ví, nhận tài khoản ngay");
        var oldIcon = a.querySelector("svg.lucide-coins");
        if (oldIcon && refIcon) oldIcon.replaceWith(refIcon.cloneNode(true));
      } else {
        if (href !== "/tui-mo-file") a.setAttribute("href", "/tui-mo-file");
        text(title, "Túi Mò File");
        text(badge, "Kho file");
        text(sub, "Kho file, tool, tài nguyên số... trả bằng ví, nhận link ngay");
      }
    }
  }

  function fixGameNav() {
    var navs = document.querySelectorAll('nav[aria-label="Đổi game"]');
    for (var n = 0; n < navs.length; n++) {
      var items = navs[n].querySelectorAll("li");
      for (var i = 0; i < items.length; i++) {
        var links = items[i].querySelectorAll('a[href*="/product-category/"]');
        if (!links.length) continue;
        var keep = false;
        for (var k = 0; k < links.length; k++) {
          var href = links[k].getAttribute("href") || "";
          var slug = href.split("/product-category/")[1];
          if (slug) slug = slug.split(/[/?#]/)[0];
          if (KEEP[slug]) { keep = true; break; }
        }
        if (!keep) items[i].remove();
      }
    }
  }

  function fixGameTabs() {
    var grids = document.querySelectorAll("ul.grid");
    for (var g = 0; g < grids.length; g++) {
      var anchors = grids[g].querySelectorAll('a[href^="/product-category/"]');
      var touched = false;
      for (var i = 0; i < anchors.length; i++) {
        var a = anchors[i];
        var slug = a.getAttribute("href").split("/product-category/")[1].split(/[/?#]/)[0];
        if (KEEP[slug]) continue;
        var li = a.closest("li");
        if (li && li.parentElement === grids[g]) {
          li.remove();
          touched = true;
        }
      }
      if (touched && grids[g].children.length === 0) grids[g].remove();
      // only two game cards left: give them the wide cinematic duo layout
      var left = grids[g].querySelectorAll('a[href^="/product-category/"]');
      if (left.length === 2) grids[g].classList.add("oni-duo");
    }
    var eyes = document.querySelectorAll(".gx-eyebrow");
    for (var e = 0; e < eyes.length; e++) {
      var t = (eyes[e].textContent || "").replace(/\s+/g, " ").trim();
      if (/^\d+\s*game$/i.test(t)) text(eyes[e], "2 game");
    }
  }

  function gameTools() {
    var bySlug = {};
    ALLOWED_TOOLS.forEach(function (slug, i) { bySlug[slug] = { order: i, slug: slug }; });
    var seed = window.__mock && window.__mock.seed;
    if (seed && seed.details) {
      var products = {};
      (seed.products || []).forEach(function (p) { products[p.slug] = p; });
      Object.keys(seed.details).forEach(function (slug) {
        var d = seed.details[slug];
        if (!d || !bySlug[slug]) return;
        var cats = (d.categories || []).map(function (c) { return (c && c.slug) || ""; });
        var game = cats.indexOf("hack-lien-quan") >= 0 ? "LIÊN QUÂN" : (cats.indexOf("hack-free-fire") >= 0 ? "FREE FIRE" : "");
        if (!game) return;
        var p = products[slug] || {};
        var fi = d.featuredImage || {};
        var v = fi.variants || {};
        var img = v.medium ? "/uploads/" + v.medium : (v.webp ? "/uploads/" + v.webp : (fi.path ? "/uploads/" + fi.path : (p.image || "")));
        bySlug[slug].name = d.name || p.name || slug;
        bySlug[slug].desc = d.shortDescription || p.shortDescription || "";
        bySlug[slug].game = game;
        bySlug[slug].img = img;
      });
    }
    return ALLOWED_TOOLS.map(function (slug) { return bySlug[slug]; });
  }

  function buildToolCard(item) {
    var li = document.createElement("li");
    var card = document.createElement("div");
    card.className = "gx-card group";
    var media = document.createElement("a");
    media.className = "gx-card-media aspect-[16/9]";
    media.setAttribute("href", "/products/" + item.slug);
    media.setAttribute("aria-label", item.name || item.slug);
    if (item.img) {
      var img = document.createElement("img");
      img.src = item.img;
      img.alt = item.name || item.slug;
      img.loading = "lazy";
      img.decoding = "async";
      img.className = "object-cover";
      img.style.cssText = "position:absolute;height:100%;width:100%;left:0;top:0;right:0;bottom:0;color:transparent";
      media.appendChild(img);
    }
    var ok = document.createElement("span");
    ok.className = "gx-chip gx-chip-ok absolute left-3 top-3 z-10 !bg-night-950/80 backdrop-blur";
    var dot = document.createElement("span");
    dot.className = "size-1.5 rounded-full pulse-dot bg-emerald-400";
    dot.setAttribute("aria-hidden", "true");
    ok.appendChild(dot);
    ok.appendChild(document.createTextNode("Hoạt động"));
    media.appendChild(ok);
    card.appendChild(media);

    var body = document.createElement("div");
    body.className = "flex flex-1 flex-col p-4";
    var eye = document.createElement("p");
    eye.className = "text-xs font-semibold uppercase tracking-wider text-cyan-glow";
    eye.textContent = item.game || "";
    body.appendChild(eye);
    var h3 = document.createElement("h3");
    h3.className = "mt-1 font-display text-lg font-bold leading-snug text-white";
    var title = document.createElement("a");
    title.className = "transition hover:text-neon";
    title.href = "/products/" + item.slug;
    title.textContent = item.name || item.slug;
    h3.appendChild(title);
    body.appendChild(h3);
    var desc = document.createElement("p");
    desc.className = "mt-1 line-clamp-2 text-sm text-slate-500";
    desc.textContent = item.desc || "";
    body.appendChild(desc);

    var foot = document.createElement("div");
    foot.className = "mt-auto pt-4";
    var btn = document.createElement("a");
    btn.className = "gx-btn gx-btn-primary w-full justify-center gap-1.5";
    btn.href = "/products/" + item.slug;
    var span = document.createElement("span");
    span.textContent = "Xem gói & thuê";
    btn.appendChild(span);
    foot.appendChild(btn);
    var more = document.createElement("a");
    more.className = "mt-2 flex items-center justify-center gap-1.5 py-1.5 text-sm font-semibold text-slate-500 transition hover:text-neon";
    more.href = "/products/" + item.slug;
    more.textContent = "Chi tiết & hướng dẫn cài";
    foot.appendChild(more);
    body.appendChild(foot);
    card.appendChild(body);
    li.appendChild(card);
    return li;
  }

  function fixAllToolsGrid() {
    var path = (location.pathname || "").replace(/\/+$/, "") || "/";
    var isProducts = /^\/(en\/)?products$/.test(path);
    if (!isProducts) {
      document.body.classList.remove("oni-alltools-ready");
      return;
    }
    var sections = document.querySelectorAll("main section");
    var target = null;
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].querySelector('form[role="search"]')) { target = sections[i]; break; }
      var h2 = sections[i].querySelector("h2");
      if (h2 && /tất cả tool/i.test(h2.textContent || "")) { target = sections[i]; break; }
    }
    if (!target) {
      document.body.classList.add("oni-alltools-ready");
      return;
    }
    var grid = target.querySelector("ul.grid");
    if (grid) {
      var items = gameTools();
      if (!grid.classList.contains("oni-filtered")) {
        grid.textContent = "";
        for (var k = 0; k < items.length; k++) grid.appendChild(buildToolCard(items[k]));
        grid.classList.add("oni-filtered");
        grid.classList.remove("oni-duo");
      } else if (grid.children.length !== items.length) {
        grid.textContent = "";
        for (var k2 = 0; k2 < items.length; k2++) grid.appendChild(buildToolCard(items[k2]));
      }
    }
    var eye = target.querySelector(".gx-eyebrow");
    if (eye) {
      var n = ALLOWED_TOOLS.length;
      var want = n + " tool";
      var cur = (eye.textContent || "").replace(/\s+/g, " ").trim();
      if (!/^\d+\s*tool$/i.test(cur) || parseInt(cur, 10) !== n) eye.textContent = want;
    }
    document.body.classList.add("oni-alltools-ready");
  }

  function fixHomeSections() {
    var path = (location.pathname || "").replace(/\/+$/, "");
    if (path !== "" && path !== "/index.html") return;
    // drop the "Vừa cập nhật / Tool mới cập nhật" block: home only sells Liên Quân + Free Fire
    var recent = document.querySelectorAll('main section[aria-labelledby="tool-moi"]');
    for (var i = 0; i < recent.length; i++) recent[i].remove();
    var sections = document.querySelectorAll("main section");
    for (var s = 0; s < sections.length; s++) {
      var eye = sections[s].querySelector(".gx-eyebrow");
      var h2 = sections[s].querySelector("h2");
      var eyeTxt = eye ? (eye.textContent || "").trim() : "";
      var h2Txt = h2 ? (h2.textContent || "").trim() : "";
      if (/vừa cập nhật/i.test(eyeTxt) || /tool mới cập nhật/i.test(h2Txt)) {
        sections[s].remove();
      }
    }
    var hero = document.querySelector('main > section[aria-label="Thông báo"], main > section');
    if (hero) hero.classList.add("oni-hero");
  }

  var FILE_COPY = [
    ["Bạn chưa túi mò file nào", "Bạn chưa mua file nào"],
    ["Không tìm thấy sản phẩm", "Không tìm thấy file"],
    ["Chưa có sản phẩm", "Chưa có file"],
    ["Tất cả tài khoản", "Tất cả file"],
    ["tài khoản", "file"],
    ["Tài khoản", "File"]
  ];
  var ACC_COPY = [
    ["Bạn chưa túi mò file nào", "Bạn chưa mua tài khoản nào"],
    ["Không tìm thấy sản phẩm", "Không tìm thấy tài khoản"],
    ["Chưa có sản phẩm", "Chưa có tài khoản"]
  ];

  function fixShopCopy() {
    var path = (location.pathname || "").replace(/\/+$/, "");
    var isFile = path === "/tui-mo-file" || path === "/mua-tai-khoan";
    var isAcc = path === "/tui-mo-acc";
    if (!isFile && !isAcc) return;
    var root = document.querySelector("main") || document.body;
    if (!root) return;
    if (isFile) {
      var inputs = root.querySelectorAll('input[aria-label="Tìm tài khoản"], input[placeholder^="Tìm tài khoản"]');
      for (var i = 0; i < inputs.length; i++) {
        if (inputs[i].placeholder !== "Tìm file: tool, source code, script...") {
          inputs[i].placeholder = "Tìm file: tool, source code, script...";
        }
        if (inputs[i].getAttribute("aria-label") !== "Tìm file") inputs[i].setAttribute("aria-label", "Tìm file");
      }
    }
    var pairs = isFile ? FILE_COPY : ACC_COPY;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var v = node.nodeValue;
      if (!v || !v.trim()) continue;
      var nv = v, changed = false;
      for (var p = 0; p < pairs.length; p++) {
        if (nv.indexOf(pairs[p][0]) >= 0) {
          nv = nv.split(pairs[p][0]).join(pairs[p][1]);
          changed = true;
        }
      }
      if (changed && nv !== v) node.nodeValue = nv;
    }
  }

  var GAME_SPACED = /\bl\s*i\s*ê\s*n\s*q\s*u\s*â\s*n\b/gi;
  var lastNamesKey = "";

  function cleanName(s) {
    return s
      .replace(GAME_SPACED, "Liên Quân")
      .replace(/Free Firee\b/g, "Free Fire");
  }

  function fixGameNames() {
    var root = document.querySelector("main");
    if (!root) return;
    // cheap fingerprint so the walker only runs when the route or content changes
    var probe = root.innerText ? root.innerText.slice(0, 4000) : "";
    var key = (location.pathname || "") + "|" + probe.length + "|" + (probe.indexOf("i ê n") >= 0 || probe.indexOf("Free Firee") >= 0 ? "1" : "0");
    var imgs = root.querySelectorAll('img[alt]');
    for (var a = 0; a < imgs.length; a++) {
      var alt = imgs[a].getAttribute("alt");
      var cleaned = cleanName(alt || "");
      if (cleaned !== alt) imgs[a].setAttribute("alt", cleaned);
    }
    var inputs = root.querySelectorAll("input[placeholder], textarea[placeholder]");
    for (var b = 0; b < inputs.length; b++) {
      var ph = inputs[b].getAttribute("placeholder");
      var phClean = cleanName(ph || "");
      if (phClean !== ph) inputs[b].setAttribute("placeholder", phClean);
    }
    if (document.title && /i ê n|Free Firee/.test(document.title)) {
      document.title = cleanName(document.title);
    }
    if (key === lastNamesKey) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var node, changed = false;
    while ((node = walker.nextNode())) {
      var v = node.nodeValue;
      if (!v || v.length < 3) continue;
      var nv = cleanName(v);
      if (nv !== v) {
        node.nodeValue = nv;
        changed = true;
      }
    }
    if (changed || key.indexOf("|0") > 0) lastNamesKey = key;
  }

  function run() {
    if (busy || !document.body) return;
    busy = true;
    try {
      fixLogo();
      fixNav();
      fixServiceCards();
      fixGameNav();
      fixGameTabs();
      fixAllToolsGrid();
      fixHomeSections();
      fixShopCopy();
      fixGameNames();
    } catch (err) {
      /* never break the page over cosmetics */
    }
    busy = false;
  }

  function schedule() {
    if (window.requestAnimationFrame) requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  // Wait for React to finish hydrating before touching the DOM, otherwise
  // removing nodes mid-hydration trips React error #418.
  function start() {
    var kick = function () {
      setTimeout(run, 0);
      setTimeout(run, 250);
      setTimeout(run, 900);
    };
    if (window.requestIdleCallback) window.requestIdleCallback(kick, { timeout: 1500 });
    else kick();

    window.addEventListener("popstate", schedule);
    window.addEventListener("hashchange", schedule);

    var timer = null;
    if (window.MutationObserver && document.documentElement) {
      var mo = new MutationObserver(function () {
        if (busy) return;
        clearTimeout(timer);
        timer = setTimeout(run, 80);
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    }
    setInterval(run, 1200);
  }

  if (document.readyState === "complete") start();
  else window.addEventListener("load", start);
})();
