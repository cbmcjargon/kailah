// check-failover.mjs — OFFLINE (mock providers, a controllable clock, no network).
//
// The FailoverClient (src/lib/api.ts) must tell a rate limit from an outage.
// Under scan load mempool.space answers some lookups with 429 (CORS-less, so a
// browser sees only "Load failed") and lets others hang, and its backup
// rate-limits harder still; a testnet4 scan used to die with "Couldn't reach
// the network data service". This suite proves:
//   A. push-back from a burst-limited provider pauses it and the request is
//      retried on it after the backoff, for a visible 429 and for the
//      browser's bare network error alike;
//   B. with two providers that both refuse, the request still finishes, and a
//      healthy backup takes over during a pause without waiting;
//   C. a provider that never answered is down, as before: immediate failover,
//      no waiting, a 60 s cooldown, the plain-words message, which says it
//      can take up to an hour where a spent hour can be the reason (C7),
//      which a deadline passed, or a device offline, is not (C7d), whatever
//      the service asked after it answered (C7e); and never a web page a
//      service answered with (C7g); where not one service answered it names
//      the internet connection first, which looks the same from here (C7h,
//      review 2026-12-24);
//   D. timeouts get one retry (a second means the host is down); BlockCypher
//      (no burstLimited) and HTTP errors keep their old handling;
//   E. a concurrent scan burst rides out the limit, and no request is sent to
//      a provider while it is paused;
//   F. a provider that never stops refusing still fails the request, within
//      the attempt and wait limits, and never yields a made-up result;
//   H. a backup-only provider (Litecoin's BlockCypher) serves only while every
//      regular provider has failed or is cooling down: never raced at
//      startup, never remembered, never used for a mere rate limit;
//   I. the BlockCypher adapter serves Litecoin: fee estimates from the chain
//      root, BIP125 from input sequences (never on Dogecoin), no raw-hex
//      fetches for segwit, and one request gate shared by every chain;
//   J. after the 2026-10-27 audit: a visible 429 from any provider but
//      BlockCypher is push-back, and BlockCypher's budget isn't spent to
//      dodge the active provider's pause; the start-up probe keeps the
//      configured order; the client says when a backup answers (polls slow
//      down); nothing is remembered once the wallet locked or was erased;
//      BlockCypher serves up to 500 inputs/outputs and marks a bigger
//      transaction partial; its broadcast has a deadline.
//   K. practice Bitcoin has a second service that serves address lookups,
//      and background polls back off after a failed scan, never for longer
//      because the device's clock was put back (K4c), while a test network's
//      failed check reads as a calm note (review 2026-10-28);
//   L. a source of raw transactions alone (SoChain, 2.9.1) is asked for
//      nothing else, only behind the providers that failed the request or
//      are cooling down; never raced, remembered or sent a broadcast; its
//      429 final, and its answers never read as running on a backup.
//   M. practice Bitcoin's backup has an hourly allowance (blockstream.info,
//      400 an hour from one page load, of the 700 or so it gives an IP for
//      both Bitcoin networks), and real Bitcoin's has none: the wallet never
//      refuses a real read by its own count. Every request counts, a
//      history's further pages and concurrent ones included; past it a read
//      passes the backup over, sending it nothing, and says so in words of
//      its own. A broadcast and the double-pay guard's question still go, and
//      count. The count rolls with the hour, two clients over one provider
//      share it, and a clock that jumps ahead frees it at once; set back, it
//      frees what is dated ahead of it, and holds the rest by as much longer
//      (2026-12-22: one restore of the public test wallet's practice account
//      sent it 753 requests in 25 s).
//   N. a lookup nobody waits for any more (2.9.2) ends at its next question,
//      with what the question threw: asked before every request, after a
//      pause or a failure too, and, inside the providers, before each further
//      page and each funding transaction. It marks no provider down.
//   O. the device's clock put back while the wallet is open (2.9.3): from
//      then on no pause lasts longer than the longest there is (8 s), nor a
//      cooldown longer than its minute; an answer dated ahead by more than
//      half a minute doesn't make a dead service look alive; and no request
//      waits in BlockCypher's queue for longer than the gap (I12; check-bitcore
//      G2 and check-amounts B12c hold the other queues). A success never ends a
//      pause (O5). Put right by a second or two, it changes nothing (O4c), and
//      put forward, a lookup that runs out of time having asked nobody still
//      ends in plain words (O6).
import { readFileSync } from 'node:fs'
import { onVirtualClock } from './virtual-clock.mjs'
const { createFailoverClient } = await import('../src/lib/api.ts')

let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const rejects = async (fn) => {
  try {
    await fn()
    return null
  } catch (e) {
    return e
  }
}

// A clock the cooldowns can be fast-forwarded on; real setTimeout for pauses.
const realNow = Date.now
let skew = 0
Date.now = () => realNow() + skew
const advance = (ms) => (skew += ms)

// real: 1.5 s, 4 s, 8 s; 30 s in all (long here, so a busy machine ends no lookup early; F4 has its own)
const TUNING = { backoffMs: [20, 40, 80], maxWaitMs: 60_000 }
const STATS = { balance: { confirmed: 0n, unconfirmed: 0n }, txCount: 0 }

/**
 * A mock provider. `stats` is the outcome of each getAddressStats call in
 * order (the last repeats) or a function of the call number. Outcomes: 'ok';
 * 'rl' (a visible 429; 'rl-words', one with a reason of the limiter's own);
 * 'net' (TypeError, which is how a browser reports a
 * CORS-less 429 or a dead host); 'timeout' (AbortSignal.timeout's
 * DOMException); 'http' (the server answered with another error; 'late-words',
 * one whose own words say timeout, as a gateway's 504 does).
 */
function provider(name, log, { tip = 'ok', stats = ['ok'], burstLimited = true, backupOnly = false, budgetLimited = false, hourlyAllowance, logTip = false, push = 'ok', tipDelay = 0 } = {}) {
  let n = 0
  const act = async (outcome) => {
    log.push(`${name}:${outcome}`)
    log.times?.push({ name, outcome, at: realNow() })
    if (outcome === 'ok') return { ...STATS, from: name }
    if (outcome === 'rl') throw Object.assign(new Error(`${name}: rate limited (HTTP 429)`), { rateLimited: true })
    // Bitcore hands on the reason its limiter gives, which can read like a lost connection
    if (outcome === 'rl-words') throw Object.assign(new Error(`${name}: request timed out, too many requests`), { rateLimited: true })
    if (outcome === 'net') throw new TypeError('Load failed')
    if (outcome === 'timeout') throw new DOMException('signal timed out', 'TimeoutError')
    if (outcome === 'late-words') throw new Error(`${name}: HTTP 504: upstream request timeout`)
    throw new Error(`${name}: HTTP 503`)
  }
  return {
    providerName: name,
    ...(burstLimited ? { burstLimited: true } : {}),
    ...(backupOnly ? { backupOnly: true } : {}),
    ...(budgetLimited ? { budgetLimited: true } : {}),
    ...(hourlyAllowance !== undefined ? { hourlyAllowance } : {}),
    getTipHeight: () => {
      if (logTip) log.push(`${name}:tip`)
      if (tip !== 'ok') return Promise.reject(new TypeError('Load failed'))
      return tipDelay > 0 ? new Promise((r) => setTimeout(() => r(100), tipDelay)) : Promise.resolve(100)
    },
    getAddressStats: () => act(typeof stats === 'function' ? stats(n++) : stats[Math.min(n++, stats.length - 1)]),
    txSeen: async () => {
      log.push(`${name}:seen`)
      if (tip !== 'ok') throw new TypeError('Load failed')
      return true
    },
    broadcast: async () => {
      log.push(`${name}:push-${push}`)
      if (push === 'ok') return `txid-${name}`
      if (push === 'net') throw new TypeError('Load failed')
      throw new Error(`${name}: rejected (HTTP 400)`)
    },
  }
}
const client = (providers) => createFailoverClient(providers, undefined, TUNING)
const HALF_HOUR = 30 * 60_000
const first = (log, from) => log.slice(from)[0]?.split(':')[0]
// How long a call took, and the waits it asked for (the start-up probe's own
// deadlines, 3.5 s each, aside: nothing waits those out, as C2 checks).
// "Without waiting" goes by the second: held to 20 ms on a clock, a busy
// machine failed it with nothing wrong (review 2026-12-23).
const PROBE_DEADLINE_MS = 3_500
const timed = async (fn) => {
  const t0 = realNow()
  const waits = []
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = (run, ms, ...args) => {
    if (ms !== PROBE_DEADLINE_MS) waits.push(ms)
    return realSetTimeout(run, ms, ...args)
  }
  try {
    const out = await rejects(async () => (timed.value = await fn()))
    return { ms: realNow() - t0, waits, err: out, value: timed.value }
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
}
const longest = (waits) => Math.max(0, ...waits)
/** The deadline of each request `go` sends, in ms ('none' for one without); no answer comes. */
const deadlinesOf = async (go) => {
  const [realFetch, realTimeout] = [globalThis.fetch, AbortSignal.timeout]
  const msOf = new Map()
  const seen = []
  AbortSignal.timeout = (ms) => {
    const signal = realTimeout.call(AbortSignal, ms)
    msOf.set(signal, ms)
    return signal
  }
  globalThis.fetch = async (_, init) => {
    seen.push(msOf.get(init?.signal) ?? 'none')
    throw new TypeError('Failed to fetch')
  }
  try {
    await go()
  } catch {
    // what it gives is not the question
  } finally {
    AbortSignal.timeout = realTimeout
    globalThis.fetch = realFetch
  }
  return seen.join(' ')
}
// Each timing check gets its own client: trying a cooling provider as the
// last resort (and seeing it fail again) rightly restarts its cooldown.
async function firstTriedAfter(build, setup, waitMs) {
  const log = []
  const c = build(log)
  await setup(c)
  advance(waitMs)
  const m = log.length
  await rejects(() => c.getAddressStats('a'))
  return first(log, m)
}

console.log('--- A. push-back pauses the provider; the request is retried on it ---')
for (const [label, refusal] of [['a visible 429', 'rl'], ["the browser's bare network error", 'net']]) {
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', refusal, refusal, 'ok'] })])
  await c.getAddressStats('a')
  const { ms, err, value } = await timed(() => c.getAddressStats('a'))
  check(`A ${label}: the request succeeds on the same provider`, err === null && value?.from === 'P1', err?.message)
  check(`A ${label}: two paused retries, then success`, log.join(' ') === `P1:ok P1:${refusal} P1:${refusal} P1:ok`, log.join(' '))
  check(`A ${label}: it waited out both pauses (20 + 40 ms)`, ms >= 55, `${ms} ms`)
}
{
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', 'rl', 'rl', 'ok', 'rl', 'ok'] })])
  await c.getAddressStats('a')
  await c.getAddressStats('a')
  const { ms, waits } = await timed(() => c.getAddressStats('a'))
  check('A a success resets the backoff: the next push-back pauses for the first step again (20 ms, not 40 or 80)',
    ms >= 19 && longest(waits) <= 20 && log.length === 6, `waited ${waits.join(', ')} ms`)
}

{
  const at = await onVirtualClock(async (clock) => {
    const log = []
    const sentAt = []
    log.times = { push: () => sentAt.push(clock.elapsed()) }
    const c = createFailoverClient([provider('P1', log, { stats: ['ok', 'rl', 'rl', 'rl', 'rl', 'ok'] })])
    await c.getAddressStats('a')
    await c.getAddressStats('a').catch(() => null)
    return sentAt
  })
  check('A2 the app\'s own pauses for a rate limit: 1.5 s, 4 s, 8 s, and 8 s for each one after', at.join(' ') === '0 0 1500 5500 13500 21500', `sent at ${at.join(', ')} ms`)
}

console.log('--- B. two providers, both under pressure ---')
{
  const log = []
  // The live case: the backup refuses every time.
  const c = client([provider('P1', log, { stats: ['ok', 'rl', 'rl', 'ok'] }), provider('P2', log, { stats: ['rl'] })])
  await c.getAddressStats('a')
  const { err, value } = await timed(() => c.getAddressStats('a'))
  check('B1 the request still finishes, on the primary once its pause ends', err === null && value?.from === 'P1', err?.message ?? log.join(' '))
}
{
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', 'rl'] }), provider('P2', log)])
  await c.getAddressStats('a')
  const { waits, value } = await timed(() => c.getAddressStats('a'))
  check('B2 a healthy backup takes over during the pause, without waiting', value?.from === 'P2' && waits.length === 0, `${value?.from}, waited ${waits.length} times`)
}
{
  const both = await onVirtualClock(async (clock) => {
    const log = []
    const c = createFailoverClient([provider('P1', log, { stats: ['rl', 'ok'] }), provider('P2', log, { stats: ['ok', 'rl', 'ok'] })])
    await c.getAddressStats('a') // P1 refuses, and is paused for 1.5 s; P2 serves
    await new Promise((r) => setTimeout(r, 1_000))
    const [from, t0] = [log.length, clock.elapsed()]
    await c.getAddressStats('a') // P2 refuses too
    return `${log.slice(from).join(' ')} after ${clock.elapsed() - t0} ms`
  })
  check('B3 with both paused, the lookup goes on when the first of the two pauses ends', both === 'P2:rl P1:ok after 500 ms', both)
}

console.log('--- C. a provider that never answered: down, as before ---')
{
  const log = []
  const c = client([provider('P1', log, { tip: 'net', stats: ['net'] }), provider('P2', log, { tip: 'net', stats: ['http'] })])
  const { ms, waits, err } = await timed(() => c.getAddressStats('a'))
  check('C1 P1 tried once, no retry', log.join(' ') === 'P1:net P2:http', log.join(' '))
  check('C2 no waiting before failing over, nor for the start-up probe\'s deadline', waits.length === 0 && ms < PROBE_DEADLINE_MS - 500, `waited ${waits.length} times, ${ms} ms`)
  check('C3 the request fails, it does not return a guess', err !== null)
  const build = (l) => client([provider('P1', l, { tip: 'net', stats: ['net'] }), provider('P2', l, { tip: 'net', stats: ['http'] })])
  const setup = (cl) => rejects(() => cl.getAddressStats('a'))
  check('C4 30 s later P1 is still down (60 s cooldown): P2 first', (await firstTriedAfter(build, setup, 30_000)) === 'P2')
  check('C4b ...and 58 s later: the whole of its minute', (await firstTriedAfter(build, setup, 58_000)) === 'P2')
  check('C5 61 s later P1 is tried first again', (await firstTriedAfter(build, setup, 61_000)) === 'P1')
  const dead = client([provider('P1', [], { tip: 'net', stats: ['net'] })])
  const de = await rejects(() => dead.getAddressStats('a'))
  check('C6 all-network failure keeps the plain-words message', /Couldn't reach the network data service/.test(de?.message ?? ''), de?.message?.slice(0, 60))
}

{
  // What a card says when nothing answered, by which services were asked. A
  // browser can't read BlockCypher's 429 (no CORS headers): it looks like silence.
  const said = async (...providers) => (await rejects(() => client(providers).getAddressStats('a')))?.message ?? ''
  const silent = { tip: 'net', stats: ['net'] }
  const budget = { burstLimited: false, budgetLimited: true }
  const HOUR = "Couldn't reach the network data service — it may be busy or at its hourly limit. Your coins are safe; try again in a few minutes. It can take up to an hour."
  const MINUTES = "Couldn't reach the network data service — it may be busy or rate-limited. Your coins are safe; try again in a few minutes."
  // the same two where not one service answered: a device with no internet
  // behind its Wi-Fi sees just that, so the connection comes first
  const NOBODY = "Couldn't reach the network data service. Check your internet connection and try again. If the connection works, the service may be busy: try again in a few minutes. Your coins are safe."
  const NOBODY_HOUR = "Couldn't reach the network data service. Check your internet connection and try again. If the connection works, the service may be busy or at its hourly limit, which can take up to an hour to clear. Your coins are safe."
  const spent = [
    [await said(provider('BC', [], { ...silent, ...budget }), provider('P2', [], silent)), NOBODY_HOUR],
    [await said(provider('BC', [], { ...budget, stats: ['rl'] }), provider('P2', [], silent)), HOUR],
    [await said(provider('P1', [], silent), provider('BK', [], { ...silent, ...budget, backupOnly: true })), NOBODY_HOUR],
  ]
  check('C7 where a service with an hourly budget gave no answer, or said its hour is spent, the message says it can take up to an hour, as the send form does ("a few minutes" was all it said, and Dogecoin\'s hour can take the hour)',
    spent.every(([m, want]) => m === want), (spent.find(([m, want]) => m !== want) ?? [HOUR.slice(0, 80)])[0])
  const others = [
    [await said(provider('P1', [], silent), provider('P2', [], silent)), NOBODY],
    [await said(provider('BC', [], { ...budget, stats: ['http'] }), provider('P2', [], silent)), MINUTES],
    // a 429 the wallet can read is an answer, whatever its words: the connection works
    [await said(provider('P1', [], silent), provider('P2', [], { burstLimited: false, stats: ['rl-words'] })), MINUTES],
    // and so is a gateway's 504, though its words say "timeout": "check your internet connection" was wrong (review 2026-12-24)
    [await said(provider('P1', [], silent), provider('P2', [], { stats: ['late-words'] })), MINUTES],
  ]
  check('C7b ...and "a few minutes" alone where none did: no service with such a budget was asked, or it answered with an error of its own',
    others.every(([m, want]) => m === want), (others.find(([m, want]) => m !== want) ?? [''])[0])
  {
    // a spent hour is refused at once: not a deadline passed, nor the failure of every request a device makes while it is offline
    const both = () => [provider('BC', [], { ...silent, ...budget }), provider('P2', [], silent)]
    const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    const device = (onLine) => Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true })
    device(false)
    const offline = await said(...both())
    device(true)
    const online = await said(...both())
    if (own === undefined) delete globalThis.navigator
    else Object.defineProperty(globalThis, 'navigator', own)
    const hung = await said(provider('BC', [], { ...budget, tip: 'net', stats: ['timeout'] }), provider('P2', [], silent))
    check('C7d ...nor where the hour can\'t be the reason: the device is offline, or the service hung past its deadline (offline, the Litecoin and Dogecoin cards said "at its hourly limit")',
      offline === NOBODY && hung === NOBODY && online === NOBODY_HOUR, JSON.stringify({ offline, hung, online }))
  }
  // BlockCypher refused, and then Bitcore answered with an error page
  const order = []
  const overtaken = await said(provider('BC', order, { ...budget, stats: ['net'] }), provider('P2', order, { stats: ['http'] }))
  check('C7e ...and where the service asked after it answered with an error of its own: the Dogecoin card showed that answer, "All providers failed for getTipHeight: bitcore: <html>…", and no word of the hour',
    overtaken === HOUR && order.join(' ') === 'BC:net P2:http', `${order.join(' ')}: ${overtaken}`)
  // A web page is no answer either: it is what stands before a service saying it is down (second look, 2026-12-23)
  {
    const { buildProviders } = await import('../src/lib/api.ts')
    const { CHAINS } = await import('../src/lib/networks.ts')
    const realFetch = globalThis.fetch
    const PAGE = '<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>\r\n<center><h1>502 Bad Gateway</h1></center></body></html>'
    const shown = {}
    // what each service does, by its host: hangs past its deadline, or answers
    // with that page, or with words of its own; `ok` as a success, which no
    // browser can read as JSON (and Safari's words for that don't quote the page)
    const cards = {
      dogecoin: ['doge', (host) => (/blockcypher/.test(host) ? 'hang' : PAGE)],
      litecoin: ['ltc', () => PAGE],
      doctype: ['ltc', () => '<!doctype html><title>Down for maintenance</title><p>Back soon.'],
      practice: ['btc-testnet', () => PAGE],
      // a page needn't open with <html> (review 2026-12-24)
      fragment: ['ltc', () => '<h1>Service Unavailable</h1>\n<p>Try again later.'],
      commented: ['btc-testnet', () => '<!-- edge 12 --><p>Service Unavailable'],
      words: ['ltc', () => 'Service is being upgraded'],
      esploraOk: ['ltc', () => 'Down for maintenance', 200],
      bitcoreOk: ['doge', (host) => (/blockcypher/.test(host) ? 'hang' : PAGE), 200],
      // the tip's height is a bare number, no JSON: read by a restored wallet's first scan
      tipOk: ['btc-testnet', () => 'Down for maintenance', 200, 'getTipHeight'],
      tipPage: ['btc-testnet', () => `<!-- served by the load balancer in front of it -->\n${PAGE}`, 200, 'getTipHeight'],
    }
    for (const [name, [id, does, status = 502, ask = status === 200 ? 'getAddressStats' : 'getTipHeight']] of Object.entries(cards)) {
      globalThis.fetch = async (url) => {
        const what = does(new URL(url).host)
        if (what === 'hang') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
        return new Response(what, { status, headers: { 'content-type': 'text/html' } })
      }
      const chain = CHAINS[id]
      const from = await onVirtualClock(() => rejects(() => {
        const client = createFailoverClient(buildProviders(chain))
        return ask === 'getTipHeight' ? client.getTipHeight() : client.getAddressStats('made-up')
      }))
      shown[name] = from?.message ?? 'answered?'
    }
    globalThis.fetch = realFetch
    check('C7g ...nor does a card ever show a service\'s error page, whatever became of the one asked before it: with BlockCypher hanging, the Dogecoin card still showed Bitcore\'s, "bitcore: <html>…"; a service\'s own words stand as before',
      ['dogecoin', 'litecoin', 'doctype', 'practice', 'fragment', 'commented', 'esploraOk', 'bitcoreOk', 'tipOk', 'tipPage'].every((n) => shown[n] === MINUTES) && /^All providers failed for getTipHeight: \w[^<]*Service is being upgraded$/.test(shown.words), JSON.stringify(shown).slice(0, 700))
  }
  // Practice Bitcoin's backup has a budget for the hour too, and its silence just after an answer is waited out as a rate limit first.
  const waitedOut = await onVirtualClock(async () => {
    const c = createFailoverClient([provider('P1', [], silent), provider('BS', [], { backupOnly: true, budgetLimited: true, burstLimited: true, stats: ['ok', 'net'] })])
    await c.getAddressStats('a')
    return (await rejects(() => c.getAddressStats('a')))?.message ?? ''
  })
  check('C7f ...and where that service, blockstream.info, had just answered, so that its silence was waited out as a rate limit first', waitedOut === NOBODY_HOUR, waitedOut)
  // the wallet's own Dogecoin services, none of them answering
  const { buildProviders } = await import('../src/lib/api.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  const noInternet = async (id) => (await onVirtualClock(() => rejects(() => createFailoverClient(buildProviders(CHAINS[id])).getAddressStats('DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC'))))?.message ?? 'answered?'
  // Wi-Fi on and nothing behind it: the browser calls that online, and every request fails at once, as a spent hour's does
  const byChain = {}
  for (const id of ['btc', 'btc-testnet', 'doge', 'ltc']) byChain[id] = await noInternet(id)
  globalThis.fetch = realFetch
  const doge = { message: byChain.doge }
  check('C7h with the device connected to nothing, Bitcoin\'s, Dogecoin\'s and Litecoin\'s cards name the internet connection first, and a spent hour only after it: they blamed the hour alone, and said to wait up to an hour (new in 2.9.3; review 2026-12-24)',
    Object.values(byChain).every((m) => /^Couldn't reach the network data service\. Check your internet connection and try again\. If the connection works, the service may be busy/.test(m) && / Your coins are safe\.$/.test(m)), JSON.stringify(byChain))
  check('C7c the Dogecoin card says so: its first service is BlockCypher, and a scan passes on, word for word, a message that says the coins are safe',
    doge?.message === NOBODY_HOUR && CHAINS.doge.providers[0].kind === 'blockcypher' && /if \(r\.err instanceof Error && \/coins are safe\/i\.test\(r\.err\.message\)\) \{\n\s+throw r\.err\n/.test(readFileSync('src/lib/scanner.ts', 'utf8')), doge?.message)
}

{
  // a service that answered `age` ms ago, and now gives no answer
  const silentAfter = (age) => onVirtualClock(async (clock) => {
    const log = []
    const c = client([provider('P1', log, { stats: ['ok', 'net'] }), provider('BK', log, { backupOnly: true })])
    await c.getAddressStats('a')
    await new Promise((r) => setTimeout(r, age))
    const from = clock.elapsed()
    const value = await c.getAddressStats('a').catch(() => null)
    return { log: log.join(' '), took: clock.elapsed() - from, from: value?.from ?? null }
  })
  const [old, recent] = [await silentAfter(30_000), await silentAfter(29_000)]
  check('C8 a service whose last answer is half a minute old and that now gives none is down: its backup is asked at once; one that answered since is waited for',
    old.log === 'P1:ok P1:net BK:ok' && old.took === 0 && recent.took > 0 && !/^P1:ok P1:net BK/.test(recent.log), `${JSON.stringify(old)} ${JSON.stringify(recent)}`)
}

console.log('--- D. timeouts, BlockCypher, HTTP errors ---')
{
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', 'timeout', 'ok'] })])
  await c.getAddressStats('a')
  const { err, value } = await timed(() => c.getAddressStats('a'))
  check('D1 a timeout right after a success gets one retry', err === null && value?.from === 'P1' && log.join(' ') === 'P1:ok P1:timeout P1:ok', log.join(' '))
}
{
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', 'timeout', 'timeout', 'ok'] }), provider('P2', log, { tip: 'net', stats: ['http'] })])
  await c.getAddressStats('a')
  const m = log.length
  await rejects(() => c.getAddressStats('a'))
  const tries = log.slice(m)
  check(
    'D2 a second timeout in the same request means down: no third try',
    tries.filter((t) => t === 'P1:timeout').length === 2 && !tries.includes('P1:ok'),
    tries.join(' '),
  )
  const build = (l) => client([provider('P1', l, { stats: ['ok', 'timeout'] }), provider('P2', l, { tip: 'net', stats: ['http'] })])
  const setup = async (cl) => { await cl.getAddressStats('a'); await rejects(() => cl.getAddressStats('a')) }
  check('D3 and it cools down for the full 60 s: still skipped 11 s later', (await firstTriedAfter(build, setup, 11_000)) === 'P2')
}
for (const refusal of ['net', 'rl']) {
  const log = []
  const c = client([provider('BC', log, { stats: ['ok', refusal], burstLimited: false, budgetLimited: true }), provider('P2', log, { tip: 'net', stats: ['http'] })])
  await c.getAddressStats('a')
  const m = log.length
  await rejects(() => c.getAddressStats('a'))
  check(`D4 BlockCypher (an hourly budget, not burst-limited) is not retried after '${refusal}'`, log.slice(m).join(' ') === `BC:${refusal} P2:http`, log.slice(m).join(' '))
}
{
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', 'http'] }), provider('P2', log, { tip: 'net', stats: ['http'] })])
  await c.getAddressStats('a')
  let m = log.length
  await rejects(() => c.getAddressStats('a'))
  check('D5 an HTTP-level error fails over at once, no retry', log.slice(m).join(' ') === 'P1:http P2:http', log.slice(m).join(' '))
  m = log.length
  await rejects(() => c.getAddressStats('a'))
  check('D6 and earns no cooldown: P1 is tried first next time', first(log, m) === 'P1')
}

console.log('--- E. a concurrent scan burst ---')
{
  const log = []
  // Calls 2–7 are refused, as mempool.space does ~30 lookups into a burst.
  const c = client([provider('P1', log, { stats: (n) => (n >= 1 && n <= 6 ? 'rl' : 'ok') })])
  await c.getAddressStats('a')
  const results = await Promise.all(Array.from({ length: 4 }, () => c.getAddressStats('a')))
  check('E1 all four concurrent lookups succeed', results.every((r) => r.from === 'P1'), results.map((r) => r.from).join(','))
}
{
  // The same burst on a clock that moves only when a wait the client asked for
  // ends, so nothing a busy machine does shows in it.
  const sentAt = await onVirtualClock(async (clock) => {
    const log = []
    const at = []
    log.times = { push: () => at.push(clock.elapsed()) }
    const c = client([provider('P1', log, { stats: (n) => (n >= 1 && n <= 6 ? 'rl' : 'ok') })])
    await c.getAddressStats('a')
    await Promise.allSettled(Array.from({ length: 4 }, () => c.getAddressStats('a')))
    return at
  })
  check('E2 no request is sent while the provider is paused: the burst at 0 ms, then one lookup tries again after 20 ms, one 40 ms later, and 80 ms after that all four go on',
    sentAt.join(' ') === '0 0 0 0 0 20 60 140 140 140 140', `sent at ${sentAt.join(', ')} ms`)
}
{
  const log = []
  // Four lookups in flight hit the same burst together, then it clears.
  const c = client([provider('P1', log, { stats: (n) => (n >= 1 && n <= 4 ? 'rl' : 'ok') })])
  await c.getAddressStats('a')
  const { ms, waits, err } = await timed(() => Promise.all(Array.from({ length: 4 }, () => c.getAddressStats('a'))))
  check('E3 one burst seen by four requests counts as one strike: a single 20 ms pause, not 80', err === null && ms >= 19 && longest(waits) <= 20, `waited ${waits.join(', ')} ms`)
}

console.log('--- F. a provider that never stops refusing ---')
{
  const log = []
  const c = client([provider('P1', log, { stats: ['ok', 'rl'] })])
  await c.getAddressStats('a')
  const m = log.length
  const { err } = await timed(() => c.getAddressStats('a'))
  check('F1 the request fails (never a made-up result)', err !== null)
  check('F2 within the attempt limit (8)', log.length - m <= 8, `${log.length - m} attempts`)
  check('F3 with the plain-words message', /busy or rate-limited/.test(err?.message ?? ''), err?.message?.slice(0, 60))
  const slow = createFailoverClient([provider('P1', [], { stats: ['ok', 'rl'] })], undefined, { backoffMs: [1_000], maxWaitMs: 200 })
  await slow.getAddressStats('a')
  const { ms } = await timed(() => slow.getAddressStats('a'))
  check('F4 it never waits past the request\'s wait limit', ms < 500, `${ms} ms`)
  const app = await onVirtualClock(async (clock) => {
    const log2 = []
    const c2 = createFailoverClient([provider('P1', log2, { stats: ['rl'] })])
    const e = await rejects(() => c2.getAddressStats('a'))
    return { took: clock.elapsed(), tries: log2.length, message: e?.message ?? null }
  })
  check('F5 in the app a lookup gives up as soon as the next pause would end past its 30 s, not after waiting it out: six tries, 29.5 s',
    app.tries === 6 && app.took === 29_500 && /busy or rate-limited/.test(app.message ?? ''), `${app.tries} tries, ${app.took} ms`)
}

console.log('--- G. the esplora client reports what it saw ---')
{
  const { EsploraProvider } = await import('../src/lib/esplora.ts')
  const spec = { name: 'mock-esplora', kind: 'esplora', base: 'https://esplora.invalid/api', pageSize: 50 }
  const ep = new EsploraProvider(spec, {})
  const realFetch = globalThis.fetch
  const respond = (status, body) => async () => new Response(body, { status })
  let calls = 0
  globalThis.fetch = async () => (calls++, new Response('Too Many Requests', { status: 429 }))
  const e429 = await rejects(() => ep.getTipHeight())
  check('G1 an HTTP 429 is reported as rate limited, for the client to pause on', e429?.rateLimited === true, e429?.message)
  check('G2 ...and is thrown at once, with no retry of its own (the client owns the backoff)', calls === 1, `${calls} fetch call(s)`)
  globalThis.fetch = async () => { throw new TypeError('Load failed') }
  const eNet = await rejects(() => ep.getTipHeight())
  check('G3 a fetch with no response (a CORS-less 429 in a browser) propagates as a TypeError', eNet instanceof TypeError)
  globalThis.fetch = respond(503, 'busy')
  const e503 = await rejects(() => ep.getTipHeight())
  check('G4 other HTTP errors are not marked rate limited', e503 !== null && e503.rateLimited !== true, e503?.message)
  globalThis.fetch = respond(200, '157564')
  check('G5 a normal answer still parses', (await ep.getTipHeight()) === 157564)
  check('G6 esplora providers are burst-limited; the client relies on it', ep.burstLimited === true)

  // a made-up host: `n` transactions, `first` on the first page and 25 on each after
  const HOST = 'https://esplora.invalid/api'
  const sent = []
  const hosted = (answer) => async (url) => {
    const path = String(url).slice(HOST.length)
    sent.push(path)
    return answer(path)
  }
  const history = (n, first) => hosted((path) => {
    const after = /^\/address\/[^/]+\/txs(?:\/chain\/([0-9a-f]{64}))?$/.exec(path)[1]
    const from = after === undefined ? 0 : Number.parseInt(after, 16) + 1
    const rows = Array.from({ length: Math.max(0, Math.min(after === undefined ? first : 25, n - from)) }, (_, k) => ({
      txid: (from + k).toString(16).padStart(64, '0'), vin: [], vout: [], fee: 1, status: { confirmed: true, block_height: 10_000 - from - k, block_time: 1_760_000_000 },
    }))
    return new Response(JSON.stringify(rows))
  })
  const mem = new EsploraProvider({ name: 'M', kind: 'esplora', base: HOST, pageSize: 50 }, {})
  const read = async (n) => {
    sent.length = 0
    globalThis.fetch = history(n, 50)
    return (await mem.getAddressTxs('a')).length
  }
  const rows = await read(130)
  check('G7 a mempool-style host\'s history is read past its second page: 50 rows, then 25 at a time', rows === 130 && sent.length === 5, `${rows} of 130 rows, ${sent.length} requests`)
  const many = await read(900)
  check('G8 ...five pages at most, and no fewer', sent.length === 5 && many === 150, `${sent.length} requests, ${many} rows`)
  sent.length = 0
  const deadlines = []
  const realTimeout = AbortSignal.timeout
  AbortSignal.timeout = (ms) => (deadlines.push(ms), realTimeout.call(AbortSignal, ms))
  globalThis.fetch = hosted((path) => (path === '/fee-estimates' ? new Response(JSON.stringify({ 1: 3, 3: 2, 6: 1 })) : new Response('not found', { status: 404 })))
  const es = new EsploraProvider({ name: 'E', kind: 'esplora', base: HOST, pageSize: 25 }, {})
  try {
    await es.getFeeOptions()
    await es.getFeeOptions()
  } finally {
    AbortSignal.timeout = realTimeout
  }
  check('G9 the fee page a host has is looked for once: the second estimate asks for that one alone', sent.join(' ') === '/v1/fees/recommended /fee-estimates /fee-estimates', sent.join(' '))
  check('G10 every one of those requests has a deadline of ten seconds', deadlines.length === 3 && deadlines.every((ms) => ms === 10_000), deadlines.join(', '))
  const limits = { stats: await deadlinesOf(() => es.getAddressStats('a')), coins: await deadlinesOf(() => es.getAddressUtxos('a')), history: await deadlinesOf(() => es.getAddressTxs('a')), broadcast: await deadlinesOf(() => es.broadcast('00')) }
  check('G11 ...and so has every other read, and a broadcast one of twenty: without it a scan, or a Confirm, hangs for as long as the browser lets it',
    JSON.stringify(limits) === JSON.stringify({ stats: '10000', coins: '10000', history: '10000', broadcast: '20000' }), JSON.stringify(limits))
  globalThis.fetch = async () => new Response(JSON.stringify([
    { txid: 'ab'.repeat(32), vout: 0, value: 5, status: { confirmed: false } },
    { txid: 'cd'.repeat(32), vout: 0, value: 6, status: { confirmed: true, block_height: 9 } },
  ]))
  const coins = (await es.getAddressUtxos('a')).map((u) => `${u.txid.slice(0, 2)} ${u.value} ${u.confirmed}`).join(', ')
  check('G12 a coin still unconfirmed is marked so: a swap and Speed up spend confirmed coins alone', coins === 'ab 5 false, cd 6 true', coins)
  globalThis.fetch = realFetch
}

console.log('--- H. a backup-only provider ---')
{
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: (k) => void store.delete(k),
  }
  const pref = () => JSON.parse(store.get('kailah.provider.v1') ?? '{}')
  const ltc = (log, primary = {}, backup = {}, key) =>
    createFailoverClient([provider('LS', log, primary), provider('BC', log, { burstLimited: false, backupOnly: true, ...backup })], key, TUNING)

  {
    const log = []
    const c = ltc(log, { logTip: true }, { logTip: true })
    for (let k = 0; k < 5; k++) await c.getAddressStats('a')
    check('H1 a healthy primary: the backup is never called, not even by a startup probe', log.every((e) => e.startsWith('LS:')) && !log.includes('BC:tip'), log.join(' '))
  }
  {
    const log = []
    const c = createFailoverClient([provider('P1', log, { logTip: true }), provider('P2', log, { logTip: true }), provider('BC', log, { burstLimited: false, backupOnly: true, logTip: true })], undefined, TUNING)
    await c.getAddressStats('a')
    check('H2 with two regular providers, the startup race leaves the backup out', log.includes('P1:tip') && log.includes('P2:tip') && !log.includes('BC:tip'), log.join(' '))
  }
  {
    const log = []
    const c = ltc(log, { tip: 'net', stats: ['timeout'] })
    const { err, value, waits } = await timed(() => c.getAddressStats('a'))
    check('H3 a primary that times out: the backup serves the request', err === null && value?.from === 'BC', err?.message ?? log.join(' '))
    check('H4 ...without waiting (a host that never answered is down)', waits.length === 0, `waited ${waits.length} times`)
    const m = log.length
    await c.getAddressStats('a')
    check('H5 while the primary cools down, requests go straight to the backup', first(log, m) === 'BC', log.slice(m).join(' '))
  }
  {
    const build = (l) => ltc(l, { tip: 'net', stats: (n) => (n === 0 ? 'timeout' : 'ok') })
    const setup = (cl) => cl.getAddressStats('a')
    check('H6 once the cooldown is over, the primary is tried first again', (await firstTriedAfter(build, setup, 61_000)) === 'LS')
  }
  {
    const log = []
    const c = ltc(log, { stats: ['ok', 'rl', 'ok'] })
    await c.getAddressStats('a')
    const { value } = await timed(() => c.getAddressStats('a'))
    check('H7 a primary that is only rate-limited is waited for; the backup is not used', value?.from === 'LS' && !log.some((e) => e.startsWith('BC:')), log.join(' '))
  }
  {
    store.clear()
    const log = []
    const c = ltc(log, { tip: 'net', stats: ['timeout'] }, {}, 'ltc')
    await c.getAddressStats('a')
    check('H8 a backup success is not remembered as the last-good provider', pref().ltc !== 'BC', JSON.stringify(pref()))
    store.set('kailah.provider.v1', JSON.stringify({ ltc: 'BC' }))
    const log2 = []
    const c2 = ltc(log2, {}, {}, 'ltc')
    await c2.getAddressStats('a')
    check('H9 a saved preference naming the backup is ignored: the primary goes first', first(log2, 0) === 'LS', log2.join(' '))
  }
  {
    const log = []
    const c = ltc(log, { push: 'net' })
    const txid = await rejects(async () => (timed.value = await c.broadcast('00')))
    check('H10 a broadcast that never reached the primary goes out through the backup', txid === null && timed.value === 'txid-BC' && log.join(' ') === 'LS:push-net BC:push-ok', log.join(' '))
    const log2 = []
    const c2 = ltc(log2, { push: 'http' })
    const e = await rejects(() => c2.broadcast('00'))
    check('H11 a primary that rejects a transaction is final: the backup is not tried', e !== null && !log2.some((x) => x.startsWith('BC:')), log2.join(' '))
  }
  {
    const log = []
    const c = ltc(log, { tip: 'net', stats: ['net'] }, { tip: 'net', stats: ['net'] })
    const e = await rejects(() => c.getAddressStats('a'))
    check('H12 both down: the plain-words message, no guess', /Couldn't reach the network data service/.test(e?.message ?? ''), e?.message?.slice(0, 60))
  }
  {
    const log = []
    const c = client([provider('P1', log, { tip: 'net', stats: ['net', 'ok'] }), provider('BK', log, { backupOnly: true, budgetLimited: true, stats: ['ok', 'http', 'ok'] })])
    await c.getAddressStats('a') // P1 is down, the backup serves
    await c.getAddressStats('a') // the backup errs; P1, asked as the last resort, answers
    const m = log.length
    await c.getAddressStats('a')
    check('H13 a host that answers again within its minute is up: the next lookup goes to it, not to its backup', log.slice(m).join(' ') === 'P1:ok' && c.onBackup() === false, log.join(' '))
  }
  delete globalThis.localStorage
}

console.log('--- I. BlockCypher as the Litecoin backup ---')
{
  const { BlockcypherProvider } = await import('../src/lib/blockcypher.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const LTC = CHAINS.ltc
  const DOGE = CHAINS.doge
  const ltcSpec = LTC.providers.find((p) => p.kind === 'blockcypher')
  check('I1 Litecoin lists BlockCypher last, as a backup only (Bitcore is the first backup; check-bitcore)', LTC.providers[0]?.name === 'litecoinspace.org' && LTC.providers.length === 3 && LTC.providers.at(-1) === ltcSpec && ltcSpec?.backupOnly === true && ltcSpec.base === 'https://api.blockcypher.com/v1/ltc/main')
  check('I2 Dogecoin\'s BlockCypher stays a regular provider, first in its list', DOGE.providers[0].kind === 'blockcypher' && DOGE.providers[0].backupOnly !== true)
  const realFetch = globalThis.fetch
  const calls = []
  const replies = new Map()
  globalThis.fetch = async (url) => {
    calls.push({ url: String(url), at: realNow() })
    const path = String(url).replace(/^https:\/\/api\.blockcypher\.com\/v1\/(ltc|doge)\/main/, '')
    // the most specific route wins ('' is the chain root)
    const body = [...replies].filter(([k]) => (k === '' ? path === '' : path.startsWith(k))).sort((a, b) => b[0].length - a[0].length)[0]?.[1]
    return new Response(JSON.stringify(body ?? {}), { status: 200 })
  }
  const ltcBc = new BlockcypherProvider(ltcSpec, LTC)
  const dogeBc = new BlockcypherProvider(DOGE.providers[0], DOGE)
  check('I3 the Litecoin instance reports itself backup-only', ltcBc.backupOnly === true && dogeBc.backupOnly === false)

  // the chain root as BlockCypher served it for LTC on 2026-10-26
  replies.set('', { name: 'LTC.main', height: 3201935, high_fee_per_kb: 12133, medium_fee_per_kb: 9909, low_fee_per_kb: 8585 })
  const fees = await ltcBc.getFeeOptions()
  check('I4 Litecoin fees come from the chain root, per vbyte, rounded up', fees.map((f) => f.rate).join(',') === '13,10,9', fees.map((f) => `${f.label} ${f.rate}`).join(', '))
  const dogeFees = await dogeBc.getFeeOptions()
  check('I5 Dogecoin keeps its flat configured rate', dogeFees.length === 1 && dogeFees[0].rate === DOGE.fixedFeeRate)
  replies.set('', { name: 'LTC.main', height: 3201935 })
  check('I6 a chain root without estimates is an error, not a made-up fee', (await rejects(() => ltcBc.getFeeOptions())) !== null)

  const A = 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh'
  const fullTx = (seq) => ({
    txs: [{ hash: 'aa'.repeat(32), block_height: -1, received: '2026-10-26T10:00:00Z', fees: 1000,
      inputs: [{ prev_hash: 'bb'.repeat(32), output_index: 0, output_value: 26674, addresses: [A], sequence: seq }],
      outputs: [{ value: 25674, addresses: ['ltc1qmpulet0rhxmpd2sy6upd8kgw9rjt67sls0wmc3'] }] }],
  })
  replies.set(`/addrs/${A}/full`, fullTx(0xfffffffd))
  const [rbf] = await ltcBc.getAddressTxs(A)
  check('I7 a Litecoin tx whose input signals BIP125 is replaceable (Speed up works)', rbf?.rbfSignaled === true && rbf.inputs[0].address === A && rbf.height === null)
  replies.set(`/addrs/${A}/full`, fullTx(0xffffffff))
  check('I8 ...and one with final sequences is not', (await ltcBc.getAddressTxs(A))[0]?.rbfSignaled === false)
  replies.set(`/addrs/${A}/full`, fullTx(0xfffffffd))
  check('I9 on Dogecoin a low sequence still never means replaceable', (await dogeBc.getAddressTxs(A))[0]?.rbfSignaled === false)

  calls.length = 0
  replies.set(`/addrs/${A}?unspentOnly`, { txrefs: [{ tx_hash: 'cc'.repeat(32), tx_output_n: 1, value: 5000 }] })
  const utxos = await ltcBc.getAddressUtxos(A)
  check('I10 Litecoin (segwit) UTXOs cost one request: no raw-hex fetches', calls.length === 1 && utxos.length === 1 && utxos[0].rawTxHex === undefined, `${calls.length} request(s)`)

  const historyTakes = async (hasMore) => {
    replies.set(`/addrs/${A}/full`, { txs: [{ hash: 'ab'.repeat(32), block_height: 90, inputs: [], outputs: [] }], hasMore })
    calls.length = 0
    await ltcBc.getAddressTxs(A)
    return calls.length
  }
  const [ended, goesOn] = [await historyTakes(false), await historyTakes(true)]
  check('I13 a history with nothing more to it takes one request, and one with more a second', ended === 1 && goesOn === 2, `${ended} and ${goesOn}`)
  replies.set(`/addrs/${A}?unspentOnly`, { txrefs: [{ tx_hash: 'bb'.repeat(32), tx_output_n: 0, value: 5000 }], unconfirmed_txrefs: [{ tx_hash: 'cc'.repeat(32), tx_output_n: 1, value: 700 }] })
  const both = (await ltcBc.getAddressUtxos(A)).map((u) => `${u.txid.slice(0, 2)} ${u.value} ${u.confirmed}`)
  check('I14 coins still unconfirmed are listed, and marked so', both.join(', ') === 'bb 5000 true, cc 700 false', both.join(', '))

  const queued = await onVirtualClock(async (clock) => {
    const at = []
    const answers = globalThis.fetch
    globalThis.fetch = (url) => (at.push(clock.elapsed()), answers(url))
    await Promise.all([ltcBc.getTipHeight(), dogeBc.getTipHeight(), ltcBc.getTipHeight(), dogeBc.getTipHeight()])
    const together = at.slice(1).map((t, k) => t - at[k])
    // the device's clock is put back half an hour, and two more requests go out
    const from = at.at(-1)
    clock.put(-HALF_HOUR)
    await Promise.all([dogeBc.getTipHeight(), ltcBc.getTipHeight()])
    return { together, after: at.slice(4).map((t) => t - from) }
  })
  check('I11 concurrent Litecoin and Dogecoin requests queue behind one gate, 500 ms apart', queued.together.join(' ') === '500 500 500', queued.together.join(', ') + ' ms')
  check('I12 with the device\'s clock put back half an hour, the next request still waits 500 ms, not half an hour: a Dogecoin payment left 1,795 s after its Confirm (2.9.3)',
    queued.after.join(' ') === '500 1000', queued.after.join(', ') + ' ms after the last one before the change')
  const idle = await onVirtualClock(async (clock) => {
    const answers = globalThis.fetch
    await dogeBc.getTipHeight()
    await new Promise((r) => setTimeout(r, 5_000))
    const from = clock.elapsed()
    let at = null
    globalThis.fetch = (url) => ((at = clock.elapsed() - from), answers(url))
    await dogeBc.getTipHeight()
    globalThis.fetch = answers
    return at
  })
  check('I12b ...and one to a BlockCypher nobody has asked for five seconds goes at once', idle === 0, `after ${idle} ms`)
  globalThis.fetch = realFetch
}

console.log('--- J. after the 2026-10-27 audit: rate limits, start-up order, backups, writes after erase, BlockCypher limits ---')
{
  // BM6: Bitcore's limiter answers a visible 429; that is push-back, and
  // BlockCypher's budget is not spent to dodge it
  const log = []
  const c = client([
    provider('BC', log, { tip: 'net', burstLimited: false, budgetLimited: true }),
    provider('BT', log, { burstLimited: false, stats: ['ok', 'rl', 'ok'] }),
  ])
  await c.getAddressStats('a')
  const { value, err } = await timed(() => c.getAddressStats('a'))
  check('J1 a visible 429 from a provider that isn\'t burst-limited (Bitcore) pauses it and retries it (BM6)', err === null && value?.from === 'BT' && log.join(' ') === 'BT:ok BT:rl BT:ok', log.join(' '))
  check('J1b ...without spending a request of BlockCypher\'s hourly budget', !log.some((e) => e.startsWith('BC:')))
  const log2 = []
  const c2 = client([provider('BT', log2, { burstLimited: false, stats: ['ok', 'rl', 'ok'] }), provider('P2', log2, { stats: ['ok'] })])
  await c2.getAddressStats('a')
  await c2.getAddressStats('a')
  check('J1c an unmetered second provider still covers the pause at once, as before', log2.join(' ') === 'BT:ok BT:rl P2:ok', log2.join(' '))
}
{
  // BL8: the start-up probe keeps the configured order when the first answers
  const log = []
  const c = client([provider('P1', log, { tipDelay: 60 }), provider('P2', log)])
  await c.getAddressStats('a')
  check('J2 a slower but healthy first provider stays the daily driver (the fastest no longer wins) (BL8)', c.activeProvider() === 'P1' && log[0] === 'P1:ok', `${c.activeProvider()} / ${log.join(' ')}`)
  const log2 = []
  const c2 = client([provider('P1', log2, { tip: 'net', stats: ['net'] }), provider('P2', log2, { tipDelay: 30 })])
  await c2.getAddressStats('a')
  check('J2b a first provider that doesn\'t answer the probe is passed over', c2.activeProvider() === 'P2' && log2[0] === 'P2:ok', `${c2.activeProvider()} / ${log2.join(' ')}`)
  const sentAt = await onVirtualClock(async (clock) => {
    const log3 = []
    const at = []
    log3.times = { push: () => at.push(clock.elapsed()) }
    await client([provider('P1', log3), provider('P2', log3, { tipDelay: 60_000 })]).getAddressStats('a')
    return at
  })
  check('J2c the probe goes by the first in the configured order that answers, not by all of them: with a later one silent, the first lookup goes out at once, not after the probe\'s 3.5 s', sentAt.join(' ') === '0', `sent at ${sentAt.join(', ')} ms`)
}
{
  // BL7: the client says when a backup is answering, so polls slow down
  const log = []
  const c = createFailoverClient([provider('LS', log, { tip: 'net', stats: (n) => (n === 0 ? 'net' : 'ok') }), provider('BC', log, { burstLimited: false, backupOnly: true, budgetLimited: true })], undefined, TUNING)
  check('J3 a fresh client is not on a backup', c.onBackup() === false)
  await c.getAddressStats('a')
  check('J3b with the regular provider down, a backup answers and the client says so (BL7)', c.onBackup() === true && log.join(' ') === 'LS:net BC:ok', log.join(' '))
  advance(61_000)
  await c.getAddressStats('a')
  check('J3c once the regular provider answers again, it doesn\'t', c.onBackup() === false && log.at(-1) === 'LS:ok', log.join(' '))
}
{
  // BL9: no provider preference written after the wallet locked or was erased
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: (k) => void store.delete(k),
  }
  const { lockSecureStore } = await import('../src/lib/securestore.ts')
  const gated = (lock) => {
    let release
    const gate = new Promise((r) => (release = r))
    const p1 = { providerName: 'P1', getTipHeight: async () => 100, getAddressStats: async () => { await gate; throw new TypeError('Load failed') } }
    const p2 = { providerName: 'P2', getTipHeight: async () => 100, getAddressStats: async () => STATS }
    const c = createFailoverClient([p1, p2], 'btc', TUNING)
    const req = c.getAddressStats('a')
    return (async () => {
      await new Promise((r) => setTimeout(r, 10))
      if (lock) lockSecureStore() // the user locks (or erases) while the request is out
      release()
      await req
      return JSON.parse(store.get('kailah.provider.v1') ?? '{}').btc
    })()
  }
  check('J4 a failover remembers the provider that answered (control)', (await gated(false)) === 'P2')
  store.clear()
  check('J4b ...but not when the wallet locked or was erased while the request was out (BL9)', (await gated(true)) === undefined)
  store.clear()
  const { getClient } = await import('../src/lib/api.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const services = CHAINS.btc.providers
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).startsWith(services[0].base)) throw new TypeError('Load failed')
    if (String(url).endsWith('/height')) return new Response('900000')
    const none = { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 }
    return new Response(JSON.stringify({ chain_stats: none, mempool_stats: none }))
  }
  await getClient(CHAINS.btc).getAddressStats('a').catch(() => null)
  globalThis.fetch = realFetch
  const remembered = JSON.parse(store.get('kailah.provider.v1') ?? '{}').btc
  check('J4c the wallet\'s own client does it under its chain\'s id, for the next load', remembered === services[1].name, String(remembered))
  delete globalThis.localStorage
}
{
  // BM7, BL4: BlockCypher serves every input and output up to its limit, a
  // transaction past it is marked partial, and a broadcast has a deadline
  const { BlockcypherProvider } = await import('../src/lib/blockcypher.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const DOGE = CHAINS.doge
  const realFetch = globalThis.fetch
  const seen = []
  const D = 'DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC'
  const out = (n) => Array.from({ length: n }, (_, k) => ({ value: 1000 + k, addresses: [k === 0 ? D : 'DOther'] }))
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), signal: init?.signal })
    if (String(url).includes('/txs/push')) return new Response(JSON.stringify({ tx: { hash: 'ee'.repeat(32) } }), { status: 201 })
    return new Response(JSON.stringify({ txs: [
      { hash: 'a1'.repeat(32), block_height: 5, confirmed: '2026-10-01T00:00:00Z', fees: 1, vin_sz: 1, vout_sz: 30, inputs: [{ prev_hash: 'b1'.repeat(32), output_index: 0, output_value: 99_999, addresses: ['DExchange'] }], outputs: out(30) },
      { hash: 'a2'.repeat(32), block_height: 5, confirmed: '2026-10-01T00:00:00Z', fees: 1, vin_sz: 1, vout_sz: 900, inputs: [{ prev_hash: 'b2'.repeat(32), output_index: 0, output_value: 99_999, addresses: ['DExchange'] }], outputs: out(500) },
    ] }), { status: 200 })
  }
  const bc = new BlockcypherProvider(DOGE.providers[0], DOGE)
  const txs = await bc.getAddressTxs(D)
  check('J5 the history request asks for every input and output up to 500 (BlockCypher\'s default is 20) (BM7)', /[?&]txlimit=500\b/.test(seen[0]?.url ?? ''), seen[0]?.url)
  check('J5b a batch payout served whole is read whole', txs[0]?.outputs.length === 30 && txs[0]?.partial === undefined)
  check('J5c one with more outputs than were served is marked partial, not read as a wrong amount', txs[1]?.partial === true)
  seen.length = 0
  await bc.broadcast('00')
  check('J6 a BlockCypher broadcast has a deadline, so "Broadcasting…" can\'t hang forever (BL4)', seen[0]?.signal instanceof AbortSignal)
  globalThis.fetch = realFetch
  const limits = await onVirtualClock(async () => ({ read: await deadlinesOf(() => bc.getAddressStats(D)), broadcast: await deadlinesOf(() => bc.broadcast('00')) }))
  check('J6b ...of twenty seconds, and a read one of fifteen', JSON.stringify(limits) === JSON.stringify({ read: '15000', broadcast: '20000' }), JSON.stringify(limits))
}

console.log('\n--- K. practice Bitcoin: a second service, and polls that back off (review 2026-10-28) ---')
{
  // testnet4's second service used to be mempool.emzy.de, which answers tips
  // but 404s every address lookup: when mempool.space was busy or blocked,
  // a new wallet's practice Bitcoin card could only fail.
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { buildProviders } = await import('../src/lib/api.ts')
  const tn = CHAINS['btc-testnet'].providers
  check('K1 practice Bitcoin: mempool.space, then blockstream.info as a backup with an hourly budget (700 an hour per IP)',
    tn.map((p) => p.name).join() === 'mempool.space,blockstream.info' &&
      tn.every((p) => p.kind === 'esplora') && tn[0].backupOnly !== true && tn[0].budgetLimited !== true &&
      tn[1].base === 'https://blockstream.info/testnet4/api' && tn[1].pageSize === 25 &&
      tn[1].backupOnly === true && tn[1].budgetLimited === true,
    tn.map((p) => `${p.name} ${p.base}`).join(', '))
  const built = buildProviders(CHAINS['btc-testnet'])
  check('K1c the esplora providers carry the spec\'s backup and budget flags',
    built[0].backupOnly === false && built[1].backupOnly === true && built[1].budgetLimited === true)
  const btc = buildProviders(CHAINS.btc)
  check('K1d mainnet Bitcoin: three mempool instances, then blockstream.info as a backup with an hourly budget (2026-10-29)',
    btc.map((p) => p.providerName).join() === 'mempool.space,mempool.emzy.de,mempool.bitaroo.net,blockstream.info' &&
      btc.slice(0, 3).every((p) => p.backupOnly === false && p.budgetLimited === false) &&
      btc[3].backupOnly === true && btc[3].budgetLimited === true,
    btc.map((p) => `${p.providerName}${p.backupOnly ? '(backup)' : ''}`).join())
  check('K1b no testnet4 service that can\'t look up addresses (mempool.emzy.de)', !tn.some((p) => p.base.includes('emzy')))
  check('K2 every practice Bitcoin service is on testnet4 (never testnet3\'s /testnet/api, another chain)',
    tn.every((p) => /\/testnet4\/api$/.test(p.base) && p.broadcastBase === undefined))

  // The real provider list behind a scripted network: `mode` says how
  // mempool.space answers ('down': no response; 'busy': a visible 429), and
  // `bs` how Blockstream does ('ok' or 'spent': its hourly cap's 429).
  const realFetch = globalThis.fetch
  const asked = []
  const net = { mode: 'down', bs: 'ok' }
  const STATS_JSON = { chain_stats: { funded_txo_sum: 5000, spent_txo_sum: 1000, tx_count: 3 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 } }
  globalThis.fetch = async (url) => {
    const u = String(url)
    asked.push(u)
    if (u.startsWith('https://mempool.space/')) {
      if (net.mode === 'down') throw new TypeError('Load failed')
      if (net.mode === 'busy') return new Response('Too Many Requests', { status: 429 })
      if (u.includes('/address/')) return new Response(JSON.stringify(STATS_JSON), { status: 200 })
    }
    if (u.startsWith('https://blockstream.info/testnet4/api/')) {
      if (net.bs === 'spent') return new Response('{"error":"Too Many Requests"}', { status: 429 })
      if (u.endsWith('/blocks/tip/height')) return new Response('157951', { status: 200 })
      if (u.includes('/address/')) return new Response(JSON.stringify(STATS_JSON), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }
  const A = 'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl'
  const c = createFailoverClient(buildProviders(CHAINS['btc-testnet']), undefined, TUNING)
  let answer
  const err = await rejects(async () => (answer = await c.getAddressStats(A)))
  check('K3 with mempool.space unreachable, an address lookup is answered by blockstream.info',
    err === null && answer?.balance.confirmed === 4000n && answer?.txCount === 3, err?.message)
  check('K3b ...as a backup: the client says so (the card then polls every 10 minutes) and keeps mempool.space as its service',
    c.onBackup() === true && c.activeProvider() === 'mempool.space')
  let before = asked.length
  await c.getAddressStats('tb1qother')
  check('K3c while mempool.space cools down, the next lookup goes straight to the backup',
    asked.slice(before)[0]?.startsWith('https://blockstream.info/testnet4/api/address/'), asked.slice(before).join(' '))

  // Blockstream's 429 means this IP's hour is spent: never retried.
  net.bs = 'spent'
  before = asked.length
  const spent = await timed(() => c.getAddressStats(A))
  const bsAsked = asked.slice(before).filter((u) => u.startsWith('https://blockstream.info/')).length
  check('K3d a 429 from blockstream.info fails the lookup at once, without retrying into a spent budget',
    spent.err !== null && bsAsked === 1 && spent.ms < 1_000, `${bsAsked} request(s), ${spent.ms} ms`)

  // A merely busy mempool.space (a visible 429) is waited for, not dodged
  // through the backup's budget.
  const c2 = createFailoverClient(buildProviders(CHAINS['btc-testnet']), undefined, TUNING)
  net.mode = 'busy'
  net.bs = 'ok'
  before = asked.length
  setTimeout(() => (net.mode = 'ok'), 30)
  const waited = await rejects(() => c2.getAddressStats(A))
  const hosts = asked.slice(before).map((u) => new URL(u).host)
  check('K3e a rate-limited mempool.space is waited for and then answers; the backup is not spent on a mere rate limit',
    waited === null && hosts.length >= 2 && hosts.every((h) => h === 'mempool.space') && c2.onBackup() === false, hosts.join(' '))
  globalThis.fetch = realFetch

  const { POLL_BACKOFF_MS, afterScanFailure, pollDue } = await import('../src/lib/pollbackoff.ts')
  const t0 = 1_000_000
  let b
  const waits = []
  for (let k = 0; k < 7; k++) {
    b = afterScanFailure(b, t0)
    waits.push((b.retryAt - t0) / 60_000)
  }
  check('K4 each failed scan in a row doubles the wait between background polls, from 1 to 10 minutes',
    waits.join() === '1,2,4,8,10,10,10' && POLL_BACKOFF_MS.at(-1) === 600_000, waits.join())
  const one = afterScanFailure(undefined, t0)
  const { pollMayStart, REFRESH_MAX_MS } = await import('../src/lib/pollbackoff.ts')
  check('K7 a poll leaves an EVM, Solana or TRON refresh under way alone; one that never ended stops holding it after three minutes (review 2026-10-30)',
    pollMayStart(undefined, t0) && !pollMayStart(t0, t0 + 59_000) && !pollMayStart(t0, t0 + REFRESH_MAX_MS - 1) && pollMayStart(t0, t0 + REFRESH_MAX_MS) && REFRESH_MAX_MS === 180_000)
  check('K7b ...and with the device\'s clock put back since it started, at the next poll: one that never ended held them until the clock had caught up (review 2026-12-24)', pollMayStart(t0, t0 - 1) && pollMayStart(t0, t0 - 3_600_000))
  check('K4b no backoff → due; during the wait → not due; at its end → due',
    pollDue(undefined, t0) && !pollDue(one, t0 + 59_999) && pollDue(one, t0 + 60_000))
  // `b` is the longest wait, just set
  check('K4c the device\'s clock put back an hour ends the wait, it doesn\'t add the hour to it: background checks of that account stood still until the clock caught up, and the alert of a payment with them (second look, 2026-12-23)',
    pollDue(one, t0 - 3_600_000) && pollDue(b, t0 - 3_600_000) && !pollDue(b, t0) && !pollDue(one, t0 - 1_000) &&
      // the limit is the longest wait there is: 20 minutes back end it as well
      pollDue(one, t0 - 1_200_000) && pollDue(b, t0 - 1_200_000))

  // App.tsx wiring: only background polls wait; a success clears the wait.
  const app = readFileSync('src/App.tsx', 'utf8')
  const silentUtxo = [...app.matchAll(/^.*refresh(?:Chain|Hw)\((?:chain|hw), \{ silent: true.*$/gm)]
  const pollFn = app.slice(app.indexOf('const poll = (cadence'), app.indexOf('const pollEvm ='))
  check('K5 App: every background UTXO poll asks pollDue first, for seed chains and Ledger accounts alike',
    silentUtxo.length === 2 && silentUtxo.every((m) => pollFn.includes(m[0])) &&
      /due\(chain\.id\)\)/.test(pollFn) && /due\(hardwareSlotKey\(hw\.record\)\)\)/.test(pollFn) && /pollDue\(pollBackoffRef\.current\[key\]/.test(pollFn),
    `${silentUtxo.length} silent UTXO refresh call(s)`)
  // only a scan that was stopped (its mode left; check-scanner S19b) comes between the two
  check('K5b App: a failed scan records the backoff, a finished one clears it, and lock/erase forgets it',
    /\.catch\(\(e: unknown\) => \{\s*if \(!isCurrent\(\)\) return\s*if \(e instanceof ScanStopped\) \{[^{}]*\}\s*pollBackoffRef\.current\[key\] = afterScanFailure\(pollBackoffRef\.current\[key\], Date\.now\(\)\)/.test(app) &&
      /\.then\(\(state\) => \{\s*if \(!isCurrent\(\)\) return\s*delete pollBackoffRef\.current\[key\]/.test(app) &&
      /pendingManualScanRef\.current = \{\}\s*pollBackoffRef\.current = \{\}/.test(app))
  check('K5c App: nothing but the background poll consults the backoff (a refresh, unlock or mode change never waits)',
    (app.match(/pollDue\(/g) ?? []).length === 1)

  // ChainCard: a test network's failed check is a calm note, a real one an alert.
  const card = readFileSync('src/components/ChainCard.tsx', 'utf8')
  const testNote = card.slice(card.indexOf('!loading && !chain.mainnet &&'), card.indexOf('<div className="chain-address">'))
  const realAlert = card.slice(card.indexOf('!loading && chain.mainnet &&'), card.indexOf('!loading && !chain.mainnet &&'))
  check('K6 a test network\'s failed check shows a calm status note that says Kailah keeps trying',
    /className="chain-note" role="status"/.test(testNote) && !/role="alert"/.test(testNote) && /tries again on its own/.test(testNote) && /Get coins still work/.test(testNote))
  check('K6b a real network\'s failed check is still an alert with the scan\'s own message',
    /className="chain-error" role="alert"/.test(realAlert) && /\{error\}/.test(realAlert))
}

console.log('--- L. a source of raw transactions alone (2.9.1) ---')
// Dogecoin's funding transactions came from BlockCypher alone; SoChain now
// serves them behind it (sochain.ts). A raw-only source (ProviderApi.rawOnly)
// is asked for getRawTxHex and nothing else, only once the providers before
// it failed that request or are cooling down; it is never raced at start-up,
// never remembered, never sent a broadcast, and its answers never make the
// chain read as running on a backup.
{
  /** a mock raw-only source: `raw` is the outcome of each getRawTxHex, like provider()'s stats */
  const rawOnly = (name, log, { raw = ['ok'], flagged = true } = {}) => {
    let n = 0
    const no = (what) => () => {
      log.push(`${name}:${what}`)
      return Promise.reject(new Error(`${name} serves raw transactions only`))
    }
    return {
      providerName: name,
      rawOnly: true,
      budgetLimited: true,
      ...(flagged ? { backupOnly: true } : {}),
      getRawTxHex: async () => {
        const outcome = raw[Math.min(n++, raw.length - 1)]
        log.push(`${name}:raw-${outcome}`)
        if (outcome === 'ok') return `hex-${name}`
        if (outcome === 'rl') throw Object.assign(new Error(`${name}: rate limited (HTTP 429)`), { rateLimited: true })
        throw new TypeError('Load failed')
      },
      getTipHeight: no('tip'),
      getAddressStats: no('stats'),
      broadcast: no('push'),
    }
  }
  /** a mock regular provider that serves raw transactions too (BlockCypher) */
  const withRaw = (name, log, raw, opts) => {
    const p = provider(name, log, { burstLimited: false, budgetLimited: true, logTip: true, ...opts })
    let n = 0
    p.getRawTxHex = async () => {
      const outcome = raw[Math.min(n++, raw.length - 1)]
      log.push(`${name}:raw-${outcome}`)
      if (outcome === 'ok') return `hex-${name}`
      throw new TypeError('Load failed')
    }
    return p
  }
  {
    const log = []
    const c = client([withRaw('BC', log, ['ok']), provider('BT', log, { logTip: true }), rawOnly('SO', log)])
    const hex = await c.getRawTxHex('t')
    await c.getAddressStats('a')
    check('L1 with the regular providers answering, the raw-only source is never asked: not at start-up, not for raw transactions, not for anything else',
      hex === 'hex-BC' && !log.some((e) => e.startsWith('SO:')), log.join(' '))
  }
  /** Bitcore: no raw endpoint, so it refuses in plain words, asking nothing (bitcore.ts getRawTxHex) */
  const noRaw = (name, log, opts) => {
    const p = provider(name, log, opts)
    p.getRawTxHex = async () => {
      log.push(`${name}:raw-none`)
      throw new Error(`${name}: no raw transaction endpoint`)
    }
    return p
  }
  {
    const log = []
    const c = client([withRaw('BC', log, ['net', 'ok']), noRaw('BT', log, { tip: 'net' }), rawOnly('SO', log)])
    const first = await c.getRawTxHex('t1')
    const m = log.length
    const second = await c.getRawTxHex('t2')
    const readsAsBackup = c.onBackup()
    const asked = log.slice(m).filter((e) => !e.startsWith('BT:')) // Bitcore's refusal sends nothing
    check('L2 once the provider before it fails a raw transaction, it serves it; while that one cools down it is the first asked (Bitcore, which has no endpoint, refuses in plain words and is never cooled down for it); once it has cooled down, that one is asked first again',
      first === 'hex-SO' && second === 'hex-SO' && asked[0] === 'SO:raw-ok' && !asked.some((e) => e.startsWith('BC:')) && log.filter((e) => e === 'BT:raw-none').length === 2, log.join(' '))
    advance(61_000)
    const m2 = log.length
    const third = await c.getRawTxHex('t3')
    check('L2b ...(after the 60 s cooldown)', third === 'hex-BC' && log.slice(m2)[0] === 'BC:raw-ok', log.slice(m2).join(' '))
    check('L3 its answers never make the chain read as running on a backup (polls would slow to 10 minutes), and it is never the provider remembered', readsAsBackup === false && c.activeProvider() !== 'SO')
  }
  {
    const log = []
    const c = client([provider('BC', log, { burstLimited: false, budgetLimited: true, stats: ['net'], push: 'net', tip: 'net' }), rawOnly('SO', log, { flagged: false })])
    const e = await rejects(() => c.getAddressStats('a'))
    const p = await rejects(() => c.broadcast('00'))
    check('L4 with every regular provider down, it is still asked for nothing but raw transactions: a lookup fails in plain words and a broadcast goes nowhere near it (a source that forgets to call itself a backup is one all the same)',
      /Couldn't reach the network data service/.test(e?.message ?? '') && /could not reach any provider/.test(p?.message ?? '') && !log.some((x) => x.startsWith('SO:')), `${e?.message?.slice(0, 40)} | ${log.join(' ')}`)
  }
  {
    const log = []
    const c = client([withRaw('BC', log, ['net']), rawOnly('SO', log, { raw: ['rl', 'ok'] })])
    const e = await rejects(() => c.getRawTxHex('t'))
    check('L5 its 429 is final for the request: asked once, no pause and retry (its allowance is a day\'s)', e !== null && log.filter((x) => x === 'SO:raw-rl').length === 1 && !log.includes('SO:raw-ok'), log.join(' '))
  }
  {
    // Dogecoin's own services: Bitcore lists the coin, BlockCypher has its funding transaction
    const { buildProviders } = await import('../src/lib/api.ts')
    const { BitcoreProvider } = await import('../src/lib/bitcore.ts')
    const { CHAINS } = await import('../src/lib/networks.ts')
    const { clearRawTxCache, txidOfRawHex } = await import('../src/lib/rawtxcache.ts')
    const hex = `01000000${'01'}${'22'.repeat(32)}00000000${'00'}ffffffff${'01'}8813000000000000${'19'}76a914${'11'.repeat(20)}88ac00000000`
    const id = txidOfRawHex(hex)
    const ADDR = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'
    const seen = []
    const realFetch = globalThis.fetch
    clearRawTxCache()
    globalThis.fetch = async (url) => {
      const u = new URL(String(url))
      seen.push(`${u.host}${u.pathname}`)
      if (u.host === 'api.bitcore.io') return new Response(JSON.stringify(u.pathname.endsWith('/block/tip') ? { height: 900 } : [{ mintTxid: id, mintIndex: 0, mintHeight: 100, spentTxid: '', spentHeight: -2, address: ADDR, value: 5_000 }]))
      if (u.host === 'api.blockcypher.com' && u.pathname.includes('/txs/')) return new Response(JSON.stringify({ hash: id, hex }))
      throw new TypeError('Load failed')
    }
    const coins = await onVirtualClock(() => createFailoverClient(buildProviders(CHAINS.doge)).getAddressUtxos(ADDR)).catch((e) => e)
    globalThis.fetch = realFetch
    clearRawTxCache()
    const tips = seen.filter((u) => u.endsWith('/block/tip') || u === 'api.blockcypher.com/v1/doge/main')
    check('L6 the client Dogecoin\'s funding transactions come through asks nobody for a tip: two start-up requests in all, one to each data service (BlockCypher\'s hour counts them)',
      BitcoreProvider.requestGapMs > 0 && coins?.length === 1 && coins[0].rawTxHex === hex && tips.length === 2, coins?.message ?? `${tips.length} tip requests of ${seen.length}`)
  }
}

console.log('\n--- M. a backup\'s hourly allowance (2026-12-22) ---')
// With mempool.space down, one restore of the public test wallet's practice
// account sent blockstream.info 753 requests in 25 s (1 tip, 328 address
// lookups, 209 coin lists, 215 history pages), past the 700 or so an hour it
// gives an IP, for both Bitcoin networks together. Practice Bitcoin is now
// sent at most 400 of them an hour from one page load. Real Bitcoin has no
// such limit of the wallet's own: 450 an hour, tried first, refused payments
// 2.9.1 makes (review 2026-12-23).
/** a data service on esplora's paths, one address of which has 60 transactions: three pages, 25 at a time */
const historyOf60 = (path) => {
  const tx = (k) => ({ txid: k.toString(16).padStart(64, '0'), vin: [], vout: [], fee: 1, status: { confirmed: true, block_height: 1_000 - k, block_time: 1_760_000_000 } })
  const m = /^\/address\/[^/]+\/txs(?:\/chain\/([0-9a-f]{64}))?$/.exec(path)
  if (m === null) return undefined
  const from = m[1] === undefined ? 0 : Number.parseInt(m[1], 16) + 1
  return Array.from({ length: Math.min(25, 60 - from) }, (_, k) => tx(from + k))
}
/** what blockstream.info answers: address lookups, that history, no mempool-style fee page */
const esploraAnswer = (path) => {
  if (path === '/blocks/tip/height') return new Response('100', { status: 200 })
  if (path === '/v1/fees/recommended') return new Response('not found', { status: 404 })
  if (path === '/fee-estimates') return new Response(JSON.stringify({ 1: 3, 3: 2, 6: 1 }), { status: 200 })
  if (/^\/tx\/[0-9a-f]{64}$/.test(path)) return new Response('{}', { status: 200 })
  if (/^\/address\/[^/]+$/.test(path)) {
    return new Response(JSON.stringify({ chain_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 2 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 } }), { status: 200 })
  }
  const page = historyOf60(path)
  return page === undefined ? new Response('no', { status: 404 }) : new Response(JSON.stringify(page), { status: 200 })
}
/** what a read says once the allowance is what stopped it: the wallet's own limit, and how long it can last */
const OWN_LIMIT = /^Couldn't reach the network data service, and its backup has had all the requests this wallet sends it in an hour\. Your coins are safe; try again later \(it can take up to an hour\)\.$/
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { buildProviders } = await import('../src/lib/api.ts')
  const { EsploraProvider } = await import('../src/lib/esplora.ts')
  const bsOf = (id) => CHAINS[id].providers.find((p) => p.name === 'blockstream.info')
  check('M1 practice Bitcoin\'s backup is sent at most 400 requests an hour, and no other provider of any chain has a limit of the wallet\'s own: real Bitcoin\'s backup is the same service',
    bsOf('btc-testnet')?.hourlyAllowance === 400 && bsOf('btc') !== undefined && bsOf('btc').backupOnly === true &&
      Object.values(CHAINS).flatMap((c) => c.providers.filter((p) => p.hourlyAllowance !== undefined).map((p) => `${c.id}:${p.name}`)).join() === 'btc-testnet:blockstream.info')
  const builtMain = buildProviders(CHAINS.btc).at(-1)
  const builtTest = buildProviders(CHAINS['btc-testnet']).at(-1)
  check('M1b the providers built from the specs carry it',
    builtMain?.providerName === 'blockstream.info' && builtMain.hourlyAllowance === undefined &&
      builtTest?.providerName === 'blockstream.info' && builtTest.hourlyAllowance === 400)
  check('M1c it is a backup\'s: the start-up probe asks regular providers alone (H1, H2), and counts nothing',
    bsOf('btc-testnet')?.backupOnly === true)
  check('M1d both lists read that service\'s histories by its own page, 25 transactions: with a larger figure a full page reads as the last, and the list is cut short with nothing said',
    bsOf('btc')?.pageSize === 25 && bsOf('btc-testnet')?.pageSize === 25)

  /** a regular provider that is down, and a backup with an hourly allowance */
  const downAndBackup = (log, allowance = 5) => [
    provider('P1', log, { tip: 'net', stats: ['net'], push: 'net' }),
    provider('BK', log, { backupOnly: true, budgetLimited: true, hourlyAllowance: allowance }),
  ]
  const servedBy = (log, name) => log.filter((e) => e === `${name}:ok`).length
  {
    const log = []
    const c = client(downAndBackup(log))
    const froms = []
    for (let k = 0; k < 5; k++) froms.push((await c.getAddressStats('a')).from)
    check('M2 with the regular provider down, the backup answers five lookups, its allowance',
      froms.every((f) => f === 'BK') && servedBy(log, 'BK') === 5, froms.join(','))
    const m = log.length
    const { ms, err } = await timed(() => c.getAddressStats('a'))
    check('M2b the sixth fails at once, sending the backup nothing, in words of its own: whose limit it is, that the coins are safe (scanner.ts passes such a message on as it is), and that it can last an hour',
      OWN_LIMIT.test(err?.message ?? '') && /coins are safe/i.test(err?.message ?? '') && !log.slice(m).some((e) => e.startsWith('BK:')) && ms < 500,
      `${err?.message} | ${log.slice(m).join(' ')} | ${ms} ms`)
  }
  {
    const log = []
    const c = client(downAndBackup(log, 2))
    await c.getAddressStats('a')
    await c.getAddressStats('a')
    const before = c.onBackup()
    const spent = await rejects(() => c.getAddressStats('a'))
    {
      const form = (name) => readFileSync(`src/components/${name}.tsx`, 'utf8')
      const cause = (what) => `a network data service is busy or at its hourly limit — so this ${what} can't be built yet. Your coins are safe; try again in a few minutes. It can take up to an hour."`
      check('M2f a form it stops says how long it can last too: a send, a MAX send and a swap some coin of which could not be read',
        form('SendModal').includes(cause('send')) && form('XSwapModal').includes(cause('swap')) && form('SendModal').includes('so a MAX send could leave some behind. Try again in a few minutes; it can take up to an hour."'))
    }
    check('M2d a spent allowance leaves the chain on its backup: App goes on checking it every ten minutes, not every one',
      before === true && OWN_LIMIT.test(spent?.message ?? '') && c.onBackup() === true, `${before} → ${c.onBackup()}`)
  }
  {
    // a request that got no answer was sent all the same
    const log = []
    const c = client([provider('P1', log, { tip: 'net', stats: ['net'], push: 'net' }), provider('BK', log, { backupOnly: true, budgetLimited: true, hourlyAllowance: 3, stats: ['net'], push: 'net' })])
    for (let k = 0; k < 12; k++) await rejects(() => c.getAddressStats('a'))
    const reads = log.filter((e) => e === 'BK:net').length
    const log2 = []
    const c2 = client([provider('P1', log2, { tip: 'net', stats: ['net'], push: 'net' }), provider('BK', log2, { backupOnly: true, budgetLimited: true, hourlyAllowance: 2, push: 'net' })])
    await rejects(() => c2.broadcast('00'))
    await rejects(() => c2.broadcast('00'))
    const after = await rejects(() => c2.getAddressStats('a'))
    check('M2e requests the backup never answered count like any other, a broadcast\'s too: twelve failing lookups send it its allowance of three',
      reads === 3 && OWN_LIMIT.test(after?.message ?? '') && servedBy(log2, 'BK') === 0, `${reads} sent of three; after two broadcasts of two: ${after?.message?.slice(0, 40)}`)
  }
  {
    const log = []
    const c = client(downAndBackup(log))
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => c.getAddressStats('a')))
    const served = results.filter((r) => r.status === 'fulfilled').length
    check('M2c twelve lookups at once (a scan sends eight): exactly five reach the backup, and the rest fail',
      served === 5 && servedBy(log, 'BK') === 5, `${served} answered, ${servedBy(log, 'BK')} sent to the backup`)
  }
  {
    const log = []
    const c = client(downAndBackup(log))
    for (let k = 0; k < 5; k++) await c.getAddressStats('a')
    advance(59 * 60_000)
    const m = log.length
    const late = await rejects(() => c.getAddressStats('a'))
    check('M3 59 minutes later it is still spent: the lookup fails in the same words and nothing is sent to it',
      OWN_LIMIT.test(late?.message ?? '') && !log.slice(m).some((e) => e.startsWith('BK:')), `${late?.message?.slice(0, 60)} | ${log.slice(m).join(' ')}`)
    advance(61_000)
    let v
    const e = await rejects(async () => (v = await c.getAddressStats('a')))
    check('M3b an hour after they went out, those requests count no more: it answers again',
      e === null && v?.from === 'BK', e?.message)
  }
  {
    // The hour rolls half a minute after a refusal, inside the regular
    // provider's cooldown: a backup marked down by the refusal would come
    // after it.
    const log = []
    const c = client(downAndBackup(log, 2))
    await c.getAddressStats('a')
    await c.getAddressStats('a')
    advance(3_600_000 - 30_000)
    await rejects(() => c.getAddressStats('a'))
    advance(31_000)
    const m = log.length
    const e = await rejects(() => c.getAddressStats('a'))
    check('M3c a spent allowance doesn\'t mark the backup down: half a minute after a refusal, the hour rolled, it is asked at once',
      e === null && log.slice(m).join(' ') === 'BK:ok', log.slice(m).join(' '))
  }
  {
    const log = []
    const c = client(downAndBackup(log))
    for (let k = 0; k < 5; k++) await c.getAddressStats('a')
    advance(-2 * 3_600_000)
    let v
    const e = await rejects(async () => (v = await c.getAddressStats('a')))
    advance(2 * 3_600_000)
    check('M4 a clock set back past them frees the allowance early: requests dated ahead of the clock count no more',
      e === null && v?.from === 'BK', e?.message)
  }
  {
    // two requests half an hour apart, then the clock set back by ten minutes
    const log = []
    const c = client(downAndBackup(log, 2))
    await c.getAddressStats('a')
    advance(30 * 60_000)
    await c.getAddressStats('a')
    advance(20 * 60_000) // 50 minutes after the first, 20 after the second
    advance(-10 * 60_000) // the clock is put back
    advance(15 * 60_000) // an hour and five minutes after the first, which the clock calls 55
    const held = await rejects(() => c.getAddressStats('a'))
    advance(6 * 60_000)
    const freed = await rejects(() => c.getAddressStats('a'))
    advance(-61 * 60_000)
    check('M4b set back by less than a request\'s age, the clock holds that request by as much longer, and no more',
      held !== null && freed === null, `${held === null ? 'answered' : 'refused'} at 65 minutes, ${freed === null ? 'answered' : 'refused'} at 71`)
  }
  {
    const log = []
    const [p1, bk] = downAndBackup(log, 4)
    const a = client([p1, bk])
    const b = client([provider('P2', log, { tip: 'net', stats: ['net'] }), bk])
    for (let k = 0; k < 3; k++) await a.getAddressStats('a')
    const fromB = []
    for (let k = 0; k < 2; k++) fromB.push((await rejects(() => b.getAddressStats('a'))) === null ? 'ok' : 'refused')
    check('M5 two clients over one provider spend one allowance (Bitcore\'s borrowed raw transactions go through a client of their own)',
      servedBy(log, 'BK') === 4 && fromB.join() === 'ok,refused', `${fromB.join()} | ${servedBy(log, 'BK')} sent to the backup`)
  }
  {
    const log = []
    const c = client(downAndBackup(log, 2))
    await c.getAddressStats('a')
    await c.getAddressStats('a')
    let txid
    const pushErr = await rejects(async () => (txid = await c.broadcast('00')))
    check('M6 a broadcast still goes to a backup whose allowance is spent: a send is the user\'s own, and rare',
      pushErr === null && txid === 'txid-BK', pushErr?.message ?? log.join(' '))
    const log2 = []
    const c2 = client(downAndBackup(log2, 2))
    await c2.broadcast('00')
    await c2.getAddressStats('a')
    const third = await rejects(() => c2.getAddressStats('a'))
    check('M6b ...and counts toward it: after a broadcast and one lookup, an allowance of two is spent',
      third !== null && servedBy(log2, 'BK') === 1 && log2.filter((e) => e === 'BK:push-ok').length === 1, log2.join(' '))
  }
  {
    // The double-pay guard asks whether an earlier send went out. Unanswered,
    // a retry can't learn that it did (review 2026-12-23).
    const log = []
    const c = client(downAndBackup(log, 1))
    await c.getAddressStats('a')
    const m = log.length
    let seen
    const e = await rejects(async () => (seen = await c.txSeen('t')))
    check('M6c so does the double-pay guard\'s question whether an earlier send went out: never passed over',
      e === null && seen === true && log.slice(m).includes('BK:seen'), e?.message ?? log.slice(m).join(' '))
    const log2 = []
    const c2 = client(downAndBackup(log2, 2))
    await c2.txSeen('t')
    await c2.getAddressStats('a')
    const third = await rejects(() => c2.getAddressStats('a'))
    check('M6d ...and counts: after that question and one lookup, an allowance of two is spent',
      third !== null && servedBy(log2, 'BK') === 1 && log2.filter((x) => x === 'BK:seen').length === 1, log2.join(' '))
  }
  {
    const log = []
    const c = client([
      provider('P1', log, { tip: 'net', stats: ['net'] }),
      provider('B1', log, { backupOnly: true, budgetLimited: true, hourlyAllowance: 1 }),
      provider('B2', log, { backupOnly: true }),
    ])
    const one = (await c.getAddressStats('a')).from
    const two = (await c.getAddressStats('a')).from
    check('M7 once one backup has had its allowance, the next backup in the list serves (Litecoin\'s order: Bitcore, then BlockCypher)',
      one === 'B1' && two === 'B2', `${one}, ${two}`)
  }
  {
    // A regular host that hangs costs its 10 s deadline each time it is asked.
    // Asked again for every lookup the spent backup couldn't serve, a scan of
    // 70 used addresses took over three minutes (review 2026-12-23).
    const log = []
    const c = client([
      provider('P1', log, { tip: 'net', stats: (n) => (n === 0 ? 'timeout' : 'ok') }),
      provider('BK', log, { backupOnly: true, budgetLimited: true, hourlyAllowance: 2 }),
    ])
    await c.getAddressStats('a')
    await c.getAddressStats('a')
    const m = log.length
    const during = await Promise.all(Array.from({ length: 6 }, () => rejects(() => c.getAddressStats('a'))))
    check('M8 with the allowance spent, a regular host that has just failed isn\'t asked again for every lookup: they fail at once, and nothing is sent to either',
      during.every((e) => OWN_LIMIT.test(e?.message ?? '')) && log.length === m, log.slice(m).join(' ') || 'nothing sent')
    advance(61_000)
    let v
    const e = await rejects(async () => (v = await c.getAddressStats('a')))
    check('M8b ...once its minute is up it is asked first, as ever, and serves',
      e === null && v?.from === 'P1' && log.slice(m).join(' ') === 'P1:ok', e?.message ?? log.slice(m).join(' '))
  }
  {
    const { getClient } = await import('../src/lib/api.ts')
    check('M11 the wallet asks each chain through one client for the whole page (getClient): the count, the pauses and "on its backup" live in it',
      Object.values(CHAINS).length >= 4 && Object.values(CHAINS).every((c) => getClient(c) === getClient(c)))
  }
  // From here on the real esplora provider, over a scripted network.
  const realFetch = globalThis.fetch
  const sent = []
  const scripted = (base, answer) => {
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (!u.startsWith(base)) throw new TypeError('Load failed')
      sent.push(u)
      return answer(u.slice(base.length))
    }
  }
  const HOST = 'https://backup.invalid/api'
  const backupOf = (hourlyAllowance) => new EsploraProvider({ name: 'BK', kind: 'esplora', base: HOST, pageSize: 25, backupOnly: true, budgetLimited: true, hourlyAllowance }, {})
  // the mock has no history or fee calls: asked for one, it is a host that is down
  const downHost = { providerName: 'down', getTipHeight: async () => { throw new TypeError('Load failed') } }
  for (const name of ['getAddressStats', 'getAddressUtxos', 'getAddressTxs', 'getFeeOptions', 'txSeen']) downHost[name] = async () => { throw new TypeError('Load failed') }
  const paged = (allowance) => client([downHost, backupOf(allowance)])
  try {
    scripted(HOST, esploraAnswer)
    {
      sent.length = 0
      const c = paged(7)
      const rows = (await c.getAddressTxs('busy')).length
      await c.getAddressTxs('busy')
      const more = await rejects(() => c.getAddressStats('a'))
      const spent = await rejects(() => c.getAddressStats('a'))
      check('M9 every request counts, a history\'s further pages included: two histories of three pages and one lookup use up an allowance of seven',
        rows === 60 && more === null && OWN_LIMIT.test(spent?.message ?? '') && sent.length === 7, `${rows} rows, ${sent.length} sent`)
    }
    {
      sent.length = 0
      const c = paged(2)
      const cut = await rejects(() => c.getAddressTxs('busy'))
      check('M9b a history the allowance runs out in the middle of fails there, with nothing more sent: never a list cut short as if it were whole',
        OWN_LIMIT.test(cut?.message ?? '') && sent.length === 2, `${sent.length} sent; ${cut?.message?.slice(0, 50)}`)
      sent.length = 0
      const both = paged(4)
      const two = await Promise.allSettled([both.getAddressTxs('one'), both.getAddressTxs('two')])
      check('M9c two at once send no more than it between them',
        sent.length === 4 && two.some((r) => r.status === 'rejected'), `${sent.length} sent of an allowance of four`)
    }
    {
      sent.length = 0
      const none = await rejects(() => paged(1).getFeeOptions())
      const one = sent.length
      sent.length = 0
      const c = paged(2)
      const fees = await rejects(() => c.getFeeOptions())
      const spent = await rejects(() => c.getAddressStats('a'))
      check('M9d so does the second request of a fee estimate (the page the host doesn\'t have, then its own)',
        OWN_LIMIT.test(none?.message ?? '') && one === 1 && fees === null && sent.length === 2 && OWN_LIMIT.test(spent?.message ?? ''), `${one}; ${sent.length} sent`)
    }
    {
      // The real provider lists behind a scripted network: every mempool
      // instance refuses at network level, blockstream.info answers.
      sent.length = 0
      scripted('https://blockstream.info/', (path) => esploraAnswer(path.replace(/^testnet4\/api|^api/, '')))
      const lookups = async (c, n) => {
        const out = { ok: 0, refused: 0 }
        for (let k = 0; k < n; k++) out[(await rejects(() => c.getAddressStats(`addr${k}`))) === null ? 'ok' : 'refused']++
        return out
      }
      const practice = await lookups(createFailoverClient(buildProviders(CHAINS['btc-testnet']), undefined, TUNING), 401)
      const practiceSent = sent.filter((u) => u.startsWith('https://blockstream.info/testnet4/api/')).length
      const real = await lookups(createFailoverClient(buildProviders(CHAINS.btc), undefined, TUNING), 900)
      const realSent = sent.filter((u) => u.startsWith('https://blockstream.info/api/')).length
      check('M10 the real lists, mempool.space down: practice Bitcoin\'s backup answers 400 lookups and refuses the 401st without sending it',
        practice.ok === 400 && practice.refused === 1 && practiceSent === 400, `${JSON.stringify(practice)}, ${practiceSent} sent`)
      check('M10b ...and real Bitcoin\'s, all three mempool instances down, is asked for as long as it answers: the wallet refuses none of 900 lookups by its own count, practice\'s spent or not',
        real.ok === 900 && real.refused === 0 && realSent === 900, `${JSON.stringify(real)}, ${realSent} sent`)
    }
  } finally {
    globalThis.fetch = realFetch
  }
}

console.log('\n--- N. a lookup nobody waits for any more (2.9.2) ---')
// A scan asks, before every request, whether anyone still wants its result
// (scanner.ts): the question travels with each lookup. Asked only between
// addresses, eight lookups of a stopped scan went on asking a refusing
// mempool.space 40 times over 30 s, and a Dogecoin address with 80 coins sent
// BlockCypher 80 requests more (review 2026-12-23).
{
  const { EsploraProvider } = await import('../src/lib/esplora.ts')
  const { BitcoreProvider } = await import('../src/lib/bitcore.ts')
  const { BlockcypherProvider } = await import('../src/lib/blockcypher.ts')
  const { clearRawTxCache, txidOfRawHex } = await import('../src/lib/rawtxcache.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { buildProviders } = await import('../src/lib/api.ts')
  const { ScanStopped } = await import('../src/lib/scanner.ts')
  /** a caller's question, and the switch that turns its answer: with the scanner's own error, whose words must not read as a network failure ("aborted", "timed out") */
  const asking = () => {
    const q = { on: true, stop: new ScanStopped(), asked: 0 }
    q.before = () => {
      q.asked++
      if (!q.on) throw q.stop
    }
    return q
  }
  {
    const log = []
    const c = client([provider('P1', log)])
    await c.getAddressStats('a')
    const m = log.length
    const q = asking()
    q.on = false
    // only getAddressStats exists on the mock: the others would fail in their own words, had they been sent
    const ends = []
    for (const ask of [
      (b) => c.getAddressStats('a', b), (b) => c.getAddressUtxos('a', undefined, b), (b) => c.getAddressTxs('a', b),
      (b) => c.getTipHeight(b), (b) => c.getFeeOptions(b),
    ]) ends.push((await rejects(() => ask(q.before))) === q.stop)
    check('N1 every read a scan makes asks before its first request, on a client that has chosen its service: unwanted, it sends nothing and ends with what the question threw',
      ends.length === 5 && ends.every(Boolean) && log.length === m, `${ends.filter(Boolean).length} of 5; ${log.slice(m).join(' ') || 'nothing sent'}`)
  }
  {
    const log = []
    const q = asking()
    const c = client([provider('P1', log, { stats: ['ok', 'rl', 'ok'] })])
    await c.getAddressStats('a')
    const going = rejects(() => c.getAddressStats('a', q.before))
    await new Promise((r) => setTimeout(r, 5)) // inside the 20 ms pause
    q.on = false
    const end = await going
    await new Promise((r) => setTimeout(r, 60))
    check('N2 a stop during a rate limit\'s pause: the retry it was waiting for is never sent',
      end === q.stop && log.join(' ') === 'P1:ok P1:rl', log.join(' '))
    const log2 = []
    const q2 = asking()
    const c2 = client([provider('P1', log2, { stats: ['ok', 'rl', 'ok'] })])
    await c2.getAddressStats('a')
    const v = await c2.getAddressStats('a', q2.before)
    check('N2b control: one still wanted after the pause is retried and answered, asked before each of its two requests',
      v.from === 'P1' && log2.join(' ') === 'P1:ok P1:rl P1:ok' && q2.asked >= 2, `${log2.join(' ')}, asked ${q2.asked} times`)
  }
  {
    const log = []
    const q = asking()
    const c = client([provider('P1', log, { stats: () => ((q.on = false), 'net') }), provider('BK', log, { backupOnly: true })])
    const end = await rejects(() => c.getAddressStats('a', q.before))
    check('N3 a stop while a request is out that then fails: no other provider is asked', end === q.stop && log.join(' ') === 'P1:net', log.join(' '))
  }
  {
    const log = []
    const q = asking()
    const end = await rejects(() => client([provider('P1', log, { stats: () => ((q.on = false), 'http') })]).getAddressStats('a', q.before))
    check('N3b ...and with no other left to ask, it ends as stopped, not as failed', end === q.stop && log.join(' ') === 'P1:http', `${end?.message} | ${log.join(' ')}`)
  }
  {
    // eight tries are the most one read makes; the question is asked before each, and once more after the last
    const log = []
    let tries = 0
    const q = asking()
    const c = client([provider('P1', log, { stats: () => ((q.on = ++tries < 8), 'rl') })])
    const end = await rejects(() => c.getAddressStats('a', q.before))
    check('N3c ...nor when it was the last of the eight tries a read makes', end === q.stop && log.length === 8, `${log.length} tries; ${end?.message}`)
  }
  const realFetch = globalThis.fetch
  const gap = BitcoreProvider.requestGapMs
  BitcoreProvider.requestGapMs = 0
  const sent = []
  /** answers by path, and turns the question off as the nth request leaves */
  const network = (base, answer, q, n) => {
    sent.length = 0
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (!u.startsWith(base)) throw new TypeError('Load failed')
      sent.push(u.slice(base.length))
      if (sent.length === n) q.on = false
      return answer(u.slice(base.length))
    }
  }
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status })
  try {
    {
      const HOST = 'https://esplora.invalid/api'
      const spec = { name: 'ES', kind: 'esplora', base: HOST, pageSize: 25 }
      const log = []
      const c = client([new EsploraProvider(spec, {}), provider('BK', log, { backupOnly: true })])
      const q = asking()
      network(HOST, esploraAnswer, q, 1)
      const end = await rejects(() => c.getAddressTxs('busy', q.before))
      const pages = sent.length
      sent.length = 0
      const next = await rejects(() => c.getAddressStats('a'))
      check('N4 esplora: a history stops at its next page, and the stop marks no host down: the next lookup goes to the same one, not the backup',
        end === q.stop && pages === 1 && next === null && sent.length === 1 && log.length === 0 && c.onBackup() === false, `${pages} page(s) of three; then ${sent.length} sent, backup ${log.length}`)
      const q2 = asking()
      network(HOST, esploraAnswer, q2, 1)
      const fees = await rejects(() => client([new EsploraProvider(spec, {})]).getFeeOptions(q2.before))
      check('N4b ...and a fee estimate before its second page', fees === q2.stop && sent.length === 1, sent.join(' '))
    }
    // two coins of one address, each with a funding transaction of its own
    const hexOf = (k) => `01000000${'00'.repeat(20)}${k.toString(16).padStart(8, '0')}00000000`
    const funds = [1, 2].map((k) => ({ hex: hexOf(k), id: txidOfRawHex(hexOf(k)) }))
    const ADDR = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'
    const coin = (f, k) => ({ mintTxid: f.id, mintIndex: k, mintHeight: 100 + k, spentTxid: '', spentHeight: -2, address: ADDR, value: 5_000 })
    {
      const LTC = CHAINS.ltc
      const BASE = 'https://api.bitcore.io/api/LTC/mainnet'
      const spec = LTC.providers.find((p) => p.kind === 'bitcore')
      const answer = (path) => {
        if (/^\/fee\/\d+$/.test(path)) return json({ feerate: 0.00002 })
        if (/^\/tx\/[0-9a-f]{64}\/populated$/.test(path)) return json({ error: 'gone' }, 404) // left out of the list, and the walk goes on
        return json(funds.map(coin))
      }
      const runs = {}
      for (const [name, ask, all] of [
        ['a used address\'s balance', (c, b) => c.getAddressStats(ADDR, b), 2],
        ['its transactions', (c, b) => c.getAddressTxs(ADDR, b), 3],
        ['fee estimates', (c, b) => c.getFeeOptions(b), 3],
      ]) {
        const whole = asking()
        network(BASE, answer, whole, 99)
        await ask(client([new BitcoreProvider(spec, LTC)]), whole.before)
        const full = sent.length
        const ends = []
        for (let n = 1; n < all; n++) {
          const q = asking()
          network(BASE, answer, q, n)
          const end = await rejects(() => ask(client([new BitcoreProvider(spec, LTC)]), q.before))
          ends.push(end === q.stop && sent.length === n)
        }
        runs[name] = full === all && ends.every(Boolean)
      }
      check('N5 Bitcore: a used address\'s second request, each transaction and each fee estimate: stopped after any of them, the next is never sent',
        Object.values(runs).every(Boolean) && Object.keys(runs).length === 3, JSON.stringify(runs))
    }
    {
      const DOGE = CHAINS.doge
      const BASE = 'https://api.bitcore.io/api/DOGE/mainnet'
      const spec = DOGE.providers.find((p) => p.kind === 'bitcore')
      const q = asking()
      const asked = []
      const raw = async (txid) => {
        asked.push(txid)
        if (asked.length === 1) q.on = false
        return funds.find((f) => f.id === txid).hex
      }
      clearRawTxCache()
      network(BASE, () => json(funds.map(coin)), q, 99)
      const end = await rejects(() => client([new BitcoreProvider(spec, DOGE, raw)]).getAddressUtxos(ADDR, undefined, q.before))
      check('N5b ...and each funding transaction Dogecoin\'s coins need: stopped after the first, the second isn\'t asked for, and it ends as stopped, not as "unavailable right now"',
        end === q.stop && asked.length === 1, `${asked.length} asked for of 2; ${end?.message}`)
      clearRawTxCache()
      const own = asking()
      own.on = false
      const straight = await rejects(() => new BitcoreProvider(spec, DOGE, raw).getAddressUtxos(ADDR, undefined, own.before))
      check('N5c ...from Bitcore itself too: what the question threw, not the failure of the other source its funding transactions come from', straight === own.stop, String(straight?.message))

      // The wallet's own list: Bitcore's funding transactions come through a
      // client of their own (api.ts buildProviders). Without the question, that
      // client went on from BlockCypher to SoChain after a lock (review
      // 2026-12-23).
      const spk = `76a914${'11'.repeat(20)}88ac`
      const bodies = `01000000${'01'}${'22'.repeat(32)}00000000${'00'}ffffffff${'01'}8813000000000000${'19'}${spk}00000000`
      const fund = { hex: bodies, id: txidOfRawHex(bodies) }
      const { SochainProvider } = await import('../src/lib/sochain.ts')
      const sochainGap = SochainProvider.requestGapMs
      SochainProvider.requestGapMs = 0
      try {
        const run = async (leaves) => {
          clearRawTxCache()
          const q2 = asking()
          const hosts = []
          let after = 0
          globalThis.fetch = async (url) => {
            const u = new URL(String(url))
            hosts.push(u.host)
            if (!q2.on) after++
            if (u.host === 'api.bitcore.io') return json(u.pathname.endsWith('/block/tip') ? { height: 900 } : [{ ...coin(fund, 0), mintTxid: fund.id }])
            if (u.host === 'api.blockcypher.com' && u.pathname.includes('/txs/')) {
              if (leaves) q2.on = false
              return json({ error: 'Limits reached.' }, 429)
            }
            throw new TypeError('Load failed')
          }
          const e = await rejects(() => createFailoverClient(buildProviders(DOGE), undefined, TUNING).getAddressUtxos(ADDR, undefined, q2.before))
          return { stopped: e === q2.stop, after, sochain: hosts.filter((h) => /sochain|chain\.so/.test(h)).length }
        }
        const left = await run(true)
        const wanted = await run(false)
        check('N5d ...and from the client of its own that Dogecoin\'s funding transactions come through: stopped while BlockCypher is asked for one and refuses, SoChain isn\'t asked; control: one still wanted asks it',
          left.stopped === true && left.after === 0 && left.sochain === 0 && wanted.stopped === false && wanted.sochain === 1, `${left.after} sent after the stop; ${wanted.sochain} to SoChain when still wanted`)
      } finally {
        SochainProvider.requestGapMs = sochainGap
        clearRawTxCache()
      }
    }
    {
      const DOGE = CHAINS.doge
      const BASE = 'https://api.blockcypher.com/v1/doge/main'
      const spec = DOGE.providers.find((p) => p.kind === 'blockcypher')
      const answer = (path) => {
        const m = /^\/txs\/([0-9a-f]{64})\?includeHex=true$/.exec(path)
        if (m !== null) return json({ hash: m[1], hex: funds.find((f) => f.id === m[1]).hex })
        if (path.includes('/full?')) return json({ txs: [{ hash: 'aa'.repeat(32), block_height: 90, inputs: [], outputs: [] }], hasMore: true })
        return json({ txrefs: funds.map((f, k) => ({ tx_hash: f.id, tx_output_n: k, value: 5_000 })) })
      }
      clearRawTxCache()
      const coins = asking()
      network(BASE, answer, coins, 2) // the coin list, then the first funding transaction
      const end = await rejects(() => client([new BlockcypherProvider(spec, DOGE)]).getAddressUtxos(ADDR, undefined, coins.before))
      const coinsSent = sent.length
      const rows = asking()
      network(BASE, answer, rows, 1)
      const end2 = await rejects(() => client([new BlockcypherProvider(spec, DOGE)]).getAddressTxs(ADDR, rows.before))
      check('N6 BlockCypher: a coin\'s funding transaction, and a history\'s second page',
        end === coins.stop && coinsSent === 2 && end2 === rows.stop && sent.length === 1, `${coinsSent} of 3 sent; ${sent.length} of 2 sent`)
      clearRawTxCache()
      const many = Array.from({ length: 70 }, (_, k) => ({ hash: (k + 1).toString(16).padStart(64, '0'), block_height: 1000 - k, confirmed: '2026-12-01T00:00:00Z', fees: 1, inputs: [], outputs: [{ value: 5, addresses: [ADDR], script: '00' }] }))
      const whole = asking()
      network(BASE, (path) => {
        const below = Number(new URLSearchParams(path.split('?')[1]).get('before') ?? Infinity)
        const from = many.filter((t) => t.block_height < below)
        return json({ txs: from.slice(0, 50), hasMore: from.length > 50 })
      }, whole, 99)
      const list = await client([new BlockcypherProvider(spec, DOGE)]).getAddressTxs(ADDR, whole.before)
      check('N6b ...and one still wanted is read to its end: the second page asks for what is below the first one\'s oldest block, and every transaction is listed once',
        sent.length === 2 && /[?&]before=951(&|$)/.test(sent[1]) && list.length === 70 && new Set(list.map((t) => t.txid)).size === 70, `${sent[1]}; ${list.length} listed`)
    }
  } finally {
    globalThis.fetch = realFetch
    BitcoreProvider.requestGapMs = gap
  }
}

console.log('--- O. the device\'s clock put back while the wallet is open (2.9.3) ---')
{
  // The app's own pauses (1.5, 4, then 8 s) and wait limit (30 s): no tuning.
  const appClient = (providers) => createFailoverClient(providers)
  /** One lookup: what it gave, what it asked, and how long it took. */
  const lookup = async (c, log, clock) => {
    const from = log.length
    const t0 = clock.elapsed()
    let value
    const err = await rejects(async () => (value = await c.getAddressStats('a')))
    return { asked: log.slice(from).join(' '), took: clock.elapsed() - t0, from: value?.from ?? null, error: err?.message ?? null }
  }
  // A service that refused for as long as one lookup lasts: 8 tries at most, the last pause 8 s.
  const refusedAll = async (clock, change, more = 0) => {
    const log = []
    let refusals = Infinity
    const c = appClient([provider('P1', log, { stats: () => (refusals-- > 0 ? 'rl' : 'ok') })])
    const first = await lookup(c, log, clock)
    refusals = more
    clock.put(change)
    return { first, next: await lookup(c, log, clock) }
  }
  const back = await onVirtualClock((clock) => refusedAll(clock, -HALF_HOUR))
  check('O1 a rate-limit pause dated before the clock was put back half an hour is over: the next lookup asks at once, and is served. It failed without asking, "All providers failed for getAddressStats: undefined", until the clock caught up',
    back.first.error !== null && back.next.from === 'P1' && back.next.asked === 'P1:ok' && back.next.took === 0, JSON.stringify(back.next))
  const steady = await onVirtualClock((clock) => refusedAll(clock, 0))
  check('O1b ...and with the clock left alone, the same lookup waits out what is left of the pause (8 s)',
    steady.next.from === 'P1' && steady.next.asked === 'P1:ok' && steady.next.took === 8_000, JSON.stringify(steady.next))
  const again = await onVirtualClock((clock) => refusedAll(clock, -HALF_HOUR, 1))
  check('O1c ...and a service that refuses again after the change is paused again, by the clock as it now reads: nothing is sent for 8 s',
    again.next.from === 'P1' && again.next.asked === 'P1:rl P1:ok' && again.next.took === 8_000, JSON.stringify(again.next))
  const changes = [-1_000, -20_000, -5 * 60_000]
  const paused = []
  for (const change of changes) paused.push((await onVirtualClock((clock) => refusedAll(clock, change))).next)
  check('O1d ...whether by a second, by twenty or by five minutes: whatever it is, the pause would now last longer than any can',
    paused.every((p) => p.asked === 'P1:ok' && p.took === 0), JSON.stringify(paused))
  const alittle = await onVirtualClock(async (clock) => {
    const log = []
    const at = []
    log.times = { push: () => at.push(clock.elapsed()) }
    const c = appClient([provider('P1', log, { stats: ['ok', 'rl', 'ok'] })])
    await c.getAddressStats('a')
    const refused = c.getAddressStats('a')
    await new Promise((r) => setTimeout(r, 500))
    clock.put(-2_000) // a correction of two seconds, 0.5 s into the first pause (1.5 s)
    const during = c.getAddressStats('a')
    await Promise.all([refused, during])
    return at
  })
  check('O2 put back by two seconds during a pause, no lookup waits longer than the longest pause (8 s): both go on once the clock is past it, 3.5 s in',
    alittle.join(' ') === '0 0 3500 3500', `sent at ${alittle.join(', ')} ms`)

  // Practice Bitcoin's shape: one regular host, and a backup with an allowance for the hour.
  const backed = (log, stats, tip = 'ok') => appClient([
    provider('P1', log, { tip, stats }),
    provider('BK', log, { backupOnly: true, budgetLimited: true, hourlyAllowance: 400 }),
  ])
  const cooled = (change) => onVirtualClock(async (clock) => {
    const log = []
    const c = backed(log, ['net', 'ok'], 'net')
    const first = await lookup(c, log, clock)
    clock.put(change)
    return { first, next: await lookup(c, log, clock) }
  })
  const down = await cooled(-HALF_HOUR)
  const stillDown = await cooled(0)
  check('O3 a cooldown dated before the change is over too: the regular host is asked again, and serves, and its backup\'s allowance is left alone (on practice Bitcoin mempool.space went unasked, and three full refreshes spent the backup\'s 400)',
    down.first.asked === 'P1:net BK:ok' && down.next.asked === 'P1:ok' && down.next.from === 'P1', JSON.stringify(down.next))
  check('O3b ...while a host that has just failed, with the clock left alone, is still passed over for its minute',
    stillDown.next.asked === 'BK:ok', JSON.stringify(stillDown.next))
  const cooling = []
  for (const change of [-1_000, -90_000, -15 * 60_000]) cooling.push((await cooled(change)).next)
  check('O3c ...and a cooldown put past its minute by a second, by a minute and a half or by a quarter of an hour is over as well',
    cooling.every((c) => c.asked === 'P1:ok'), JSON.stringify(cooling))

  const died = (change) => onVirtualClock(async (clock) => {
    const log = []
    const c = backed(log, ['ok', 'net'])
    await lookup(c, log, clock)
    clock.put(change)
    return lookup(c, log, clock)
  })
  const deadAfter = await died(-HALF_HOUR)
  const deadBefore = await died(0)
  check('O4 a host that answered before the change and is dead after it is passed over at once, for its backup: that last answer, dated ahead, read as "it answered just now", so its silence passed for a rate limit and every lookup waited 30 s for it',
    deadAfter.asked === 'P1:net BK:ok' && deadAfter.took === 0 && deadAfter.from === 'BK', JSON.stringify(deadAfter))
  check('O4b ...while one that did answer just now is waited for, as ever (a browser shows a rate limit as silence)',
    /^P1:net P1:net/.test(deadBefore.asked) && deadBefore.took > 0, JSON.stringify(deadBefore))

  const nudged = await died(-2_000)
  check('O4c ...the clock put right by two seconds in between, too, as a device does all the time',
    nudged.asked === deadBefore.asked && nudged.took === deadBefore.took, JSON.stringify(nudged))
  const byMore = await died(-40_000)
  check('O4d ...and from half a minute on it is a change: put back by forty seconds, the dead host is passed over at once',
    byMore.asked === 'P1:net BK:ok' && byMore.took === 0, JSON.stringify(byMore))

  // Eight lookups out: seven are refused at once, the eighth is answered 200 ms later.
  const sent = await onVirtualClock(async (clock) => {
    const at = []
    let n = 0
    const P1 = {
      providerName: 'P1', burstLimited: true, getTipHeight: async () => 100,
      getAddressStats: async () => {
        at.push(clock.elapsed())
        const k = n++
        if (k >= 1 && k <= 7) throw Object.assign(new Error('P1: rate limited (HTTP 429)'), { rateLimited: true })
        if (k === 8) await new Promise((r) => setTimeout(r, 200))
        return { ...STATS, from: 'P1' }
      },
    }
    const c = appClient([P1])
    await c.getAddressStats('a')
    const eight = Array.from({ length: 8 }, () => c.getAddressStats('a'))
    await eight[7]
    const next = c.getAddressStats('a')
    await Promise.all([...eight, next])
    return at
  })
  check('O5 one success never ends a pause: with eight lookups out and seven refused, the eighth\'s answer 200 ms later sends nothing; the seven and a new one go on when the 1.5 s are up',
    sent.join(' ') === [0, ...Array(8).fill(0), ...Array(8).fill(1_500)].join(' '), `sent at ${sent.join(', ')} ms`)

  // Put forward: a lookup waiting for a pause to end finds it over by the clock, but another
  // has been refused since, and by the clock its own 30 s are over: it ends, having asked nobody.
  const waited = await onVirtualClock(async (clock) => {
    const log = []
    const c = appClient([provider('P1', log, { stats: ['ok', 'rl'] })])
    await c.getAddressStats('a')
    const refused = rejects(() => c.getAddressStats('a'))
    await new Promise((r) => setTimeout(r, 100))
    const from = log.length
    const waiting = rejects(() => c.getAddressStats('a'))
    await new Promise((r) => setTimeout(r, 100))
    const askedSoFar = log.length - from
    clock.put(HALF_HOUR)
    const since = rejects(() => c.getAddressStats('a'))
    const error = await waiting
    await Promise.all([refused, since])
    return { askedSoFar, said: error?.message }
  })
  check('O6 the clock put forward half an hour while a lookup waits for a pause: one that runs out of time without having asked says so in plain words ("All providers failed for getAddressStats: undefined")',
    waited.askedSoFar === 0 && waited.said === "Couldn't reach the network data service — it may be busy or rate-limited. Your coins are safe; try again in a few minutes.", JSON.stringify(waited))

  // Read anywhere else, a pause or a cooldown is what it was before: a time to wait for, however far off.
  const code = readFileSync('src/lib/api.ts', 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, '')
  const reads = (field) => (code.match(new RegExp(`this\\.${field}\\b(?!\\[\\w+\\] = )`, 'g')) ?? []).length
  check('O7 nothing in the client reads a pause or a cooldown but pauseEnd and isCooling, which hold the two limits',
    reads('pauseUntil') === 1 && reads('downUntil') === 1 && /pauseEnd\(i: number, now: number\): number \{\n\s+const until = this\.pauseUntil\[i\]/.test(code) && /isCooling\(i: number, now: number\): boolean \{\n\s+const left = \(this\.downUntil\[i\]/.test(code),
    `pauseUntil read ${reads('pauseUntil')} times, downUntil ${reads('downUntil')}`)
}

Date.now = realNow
console.log(failures === 0 ? '\nAll failover checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
