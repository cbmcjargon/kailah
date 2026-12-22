// Live, read-only smoke test for the v2 provider layer:
//   src/lib/esplora.ts, src/lib/blockcypher.ts, src/lib/bitcore.ts, src/lib/sochain.ts,
//   src/lib/api.ts, src/lib/prices.ts
//
// Hits each real backend ONCE per method against a known-history address and
// asserts the normalized shapes (RawTxInfo, Balance, FeeOption, tip height) plus
// FailoverClient behavior and fetchPriceHistory. NEVER broadcasts.
//
// Run from the repo root: npx tsx scripts/check-providers.mjs [btc|btc-testnet|ltc|doge|bitcore|sochain|failover|prices]
// (one name runs only that section: BlockCypher's hourly budget and
// mempool.space's IP blocks make a full run something to do sparingly).

import { NET_ISSUE, isNetworkIssue, installLiveGuard } from './_live.mjs'
installLiveGuard('check-providers')
import { EsploraProvider } from '../src/lib/esplora.ts'
import { BlockcypherProvider } from '../src/lib/blockcypher.ts'
import { createFailoverClient, getClient } from '../src/lib/api.ts'
import { fetchPriceHistory } from '../src/lib/prices.ts'
import { CHAINS } from '../src/lib/networks.ts'

// --- known-history addresses (read-only) ---
const BTC_ADDR = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu'
const TESTNET4_ADDR = 'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl'
const LTC_ADDR = 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh'
const DOGE_ADDR = 'DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC'

const ONLY = process.argv[2]
const want = (section) => ONLY === undefined || ONLY === section

let failures = 0
function check(label, ok, detail) {
  if (ok) {
    console.log(`PASS  ${label}${detail ? ` — ${detail}` : ''}`)
  } else {
    failures++
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

// Assert the normalized shape of a RawTxInfo[] page. Returns evidence string.
function assertRawTxs(label, txs) {
  check(`${label}: getAddressTxs returned txs`, txs.length > 0, `${txs.length} txs`)
  if (txs.length === 0) return ''

  // rbfSignaled is a boolean on every tx.
  const allBool = txs.every((t) => typeof t.rbfSignaled === 'boolean')
  check(`${label}: rbfSignaled is boolean on every tx`, allBool)

  // At least one tx whose inputs all carry prevTxid + prevVout (needed for RBF).
  const withInputs = txs.find(
    (t) =>
      t.inputs.length > 0 &&
      t.inputs.every(
        (i) => typeof i.prevTxid === 'string' && typeof i.prevVout === 'number',
      ),
  )
  check(
    `${label}: inputs populate prevTxid/prevVout`,
    !!withInputs,
    withInputs
      ? `e.g. ${withInputs.inputs[0].prevTxid.slice(0, 12)}…:${withInputs.inputs[0].prevVout}`
      : 'no tx had fully-resolved inputs',
  )

  // fee parses to bigint|null; height parses to number|null; at least one
  // confirmed tx has both a bigint fee and a numeric height.
  const feeOk = txs.every((t) => t.fee === null || typeof t.fee === 'bigint')
  const heightOk = txs.every((t) => t.height === null || typeof t.height === 'number')
  check(`${label}: fee is bigint|null on every tx`, feeOk)
  check(`${label}: height is number|null on every tx`, heightOk)
  const confirmed = txs.find(
    (t) => typeof t.fee === 'bigint' && typeof t.height === 'number',
  )
  check(
    `${label}: a confirmed tx parses fee(bigint) + height(number)`,
    !!confirmed,
    confirmed ? `fee=${confirmed.fee} height=${confirmed.height}` : undefined,
  )

  // outputs carry bigint values.
  const outOk = txs.every((t) => t.outputs.every((o) => typeof o.value === 'bigint'))
  check(`${label}: outputs carry bigint values`, outOk)

  return `${txs.length} txs, sample txid ${txs[0].txid.slice(0, 16)}…`
}

async function checkEsploraProvider(label, provider) {
  console.log(`\n=== ${label} ===`)
  const addr = provider.__addr

  const stats = await provider.getAddressStats(addr)
  check(
    `${label}: getAddressStats`,
    typeof stats.balance.confirmed === 'bigint' &&
      typeof stats.balance.unconfirmed === 'bigint' &&
      Number.isFinite(stats.txCount) &&
      stats.txCount > 0,
    `confirmed=${stats.balance.confirmed} unconfirmed=${stats.balance.unconfirmed} txCount=${stats.txCount}`,
  )

  const utxos = await provider.getAddressUtxos(addr)
  check(
    `${label}: getAddressUtxos`,
    Array.isArray(utxos) && utxos.every((u) => typeof u.value === 'bigint'),
    `${utxos.length} utxos`,
  )

  const txs = await provider.getAddressTxs(addr)
  assertRawTxs(label, txs)

  const tip = await provider.getTipHeight()
  check(`${label}: getTipHeight is a large int`, Number.isInteger(tip) && tip > 100000, `tip=${tip}`)

  const fees = await provider.getFeeOptions()
  check(
    `${label}: getFeeOptions returns 3 clamped rates`,
    fees.length === 3 &&
      fees.every((f) => typeof f.rate === 'bigint' && f.rate >= 1n && f.rate <= 1000n),
    fees.map((f) => `${f.label}=${f.rate}`).join(' '),
  )

  return { stats, txs, tip }
}

/** Run one provider's section; an unreachable host is a SKIP, not a crash. */
async function tryProvider(label, fn) {
  try {
    return await fn()
  } catch (e) {
    if (isNetworkIssue(e)) {
      console.log(`SKIP  ${label} — unreachable from this network: ${String(e?.message ?? e).slice(0, 80)}`)
      return null
    }
    throw e
  }
}

async function main() {
  if (want('btc')) await btcSection()
  if (want('btc-testnet')) await testnetSection()
  if (want('ltc')) await ltcSection()
  if (want('doge')) await dogeSection()
  if (want('bitcore')) await bitcoreSection()
  if (want('sochain')) await sochainSection()
  if (want('failover')) await failoverSection()
  if (want('prices')) await pricesSection()

  console.log('')
  if (failures > 0) {
    console.error(`${failures} check(s) failed`)
    process.exit(1)
  }
  console.log('All provider checks passed')
}

async function sochainSection() {
  // SoChain: Dogecoin's funding transactions alone, behind BlockCypher
  // (2.9.1). The bytes are rebuilt from its answer and kept only if they hash
  // to the txid. Asked here for the test address's funding transaction (the
  // offline fixture's), and the newest block's coinbase and last transaction,
  // from SoChain's own view of the chain (its tip is held to Bitcore's);
  // nothing from BlockCypher. An unconfirmed answer is in the offline
  // fixtures (check-bitcore J1).
  const { SochainProvider } = await import('../src/lib/sochain.ts')
  const { txidOfRawHex, clearRawTxCache } = await import('../src/lib/rawtxcache.ts')
  const chain = CHAINS.doge
  const spec = chain.providers.find((p) => p.kind === 'sochain')
  const label = 'doge/sochain'
  console.log(`\n=== ${label} ===`)
  const p = new SochainProvider(spec, chain)
  await tryProvider(label, async () => {
    const FUND = 'd1e3b968a736cf5289af27fe510ea3b5ba086b52dbeba9f927fd0f8658b399ca'
    const hex = await p.getRawTxHex(FUND)
    check(`${label}: the test address's funding transaction, rebuilt, hashes to its txid`, txidOfRawHex(hex) === FUND, `${hex.length / 2} bytes`)
    const tip = await fetch(`${spec.base.replace('/api/v3', '')}/api/v3/network_info/DOGE`, { cache: 'no-store' }).then((r) => r.json())
    const height = tip?.data?.block_count
    check(`${label}: its tip is a large int`, Number.isInteger(height) && height > 5_000_000, `tip=${height}`)
    const { BitcoreProvider } = await import('../src/lib/bitcore.ts')
    const bt = new BitcoreProvider(chain.providers.find((q) => q.kind === 'bitcore'), chain)
    const btTip = await bt.getTipHeight()
    check(`${label}: within 10 blocks of Bitcore`, Math.abs(btTip - height) <= 10, `bitcore ${btTip} vs sochain ${height}`)
    const block = await fetch(`https://sochain.com/api/v3/block/DOGE/${height}`, { cache: 'no-store' }).then((r) => r.json())
    const ids = (block?.data?.txs ?? []).map((t) => (typeof t === 'string' ? t : t?.hash)).filter((t) => typeof t === 'string')
    if (ids.length === 0) {
      console.log(`SKIP  ${label}: the newest block's transactions weren't listed`)
    } else {
      clearRawTxCache()
      const coinbase = await p.getRawTxHex(ids[0])
      check(`${label}: the newest block's coinbase, rebuilt, hashes to its txid`, txidOfRawHex(coinbase) === ids[0], ids[0].slice(0, 12))
      const last = ids.at(-1)
      if (last !== ids[0]) {
        const any = await p.getRawTxHex(last)
        check(`${label}: and its last transaction`, txidOfRawHex(any) === last, `${last.slice(0, 12)}, ${any.length / 2} bytes`)
      }
    }
    let unknown = null
    try {
      await p.getRawTxHex('00'.repeat(31) + '01')
    } catch (e) {
      unknown = e
    }
    check(`${label}: a txid it doesn't know is an explicit not-found`, unknown?.notFound === true, unknown?.message)
  })
}

async function bitcoreSection() {
  // Bitcore (BitPay's public API): Dogecoin's second service and Litecoin's
  // first backup. It never asks BlockCypher for anything here: Dogecoin's
  // raw-bytes path is proven offline (check-bitcore D, F).
  const { BitcoreProvider } = await import('../src/lib/bitcore.ts')
  const noRawBytes = async () => {
    throw new Error('this check never fetches raw bytes')
  }
  for (const [chain, addr] of [[CHAINS.doge, DOGE_ADDR], [CHAINS.ltc, LTC_ADDR]]) {
    const spec = chain.providers.find((p) => p.kind === 'bitcore')
    const label = `${chain.id}/bitcore`
    console.log(`\n=== ${label} ===`)
    const p = new BitcoreProvider(spec, chain, noRawBytes)
    await tryProvider(label, async () => {
      const stats = await p.getAddressStats(addr)
      check(`${label}: the test address reads as used`, stats.txCount > 0 && typeof stats.balance.confirmed === 'bigint' && typeof stats.balance.unconfirmed === 'bigint', `confirmed=${stats.balance.confirmed} unconfirmed=${stats.balance.unconfirmed}`)
      try {
        const utxos = await p.getAddressUtxos(addr)
        check(`${label}: getAddressUtxos parses`, Array.isArray(utxos) && utxos.every((u) => typeof u.value === 'bigint' && typeof u.confirmed === 'boolean'), `${utxos.length} utxo(s)`)
      } catch (e) {
        if (!/raw transaction for a coin/.test(String(e?.message))) throw e
        console.log(`SKIP  ${label}: getAddressUtxos — the address holds legacy coins, whose bytes this check doesn't fetch`)
      }
      const txs = await p.getAddressTxs(addr)
      assertRawTxs(label, txs)
      if (chain.id === 'doge') check(`${label}: no Dogecoin tx is ever replaceable`, txs.every((t) => t.rbfSignaled === false))
      const tip = await p.getTipHeight()
      check(`${label}: getTipHeight is a large int`, Number.isInteger(tip) && tip > 1_000_000, `tip=${tip}`)
      const fees = await p.getFeeOptions()
      check(
        `${label}: fees (Dogecoin flat; Litecoin three rates, fast >= normal >= slow >= 1)`,
        chain.fixedFeeRate !== undefined
          ? fees.length === 1 && fees[0].rate === chain.fixedFeeRate
          : fees.length === 3 && fees[0].rate >= fees[1].rate && fees[1].rate >= fees[2].rate && fees[2].rate >= 1n,
        fees.map((f) => `${f.label} ${f.rate}`).join(', '),
      )
      const seen = txs.length > 0 && (await p.txSeen(txs[0].txid))
      const unseen = await p.txSeen('ab'.repeat(32))
      check(`${label}: txSeen knows a real tx and not a made-up one`, seen === true && unseen === false)
      if (chain.id === 'ltc') {
        const ls = new EsploraProvider(chain.providers[0], chain)
        await tryProvider('ltc: Bitcore vs litecoinspace', async () => {
          const [lsStats, lsTip] = [await ls.getAddressStats(addr), await ls.getTipHeight()]
          check('ltc: Bitcore and litecoinspace agree on the balance', lsStats.balance.confirmed === stats.balance.confirmed, `bitcore ${stats.balance.confirmed} vs litecoinspace ${lsStats.balance.confirmed}`)
          check('ltc: their tips are within 30 blocks', Math.abs(lsTip - tip) <= 30, `bitcore ${tip} vs litecoinspace ${lsTip}`)
        })
      }
    })
  }
}

async function btcSection() {
  // --- BTC mainnet: exercise BOTH providers directly to prove failover parity.
  const [specA, specB] = CHAINS.btc.providers
  const hostOf = (spec) => new URL(spec.base ?? spec.url ?? 'https://unknown').hostname
  const labelA = `btc/${hostOf(specA)}`, labelB = `btc/${hostOf(specB)}`
  const provA = new EsploraProvider(specA, CHAINS.btc)
  const provB = new EsploraProvider(specB, CHAINS.btc)
  provA.__addr = BTC_ADDR
  provB.__addr = BTC_ADDR

  const m = await tryProvider(labelA, () => checkEsploraProvider(labelA, provA))
  const b = await tryProvider(labelB, () => checkEsploraProvider(labelB, provB))
  if (m && b) {
    check(
      `btc: ${hostOf(specA)} vs ${hostOf(specB)} confirmed balance parity`,
      m.stats.balance.confirmed === b.stats.balance.confirmed,
      `${hostOf(specA)}=${m.stats.balance.confirmed} ${hostOf(specB)}=${b.stats.balance.confirmed}`,
    )
    check(
      'btc: both providers agree tx history is present',
      m.stats.txCount > 0 && b.stats.txCount > 0,
      `txCount ${m.stats.txCount} / ${b.stats.txCount}`,
    )
  } else {
    console.log('SKIP  btc: provider parity — needs both providers reachable')
  }
}

async function testnetSection() {
  // --- testnet4 via the real getClient() failover factory path.
  const tnClient = getClient(CHAINS['btc-testnet'])
  tnClient.__addr = TESTNET4_ADDR
  // getClient returns a FailoverClient (AddressApi surface), not a raw provider —
  // wrap so checkEsploraProvider's provider.* calls work uniformly.
  if (await tryProvider('btc-testnet/getClient', () => checkEsploraProvider('btc-testnet/getClient', tnClient))) {
    check(
      'btc-testnet: activeProvider tracked',
      typeof tnClient.activeProvider() === 'string' && tnClient.activeProvider().length > 0,
      tnClient.activeProvider(),
    )
  }
}

async function ltcSection() {
  // --- LTC via the real getClient() failover factory path (litecoinspace).
  const ltcClient = getClient(CHAINS.ltc)
  ltcClient.__addr = LTC_ADDR
  const primary = await tryProvider('ltc/getClient', () => checkEsploraProvider('ltc/getClient', ltcClient))

  // --- LTC's backup, BlockCypher, on its own: it only serves Litecoin while
  //     litecoinspace is failing, so this is the one place it is exercised
  //     live. About 8 requests against the shared hourly budget.
  console.log('\n=== ltc/blockcypher (backup) ===')
  const bcSpec = CHAINS.ltc.providers.find((p) => p.backupOnly === true)
  check('ltc: a backup-only BlockCypher provider is configured', bcSpec?.kind === 'blockcypher', bcSpec?.base)
  if (!bcSpec) return
  const bc = new BlockcypherProvider(bcSpec, CHAINS.ltc)
  await tryProvider('ltc/blockcypher', async () => {
    const stats = await bc.getAddressStats(LTC_ADDR)
    check('ltc/blockcypher: getAddressStats handles an ltc1 address', typeof stats.balance.confirmed === 'bigint' && stats.txCount > 0, `confirmed=${stats.balance.confirmed} txCount=${stats.txCount}`)
    if (primary) {
      check('ltc: BlockCypher and litecoinspace agree on the balance and tx count', stats.balance.confirmed === primary.stats.balance.confirmed && stats.txCount === primary.stats.txCount, `bc ${stats.balance.confirmed}/${stats.txCount} vs ls ${primary.stats.balance.confirmed}/${primary.stats.txCount}`)
    }
    const txs = await bc.getAddressTxs(LTC_ADDR)
    assertRawTxs('ltc/blockcypher', txs)
    check('ltc/blockcypher: tx inputs and outputs carry ltc1 addresses', txs.some((t) => t.inputs.some((i) => i.address?.startsWith('ltc1')) && t.outputs.some((o) => o.address?.startsWith('ltc1'))))
    const utxos = await bc.getAddressUtxos(LTC_ADDR)
    check('ltc/blockcypher: getAddressUtxos parses (segwit: no raw hex)', Array.isArray(utxos) && utxos.every((u) => typeof u.value === 'bigint' && u.rawTxHex === undefined), `${utxos.length} utxo(s)`)
    const tip = await bc.getTipHeight()
    check('ltc/blockcypher: getTipHeight is a large int', Number.isInteger(tip) && tip > 2_000_000, `tip=${tip}`)
    const fees = await bc.getFeeOptions()
    check('ltc/blockcypher: three fee rates, fast >= normal >= slow >= 1', fees.length === 3 && fees[0].rate >= fees[1].rate && fees[1].rate >= fees[2].rate && fees[2].rate >= 1n, fees.map((f) => `${f.label} ${f.rate}`).join(', '))
    // a dead primary in front of the real backup: the backup answers, and the
    // primary stays the one tried first (a backup is never made active)
    const fo = createFailoverClient([
      new EsploraProvider({ name: 'dead-primary', kind: 'esplora', base: 'https://nonexistent.invalid/api', pageSize: 50 }, CHAINS.ltc),
      bc,
    ])
    const foStats = await fo.getAddressStats(LTC_ADDR)
    check('ltc: with the primary dead, the request is served by the backup', foStats.txCount === stats.txCount, `txCount=${foStats.txCount}`)
    check('ltc: ...and the backup is not made the active provider', fo.activeProvider() === 'dead-primary', fo.activeProvider())
  })
}

async function dogeSection() {
  // --- DOGE (BlockCypher). Conserve the ~100-200 req/HOUR free tier: hit
  //     stats, txs, tip, fees only. getAddressUtxos is skipped here because it
  //     fetches one raw-hex request per distinct funding txid — expensive
  //     against the budget and already covered structurally by the esplora path.
  console.log('\n=== doge/blockcypher ===')
  const doge = getClient(CHAINS.doge)
  const dStats = await doge.getAddressStats(DOGE_ADDR)
  check(
    'doge: getAddressStats',
    typeof dStats.balance.confirmed === 'bigint' && dStats.txCount > 0,
    `confirmed=${dStats.balance.confirmed} txCount=${dStats.txCount}`,
  )
  const dTxs = await doge.getAddressTxs(DOGE_ADDR)
  assertRawTxs('doge', dTxs)
  check(
    'doge: rbfSignaled is always false (no BIP125)',
    dTxs.every((t) => t.rbfSignaled === false),
  )
  const dTip = await doge.getTipHeight()
  check('doge: getTipHeight is a large int', Number.isInteger(dTip) && dTip > 100000, `tip=${dTip}`)
  const dFees = await doge.getFeeOptions()
  check(
    'doge: getFeeOptions returns the flat fixed rate',
    dFees.length === 1 && dFees[0].rate === CHAINS.doge.fixedFeeRate,
    `rate=${dFees[0]?.rate}`,
  )
  console.log('  (getAddressUtxos intentionally skipped for doge to protect the hourly budget)')
}

async function failoverSection() {
  // --- FailoverClient actually falls over: bad-first provider, real second.
  console.log('\n=== failover ===')
  const badSpec = { name: 'bad-first', kind: 'esplora', base: 'https://nonexistent.invalid/api', pageSize: 25 }
  // a regular provider: a backup (blockstream.info) is never remembered as active
  const goodSpec = CHAINS.btc.providers.find((p) => p.name === 'mempool.emzy.de')
  const failover = createFailoverClient([
    new EsploraProvider(badSpec, CHAINS.btc),
    new EsploraProvider(goodSpec, CHAINS.btc),
  ])
  const foStats = await failover.getAddressStats(BTC_ADDR)
  check(
    'failover: bad-first -> real second still returns data',
    typeof foStats.balance.confirmed === 'bigint' && foStats.txCount > 0,
    `confirmed=${foStats.balance.confirmed} txCount=${foStats.txCount}`,
  )
  check(
    'failover: activeProvider is now the healthy second provider',
    failover.activeProvider() === 'mempool.emzy.de',
    failover.activeProvider(),
  )
  // Once the healthy provider is remembered, the next call must not re-touch the
  // dead one — a plain success confirms last-good stickiness.
  const foTip = await failover.getTipHeight()
  check('failover: sticky active provider serves the next call', Number.isInteger(foTip) && foTip > 100000, `tip=${foTip}`)
}

async function pricesSection() {
  // --- price history for the sparklines.
  console.log('\n=== prices ===')
  const hist = await fetchPriceHistory('BTC')
  check(
    'fetchPriceHistory("BTC") returns > 20 downsampled points',
    Array.isArray(hist) && hist.length > 20 && hist.length <= 48,
    `${hist.length} points, first=$${hist[0]?.p?.toFixed(2)} last=$${hist[hist.length - 1]?.p?.toFixed(2)}`,
  )
  check(
    'fetchPriceHistory points are {t:sec, p:usd}, oldest-first',
    hist.length > 1 &&
      hist.every((pt) => Number.isFinite(pt.t) && Number.isFinite(pt.p) && pt.p > 0) &&
      hist[0].t < hist[hist.length - 1].t,
    `t range ${hist[0]?.t}…${hist[hist.length - 1]?.t}`,
  )
}

main().catch((err) => {
  if (isNetworkIssue(err)) {
    console.log(`SKIP  remaining checks — live dependency unavailable: ${String(err?.message ?? err).slice(0, 100)}`)
    process.exit(0)
  }
  console.error('check-providers crashed:', err)
  process.exit(1)
})
