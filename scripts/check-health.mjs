// check-health.mjs — LIVE. Are the services the wallet relies on still doing
// their job? Run by hand with `npm run check:health` (`-- ethereum` narrows it
// to one network or host), and before every release.
//
// Each service gets the calls the wallet really makes, once, from this machine,
// and a browser's permission check for each place the wallet runs (both sites
// and the extension). See health-probes.mjs for what is asked and how answers
// are read. It costs a handful of requests per service, BlockCypher's ~100 an
// hour included: ten of them (each of its two services gets two calls, then the
// permission check asks its first call again from each of the three places),
// fourteen at most when answers are tried twice. The permission check asks a
// service about its first call alone. The swap network's two servers cost
// more, since that check asks each of them every call again from the mirror's
// origin and the extension's (health-probes.mjs browserAccess): 27 requests a
// server now that the fee name is set (its nine calls, then those eighteen;
// 24 in a build with no name), and one more for each answer tried twice.
// check-headers E9q2 counts both.
//
// It exits 1 if a service answers but can't do its job, or a job has nothing
// answering at all (a job of backups alone, SoChain, only when BlockCypher
// doesn't answer either). A service that is busy or silent, or a bot check that turns
// this script away, is reported but passes: that may be this machine's standing
// with the service. Open the wallet in a browser to be sure about those.
//
// The swap network's two servers are held to more: the wallet swaps only when
// both answer and agree, so it exits 1 when either of them gives no usable
// answer here (any other job: only when all of its services do), and when
// browsers at one of the three places would be refused its answer to any one
// of the calls. A server saying its own copy of the chain is behind gives no
// usable answer, as the wallet reads it; asked from the mirror's origin or the
// extension's, that says nothing about permission and is reported. One that
// is busy or bot-checked is reported and passes, like any service. A coin or
// a pair the network has halted, or a coin whose payouts it has paused, is
// reported and passes. The wallet's fee name is set (xswapcfg.ts XSWAP_NAME,
// since 2026-12-16), so each server is also asked for the name's record: it
// exits 1 when the wallet's own rule (xswap.ts checkFeeName) refuses what they
// answered, and notes a registration that ends within 60 days. In a build with
// no name, nothing about a name is asked.

const store = new Map()
globalThis.localStorage ??= {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}

const { CHAINS } = await import('../src/lib/networks.ts')
const { EVM_CHAINS } = await import('../src/lib/evm.ts')
const { SOL_CHAINS } = await import('../src/lib/sol.ts')
const { TRON_CHAINS, tronAddressToHex } = await import('../src/lib/tron.ts')
const { sochainTxid } = await import('../src/lib/sochain.ts')
const { XSWAP_SERVERS, xswapFee } = await import('../src/lib/xswapcfg.ts')
const { checkFeeName } = await import('../src/lib/xswap.ts')
const { SWAP_BLOCK_HEADER, WALLET_ORIGINS, classifyAnswer, classifyNoAnswer, markHistory, markLagging, markNotes, probeService, servicesFor, verdictOf } =
  await import('./health-probes.mjs')

/** The wallet's fee name with the wallet's own rule for its record. Read and judged only once a name is set. */
const feeName = { fee: xswapFee(), check: checkFeeName, servers: XSWAP_SERVERS.length }

const TIMEOUT_MS = 12_000
const SLOW_MS = 6_000
const RETRY_MS = 1_500
const [ORIGIN] = WALLET_ORIGINS
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function ask(call, ctx) {
  const t0 = Date.now()
  const init = typeof call.init === 'function' ? call.init(ctx) : call.init
  // a call may ask about something an earlier answer gave (the swap servers' named block)
  const url = typeof call.url === 'function' ? call.url(ctx) : call.url
  try {
    const res = await fetch(url, {
      ...init,
      headers: { Origin: ORIGIN, ...init?.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const text = await res.text()
    const verdict = res.ok ? call.check(text, ctx, { block: res.headers.get(SWAP_BLOCK_HEADER) }) : true
    return {
      ...classifyAnswer({
        status: res.status,
        text,
        acao: res.headers.get('access-control-allow-origin'),
        cfMitigated: res.headers.get('cf-mitigated') !== null,
        origin: ORIGIN,
        verdict,
        // a refusal the call expects from a working service (see classifyAnswer)
        refusal: res.ok ? null : (call.refusal?.(text, ctx) ?? null),
      }),
      ms: Date.now() - t0,
    }
  } catch (e) {
    return { ...classifyNoAnswer(e), ms: Date.now() - t0 }
  }
}

/** The browser permission check's requests (health-probes.mjs browserAccess), with the same deadline. */
const get = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })

/** One service: its calls, then the browser permission check (health-probes.mjs probeService, run offline by check-headers E9q2). */
const probe = (service) => probeService(service, { ask, get, sleep, retryMs: RETRY_MS, slowMs: SLOW_MS })

const only = process.argv[2]?.toLowerCase()
const all = servicesFor({ CHAINS, EVM_CHAINS, SOL_CHAINS, TRON_CHAINS, tronAddressToHex, sochainTxid, XSWAP_SERVERS, feeName })
const services = only === undefined ? all : all.filter((s) => `${s.network} ${s.chainId} ${s.host}`.toLowerCase().includes(only))
if (services.length === 0) {
  console.error(`No service matches "${only}".`)
  process.exit(2)
}

// One host at a time per host (they count requests per IP); hosts side by side.
const byHost = new Map()
for (const s of services) byHost.set(s.host, [...(byHost.get(s.host) ?? []), s])
const results = (
  await Promise.all(
    [...byHost.values()].map(async (list) => {
      const out = []
      for (const s of list) out.push(await probe(s))
      return out
    }),
  )
).flat()
markLagging(results)
markHistory(results)
markNotes(results)

const place = (r) => services.findIndex((s) => s.network === r.network && s.name === r.name && s.role === r.role)
results.sort((a, b) => place(a) - place(b))

let network = null
for (const r of results) {
  if (r.network !== network) {
    network = r.network
    console.log(`\n${network}`)
  }
  const name = `${r.name}${r.backup ? ' (backup)' : ''}${r.role === 'explorer' ? ' (explorer)' : ''}`
  const heard = r.state === 'ok' || r.state === 'slow' || r.state === 'lagging' ? `${(r.ms / 1000).toFixed(1)} s` : ''
  console.log(`  ${r.state.padEnd(10)} ${name.padEnd(44)} ${heard}${r.detail ? `  ${r.detail}` : ''}`)
}

const { fails, warns, exitCode } = verdictOf(results, feeName)
const count = (state) => results.filter((r) => r.state === state).length
console.log(`\n${results.length} services: ${count('ok')} ok${warns.length > 0 ? `, ${warns.length} to look at` : ''}${fails.length > 0 ? `, ${fails.length} failing` : ''}.`)
if (warns.length > 0) {
  console.log('\nWorth a look (these can be this machine, not the service):')
  for (const w of warns) console.log(`  - ${w}`)
}
if (fails.length > 0) {
  console.log('\nNEEDS FIXING:')
  for (const f of fails) console.log(`  - ${f}`)
}
console.log(exitCode === 0 ? '\nHealthy: nothing here needs fixing.' : '\nNot healthy: see "NEEDS FIXING" above.')
process.exit(exitCode)
