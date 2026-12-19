/* ONICHAN.SITE static mirror — service worker
 * 1) Decode runtime `/_next/image?url=...&w=..&q=..` URLs to the local file.
 * 2) Runtime cache: hashed build chunks + uploads cache-first, /skin/ stale-while-revalidate.
 */
var VERSION = "oni-v6";
var STATIC_CACHE = VERSION + "-static";
var RUNTIME_CACHE = VERSION + "-runtime";

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf("oni-") !== 0 || (k !== STATIC_CACHE && k !== RUNTIME_CACHE); }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function localTarget(rawUrl) {
  var target = rawUrl;
  try { target = decodeURIComponent(rawUrl); } catch (e) {}
  if (target.indexOf("https://onichan.site/") === 0) target = target.slice("https://onichan.site".length);
  else if (target.indexOf("https://www.onichan.site/") === 0) target = target.slice("https://www.onichan.site".length);
  if (target.indexOf("/") !== 0) return null;
  return target;
}

function cacheFirst(req, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
        return res;
      });
    });
  });
}

function staleWhileRevalidate(req, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var u;
  try { u = new URL(req.url); } catch (e) { return; }
  if (u.origin !== self.location.origin) return;

  if (u.pathname === "/_next/image" || u.pathname === "/admin/_next/image") {
    var raw = u.searchParams.get("url");
    if (!raw) return;
    var target = localTarget(raw);
    if (!target) return;
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(function (cache) {
        var key = new Request(target, { method: "GET", credentials: "same-origin" });
        return cache.match(key).then(function (hit) {
          if (hit) return hit;
          return fetch(new Request(target, { method: "GET", credentials: "same-origin" })).then(function (res) {
            if (res && res.ok) cache.put(key, res.clone());
            return res || new Response("", { status: 404 });
          }).catch(function () { return new Response("", { status: 404 }); });
        });
      })
    );
    return;
  }

  if (u.pathname.indexOf("/_next/static/") === 0 || u.pathname.indexOf("/uploads/") === 0 || u.pathname.indexOf("/113hax/") === 0) {
    event.respondWith(cacheFirst(req, STATIC_CACHE));
    return;
  }
  if (u.pathname.indexOf("/skin/") === 0) {
    event.respondWith(staleWhileRevalidate(req, RUNTIME_CACHE));
  }
});
