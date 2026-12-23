// Staff screens only (registered for /station/). Nothing is cached: orders and bills
// must always be live. Without internet the app shows a clear message instead of a browser error.
const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>No internet</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#161614;color:#ecebe5;font:16px/1.5 Roboto,system-ui,sans-serif;text-align:center}main{max-width:22rem;padding:1.5rem}h1{font-size:1.5rem;margin:0 0 .5rem}p{color:#b3b2a9;margin:0 0 1.5rem}button{font:inherit;font-weight:600;border:0;border-radius:.75rem;padding:.8rem 1.6rem;background:#e8774a;color:#1a1a18;cursor:pointer}</style></head>
<body><main><h1>No internet connection</h1><p>Dinezoq needs the internet to take orders and payments. Check the Wi-Fi or switch to a mobile hotspot. This page reopens by itself.</p><button onclick="location.reload()">Try again</button></main>
<script>function check(){fetch("/api/health",{cache:"no-store"}).then(function(){location.reload()},function(){})}addEventListener("online",check);setInterval(check,4000)</script></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(() => new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })),
  );
});
