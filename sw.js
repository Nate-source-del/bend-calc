// Bend Calculator service worker. Precaches the whole app so it runs with no signal.
// The cache name carries a hash of the files (build-pwa.mjs fills it in): change a file, ship, and the phone picks up the new copy.
"use strict";
var VERSION = "121f408935";
var CACHE_PREFIX = "bend-calc-";
var CACHE = CACHE_PREFIX + VERSION;
var FILES = [
  "./",
  "index.html",
  "styles.css",
  "bend.js",
  "app.js",
  "joblog.js",
  "joblog-ui.js",
  "register-sw.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // cache: "reload" skips the browser's HTTP cache so we never store a stale copy
      return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      if (req.mode === "navigate") return caches.match("index.html");
      return fetch(req).catch(function () { return Response.error(); });
    })
  );
});
