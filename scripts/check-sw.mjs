// check-sw.mjs — OFFLINE. The service worker (public/sw.js), run in a
// sandbox with a fake cache and no network.
//
// Hard rule: it never caches application code — every page load fetches
// fresh code with the CSP enforced. It caches the static offline screen
// only. This suite proves:
//   A. install caches exactly the offline screen and its two files;
//   B. offline, a page navigation gets the offline screen, and the screen's
//      stylesheet and icon come from the cache (they were cached but never
//      served, so the screen showed unstyled; bug audit 2026-10-27, BL36);
//   C. everything else — the app's scripts and styles, API calls, another
//      origin's files of the same name — passes straight to the network,
//      and nothing is ever written to the cache after install;
//   D. the offline screen's three files are the ones pinned to their cache
//      name (a change under a shipped name never reaches installed copies),
//      and its words put the coins on their blockchains and only the keys on
//      the device (audit 2026-12-16);
//   E. payment alerts, shown through the worker's registration, carry a
//      badge Android can draw: the mark in white on transparency, decoded
//      here with zlib, packaged in the extension too (audit 2026-12-16).
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const ORIGIN = 'https://wallet.example'
const listeners = {}
const stored = new Map()
let writesAfterInstall = 0
const deleted = []
const addedStale = []
const currentCache = /const OFFLINE_CACHE = '([^']+)'/.exec(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'))?.[1]
let installing = true
const cache = {
  // install hands it Requests made with cache: 'reload' (past the HTTP cache); keyed by path
  addAll: async (reqs) => {
    for (const r of reqs) {
      if (typeof r === 'string' || r.cache !== 'reload') addedStale.push(typeof r === 'string' ? r : r.url)
      const p = typeof r === 'string' ? r : new URL(r.url, ORIGIN).pathname
      stored.set(p, new Response(`cached ${p}`))
    }
  },
  put: async (req, res) => {
    if (!installing) writesAfterInstall++
    stored.set(typeof req === 'string' ? req : new URL(req.url).pathname, res)
  },
}
let online = false
const sandbox = {
  self: {
    addEventListener: (type, fn) => (listeners[type] = fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} },
    location: new URL(`${ORIGIN}/sw.js`),
  },
  caches: {
    open: async () => cache,
    // an older offline cache left by an earlier version of the worker, and this one's
    keys: async () => ['kailah-offline-v1', currentCache],
    delete: async (k) => {
      deleted.push(k)
      return true
    },
    match: async (key) => stored.get(typeof key === 'string' ? key : new URL(key.url).pathname),
  },
  fetch: async (req) => {
    if (!online) throw new TypeError('Failed to fetch')
    return new Response(`network ${req.url}`)
  },
  Response,
  // a worker resolves a relative path against its own location; this keeps the mode install asked for
  Request: class {
    constructor(url, init = {}) {
      this.url = new URL(url, ORIGIN).href
      this.cache = init.cache ?? 'default'
    }
  },
  URL,
  Set,
  Promise,
}
vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), sandbox)

console.log('--- A. install ---')
{
  let done
  listeners.install({ waitUntil: (p) => (done = p) })
  await done
  installing = false
  check('A1 install caches exactly the offline screen and its two files', [...stored.keys()].sort().join() === '/icon.svg,/offline.css,/offline.html', [...stored.keys()].join())
}

const dispatch = (path, mode, origin = ORIGIN) => {
  let answer = null
  listeners.fetch({ request: { url: `${origin}${path}`, mode }, respondWith: (p) => (answer = p) })
  return answer
}
const text = async (p) => (p === null ? null : (await p).text())

console.log('--- B. offline: the offline screen, whole ---')
{
  check('B1 a page navigation gets the offline screen', (await text(dispatch('/', 'navigate'))) === 'cached /offline.html')
  check('B2 ...its stylesheet comes from the cache (BL36)', (await text(dispatch('/offline.css', 'no-cors'))) === 'cached /offline.css')
  check('B3 ...and so does its icon', (await text(dispatch('/icon.svg', 'no-cors'))) === 'cached /icon.svg')
}

console.log('--- C. nothing else is cached or served from the cache ---')
{
  check('C1 the app\'s scripts and styles pass straight to the network (never answered by the worker)',
    dispatch('/assets/App-abc123.js', 'cors') === null && dispatch('/assets/index-def456.css', 'no-cors') === null && dispatch('/index.html', 'same-origin') === null)
  check('C2 API calls pass straight through', dispatch('/api/anything', 'cors') === null)
  check('C3 another origin\'s file of the same name is not answered from the cache', dispatch('/offline.css', 'no-cors', 'https://evil.example') === null)
  online = true
  check('C4 online, the offline files come from the network (the cache is only a fallback)', (await text(dispatch('/offline.css', 'no-cors'))) === `network ${ORIGIN}/offline.css`)
  check('C5 nothing is written to the cache after install (no runtime caching)', writesAfterInstall === 0)
  const src = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
  check('C6 the worker\'s source writes the cache only through install\'s addAll', !/\.put\(/.test(src) && (src.match(/addAll\(/g) ?? []).length === 1)
  // A changed offline screen reaches installed copies only under a new cache name: the old cache is
  // never refreshed in place (install's addAll runs once), so activate must drop it (2026-12-16: the
  // tertiary text color moved in offline.css with the cache going from v1 to v2).
  let activated = null
  listeners.activate?.({ waitUntil: (p) => (activated = p) })
  await activated
  check('C8 install fetches the offline files past the browser\'s HTTP cache (cache: \'reload\'), so a new cache name gets them as they are now, never a copy the HTTP cache kept (final review 2026-12-16)',
    addedStale.length === 0 && /new Request\(path, \{ cache: 'reload' \}\)/.test(src), addedStale.join(', '))
  check('C7 on activate the worker deletes every other offline cache (an earlier version\'s) and keeps its own, so a changed offline screen reaches installed copies with a new cache name',
    currentCache !== undefined && currentCache !== 'kailah-offline-v1' && deleted.join() === 'kailah-offline-v1', `current ${currentCache}, deleted ${deleted.join() || 'nothing'}`)
}

console.log('--- D. the offline screen\'s files and words (audit 2026-12-16) ---')
{
  // Installed copies cache the three files once, at install, under OFFLINE_CACHE, so a file
  // changed under a cache name that has gone out in a release never reaches them. Each name is
  // pinned here to the files' digest. A change to any of them fails D1 until it is pinned:
  // under a NEW name once the current one has shipped, or, while the current name is still
  // unreleased, under that name. kailah-offline-v2 came in on main on 2026-12-16 (the text
  // color) and first shipped in 2.9.0 (2.8.2 carries v1); its words changed the same day
  // (r2surfaces-4), before that release, without a second name. 2.9.0 carries it, so a
  // change to the three files now needs v3 and a new entry here.
  const SHIPPED = {
    'kailah-offline-v2': '52d5147315fa6e5cf90dec9dc8f9b0d3d28dfc6e98aeff19363fde9b8a2592ad',
  }
  const { createHash } = await import('node:crypto')
  const digest = createHash('sha256')
  for (const f of ['offline.html', 'offline.css', 'icon.svg']) {
    digest.update(readFileSync(new URL(`../public/${f}`, import.meta.url)))
    digest.update('\0')
  }
  const now = digest.digest('hex')
  check(`D1 the offline screen's three files are the ones pinned to their cache name, ${currentCache} (a change under a shipped name never reaches installed copies)`,
    SHIPPED[currentCache] === now, `files ${now}, pinned ${SHIPPED[currentCache] ?? 'nothing'}`)
  // "Your keys and money are safe: they live encrypted on this device" put the money on the
  // device: a user who lost the phone could take the coins to be gone with it (r2surfaces-4).
  const words = readFileSync(new URL('../public/offline.html', import.meta.url), 'utf8')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const deviceClauses = words.split(/[.;:,!?]|\band\b|\bbut\b/).filter((c) => /this device/i.test(c))
  check('D2 the offline screen says the coins are on their blockchains, and only the keys are said to be on this device',
    /Your coins are on their blockchains/.test(words) && deviceClauses.length > 0 &&
      deviceClauses.every((c) => /\bkeys\b/i.test(c) && !/\b(money|coins?|funds|balance)\b/i.test(c)) && !/\bmoney\b[^.]*\bthis device\b/i.test(words),
    deviceClauses.join(' | '))
}

console.log('--- E. the payment alert\'s badge (audit 2026-12-16) ---')
{
  // Payment alerts go through the worker's registration (src/lib/notify.ts). Android draws a
  // notification's badge from its alpha channel alone, and the badge was the app icon, an opaque
  // rounded square: the status bar showed a plain white square on a money alert (r2surfaces-5).
  const { inflateSync } = await import('node:zlib')
  /** An 8-bit, non-interlaced RGBA or gray+alpha PNG, decoded: its pixels and channel count. */
  function decodePng(buf) {
    if (!buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('not a PNG')
    let at = 8
    let head = null
    const idat = []
    while (at + 8 <= buf.length) {
      const len = buf.readUInt32BE(at)
      const type = buf.toString('ascii', at + 4, at + 8)
      const data = buf.subarray(at + 8, at + 8 + len)
      if (type === 'IHDR') head = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] }
      else if (type === 'IDAT') idat.push(data)
      else if (type === 'IEND') break
      at += 12 + len
    }
    const channels = head === null ? undefined : { 6: 4, 4: 2 }[head.color]
    if (head === null || head.depth !== 8 || channels === undefined || head.interlace !== 0) throw new Error('not an 8-bit image with alpha')
    const raw = inflateSync(Buffer.concat(idat))
    const stride = head.width * channels
    const px = Buffer.alloc(stride * head.height)
    for (let y = 0; y < head.height; y++) {
      const filter = raw[y * (stride + 1)]
      for (let x = 0; x < stride; x++) {
        const cur = raw[y * (stride + 1) + 1 + x]
        const a = x >= channels ? px[y * stride + x - channels] : 0
        const b = y > 0 ? px[(y - 1) * stride + x] : 0
        const c = x >= channels && y > 0 ? px[(y - 1) * stride + x - channels] : 0
        const p = a + b - c
        const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c
        px[y * stride + x] = (cur + [0, a, b, (a + b) >> 1, paeth][filter]) & 0xff
      }
    }
    return { ...head, channels, px }
  }
  /** Share of pixels fully opaque and at all visible, and whether every visible one is white. */
  function alphaOf(img) {
    let opaque = 0
    let visible = 0
    let white = true
    for (let i = 0; i < img.px.length; i += img.channels) {
      const alpha = img.px[i + img.channels - 1]
      if (alpha === 255) opaque++
      if (alpha > 0) {
        visible++
        for (let k = 0; k < img.channels - 1; k++) if (img.px[i + k] < 250) white = false
      }
    }
    const n = img.width * img.height
    return { opaque: opaque / n, visible: visible / n, white }
  }
  const publicFile = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url))
  const icon = alphaOf(decodePng(publicFile('icon-192.png')))
  const badgeImg = decodePng(publicFile('badge-96.png'))
  const badge = alphaOf(badgeImg)
  const pct = (x) => `${(x * 100).toFixed(1)}%`
  check(`E1 the badge, public/badge-96.png, is the mark in white on transparency: ${badgeImg.width}x${badgeImg.height}, ${pct(badge.opaque)} of it opaque (under 40%) and something drawn (the app icon, read the same way, is ${pct(icon.opaque)} opaque)`,
    badgeImg.width === 96 && badgeImg.height === 96 && badge.opaque < 0.4 && badge.visible > 0.1 && badge.white && icon.opaque > 0.9,
    `badge ${pct(badge.opaque)} opaque, ${pct(badge.visible)} visible, white ${badge.white}`)
  const notify = readFileSync(new URL('../src/lib/notify.ts', import.meta.url), 'utf8')
  const plugin = readFileSync(new URL('../extension/plugin.ts', import.meta.url), 'utf8')
  const fromPublic = plugin.slice(plugin.indexOf('const FROM_PUBLIC = ['), plugin.indexOf(']', plugin.indexOf('const FROM_PUBLIC = [')))
  check('E2 payment alerts name that badge (the app icon stays their icon), and the extension, which shows them through the same code, packages it',
    /badge: '\/badge-96\.png'/.test(notify) && !/badge: '\/icon-192\.png'/.test(notify) && /icon: '\/icon-192\.png'/.test(notify) && fromPublic.includes("'badge-96.png'"))
}

console.log(failures === 0 ? '\nAll service worker checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
