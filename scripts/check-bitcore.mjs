// check-bitcore.mjs — OFFLINE (recorded Bitcore answers, a fake network).
//
// Dogecoin had one data service, BlockCypher, whose ~100 requests an hour are
// shared with Litecoin's backup; on 2026-10-27 litecoinspace.org lagged,
// Litecoin leaned on BlockCypher, and both coins showed "Couldn't reach the
// network data service". Bitcore (BitPay's public API, src/lib/bitcore.ts) is
// now Dogecoin's second service and Litecoin's first backup. Real answers
// recorded on 2026-10-27 (scripts/fixtures/bitcore-answers.json) drive this
// suite. It proves:
//   A. the provider lists (Dogecoin: BlockCypher + Bitcore; Litecoin:
//      litecoinspace, then Bitcore, then BlockCypher as backups), and that
//      every provider host is in both copies of the CSP and in PRIVACY.md;
//   B. transactions parse from /populated: amounts, fee, height, inputs,
//      outputs by index, BIP125 only on Litecoin, pending first, deeply
//      confirmed ones kept, malformed answers refused;
//   C. balances come from the unspent coins (a coin a pending send is
//      spending is not counted twice), an unused address costs one request,
//      coins being spent or conflicting are never offered, and a list that
//      could be cut short or names another address is refused;
//   D. Dogecoin's legacy funding txs come from the other provider, are kept
//      only when they hash to their txid, cost one request each (I: per
//      device, not per session), and
//      the other provider's outage never reads as Bitcore's;
//   E. txSeen, broadcast (a rejection is final, never retried elsewhere),
//      fees (0.00001 LTC/kB is exactly 1 per vbyte), and a 429;
//   F. failover: Dogecoin rides out BlockCypher's limit on Bitcore, Litecoin
//      reaches Bitcore before BlockCypher, and backups are never raced;
//   G. requests to the host queue 330 ms apart (bitcore-node allows 200 a
//      minute);
//   H. one transaction Bitcore can't describe is left out of the history,
//      not the address's whole history; a rate limit or an outage still
//      fails the call;
//   J. SoChain serves Dogecoin's funding transactions when BlockCypher can't
//      (2.9.1): the bytes rebuilt from its answer, kept only if they hash to
//      the txid, every lie refused; asked only behind BlockCypher, for raw
//      transactions alone, with its 429 final;
//   I. funding transactions are kept on the device, encrypted, across
//      reloads (kailah.sec.rawtxs): hashed again when read back, written only
//      by the scan that asked under its own unlock (through Bitcore and
//      SoChain too) and never while locked, bounded with no eviction (one new
//      coin, one fetch), room made only by a complete scan's prune (never of
//      another window's new coin or another chain's), and two windows keep
//      each other's, refused writes and prunes included.
const { readFileSync } = await import('node:fs')
const { BitcoreProvider, bitcoreBalance, bitcoreTxInfo } = await import('../src/lib/bitcore.ts')
const { BlockcypherProvider } = await import('../src/lib/blockcypher.ts')
const { buildProviders, createFailoverClient } = await import('../src/lib/api.ts')
const { CHAINS } = await import('../src/lib/networks.ts')
const { cachedRawTx, clearRawTxCache, txidOfRawHex } = await import('../src/lib/rawtxcache.ts')
const { onVirtualClock } = await import('./virtual-clock.mjs')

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

const F = JSON.parse(readFileSync('scripts/fixtures/bitcore-answers.json', 'utf8'))
const DOGE = CHAINS.doge
const LTC = CHAINS.ltc
const D = 'DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC'
const L = 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh'
const FUND = F.dogeRawHex.txid
const NET_WORDS = /timed? ?out|abort|load failed|failed to fetch|networkerror/i
const DEFAULT_GAP = BitcoreProvider.requestGapMs
BitcoreProvider.requestGapMs = 0

// --- the fake network ---------------------------------------------------------
// Each host gets a handler (path, init) → Response, or throws like a browser's
// CORS-less refusal. Every request is logged.
const log = []
let elapsed = () => 0 // the virtual clock's, while a check runs on one (G)
let hosts = {}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const text = (body, status) => new Response(body, { status })
const refuse = () => {
  throw new TypeError('Load failed')
}
globalThis.fetch = async (url, init) => {
  const u = String(url)
  for (const [prefix, handler] of Object.entries(hosts)) {
    if (u.startsWith(prefix)) {
      const path = u.slice(prefix.length)
      log.push({ host: prefix, path, method: init?.method ?? 'GET', body: init?.body, elapsed: elapsed() })
      return handler(path, init)
    }
  }
  throw new Error(`unexpected request ${u}`)
}
const BC_DOGE = 'https://api.bitcore.io/api/DOGE/mainnet'
const BC_LTC = 'https://api.bitcore.io/api/LTC/mainnet'
const CY_DOGE = 'https://api.blockcypher.com/v1/doge/main'
const CY_LTC = 'https://api.blockcypher.com/v1/ltc/main'
const ESPLORA = 'https://litecoinspace.org/api'
const reset = (h) => {
  hosts = h
  log.length = 0
  clearRawTxCache()
}
const calls = (prefix) => log.filter((r) => r.host === prefix)
const coin = (address, o) => ({ chain: 'X', network: 'mainnet', coinbase: false, mintIndex: 0, spentTxid: '', spentHeight: -2, address, script: '', value: 1000, confirmations: -1, sequenceNumber: 4294967295, ...o })
const tx = (n) => n.toString(16).padStart(64, '0')
/** a minimal /populated answer for txid `id`, paying `address` */
const populated = (id, address, o = {}) => ({
  txid: id, network: 'mainnet', chain: 'X', blockHeight: 100, blockTime: '2026-10-01T00:00:00.000Z', blockTimeNormalized: '2026-10-01T00:00:00.000Z',
  fee: 1000, inputCount: 1, outputCount: 1, confirmations: 10,
  coins: { inputs: [coin('Lsomeone', { mintTxid: tx(999), mintIndex: 0, value: 6000, spentTxid: id, spentHeight: 100, sequenceNumber: 0xffffffff })], outputs: [coin(address, { mintTxid: id, value: 5000 })] },
  ...o,
})

const doge = (rawHex) => new BitcoreProvider(DOGE.providers.find((p) => p.kind === 'bitcore'), DOGE, rawHex)
const ltc = () => new BitcoreProvider(LTC.providers.find((p) => p.kind === 'bitcore'), LTC)

console.log('--- A. provider lists, CSP, privacy policy ---')
{
  const d = DOGE.providers
  const l = LTC.providers
  check('A1 Dogecoin: BlockCypher then Bitcore, both regular, then SoChain for raw transactions alone, a backup with a budget (2.9.1)',
    d.map((p) => p.name).join() === 'blockcypher,bitcore,sochain' && d.slice(0, 2).every((p) => p.backupOnly !== true) && d[1].kind === 'bitcore' && d[1].base === BC_DOGE &&
      d[2].kind === 'sochain' && d[2].base === 'https://sochain.com/api/v3' && d[2].backupOnly === true && d[2].budgetLimited === true)
  check('A2 Litecoin: litecoinspace, then Bitcore and BlockCypher as backups, in that order',
    l.map((p) => p.name).join() === 'litecoinspace.org,bitcore,blockcypher' && l.map((p) => p.backupOnly === true).join() === 'false,true,true' && l[1].base === BC_LTC)
  const csp = (file, re) => new Set(readFileSync(file, 'utf8').match(re)[1].trim().split(/\s+/))
  const headers = csp('public/_headers', /connect-src([^;]*);/)
  const netlify = csp('.netlify/netlify.toml', /connect-src([^;]*);/)
  check('A3 both CSP copies list the same connect-src hosts', [...headers].sort().join() === [...netlify].sort().join(), `${headers.size} vs ${netlify.size}`)
  const providerHosts = new Set(Object.values(CHAINS).flatMap((c) => c.providers.flatMap((p) => [p.base, p.broadcastBase].filter(Boolean).map((b) => new URL(b).origin))))
  const missing = [...providerHosts].filter((h) => !headers.has(h))
  check('A4 every UTXO provider host is allowed by the CSP (Bitcore included)', missing.length === 0 && headers.has('https://api.bitcore.io'), missing.join(', '))
  const privacy = readFileSync('PRIVACY.md', 'utf8')
  const unlisted = [...providerHosts].map((h) => new URL(h).host).filter((h) => !privacy.includes(h))
  check('A5 PRIVACY.md names every UTXO provider host', unlisted.length === 0, unlisted.join(', '))
}

console.log('--- B. transactions from /populated ---')
{
  const dp = F.dogePopulated
  const info = bitcoreTxInfo(dp, dp.txid, false)
  check('B1 the recorded Dogecoin tx: height, fee, 3 inputs with their prevouts, 2 outputs',
    info.height === 6116929 && info.fee === 5_220_000n && info.inputs.length === 3 && info.outputs.length === 2 &&
      info.inputs[0].prevTxid === dp.coins.inputs[0].mintTxid && info.inputs[0].prevVout === dp.coins.inputs[0].mintIndex &&
      info.outputs[0].value === BigInt(dp.coins.outputs.find((o) => o.mintIndex === 0).value) && info.time === Math.floor(Date.parse(dp.blockTime) / 1000))
  check('B2 its inputs (sequence 0xfffffffe) do not signal BIP125', dp.coins.inputs.every((c) => c.sequenceNumber === 0xfffffffe) && bitcoreTxInfo(dp, dp.txid, true).rbfSignaled === false)
  const signals = structuredClone(dp)
  signals.coins.inputs[1].sequenceNumber = 0xfffffffd
  check('B3 one input below 0xfffffffe signals it on Litecoin, but on Dogecoin never means replaceable',
    bitcoreTxInfo(signals, dp.txid, true).rbfSignaled === true && bitcoreTxInfo(signals, dp.txid, false).rbfSignaled === false)
  const lp = F.ltcPopulated
  const li = bitcoreTxInfo(lp, lp.txid, true)
  check('B4 the recorded Litecoin tx with final sequences is not replaceable', li.rbfSignaled === false && li.outputs.length === lp.outputCount)
  const shuffled = structuredClone(lp)
  shuffled.coins.outputs.reverse()
  const si = bitcoreTxInfo(shuffled, lp.txid, true)
  check('B5 outputs land at their own index whatever order they arrive in', si.outputs.map((o) => o.value).join() === li.outputs.map((o) => o.value).join())
  const gap = structuredClone(lp)
  gap.outputCount = 3
  gap.coins.outputs[1].mintIndex = 2
  const gi = bitcoreTxInfo(gap, lp.txid, true)
  check('B6 an output Bitcore doesn\'t store (OP_RETURN) holds the place with no value', gi.outputs.length === 3 && gi.outputs[1].address === null && gi.outputs[1].value === 0n && gi.outputs[2].value === li.outputs[1].value)
  const bad = []
  const mutate = (fn) => { const p = structuredClone(lp); fn(p); return rejects(async () => bitcoreTxInfo(p, lp.txid, true)) }
  bad.push(await mutate((p) => { p.txid = tx(1) }))
  bad.push(await mutate((p) => { p.coins.outputs[0].mintIndex = 7 }))
  bad.push(await mutate((p) => { p.coins.outputs[0].value = 1.5 }))
  bad.push(await mutate((p) => { p.coins.inputs[0].value = -1 }))
  bad.push(await mutate((p) => { p.coins.inputs[0].mintTxid = 'zz' }))
  bad.push(await mutate((p) => { p.outputCount = 1 }))
  bad.push(await mutate((p) => { p.coins = null }))
  check('B7 a wrong txid, an out-of-range index, a fractional or negative amount, a bad prevout, a short output count or no coins → refused', bad.every((e) => e !== null), bad.map((e) => (e ? 'refused' : 'ACCEPTED')).join(','))

  // history through the provider: the recorded coin list for the test wallet's address
  reset({
    [BC_DOGE]: (path) => {
      if (path.startsWith(`/address/${D}?limit=`)) return json(F.dogeCoins)
      const m = /^\/tx\/([0-9a-f]{64})\/populated$/.exec(path)
      if (m) return json(m[1] === dp.txid ? dp : populated(m[1], D, { confirmations: 200 }))
      return text('not found', 404)
    },
  })
  const p = doge()
  const h1 = await p.getAddressTxs(D)
  const ids = [...new Set(F.dogeCoins.flatMap((c) => [c.mintTxid, c.spentTxid]).filter((t) => t))]
  check('B8 history = every tx that created or spent one of its coins, newest first', h1.length === ids.length && h1[0].height >= h1.at(-1).height && h1.some((t) => t.txid === dp.txid), `${h1.length} txs`)
  const fetched = calls(BC_DOGE).filter((c) => c.path.endsWith('/populated')).length
  const h2 = await p.getAddressTxs(D)
  const refetched = calls(BC_DOGE).filter((c) => c.path.endsWith('/populated')).length - fetched
  check('B9 deeply confirmed txs are kept: the next scan re-reads only the coin list', refetched === 0 && h2.length === h1.length, `${refetched} refetched`)

  reset({
    [BC_LTC]: (path) => {
      if (path.startsWith(`/address/${L}?limit=`)) {
        return json([coin(L, { mintTxid: tx(1), mintHeight: 500 }), coin(L, { mintTxid: tx(2), mintHeight: -1 }), coin(L, { mintTxid: tx(3), mintHeight: -3 })])
      }
      const m = /^\/tx\/([0-9a-f]{64})\/populated$/.exec(path)
      return json(populated(m[1], L, m[1] === tx(2) ? { blockHeight: -1, confirmations: 0 } : {}))
    },
  })
  const h3 = await ltc().getAddressTxs(L)
  check('B10 a pending tx comes first; a conflicting one is not history', h3.map((t) => t.txid).join() === [tx(2), tx(1)].join() && h3[0].height === null)
}

console.log('--- C. balances and spendable coins ---')
{
  const coins = [
    coin(L, { mintTxid: tx(1), mintHeight: 100, value: 1000 }), // confirmed, unspent
    coin(L, { mintTxid: tx(2), mintHeight: 90, value: 5000, spentTxid: tx(9), spentHeight: -1 }), // a pending send spends it
    coin(L, { mintTxid: tx(9), mintIndex: 1, mintHeight: -1, value: 3000 }), // that send's change
    coin(L, { mintTxid: tx(4), mintHeight: -3, value: 7000 }), // conflicting
  ]
  const b = bitcoreBalance(coins)
  check('C1 a pending send: confirmed still holds the spent coin, unconfirmed moves it out and the change in', b.confirmed === 6000n && b.unconfirmed === -2000n && b.confirmed + b.unconfirmed === 4000n, `${b.confirmed} / ${b.unconfirmed}`)
  reset({
    [BC_LTC]: (path) => {
      if (path === `/address/${L}?limit=1`) return json([coins[0]])
      if (path.startsWith(`/address/${L}?unspent=true`)) return json(coins)
      if (path === '/address/ltc1qunused?limit=1') return json([])
      return text('unexpected', 500)
    },
  })
  const p = ltc()
  const s = await p.getAddressStats(L)
  check('C2 a used address: the balance from its unspent coins, in two requests, never /balance',
    s.balance.confirmed === 6000n && s.balance.unconfirmed === -2000n && s.txCount > 0 && log.length === 2 && !log.some((r) => r.path.includes('/balance')))
  log.length = 0
  const empty = await p.getAddressStats('ltc1qunused')
  check('C3 an address that never had a coin: unused and empty, in one request', empty.txCount === 0 && empty.balance.confirmed === 0n && log.length === 1)
  const u = await p.getAddressUtxos(L)
  check('C4 spendable coins: the confirmed one and the pending change, not the coin being spent or the conflicting one',
    u.map((x) => `${x.txid.slice(-1)}:${x.vout}:${x.value}:${x.confirmed}`).join() === `1:0:1000:true,9:1:3000:false` && u.every((x) => x.rawTxHex === undefined))
  hosts[BC_LTC] = () => json([coin(L, { mintTxid: tx(1), mintHeight: 100 }), coin('ltc1qsomeoneelse', { mintTxid: tx(2), mintHeight: 100 })])
  check('C5 a coin list naming another address → refused', /malformed coin list/.test((await rejects(() => p.getAddressUtxos(L)))?.message ?? ''))
  hosts[BC_LTC] = () => json(Array.from({ length: 1000 }, (_, i) => coin(L, { mintTxid: tx(i + 1), mintHeight: 100, value: 1 })))
  check('C6 a full page of 1000 coins (maybe cut short) → refused, never a partial balance', /too many coins/.test((await rejects(() => p.getAddressUtxos(L)))?.message ?? ''))
  for (const [what, v] of [['fractional', 1.5], ['negative', -1], ['text', '1000'], ['unsafe', 2 ** 60]]) {
    hosts[BC_LTC] = () => json([coin(L, { mintTxid: tx(1), mintHeight: 100, value: v })])
    check(`C7 a ${what} amount → refused`, (await rejects(() => p.getAddressUtxos(L))) !== null)
  }
}

console.log('--- D. Dogecoin\'s legacy funding txs ---')
{
  const unspent = [coin(D, { mintTxid: FUND, mintIndex: 0, mintHeight: 6116929, value: 214674000000 })]
  check('D0 the recorded raw bytes hash to their txid', txidOfRawHex(F.dogeRawHex.hex) === FUND)
  let asked = 0
  let serve = () => F.dogeRawHex.hex
  const p = doge(async (id) => {
    asked++
    return serve(id)
  })
  reset({ [BC_DOGE]: () => json(unspent) })
  const u1 = await p.getAddressUtxos(D)
  const u2 = await p.getAddressUtxos(D)
  check('D1 the funding tx comes from the other provider once, verified, and is kept for the session',
    asked === 1 && u1[0].rawTxHex === F.dogeRawHex.hex && u2[0].rawTxHex === F.dogeRawHex.hex && cachedRawTx(FUND) === F.dogeRawHex.hex)
  check('D2 getRawTxHex serves the kept bytes', (await p.getRawTxHex(FUND)) === F.dogeRawHex.hex)
  check('D3 ...and otherwise says it has no such endpoint, so the next provider is asked', /no raw transaction endpoint/.test((await rejects(() => p.getRawTxHex(tx(5))))?.message ?? ''))
  clearRawTxCache()
  serve = () => F.dogeRawHex.hex.slice(0, -2) + (F.dogeRawHex.hex.endsWith('00') ? '01' : '00')
  const forged = await rejects(() => p.getAddressUtxos(D))
  check('D4 bytes that are not that transaction → refused and not kept', /not that transaction/.test(forged?.message ?? '') && cachedRawTx(FUND) === undefined)
  serve = () => {
    throw new TypeError('Load failed')
  }
  const down = await rejects(() => p.getAddressUtxos(D))
  check('D5 the other provider refusing (a CORS-less 429) surfaces as a plain error, not Bitcore\'s outage',
    down !== null && !(down instanceof TypeError) && !NET_WORDS.test(down.message), down?.message)
  asked = 0
  reset({ [BC_LTC]: () => json([coin(L, { mintTxid: tx(1), mintHeight: 100 })]) })
  const lp = new BitcoreProvider(LTC.providers[1], LTC, async () => { asked++; return '' })
  await lp.getAddressUtxos(L)
  check('D6 Litecoin (segwit) never asks for raw bytes', asked === 0)

  // BlockCypher's Dogecoin coins use the same cache
  reset({
    [CY_DOGE]: (path) => {
      if (path.startsWith(`/addrs/${D}?unspentOnly`)) return json({ txrefs: [{ tx_hash: FUND, tx_output_n: 0, value: 214674000000 }] })
      if (path.startsWith(`/txs/${FUND}?includeHex`)) return json({ hash: FUND, hex: F.dogeRawHex.hex })
      return text('{"error":"unexpected"}', 500)
    },
  })
  const cy = new BlockcypherProvider(DOGE.providers[0], DOGE)
  await cy.getAddressUtxos(D)
  const first = calls(CY_DOGE).length
  const again = await cy.getAddressUtxos(D)
  check('D7 BlockCypher fetches a funding tx once per session too', first === 2 && calls(CY_DOGE).length === 3 && again[0].rawTxHex === F.dogeRawHex.hex, `${first} then ${calls(CY_DOGE).length - first}`)
  clearRawTxCache()
  hosts[CY_DOGE] = (path) =>
    path.startsWith('/txs/') ? json({ hash: FUND, hex: '00' + F.dogeRawHex.hex.slice(2) }) : json({ txrefs: [{ tx_hash: FUND, tx_output_n: 0, value: 1 }] })
  check('D8 ...and refuses bytes that are not that transaction', /not tx/.test((await rejects(() => cy.getAddressUtxos(D)))?.message ?? ''))
}

console.log('--- E. txSeen, broadcast, fees, rate limits ---')
{
  const p = ltc()
  reset({ [BC_LTC]: (path) => (path === `/tx/${tx(1)}` ? json({ txid: tx(1) }) : path === `/tx/${tx(2)}` ? text(F.notFound.text, F.notFound.status) : text('boom', 500)) })
  check('E1 txSeen: known → true; the recorded 404 → false; a 500 → an error, not a guess',
    (await p.txSeen(tx(1))) === true && (await p.txSeen(tx(2))) === false && (await rejects(() => p.txSeen(tx(3)))) !== null)
  reset({ [BC_LTC]: (path, init) => (path === '/tx/send' && init.method === 'POST' ? json({ txid: tx(7).toUpperCase() }) : text('no', 404)) })
  const id = await p.broadcast('0200')
  const sent = log[0]
  check('E2 broadcast posts {rawTx} as JSON to /tx/send and returns the txid', id === tx(7) && sent.method === 'POST' && JSON.parse(sent.body).rawTx === '0200')
  reset({ [BC_LTC]: () => text(F.sendInvalid.text, F.sendInvalid.status) })
  check('E3 the recorded rejection ("TX decode failed") is surfaced as is', (await rejects(() => p.broadcast('0100')))?.message === F.sendInvalid.text)
  hosts[BC_LTC] = () => json({ ok: true })
  check('E4 a success without a txid is not taken for one', /did not include/.test((await rejects(() => p.broadcast('0100')))?.message ?? ''))

  reset({ [BC_LTC]: (path) => (path.startsWith('/fee/') ? json(F.ltcFee2) : text('no', 404)) })
  const fees = await p.getFeeOptions()
  check('E5 Litecoin fees: the recorded 0.00001 LTC/kB is exactly 1 per vbyte (not a float\'s 2), at 2/6/12 blocks',
    fees.map((f) => f.rate).join() === '1,1,1' && log.map((r) => r.path).join() === '/fee/2,/fee/6,/fee/12')
  hosts[BC_LTC] = () => json({ feerate: 0.00012345, blocks: 2 })
  check('E6 a busier estimate rounds up per vbyte', (await p.getFeeOptions())[0].rate === 13n)
  hosts[BC_LTC] = () => json({ feerate: -1, blocks: 2 })
  check('E7 no estimate → an error, not a made-up fee', (await rejects(() => p.getFeeOptions())) !== null)
  log.length = 0
  const dogeFees = await doge().getFeeOptions()
  check('E8 Dogecoin keeps its flat configured rate, with no request', dogeFees.length === 1 && dogeFees[0].rate === DOGE.fixedFeeRate && log.length === 0)
  reset({ [BC_LTC]: () => text('Too many requests', 429) })
  const limited = await rejects(() => p.getTipHeight())
  check('E9 a visible 429 is marked as a rate limit', limited?.rateLimited === true)
  reset({ [BC_DOGE]: (path) => (path === '/block/tip' ? json(F.dogeTip) : text('no', 404)) })
  check('E10 the recorded chain tip', (await doge().getTipHeight()) === F.dogeTip.height)
}

console.log('--- F. failover ---')
{
  const statsCoins = (a) => (path) =>
    path === '/block/tip' ? json({ height: 1000 }) : path.startsWith(`/address/${a}?limit=1`) ? json([coin(a, { mintTxid: tx(1), mintHeight: 10, value: 42 })]) : path.startsWith(`/address/${a}?unspent`) ? json([coin(a, { mintTxid: tx(1), mintHeight: 10, value: 42 })]) : text('no', 404)
  // Dogecoin: BlockCypher out of budget (a CORS-less 429 reads as "Load failed")
  reset({ [CY_DOGE]: refuse, [BC_DOGE]: statsCoins(D) })
  let c = createFailoverClient(buildProviders(DOGE))
  const s = await c.getAddressStats(D)
  check('F1 Dogecoin with BlockCypher refusing: Bitcore serves the scan', s.balance.confirmed === 42n && c.activeProvider() === 'bitcore')
  await new Promise((r) => setTimeout(r, 700)) // BlockCypher's probe waits in its own 500 ms queue
  check('F2 the start-up race asked each Dogecoin service for its tip once', calls(CY_DOGE).length === 1 && calls(BC_DOGE).filter((r) => r.path === '/block/tip').length === 1, log.map((r) => r.host.slice(8, 22) + r.path).join(' '))

  // Dogecoin coins through the client: Bitcore lists them, BlockCypher serves the bytes
  reset({
    [CY_DOGE]: (path) => (path.startsWith(`/txs/${FUND}?includeHex`) ? json({ hash: FUND, hex: F.dogeRawHex.hex }) : path === '' ? refuse() : text('{"error":"no"}', 500)),
    [BC_DOGE]: (path) => (path === '/block/tip' ? json({ height: 1000 }) : path.startsWith(`/address/${D}`) ? json([coin(D, { mintTxid: FUND, mintIndex: 0, mintHeight: 6116929, value: 214674000000 })]) : text('no', 404)),
  })
  c = createFailoverClient(buildProviders(DOGE))
  const us = await c.getAddressUtxos(D)
  check('F3 Bitcore\'s Dogecoin coins carry the funding tx BlockCypher served', us.length === 1 && us[0].rawTxHex === F.dogeRawHex.hex && c.activeProvider() === 'bitcore')
  clearRawTxCache()
  hosts[CY_DOGE] = refuse
  check('F4 with BlockCypher refusing those bytes too, the coins are unavailable (the scan flags them)', (await rejects(() => c.getAddressUtxos(D))) !== null)
  const after = await c.getAddressStats(D)
  check('F5 ...but Bitcore is not cooled down for it: balances still come from Bitcore', after.balance.confirmed === 214674000000n && c.activeProvider() === 'bitcore')

  // a rejection from Bitcore is final; only a request that never left may go elsewhere
  reset({ [CY_DOGE]: (path) => (path === '' ? refuse() : json({ tx: { hash: tx(8) } })), [BC_DOGE]: (path) => (path === '/block/tip' ? json({ height: 1000 }) : text(F.sendInvalid.text, 500)) })
  c = createFailoverClient(buildProviders(DOGE))
  await c.getTipHeight()
  const rejected = await rejects(() => c.broadcast('0100'))
  check('F6 a broadcast Bitcore rejects is not retried on BlockCypher', rejected?.message === F.sendInvalid.text && !log.some((r) => r.path === '/txs/push'))
  hosts[BC_DOGE] = (path) => (path === '/tx/send' ? refuse() : json({ height: 1000 }))
  check('F7 one that never reached Bitcore (no response) goes to BlockCypher', (await c.broadcast('0100')) === tx(8) && log.some((r) => r.path === '/txs/push'))

  // Litecoin: litecoinspace down → Bitcore, never BlockCypher
  reset({ [ESPLORA]: refuse, [BC_LTC]: statsCoins(L), [CY_LTC]: () => json({ balance: 1, unconfirmed_balance: 0, final_n_tx: 1 }) })
  c = createFailoverClient(buildProviders(LTC))
  const ls = await c.getAddressStats(L)
  check('F8 Litecoin with litecoinspace down: Bitcore serves; BlockCypher is untouched', ls.balance.confirmed === 42n && calls(CY_LTC).length === 0 && calls(BC_LTC).length > 0)
  check('F9 no start-up race on Litecoin (one regular service): the backups weren\'t probed', !log.some((r) => r.path === '/block/tip' || r.path === ''))
  check('F10 a backup\'s success is not remembered: litecoinspace stays the active service', c.activeProvider() === 'litecoinspace.org')
  reset({ [ESPLORA]: refuse, [BC_LTC]: refuse, [CY_LTC]: () => json({ balance: 7, unconfirmed_balance: 0, final_n_tx: 1 }) })
  c = createFailoverClient(buildProviders(LTC))
  const lb = await c.getAddressStats(L)
  check('F11 with Bitcore down as well, BlockCypher is the last backup', lb.balance.confirmed === 7n && calls(CY_LTC).length === 1)
  reset({ [ESPLORA]: (path) => (path.startsWith(`/address/${L}`) ? json({ chain_stats: { funded_txo_sum: 9, spent_txo_sum: 0, tx_count: 1 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 } }) : text('no', 404)), [BC_LTC]: refuse, [CY_LTC]: refuse })
  c = createFailoverClient(buildProviders(LTC))
  const healthy = await c.getAddressStats(L)
  check('F12 with litecoinspace healthy, neither backup is asked', healthy.balance.confirmed === 9n && calls(BC_LTC).length === 0 && calls(CY_LTC).length === 0)
}

console.log('--- G. one request gate per host ---')
{
  // on a clock that moves only when a wait ends, so a busy machine changes nothing
  const { SochainProvider } = await import('../src/lib/sochain.ts')
  const SO_HOST = 'https://sochain.com/api/v3'
  const so = new SochainProvider(DOGE.providers.find((p) => p.kind === 'sochain'), DOGE)
  const SO_GAP = SochainProvider.requestGapMs
  BitcoreProvider.requestGapMs = DEFAULT_GAP
  reset({ [BC_DOGE]: () => json({ height: 5 }), [BC_LTC]: () => json({ height: 6 }), [SO_HOST]: () => json({ status: 'fail' }, 404) })
  const d = doge()
  const l = ltc()
  const together = async (...asks) => {
    const from = log.length
    await Promise.allSettled(asks.map((ask) => ask()))
    return log.slice(from).map((r) => r.elapsed)
  }
  const apart = (at) => at.slice(1).map((t, k) => t - at[k])
  const g = await onVirtualClock(async (clock) => {
    elapsed = clock.elapsed
    const four = await together(() => d.getTipHeight(), () => l.getTipHeight(), () => d.getTipHeight(), () => l.getTipHeight())
    const raw = await together(() => so.getRawTxHex(tx(1)), () => so.getRawTxHex(tx(2)))
    clock.put(-30 * 60_000) // the device's clock is put back half an hour
    const t0 = clock.elapsed()
    const bitcore = await together(() => d.getTipHeight(), () => l.getTipHeight())
    const t1 = clock.elapsed()
    const sochain = await together(() => so.getRawTxHex(tx(3)), () => so.getRawTxHex(tx(4)))
    return { four, raw, bitcore: bitcore.map((t) => t - t0), sochain: sochain.map((t) => t - t1) }
  })
  elapsed = () => 0
  check('G1 concurrent Dogecoin and Litecoin requests to Bitcore queue 330 ms apart: under bitcore-node\'s 200 a minute (it was 250 ms, 240 a minute; bug audit 2026-10-27, BM6)',
    DEFAULT_GAP >= 330 && apart(g.four).join(' ') === [DEFAULT_GAP, DEFAULT_GAP, DEFAULT_GAP].join(' ') && apart(g.raw).join(' ') === String(SO_GAP), `${apart(g.four).join(', ')} ms; SoChain's ${apart(g.raw).join(', ')} ms`)
  check('G2 with the device\'s clock put back half an hour while the wallet is open, no request to Bitcore or SoChain waits longer than the gap: every one waited half an hour more (2.9.3)',
    g.bitcore.join(' ') === `${DEFAULT_GAP} ${2 * DEFAULT_GAP}` && g.sochain.join(' ') === `${SO_GAP} ${2 * SO_GAP}`, `Bitcore after ${g.bitcore.join(', ')} ms, SoChain after ${g.sochain.join(', ')} ms`)
  const idle = await onVirtualClock(async (clock) => {
    elapsed = clock.elapsed
    await together(() => d.getTipHeight(), () => so.getRawTxHex(tx(5)))
    await new Promise((r) => setTimeout(r, 5_000))
    const t0 = clock.elapsed()
    return (await together(() => d.getTipHeight(), () => so.getRawTxHex(tx(6)))).map((t) => t - t0)
  })
  elapsed = () => 0
  check('G3 ...and one to a service nobody has asked for five seconds goes at once', idle.join(' ') === '0 0', `after ${idle.join(' and ')} ms`)
  BitcoreProvider.requestGapMs = 0
}

console.log('--- H. one transaction Bitcore can\'t describe (bug audit 2026-10-27, BL6) ---')
{
  const coins = [coin(D, { mintTxid: tx(1), mintHeight: 600 }), coin(D, { mintTxid: tx(2), mintHeight: 500 }), coin(D, { mintTxid: tx(3), mintHeight: 400 })]
  const huge = populated(tx(2), D, {
    coins: {
      inputs: [coin('DExchangeHot', { mintTxid: tx(99), mintIndex: 0, value: 15_000_000_000_000_000, spentTxid: tx(2), spentHeight: 500 })],
      outputs: [coin(D, { mintTxid: tx(2), value: 5000 })],
    },
  })
  const answering = (special) => (path) => {
    if (path.startsWith(`/address/${D}`)) return json(coins)
    const m = /^\/tx\/([0-9a-f]{64})\/populated$/.exec(path)
    if (m) return special(m[1]) ?? json(populated(m[1], D))
    return text('no', 404)
  }
  const ids = (list) => list.map((t) => t.txid).sort().join()
  reset({ [BC_DOGE]: answering((id) => (id === tx(2) ? json(huge) : null)) })
  const h1 = await rejects(async () => (answering.got = await doge().getAddressTxs(D)))
  check('H1 an exchange input past 2^53 koinu leaves that one transaction out, not the address\'s whole history', h1 === null && ids(answering.got) === [tx(1), tx(3)].join(), h1?.message)
  reset({ [BC_DOGE]: answering((id) => (id === tx(2) ? text(F.notFound.text, F.notFound.status) : null)) })
  const h2 = await rejects(async () => (answering.got = await doge().getAddressTxs(D)))
  check('H2 so does a txid the coin list names but /populated answers 404 for', h2 === null && ids(answering.got) === [tx(1), tx(3)].join(), h2?.message)
  reset({ [BC_DOGE]: answering((id) => (id === tx(2) ? text('Too many requests', 429) : null)) })
  const h3 = await rejects(() => doge().getAddressTxs(D))
  check('H3 a rate limit still fails the call, for the failover client to pause and retry', h3?.rateLimited === true)
  reset({ [BC_DOGE]: answering((id) => (id === tx(2) ? text('boom', 500) : null)) })
  check('H4 and so does a server error', (await rejects(() => doge().getAddressTxs(D))) !== null)
}

console.log('--- I. funding transactions kept on the device, encrypted (2.9.1) ---')
// A coin's funding transaction was asked for once per SESSION: every unlock,
// and in the extension every opening of its window, asked BlockCypher for
// every coin's again, on an allowance of about 100 requests an hour; when it
// ran out, Dogecoin sends and swaps stopped (2026-12-17). The bytes are named
// by their own hash, so a copy verified once is the transaction for good: it
// is kept on the device now, encrypted like the other caches
// (kailah.sec.rawtxs). A page here is a fresh copy of the modules over the
// same storage (second-window.mjs), as a reload or another window is.
{
  process.setMaxListeners(40) // each page copy cleans up after itself on exit
  const disk = new Map()
  globalThis.localStorage = {
    getItem: (k) => (disk.has(k) ? disk.get(k) : null),
    setItem: (k, v) => void disk.set(k, String(v)),
    removeItem: (k) => void disk.delete(k),
    key: (i) => [...disk.keys()][i] ?? null,
    get length() {
      return disk.size
    },
  }
  const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
  const OTHER = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
  const KEY = 'kailah.sec.rawtxs'
  const { secondWindow } = await import('./second-window.mjs')
  const raw = await import('../src/lib/rawtxcache.ts')
  const MODS = ['src/lib/securestore.ts', 'src/lib/rawtxcache.ts', 'src/lib/bitcore.ts', 'src/lib/blockcypher.ts', 'src/lib/api.ts', 'src/lib/sochain.ts']
  /** a fresh page of the wallet, unlocked with `mn` (null: locked) */
  const page = async (mn = MN) => {
    const W = await secondWindow(MODS)
    W['src/lib/bitcore.ts'].BitcoreProvider.requestGapMs = 0
    if (mn !== null) await W['src/lib/securestore.ts'].unlockSecureStore(mn)
    W['src/lib/sochain.ts'].SochainProvider.requestGapMs = 0
    return { sec: W['src/lib/securestore.ts'], raw: W['src/lib/rawtxcache.ts'], Bitcore: W['src/lib/bitcore.ts'].BitcoreProvider, Blockcypher: W['src/lib/blockcypher.ts'].BlockcypherProvider, api: W['src/lib/api.ts'] }
  }
  const spec = DOGE.providers.find((p) => p.kind === 'bitcore')
  const unspentFund = [coin(D, { mintTxid: FUND, mintIndex: 0, mintHeight: 6116929, value: 214674000000 })]
  const source = () => {
    const c = { asked: 0 }
    c.fn = async () => {
      c.asked++
      return F.dogeRawHex.hex
    }
    return c
  }
  /** a made-up "transaction": any bytes are the transaction their hash names */
  const fake = (size = 250) => {
    const b = new Uint8Array(size)
    crypto.getRandomValues(b)
    const hex = Buffer.from(b).toString('hex')
    return { id: raw.txidOfRawHex(hex), hex }
  }
  const has = (W, t) => W.raw.cachedRawTx(t.id) === t.hex
  const keep = (W, list) => {
    const s = W.sec.storeSession()
    for (const t of list) W.raw.rememberRawTx(t.id, t.hex, { session: s, chain: 'doge' })
    return W.raw.rawTxWritesSettled()
  }
  /** what storage holds, by a page that writes nothing */
  const stored = async (mn = MN) => {
    const W = await page(mn)
    const v = W.sec.secureGet('rawtxs')
    return Array.isArray(v?.t) ? v.t : []
  }

  hosts = { [BC_DOGE]: () => json(unspentFund) }
  const p1 = await page()
  const c1 = source()
  const u1 = await new p1.Bitcore(spec, DOGE, c1.fn).getAddressUtxos(D, p1.sec.storeSession())
  await p1.raw.rawTxWritesSettled()
  const p2 = await page() // a reload, or the extension's window opened again
  const c2 = source()
  const u2 = await new p2.Bitcore(spec, DOGE, c2.fn).getAddressUtxos(D, p2.sec.storeSession())
  check('I1 a coin\'s funding transaction is asked for once per device: after a reload the scan serves it from the device, with no request (every unlock asked for it again)',
    c1.asked === 1 && u1[0].rawTxHex === F.dogeRawHex.hex && c2.asked === 0 && u2[0].rawTxHex === F.dogeRawHex.hex, `${c1.asked} then ${c2.asked}`)
  // asked with no session (not a scan's read), it keeps nothing on the device
  const p2b = await page()
  disk.delete(KEY)
  await new p2b.Bitcore(spec, DOGE, source().fn).getAddressUtxos(D)
  await p2b.raw.rawTxWritesSettled()
  const noSession = disk.has(KEY)
  const p2c = await page() // a fresh page puts it back for I2 (memory empty, so it is read and kept again)
  await new p2c.Bitcore(spec, DOGE, source().fn).getAddressUtxos(D, p2c.sec.storeSession())
  await p2c.raw.rawTxWritesSettled()
  const blob = disk.get(KEY) ?? ''
  check('I1b a read no scan asked for (no session given) keeps the bytes in memory only: a provider never takes the unlock itself',
    noSession === false && p2b.raw.cachedRawTx(FUND) === F.dogeRawHex.hex)
  check('I2 ...kept encrypted: storage holds ciphertext, with neither the txid nor the bytes in the clear',
    blob.length > 0 && !blob.includes(FUND) && !blob.includes(F.dogeRawHex.hex.slice(0, 40)) && !blob.includes(F.dogeRawHex.hex.slice(-40)))

  // a stored copy whose bytes aren't that transaction (damaged, or written by something else)
  const forged = F.dogeRawHex.hex.slice(0, -2) + (F.dogeRawHex.hex.endsWith('00') ? '01' : '00')
  const p3 = await page()
  p3.sec.secureSet('rawtxs', { v: 1, t: [[FUND, forged, 'doge']] })
  await p3.sec.securePersisted('rawtxs')
  const p4 = await page()
  const c4 = source()
  const served = p4.raw.cachedRawTx(FUND)
  const u4 = await new p4.Bitcore(spec, DOGE, c4.fn).getAddressUtxos(D, p4.sec.storeSession())
  await p4.raw.rawTxWritesSettled()
  const after = await stored()
  check('I3 bytes read back from the device are hashed again: a stored copy that isn\'t the transaction is never served, the true one is asked for, and it replaces the bad copy on the device',
    served === undefined && c4.asked === 1 && u4[0].rawTxHex === F.dogeRawHex.hex && after.length === 1 && after[0][1] === F.dogeRawHex.hex, `${c4.asked} asked; device holds ${after.map((e) => (e[1] === forged ? 'the bad copy' : 'the true one')).join(', ')}`)

  // a read still under way when the wallet is erased and another one opened
  disk.clear()
  const p5 = await page()
  let release
  const gate = new Promise((r) => (release = r))
  const slow = new p5.Bitcore(spec, DOGE, async () => {
    await gate
    return F.dogeRawHex.hex
  })
  const reading = slow.getAddressUtxos(D, p5.sec.storeSession())
  await new Promise((r) => setTimeout(r, 20))
  p5.sec.clearSecureStore()
  await p5.sec.unlockSecureStore(OTHER)
  release()
  const u5 = await reading
  await p5.raw.rawTxWritesSettled()
  check('I4 only the unlock that asked for a transaction keeps it on the device: one that arrives after an erase and another wallet\'s unlock stays out of that wallet\'s store (in memory for the page only)',
    u5[0].rawTxHex === F.dogeRawHex.hex && !disk.has(KEY) && p5.sec.secureGet('rawtxs') === undefined && (await page(OTHER)).raw.cachedRawTx(FUND) === undefined)

  // ...through the real wiring: BlockCypher out, Bitcore lists the coin and
  // borrows its bytes from SoChain (review of 2.9.1: SoChain's getRawTxHex took
  // the session when it was called, and wrote the erased wallet's coin into
  // the next wallet's store)
  disk.clear()
  const SO_BASE = 'https://sochain.com/api/v3'
  const SA = JSON.parse(readFileSync('scripts/fixtures/sochain-answers.json', 'utf8'))
  let releaseList
  const listGate = new Promise((r) => (releaseList = r))
  hosts = {
    [CY_DOGE]: refuse,
    [BC_DOGE]: async (path) => {
      if (path === '/block/tip') return json({ height: 6503110 })
      if (path.startsWith(`/address/${D}?unspent=true`)) {
        await listGate
        return json(unspentFund)
      }
      return text('no', 404)
    },
    [SO_BASE]: (path) => (path === `/transaction/DOGE/${FUND}` ? json(SA.dogeFund.body) : json(SA.notFound.body, 404)),
  }
  const pw = await page()
  const wired = pw.api.createFailoverClient(pw.api.buildProviders(DOGE))
  const wiredRead = wired.getAddressUtxos(D, pw.sec.storeSession())
  await new Promise((r) => setTimeout(r, 50))
  pw.sec.clearSecureStore()
  await pw.sec.unlockSecureStore(OTHER)
  releaseList()
  const wu = await wiredRead
  await pw.raw.rawTxWritesSettled()
  check('I4b ...and through the real wiring too: a coin of the erased wallet whose bytes Bitcore borrowed from SoChain after another wallet\'s unlock is in memory only, never in that wallet\'s store',
    wu[0]?.rawTxHex === F.dogeRawHex.hex && !disk.has(KEY) && pw.sec.secureGet('rawtxs') === undefined, `${disk.has(KEY) ? 'written into the next wallet\'s store' : 'kept out'}`)
  hosts = { [BC_DOGE]: () => json(unspentFund) }

  disk.clear()
  const p6 = await page(null)
  const c6 = source()
  await new p6.Bitcore(spec, DOGE, c6.fn).getAddressUtxos(D, p6.sec.storeSession())
  await p6.raw.rawTxWritesSettled()
  check('I5 a locked store keeps nothing: no blob, and nothing in its memory for the next unlock to write', c6.asked === 1 && !disk.has(KEY) && p6.sec.secureGet('rawtxs') === undefined)

  // BlockCypher reading the coins itself
  disk.clear()
  hosts = {
    [CY_DOGE]: (path) =>
      path.startsWith(`/addrs/${D}?unspentOnly`)
        ? json({ txrefs: [{ tx_hash: FUND, tx_output_n: 0, value: 214674000000 }] })
        : path.startsWith(`/txs/${FUND}?includeHex`)
          ? json({ hash: FUND, hex: F.dogeRawHex.hex })
          : text('{"error":"unexpected"}', 500),
  }
  log.length = 0
  const p7 = await page()
  await new p7.Blockcypher(DOGE.providers[0], DOGE).getAddressUtxos(D, p7.sec.storeSession())
  await p7.raw.rawTxWritesSettled()
  const before = calls(CY_DOGE).length
  log.length = 0
  const p8 = await page()
  const u8 = await new p8.Blockcypher(DOGE.providers[0], DOGE).getAddressUtxos(D, p8.sec.storeSession())
  check('I6 so do the coins BlockCypher lists itself: after a reload it is asked for the coin list alone',
    before === 2 && calls(CY_DOGE).length === 1 && u8[0].rawTxHex === F.dogeRawHex.hex, `${before} requests, then ${calls(CY_DOGE).length}`)

  // the bounds
  disk.clear()
  const many = Array.from({ length: raw.RAWTX_KEEP + 5 }, () => fake(250))
  await keep(await page(), many)
  const n1 = await stored()
  const blobLen = (disk.get(KEY) ?? '').length
  check(`I7 at most ${raw.RAWTX_KEEP} transactions on the device; past that, a new one stays in memory for the page, pushing nothing out`,
    n1.length === raw.RAWTX_KEEP && many.slice(0, raw.RAWTX_KEEP).every((t, i) => n1[i]?.[0] === t.id) && blobLen < 300_000, `${n1.length} kept, ${blobLen} characters stored`)
  // a wallet whose coins need more than fits: the missing ones read first, as
  // a scan can, each landing on the device before the next is read (a scan
  // waits on the network between them)
  let fetched = 0
  for (let round = 0; round < 2; round++) {
    const W = await page()
    const s = W.sec.storeSession()
    for (const t of [...many.slice(raw.RAWTX_KEEP), ...many.slice(0, raw.RAWTX_KEEP)]) {
      if (W.raw.cachedRawTx(t.id) === t.hex) continue
      fetched++
      W.raw.rememberRawTx(t.id, t.hex, { session: s, chain: 'doge' })
      await W.raw.rawTxWritesSettled()
    }
  }
  check('I7b ...and a wallet needing more than fits fetches only what doesn\'t fit, the same each time: a new one never pushes out one the wallet still uses (an eviction would push out the next coin it reads, and miss every time)',
    fetched === 10, `${fetched} fetched over two reloads, for 5 that don't fit`)

  // the reviewer's case (review of 2.9.1): a full device copy that hasn't
  // changed in weeks, and one new coin, read before the others. Making room
  // by age pushed out the coins the scan read next, one after another: 191
  // fetches for one new coin.
  disk.clear()
  const full = Array.from({ length: raw.RAWTX_KEEP }, () => fake(250))
  await keep(await page(), full)
  const newcomer = fake(250)
  let refetched = 0
  {
    const W = await page()
    const s = W.sec.storeSession()
    for (const t of [...full.slice(0, 10), newcomer, ...full.slice(10)]) {
      if (W.raw.cachedRawTx(t.id) === t.hex) continue
      refetched++
      W.raw.rememberRawTx(t.id, t.hex, { session: s, chain: 'doge' })
      await W.raw.rawTxWritesSettled()
    }
  }
  check('I7c a full device copy and one new coin: one fetch, for the new coin, whatever the order the scan reads them in (making room by age cost 191)',
    refetched === 1, `${refetched} fetched`)

  // room is made by a complete scan's list of coins
  disk.clear()
  const [spentA, heldB, heldC] = [fake(), fake(), fake()]
  const ltcOld = fake()
  const pa = await page()
  await keep(pa, [spentA, heldB, heldC])
  pa.raw.rememberRawTx(ltcOld.id, ltcOld.hex, { session: pa.sec.storeSession(), chain: 'ltc' })
  await pa.raw.rawTxWritesSettled()
  const pb = await page()
  const pc = await page() // another window, which keeps a new coin's transaction while pb's scan runs
  const prune = pb.raw.rawTxPruner('doge', pb.sec.storeSession()) // pb's scan begins
  const meanwhile = fake()
  await keep(pc, [meanwhile])
  prune([heldB.id, heldC.id.toUpperCase()]) // pb's scan ends: its coins need B and C
  await pb.raw.rawTxWritesSettled()
  const left = new Set((await stored()).map((e) => e[0]))
  check('I10 a complete scan lets go of the transactions no coin needs any more (a spent coin\'s); those its coins need stay, so does one kept since the scan began (another window\'s new coin), and so does another chain\'s',
    !left.has(spentA.id) && left.has(heldB.id) && left.has(heldC.id) && left.has(meanwhile.id) && left.has(ltcOld.id),
    [['spent', spentA], ['held', heldB], ['held', heldC], ['kept meanwhile', meanwhile], ['ltc', ltcOld]].map(([w, t]) => `${w} ${left.has(t.id) ? 'kept' : 'gone'}`).join(', '))
  const pd = await page()
  const latePrune = pd.raw.rawTxPruner('doge', pd.sec.storeSession()) // it saw heldB at its start
  pd.sec.clearSecureStore()
  await pd.sec.unlockSecureStore(OTHER)
  await keep(pd, [heldB]) // the next wallet holds the same transaction (both were paid by it)
  const nextWallet = (await stored(OTHER)).map((e) => e[0])
  latePrune([]) // the erased wallet's scan ends: none of its coins needs heldB
  await pd.raw.rawTxWritesSettled()
  const after10b = (await stored(OTHER)).map((e) => e[0])
  check('I10b a scan that ends after an erase and another wallet\'s unlock lets go of nothing in that wallet\'s store, not even a transaction both wallets hold',
    nextWallet.join() === heldB.id && after10b.join() === heldB.id, `${after10b.length} left`)

  disk.clear()
  const p10 = await page()
  const big = fake(raw.RAWTX_KEEP_ONE_HEX / 2 + 1)
  await keep(p10, [big])
  const bigKept = (await stored()).some((e) => e[0] === big.id)
  const sizable = Array.from({ length: 21 }, () => fake(raw.RAWTX_KEEP_ONE_HEX / 2 - 100))
  await keep(p10, sizable)
  const n3 = await stored()
  const total = n3.reduce((n, e) => n + e[1].length, 0)
  check(`I7d nothing over ${raw.RAWTX_KEEP_ONE_HEX} characters goes to the device (it stays in memory for the page), and the device copy holds at most ${raw.RAWTX_KEEP_HEX} in all`,
    has(p10, big) && !bigKept && total <= raw.RAWTX_KEEP_HEX && n3.length === Math.floor(raw.RAWTX_KEEP_HEX / sizable[0].hex.length), `${bigKept ? 'the big one stored; ' : ''}${n3.length} kept, ${total} characters`)

  // two windows
  disk.clear()
  const wa = await page()
  const wb = await page()
  const [t1, t2, t3] = [fake(), fake(), fake()]
  const realSet = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = () => {
    throw new Error('QuotaExceededError')
  }
  await keep(wa, [t1])
  const refused = (await wa.sec.securePersisted('rawtxs')) === false
  globalThis.localStorage.setItem = realSet
  await keep(wb, [t2])
  await wa.sec.refreshSecure('rawtxs') // A hears of B's write
  const aHas = has(wa, t2)
  await keep(wa, [t3])
  const wc = await page()
  check('I8 a window whose write storage refused (quota full) still takes in what another window kept, and its next write that lands keeps both windows\' transactions',
    refused && aHas && has(wc, t1) && has(wc, t2) && has(wc, t3), `refused ${refused}; A read B's: ${aHas}; on disk: ${[t1, t2, t3].map((t) => has(wc, t)).join(', ')}`)

  // a prune storage refused: it still applies once storage takes writes again, and spares what the other window kept
  disk.clear()
  const wg = await page()
  const wh = await page()
  const [gone, stays, theirs] = [fake(), fake(), fake()]
  await keep(wg, [gone, stays])
  await wh.sec.refreshSecure('rawtxs')
  const pruneRefused = wg.raw.rawTxPruner('doge', wg.sec.storeSession())
  globalThis.localStorage.setItem = () => {
    throw new Error('QuotaExceededError')
  }
  pruneRefused([stays.id])
  await wg.raw.rawTxWritesSettled()
  const pruneStored = await wg.sec.securePersisted('rawtxs')
  globalThis.localStorage.setItem = realSet
  await keep(wh, [theirs])
  await wg.sec.refreshSecure('rawtxs')
  await keep(wg, [fake()]) // wg's next write, which lands
  const wi = await page()
  check('I8b a prune storage refused is put back on top of what another window kept meanwhile: the spent coin\'s transaction goes, the other window\'s new one stays',
    pruneStored === false && !has(wi, gone) && has(wi, stays) && has(wi, theirs), `on disk: gone ${has(wi, gone)}, stays ${has(wi, stays)}, theirs ${has(wi, theirs)}`)

  disk.clear()
  const wd = await page()
  const we = await page() // open before wd writes, and never told of it
  const [t4, t5] = [fake(), fake()]
  await keep(wd, [t4])
  await keep(we, [t5])
  const wf = await page()
  check('I9 two windows keeping transactions one after the other: each write is made on a fresh read of storage, so neither erases the other\'s',
    has(wf, t4) && has(wf, t5))
  disk.clear()
}

console.log('--- J. SoChain: Dogecoin\'s funding transactions when BlockCypher can\'t (2.9.1) ---')
// When BlockCypher's keyless allowance was spent, Bitcore still listed the
// coins but nothing served their funding transactions, and every Dogecoin
// send and swap stopped (2026-12-17). SoChain's transaction answer names
// every field of the bytes; they are rebuilt and kept only if they hash to
// the txid. Real answers recorded 2026-12-17 and 2026-12-18, one of them
// still in the mempool (scripts/fixtures/sochain-answers.json).
{
  const { SochainProvider, sochainTxBytes } = await import('../src/lib/sochain.ts')
  const { bytesToHex } = await import('@noble/hashes/utils')
  const S = JSON.parse(readFileSync('scripts/fixtures/sochain-answers.json', 'utf8'))
  const SO = 'https://sochain.com/api/v3'
  SochainProvider.requestGapMs = 0
  const spec = DOGE.providers.find((p) => p.kind === 'sochain')
  const rebuilt = (body) => bytesToHex(sochainTxBytes(body))
  const kinds = ['dogeFund', 'coinbase', 'manyInputs', 'fiveOutputs', 'unconfirmed']
  check('J1 every recorded answer rebuilds to bytes that hash to its txid (a coinbase, 1 to 11 inputs, 1 to 5 outputs, and one still in the mempool when recorded: no block, no confirmations), and the test address\'s funding transaction to BlockCypher\'s very bytes',
    kinds.every((k) => txidOfRawHex(rebuilt(S[k].body)) === S[k].txid) && rebuilt(S.dogeFund.body) === F.dogeRawHex.hex &&
      S.unconfirmed.body.data.confirmations === 0 && S.unconfirmed.body.data.block_height === null,
    kinds.map((k) => `${S[k].body.data.inputs_n} in, ${S[k].body.data.outputs_n} out`).join('; '))

  // the provider, on a fake network
  const serving = (body, status = 200) => (path) => (path === `/transaction/DOGE/${FUND}` ? json(body, status) : json(S.notFound.body, 404))
  reset({ [SO]: serving(S.dogeFund.body) })
  const p = new SochainProvider(spec, DOGE)
  const got = await p.getRawTxHex(FUND)
  const asked = calls(SO).length
  const again = await p.getRawTxHex(FUND)
  check('J2 it asks /transaction/DOGE/<txid>, keeps the rebuilt bytes (rawtxcache.ts), and serves them again with no request',
    got === F.dogeRawHex.hex && again === got && asked === 1 && calls(SO).length === 1 && calls(SO)[0].path === `/transaction/DOGE/${FUND}` && cachedRawTx(FUND) === got)
  const lies = {
    'an amount ten times the coin': (b) => (b.data.outputs[0].value = '21467.40000000'),
    'another payee': (b) => (b.data.outputs[0].script.hex = b.data.outputs[1].script.hex),
    'a changed signature': (b) => (b.data.inputs[0].scriptSig.hex = '00' + b.data.inputs[0].scriptSig.hex.slice(2)),
    'inputs in another order': (b) => ([b.data.inputs[0].index, b.data.inputs[1].index] = [1, 0]),
    'an input left out': (b) => b.data.inputs.pop(),
    'an output left out, counted out too': (b) => (b.data.outputs.pop(), (b.data.outputs_n -= 1)),
    'an amount as a float': (b) => (b.data.outputs[0].value = 2146.74),
    'an amount without its 8 decimals': (b) => (b.data.outputs[0].value = '2146.74'),
    'a lock time that isn\'t one': (b) => (b.data.locktime = -1),
    'no scripts': (b) => delete b.data.inputs[0].scriptSig,
    'a failed answer': (b) => (b.status = 'fail'),
  }
  const refused = []
  for (const [what, lie] of Object.entries(lies)) {
    const body = structuredClone(S.dogeFund.body)
    lie(body)
    reset({ [SO]: serving(body) })
    const e = await rejects(() => new SochainProvider(spec, DOGE).getRawTxHex(FUND))
    if (e === null || cachedRawTx(FUND) !== undefined || NET_WORDS.test(e.message)) refused.push(`${what}: ${e === null ? 'ACCEPTED' : 'kept or read as an outage'}`)
  }
  check(`J3 an answer that isn't the transaction is refused and nothing is kept: ${Object.keys(lies).join(', ')}`, refused.length === 0, refused.join('; '))
  reset({ [SO]: () => json(S.notFound.body, 404) })
  const nf = await rejects(() => new SochainProvider(spec, DOGE).getRawTxHex(FUND))
  reset({ [SO]: () => json({ status: 'fail', data: { error_message: 'Too many requests' } }, 429) })
  const rl = await rejects(() => new SochainProvider(spec, DOGE).getRawTxHex(FUND))
  check('J3b a transaction it doesn\'t know is an explicit not-found, and its 429 is marked as a rate limit, each from one request',
    nf?.notFound === true && rl?.rateLimited === true && calls(SO).length === 1)
  check('J3c it serves raw transactions alone: asked anything else it refuses without a request, and it is a backup with a budget',
    (await rejects(() => p.getAddressUtxos(D)))?.message === 'sochain serves raw transactions only' && (await rejects(() => p.broadcast('00'))) !== null &&
      p.rawOnly === true && p.backupOnly === true && p.budgetLimited === true && calls(SO).length === 1)

  // behind BlockCypher, through the failover client
  const SECOND = S.manyInputs.txid
  const twoCoins = [coin(D, { mintTxid: FUND, mintIndex: 0, mintHeight: 6116929, value: 214674000000 }), coin(D, { mintTxid: SECOND, mintIndex: 1, mintHeight: 6503100, value: 5000000000 })]
  const soServes = (path) => (path === `/transaction/DOGE/${FUND}` ? json(S.dogeFund.body) : path === `/transaction/DOGE/${SECOND}` ? json(S.manyInputs.body) : json(S.notFound.body, 404))
  const bitcoreLists = (path) => (path === '/block/tip' ? json({ height: 6503110 }) : path.startsWith(`/address/${D}`) ? json(twoCoins) : text('no', 404))
  reset({ [CY_DOGE]: refuse, [BC_DOGE]: bitcoreLists, [SO]: soServes })
  let c = createFailoverClient(buildProviders(DOGE))
  const us = await c.getAddressUtxos(D)
  await new Promise((r) => setTimeout(r, 700)) // BlockCypher's probe waits in its own 500 ms queue
  const cyRaw = calls(CY_DOGE).filter((r) => r.path.startsWith('/txs/'))
  check('J4 BlockCypher out of its allowance (a CORS-less 429): Bitcore lists the coins and each carries the funding transaction SoChain served, verified',
    us.length === 2 && us.find((u) => u.txid === FUND)?.rawTxHex === F.dogeRawHex.hex && txidOfRawHex(us.find((u) => u.txid === SECOND)?.rawTxHex ?? '00') === SECOND && calls(SO).length === 2,
    `${us.length} coins; SoChain asked ${calls(SO).length} times`)
  check('J4b ...BlockCypher was asked for one of them, then left to cool down: not once per coin (they used to be tried in a plain loop)',
    cyRaw.length === 1, `${cyRaw.length} raw requests to BlockCypher`)
  check('J4c ...and SoChain was asked for nothing else: no tip at start-up, no coins, no history', calls(SO).every((r) => r.path.startsWith('/transaction/DOGE/')))

  reset({
    [CY_DOGE]: (path) =>
      path === '' ? json({ height: 6503110 }) : path.startsWith(`/addrs/${D}?unspentOnly`) ? json({ txrefs: [{ tx_hash: FUND, tx_output_n: 0, value: 214674000000 }] }) : path.startsWith(`/txs/${FUND}?includeHex`) ? json({ hash: FUND, hex: F.dogeRawHex.hex }) : text('{"error":"no"}', 500),
    [BC_DOGE]: bitcoreLists,
    [SO]: soServes,
  })
  c = createFailoverClient(buildProviders(DOGE))
  const fromCy = await c.getAddressUtxos(D)
  check('J5 with BlockCypher answering, SoChain is never asked', fromCy[0]?.rawTxHex === F.dogeRawHex.hex && c.activeProvider() === 'blockcypher' && calls(SO).length === 0)
  reset({ [CY_DOGE]: (path) => (path.startsWith(`/txs/${FUND}?includeHex`) ? json({ hash: FUND, hex: F.dogeRawHex.hex }) : path === '' ? refuse() : text('{"error":"no"}', 500)), [BC_DOGE]: bitcoreLists, [SO]: soServes })
  c = createFailoverClient(buildProviders(DOGE))
  const viaBitcore = await rejects(async () => (soServes.got = await c.getAddressUtxos(D)))
  check('J5b ...nor while Bitcore lists the coins and BlockCypher still serves their bytes: SoChain only for the one BlockCypher fails',
    viaBitcore === null && calls(SO).map((r) => r.path).join() === `/transaction/DOGE/${SECOND}` && soServes.got.every((u) => u.rawTxHex !== undefined))

  reset({ [CY_DOGE]: refuse, [BC_DOGE]: refuse, [SO]: soServes })
  c = createFailoverClient(buildProviders(DOGE))
  const down = await rejects(() => c.getAddressStats(D))
  const pushed = await rejects(() => c.broadcast('0100'))
  check('J6 with BlockCypher and Bitcore both down, a lookup and a broadcast fail in their own words and SoChain gets neither',
    /Couldn't reach the network data service/.test(down?.message ?? '') && /could not reach any provider/.test(pushed?.message ?? '') && calls(SO).length === 0,
    `${down?.message?.slice(0, 50)} | ${pushed?.message?.slice(0, 50)}`)
  const viaClient = await c.getRawTxHex(FUND)
  check('J7 the client\'s own raw-transaction lookup (Speed up, Ledger signing) reaches SoChain too, and that doesn\'t make the chain read as running on a backup',
    viaClient === F.dogeRawHex.hex && calls(SO).length === 1 && c.onBackup() === false)

  reset({ [CY_DOGE]: refuse, [BC_DOGE]: bitcoreLists, [SO]: () => json({ status: 'fail', data: { error_message: 'daily limit' } }, 429) })
  c = createFailoverClient(buildProviders(DOGE))
  const spent = await rejects(() => c.getAddressUtxos(D))
  const soAsked = calls(SO).length
  const stats = await rejects(async () => (soServes.stats = await c.getAddressStats(D)))
  check('J8 SoChain\'s own 429 (its day spent) is final: asked once, no retry, and the coins read as unavailable, never as Bitcore\'s outage (balances still come from Bitcore)',
    spent !== null && soAsked === 1 && stats === null && soServes.stats?.txCount > 0 && c.activeProvider() === 'bitcore', `${soAsked} asked; ${spent?.message?.slice(0, 60)}`)
  SochainProvider.requestGapMs = 250
}

console.log(failures === 0 ? '\nAll Bitcore checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
