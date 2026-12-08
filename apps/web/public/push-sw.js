/*
 * Telefon bildirimi (GAME_DESIGN › Teknik notlar › Telefon bildirimi). Uygulamanın service
 * worker'ına (vite-plugin-pwa) `importScripts` ile eklenir: sunucudan gelen bildirimi gösterir,
 * dokununca ilgili sayfayı açar. İçerik shared `PushPayload`: { title, body, path, tag }.
 */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "KAGZ Süper Lig";
  const path = typeof data.path === "string" && data.path.startsWith("/") ? data.path : "/inbox";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      lang: "tr",
      data: { path },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.path;
  const path = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.focus().then((c) => (c && "navigate" in c ? c.navigate(url) : undefined));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
