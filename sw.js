const VERSION = 'dailyred-offline-v33';
const ROOT = new URL('./', self.location.href);
const CACHE = VERSION + ':' + ROOT.pathname;
const FILES = [
  "./",
  "icons/icon-sparkle-180.png",
  "icons/icon-sparkle-192.png",
  "icons/icon-sparkle-512.png",
  "index.html",
  "offline.js",
  "style.css",
  "app.js",
  "daily.js",
  "team-reference.js",
  "game-files.js",
  "game-link.js",
  "local-game.js",
  "team.js",
  "damage.js",
  "damage-panel.js",
  "emulator-performance.js",
  "touch-controls.js",
  "rom-config.js",
  "licenses.txt",
  "vendor/damage-calc.LICENSE.txt",
  "vendor/damage-calc.js",
  "vendor/mgba_libretro.js",
  "vendor/mgba_libretro.wasm",
  "vendor/nostalgist.LICENSE.txt",
  "vendor/nostalgist.js",
  "vendor/pixelify-sans.OFL.txt",
  "vendor/pixelify-sans.woff2",
  "manifest.webmanifest"
];
let progress = {type:'dailyred-update',done:0,total:FILES.length};
let downloadTask;
async function announce(){for(const client of await self.clients.matchAll({includeUncontrolled:true}))client.postMessage(progress);}
function download(){
 if(downloadTask)return downloadTask;
 downloadTask=(async()=>{try{const cache=await caches.open(CACHE);progress={type:'dailyred-update',done:0,total:FILES.length};await announce();for(const path of FILES){const url=new URL(path,ROOT);const response=await fetch(new Request(url,{cache:'reload'}));if(!response.ok)throw Error('Download failed');await cache.put(url,response);progress.done++;await announce();}await self.skipWaiting();}catch(error){await caches.delete(CACHE);downloadTask=null;progress.error=true;await announce();throw error;}})();return downloadTask;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 // Older clients have no update button: bootstrap this feature automatically.
 const keys=await caches.keys();const previous=keys.some(key=>key.startsWith('dailyred-offline-')&&key.endsWith(':'+ROOT.pathname)&&key!==CACHE);
 const oldClient=keys.some(key=>key.startsWith('dailyred-offline-v16:')&&key.endsWith(':'+ROOT.pathname));
 if(!previous||oldClient)await download();
})()));
self.addEventListener('message',event=>{if(event.data?.type==='download-update')event.waitUntil(download().catch(()=>{}));if(event.data?.type==='query-update')event.source?.postMessage(progress);});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // A waiting worker can activate when the last old window closes.
    if (!(await (await caches.open(CACHE)).match(ROOT.href))) await download();
    for (const key of await caches.keys()) {
      if ((key.startsWith('dailyred-offline-') || key.startsWith('dr-launcher-')) && key.endsWith(':'+ROOT.pathname) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Practice query strings use the same cached app shell; the page still sees its original URL.
    if (event.request.mode === 'navigate') return (await cache.match(ROOT.href)) || fetch(event.request);
    return (await cache.match(event.request, {ignoreSearch:true})) || fetch(event.request);
  })());
});
