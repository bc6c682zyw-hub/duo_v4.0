/* Offline shell plus all local vocabulary images. No image search or third-party runtime requests. */
const VERSION = 'duo-v4-2026-12-03-1';
const SHELL_CACHE = VERSION + '-shell';
const CONTENT_CACHE = 'duo-v4-content-v1';
const RUNTIME_CACHE = 'duo-v4-runtime-v1';
const READY_KEY = './__duo_v4_offline_ready__';
const SHELL_FILES = [
  './',
  './index.html',
  './locales.js',
  './content-loader.js',
  './app.js',
  './styles.css',
  './v4-overrides.css',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-512.png',
  './content/manifest.json',
  './content/SOURCES_AND_REUSE.md'
];
let contentJob = null;
let status = {busy:false,complete:false,done:0,total:0};

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const scope = self.registration.scope;
    for (const file of SHELL_FILES) {
      try {
        const response = await fetch(new URL(file,scope),{cache:'reload'});
        if (response.ok) await cache.put(new URL(file,scope),response);
      } catch (_) {}
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('duo-v4-') &&
      name !== SHELL_CACHE && name !== CONTENT_CACHE && name !== RUNTIME_CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
    await refreshStatus();
  })());
});

function notifyAll(message) {
  return self.clients.matchAll({includeUncontrolled:true,type:'window'}).then(list =>
    Promise.all(list.map(client => client.postMessage(message))));
}
async function fetchAndCache(url, cacheName, options) {
  const cache = await caches.open(cacheName);
  const response = await fetch(url,options || {});
  if (response.ok && response.type !== 'opaque') await cache.put(url,response.clone());
  return response;
}
async function contentList() {
  const scope = self.registration.scope;
  const manifestUrl = new URL('./content/manifest.json',scope);
  let response = await fetch(manifestUrl,{cache:'no-store'});
  if (!response.ok) {
    const old = await caches.match(manifestUrl);
    if (old) response = old;
    else throw new Error('The content manifest could not be fetched.');
  } else {
    const shell = await caches.open(SHELL_CACHE);
    await shell.put(manifestUrl,response.clone());
  }
  const manifest = await response.json();
  if (!Array.isArray(manifest.packs)) throw new Error('The content manifest has no packs.');
  const cache = await caches.open(CONTENT_CACHE);
  const packRows = [];
  for (const packInfo of manifest.packs) {
    const packUrl = new URL(packInfo.file,manifestUrl);
    const packResponse = await fetch(packUrl);
    if (!packResponse.ok) throw new Error('A vocabulary pack could not be loaded: ' + packInfo.file);
    await cache.put(packUrl,packResponse.clone());
    const pack = await packResponse.json();
    for (const row of pack.entries || []) {
      if (!row.image || String(row.image).startsWith('/') || String(row.image).includes('..')) {
        throw new Error('Invalid local image path in card ' + String(row.id || '?'));
      }
      packRows.push(new URL(row.image,manifestUrl));
    }
  }
  return {manifest,images:Array.from(new Map(packRows.map(url => [url.href,url])).values())};
}
async function refreshStatus() {
  const cache = await caches.open(CONTENT_CACHE);
  const ready = await cache.match(new URL(READY_KEY,self.registration.scope));
  const keys = await cache.keys();
  const imageCount = keys.filter(request => /\.(webp|png|jpe?g|avif)$/i.test(new URL(request.url).pathname)).length;
  status.complete = !!ready;
  status.done = imageCount;
  if (ready) {
    try { const details = await ready.json(); status.total = Number(details.images) || imageCount; }
    catch (_) { status.total = imageCount; }
  }
}
async function sendStatus(client) {
  await refreshStatus();
  const message = {type:'CACHE_STATUS',busy:status.busy,complete:status.complete,done:status.done,total:status.total};
  if (client) client.postMessage(message);
  else await notifyAll(message);
}
async function cacheImages() {
  if (contentJob) return contentJob;
  contentJob = (async () => {
    status.busy = true; status.complete = false; status.done = 0;
    try {
      const {manifest,images} = await contentList();
      const cache = await caches.open(CONTENT_CACHE);
      const packCount = (manifest.packs || []).length;
      const total = images.length;
      status.total = Number(manifest.images && manifest.images.count) || total;
      const packJobs = [];
      for (const packInfo of manifest.packs) packJobs.push(new URL(packInfo.file,new URL('./content/manifest.json',self.registration.scope)));
      for (const packUrl of packJobs) {
        if (!(await cache.match(packUrl))) {
          const response = await fetch(packUrl);
          if (!response.ok) throw new Error('A vocabulary JSON file could not be saved.');
          await cache.put(packUrl,response.clone());
        }
      }
      const failed = [];
      let nextIndex = 0, completed = 0;
      const worker = async () => {
        while (nextIndex < images.length) {
          const url = images[nextIndex++];
          try {
            if (!(await cache.match(url))) {
              const response = await fetch(url,{cache:'reload'});
              if (!response.ok) throw new Error('HTTP ' + response.status);
              await cache.put(url,response.clone());
            }
          } catch (error) { failed.push({url:url.href,error:String(error)}); }
          completed++; status.done = completed;
          if (completed === 1 || completed % 12 === 0 || completed === images.length) {
            await notifyAll({type:'CACHE_PROGRESS',done:completed,total:status.total});
          }
        }
      };
      await Promise.all(Array.from({length:8},worker));
      status.done = completed;
      if (failed.length) {
        status.complete = false;
        status.busy = false;
        await notifyAll({type:'CACHE_FAILED',done:completed,total:status.total,failed:failed.length,first:failed.slice(0,3).map(x=>x.url)});
        return;
      }
      await cache.put(new URL(READY_KEY,self.registration.scope),new Response(JSON.stringify({
        version:VERSION,images:completed,packs:packCount,createdAt:new Date().toISOString()
      }),{headers:{'Content-Type':'application/json'}}));
      status.complete = true; status.busy = false;
      await notifyAll({type:'CACHE_COMPLETE',done:completed,total:status.total});
    } catch (error) {
      status.busy = false; status.complete = false;
      await notifyAll({type:'CACHE_FAILED',done:status.done,total:status.total,error:String(error)});
    }
  })().finally(() => { contentJob = null; });
  return contentJob;
}

self.addEventListener('message', event => {
  const message = event.data || {};
  if (message.type === 'CACHE_CONTENT') event.waitUntil(cacheImages());
  if (message.type === 'CACHE_STATUS') event.waitUntil(sendStatus(event.source));
});

async function networkFirst(request, fallbackUrl) {
  const runtime = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type !== 'opaque') await runtime.put(request,response.clone());
    return response;
  } catch (_) {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (fallbackUrl) return (await caches.match(fallbackUrl)) || (await caches.match('./index.html'));
    throw _;
  }
}
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type !== 'opaque') {
    const cache = await caches.open(CONTENT_CACHE);
    await cache.put(request,response.clone());
  }
  return response;
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const url = new URL(request.url);
  const isImage = url.pathname.startsWith(new URL('./content/images/',self.registration.scope).pathname);
  const isManifest = url.pathname.endsWith('/content/manifest.json');
  const isPack = url.pathname.includes('/content/data/') && url.pathname.endsWith('.json');
  if (isImage) event.respondWith(cacheFirst(request));
  else if (request.mode === 'navigate') event.respondWith(networkFirst(request,new URL('./index.html',self.registration.scope)));
  else if (isManifest || isPack || request.destination === 'script' || request.destination === 'style') event.respondWith(networkFirst(request));
  else event.respondWith(networkFirst(request));
});
