// Sensitive reads and signed requests always go directly to their original services.
// Even navigation responses are never written to Cache Storage or the HTTP cache by this worker.
const offlineDocument = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark"><title>Offline · Peridot Sentinel</title>
<style>html{color-scheme:light dark}body{margin:0;min-height:100svh;display:grid;place-items:center;font:1rem/1.5 system-ui;background:Canvas;color:CanvasText}main{max-width:28rem;padding:2rem}h1{font-size:clamp(2rem,7vw,3rem);letter-spacing:-.04em;line-height:1.1}a{display:inline-flex;align-items:center;min-height:44px;color:inherit;font-weight:600}</style></head>
<body><main><b>sentinel.</b><h1>You’re offline.</h1><p>Reconnect to view your portfolio or review a transaction. Any draft already saved in this browser stays on this device.</p><a href="">Try again</a></main></body></html>`;

self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin ||
    !/^\/(?:$|(?:portfolio|discover|trade|strategies|markets|studio|docs|activity|connect|sentinel|evidence|circuits|app)(?:\/|$))/.test(url.pathname)) return;
  event.respondWith(fetch(request, {cache:"no-store"}).catch(() => new Response(offlineDocument, {
    status:503,
    headers:{
      "Content-Type":"text/html; charset=utf-8",
      "Cache-Control":"no-store",
      "Referrer-Policy":"no-referrer",
      "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    },
  })));
});
