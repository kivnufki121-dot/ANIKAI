const cacheName = "anikai-8.0.0";
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) =>
        c.addAll([
          "./",
          "./index.html",
          "./app.css",
          "./app.js",
          "./icon.svg",
          "./manifest.webmanifest",
        ]),
      ),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    u.origin !== location.origin ||
    ![
      "",
      "index.html",
      "app.css",
      "app.js",
      "icon.svg",
      "manifest.webmanifest",
    ].includes(u.pathname.split("/").pop()) ||
    e.request.headers.has("Authorization")
  )
    return;
  e.respondWith(caches.match(e.request).then((x) => x || fetch(e.request)));
});
