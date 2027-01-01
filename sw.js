// オフラインでも最後に取得したデータを表示するための最小サービスワーカー（単価くらべノート 日本版 v1）
var CACHE = "tanka-kurabe-jp-v1";
var ASSETS = [
  "./", "./index.html", "./style.css", "./app.js", "./manifest.json", "./data/items.json",
  "./images/water.webp", "./images/cider.webp", "./images/tissue.webp", "./images/dishsoap.webp",
  "./images/laundry.webp", "./images/wrap.webp", "./images/ramen.webp", "./images/rice.webp", "./images/toilet.webp",
  "./icons/icon-192.png", "./icons/icon-512.png"
];

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(ASSETS); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then(function (hit) {
      return hit || fetch(event.request).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
        return res;
      }).catch(function () { return hit; });
    })
  );
});
