const cacheName = "anikai-8.1.1";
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
          "./playback.js",
          "./icon.svg",
          "./manifest.webmanifest",
        ]),
      ),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("anikai-") && k !== cacheName)
            .map((k) => caches.delete(k)),
        ),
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
      "playback.js",
      "icon.svg",
      "manifest.webmanifest",
    ].includes(u.pathname.split("/").pop()) ||
    e.request.headers.has("Authorization")
  )
    return;
  e.respondWith(caches.match(e.request).then((x) => x || fetch(e.request)));
});
