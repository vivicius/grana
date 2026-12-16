// Service worker do Grana.
// 1) Deixa o app abrir sem internet (guarda o "esqueleto": HTML, JS, CSS, fontes, ícones).
//    Os dados não passam por aqui: o Firestore tem o próprio cache offline.
// 2) Mostra as notificações que o robô manda pelo Firebase Cloud Messaging.
const CACHE = "grana-v2";
const SHELL = ["./", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/badge-96.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // Firebase, Binance etc. vão direto

  // Página: tenta a rede (versão nova), cai no cache se estiver offline.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("./", copy)); return res; })
        .catch(() => caches.match("./")),
    );
    return;
  }

  // Arquivos com hash no nome (assets/…) nunca mudam: cache primeiro.
  if (url.pathname.includes("/assets/")) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // O resto (ícones, manifesto): usa o cache e atualiza por trás.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    }),
  );
});

// ---------- notificações ----------
self.addEventListener("push", (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { data: { body: e.data && e.data.text() } }; }
  const d = { ...(msg.notification || {}), ...(msg.data || {}) };
  const title = d.title || "Grana";
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "./icons/icon-192.png",
    badge: "./icons/badge-96.png",
    tag: d.tag || undefined, // mesma tag = substitui a anterior em vez de empilhar
    renotify: Boolean(d.tag),
    silent: d.silent === "1" || d.silent === true, // aviso de lançamento e limite do dia: sem som
    data: { url: d.url || "./#/inicio" },
    lang: "pt-BR",
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "./#/inicio", self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && "focus" in c) return c.navigate(target).then((w) => (w || c).focus());
      }
      return self.clients.openWindow(target);
    }),
  );
});
