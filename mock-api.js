/* ONICHAN.SITE static mirror — in-browser mock backend
 * Intercepts /api/* (same-origin and https://onichan.site/api/*) and answers from
 * a localStorage-backed database seeded from the dumped site data.
 * Admin accounts: admin@onichan.site / admin123 · killywilly@onichan.site / Oni@6767
 * Member account: user@onichan.site / user12345
 */
(function () {
  "use strict";
  var SEED = window.__MOCK_SEED || {};
  var ORIGIN = location.origin;
  var LS_KEY = "hx_mock_db_v4";
  var LOG = (window.__apiLog = []);
  var MISS = (window.__apiMisses = {});
  setInterval(function () { LOG.length = 0; }, 30000);

  var origFetch = window.fetch.bind(window);
  function rec(method, path, status, note) {
    LOG.push({ m: method, p: path, s: status, n: note || "" });
    if (LOG.length > 300) LOG.splice(0, 150);
    if (status === 404 && path.indexOf("/api/") === 0) MISS[method + " " + path] = (MISS[method + " " + path] || 0) + 1;
  }
  function jsonResp(status, body, headers) {
    var h = { "content-type": "application/json; charset=utf-8" };
    if (headers) for (var k in headers) h[k] = headers[k];
    var text = body === undefined ? "" : JSON.stringify(body);
    return new Response(text, { status: status, headers: h });
  }
  function err(status, message, extra) {
    var b = { message: message, error: status === 400 ? "Bad Request" : status === 401 ? "Unauthorized" : status === 403 ? "Forbidden" : status === 404 ? "Not Found" : status === 409 ? "Conflict" : "Error", statusCode: status };
    if (extra) for (var k in extra) b[k] = extra[k];
    return jsonResp(status, b);
  }
  function apiPath(input) {
    try {
      var raw = typeof input === "string" ? input : (input && input.url) ? input.url : String(input);
      var u = new URL(raw, location.origin);
      if (u.pathname.indexOf("/api/") === 0) {
        if (u.hostname === location.hostname) return u.pathname + u.search;
        if (u.hostname === "onichan.site" || u.hostname === "www.onichan.site") return u.pathname + u.search;
        if (u.hostname === "onichan.site" || u.hostname === "www.onichan.site") return u.pathname + u.search;
      }
      return null;
    } catch (e) { return null; }
  }

  // ---------------- DB ----------------
  function uid(p) { return p + "-" + Math.random().toString(36).slice(2, 10); }
  function nowISO() { return new Date().toISOString(); }
  function defaultDB() {
    var adminRole = { id: "role-admin", name: "Administrator", permissions: ["*"] };
    var memberRole = { id: "role-member", name: "Member", permissions: [] };
    var admin = { id: "u-admin", username: "admin", name: "Administrator", email: "admin@onichan.site", password: "admin123", phone: "098.79.8999", roleId: "role-admin", balance: 0, tier: null, isReseller: false, isActive: true, emailVerified: true, twoFactorEnabled: false, setup2faRequired: false, avatar: null, createdAt: "2026-01-01T00:00:00.000Z", apiKeys: [] };
    var demo = { id: "u-demo", username: "demo", name: "Demo User", email: "user@onichan.site", password: "user12345", phone: "0900000000", roleId: "role-member", balance: 500000, tier: { id: "tier-vip", name: "VIP", discountPercent: 5 }, isReseller: false, isActive: true, emailVerified: true, twoFactorEnabled: false, setup2faRequired: false, avatar: null, createdAt: "2026-12-01T00:00:00.000Z", apiKeys: [] };
    var killy = { id: "u-killywilly", username: "killywilly", name: "Killywilly", email: "killywilly@onichan.site", password: "Oni@6767", phone: null, roleId: "role-admin", balance: 10000000, tier: null, isReseller: false, isActive: true, emailVerified: true, twoFactorEnabled: false, setup2faRequired: false, avatar: null, createdAt: "2026-12-18T00:00:00.000Z", apiKeys: [] };
    return {
      v: 3, roles: { "role-admin": adminRole, "role-member": memberRole },
      users: [admin, demo, killy],
      orders: [], topups: [], cardRequests: [], cryptoRequests: [], shipXuOrders: [], accountShopOrders: [],
      notifications: [
        { id: "ntf-1", type: "order", title: "Đơn hàng mới", message: "Đơn hàng demo #HX2612170001 đã được thanh toán.", link: "/orders", readAt: null, createdAt: "2026-12-17T03:00:00.000Z" },
        { id: "ntf-2", type: "user", title: "Thành viên mới", message: "Demo User vừa đăng ký tài khoản.", link: "/users", readAt: null, createdAt: "2026-12-16T09:00:00.000Z" }
      ],
      productEdits: {}, extraProducts: [], deletedProducts: [], pageEdits: {},
      nextOrder: 1, mainSession: null, adminSession: null, cartTokens: {}, seq: 1000
    };
  }
  var DB;
  try { DB = JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch (e) { DB = null; }
  if (!DB || DB.v !== 3) { DB = defaultDB(); saveDB(); }
  // merge seed admins into existing browser databases so a new admin account lands without wiping orders/stock
  (function mergeSeedAdmins() {
    var seeded = defaultDB().users.filter(function (u) { return u.roleId === "role-admin"; });
    var touched = false;
    for (var i = 0; i < seeded.length; i++) {
      var s = seeded[i];
      var exists = DB.users.some(function (x) { return x.id === s.id || (x.email || "").toLowerCase() === s.email.toLowerCase(); });
      if (!exists) { DB.users.push(s); touched = true; }
    }
    if (touched) saveDB();
  })();
  function saveDB() { try { localStorage.setItem(LS_KEY, JSON.stringify(DB)); } catch (e) {} }
  function nextSeq() { DB.seq = (DB.seq || 1000) + 1; return DB.seq; }
  function freshDB() { DB = defaultDB(); saveDB(); }

  // ---------------- users / tokens ----------------
  function roleOf(u) { return DB.roles[u.roleId] || DB.roles["role-member"]; }
  function isAdmin(u) { var r = roleOf(u); return !!(r && (r.permissions.indexOf("*") >= 0 || r.permissions.indexOf("admin.access") >= 0)); }
  function publicUser(u) {
    if (!u) return null;
    var r = roleOf(u);
    return {
      id: u.id, username: u.username, name: u.name, email: u.email, phone: u.phone || null, avatar: u.avatar || null,
      emailVerified: !!u.emailVerified, emailVerifiedAt: u.emailVerified ? u.createdAt : null, twoFactorEnabled: !!u.twoFactorEnabled,
      setup2faRequired: !!u.setup2faRequired, isReseller: !!u.isReseller, balance: u.balance || 0, tier: u.tier || null,
      role: { id: r.id, name: r.name, permissions: r.permissions.slice() }, isActive: u.isActive !== false, createdAt: u.createdAt,
      walletBalance: u.balance || 0, storefrontBalance: u.balance || 0
    };
  }
  function mkToken(userId, kind) { return "mock." + kind + "." + userId + "." + Math.random().toString(36).slice(2, 12); }
  function mkSession(u, kind) {
    var accessToken = mkToken(u.id, kind), refreshToken = "mockr." + kind + "." + u.id + "." + Math.random().toString(36).slice(2, 10);
    if (kind === "admin") DB.adminSession = { userId: u.id, refreshToken: refreshToken }; else DB.mainSession = { userId: u.id, refreshToken: refreshToken };
    saveDB();
    return { accessToken: accessToken, refreshToken: refreshToken, tokenType: "Bearer", expiresIn: 900, user: publicUser(u) };
  }
  function userFromAuth(headers) {
    var h = {};
    try { if (headers && typeof headers.forEach === "function") headers.forEach(function (v, k) { h[k.toLowerCase()] = v; }); else if (headers) for (var k in headers) h[k.toLowerCase()] = headers[k]; } catch (e) {}
    var m = /^Bearer\s+mock\.(main|admin)\.([^.]+)\./.exec(h["authorization"] || "");
    if (!m) return null;
    var u = DB.users.find(function (x) { return x.id === m[2]; });
    return u || null;
  }
  function findUserByEmail(email) { email = String(email || "").trim().toLowerCase(); return DB.users.find(function (u) { return u.email.toLowerCase() === email || u.username.toLowerCase() === email; }); }
  function getMainSessionUser() { var s = DB.mainSession; if (!s) return null; return DB.users.find(function (u) { return u.id === s.userId; }) || null; }
  function getAdminSessionUser() { var s = DB.adminSession; if (!s) return null; var u = DB.users.find(function (u) { return u.id === s.userId; }); return u && isAdmin(u) ? u : null; }

  // ---------------- products ----------------
  function baseProducts() { return SEED.products || []; }
  function productDetail(slug) {
    var d = SEED.details && SEED.details[slug];
    if (!d) return null;
    var e = DB.productEdits[d.id] || {};
    return Object.assign({}, d, e, { _detail: true });
  }
  function adminImage(x) {
    if (!x) return null;
    if (typeof x === "string") { var u = imgPath(x) || x; return { url: u, urls: { thumb: u, medium: u, original: u, webp: u } }; }
    var url = x.url || (x.urls && (x.urls.medium || x.urls.original || x.urls.thumb)) || (x.path ? "/uploads/" + x.path : null);
    if (url) url = imgPath(url) || url;
    var path = x.path || (typeof url === "string" ? url.replace(/^\/uploads\//, "") : "");
    var v = x.variants || {};
    var mk = function (p) { return p ? "/uploads/" + p : url; };
    return Object.assign({}, x, {
      url: url,
      urls: {
        thumb: mk(v.thumb) || url,
        medium: mk(v.medium) || url,
        webp: mk(v.webp) || url,
        original: url
      }
    });
  }
  function adminProductFromDetail(d) {
    if (!d) return null;
    var r = DB.productEdits[d.id] || {};
    var p = Object.assign({}, d, r);
    var minPrice = d.finalPrice != null ? d.finalPrice : d.price;
    return {
      id: p.id, type: p.type || "VARIABLE", sku: p.sku || null, name: p.name, slug: p.slug,
      shortDescription: p.shortDescription || "", description: p.description || "",
      price: p.price, salePrice: p.salePrice == null ? null : p.salePrice, finalPrice: p.finalPrice != null ? p.finalPrice : p.price,
      maxPrice: p.maxPrice != null ? p.maxPrice : p.finalPrice, discountPercent: p.discountPercent || 0,
      inStock: p.inStock !== false, stockStatus: p.stockStatus || "IN_STOCK", manageStock: p.manageStock !== false,
      isFeatured: !!p.isFeatured, isVirtual: true, codeDelivery: p.codeDelivery !== false,
      isActive: p.isActive !== false, status: p.isActive === false ? "DRAFT" : "PUBLISHED",
      soldCount: p.soldCount || 0, ratingAverage: p.ratingAverage || 0, ratingCount: p.ratingCount || 0,
      image: p.featuredImage || p.image || null, featuredImage: adminImage(p.featuredImage || p.image || null), gallery: p.gallery || [],
      translations: [{ locale: "vi", name: p.name, slug: p.slug }],
      _count: { variants: (p.variants || []).length },
      categories: (p.categories || []).map(function (c) { var cat = c.category || c; return { category: { id: cat.id || c.categoryId || c.id, slug: cat.slug || c.slug || "", translations: [{ locale: "vi", name: cat.name || c.name || "" }] } }; }),
      lowStockThreshold: p.lowStockThreshold != null ? p.lowStockThreshold : 5,
      brand: p.brand ? (typeof p.brand === "object" ? p.brand : { name: String(p.brand) }) : null,
      variants: p.variants || [], options: p.options || [],
      publishedAt: p.publishedAt || p.createdAt || nowISO(), createdAt: p.createdAt || nowISO(), updatedAt: p.updatedAt || nowISO(),
      finalPriceMin: minPrice, minPrice: minPrice, stockQuantity: 999, hasVariants: (p.variants || []).length > 0,
      seoTitle: p.seoTitle || "", seoDescription: p.seoDescription || "", brand: p.brand || null, brandId: p.brandId || null,
      deletedAt: null
    };
  }
  function allAdminProducts() {
    var byId = {};
    var list = [];
    baseProducts().forEach(function (p) {
      var d = productDetail(p.slug);
      if (!d) return;
      if (DB.deletedProducts.indexOf(d.id) >= 0) return;
      var row = adminProductFromDetail(d);
      byId[row.id] = row; list.push(row);
    });
    DB.extraProducts.forEach(function (p) { list.push(p); byId[p.id] = p; });
    return list;
  }
  function findAdminProduct(idOrSlug) {
    var all = allAdminProducts();
    return all.find(function (p) { return p.id === idOrSlug || p.slug === idOrSlug; }) || null;
  }
  function publicProductListItem(p) {
    return {
      id: p.id, type: p.type, sku: p.sku || null, name: p.name, slug: p.slug, shortDescription: p.shortDescription || "",
      price: p.price, salePrice: p.salePrice == null ? null : p.salePrice, finalPrice: p.finalPrice != null ? p.finalPrice : p.price,
      maxPrice: p.maxPrice != null ? p.maxPrice : p.finalPrice, discountPercent: p.discountPercent || 0,
      inStock: p.inStock !== false, isFeatured: !!p.isFeatured, isVirtual: true, codeDelivery: true,
      ratingAverage: p.ratingAverage || 0, ratingCount: p.ratingCount || 0, soldCount: p.soldCount || 0,
      brand: p.brand || null, image: p.image || null
    };
  }
  function publicDetail(p) {
    var d = SEED.details && SEED.details[p.slug];
    if (!d) return p;
    var e = DB.productEdits[p.id] || {};
    return Object.assign({}, d, e);
  }
  var ALLOWED_GAME_CATEGORIES = ["hack-lien-quan", "hack-free-fire"];
  function productInAllowedGames(p) {
    return (p.categories || []).some(function (c) {
      var cat = c.category || c;
      return ALLOWED_GAME_CATEGORIES.indexOf(cat.slug) >= 0;
    });
  }
  function findCategory(slugOrId) {
    var cats = SEED.categories || [];
    var all = [];
    (function walk(arr) { (arr || []).forEach(function (c) { all.push(c); if (c.children && c.children.length) walk(c.children); }); })(cats);
    return all.find(function (c) { return c.slug === slugOrId || c.id === slugOrId; }) || null;
  }
  function collectCategoryIds(cat) {
    var ids = [cat.id];
    (function walk(arr) { (arr || []).forEach(function (c) { ids.push(c.id); walk(c.children || []); }); })(cat.children || []);
    return ids;
  }

  // ---------------- orders ----------------
  function orderCode() { var n = (DB.nextOrder = (DB.nextOrder || 0) + 1); return "HX" + new Date().toISOString().slice(2, 10).replace(/-/g, "") + String(n).padStart(6, "0"); }
  function imgPath(x) {
    if (!x) return null;
    if (typeof x === "string") return x.replace(/^https?:\/\/(www\.)?onichan\.com/, "");
    if (typeof x === "object") {
      var u = x.url || (x.urls && (x.urls.medium || x.urls.original || x.urls.webp || x.urls.thumb)) || (x.path ? "/uploads/" + x.path : null);
      return u ? imgPath(u) : null;
    }
    return null;
  }
  function variantLabel(v) {
    if (!v) return null;
    if (v.label) return v.label;
    if (v.name) return v.name;
    if (v.optionValues && typeof v.optionValues === "object") {
      var vals = Object.keys(v.optionValues).map(function (k) { return v.optionValues[k]; }).filter(function (x) { return x !== null && x !== undefined && x !== ""; });
      if (vals.length) return vals.join(" / ");
    }
    return null;
  }
  function publicOrder(o) {
    var items = (o.items || []).map(function (i) { return Object.assign({}, i, { image: imgPath(i.image) }); });
    return Object.assign({}, o, { items: items, statusLabel: o.status, itemCount: items.reduce(function (a, i) { return a + (i.quantity || 1); }, 0) });
  }
  function seedOrder(user, product, variant, qty, status, daysAgo) {
    var d = new Date(Date.now() - (daysAgo || 0) * 86400000).toISOString();
    var price = variant ? variant.finalPrice : product.finalPrice;
    var o = {
      id: uid("ord"), code: orderCode(), userId: user.id, customerName: user.name, customerEmail: user.email, customerPhone: user.phone || null,
      items: [{ productId: product.id, variantId: variant ? variant.variantId || variant.id : null, name: product.name, variantName: variantLabel(variant), slug: product.slug, image: imgPath(product.featuredImage || product.image || null), price: price, finalPrice: price, quantity: qty, hours: variant ? variant.hours : null, fields: null }],
      subtotal: price * qty, discount: 0, total: price * qty, currency: "VND", status: status || "COMPLETED",
      paymentStatus: status === "COMPLETED" ? "PAID" : "UNPAID", paymentMethod: "wallet", note: null, adminNote: null,
      createdAt: d, updatedAt: d, paidAt: status === "COMPLETED" ? d : null, completedAt: status === "COMPLETED" ? d : null
    };
    DB.orders.push(o);
    return o;
  }
  function ensureSeedOrders() {
    if (DB.orders.length) return;
    var demo = DB.users.find(function (u) { return u.id === "u-demo"; });
    var d = SEED.details && SEED.details["113-ultra"];
    if (demo && d) {
      var v1 = d.variants && d.variants[0]; var v2 = d.variants && d.variants[1];
      seedOrder(demo, d, v1, 1, "COMPLETED", 2);
      seedOrder(demo, d, v2 || v1, 2, "COMPLETED", 1);
      DB.orders[0].codes = [{ id: uid("code"), value: "DEMO-KEY-8F2K-9XQ1", content: "DEMO-KEY-8F2K-9XQ1", variantId: v1 ? v1.variantId : null, variantLabel: v1 ? (v1.label || v1.name || null) : null, productId: d.id, productName: d.name, orderCode: DB.orders[0].code, status: "ACTIVE", soldAt: DB.orders[0].createdAt, createdAt: DB.orders[0].createdAt }];
    }
    saveDB();
  }

  // ---------------- main site handlers ----------------
  var H = {}; // handlers by "METHOD /pattern"

  // ---- auth ----
  H["POST /api/auth/login"] = function (c) {
    var u = findUserByEmail(c.body && c.body.email);
    if (!u || u.password !== (c.body && c.body.password)) return err(401, "Email hoặc mật khẩu không đúng");
    if (u.isActive === false) return err(403, "Tài khoản đã bị khoá");
    return jsonResp(200, mkSession(u, "main"));
  };
  H["POST /api/auth/register"] = function (c) {
    var b = c.body || {};
    if (!b.email || !b.password || !b.username) return err(400, "Vui lòng nhập đầy đủ thông tin");
    if (findUserByEmail(b.email)) return err(409, "Email đã được sử dụng");
    if (DB.users.some(function (u) { return u.username.toLowerCase() === String(b.username).toLowerCase(); })) return err(409, "Tên đăng nhập đã được sử dụng");
    var u = { id: uid("u"), username: String(b.username).trim(), name: String(b.username).trim(), email: String(b.email).trim(), password: String(b.password), phone: null, roleId: "role-member", balance: 0, tier: null, isReseller: false, isActive: true, emailVerified: true, twoFactorEnabled: false, setup2faRequired: false, avatar: null, createdAt: nowISO(), apiKeys: [] };
    DB.users.push(u); saveDB();
    return jsonResp(201, mkSession(u, "main"));
  };
  H["POST /api/auth/admin/login"] = function (c) {
    var u = findUserByEmail(c.body && c.body.email);
    if (!u || u.password !== (c.body && c.body.password)) return err(401, "Email hoặc mật khẩu không đúng");
    if (u.isActive === false) return err(403, "Tài khoản đã bị khoá");
    if (!isAdmin(u)) return err(403, "Tài khoản không có quyền truy cập trang quản trị");
    return jsonResp(200, mkSession(u, "admin"));
  };
  H["POST /api/auth/refresh"] = function (c) {
    var rt = (c.body && c.body.refreshToken) || "";
    if (rt) {
      var m = /^mockr\.(main|admin)\.([^.]+)\./.exec(rt);
      if (m) { var su = DB.users.find(function (u) { return u.id === m[2]; }); if (su) return jsonResp(200, mkSession(su, m[1])); }
      // fall through: allow session lookup for main
      var ms = getMainSessionUser(); if (ms) return jsonResp(200, mkSession(ms, "main"));
      return err(401, "Phiên đăng nhập đã hết hạn");
    }
    var as = getAdminSessionUser();
    if (as) { var s = mkSession(as, "admin"); return jsonResp(200, { accessToken: s.accessToken, refreshToken: s.refreshToken, user: s.user }); }
    var ms2 = getMainSessionUser();
    if (ms2) return jsonResp(200, mkSession(ms2, "main"));
    return err(401, "Unauthorized");
  };
  H["GET /api/auth/me"] = function (c) {
    var u = c.user || getAdminSessionUser() && null;
    if (!u) u = c.user;
    if (!u) {
      // admin client sends Authorization header too, handled by c.user; main sync
      u = null;
    }
    if (!u) return err(401, "Vui lòng đăng nhập");
    return jsonResp(200, publicUser(u));
  };
  H["PATCH /api/auth/me"] = H["PUT /api/auth/me"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var b = c.body || {};
    if (b.name !== undefined && String(b.name).trim()) c.user.name = String(b.name).trim();
    if (b.phone !== undefined) c.user.phone = b.phone ? String(b.phone) : null;
    saveDB();
    return jsonResp(200, publicUser(c.user));
  };
  H["POST /api/auth/logout"] = function () { DB.mainSession = null; DB.adminSession = null; saveDB(); return jsonResp(200, { ok: true, success: true }); };
  H["GET /api/auth/password-policy"] = function () { return jsonResp(200, SEED.passwordPolicy || { minLength: 8 }); };
  H["POST /api/auth/forgot-password"] = function () { return jsonResp(200, { ok: true, message: "Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi." }); };
  H["POST /api/auth/reset-password"] = function () { return jsonResp(200, { ok: true, message: "Đặt lại mật khẩu thành công" }); };
  H["POST /api/auth/change-password"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var b = c.body || {};
    if (b.currentPassword !== c.user.password) return err(400, "Mật khẩu hiện tại không đúng");
    if (!b.newPassword || b.newPassword.length < 8) return err(400, "Mật khẩu mới phải có ít nhất 8 ký tự");
    c.user.password = b.newPassword; saveDB();
    return jsonResp(200, { ok: true, message: "Đổi mật khẩu thành công" });
  };
  H["POST /api/auth/resend-verification"] = function () { return jsonResp(200, { ok: true, message: "Email xác minh đã được gửi" }); };
  H["POST /api/auth/verify-email"] = function () { return jsonResp(200, { ok: true, message: "Xác minh email thành công" }); };
  H["GET /api/auth/sessions"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var ua = (navigator.userAgent || "");
    var isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
    return jsonResp(200, [
      { id: "sess-current", current: true, device: isMobile ? "mobile" : "desktop", browser: /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : "Trình duyệt", os: /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : "Khác", ip: "127.0.0.1", createdAt: c.user.createdAt || nowISO(), lastUsedAt: nowISO(), expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() }
    ]);
  };
  H["DELETE /api/auth/sessions"] = function () { return jsonResp(200, { ok: true, revoked: 0 }); };
  var authSessRe = /^\/api\/auth\/sessions\/([^/]+)$/;
  H["RE auth session del"] = { re: authSessRe, methods: { DELETE: function () { return jsonResp(200, { ok: true }); } } };
  H["POST /api/auth/2fa/setup"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    return jsonResp(200, { secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://totp/ONICHAN:" + encodeURIComponent(c.user.email) + "?secret=JBSWY3DPEHPK3PXP&issuer=ONICHAN" });
  };
  H["POST /api/auth/2fa/enable"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    c.user.twoFactorEnabled = true; saveDB();
    return jsonResp(200, { ok: true, recoveryCodes: ["HX-A1B2-C3D4", "HX-E5F6-G7H8", "HX-I9J0-K1L2", "HX-M3N4-O5P6", "HX-Q7R8-S9T0", "HX-U1V2-W3X4"] });
  };
  H["POST /api/auth/2fa/disable"] = function (c) {
    if (c.user) { c.user.twoFactorEnabled = false; saveDB(); }
    return jsonResp(200, { ok: true });
  };
  H["POST /api/auth/2fa/recovery-codes/regenerate"] = function () { return jsonResp(200, { recoveryCodes: ["HX-A1B2-C3D4", "HX-E5F6-G7H8"] }); };

  // ---- public ----
  H["GET /api/public/bootstrap"] = function () { ensureSeedOrders(); return jsonResp(200, SEED.bootstrap || {}); };
  H["GET /api/public/languages"] = function () { return jsonResp(200, SEED.languages || []); };
  H["GET /api/public/menus"] = function () { return jsonResp(200, SEED.menus || {}); };
  H["GET /api/public/product-categories"] = function () { return jsonResp(200, (SEED.categories || []).filter(function (c) { return ALLOWED_GAME_CATEGORIES.indexOf(c.slug) >= 0; })); };
  H["GET /api/public/product-attributes"] = function () { return jsonResp(200, []); };
  H["GET /api/public/posts"] = function () { return jsonResp(200, SEED.posts || { data: [] }); };
  H["GET /api/public/shipping/regions"] = function () { return jsonResp(200, SEED.regions || {}); };
  H["GET /api/public/shipping/locations"] = function () { return jsonResp(200, []); };
  H["POST /api/public/track"] = function () { return jsonResp(200, { ok: true }); };
  H["POST /api/public/client-errors"] = function () { return jsonResp(200, { ok: true }); };
  H["GET /api/public/products"] = function (c) {
    var q = c.q || {};
    var all = allAdminProducts().filter(function (p) { return p.isActive !== false; });
    // storefront only sells Liên Quân + Free Fire; keep explicit category/ids lookups intact
    if (!q.category && !q.categorySlug && !q.ids) all = all.filter(productInAllowedGames);
    var search = String(q.search || q.q || "").trim().toLowerCase();
    if (search) all = all.filter(function (p) { return (p.name + " " + (p.shortDescription || "") + " " + p.slug).toLowerCase().indexOf(search) >= 0; });
    if (q.category || q.categorySlug) { var cat = findCategory(q.category || q.categorySlug); if (cat) { var ids = collectCategoryIds(cat); all = all.filter(function (p) { return (p.categories || []).some(function (c) { return ids.indexOf(c.id) >= 0 || ids.indexOf(c.slug) >= 0; }); }); } else all = []; }
    if (q.featured === "true" || q.featured === true) all = all.filter(function (p) { return p.isFeatured; });
    if (q.minPrice) all = all.filter(function (p) { return p.finalPrice >= Number(q.minPrice); });
    if (q.maxPrice) all = all.filter(function (p) { return p.finalPrice <= Number(q.maxPrice); });
    var sort = q.sort || q.orderBy || "";
    if (sort === "price_asc") all.sort(function (a, b) { return a.finalPrice - b.finalPrice; });
    else if (sort === "price_desc") all.sort(function (a, b) { return b.finalPrice - a.finalPrice; });
    else if (sort === "best_selling" || sort === "popular") all.sort(function (a, b) { return (b.soldCount || 0) - (a.soldCount || 0); });
    else if (sort === "newest") all.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var page = Math.max(1, parseInt(q.page || 1, 10)), limit = Math.min(100, Math.max(1, parseInt(q.limit || 24, 10)));
    var total = all.length, totalPages = Math.max(1, Math.ceil(total / limit));
    var items = all.slice((page - 1) * limit, page * limit).map(publicProductListItem);
    var prices = all.map(function (p) { return p.finalPrice; });
    return jsonResp(200, { data: items, meta: { page: page, limit: limit, total: total, totalPages: totalPages, hasNext: page < totalPages, hasPrev: page > 1 }, filters: { minPrice: prices.length ? Math.min.apply(null, prices) : 0, maxPrice: prices.length ? Math.max.apply(null, prices) : 0 } });
  };
  var productRe = /^\/api\/public\/products\/([^/]+)$/;
  var reviewsRe = /^\/api\/public\/products\/([^/]+)\/reviews$/;
  var commentsRe = /^\/api\/public\/posts\/([^/]+)\/comments$/;
  var helpfulRe = /^\/api\/public\/reviews\/([^/]+)\/helpful$/;
  H["RE product"] = { re: productRe, methods: { GET: function (c, m) {
    var key = decodeURIComponent(m[1]);
    var p = allAdminProducts().find(function (x) { return x.slug === key || x.id === key; });
    if (!p || p.isActive === false) return err(404, "Không tìm thấy sản phẩm");
    return jsonResp(200, publicDetail(p));
  }, POST: function () { return err(405, "Method Not Allowed"); } } };
  H["RE reviews"] = { re: reviewsRe, methods: { GET: function () { return err(404, "Tính năng đã tắt"); }, POST: function () { return err(404, "Tính năng đã tắt"); } } };
  H["RE helpful"] = { re: helpfulRe, methods: { POST: function () { return err(404, "Tính năng đã tắt"); } } };
  H["RE comments"] = { re: commentsRe, methods: { GET: function () { return err(404, "Tính năng đã tắt"); }, POST: function () { return err(404, "Tính năng đã tắt"); } } };

  function cartResolve(b, user) {
    var items = (b && b.items) || [];
    var out = [], subtotal = 0;
    var pct = (user && user.tier && Number(user.tier.discountPercent)) || 0;
    items.forEach(function (it) {
      var p = allAdminProducts().find(function (x) { return x.id === it.productId; });
      if (!p) return;
      var d = publicDetail(p);
      var v = (d.variants || []).find(function (x) { return x.variantId === it.variantId || x.id === it.variantId; });
      if (d.type === "VARIABLE" && !v && (d.variants || []).length) v = d.variants[0];
      var basePrice = v ? v.finalPrice : d.finalPrice;
      var price = pct > 0 ? Math.round(basePrice * (1 - pct / 100)) : basePrice;
      var qty = Math.max(1, Math.min(99, Number(it.quantity) || 1));
      subtotal += price * qty;
      out.push({ productId: p.id, variantId: v ? (v.variantId || v.id) : (it.variantId || null), quantity: qty, name: d.name, image: imgPath(d.featuredImage || d.image || null), price: price, finalPrice: price, slug: d.slug, optionValues: v ? v.optionValues : null, variantName: variantLabel(v), available: true, inStock: true, fields: it.fields || null });
    });
    return { items: out, subtotal: subtotal };
  }
  var cartPutRe = /^\/api\/public\/cart\/([^/]+)$/;
  H["RE cart"] = { re: cartPutRe, methods: {
    PUT: function (c, m) { var tok = m[1]; var r = cartResolve(c.body, c.user); DB.cartTokens[tok] = r.items; saveDB(); return jsonResp(200, { token: tok, items: r.items, merged: false, subtotal: r.subtotal }); },
    GET: function (c, m) { var tok = m[1]; var items = DB.cartTokens[tok]; if (!items) return err(404, "Không tìm thấy giỏ hàng"); var subtotal = items.reduce(function (a, i) { return a + (i.finalPrice || i.price) * i.quantity; }, 0); return jsonResp(200, { token: tok, items: items, subtotal: subtotal }); }
  } };
  H["POST /api/public/cart/quote"] = function (c) {
    var r = cartResolve(c.body, c.user);
    var coupon = (c.body && c.body.couponCode) ? String(c.body.couponCode).trim().toUpperCase() : "";
    var discount = 0, couponValid = false;
    if (coupon === "DEMO10") { discount = Math.round(r.subtotal * 0.1); couponValid = true; } else if (coupon === "ONICHAN") { discount = Math.round(r.subtotal * 0.05); couponValid = true; }
    var total = Math.max(0, r.subtotal - discount);
    return jsonResp(200, {
      items: r.items, subtotal: r.subtotal, discountTotal: discount, discount: discount, total: total, grandTotal: total, shippingFee: 0, shipping: 0, tax: 0, currency: "VND",
      couponCode: coupon || null, couponValid: couponValid, couponError: coupon && !couponValid ? "Mã giảm giá không hợp lệ" : null,
      freeShipping: true, paymentMethods: (SEED.bootstrap && SEED.bootstrap.paymentMethods) || [{ key: "wallet", type: "wallet", label: "Số dư ví", description: "Thanh toán ngay bằng số dư trong ví của bạn." }]
    });
  };
  H["POST /api/public/orders"] = function (c) {
    var u = c.user; if (!u) return err(401, "Vui lòng đăng nhập");
    var b = c.body || {};
    var amounts = cartResolve(b, u);
    if (!amounts.items.length) return err(400, "Giỏ hàng trống");
    var total = amounts.subtotal;
    if (b.couponCode) { var cc = String(b.couponCode).toUpperCase(); if (cc === "DEMO10") total = Math.round(total * 0.9); else if (cc === "ONICHAN") total = Math.round(total * 0.95); }
    if ((b.paymentMethod || "wallet") === "wallet" && (u.balance || 0) < total) return err(400, "Số dư ví không đủ. Vui lòng nạp thêm tiền.");
    var o = {
      id: uid("ord"), code: orderCode(), userId: u.id, customerName: b.customerName || u.name, customerEmail: b.customerEmail || u.email, customerPhone: b.customerPhone || u.phone || null,
      items: amounts.items.map(function (i) { return { productId: i.productId, variantId: i.variantId, name: i.name, variantName: i.variantName, slug: i.slug, image: i.image, price: i.price, finalPrice: i.finalPrice, quantity: i.quantity, fields: i.fields || null }; }),
      subtotal: amounts.subtotal, discount: amounts.subtotal - total, total: total, currency: "VND", status: "COMPLETED", paymentStatus: "PAID", paymentMethod: b.paymentMethod || "wallet",
      note: b.note || null, adminNote: null, createdAt: nowISO(), updatedAt: nowISO(), paidAt: nowISO(), completedAt: nowISO(), codes: []
    };
    amounts.items.forEach(function (i) {
      for (var k = 0; k < i.quantity; k++) {
        var kv = "HX-" + Math.random().toString(36).slice(2, 6).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
        o.codes.push({ id: uid("code"), value: kv, content: kv, productId: i.productId, variantId: i.variantId, productName: i.name, variantLabel: i.variantName || null, variantName: i.variantName || null, orderCode: o.code, status: "ACTIVE", soldAt: o.createdAt, createdAt: nowISO(), expiresAt: null, warrantyUntil: null });
      }
    });
    if ((b.paymentMethod || "wallet") === "wallet") { u.balance = (u.balance || 0) - total; DB.topups.push({ id: uid("txn"), userId: u.id, type: "PAYMENT", amount: -total, balanceAfter: u.balance, note: "Thanh toán đơn " + o.code, createdAt: nowISO(), status: "COMPLETED" }); }
    DB.orders.unshift(o);
    DB.notifications.unshift({ id: uid("ntf"), type: "order", title: "Đơn hàng mới", message: u.name + " vừa đặt đơn #" + o.code + " (" + total.toLocaleString("vi-VN") + "đ).", link: "/orders/" + o.id, readAt: null, createdAt: nowISO() });
    saveDB();
    return jsonResp(201, publicOrder(o));
  };
  H["GET /api/public/orders"] = function (c) {
    var q = c.q || {}; var code = q.code || q.orderCode;
    if (!code) return err(400, "Thiếu mã đơn hàng");
    var o = DB.orders.find(function (x) { return x.code.toLowerCase() === String(code).toLowerCase(); });
    if (!o) return err(404, "Không tìm thấy đơn hàng");
    return jsonResp(200, publicOrder(o));
  };
  function codePayload(o) {
    var groups = {};
    (o.codes || []).forEach(function (c) {
      var k = c.productId + "|" + (c.variantLabel || "");
      if (!groups[k]) groups[k] = { productId: c.productId, productName: c.productName, variantLabel: c.variantLabel || null, quantity: 0, codes: [] };
      groups[k].quantity++;
      groups[k].codes.push(c);
    });
    return { orderCode: o.code, orderId: o.id, codeStatus: "READY", items: Object.keys(groups).map(function (k) { return groups[k]; }) };
  }
  function guestOrderAccess(c, o) {
    var phone = (c.body && c.body.phone) || (c.q && c.q.phone) || "";
    var ok = phone && (String(o.customerPhone || "") === String(phone) || String(o.customerEmail || "").toLowerCase() === String(phone).toLowerCase());
    return ok;
  }
  var codesRe = /^\/api\/public\/orders\/([^/]+)\/codes$/;
  H["RE pub codes"] = { re: codesRe, methods: { GET: function (c, m) {
    var o = DB.orders.find(function (x) { return x.code === decodeURIComponent(m[1]) || x.id === decodeURIComponent(m[1]); });
    if (!o) return err(404, "Không tìm thấy đơn hàng");
    if (!c.user && !guestOrderAccess(c, o)) return err(401, "Vui lòng đăng nhập để xem key");
    return jsonResp(200, codePayload(o));
  }, POST: function (c, m) {
    var o = DB.orders.find(function (x) { return x.code === decodeURIComponent(m[1]) || x.id === decodeURIComponent(m[1]); });
    if (!o) return err(404, "Không tìm thấy đơn hàng");
    if (!c.user && !guestOrderAccess(c, o)) return err(401, "Thông tin truy cập không đúng");
    return jsonResp(200, codePayload(o));
  } } };
  H["GET /api/public/orders/codes"] = H["POST /api/public/orders/codes"] = function (c) {
    var code = (c.body && c.body.code) || (c.q || {}).code; var o = DB.orders.find(function (x) { return x.code === code; });
    if (!o) return err(404, "Không tìm thấy đơn hàng");
    if (!c.user && !guestOrderAccess(c, o)) return err(401, "Thông tin truy cập không đúng");
    return jsonResp(200, codePayload(o));
  };
  H["POST /api/public/orders/lookup"] = function (c) {
    var b = c.body || {};
    var code = String(b.code || "").trim().toUpperCase();
    var phone = String(b.phone || "").trim();
    var o = DB.orders.find(function (x) { return String(x.code).toUpperCase() === code; });
    if (!o) return err(404, "Không tìm thấy đơn hàng. Vui lòng kiểm tra lại thông tin.");
    var ok = (o.customerPhone && String(o.customerPhone) === phone) || (o.customerEmail && String(o.customerEmail).toLowerCase() === phone.toLowerCase());
    if (!ok) return err(404, "Không tìm thấy đơn hàng. Vui lòng kiểm tra lại thông tin.");
    return jsonResp(200, Object.assign(publicOrder(o), { codes: o.codes || [], timeline: [{ status: o.status, at: o.createdAt, note: "Đơn hàng được tạo" }] }));
  };
  function pubPayRe(seg) { return new RegExp("^/api/public/orders/([^/]+)/" + seg + "$"); }
  function findOrderForPay(c, m) {
    var key = decodeURIComponent(m[1]);
    var o = DB.orders.find(function (x) { return x.code === key || x.id === key; });
    if (!o) return { error: err(404, "Không tìm thấy đơn hàng") };
    if (!c.user && !guestOrderAccess(c, o)) return { error: err(401, "Thông tin truy cập không đúng") };
    return { order: o };
  }
  H["RE pub pay status"] = { re: pubPayRe("payment-status"), methods: { POST: function (c, m) {
    var f = findOrderForPay(c, m); if (f.error) return f.error;
    var o = f.order; var now = nowISO();
    var paid = o.paymentStatus === "PAID" || o.status === "COMPLETED";
    return jsonResp(200, {
      serverNow: now, paymentStatus: paid ? "PAID" : "UNPAID", orderStatus: o.status, online: false,
      total: o.total, orderId: o.id, orderCode: o.code,
      transaction: { id: "txn-" + o.id, status: paid ? "PAID" : "PENDING", amount: o.total, method: o.paymentMethod, expiresAt: null, needsRefund: false, serverNow: now, paidAt: o.paidAt || null, bank: null, checkoutUrl: null, transferContent: null, qrCode: null }
    });
  } } };
  H["RE pub pay"] = { re: pubPayRe("pay"), methods: { POST: function (c, m) {
    var f = findOrderForPay(c, m); if (f.error) return f.error;
    var o = f.order; var now = nowISO();
    if (o.paymentStatus === "PAID" || o.status === "COMPLETED") return err(400, "Đơn hàng đã được thanh toán");
    o.paymentStatus = "PAID"; o.status = "COMPLETED"; o.paidAt = now; o.updatedAt = now;
    saveDB();
    return jsonResp(200, { serverNow: now, status: "PAID", amount: o.total, method: o.paymentMethod, checkoutUrl: null, bank: null, transferContent: null, qrCode: null });
  } } };

  // ---- account ----
  H["GET /api/account/wallet"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { balance: c.user.balance || 0, currency: "VND" }); };
  H["GET /api/account/wallet/transactions"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var list = DB.topups.filter(function (t) { return t.userId === c.user.id; }).slice().reverse();
    return jsonResp(200, { data: list, meta: { page: 1, limit: 20, total: list.length, totalPages: 1 } });
  };
  H["GET /api/account/orders"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var list = DB.orders.filter(function (o) { return o.userId === c.user.id; }).map(publicOrder);
    return jsonResp(200, { data: list, meta: { page: 1, limit: 20, total: list.length, totalPages: 1 } });
  };
  var accOrderRe = /^\/api\/account\/orders\/([^/]+)$/;
  H["RE acc order"] = { re: accOrderRe, methods: { GET: function (c, m) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var key = decodeURIComponent(m[1]);
    var o = DB.orders.find(function (x) { return x.userId === c.user.id && (x.code === key || x.id === key); });
    if (!o) return err(404, "Không tìm thấy đơn hàng");
    return jsonResp(200, Object.assign(publicOrder(o), { codes: o.codes || [], timeline: [{ status: o.status, at: o.createdAt, note: "Đơn hàng được tạo" }] }));
  } } };
  var accOrderCodesRe = /^\/api\/account\/orders\/([^/]+)\/codes$/;
  H["RE acc order codes"] = { re: accOrderCodesRe, methods: { GET: function (c, m) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var key = decodeURIComponent(m[1]);
    var o = DB.orders.find(function (x) { return x.userId === c.user.id && (x.code === key || x.id === key); });
    if (!o) return err(404, "Không tìm thấy đơn hàng");
    return jsonResp(200, codePayload(o));
  } } };
  H["GET /api/account/wishlist"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { ids: (c.user.wishlist || []) }); };
  H["POST /api/account/wishlist"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var pid = c.body && c.body.productId; c.user.wishlist = c.user.wishlist || [];
    if (pid && c.user.wishlist.indexOf(pid) < 0) c.user.wishlist.unshift(pid);
    saveDB(); return jsonResp(200, { ids: c.user.wishlist });
  };
  var wishDelRe = /^\/api\/account\/wishlist\/([^/]+)$/;
  H["RE wishlist del"] = { re: wishDelRe, methods: { DELETE: function (c, m) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    c.user.wishlist = (c.user.wishlist || []).filter(function (x) { return x !== m[1]; }); saveDB();
    return jsonResp(200, { ids: c.user.wishlist });
  } } };
  H["GET /api/account/addresses"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { data: c.user.addresses || [] }); };
  H["POST /api/account/addresses"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); c.user.addresses = c.user.addresses || []; var a = Object.assign({ id: uid("addr"), isDefault: c.user.addresses.length === 0 }, c.body || {}); c.user.addresses.push(a); saveDB(); return jsonResp(201, a); };
  var addrRe = /^\/api\/account\/addresses\/([^/]+)$/;
  H["RE addr"] = { re: addrRe, methods: { PATCH: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); var a = (c.user.addresses || []).find(function (x) { return x.id === m[1]; }); if (!a) return err(404, "Không tìm thấy địa chỉ"); Object.assign(a, c.body || {}); saveDB(); return jsonResp(200, a); }, DELETE: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); c.user.addresses = (c.user.addresses || []).filter(function (x) { return x.id !== m[1]; }); saveDB(); return jsonResp(200, { ok: true }); } } };
  H["GET /api/account/codes"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var codes = []; DB.orders.forEach(function (o) { if (o.userId === c.user.id) (o.codes || []).forEach(function (x) { codes.push(Object.assign({ orderCode: o.code, orderId: o.id, productName: x.productName || (o.items && o.items[0] && o.items[0].name) || "Sản phẩm", variantLabel: x.variantLabel || x.variantName || null }, x)); }); });
    return jsonResp(200, codes);
  };
  H["GET /api/account/downloads"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/account/reviewable"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/account/einvoices"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/account/api-keys"] = H["GET /api/client/api-keys"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, (c.user.apiKeys || []).map(function (k) { return { id: k.id, name: k.name, prefix: k.key.slice(0, 10) + "…", status: k.revokedAt ? "revoked" : "active", createdAt: k.createdAt, lastUsedAt: k.lastUsedAt || null, revokedAt: k.revokedAt || null }; })); };
  H["POST /api/account/api-keys"] = H["POST /api/client/api-keys"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    c.user.apiKeys = c.user.apiKeys || [];
    if (c.user.apiKeys.filter(function (k) { return !k.revokedAt; }).length >= 10) return err(400, "Mỗi tài khoản tối đa 10 API key");
    var key = "hx_" + Array.from({ length: 32 }, function () { return "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]; }).join("");
    var k = { id: uid("key"), name: (c.body && c.body.name) || "API key", key: key, createdAt: nowISO(), lastUsedAt: null, revokedAt: null };
    c.user.apiKeys.push(k); saveDB();
    return jsonResp(201, { id: k.id, name: k.name, key: key, keyOnce: key, prefix: key.slice(0, 10) + "…", createdAt: k.createdAt, lastUsedAt: null, revokedAt: null });
  };
  var apiKeyRe = /^\/api\/(?:account|client)\/api-keys\/([^/]+)$/;
  H["RE api key del"] = { re: apiKeyRe, methods: { DELETE: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); var k = (c.user.apiKeys || []).find(function (x) { return x.id === m[1]; }); if (k) { k.revokedAt = nowISO(); saveDB(); } return jsonResp(200, { ok: true }); } } };
  H["GET /api/member-tiers/me"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { tier: c.user.tier || null, pricing: c.user.tier ? { discountPercent: c.user.tier.discountPercent || 5, prices: {} } : null }); };
  H["GET /api/reseller/overview"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { isReseller: false, tier: null, discountPercent: 0, totalOrders: 0, totalSpent: (c.user.balance || 0) }); };
  H["GET /api/affiliate/me"] = function (c) { if (!c.user) return err(401, "Vui lòng đăng nhập"); return jsonResp(200, { enabled: false, code: null, commissionRate: 0, totalEarned: 0, totalClicks: 0, totalReferrals: 0 }); };
  H["GET /api/affiliate/referrals"] = function () { return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/affiliate/commissions"] = function () { return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["POST /api/affiliate/click"] = function () { return jsonResp(200, { ok: true }); };

  // ---- topups ----
  H["GET /api/wallet-topup/config"] = function () {
    return jsonResp(200, {
      configured: true, enabled: true, provider: "demo-bank", bankName: "Ngân hàng Demo", bankCode: "DEMO", accountNumber: "0000113808888", accountName: "NGUYEN VAN KILLY", transferContentPrefix: "HX", bonusPercent: 0, bonusMinAmount: 0, minAmount: 10000, maxAmount: 50000000, presets: [50000, 100000, 200000, 500000, 1000000, 2000000], note: "Chuyển khoản với nội dung HX + số điện thoại đăng nhập để được cộng tiền tự động (bản demo: bấm Tôi đã chuyển để giả lập).",
      noteText: "Chuyển khoản với nội dung HX + số điện thoại đăng nhập để được cộng tiền tự động.\nBản demo: bấm Tôi đã chuyển để giả lập cộng tiền."
    });
  };
  H["GET /api/wallet-topup/me"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var list = DB.topups.filter(function (t) { return t.userId === c.user.id && t.method === "atm"; });
    var bank = { bankName: "Ngân hàng Demo", bankCode: "DEMO", accountNumber: "0000113808888", accountName: "NGUYEN VAN KILLY", transferContentPrefix: "HX" };
    return jsonResp(200, { balance: c.user.balance || 0, requests: list, lastCredit: list.find(function (t) { return t.status === "CREDITED"; }) || null, bank: bank, accounts: [Object.assign({}, bank, { qrUrl: null })], qrUrl: null, config: { minAmount: 10000, maxAmount: 50000000, bonusPercent: 0, bonusMinAmount: 0 } });
  };
  H["POST /api/wallet-topup/requests"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var amount = Math.max(10000, Number((c.body && c.body.amount) || 0));
    if (!amount) return err(400, "Số tiền không hợp lệ");
    var t = { id: uid("atm"), code: "ATM" + Date.now().toString().slice(-8), userId: c.user.id, userName: c.user.name, userEmail: c.user.email, user: { name: c.user.name, email: c.user.email }, method: "atm", amount: amount, credited: amount, status: "CREDITED", note: "Chuyển khoản ngân hàng", createdAt: nowISO(), at: nowISO(), updatedAt: nowISO() };
    c.user.balance = (c.user.balance || 0) + amount;
    DB.topups.push(t);
    DB.notifications.unshift({ id: uid("ntf"), type: "payment", title: "Nạp tiền ATM", message: c.user.name + " nạp " + amount.toLocaleString("vi-VN") + "đ qua ATM.", link: "/wallet-topup", readAt: null, createdAt: nowISO() });
    saveDB();
    return jsonResp(201, t);
  };
  var wtReqRe = /^\/api\/wallet-topup\/requests\/([^/]+)$/;
  H["RE wt req"] = { re: wtReqRe, methods: { GET: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); var t = DB.topups.find(function (x) { return x.id === m[1] && x.userId === c.user.id; }); if (!t) return err(404, "Không tìm thấy yêu cầu"); return jsonResp(200, t); } } };
  H["GET /api/wallet-topup/requests"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var list = DB.topups.filter(function (t) { return t.userId === c.user.id && t.method === "atm"; }).slice().reverse().map(function (t) { return Object.assign({ paidAmount: t.amount, credited: t.credited != null ? t.credited : t.amount, bonus: 0, creditedAt: t.status === "CREDITED" ? (t.creditedAt || t.createdAt) : null, bankName: "Ngân hàng Demo", bankCode: "DEMO", reference: t.code || t.id, userNote: t.note || "" }, t); });
    var page = Math.max(1, Number((c.q || {}).page || 1)), limit = Math.max(1, Number((c.q || {}).limit || 10));
    var sumCredited = list.reduce(function (a, t) { return a + (t.credited || 0); }, 0);
    var sumPaid = list.reduce(function (a, t) { return a + (t.paidAmount || 0); }, 0);
    var sumBonus = list.reduce(function (a, t) { return a + (t.bonus || 0); }, 0);
    var summary = { totalCredited: sumCredited, totalPaid: sumPaid, totalBonus: sumBonus, total: list.length, pending: list.filter(function (t) { return t.status === "PENDING"; }).length, counts: { ALL: list.length, CREDITED: list.filter(function (t) { return t.status === "CREDITED"; }).length, PENDING: list.filter(function (t) { return t.status === "PENDING"; }).length, REJECTED: list.filter(function (t) { return t.status === "REJECTED"; }).length, CANCELLED: list.filter(function (t) { return t.status === "CANCELLED"; }).length } };
    return jsonResp(200, { data: list.slice((page - 1) * limit, page * limit), meta: { page: page, limit: limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)) }, summary: summary });
  };
  H["GET /api/card-topup/config"] = function () { return jsonResp(200, { enabled: true, configured: true, telcos: [{ code: "VIETTEL", name: "Viettel", denominations: [10000, 20000, 50000, 100000, 200000, 500000] }, { code: "MOBI", name: "Mobifone", denominations: [10000, 20000, 50000, 100000, 200000] }, { code: "VINA", name: "Vinaphone", denominations: [10000, 20000, 50000, 100000, 200000] }], feePercent: 0, note: "Bản demo: thẻ được duyệt tự động." }); };
  H["POST /api/card-topup/requests"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var b = c.body || {};
    if (!b.telco || !b.serial || !b.pin || !b.amount) return err(400, "Vui lòng nhập đầy đủ thông tin thẻ");
    var amount = Number(b.amount) || 0;
    var r = { id: uid("card"), userId: c.user.id, telco: b.telco, amount: amount, serial: String(b.serial), pin: "***" + String(b.pin).slice(-3), status: "CREDITED", credited: amount, received: amount, balance: (c.user.balance || 0) + amount, createdAt: nowISO(), updatedAt: nowISO() };
    c.user.balance += amount;
    DB.cardRequests.push(r); DB.topups.push({ id: r.id, userId: c.user.id, method: "card", code: r.id.slice(-8).toUpperCase(), amount: amount, credited: amount, status: "CREDITED", note: b.telco, createdAt: r.createdAt, at: r.createdAt });
    saveDB();
    return jsonResp(201, r);
  };
  var cardReqListRe = /^\/api\/card-topup\/requests$/;
  var cardReqRe = /^\/api\/card-topup\/requests\/([^/]+)$/;
  H["GET /api/card-topup/requests"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var list = DB.cardRequests.filter(function (x) { return x.userId === c.user.id; }).slice().reverse();
    var page = Number((c.q || {}).page || 1), limit = Number((c.q || {}).limit || 10);
    return jsonResp(200, { data: list.slice((page - 1) * limit, page * limit), meta: { page: page, limit: limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)) } });
  };
  H["RE card req"] = { re: cardReqRe, methods: { GET: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); var r = DB.cardRequests.find(function (x) { return x.id === m[1] && x.userId === c.user.id; }); if (!r) return err(404, "Không tìm thấy yêu cầu"); return jsonResp(200, Object.assign({}, r, { balance: c.user.balance })); } } };
  H["GET /api/crypto-topup/config"] = function () { return jsonResp(200, { enabled: true, configured: true, pay: true, networks: [{ code: "BSC", name: "BNB Smart Chain (BEP20)", usdtRate: 26000 }, { code: "TRC20", name: "Tron (TRC20)", usdtRate: 26000 }], minAmount: 5, note: "Bản demo: USDT được cộng ví tự động." }); };
  H["POST /api/crypto-topup/requests"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var b = c.body || {};
    var usdt = Number(b.amount || b.usdtAmount || 0) || 10;
    var rate = 26000, vnd = Math.round(usdt * rate);
    var r = { id: uid("crypto"), userId: c.user.id, code: "USDT" + Date.now().toString().slice(-8), method: b.method || "PAY", network: b.network || "BSC", amount: usdt, usdtAmount: usdt, usdt: usdt, rate: rate, vndAmount: vnd, credited: vnd, status: "CREDITED", expired: false, address: "0xDEMO00000000000000000000000000000000113A", expiresAt: new Date(Date.now() + 900000).toISOString(), createdAt: nowISO(), updatedAt: nowISO() };
    c.user.balance += vnd;
    DB.cryptoRequests.push(r); DB.topups.push({ id: r.id, userId: c.user.id, method: "crypto", code: r.code, amount: vnd, credited: vnd, status: "CREDITED", note: usdt + " USDT", createdAt: r.createdAt, at: r.createdAt });
    saveDB();
    return jsonResp(201, r);
  };
  H["GET /api/crypto-topup/requests"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var list = DB.cryptoRequests.filter(function (x) { return x.userId === c.user.id; }).slice().reverse();
    var page = Number((c.q || {}).page || 1), limit = Number((c.q || {}).limit || 10);
    return jsonResp(200, { data: list.slice((page - 1) * limit, page * limit), meta: { page: page, limit: limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)) } });
  };
  var cryptoReqRe = /^\/api\/crypto-topup\/requests\/([^/]+)(\/cancel)?$/;
  H["RE crypto req"] = { re: cryptoReqRe, methods: {
    GET: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); var r = DB.cryptoRequests.find(function (x) { return x.id === m[1] && x.userId === c.user.id; }); if (!r) return err(404, "Không tìm thấy yêu cầu"); return jsonResp(200, Object.assign({}, r, { balance: c.user.balance })); },
    POST: function (c, m) { if (!c.user) return err(401, "Vui lòng đăng nhập"); var r = DB.cryptoRequests.find(function (x) { return x.id === m[1] && x.userId === c.user.id; }); if (!r) return err(404, "Không tìm thấy yêu cầu"); if (m[2]) { r.status = "CANCELLED"; saveDB(); } return jsonResp(200, r); }
  } };
  H["GET /api/ship-xu/config"] = function () { return jsonResp(200, { enabled: false, configured: false, note: "Tính năng Ship Xu chưa bật trên bản demo." }); };
  H["GET /api/ship-xu/orders"] = function () { return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["POST /api/ship-xu/orders"] = function () { return err(400, "Tính năng Ship Xu chưa bật trên bản demo."); };
  // ---------------- ONICHAN.SITE — Túi Mò File / Túi Mò Acc ----------------
  // Same storefront component, two catalogs: /tui-mo-file serves tools/source/scripts,
  // /tui-mo-acc serves accounts. Stock + orders persist in localStorage.
  var ONI_SHOPS = {
    file: {
      title: "Túi Mò File",
      noteText: "File giao tự động ngay sau khi thanh toán, xem lại trong mục Đơn đã mua.\nMỗi đơn chỉ dùng cho 1 thiết bị, không chia sẻ link tải.\nLỗi file do shop gửi sai sẽ được đổi mới hoặc hoàn tiền vào ví.",
      categories: [
        { id: "f-tool", name: "Tool game", image: null, description: "Tool mod, menu chức năng cho Liên Quân và Free Fire, cập nhật theo patch." },
        { id: "f-source", name: "Source code", image: null, description: "Source đầy đủ, build được, kèm hướng dẫn cài đặt." },
        { id: "f-script", name: "Script & Bot", image: null, description: "Script treo máy, bot tự động, chống phát hiện." },
        { id: "f-asset", name: "Tài nguyên số", image: null, description: "Icon, banner, proxy, tài nguyên dựng shop." }
      ],
      products: [
        { id: "f-tool-lq", slug: "tool-lien-quan-mod", name: "Tool Liên Quân MOD Menu", price: 150000, stock: 24, categoryId: "f-tool", minQty: 1, maxQty: 10, deliver: "file", shortDesc: "Menu mod full chức năng, cập nhật theo patch mới nhất.", description: "<p>Tool chạy ổn định trên Android 12–15, menu nổi trong game, đầy đủ chức năng map, tốc độ, skin.</p><ul><li>Bản mới nhất, tự cập nhật khi có patch</li><li>Hướng dẫn cài đặt kèm trong file</li><li>Bảo hành 7 ngày</li></ul>" },
        { id: "f-tool-ff", slug: "tool-free-fire-aim", name: "Tool Free Fire Auto Headshot", price: 120000, stock: 40, categoryId: "f-tool", minQty: 1, maxQty: 10, deliver: "file", shortDesc: "Hỗ trợ ngắm, menu nổi, cấu hình theo thiết bị.", description: "<p>Tool Free Fire cấu hình nhẹ, phù hợp nhiều dòng máy, menu nổi dễ chỉnh.</p><ul><li>Bản APK + hướng dẫn</li><li>Hỗ trợ cập nhật khi game lên phiên bản mới</li></ul>" },
        { id: "f-source-lq", slug: "source-tool-lien-quan", name: "Source code Tool Liên Quân (C# WinForms)", price: 890000, stock: 5, categoryId: "f-source", minQty: 1, maxQty: 2, deliver: "file", shortDesc: "Source C# WinForms đầy đủ, mở bằng Visual Studio là build được.", description: "<p>Toàn bộ source client tool Liên Quân, code sạch, có chú thích.</p><ul><li>Solution Visual Studio 2022</li><li>Kèm script build và tài liệu cấu trúc</li></ul>" },
        { id: "f-source-ff", slug: "source-bypass-free-fire", name: "Source code Bypass Free Fire Android", price: 650000, stock: 7, categoryId: "f-source", minQty: 1, maxQty: 2, deliver: "file", shortDesc: "Source native Android, kèm hướng dẫn build ABI.", description: "<p>Source bypass Free Fire, build bằng Android Studio + NDK.</p><ul><li>Hướng dẫn build từng bước</li><li>Kèm script đóng gói APK</li></ul>" },
        { id: "f-script-bot", slug: "script-treo-may-247", name: "Script treo máy 24/7 + chống phát hiện", price: 95000, stock: 60, categoryId: "f-script", minQty: 1, maxQty: 20, deliver: "file", shortDesc: "Treo máy tự động, giả lập thao tác người thật.", description: "<p>Script treo máy 24/7, có chống phát hiện và tự khởi động lại khi lỗi.</p><ul><li>Cấu hình bằng file JSON</li><li>Chạy trên PC và máy ảo Android</li></ul>" },
        { id: "f-tool-spoofer", slug: "hwid-spoofer-pc", name: "HWID Spoofer PC", price: 250000, stock: 15, categoryId: "f-tool", minQty: 1, maxQty: 3, deliver: "file", shortDesc: "Spoof phần cứng PC, reset HWID sau ban.", description: "<p>HWID Spoofer chỉnh thông tin phần cứng, reset giới hạn thiết bị.</p><ul><li>Chạy trên Windows 10/11</li><li>Kèm hướng dẫn khôi phục bản gốc</li></ul>" },
        { id: "f-asset-icon", slug: "pack-icon-banner-onichan", name: "Pack icon + banner ONICHAN.SITE", price: 45000, stock: 99, categoryId: "f-asset", minQty: 1, maxQty: 5, deliver: "file", shortDesc: "Bộ icon, banner, ảnh nền cho web tool.", description: "<p>Pack PSD + PNG icon, banner ONICHAN.SITE, dùng thoải mái cho shop của bạn.</p>" },
        { id: "f-asset-proxy", slug: "proxy-tinh-vn-30-ngay", name: "Proxy tĩnh Việt Nam 30 ngày", price: 70000, stock: 50, categoryId: "f-asset", minQty: 1, maxQty: 10, deliver: "file", shortDesc: "Proxy IPv4 Việt Nam, tốc độ cao, không giới hạn băng thông.", description: "<p>Proxy tĩnh Việt Nam, dùng 30 ngày kể từ khi kích hoạt, hỗ trợ HTTP/SOCKS5.</p>" }
      ]
    },
    acc: {
      title: "Túi Mò Acc",
      noteText: "Tài khoản giao tự động ngay sau khi thanh toán, xem lại trong mục Đơn đã mua.\nNên đổi mật khẩu sau khi nhận để bảo đảm an toàn.\nTài khoản lỗi do shop sẽ được đổi mới hoặc hoàn tiền vào ví.",
      categories: [
        { id: "a-discord", name: "Discord", image: null, description: "Acc Discord, Nitro, tài khoản có mail gốc." },
        { id: "a-steam", name: "Steam", image: null, description: "Steam random, CS2 Prime, acc có game." },
        { id: "a-gmail", name: "Gmail", image: null, description: "Gmail cổ, Gmail mới, có số điện thoại." },
        { id: "a-gaming", name: "Tài khoản game", image: null, description: "Acc Liên Quân, Free Fire nhiều skin." }
      ],
      products: [
        { id: "a-discord-nitro", slug: "discord-nitro-1-thang", name: "Discord Nitro Full 1 tháng", price: 145000, stock: 30, categoryId: "a-discord", minQty: 1, maxQty: 5, deliver: "account", shortDesc: "Nitro Full 1 tháng, kích hoạt trên acc của bạn hoặc nhận acc có sẵn.", description: "<p>Discord Nitro Full 1 tháng, giao bằng link kích hoạt hoặc tài khoản có sẵn.</p>" },
        { id: "a-discord-aged", slug: "discord-acc-2019-2021", name: "Discord acc 2019–2021 có mail gốc", price: 85000, stock: 45, categoryId: "a-discord", minQty: 1, maxQty: 10, deliver: "account", shortDesc: "Acc tạo 2019–2021, có mail gốc, đủ điều kiện tham gia server.", description: "<p>Acc Discord cổ 2019–2021, có mail gốc, định dạng email|pass|mail gốc.</p>" },
        { id: "a-steam-random", slug: "steam-acc-random-co-game", name: "Steam acc random có game", price: 60000, stock: 50, categoryId: "a-steam", minQty: 1, maxQty: 10, deliver: "account", shortDesc: "Acc random, có từ 1–3 game, mail gốc đi kèm.", description: "<p>Steam random có game, mail gốc đi kèm, đăng nhập được ngay.</p>" },
        { id: "a-steam-cs2", slug: "steam-cs2-prime", name: "Steam CS2 Prime", price: 190000, stock: 12, categoryId: "a-steam", minQty: 1, maxQty: 3, deliver: "account", shortDesc: "Acc CS2 Prime, rank sẵn, chơi được ngay.", description: "<p>Steam CS2 Prime, đầy đủ thông tin, có mail gốc.</p>" },
        { id: "a-gmail-old", slug: "gmail-co-2015-2018", name: "Gmail cổ 2015–2018", price: 35000, stock: 80, categoryId: "a-gmail", minQty: 1, maxQty: 20, deliver: "account", shortDesc: "Gmail tạo 2015–2018, đã xác minh, dùng cho dịch vụ cần acc cổ.", description: "<p>Gmail cổ 2015–2018, đã xác minh, định dạng email|pass|mail khôi phục.</p>" },
        { id: "a-gmail-new", slug: "gmail-moi-co-sdt", name: "Gmail mới + số điện thoại", price: 12000, stock: 200, categoryId: "a-gmail", minQty: 1, maxQty: 50, deliver: "account", shortDesc: "Gmail mới tạo, kèm số điện thoại, giá sỉ theo số lượng.", description: "<p>Gmail mới kèm số điện thoại, phù hợp đăng ký dịch vụ số lượng lớn.</p>" },
        { id: "a-lq-acc", slug: "acc-lien-quan-skin-cao", name: "Acc Liên Quân skin cao", price: 220000, stock: 10, categoryId: "a-gaming", minQty: 1, maxQty: 3, deliver: "account", shortDesc: "Acc Liên Quân nhiều skin, rank cao, liên kết Garena.", description: "<p>Acc Liên Quân skin cao, rank Kim Cương trở lên, đăng nhập qua Garena.</p>" },
        { id: "a-ff-acc", slug: "acc-free-fire-nhieu-skin", name: "Acc Free Fire nhiều skin", price: 160000, stock: 14, categoryId: "a-gaming", minQty: 1, maxQty: 3, deliver: "account", shortDesc: "Acc Free Fire nhiều skin, có nhân vật giới hạn.", description: "<p>Acc Free Fire nhiều skin, có nhân vật giới hạn, liên kết Facebook hoặc Google.</p>" }
      ]
    }
  };

  function oniShopKey() {
    try {
      var p = location.pathname.replace(/\/+$/, "");
      return p.indexOf("/tui-mo-acc") === 0 ? "acc" : "file";
    } catch (e) { return "file"; }
  }
  function oniShopOrders() {
    if (!Array.isArray(DB.accountShopOrders)) DB.accountShopOrders = [];
    return DB.accountShopOrders;
  }
  function oniStockOf(p) {
    if (!DB.accountShopStock || typeof DB.accountShopStock !== "object") DB.accountShopStock = {};
    if (typeof DB.accountShopStock[p.id] !== "number") DB.accountShopStock[p.id] = p.stock;
    return DB.accountShopStock[p.id];
  }
  function oniProductOut(p) {
    var o = {};
    for (var k in p) if (k !== "deliver" && k !== "slug") o[k] = p[k];
    o.stock = oniStockOf(p);
    return o;
  }
  function oniFindProduct(id) {
    var keys = ["file", "acc"];
    for (var a = 0; a < keys.length; a++) {
      var list = ONI_SHOPS[keys[a]].products;
      for (var b = 0; b < list.length; b++) if (list[b].id === id) return { shop: keys[a], product: list[b] };
    }
    return null;
  }
  function oniRand(n) {
    var cs = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = "";
    for (var i = 0; i < n; i++) s += cs.charAt(Math.floor(Math.random() * cs.length));
    return s;
  }
  function oniOrderCode() {
    var d = new Date();
    var y = String(d.getFullYear()).slice(2), m = ("0" + (d.getMonth() + 1)).slice(-2), day = ("0" + d.getDate()).slice(-2);
    return "ONI" + y + m + day + oniRand(5);
  }
  function oniDeliver(base, shopKey, idx) {
    if (base.deliver === "account") {
      var names = ["onichan", "shoponi", "accmoi", "tuimo", "oniacc", "mofi"];
      var mail = names[(idx + Math.floor(Math.random() * names.length)) % names.length] + oniRand(6).toLowerCase() + "@gmail.com";
      return mail + "|" + oniRand(4) + oniRand(4).toLowerCase() + "|" + oniRand(10);
    }
    var token = oniRand(6) + "-" + oniRand(6);
    return "KEY:" + token + " | https://files.onichan.site/" + base.slug + "/" + oniRand(12).toLowerCase() + ".zip";
  }
  function oniOrderOut(o, withItems) {
    var out = {};
    for (var k in o) {
      if (!withItems && k === "items") continue;
      out[k] = o[k];
    }
    return out;
  }

  H["GET /api/account-shop/catalog"] = function () {
    var key = oniShopKey();
    var shop = ONI_SHOPS[key];
    var products = shop.products.map(oniProductOut);
    return jsonResp(200, { enabled: true, title: shop.title, noteText: shop.noteText, categories: shop.categories, products: products });
  };
  H["GET /api/account-shop/orders"] = function (c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    var q = c.q || new URLSearchParams();
    var page = Math.max(1, parseInt(q.get("page") || "1", 10) || 1);
    var limit = Math.min(50, Math.max(1, parseInt(q.get("limit") || "10", 10) || 10));
    var mine = oniShopOrders().filter(function (o) { return o.userId === c.user.id; });
    var total = mine.length, totalPages = Math.max(1, Math.ceil(total / limit));
    if (page > totalPages) page = totalPages;
    var slice = mine.slice((page - 1) * limit, page * limit).map(function (o) { return oniOrderOut(o, false); });
    return jsonResp(200, { data: slice, meta: { page: page, limit: limit, total: total, totalPages: totalPages } });
  };
  H["POST /api/account-shop/orders"] = function (c) {
    var u = c.user;
    if (!u) return err(401, "Vui lòng đăng nhập");
    var b = c.body || {};
    var found = oniFindProduct(String(b.productId || ""));
    if (!found) return err(404, "Không tìm thấy sản phẩm");
    var base = found.product;
    var qty = Math.max(0, Math.floor(Number(b.quantity) || 0));
    var minQ = Math.max(1, Number(base.minQty) || 1);
    if (qty < minQ) return err(400, "Số lượng tối thiểu là " + minQ);
    var stock = oniStockOf(base);
    var maxQ = Math.min(Number(base.maxQty) || 1, stock);
    if (stock <= 0) return err(400, "Sản phẩm đã hết hàng");
    if (qty > maxQ) return err(400, "Số lượng tối đa là " + maxQ);
    var amount = base.price * qty;
    if ((u.balance || 0) < amount) return err(400, "Số dư ví không đủ. Vui lòng nạp thêm tiền.");
    u.balance = (u.balance || 0) - amount;
    DB.accountShopStock[base.id] = stock - qty;
    var items = [];
    for (var i = 0; i < qty; i++) items.push(oniDeliver(base, found.shop, i));
    var o = {
      id: uid("aco"), code: oniOrderCode(), userId: u.id, shop: found.shop,
      productId: base.id, productName: base.name, quantity: qty, delivered: qty,
      amount: amount, refunded: 0, status: "SUCCESS", message: null,
      items: items, createdAt: nowISO(), updatedAt: nowISO()
    };
    oniShopOrders().unshift(o);
    DB.topups.push({ id: uid("txn"), userId: u.id, type: "PAYMENT", amount: -amount, balanceAfter: u.balance, note: "Thanh toán đơn " + o.code, createdAt: nowISO(), status: "COMPLETED" });
    DB.notifications.unshift({ id: uid("ntf"), type: "order", title: "Đơn hàng mới", message: u.name + " vừa mua " + base.name + " (" + amount.toLocaleString("vi-VN") + "đ).", link: "/account#codes", readAt: null, createdAt: nowISO() });
    saveDB();
    var out = oniOrderOut(o, true);
    out.balance = u.balance;
    return jsonResp(201, out);
  };
  H["RE account-shop product"] = {
    re: /^\/api\/account-shop\/products\/([^/]+)$/,
    methods: {
      GET: function (c, m) {
        var found = oniFindProduct(decodeURIComponent(m[1]));
        if (!found) return err(404, "Không tìm thấy sản phẩm");
        return jsonResp(200, oniProductOut(found.product));
      }
    }
  };
  H["RE account-shop order"] = {
    re: /^\/api\/account-shop\/orders\/([^/]+)$/,
    methods: {
      GET: function (c, m) {
        if (!c.user) return err(401, "Vui lòng đăng nhập");
        var id = decodeURIComponent(m[1]);
        var o = oniShopOrders().find(function (x) { return x.id === id && (x.userId === c.user.id || isAdmin(c.user)); });
        if (!o) return err(404, "Không tìm thấy đơn hàng");
        var out = oniOrderOut(o, true);
        out.balance = c.user.balance || 0;
        return jsonResp(200, out);
      }
    }
  };
  H["GET /api/wallet-topup/me"] = H["GET /api/wallet-topup/me"];

  // ---------------- admin handlers ----------------
  function requireAdmin(c) {
    if (!c.user) return err(401, "Vui lòng đăng nhập");
    if (!isAdmin(c.user)) return err(403, "Bạn không có quyền truy cập chức năng này");
    return null;
  }
  function metaOf(list, q) {
    var page = Math.max(1, parseInt((q && q.page) || 1, 10)), limit = Math.min(100, Math.max(1, parseInt((q && q.limit) || 20, 10)));
    var total = list.length, totalPages = Math.max(1, Math.ceil(total / limit));
    return { slice: list.slice((page - 1) * limit, page * limit), meta: { page: page, limit: limit, total: total, totalPages: totalPages, hasNext: page < totalPages, hasPrev: page > 1 } };
  }
  function financeSnapshot() {
    var orders = DB.orders;
    var revenue = orders.filter(function (o) { return o.status === "COMPLETED"; }).reduce(function (a, o) { return a + (o.total || 0); }, 0);
    var walletBalance = DB.users.reduce(function (a, u) { return a + (u.balance || 0); }, 0);
    var customers = DB.users.filter(function (u) { return !isAdmin(u); }).length;
    var period = function (key, label, rev, ord, atm, card, crypto, custom, total) {
      return { key: key, label: label, revenue: rev, orders: ord, topupTotal: total, atm: atm, card: card, crypto: crypto, custom: custom, manual: { total: custom.amount, count: custom.count } };
    };
    var today = { paid: 0, count: 0, credited: 0 }, month = { paid: 0, count: 0, credited: 0 };
    var card0 = { value: 0, count: 0, failed: 0, received: 0 }, crypto0 = { credited: 0, count: 0, usdt: 0 }, custom0 = { amount: 0, count: 0 };
    DB.topups.forEach(function (t) {
      if (t.method === "atm") { month.paid += t.amount; month.credited += t.credited; month.count++; }
      if (t.method === "card") { card0.value += t.amount; card0.received += t.amount; card0.count++; }
      if (t.method === "crypto") { crypto0.credited += t.credited; crypto0.count++; crypto0.usdt += (t.credited / 26000); }
    });
    var totalTopup = month.credited + card0.value + crypto0.credited;
    var empty = { paid: 0, count: 0, credited: 0 }, emptyCard = { value: 0, count: 0, failed: 0, received: 0 }, emptyCrypto = { credited: 0, count: 0, usdt: 0 }, emptyCustom = { amount: 0, count: 0 };
    var periods = [
      period("today", "Hôm nay", revenue, orders.length, month, card0, crypto0, custom0, totalTopup),
      period("yesterday", "Hôm qua", 0, 0, empty, emptyCard, emptyCrypto, emptyCustom, 0),
      period("week", "7 ngày qua", revenue, orders.length, month, card0, crypto0, custom0, totalTopup),
      period("month", "Tháng này", revenue, orders.length, month, card0, crypto0, custom0, totalTopup),
      period("lastMonth", "Tháng trước", 0, 0, empty, emptyCard, emptyCrypto, emptyCustom, 0),
      period("year", "Năm nay", revenue, orders.length, month, card0, crypto0, custom0, totalTopup),
      period("all", "Tất cả", revenue, orders.length, month, card0, crypto0, custom0, totalTopup),
      period("custom", "Tuỳ chọn", 0, 0, empty, emptyCard, emptyCrypto, emptyCustom, 0)
    ];
    var recentOrders = DB.orders.slice().reverse().slice(0, 8).map(publicOrder);
    var recentTopups = DB.topups.slice().reverse().slice(0, 10).map(function (t) { var u = DB.users.find(function (x) { return x.id === t.userId; }) || { name: "Khách", email: "" }; return { id: t.id, method: t.method, code: t.code, amount: t.amount, credited: t.credited, status: t.status, at: t.createdAt, note: t.note || null, user: { name: u.name, email: u.email }, userId: t.userId }; });
    var byUser = {}; DB.topups.forEach(function (t) { if (t.credited > 0) byUser[t.userId] = (byUser[t.userId] || 0) + t.credited; });
    var topDepositors = Object.keys(byUser).map(function (id) { var u = DB.users.find(function (x) { return x.id === id; }) || {}; return { userId: id, name: u.name || "Khách", email: u.email || "", total: byUser[id], count: DB.topups.filter(function (t) { return t.userId === id; }).length }; }).sort(function (a, b) { return b.total - a.total; }).slice(0, 5);
    return { periods: periods, totals: { walletBalance: walletBalance, customers: customers, keysLeft: 0, totalRevenue: revenue, totalOrders: orders.length, pendingOrders: orders.filter(function (o) { return o.status === "PENDING"; }).length }, recentTopups: recentTopups, topDepositors: topDepositors, recentOrders: recentOrders };
  }
  H["GET /api/admin/dashboard/finance"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, financeSnapshot()); };
  H["GET /api/admin/dashboard/setup"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { done: 1, total: 1, steps: [] }); };
  H["GET /api/admin/dashboard/badges"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { nav: {}, orders: 0, notifications: DB.notifications.filter(function (n) { return !n.readAt; }).length }); };
  H["GET /api/admin/dashboard/profit"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var group = (c.q || {}).group || "day";
    var orders = DB.orders.filter(function (o) { return o.status === "COMPLETED"; });
    var revenue = orders.reduce(function (a, o) { return a + (o.total || 0); }, 0);
    var summary = [{ key: "all", label: "Tất cả", revenue: revenue, profit: Math.round(revenue * 0.6), cost: Math.round(revenue * 0.4), orders: orders.length }];
    var profitLabels = { today: "Hôm nay", yesterday: "Hôm qua", week: "7 ngày qua", month: "Tháng này", lastMonth: "Tháng trước", year: "Năm nay" };
    ["today", "yesterday", "week", "month", "lastMonth", "year"].forEach(function (k) { summary.push({ key: k, label: profitLabels[k] || k, revenue: k === "today" || k === "week" || k === "month" ? revenue : 0, profit: k === "today" || k === "week" || k === "month" ? Math.round(revenue * 0.6) : 0, cost: k === "today" || k === "week" || k === "month" ? Math.round(revenue * 0.4) : 0, orders: (k === "today" || k === "week" || k === "month") ? orders.length : 0 }); });
    var series = [];
    for (var i = 6; i >= 0; i--) { var dt = new Date(Date.now() - i * 86400000); var per = group === "month" ? dt.toISOString().slice(0, 7) : group === "year" ? String(dt.getFullYear()) : dt.toISOString().slice(0, 10); var existing = series.find(function (s) { return s.period === per; }); if (existing) { existing.revenue += revenue; existing.profit += Math.round(revenue * 0.6); existing.cost += Math.round(revenue * 0.4); existing.orders += orders.length; } else series.push({ period: per, revenue: i === 0 ? revenue : 0, profit: i === 0 ? Math.round(revenue * 0.6) : 0, cost: i === 0 ? Math.round(revenue * 0.4) : 0, orders: i === 0 ? orders.length : 0 }); }
    return jsonResp(200, { group: group, summary: summary, series: series, missingCost: 0 });
  };
  H["GET /api/admin/notifications"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var list = DB.notifications.slice();
    if ((c.q || {}).unread) list = list.filter(function (n) { return !n.readAt; });
    var p = metaOf(list, c.q);
    return jsonResp(200, { data: p.slice, meta: p.meta, unreadCount: DB.notifications.filter(function (n) { return !n.readAt; }).length });
  };
  H["GET /api/admin/notifications/unread-count"] = function (c) { var e = requireAdmin(c); if (e) return e; var n = DB.notifications.filter(function (x) { return !x.readAt; }).length; return jsonResp(200, { count: n, unread: n, unreadCount: n }); };
  H["POST /api/admin/notifications/read-all"] = function (c) { var e = requireAdmin(c); if (e) return e; DB.notifications.forEach(function (n) { if (!n.readAt) n.readAt = nowISO(); }); saveDB(); return jsonResp(200, { ok: true }); };
  var notifRe = /^\/api\/admin\/notifications\/([^/]+)(\/read)?$/;
  H["RE notif"] = { re: notifRe, methods: {
    POST: function (c, m) { var e = requireAdmin(c); if (e) return e; var n = DB.notifications.find(function (x) { return x.id === m[1]; }); if (n) n.readAt = nowISO(); saveDB(); return jsonResp(200, { ok: true }); },
    DELETE: function (c, m) { var e = requireAdmin(c); if (e) return e; DB.notifications = DB.notifications.filter(function (x) { return x.id !== m[1]; }); saveDB(); return jsonResp(200, { ok: true }); }
  } };
  H["POST /api/admin/client-errors"] = function () { return jsonResp(200, { ok: true }); };
  H["GET /api/admin/settings/features"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, (SEED.bootstrap && SEED.bootstrap.settings && SEED.bootstrap.settings.features) || {}); };
  H["GET /api/admin/content-types"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/taxonomies"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  var taxTermsRe = /^\/api\/admin\/taxonomies\/([^/]+)\/terms$/;
  H["RE tax terms"] = { re: taxTermsRe, methods: { GET: function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [] }); } } };

  H["GET /api/admin/orders"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var list = DB.orders.slice();
    var s = String((c.q || {}).search || "").toLowerCase();
    if (s) list = list.filter(function (o) { return (o.code + " " + o.customerName + " " + o.customerEmail).toLowerCase().indexOf(s) >= 0; });
    var p = metaOf(list, c.q);
    var statusCounts = {};
    DB.orders.forEach(function (o) { statusCounts[o.status] = (statusCounts[o.status] || 0) + 1; });
    return jsonResp(200, { data: p.slice.map(function (o) { var po = publicOrder(o); po._count = { items: (o.items || []).length }; return po; }), meta: p.meta, statusCounts: statusCounts, summary: { total: list.length, revenue: list.reduce(function (a, o) { return a + (o.total || 0); }, 0) } });
  };
  var adminOrderRe = /^\/api\/admin\/orders\/([^/]+)(?:\/([a-z-]+))?$/;
  H["RE admin order"] = { re: adminOrderRe, methods: {
    GET: function (c, m) { var e = requireAdmin(c); if (e) return e; var o = DB.orders.find(function (x) { return x.id === m[1] || x.code === m[1]; }); if (!o) return err(404, "Không tìm thấy đơn hàng"); return jsonResp(200, Object.assign(publicOrder(o), { codes: o.codes || [], timeline: [{ status: o.status, at: o.createdAt, note: "Đơn hàng được tạo" }], user: (function () { var u = DB.users.find(function (x) { return x.id === o.userId; }); return u ? publicUser(u) : null; })() })); },
    PATCH: function (c, m) { var e = requireAdmin(c); if (e) return e; var o = DB.orders.find(function (x) { return x.id === m[1]; }); if (!o) return err(404, "Không tìm thấy đơn hàng"); Object.assign(o, c.body || {}, { updatedAt: nowISO() }); saveDB(); return jsonResp(200, publicOrder(o)); },
    PUT: function (c, m) { return H["RE admin order"].methods.PATCH(c, m); },
    DELETE: function (c, m) { var e = requireAdmin(c); if (e) return e; DB.orders = DB.orders.filter(function (x) { return x.id !== m[1]; }); saveDB(); return jsonResp(200, { ok: true }); },
    POST: function (c, m) { var e = requireAdmin(c); if (e) return e; var o = DB.orders.find(function (x) { return x.id === m[1]; }); if (!o) return err(404, "Không tìm thấy đơn hàng"); Object.assign(o, c.body || {}, { updatedAt: nowISO() }); saveDB(); return jsonResp(200, publicOrder(o)); }
  } };

  H["GET /api/admin/products"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var list = allAdminProducts();
    var s = String((c.q || {}).search || "").toLowerCase();
    if (s) list = list.filter(function (p) { return (p.name + " " + p.slug + " " + (p.sku || "")).toLowerCase().indexOf(s) >= 0; });
    if ((c.q || {}).status) list = list.filter(function (p) { return p.status === c.q.status; });
    var p = metaOf(list, c.q);
    return jsonResp(200, { data: p.slice, meta: p.meta, summary: { total: list.length, active: list.filter(function (x) { return x.status === "PUBLISHED"; }).length, draft: list.filter(function (x) { return x.status !== "PUBLISHED"; }).length, outOfStock: list.filter(function (x) { return x.stockStatus === "OUT_OF_STOCK"; }).length } });
  };
  H["POST /api/admin/products"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var b = c.body || {};
    if (!b.name) return err(400, "Tên sản phẩm là bắt buộc");
    var id = uid("prd");
    var base = adminProductFromDetail(SEED.details["113-ultra"] || Object.values(SEED.details || {})[0] || {});
    var p = Object.assign({}, base, { id: id, name: b.name, slug: b.slug || String(b.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), sku: b.sku || null, price: Number(b.price) || 0, salePrice: b.salePrice == null ? null : Number(b.salePrice), finalPrice: b.salePrice != null ? Number(b.salePrice) : (Number(b.price) || 0), shortDescription: b.shortDescription || "", description: b.description || "", isFeatured: !!b.isFeatured, status: b.status || "PUBLISHED", isActive: b.status !== "DRAFT", createdAt: nowISO(), updatedAt: nowISO(), publishedAt: nowISO() }, b, { id: id });
    p.isActive = p.status !== "DRAFT"; p.finalPrice = p.salePrice != null ? Number(p.salePrice) : Number(p.price || 0);
    DB.extraProducts.push(p); saveDB();
    return jsonResp(201, p);
  };
  var adminProductRe = /^\/api\/admin\/products\/([^/]+)(?:\/([a-z-]+))?$/;
  H["RE admin product"] = { re: adminProductRe, methods: {
    GET: function (c, m) { var e = requireAdmin(c); if (e) return e; if (m[2] === "stock" || m[2] === "variants") return jsonResp(200, { data: [] }); var p = findAdminProduct(decodeURIComponent(m[1])); if (!p) return err(404, "Không tìm thấy sản phẩm"); return jsonResp(200, p); },
    PATCH: function (c, m) { var e = requireAdmin(c); if (e) return e; var id = decodeURIComponent(m[1]); var b = c.body || {}; var extra = DB.extraProducts.find(function (x) { return x.id === id; }); if (extra) { Object.assign(extra, b, { updatedAt: nowISO() }); if (b.status) { extra.isActive = b.status !== "DRAFT"; } extra.finalPrice = extra.salePrice != null ? Number(extra.salePrice) : Number(extra.price || 0); saveDB(); return jsonResp(200, extra); } var cur = findAdminProduct(id); if (!cur) return err(404, "Không tìm thấy sản phẩm"); DB.productEdits[id] = Object.assign({}, DB.productEdits[id] || {}, b, { updatedAt: nowISO() }); if (b.status) DB.productEdits[id].isActive = b.status !== "DRAFT"; if (b.salePrice !== undefined) DB.productEdits[id].finalPrice = b.salePrice != null ? Number(b.salePrice) : Number(b.price != null ? b.price : cur.price); else if (b.price !== undefined) DB.productEdits[id].finalPrice = cur.salePrice != null ? cur.salePrice : Number(b.price); saveDB(); return jsonResp(200, findAdminProduct(id)); },
    PUT: function (c, m) { return H["RE admin product"].methods.PATCH(c, m); },
    DELETE: function (c, m) { var e = requireAdmin(c); if (e) return e; var id = decodeURIComponent(m[1]); DB.deletedProducts.push(id); DB.extraProducts = DB.extraProducts.filter(function (x) { return x.id !== id; }); saveDB(); return jsonResp(200, { ok: true }); }
  } };

  function adminUsersList(c) {
    var list = DB.users.map(function (u) {
      var pu = publicUser(u);
      var oc = DB.orders.filter(function (o) { return o.userId === u.id; }).length;
      pu.orders = oc;
      pu._count = { orders: oc };
      pu.role = Object.assign({}, pu.role, { slug: u.roleId === "role-admin" ? "administrator" : (u.roleId === "role-member" ? "customer" : "customer") });
      pu.memberTier = u.tier ? { id: u.tier.id || "tier-vip", name: u.tier.name || "VIP", color: "#f59e0b", discountPercent: u.tier.discountPercent || 0, isActive: true } : null;
      pu.status = u.isActive === false ? "BANNED" : "ACTIVE";
      pu.lastLoginAt = u.lastLoginAt || null;
      return pu;
    });
    var s = String((c.q || {}).search || "").toLowerCase();
    if (s) list = list.filter(function (u) { return (u.name + " " + u.email + " " + u.username).toLowerCase().indexOf(s) >= 0; });
    return list;
  }
  H["GET /api/admin/users"] = H["GET /api/users"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var list = adminUsersList(c); var p = metaOf(list, c.q);
    return jsonResp(200, { data: p.slice, meta: p.meta, summary: { total: list.length, active: list.filter(function (u) { return u.isActive; }).length, locked: list.filter(function (u) { return !u.isActive; }).length } });
  };
  H["POST /api/admin/users"] = H["POST /api/users"] = function (c) {
    var e = requireAdmin(c); if (e) return e; var b = c.body || {};
    if (!b.email || !b.password) return err(400, "Email và mật khẩu là bắt buộc");
    if (findUserByEmail(b.email)) return err(409, "Email đã được sử dụng");
    var u = { id: uid("u"), username: b.username || String(b.email).split("@")[0], name: b.name || b.username || String(b.email).split("@")[0], email: String(b.email).trim(), password: String(b.password), phone: b.phone || null, roleId: b.roleId || "role-member", balance: Number(b.balance) || 0, tier: null, isReseller: !!b.isReseller, isActive: b.isActive !== false, emailVerified: true, twoFactorEnabled: false, setup2faRequired: false, avatar: null, createdAt: nowISO(), apiKeys: [] };
    DB.users.push(u); saveDB(); return jsonResp(201, publicUser(u));
  };
  var adminUserRe = /^\/api\/(?:admin\/)?users\/([^/]+)(?:\/([a-z-]+))?$/;
  H["RE admin user"] = { re: adminUserRe, methods: {
    GET: function (c, m) { var e = requireAdmin(c); if (e) return e; var u = DB.users.find(function (x) { return x.id === m[1]; }); if (!u) return err(404, "Không tìm thấy thành viên"); return jsonResp(200, Object.assign(publicUser(u), { orders: DB.orders.filter(function (o) { return o.userId === u.id; }), orderCount: DB.orders.filter(function (o) { return o.userId === u.id; }).length, addresses: u.addresses || [] })); },
    PATCH: function (c, m) { var e = requireAdmin(c); if (e) return e; var u = DB.users.find(function (x) { return x.id === m[1]; }); if (!u) return err(404, "Không tìm thấy thành viên"); var b = c.body || {}; ["name", "email", "username", "phone", "roleId", "isActive", "isReseller", "password"].forEach(function (k) { if (b[k] !== undefined) u[k] = b[k]; }); saveDB(); return jsonResp(200, publicUser(u)); },
    PUT: function (c, m) { return H["RE admin user"].methods.PATCH(c, m); },
    DELETE: function (c, m) { var e = requireAdmin(c); if (e) return e; if (m[1] === "u-admin") return err(400, "Không thể xoá tài khoản admin gốc"); DB.users = DB.users.filter(function (x) { return x.id !== m[1]; }); saveDB(); return jsonResp(200, { ok: true }); },
    POST: function (c, m) { var e = requireAdmin(c); if (e) return e; var u = DB.users.find(function (x) { return x.id === m[1]; }); if (!u) return err(404, "Không tìm thấy thành viên"); var b = c.body || {}; if (m[2] === "wallet" || m[2] === "balance") { var amt = Number(b.amount || (b.type === "subtract" ? -Math.abs(b.amount) : b.amount) || 0); if (b.direction === "subtract" || b.mode === "subtract") amt = -Math.abs(amt); u.balance = Math.max(0, (u.balance || 0) + amt); DB.topups.push({ id: uid("txn"), userId: u.id, method: "custom", type: amt >= 0 ? "ADMIN_CREDIT" : "ADMIN_DEBIT", code: "ADMIN", amount: amt, credited: amt, status: "CREDITED", note: b.note || "Admin cộng tay", createdAt: nowISO(), at: nowISO() }); saveDB(); return jsonResp(200, { ok: true, balance: u.balance, user: publicUser(u) }); } return jsonResp(200, { ok: true }); }
  } };
  H["GET /api/admin/roles"] = H["GET /api/users/roles"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, Object.keys(DB.roles).map(function (k) { var r = DB.roles[k]; var n = DB.users.filter(function (u) { return u.roleId === k; }).length; return { id: r.id, name: r.name, slug: k === "role-admin" ? "administrator" : (k === "role-member" ? "customer" : k), description: "", permissions: r.permissions.slice(), isSystem: true, usersCount: n, _count: { users: n } }; })); };
  H["GET /api/admin/tiers"] = H["GET /api/users/tiers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ id: "tier-vip", name: "VIP", discountPercent: 5, minSpent: 100000, usersCount: 1 }]); };

  var PERMISSION_GROUPS = [{key:"admin",label:"Quản trị",permissions:[{key:"admin.access",label:"Truy cập trang quản trị"},{key:"dashboard.view",label:"Xem tổng quan"},{key:"reports.view",label:"Xem báo cáo website"}]},{key:"users",label:"Thành viên",permissions:[{key:"users.read",label:"Xem"},{key:"users.write",label:"Thêm / sửa"},{key:"users.delete",label:"Xoá"},{key:"users.wallet",label:"Nạp / trừ ví"},{key:"roles.manage",label:"Quản lý vai trò"}]},{key:"pages",label:"Trang",permissions:[{key:"pages.read",label:"Xem"},{key:"pages.write",label:"Thêm / sửa"},{key:"pages.publish",label:"Xuất bản"},{key:"pages.delete",label:"Xoá"}]},{key:"posts",label:"Bài viết",permissions:[{key:"posts.read",label:"Xem"},{key:"posts.write",label:"Thêm / sửa"},{key:"posts.publish",label:"Xuất bản"},{key:"posts.delete",label:"Xoá"},{key:"posts.taxonomy",label:"Quản lý chuyên mục / thẻ"},{key:"comments.manage",label:"Duyệt bình luận"}]},{key:"content",label:"Nội dung tuỳ biến",permissions:[{key:"entries.read",label:"Xem"},{key:"entries.write",label:"Thêm / sửa"},{key:"entries.publish",label:"Xuất bản"},{key:"entries.delete",label:"Xoá"},{key:"entries.taxonomy",label:"Quản lý phân loại (term)"},{key:"content_types.manage",label:"Khai báo loại nội dung / taxonomy"}]},{key:"products",label:"Sản phẩm",permissions:[{key:"products.read",label:"Xem"},{key:"products.write",label:"Thêm / sửa"},{key:"products.publish",label:"Xuất bản"},{key:"products.delete",label:"Xoá"},{key:"products.taxonomy",label:"Danh mục / thương hiệu"},{key:"reviews.manage",label:"Duyệt đánh giá"}]},{key:"orders",label:"Đơn hàng",permissions:[{key:"orders.read",label:"Xem"},{key:"orders.write",label:"Cập nhật"},{key:"coupons.manage",label:"Mã giảm giá"},{key:"payments.read",label:"Xem giao dịch thanh toán"}]},{key:"wallet_topup",label:"Nạp ví",permissions:[{key:"wallet_topup.view",label:"Xem yêu cầu nạp ví"},{key:"wallet_topup.manage",label:"Duyệt / từ chối nạp ví"}]},{key:"affiliate",label:"Tiếp thị liên kết",permissions:[{key:"affiliate.view",label:"Xem hoa hồng / người giới thiệu"},{key:"affiliate.manage",label:"Sửa % hoa hồng / giới hạn của thành viên"}]},{key:"card_topup",label:"Nạp thẻ cào",permissions:[{key:"card_topup.view",label:"Xem lịch sử nạp thẻ cào"},{key:"card_topup.manage",label:"Duyệt tay / đánh dấu lỗi / kiểm tra lại thẻ"}]},{key:"crypto_topup",label:"Nạp USDT (Binance)",permissions:[{key:"crypto_topup.view",label:"Xem lịch sử nạp USDT"},{key:"crypto_topup.manage",label:"Duyệt tay / huỷ / bỏ qua giao dịch USDT"}]},{key:"ship_xu",label:"Ship Xu",permissions:[{key:"ship_xu.view",label:"Xem đơn Ship Xu"},{key:"ship_xu.manage",label:"Đồng bộ / kết thúc sớm / hoàn tiền đơn Ship Xu"}]},{key:"account_shop",label:"Tài khoản số",permissions:[{key:"account_shop.view",label:"Xem đơn / sản phẩm / nguồn tài khoản"},{key:"account_shop.manage",label:"Sửa nguồn, giá, danh mục; xem tài khoản đã giao; hoàn tiền đơn"}]},{key:"supplier_sources",label:"Nguồn hàng API",permissions:[{key:"supplier_sources.view",label:"Xem nguồn / liên kết / lịch sử mua"},{key:"supplier_sources.manage",label:"Thêm / sửa nguồn, liên kết gói, mua lại"}]},{key:"digital_codes",label:"Kho mã số",permissions:[{key:"digital_codes.read",label:"Xem kho (đã che nội dung)"},{key:"digital_codes.manage",label:"Nhập / sửa / giao / thu hồi mã"},{key:"digital_codes.reveal",label:"Xem nội dung mã"},{key:"digital_codes.export",label:"Xuất mã ra file"}]},{key:"shipments",label:"Vận đơn",permissions:[{key:"shipments.read",label:"Xem vận đơn"},{key:"shipments.write",label:"Tạo / huỷ vận đơn"}]},{key:"einvoice",label:"Hoá đơn điện tử",permissions:[{key:"einvoice.read",label:"Xem hoá đơn"},{key:"einvoice.write",label:"Lập / phát hành hoá đơn"},{key:"einvoice.cancel",label:"Huỷ / thay thế / điều chỉnh"},{key:"einvoice.settings",label:"Cấu hình nhà cung cấp HĐĐT"}]},{key:"media",label:"Media",permissions:[{key:"media.read",label:"Xem"},{key:"media.write",label:"Tải lên / sửa"},{key:"media.delete",label:"Xoá"}]},{key:"blocks",label:"Block",permissions:[{key:"blocks.manage",label:"Quản lý block"}]},{key:"theme",label:"Giao diện",permissions:[{key:"templates.manage",label:"Theme Builder & vùng widget"}]},{key:"fields",label:"Trường tuỳ chỉnh",permissions:[{key:"fields.manage",label:"Quản lý nhóm trường tuỳ chỉnh"}]},{key:"menus",label:"Menu",permissions:[{key:"menus.manage",label:"Quản lý menu"}]},{key:"forms",label:"Form",permissions:[{key:"forms.manage",label:"Quản lý form"},{key:"forms.submissions",label:"Xem dữ liệu gửi"}]},{key:"system",label:"Hệ thống",permissions:[{key:"settings.manage",label:"Cài đặt"},{key:"languages.manage",label:"Ngôn ngữ"},{key:"seo.manage",label:"SEO & chuyển hướng"},{key:"webhooks.manage",label:"Webhooks"},{key:"activity.read",label:"Nhật ký hoạt động"},{key:"logs.read",label:"Xem nhật ký lỗi"},{key:"logs.manage",label:"Xoá nhật ký lỗi"}]},{key:"html",label:"HTML nâng cao",permissions:[{key:"content.unfiltered_html",label:"Chèn HTML/JS không lọc"}]}];
  var MEMBER_TIERS = [
    { id: "tier-vip", name: "VIP", description: "Giảm 5% mọi đơn hàng", color: "#f59e0b", discountPercent: 5, isActive: true, sortOrder: 0 }
  ];
  H["GET /api/admin/member-tiers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, DB.tiers && DB.tiers.length ? DB.tiers : MEMBER_TIERS); };
  H["GET /api/admin/roles/permissions"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, PERMISSION_GROUPS); };
  H["GET /api/admin/custom-fields/active"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/custom-fields"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/product-attributes"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/product-attributes/usage"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, {}); };
  H["GET /api/admin/products/categories"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var seen = {}, out = [];
    (SEED.categories || []).forEach(function (cat, idx) {
      if (!cat || !cat.id || seen[cat.id]) return;
      seen[cat.id] = 1;
      var nm = cat.name || cat.translations && cat.translations[0] && cat.translations[0].name || "";
      out.push({
        id: cat.id, parentId: null, slug: cat.slug || ("danh-muc-" + idx), isActive: true, image: null,
        translations: [{ locale: cat.locale || "vi", name: nm, slug: cat.slug || ("danh-muc-" + idx), description: cat.description || "" }],
        seoTitle: null, seoDescription: null, _count: { products: 0 }
      });
    });
    return jsonResp(200, out);
  };
  H["GET /api/admin/payments/transactions"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [], meta: { page: 1, limit: Number((c.q || {}).limit) || 20, total: 0, totalPages: 0 } }); };
  H["GET /api/admin/abandoned-carts"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    return jsonResp(200, { data: [], meta: { page: 1, limit: Number((c.q || {}).limit) || 20, total: 0, totalPages: 0 }, settings: { enabled: false, firstDelayHours: 1, secondDelayHours: 24, maxAgeDays: 7 } });
  };
  H["GET /api/admin/abandoned-carts/stats"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    return jsonResp(200, { total: 0, active: 0, abandoned: 0, recovered: 0, converted: 0, expired: 0, value: 0, reminders: 0, settings: { enabled: false, firstDelayHours: 1, secondDelayHours: 24, maxAgeDays: 7 } });
  };
  H["GET /api/admin/einvoices"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [], meta: { page: 1, limit: Number((c.q || {}).limit) || 20, total: 0, totalPages: 0 } }); };
  H["GET /api/admin/einvoices/stats"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { month: { count: 0, total: 0, vat: 0 }, counts: {}, needsAction: 0 }); };
  H["GET /api/admin/einvoices/providers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { providers: [], active: "none", configured: false }); };
  H["GET /api/admin/shipments"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [], meta: { page: 1, limit: Number((c.q || {}).limit) || 20, total: 0, totalPages: 0 } }); };
  H["GET /api/admin/shipments/stats"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { active: 0, counts: {} }); };
  H["GET /api/admin/shipping/carriers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { carriers: [] }); };
  H["GET /api/admin/payments/providers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ key: "payos", name: "PayOS", label: "PayOS", enabled: false }, { key: "sepay", name: "SePay", label: "SePay", enabled: false }, { key: "pay2s", name: "Pay2S", label: "Pay2S", enabled: false }]); };
  H["GET /api/admin/analytics/overview"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var revenue = DB.orders.filter(function (o) { return o.status === "COMPLETED"; }).reduce(function (a, o) { return a + (o.total || 0); }, 0);
    var content = collectAdminPages().length;
    return jsonResp(200, {
      traffic: { visitors: 0, pageviews: 0, sessions: 0, avgDuration: 0, bounceRate: 0, pagesPerSession: 0 },
      trafficChange: { visitors: 0, pageviews: 0, sessions: 0, avgDuration: 0, bounceRate: 0 },
      online: 0,
      content: { pages: content, newPages: 0, posts: seedPosts().length, newPosts: 0, products: allAdminProducts().length, newProducts: 0, media: 0, mediaBytes: 0 },
      members: { total: DB.users.length, newUsers: 0, newUsersChange: 0, activeUsers: DB.users.filter(function (u) { return u.isActive !== false; }).length },
      emails: { sent: 0, failed: 0 },
      engagement: { avgRating: 0, comments: 0, commentsChange: 0, pendingComments: 0, reviews: 0, reviewsChange: 0, submissions: 0, submissionsChange: 0 },
      sales: { revenue: revenue, orders: DB.orders.length, revenueChange: 0, ordersChange: 0, conversionRate: 0 }
    });
  };
  H["GET /api/admin/analytics/traffic"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [] }); };
  H["GET /api/admin/account-shop/categories"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/account-shop/providers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ key: "manual", label: "Thủ công", fields: [] }]); };
  H["GET /api/admin/supplier-sources"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/admin/supplier-sources/providers"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ key: "manual", label: "Thủ công", fields: [] }]); };
  H["GET /api/admin/supplier-sources/stats"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { sources: 0, links: 0, successToday: 0, costToday: 0, failedToday: 0, unknown: 0 }); };
  H["GET /api/admin/digital-codes/summary"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { totals: { available: 0, reserved: 0, sold: 0, disabled: 0, revoked: 0 }, openReports: 0, pendingOrders: 0, rows: [] }); };
  H["GET /api/admin/affiliate/stats"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { referredUsers: 0, monthCommission: 0, monthCount: 0, totalCommission: 0, commissionCount: 0, totalBase: 0, pendingCommission: 0, top: [] }); };
  H["GET /api/admin/affiliate/commissions"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/admin/activity"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/activity/actions"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/security/overview"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { score: 100, yourIp: "127.0.0.1", stats: { success24h: 0, failed24h: 0, lockedUsers: 0, admins: 1, adminsWithout2fa: 1, blockedIps: 0 }, checks: [], daily: [], topFailedIps: [] }); };
  H["GET /api/admin/tools/backups"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { pgDump: { ok: true }, writable: true, data: [], schedule: { mode: "none", hour: 2, keep: 7 } }); };
  H["GET /api/admin/menus"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ id: "menu-main", name: "Menu chính", location: "primary", items: [] }]); };
  H["GET /api/admin/menus/locations"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ key: "primary", label: "Menu chính", description: "Thanh điều hướng đầu trang" }]); };
  H["GET /api/admin/theme-templates"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/theme-templates/targets"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, [{ value: "*", label: "Toàn website" }]); };
  H["GET /api/admin/webhooks/endpoints"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/webhooks/events"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, []); };
  H["GET /api/admin/webhooks/deliveries"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }); };
  H["GET /api/admin/settings/webhooks"] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { enabled: true, timeout: 10, maxAttempts: 5 }); };
  H["RE member tier prices"] = { re: /^\/api\/admin\/member-tiers\/([^/]+)\/prices$/, methods: {
    GET: function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { products: [] }); },
    PUT: function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, { ok: true, updated: 0 }); }
  } };

  // posts & pages (read from seed)
  function seedPosts() {
    var raw = SEED.posts && SEED.posts.data ? SEED.posts.data : (Array.isArray(SEED.posts) ? SEED.posts : []);
    return raw.map(function (p, i) { return Object.assign({ id: p.id || ("post-" + i), title: p.title || "", slug: p.slug || "", excerpt: p.excerpt || "", content: p.content || p.excerpt || "", status: "PUBLISHED", isActive: true, publishedAt: p.publishedAt || p.createdAt || nowISO(), createdAt: p.createdAt || nowISO(), updatedAt: p.updatedAt || nowISO(), authorName: "Admin", type: "post", locale: "vi", seoTitle: "", seoDescription: "", viewCount: 0, categories: (p.categories || []).map(function (c) { var cat = c.category || c; return { category: { id: cat.id || c.id || "cat", slug: cat.slug || "", translations: [{ locale: "vi", name: cat.name || cat.title || "Chuyên mục", slug: cat.slug || "" }] } }; }), translations: [{ locale: "vi", title: p.title || "", slug: p.slug || "", excerpt: p.excerpt || "", content: p.content || p.excerpt || "", seoTitle: "", seoDescription: "" }], isFeatured: !!p.isFeatured }, p, { translations: [{ locale: "vi", title: p.title || "", slug: p.slug || "", excerpt: p.excerpt || "", content: p.content || p.excerpt || "", seoTitle: "", seoDescription: "" }], isFeatured: !!p.isFeatured, categories: (p.categories || []).map(function (c) { var cat = c.category || c; return { category: { id: cat.id || c.id || "cat", slug: cat.slug || "", translations: [{ locale: "vi", name: cat.name || cat.title || "Chuyên mục", slug: cat.slug || "" }] } }; }) }); });
  }
  function collectAdminPages() {
    var pages = [];
    var roots = ["onichan", "account", "blog", "cart", "checkout", "dai-ly", "dang-ky", "dang-nhap", "dieu-khoan-su-dung", "en", "gioi-thieu", "huong-dan-thue-key", "lien-he", "mua-tai-khoan", "nap-tien", "order-success", "order-tracking", "partner", "product-category", "products", "reset-password", "search", "ship-xu", "tai-lieu-api"];
    // derive titles from RAW pages.json if available in window.__MOCK_PAGES
    var meta = window.__MOCK_PAGES || {};
    Object.keys(meta).forEach(function (path) {
      if (!path || path === "/" || path.indexOf("/products/") === 0 || path.indexOf("/product-category/") === 0 || path.indexOf("/blog/category/") === 0 || path.indexOf("/blog/") === 0 || path.indexOf("/en") === 0 || path === "/admin") return;
      var m = meta[path];
      var pgTitle = m.title || path, pgSlug = path.replace(/^\//, "");
      pages.push({ id: "page-" + path.replace(/[^a-z0-9]+/gi, "-"), title: pgTitle, slug: pgSlug, path: path, excerpt: "", content: m.title || "", status: "PUBLISHED", isActive: true, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", authorName: "Admin", type: "page", locale: "vi", seoTitle: m.title || "", seoDescription: "", viewCount: 0, isHomepage: false, translations: [{ locale: "vi", title: pgTitle, slug: pgSlug, excerpt: "", content: m.title || "", seoTitle: m.title || "", seoDescription: "", noindex: false }] });
    });
    return pages;
  }
  H["GET /api/admin/posts"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var list = seedPosts();
    var s = String((c.q || {}).search || "").toLowerCase();
    if (s) list = list.filter(function (p) { return (p.title + " " + p.slug).toLowerCase().indexOf(s) >= 0; });
    var p = metaOf(list, c.q);
    return jsonResp(200, { data: p.slice, meta: p.meta });
  };
  H["POST /api/admin/posts"] = function (c) {
    var e = requireAdmin(c); if (e) return e; var b = c.body || {};
    var p = seedPosts(); var post = Object.assign({ id: uid("post"), title: b.title || "Bài viết mới", slug: b.slug || ("bai-viet-" + Date.now()), excerpt: b.excerpt || "", content: b.content || "", status: b.status || "PUBLISHED", isActive: true, createdAt: nowISO(), updatedAt: nowISO(), publishedAt: nowISO(), authorName: c.user.name, type: "post", locale: "vi", seoTitle: "", seoDescription: "", viewCount: 0, categories: [] }, b, { id: uid("post") });
    p.push(post); window.__MOCK_EXTRA_POSTS = (window.__MOCK_EXTRA_POSTS || []).concat([post]); saveDB(); return jsonResp(201, post);
  };
  var adminPostRe = /^\/api\/admin\/posts\/([^/]+)$/;
  H["RE admin post"] = { re: adminPostRe, methods: {
    GET: function (c, m) { var e = requireAdmin(c); if (e) return e; var list = seedPosts().concat(window.__MOCK_EXTRA_POSTS || []); var p = list.find(function (x) { return x.id === m[1] || x.slug === m[1]; }); if (!p) return err(404, "Không tìm thấy bài viết"); return jsonResp(200, p); },
    PATCH: function (c, m) { var e = requireAdmin(c); if (e) return e; var list = seedPosts().concat(window.__MOCK_EXTRA_POSTS || []); var p = list.find(function (x) { return x.id === m[1]; }); if (!p) return err(404, "Không tìm thấy bài viết"); Object.assign(p, c.body || {}, { updatedAt: nowISO() }); DB.postEdits = DB.postEdits || {}; DB.postEdits[m[1]] = p; saveDB(); return jsonResp(200, p); },
    PUT: function (c, m) { return H["RE admin post"].methods.PATCH(c, m); },
    DELETE: function (c, m) { var e = requireAdmin(c); if (e) return e; DB.deletedPosts = (DB.deletedPosts || []).concat([m[1]]); saveDB(); return jsonResp(200, { ok: true }); }
  } };
  H["GET /api/admin/pages"] = function (c) {
    var e = requireAdmin(c); if (e) return e;
    var list = collectAdminPages();
    var s = String((c.q || {}).search || "").toLowerCase();
    if (s) list = list.filter(function (p) { return (p.title + " " + p.slug).toLowerCase().indexOf(s) >= 0; });
    var p = metaOf(list, c.q);
    return jsonResp(200, { data: p.slice, meta: p.meta });
  };
  var adminPageRe = /^\/api\/admin\/pages\/([^/]+)$/;
  H["RE admin page"] = { re: adminPageRe, methods: {
    GET: function (c, m) { var e = requireAdmin(c); if (e) return e; var list = collectAdminPages(); var p = list.find(function (x) { return x.id === m[1] || x.slug === m[1]; }); if (!p) return err(404, "Không tìm thấy trang"); return jsonResp(200, p); },
    PATCH: function (c, m) { var e = requireAdmin(c); if (e) return e; var list = collectAdminPages(); var p = list.find(function (x) { return x.id === m[1]; }); if (!p) return err(404, "Không tìm thấy trang"); Object.assign(p, c.body || {}, { updatedAt: nowISO() }); DB.pageEdits[m[1]] = p; saveDB(); return jsonResp(200, p); },
    PUT: function (c, m) { return H["RE admin page"].methods.PATCH(c, m); },
    DELETE: function (c, m) { var e = requireAdmin(c); if (e) return e; DB.pageEdits[m[1]] = { deleted: true }; saveDB(); return jsonResp(200, { ok: true }); }
  } };
  H["POST /api/admin/pages"] = function (c) { var e = requireAdmin(c); if (e) return e; var b = c.body || {}; var id = uid("page"); DB.pageEdits[id] = Object.assign({ id: id, title: b.title || "Trang mới", slug: b.slug || ("trang-" + Date.now()), path: "/" + (b.slug || ("trang-" + Date.now())), content: b.content || "", status: b.status || "PUBLISHED", isActive: true, type: "page", locale: "vi", createdAt: nowISO(), updatedAt: nowISO() }, b, { id: id }); saveDB(); return jsonResp(201, DB.pageEdits[id]); };

  // generic list endpoints so admin screens render with empty states rather than errors
  var generic = [
    ["/api/admin/media", { data: [], meta: { page: 1, limit: 24, total: 0, totalPages: 0 } }],
    ["/api/admin/media/folders", []],
    ["/api/admin/content", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/products/brands", []],
    ["/api/admin/products/attributes", []],
    ["/api/admin/products/reviews", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/posts/categories", []],
    ["/api/admin/posts/tags", []],
    ["/api/admin/posts/comments", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/coupons", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/taxonomies", []],
    ["/api/admin/languages", (SEED.languages || [])],
    ["/api/admin/settings", { general: (SEED.bootstrap && SEED.bootstrap.settings && SEED.bootstrap.settings.general) || {}, contact: {}, social: {}, seo: {}, features: (SEED.bootstrap.settings && SEED.bootstrap.settings.features) || {}, commerce: {} }],
    ["/api/admin/roles", []],
    ["/api/admin/digital-codes", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/wallet-topup/requests", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/card-topup/requests", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/crypto-topup/requests", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/activity", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/logs", { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }],
    ["/api/admin/entries/lookup", { data: [] }]
  ];
  generic.forEach(function (g) { H["GET " + g[0]] = function (c) { var e = requireAdmin(c); if (e) return e; return jsonResp(200, typeof g[1] === "function" ? g[1]() : g[1]); }; });

  // ---------------- dispatch ----------------
  function handle(method, path, q, body, headers) {
    // user from Authorization header
    var user = userFromAuth(headers);
    // admin refresh fallback: /auth/me with admin session even without header? no, keep strict.
    var ctx = { user: user, q: q, body: body, headers: headers, method: method, path: path };
    var key = method + " " + path;
    if (H[key]) { var r = H[key](ctx); saveDB(); return r; }
    for (var k in H) {
      var v = H[k];
      if (v && v.re && typeof v === "object" && v.methods && v.methods[method]) {
        var m = path.match(v.re);
        if (m) { var rr = v.methods[method](ctx, m); saveDB(); return rr; }
      }
    }
    // generic admin GET fallbacks for unmodelled screens
    if (method === "GET" && path.indexOf("/api/admin/") === 0) {
      var e = requireAdmin(ctx); if (e) return e;
      if (path.endsWith("/config")) return jsonResp(200, { enabled: true, configured: true });
      return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    }
    if (method === "GET" && path.indexOf("/api/account/") === 0) {
      if (!user) return err(401, "Vui lòng đăng nhập");
      return jsonResp(200, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    }
    return err(404, "Cannot " + method + " " + path);
  }

  window.fetch = async function (input, init) {
    var ap = apiPath(input);
    if (!ap) return origFetch(input, init);
    init = init || {};
    var method = (init.method || (input && input.method) || "GET").toUpperCase();
    var body = init.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) {} }
    var u = new URL(ap, location.origin);
    var path = u.pathname;
    try {
      var res = await handle(method, path, u.searchParams, body, init.headers || {});
      rec(method, path, res.status, u.search.slice(0, 60));
      return res;
    } catch (e) {
      console.error("[mock-api] handler error", method, path, e);
      rec(method, path, 500, String(e));
      return jsonResp(500, { message: "Mock API error: " + e.message, error: "MockError", statusCode: 500 });
    }
  };

  // static host has no server render for /search?q=... — query the mock API client-side
  function enhanceSearchPage() {
    try {
      var path = location.pathname.replace(/\/+$/, "") || "/";
      if (path !== "/search") return;
      var q = "";
      try { q = String(new URLSearchParams(location.search).get("q") || "").trim(); } catch (e) {}
      var inputs = document.querySelectorAll('input[name="q"]');
      for (var i = 0; i < inputs.length; i++) { if (!inputs[i].value) inputs[i].value = q; }
      var target = null, ps = document.querySelectorAll("main p");
      for (var j = 0; j < ps.length; j++) {
        if (/Nhập từ khoá|Không có kết quả/.test(ps[j].textContent || "")) { target = ps[j]; break; }
      }
      if (!target || !q) return;
      var box = target.parentElement;
      if (box.querySelector("h2") && /Kết quả cho/.test(box.textContent || "")) return;
      target.textContent = "Đang tìm kiếm…";
      var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
      var fmt = function (n) { return Number(n || 0).toLocaleString("vi-VN") + "₫"; };
      Promise.all([
        fetch("/api/public/products?search=" + encodeURIComponent(q) + "&limit=24").then(function (r) { return r.json(); }).catch(function () { return { data: [] }; }),
        fetch("/api/public/posts").then(function (r) { return r.json(); }).catch(function () { return { data: [] }; })
      ]).then(function (arr) {
        var prods = (arr[0] && arr[0].data) || [];
        var postsRaw = arr[1] && arr[1].data ? arr[1].data : (Array.isArray(arr[1]) ? arr[1] : []);
        var ql = q.toLowerCase();
        var posts = postsRaw.filter(function (p) { return ((p.title || "") + " " + (p.excerpt || p.description || "")).toLowerCase().indexOf(ql) >= 0; }).slice(0, 12);
        var html = '<h2 class="font-display text-lg font-bold text-white">Kết quả cho “' + esc(q) + '”</h2>';
        if (!prods.length && !posts.length) {
          html += '<p class="mt-3 text-slate-500">Không có kết quả nào cho “' + esc(q) + '”.</p>';
          box.innerHTML = html; return;
        }
        if (prods.length) {
          html += '<h3 class="mt-4 text-sm font-semibold uppercase tracking-wide text-slate-400">Sản phẩm (' + prods.length + ')</h3>';
          html += '<div class="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">';
          prods.forEach(function (p) {
            var img = typeof p.image === "string" ? p.image : (p.image && p.image.url ? p.image.url.replace(/^https?:\/\/113hax\.com/, "") : "");
            html += '<a href="/products/' + encodeURIComponent(p.slug || p.id) + '/" class="block rounded-xl border border-slate-200 bg-white p-3 transition hover:border-brand hover:shadow-md">' +
              (img ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '" loading="lazy" class="mb-3 aspect-video w-full rounded-lg object-cover"/>' : "") +
              '<p class="font-semibold text-slate-900">' + esc(p.name) + '</p>' +
              '<p class="mt-1 text-sm font-bold text-brand">' + fmt(p.finalPrice != null ? p.finalPrice : p.price) + '</p></a>';
          });
          html += '</div>';
        }
        if (posts.length) {
          html += '<h3 class="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-400">Bài viết (' + posts.length + ')</h3><ul class="mt-3 space-y-2">';
          posts.forEach(function (p) {
            var href = p.slug ? ("/blog/" + encodeURIComponent(p.slug) + "/") : "/blog/";
            html += '<li><a href="' + href + '" class="font-medium text-brand hover:underline">' + esc(p.title || p.name || "Bài viết") + '</a></li>';
          });
          html += '</ul>';
        }
        box.innerHTML = html;
      });
    } catch (e) {}
  }
  function scheduleSearchEnhance() {
    enhanceSearchPage();
    setTimeout(enhanceSearchPage, 700);
    setTimeout(enhanceSearchPage, 1600);
  }
  if (document.readyState === "complete") scheduleSearchEnhance();
  else window.addEventListener("load", scheduleSearchEnhance);

  // service worker for /_next/image optimizer URLs generated at runtime
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    try { navigator.serviceWorker.register("/sw.js").catch(function () {}); } catch (e) {}
  }

  window.__mock = {
    log: LOG, misses: MISS, seed: SEED,
    get db() { return DB; }, save: saveDB, reset: freshDB,
    admin: { email: "admin@onichan.site", password: "admin123" },
    member: { email: "user@onichan.site", password: "user12345" }
  };
  ensureSeedOrders();
})();
