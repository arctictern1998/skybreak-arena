const C='skybreak-v100-alpha2-launcher';
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('skybreak-v')&&k!==C)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.origin!==self.location.origin)return;
 if(r.mode==='navigate'){
  e.respondWith((async()=>{
   try{return await fetch(r,{cache:'no-store'})}
   catch(_){return new Response('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SKYBREAK ARENA</title><body style="background:#101821;color:white;font:16px system-ui;padding:24px">ネットワークに接続してから <a style="color:#8bd6d6" href="/v1/">SKYBREAK ARENA</a> を再起動してください。</body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})}
  })());
 }else if(u.pathname==='/manifest.webmanifest'||u.pathname==='/v1/engine.js'){
  e.respondWith(fetch(r,{cache:'no-store'}));
 }
});
