// Only the launcher is published. Private files come from this device's cache.
const ROOT = new URL('./',self.location.href);
const SHELL = 'dr-launcher-3:' + ROOT.pathname;
const POINTER = new URL('active-install',ROOT).href;
const STORAGE = 'dr-install:' + ROOT.pathname;
const FILES = ['index.html','manifest.webmanifest','icon-192.png','icon-512.png','setup.css','setup.js','handoff.js','offline.js','transfer.js','release.json'];
self.addEventListener('install', e=>e.waitUntil((async()=>{
  const shell = await caches.open(SHELL);
  await shell.addAll(FILES.map(path=>new Request(new URL(path,ROOT),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e=>e.waitUntil((async()=>{
  await self.clients.claim();
  for(const name of await caches.keys()){
    if(name.startsWith('dr-launcher-') && name.endsWith(':'+ROOT.pathname) && name!==SHELL) await caches.delete(name);
  }
})()));
self.addEventListener('fetch', e=>{
  const url = new URL(e.request.url);
  if(e.request.method!=='GET'||!url.href.startsWith(ROOT.href)) return;
  e.respondWith(serve(url,e.request));
});
async function serve(url,request){
  const path = url.pathname.slice(ROOT.pathname.length) || 'index.html';
  if(path==='__phone_handoff__/') return new Response('<!doctype html><title>Daily Red</title>',{
    headers:{'Content-Type':'text/html','Cache-Control':'no-store',"Content-Security-Policy":"default-src 'none'"}
  });
  const shell = await caches.open(SHELL);
  const local = name=>shell.match(new URL(name,ROOT).href);
  if(path==='index.html' && url.searchParams.has('setup')) return await local('index.html') || fetch(request);
  if(path!=='index.html' && FILES.includes(path)) return await local(path) || fetch(request);
  const pointer = await (await caches.open(STORAGE)).match(POINTER);
  if(pointer){
    const active = await pointer.text();
    const response = await (await caches.open(active)).match(new URL(path,ROOT).href);
    if(response) return response;
  }
  if(path==='index.html') return await local(path) || fetch(request);
  return new Response('Missing local file',{status:404});
}
