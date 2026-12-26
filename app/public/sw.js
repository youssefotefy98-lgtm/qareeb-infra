// Service worker: shows push notifications and opens the right screen.
const NAME = "رفيق هوم كير"; // written by scripts/brand.py
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: NAME, body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(data.title || NAME, {
      body: data.body || "",
      icon: "/icons/nurse-any-192.png",
      badge: "/icons/nurse-any-192.png",
      dir: "rtl",
      lang: "ar",
      tag: data.tag || undefined,
      renotify: !!data.tag,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: data.url || "/nurse" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/nurse";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    }),
  );
});
