// Kailah Wallet service worker.
//
// Security stance: the wallet application itself is NEVER cached — every
// page load fetches fresh code over the network with the site's
// Content-Security-Policy enforced, so a stale or tampered cached copy can
// never run. The only cached files are the static offline screen below.
//
// Responsibilities:
//   1. PWA installability + native notifications (registration.showNotification)
//   2. A friendly offline screen when a navigation fails with no network

const OFFLINE_CACHE = 'kailah-offline-v2'
const OFFLINE_ASSETS = ['/offline.html', '/offline.css', '/icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      // fetched past the browser's HTTP cache: a new cache name must get the
      // files as they are now, never a copy the HTTP cache kept from before
      .then((cache) => cache.addAll(OFFLINE_ASSETS.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The offline screen's own two files, by exact same-origin path: served from
// the cache only when the network fails. They were cached but never served,
// so the offline screen showed without its styles and icon (bug audit
// 2026-10-27, BL36). No application code is ever among them.
const OFFLINE_SUBRESOURCES = new Set(['/offline.css', '/icon.svg'])

self.addEventListener('fetch', (event) => {
  const { request } = event
  // Only page navigations get the offline fallback, and the offline screen's
  // two files their cached copy. Everything else — scripts, styles, API
  // calls — passes straight through to the network untouched (no caching,
  // no rewriting).
  if (request.mode !== 'navigate') {
    const url = new URL(request.url)
    if (url.origin === self.location.origin && OFFLINE_SUBRESOURCES.has(url.pathname)) {
      event.respondWith(
        fetch(request).catch(async () => (await caches.match(url.pathname)) ?? Response.error()),
      )
    }
    return
  }
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match('/offline.html')
      return cached ?? Response.error()
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      if (windows.length > 0) return windows[0].focus()
      return self.clients.openWindow('/')
    }),
  )
})
