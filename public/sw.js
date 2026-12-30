// Service worker: deixa o app instalável e abre mesmo com internet fraca.
// Arquivos do próprio app: busca na rede primeiro e guarda cópia; sem rede, usa a cópia.
const CACHE = "financeiro-v110";
const BASE = ["./", "index.html", "supabase.js", "supabase-config.js", "leitor.js", "saipos.js", "ifood.js", "ficha.js", "contador.js", "zip.js", "permissoes.js", "scan.js", "manifest.webmanifest", "icons/matuta-icon-192.png", "icons/matuta-icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const proprio = u.origin === location.origin;
  const biblioteca = u.hostname === "cdnjs.cloudflare.com" || u.hostname === "cdn.jsdelivr.net" || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  if (proprio && u.pathname.endsWith("/versao.json")) return; // versão sempre direto da rede
  if (!proprio && !biblioteca) return; // Supabase (dados, login, arquivos) vai direto para a rede
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});

// avisos no celular (push)
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "Financeiro", { body: d.corpo || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "icons/matuta-icon-192.png", badge: "icons/matuta-icon-192.png", data: { url: d.url || "./" } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const alvo = new URL(e.notification.data && e.notification.data.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope)) { w.focus(); return w.navigate ? w.navigate(alvo) : null; }
    return self.clients.openWindow(alvo);
  }));
});
