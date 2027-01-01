// health-probes.mjs — what `npm run check:health` asks each service the wallet
// relies on, and how it reads the answers. Kept apart from the runner
// (check-health.mjs), with no network of its own, so check-headers can test it
// offline and prove it covers every host in the CSP.
//
// The services come from the wallet's own configs, so a new one is covered the
// day it is added. Each is asked the calls the wallet really makes: a server
// can answer "which network are you?" and nothing else, as cloudflare-eth.com
// did for who knows how long (found 2026-10-30), and only a real call shows it.
//
// The swap network's two servers (xswapcfg.ts XSWAP_SERVERS, 2026-12-08) are
// the one job that needs EVERY server: the wallet pays a vault only when both
// servers name it, so one of them silent means every swap is refused, and
// fails the check; one saying its own copy of the chain is behind is silent
// too, as the wallet reads it (STALE_SERVER). One that is busy or
// bot-checked is a note, like any other service. A coin or a pair the
// network itself has halted is the network's state, not a server's fault:
// the server answered, and the halt is a note.
// So is a pause of payouts on one of the three coins, which the network keeps
// in its settings and nowhere else. Each server is also asked the two reads
// the wallet's vault check leans on when the servers are a block apart: its
// block height, and the address list as of a block named by number. A server
// that answers for another block than the one asked about can't do that job.
// Its browser permission check is the wider one too (browserAccess): every
// call, from every place the wallet runs, not the first call alone.
//
// The fee name (xswapcfg.ts XSWAP_NAME) is read only once one is set: then
// each server is asked for the name's record, the wallet's own rule
// (xswap.ts checkFeeName, handed in by the runner) judges what they answered,
// a record the rule refuses fails the check, and one that runs out within
// 60 days is a note. With no name set none of that is asked or judged.

/** The three places the wallet runs. The extension's id doesn't matter: a server either allows extensions or it doesn't. */
export const WALLET_ORIGINS = [
  'https://kailah-wallet.netlify.app',
  'https://wallet.photoprompting.org',
  'chrome-extension://aaaabbbbccccddddeeeeffffgggghhhh',
]

// A transaction that paid the test vector's Dogecoin address (spent since,
// still the same bytes): what a raw-transaction source is asked for.
const TEST_TX = { doge: 'd1e3b968a736cf5289af27fe510ea3b5ba086b52dbeba9f927fd0f8658b399ca' }

// Public addresses with real history: the BIP39 test vector's, where it has any.
const TEST = {
  btc: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
  'btc-testnet': 'tb1q6rz28mcfaxtmd6v789l9rrlrusdprr9pqcpvkl',
  ltc: 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh',
  doge: 'DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC',
  evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
  sol: 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk',
  tron: 'TAUN6FwrnwwmaEqYcckffC7wYmbaS6cBiX',
}

/**
 * Hours of history the wallet needs from at least ONE server of a chain. Solana's
 * keyless servers prune (found 2026-11-18: one kept 2.8 days, the other 8 to 40
 * hours). The wallet remembers the activity it has seen (solhistory.ts), but a
 * late retry of a send that got no clear answer is told "it went through after
 * all" only while some server still knows the transaction: pending.ts keeps
 * such a record for 24 hours (FAILED_KEEP_MS).
 */
export const MIN_HISTORY_HOURS = { sol: 24 }
/** A Solana slot, in seconds; close enough to turn a slot span into hours. */
const SOL_SLOT_SECONDS = 0.4

/** Blocks a service may trail the chain's leader by (about two minutes' worth; half an hour on Bitcoin). */
const LAG_BLOCKS = {
  btc: 3,
  'btc-testnet': 5,
  ltc: 6,
  doge: 10,
  base: 60,
  'base-sepolia': 60,
  ethereum: 10,
  arbitrum: 500,
  bnb: 100,
  sol: 300,
  'sol-devnet': 300,
}

const short = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, 90)

/** Something a working service said that is worth a line in the report (a halted coin, say). Kept once. */
export function addNote(ctx, text) {
  if (!(ctx.notes ?? []).includes(text)) ctx.notes = [...(ctx.notes ?? []), text]
}

/** The answer to a JSON-RPC call: `test(result)` says true or what's wrong; an error says itself. */
function rpcResult(text, test) {
  let j
  try {
    j = JSON.parse(text)
  } catch {
    return `not JSON: ${short(text)}`
  }
  if (j === null || typeof j !== 'object') return `not an answer: ${short(text)}`
  if (j.error !== undefined && j.error !== null) return short(j.error.message ?? JSON.stringify(j.error))
  return test(j.result)
}

/** A JSON-RPC answer whose result is a whole number, or null for anything else. */
function rpcNumber(text) {
  try {
    const r = JSON.parse(text)?.result
    return typeof r === 'number' && Number.isSafeInteger(r) && r >= 0 ? r : null
  } catch {
    return null
  }
}

const HEX = /^0x[0-9a-f]+$/i
const isHex = (r) => (typeof r === 'string' && HEX.test(r)) || `unexpected answer: ${short(JSON.stringify(r))}`

/**
 * Said to a transaction that can't be decoded: any real node refuses it in its
 * own words. These words mean the server can't take transactions at all.
 */
const CANNOT_SEND = /cannot fulfill|method not found|not supported|not allowed|disabled|forbidden|unauthori[sz]ed|api key|internal error/i
const refusesGarbage = (text) => {
  let j
  try {
    j = JSON.parse(text)
  } catch {
    return `not JSON: ${short(text)}`
  }
  if (j?.error === undefined || j?.error === null) return 'accepted a transaction that can\'t be decoded'
  const message = String(j.error.message ?? '')
  return CANNOT_SEND.test(message) ? `can't take transactions: ${short(message)}` : true
}

const post = (method, params) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
})
const postJson = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

function evmRpc(chain, url) {
  const a = TEST.evm
  const balanceOf = `0x70a08231${a.slice(2).toLowerCase().padStart(64, '0')}`
  const call = (label, method, params, test = isHex) => ({
    label,
    url,
    init: post(method, params),
    check: (text) => rpcResult(text, test),
  })
  return {
    chainId: chain.id,
    network: chain.name,
    role: 'node',
    name: new URL(url).host,
    host: new URL(url).host,
    preflight: true,
    calls: [
      {
        label: 'latest block',
        url,
        init: post('eth_blockNumber', []),
        check: (text, ctx) =>
          rpcResult(text, (r) => {
            if (typeof r !== 'string' || !HEX.test(r)) return `unexpected answer: ${short(JSON.stringify(r))}`
            ctx.height = Number.parseInt(r, 16)
            return true
          }),
      },
      call('balance', 'eth_getBalance', [a, 'latest']),
      call('token balance', 'eth_call', [{ to: chain.token.address, data: balanceOf }, 'latest']),
      call('nonce', 'eth_getTransactionCount', [a, 'latest']),
      call('fee data', 'eth_getBlockByNumber', ['latest', false], (r) => (r !== null && typeof r === 'object') || 'no block'),
      call('gas estimate', 'eth_estimateGas', [{ from: a, to: a, value: '0x0' }]),
      { label: 'takes transactions', url, init: post('eth_sendRawTransaction', ['0x00']), check: refusesGarbage },
    ],
  }
}

function blockscout(chain) {
  const url = `${chain.blockscoutBase}/addresses/${TEST.evm}/transactions`
  return {
    chainId: chain.id,
    network: chain.name,
    role: 'explorer',
    name: new URL(url).host,
    host: new URL(url).host,
    calls: [{ label: 'history', url, check: (t) => t.includes('"items"') || `unexpected answer: ${short(t)}` }],
  }
}

function solRpc(chain, url) {
  const a = TEST.sol
  const call = (label, method, params, test = (r) => r !== undefined || 'no result') => ({
    label,
    url,
    init: post(method, params),
    check: (text) => rpcResult(text, test),
  })
  return {
    chainId: chain.id,
    network: chain.name,
    role: 'node',
    name: new URL(url).host,
    host: new URL(url).host,
    preflight: true,
    calls: [
      {
        label: 'block height',
        url,
        init: post('getEpochInfo', [{ commitment: 'confirmed' }]),
        check: (text, ctx) =>
          rpcResult(text, (r) => {
            if (typeof r?.blockHeight !== 'number') return 'no block height'
            ctx.height = r.blockHeight
            return true
          }),
      },
      // How far back this server goes. Not calls the wallet makes, and a server
      // that won't say isn't failed for it: its depth is just not known.
      {
        label: 'oldest block kept',
        url,
        init: post('getFirstAvailableBlock', []),
        check: (text, ctx) => {
          const first = rpcNumber(text)
          if (first !== null) ctx.firstBlock = first
          return true
        },
      },
      {
        label: 'newest block',
        url,
        init: post('getSlot', [{ commitment: 'confirmed' }]),
        check: (text, ctx) => {
          const slot = rpcNumber(text)
          if (slot !== null && ctx.firstBlock !== undefined && slot >= ctx.firstBlock) {
            ctx.historyHours = ((slot - ctx.firstBlock) * SOL_SLOT_SECONDS) / 3600
          }
          return true
        },
      },
      call('balance', 'getBalance', [a, { commitment: 'confirmed' }]),
      call('account', 'getAccountInfo', [a, { encoding: 'base64', commitment: 'confirmed' }]),
      call('blockhash', 'getLatestBlockhash', [{ commitment: 'confirmed' }], (r) => typeof r?.value?.blockhash === 'string' || 'no blockhash'),
      {
        label: 'history',
        url,
        init: post('getSignaturesForAddress', [a, { limit: 1, commitment: 'confirmed' }]),
        check: (text, ctx) =>
          rpcResult(text, (r) => {
            if (!Array.isArray(r)) return `unexpected answer: ${short(JSON.stringify(r))}`
            ctx.signature = r[0]?.signature
            return true
          }),
      },
      {
        label: 'a transaction',
        url,
        skip: (ctx) => ctx.signature === undefined,
        init: (ctx) => post('getTransaction', [ctx.signature, { encoding: 'base64', commitment: 'confirmed', maxSupportedTransactionVersion: 1 }]),
        check: (text, ctx) =>
          rpcResult(text, (r) => {
            ctx.rawTx = Array.isArray(r?.transaction) ? r.transaction[0] : undefined
            return r !== null || 'it doesn\'t have a recent transaction'
          }),
      },
      {
        label: 'simulation',
        url,
        skip: (ctx) => ctx.rawTx === undefined,
        init: (ctx) => post('simulateTransaction', [ctx.rawTx, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]),
        check: (text) => rpcResult(text, (r) => r?.value !== undefined || 'no simulation result'),
      },
      { label: 'takes transactions', url, init: post('sendTransaction', ['AAAA', { encoding: 'base64' }]), check: refusesGarbage },
    ],
  }
}

function tronApi(chain, tronAddressToHex) {
  const a = TEST.tron
  const noError = (test) => (text) => {
    let j
    try {
      j = JSON.parse(text)
    } catch {
      return `not JSON: ${short(text)}`
    }
    if (j?.Error !== undefined || j?.error !== undefined) return short(j.Error ?? j.error)
    return test(j)
  }
  const host = new URL(chain.api).host
  return {
    chainId: chain.id,
    network: chain.name,
    role: 'node',
    name: host,
    host,
    preflight: true,
    gapMs: 1_100, // one call in each second of TronGrid's keyless limit
    calls: [
      {
        label: 'latest block',
        url: `${chain.api}/wallet/getnowblock`,
        init: postJson({}),
        check: (text, ctx) =>
          noError((j) => {
            const n = j?.block_header?.raw_data?.number
            if (typeof n !== 'number') return 'no block'
            ctx.height = n
            return true
          })(text),
      },
      { label: 'account', url: `${chain.api}/wallet/getaccount`, init: postJson({ address: a, visible: true }), check: noError(() => true) },
      {
        label: 'USDT balance',
        url: `${chain.api}/wallet/triggerconstantcontract`,
        init: postJson({
          owner_address: a,
          contract_address: chain.usdt.contract,
          function_selector: 'balanceOf(address)',
          parameter: tronAddressToHex(a).slice(2).padStart(64, '0'),
          visible: true,
        }),
        check: noError((j) => Array.isArray(j?.constant_result) || 'no contract result'),
      },
      {
        label: 'history',
        url: `${chain.api}/v1/accounts/${a}/transactions?limit=1`,
        check: noError((j) => Array.isArray(j?.data) || 'no history list'),
      },
    ],
  }
}

/**
 * A source of raw transactions alone (SoChain): asked for a known
 * transaction, the one call the wallet makes of it, whose bytes the wallet's
 * own code rebuilds from the answer and hashes (`sochainTxid`). Its tip, read
 * from the same answer (the block plus confirmations), is held to the chain's
 * data services. A job of its own, so it can't stand in for the services that
 * list coins; and a job of backups only, so its being down is a note while a
 * regular service of the chain that serves the same transactions answers
 * (`rawTx`: BlockCypher), and a failure when none does (verdictOf).
 */
function rawTxSource(chain, spec, sochainTxid) {
  const id = TEST_TX[chain.id]
  const json = (t) => {
    try {
      return JSON.parse(t)
    } catch {
      return undefined
    }
  }
  return {
    chainId: chain.id,
    network: chain.name,
    role: 'rawtx',
    name: spec.name,
    host: new URL(spec.base).host,
    backup: true,
    calls: [
      {
        label: 'raw transaction',
        url: `${spec.base}/transaction/${chain.ticker}/${id}`,
        check: (t, ctx) => {
          let rebuilt
          try {
            rebuilt = sochainTxid(json(t))
          } catch (e) {
            return `can't rebuild a transaction from it (${e?.message ?? e}): ${short(t)}`
          }
          if (rebuilt !== id) return `the transaction rebuilt from its answer isn't ${id.slice(0, 12)}…`
          const { block_height: h, confirmations: c } = json(t).data
          if (Number.isSafeInteger(h) && Number.isSafeInteger(c) && h > 0 && c > 0) ctx.height = h + c - 1
          return true
        },
      },
    ],
  }
}

function utxoProvider(chain, spec) {
  const a = TEST[chain.id]
  const host = new URL(spec.base).host
  const tipOk = (read) => (text, ctx) => {
    const n = read(text)
    if (!Number.isSafeInteger(n) || n <= 0) return `no block height: ${short(text)}`
    ctx.height = n
    return true
  }
  const fromJson = (text) => {
    try {
      return JSON.parse(text)?.height
    } catch {
      return undefined
    }
  }
  const calls =
    spec.kind === 'esplora'
      ? [
          { label: 'tip', url: `${spec.base}/blocks/tip/height`, check: tipOk((t) => (/^\d+$/.test(t.trim()) ? Number(t) : NaN)) },
          { label: 'address', url: `${spec.base}/address/${a}`, check: (t) => t.includes('chain_stats') || `can't look up addresses: ${short(t)}` },
        ]
      : spec.kind === 'blockcypher'
        ? [
            { label: 'tip', url: spec.base, check: tipOk(fromJson) },
            { label: 'address', url: `${spec.base}/addrs/${a}/balance`, check: (t) => t.includes('balance') || `can't look up addresses: ${short(t)}` },
          ]
        : [
            { label: 'tip', url: `${spec.base}/block/tip`, check: tipOk(fromJson) },
            { label: 'address', url: `${spec.base}/address/${a}?limit=1`, check: (t) => t.trim().startsWith('[') || `can't look up addresses: ${short(t)}` },
          ]
  return {
    chainId: chain.id,
    network: chain.name,
    role: 'data',
    name: spec.name,
    host,
    backup: spec.backupOnly === true,
    // it serves raw transactions too (Bitcore has no endpoint for them)
    rawTx: spec.kind !== 'bitcore',
    gapMs: spec.kind === 'blockcypher' ? 500 : 250,
    calls,
  }
}

/** The coins a swap can start from, as the swap network names their chains (its pools are CHAIN.CHAIN). */
const SWAP_FROM = { BTC: 'Bitcoin', DOGE: 'Dogecoin', LTC: 'Litecoin' }
/**
 * The quote asked of each swap server: 4,000 DOGE to Bitcoin, in the network's
 * 1e8 units, for a swap in one piece, as the wallet asks. About $195 on
 * 2026-12-08, when the network's minimum for the pair was about 60 DOGE.
 */
const SWAP_QUOTE_DOGE = '400000000000'
/** The network's answer (HTTP 400) to a quote for a pair it has stopped trading, recorded 2026-12-08. */
const TRADING_HALTED = /trading is halted/i
/**
 * A server's refusal because ITS copy of the chain is behind (HTTP 400, the
 * network's code 3, "refusing quote on node with stale state…"): about that
 * server for now, not about the swap. The wallet reads it as no answer and
 * asks the other server (xswap.ts getOne and its STALE_SERVER, word for word;
 * check-headers E9d2 holds the two to each other), and so does this check
 * (classifyAnswer): a server that gave no usable answer, never one that
 * can't do the job.
 */
export const STALE_SERVER = /refusing quote on node with stale state/i

/**
 * The message of a refusal in the network's own form, as xswap.ts getOne
 * tests one: a body that is JSON, an object with a numeric `code` and a
 * string `message`. Null for anything else (a gateway's page, a proxy's "bad
 * request", a body cut short).
 */
function ownWords(text) {
  let j
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  return j !== null && typeof j === 'object' && !Array.isArray(j) && typeof j.code === 'number' && typeof j.message === 'string' ? j.message : null
}

/**
 * The names the wallet looks up in the network's settings to see whether
 * payouts on a chain are paused (xswap.ts payoutsPaused): signing, for every
 * chain or for this one, and "outbound" likewise, which the network's next
 * version adds. Restated here so this file needs nothing of the wallet's to
 * read a settings list; check-headers E9i holds the reading below to the
 * wallet's function, name by name and on the recorded lists.
 */
const pauseNames = (chain) => ['HALTSIGNING', `HALTSIGNING${chain}`, 'HALTOUTBOUND', `HALTOUTBOUND${chain}`]
/**
 * Whether a setting is in force, as the wallet reads one: there, and above 0
 * (the network writes the block a setting took force at, so any figure above
 * 0 counts). One that is there and is no number reads as in force.
 */
const settingOn = (value) => {
  if (value === undefined) return false
  if (typeof value === 'number') return value > 0
  return typeof value !== 'string' || !/^\d{1,30}$/.test(value) || BigInt(value) > 0n
}

/**
 * How far back the block is that each server is asked about by number. The
 * wallet names the newest block either server has; this check names one from
 * a minute earlier, because only an older block can show a server that
 * ignores the number: that one answers with its newest list, whose block is
 * not the one asked about.
 */
const SWAP_BLOCKS_BACK = 10
/** The header in which each answer of a swap server states the block it is for (both sent it on 2026-12-08). */
export const SWAP_BLOCK_HEADER = 'grpc-metadata-x-cosmos-block-height'

/** The network's words for a fee name it has no record of (HTTP 400 with its code 3, from both servers, 2026-12-09). */
const NO_SUCH_NAME = /THORName doesn't exist/i
/** Blocks in a day at the network's six seconds a block: the wallet's week of margin for a fee name is 100,800. */
const SWAP_BLOCKS_A_DAY = 14_400
/** A fee name that runs out within this many days is a note. The wallet stops swapping a week before it does. */
export const NAME_WARN_DAYS = 60

/**
 * One server of the swap network (xswap.ts asks them with plain GETs and no
 * headers of its own, so there is no preflight to check). The calls are the
 * ones a swap needs: where to send (inbound addresses), which vaults are
 * active (the wallet pays one only when both servers list it), the pools, the
 * network's settings (a pause of payouts is written only there), the block
 * height and the address list as of a named block (what the wallet asks both
 * servers when they name different vaults), a quote, and a swap's progress.
 * `feeName` is `{ fee, check, servers }` once a fee name is set: then the
 * name's record is read too, for verdictOf to judge. `allNeeded`: see
 * verdictOf.
 */
function swapServer(server, feeName) {
  const host = new URL(server.base).host
  const json = (text) => {
    try {
      return JSON.parse(text)
    } catch {
      return undefined
    }
  }
  /** What an address list lacks for a swap to be sent, or null. */
  const noAddressFor = (rows) => {
    for (const [chain, coin] of Object.entries(SWAP_FROM)) {
      const row = rows.find((r) => r?.chain === chain)
      if (typeof row?.pub_key !== 'string' || row.pub_key === '' || typeof row.address !== 'string' || row.address === '') {
        return `no ${coin} address to send a swap to`
      }
    }
    return null
  }
  const nameCalls =
    feeName === null
      ? []
      : [
          {
            label: 'fee name',
            url: `${server.base}/thorchain/thorname/${encodeURIComponent(feeName.fee.name)}`,
            // any record is kept as it came: whether it is the right one is the wallet's rule to say (verdictOf)
            check: (text, ctx) => {
              const record = json(text)
              if (record === null || typeof record !== 'object' || Array.isArray(record)) return `no record of the fee name: ${short(text)}`
              ctx.feeRecord = record
              return true
            },
            // "No such name" is the network's own answer, from a server that works.
            // The wallet reads it as a record with nothing in it, and so does this.
            refusal: (text, ctx) => {
              const said = json(text)
              if (said?.code !== 3 || typeof said.message !== 'string' || !NO_SUCH_NAME.test(said.message)) return null
              ctx.feeRecord = {}
              return `the network has no record of the fee name "${feeName.fee.name}"`
            },
          },
        ]
  return {
    chainId: null,
    network: 'Swap network',
    role: 'swaps',
    name: host,
    host,
    allNeeded: true,
    calls: [
      {
        label: 'inbound addresses',
        url: `${server.base}/thorchain/inbound_addresses`,
        check: (text, ctx) => {
          const rows = json(text)
          if (!Array.isArray(rows)) return `no address list: ${short(text)}`
          const lacks = noAddressFor(rows)
          if (lacks !== null) return lacks
          for (const [chain, coin] of Object.entries(SWAP_FROM)) {
            const row = rows.find((r) => r?.chain === chain)
            if (row.halted === true || row.global_trading_paused === true || row.chain_trading_paused === true) {
              addNote(ctx, `the network has stopped ${coin} swaps for now`)
            }
          }
          return true
        },
      },
      {
        label: 'vault list',
        url: `${server.base}/thorchain/vaults/asgard`,
        check: (text, ctx) => {
          const rows = json(text)
          if (!Array.isArray(rows)) return `no vault list: ${short(text)}`
          const active = rows.filter((v) => v?.status === 'ActiveVault' && typeof v.pub_key === 'string' && v.pub_key !== '').map((v) => v.pub_key)
          if (active.length === 0) return 'no active vault in its list'
          ctx.vaultKeys = active.sort()
          return true
        },
      },
      {
        label: 'pools',
        url: `${server.base}/thorchain/pools`,
        check: (text, ctx) => {
          const rows = json(text)
          if (!Array.isArray(rows)) return `no pool list: ${short(text)}`
          for (const [chain, coin] of Object.entries(SWAP_FROM)) {
            const pool = rows.find((p) => p?.asset === `${chain}.${chain}`)
            if (pool === undefined) return `no ${coin} pool`
            if (pool.status !== 'Available' || pool.trading_halted === true) addNote(ctx, `the network's ${coin} pool isn't trading for now`)
          }
          return true
        },
      },
      {
        label: 'settings',
        url: `${server.base}/thorchain/mimir`,
        check: (text, ctx) => {
          const list = json(text)
          if (list === null || typeof list !== 'object' || Array.isArray(list)) return `no settings list: ${short(text)}`
          // One name missing is a setting nobody made. All of them missing is a
          // list the wallet reads nothing from: a pause of payouts would then
          // go unseen, whether the server cut its list or the network renamed
          // its settings.
          const read = [...new Set(Object.keys(SWAP_FROM).flatMap(pauseNames))]
          if (!read.some((name) => Object.hasOwn(list, name))) {
            return `its settings list holds none of the names the wallet reads for a pause of payouts (${read[0]}, ${read[1]} and the like)`
          }
          for (const [chain, coin] of Object.entries(SWAP_FROM)) {
            if (pauseNames(chain).some((name) => settingOn(list[name]))) addNote(ctx, `the network has paused ${coin} payouts for now`)
          }
          return true
        },
      },
      {
        label: 'block height',
        url: `${server.base}/thorchain/lastblock/BTC`,
        check: (text, ctx) => {
          const rows = json(text)
          const row = Array.isArray(rows) ? rows.find((r) => Number.isSafeInteger(r?.thorchain) && r.thorchain > 0) : undefined
          if (row === undefined) return `no block height: ${short(text)}`
          ctx.height = row.thorchain
          return true
        },
      },
      {
        label: 'addresses at a named block',
        url: (ctx) => `${server.base}/thorchain/inbound_addresses?height=${ctx.height - SWAP_BLOCKS_BACK}`,
        // `heard.block` is the block the server says this answer is for (SWAP_BLOCK_HEADER), or null
        check: (text, ctx, heard) => {
          const rows = json(text)
          if (!Array.isArray(rows)) return `no address list for a named block: ${short(text)}`
          const lacks = noAddressFor(rows)
          if (lacks !== null) return `${lacks} at a named block`
          const asked = String(ctx.height - SWAP_BLOCKS_BACK)
          const block = heard?.block ?? null
          if (block === null) {
            // Without it nothing here separates the list of that block from the newest one.
            addNote(ctx, "nothing about which block its named-block answer is for (the header that stated it is gone), so this check can't tell whether it still honours a named block")
            return true
          }
          return String(block).trim() === asked || `asked for the addresses as of block ${asked}, it answered for block ${short(block)}: it no longer honours a named block`
        },
      },
      ...nameCalls,
      {
        label: 'a quote',
        url:
          `${server.base}/thorchain/quote/swap?from_asset=DOGE.DOGE&to_asset=BTC.BTC&amount=${SWAP_QUOTE_DOGE}` +
          `&destination=${TEST.btc}&streaming_interval=1&streaming_quantity=1`,
        check: (text) => {
          const q = json(text)
          const quoted = typeof q?.expected_amount_out === 'string' && /^[1-9]\d*$/.test(q.expected_amount_out) && q.fees !== null && typeof q.fees === 'object'
          return quoted || `no quote: ${short(text)}`
        },
        // a refusal that a working server gives: the note it becomes, or null
        refusal: (text) => (TRADING_HALTED.test(text) ? 'the network has halted Dogecoin to Bitcoin swaps for now' : null),
      },
      {
        label: 'swap progress',
        // an id the network has never seen: it still answers, with the first stage not started
        url: `${server.base}/thorchain/tx/status/${'0'.repeat(64)}`,
        check: (text) => {
          const stages = json(text)?.stages
          return (stages !== null && typeof stages === 'object') || `no progress answer: ${short(text)}`
        },
      },
    ],
  }
}

/**
 * Whether a fee name is set, so that its record is to be read and judged.
 * `feeName` is what the runner hands over: `{ fee, check, servers }`, the
 * wallet's fee (xswapcfg.ts xswapFee), its rule for the name's record
 * (xswap.ts checkFeeName) and how many servers that rule wants an answer
 * from. Left out, or with the name empty (a build with swaps switched off;
 * the wallet's own has been set since 2026-12-16), there is nothing to read.
 */
const feeNameSet = (feeName) => typeof feeName?.fee?.name === 'string' && feeName.fee.name !== ''

/** Every service the wallet relies on, from its own configs. `feeName`: see feeNameSet. */
export function servicesFor({ CHAINS, EVM_CHAINS, SOL_CHAINS, TRON_CHAINS, tronAddressToHex, XSWAP_SERVERS, feeName = null, sochainTxid }) {
  const services = []
  for (const chain of Object.values(CHAINS)) {
    for (const spec of chain.providers) services.push(spec.kind === 'sochain' ? rawTxSource(chain, spec, sochainTxid) : utxoProvider(chain, spec))
  }
  for (const chain of Object.values(EVM_CHAINS)) {
    for (const url of chain.rpcs) services.push(evmRpc(chain, url))
    if (chain.blockscoutBase) services.push(blockscout(chain))
  }
  for (const chain of Object.values(SOL_CHAINS)) for (const url of chain.rpcs) services.push(solRpc(chain, url))
  for (const chain of Object.values(TRON_CHAINS)) services.push(tronApi(chain, tronAddressToHex))
  // prices.ts and solswap.ts build their URLs inline; check-headers holds this
  // list to the CSP, so a new host there can't go unprobed
  const prices = (name, url, test) => ({
    chainId: null,
    network: 'Prices',
    role: 'prices',
    name,
    host: new URL(url).host,
    calls: [{ label: 'price', url, check: (t) => test(t) || `unexpected answer: ${short(t)}` }],
  })
  services.push(
    prices('api.coinbase.com', 'https://api.coinbase.com/v2/prices/BTC-USD/spot', (t) => t.includes('amount')),
    prices('api.exchange.coinbase.com', 'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=21600', (t) => t.trim().startsWith('[')),
    prices('api.coingecko.com', 'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=7', (t) => t.includes('"prices"')),
  )
  const jup =
    `https://api.jup.ag/swap/v2/build?inputMint=So11111111111111111111111111111111111111112` +
    `&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=100000000&taker=${TEST.sol}&slippageBps=50`
  services.push({
    chainId: null,
    network: 'Swaps',
    role: 'swaps',
    name: 'api.jup.ag',
    host: 'api.jup.ag',
    calls: [{ label: 'a route', url: jup, check: (t) => t.includes('swapInstruction') || `no route: ${short(t)}` }],
  })
  // the swap network for Bitcoin, Dogecoin and Litecoin: a job of its own
  // (Jupiter's is "Swaps"), since this one needs both of its servers
  for (const server of XSWAP_SERVERS) services.push(swapServer(server, feeNameSet(feeName) ? feeName : null))
  return services
}

const BUSY_WORDS = /rate.?limit|too many|limit exceeded|try again|overloaded|capacity|throttl/i

/** What classifyAnswer says of an answer a browser at `origin` may not read. */
const unreadableBy = (origin) => `browsers can't read its answers (${origin})`

/**
 * One call's answer, as a state:
 *   ok         it did the job, and a browser at this origin may read it
 *   busy       it refused for now (too many requests): nothing to conclude
 *   bot-check  a bot check turned this script away: nothing to conclude
 *   down       a server error, or a swap server saying its own copy of the
 *              chain is behind (STALE_SERVER), which the wallet reads as no
 *              answer too (see also classifyNoAnswer)
 *   broken     it answers, but can't do the job
 *
 * `refusal` is what the call's own `refusal(text, ctx)` made of an answer that
 * isn't a 2xx: a note when the refusal is one a working service gives (the
 * swap network's HTTP 400 for a pair it has halted, or for a fee name it has
 * no record of), else null. Such an answer is ok and carries the note; a
 * browser must still be allowed to read it.
 */
export function classifyAnswer({ status, text, acao, cfMitigated, origin, verdict, refusal = null }) {
  if (status === 429) return { state: 'busy', detail: 'too many requests just now' }
  if (status === 403 && (cfMitigated === true || /just a moment|cf-chl|challenge-platform/i.test(text))) {
    return { state: 'bot-check', detail: 'a bot check turned this script away' }
  }
  if (status >= 500) return { state: 'down', detail: `server error (HTTP ${status})` }
  // only in the network's own form, as the wallet reads it
  if (status >= 400 && status < 500 && STALE_SERVER.test(ownWords(text) ?? '')) {
    return { state: 'down', detail: `its copy of the chain is behind (HTTP ${status})` }
  }
  const refused = status < 200 || status >= 300
  const expected = refused && typeof refusal === 'string' && refusal !== ''
  if (refused && !expected) {
    return BUSY_WORDS.test(text)
      ? { state: 'busy', detail: short(text) }
      : { state: 'broken', detail: short(text) === '' ? `HTTP ${status}` : `HTTP ${status}: ${short(text)}` }
  }
  if (!refused && verdict !== true) {
    return BUSY_WORDS.test(String(verdict)) ? { state: 'busy', detail: short(verdict) } : { state: 'broken', detail: String(verdict) }
  }
  if (acao !== '*' && acao !== origin) return { state: 'broken', detail: unreadableBy(origin) }
  return expected ? { state: 'ok', detail: '', note: refusal } : { state: 'ok', detail: '' }
}

/**
 * What a broken answer to the permission check (browserAccess) is, in words
 * that say what it is. "Browsers at X are refused" only where it is so: an
 * answer a browser at X may not read (no Access-Control-Allow-Origin for X),
 * or a 4xx not in the network's own form, which is something in front of the
 * network turning X away (a gateway's page, a firewall's "forbidden"). A
 * refusal in the network's own words that X may read is named as that, and
 * any other status as what it was.
 */
function accessProblem({ status, text, acao, origin, detail }) {
  if (detail === unreadableBy(origin)) return detail
  const readable = acao === '*' || acao === origin
  const own = status >= 400 && status < 500 && ownWords(text) !== null
  if (!readable || (status >= 400 && status < 500 && !own)) return `browsers at ${origin} are refused (${detail})`
  return own ? `asked from ${origin}, the network refused it in its own words (${detail})` : `asked from ${origin}, it answered ${detail}`
}

export function classifyNoAnswer(err) {
  const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError'
  return { state: 'down', detail: timedOut ? 'no answer in time' : `no answer (${err?.cause?.code ?? err?.message ?? 'network error'})` }
}

/** Whether a browser at `origin` may POST JSON to the service, from its answer to a preflight. */
export function preflightProblem({ status, acao, acah, origin }) {
  if (status < 200 || status >= 300) return status === 429 ? null : `browsers at ${origin} are refused (HTTP ${status})`
  if (acao !== '*' && acao !== origin) return `browsers at ${origin} are refused`
  if (acah !== null && acah !== '*' && !/content-type/i.test(acah)) return `browsers at ${origin} can't send JSON`
  return null
}

/**
 * Whether browsers at every place the wallet runs (WALLET_ORIGINS) may read a
 * service's answers: null, or what stops them. The runner hands over its fetch
 * with its deadline (`get(url, init)`), its timer (`sleep`) and its pause
 * before a second try (`retryMs`), so this file still has no network of its
 * own and check-headers runs the loop offline (E9q). `ctx` is what the
 * service's calls left there when the runner asked them, all of them ok.
 *
 * Most services are asked about their first call alone, once from each place,
 * as a preflight for those that take JSON; an answer that never came says
 * nothing about permission and ends it. That is three requests a service,
 * BlockCypher's included.
 *
 * The job that needs every server (`allNeeded`: the swap network's two) is
 * asked about EVERY call: the wallet swaps only when each call to each server
 * works, and a server could let any origin read one path and only listed ones
 * the rest. Each call is asked as the runner asked it, a plain GET (E9), at
 * the address built from `ctx` (the named block) and left out where its
 * `skip` says so (the fee name's call is there only while a name is set),
 * from the places the runner's own calls didn't come from: those came from
 * WALLET_ORIGINS[0], and classifyAnswer held each answer to it. Each answer is
 * read as classifyAnswer reads one, its content already judged: a refusal the
 * call expects (a pair the network has halted, a fee name it doesn't know)
 * passes when browsers may read it; one browsers may not read, or a refusal
 * the call doesn't expect, is asked once more and then is the problem, in
 * words that say which it is (accessProblem). A busy, bot-checked, failing
 * or silent answer says nothing about permission, and neither does a server
 * saying its own copy of the chain is behind, which the wallet takes for no
 * answer and asks the other server: each is a note, and nothing after it is
 * asked.
 */
export async function browserAccess(service, ctx, { get, sleep, retryMs = 1_500 }) {
  const gap = service.gapMs ?? 250
  if (service.allNeeded !== true) {
    const url = service.calls[0].url
    for (const origin of WALLET_ORIGINS) {
      try {
        const res = service.preflight
          ? await get(url, {
              method: 'OPTIONS',
              headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
            })
          : await get(url, { headers: { Origin: origin } })
        await res.arrayBuffer()
        const problem = preflightProblem({
          status: res.status,
          acao: res.headers.get('access-control-allow-origin'),
          acah: service.preflight ? res.headers.get('access-control-allow-headers') : null,
          origin,
        })
        if (problem !== null) return problem
      } catch {
        return null // no answer says nothing about permission, and the calls already showed it answers
      }
      await sleep(gap)
    }
    return null
  }
  const readFrom = async (call, url, origin) => {
    try {
      const res = await get(url, { headers: { Origin: origin } })
      const text = await res.text()
      const acao = res.headers.get('access-control-allow-origin')
      const a = classifyAnswer({
        status: res.status,
        text,
        acao,
        cfMitigated: res.headers.get('cf-mitigated') !== null,
        origin,
        verdict: true,
        // a copy: the record the runner kept stays as the runner read it
        refusal: res.ok ? null : (call.refusal?.(text, { ...ctx }) ?? null),
      })
      return a.state === 'broken' ? { ...a, detail: accessProblem({ status: res.status, text, acao, origin, detail: a.detail }) } : a
    } catch (e) {
      return classifyNoAnswer(e)
    }
  }
  const others = WALLET_ORIGINS.slice(1)
  for (const call of service.calls) {
    if (call.skip?.(ctx) === true) continue
    const url = typeof call.url === 'function' ? call.url(ctx) : call.url
    for (const origin of others) {
      let a = await readFrom(call, url, origin)
      if (a.state === 'broken' || a.state === 'down') {
        await sleep(retryMs)
        a = await readFrom(call, url, origin)
      }
      if (a.state === 'broken') return `${call.label}: ${a.detail}`
      if (a.state !== 'ok') {
        addNote(
          ctx,
          `nothing usable to "${call.label}" asked from ${origin} (${a.detail}), so this check can't say whether every place the wallet runs may read that call and the ones after it`,
        )
        return null
      }
      await sleep(gap)
    }
  }
  return null
}

/**
 * One service, probed as `npm run check:health` probes it, into the line the
 * report shows. The runner hands over its own `ask(call, ctx)` (one call from
 * WALLET_ORIGINS[0], read by classifyAnswer, with `ms` beside the state), its
 * fetch with its deadline (`get`), its timer (`sleep`), its pause before a
 * second try (`retryMs`) and what counts as slow (`slowMs`), so this file
 * still has no network of its own and check-headers runs the whole probe
 * offline (E9q2).
 *
 * The calls go in order, a gap between them. A broken or silent answer is
 * asked once more, since one glitch isn't a broken service; the first call
 * that still isn't ok sets the line and ends the calls. Only a service whose
 * every call was ok gets the browser permission check (browserAccess), and a
 * problem there is the line. What the calls left in `ctx` (a height, the
 * history kept, notes, a vault list, a fee name's record) is carried onto it.
 */
export async function probeService(service, { ask, get, sleep, retryMs = 1_500, slowMs = 6_000 }) {
  const ctx = {}
  const r = { ...service, calls: undefined, state: 'ok', detail: '', ms: 0 }
  for (const call of service.calls) {
    if (call.skip?.(ctx) === true) continue
    let a = await ask(call, ctx)
    // one glitch isn't a broken service: only a second bad answer counts
    if (a.state === 'broken' || a.state === 'down') {
      await sleep(retryMs)
      a = await ask(call, ctx)
    }
    r.ms = Math.max(r.ms, a.ms)
    if (a.note !== undefined) addNote(ctx, a.note)
    if (a.state !== 'ok') {
      r.state = a.state
      r.detail = `${call.label}: ${a.detail}`
      break
    }
    await sleep(service.gapMs ?? 250)
  }
  if (r.state === 'ok') {
    // every place the wallet runs: the first call of most services, every call of the swap servers'
    const problem = await browserAccess(service, ctx, { get, sleep, retryMs })
    if (problem !== null) {
      r.state = 'broken'
      r.detail = problem
    } else if (r.ms > slowMs) {
      r.state = 'slow'
    }
  }
  if (ctx.height !== undefined) r.height = ctx.height
  if (ctx.historyHours !== undefined) r.historyHours = ctx.historyHours
  if (ctx.notes !== undefined) r.notes = ctx.notes
  if (ctx.vaultKeys !== undefined) r.vaultKeys = ctx.vaultKeys
  if (ctx.feeRecord !== undefined) r.feeRecord = ctx.feeRecord
  return r
}

/** Marks a service that trails the others on its chain by more than that chain allows. */
export function markLagging(results) {
  // a raw-transaction source follows the chain its data services do
  const group = (role) => (role === 'rawtx' ? 'data' : role)
  for (const r of results) {
    if (r.state !== 'ok' || r.height === undefined || r.chainId === null) continue
    const peers = results.filter((p) => p.chainId === r.chainId && group(p.role) === group(r.role) && p.height !== undefined)
    const leader = peers.reduce((best, p) => (p.height > best.height ? p : best), r)
    const behind = leader.height - r.height
    if (behind > (LAG_BLOCKS[r.chainId] ?? Infinity)) {
      r.state = 'lagging'
      r.detail = `${behind} blocks behind ${leader.name}`
    }
  }
  return results
}

const hoursText = (h) => (h < 48 ? `${Math.round(h)} hours` : `${(h / 24).toFixed(1)} days`)
const answering = (r) => r.state === 'ok' || r.state === 'slow' || r.state === 'lagging'

/** Says on a working service's line how much history it keeps, where that was measured. */
export function markHistory(results) {
  for (const r of results) {
    if (r.state === 'ok' && r.historyHours !== undefined && !r.detail) r.detail = `keeps about ${hoursText(r.historyHours)} of history`
  }
  return results
}

/** Says on a working service's line what it reported along the way (a coin the swap network has halted). */
export function markNotes(results) {
  for (const r of results) {
    if (r.state === 'ok' && (r.notes ?? []).length > 0 && !r.detail) r.detail = r.notes.join('; ')
  }
  return results
}

/** A fee name's record in a few words, for the line that says the wallet's rule refused it. */
function nameRecordShown(record) {
  if (record === null || typeof record !== 'object' || Object.keys(record).length === 0) return 'no record of the name'
  const paid = (Array.isArray(record.aliases) ? record.aliases : []).filter((a) => a?.chain === 'THOR').map((a) => short(a.address))
  const coin = record.preferred_asset === undefined || record.preferred_asset === '' || record.preferred_asset === '.' ? 'none' : short(record.preferred_asset)
  return (
    `owner ${short(record.owner ?? 'none')}, fee paid to ${paid.join(' and ') || 'no address on the network\'s own chain'}, ` +
    `payout coin ${coin}, registered to block ${short(record.expire_block_height ?? 'none')}`
  )
}

/** The block a fee name's record runs out at, as the wallet reads it (a number, or digits), or null. */
function nameEnds(record) {
  const written = record?.expire_block_height
  const ends = typeof written === 'string' && /^\d{1,15}$/.test(written) ? Number(written) : written
  return typeof ends === 'number' && Number.isSafeInteger(ends) ? ends : null
}

/**
 * The fee name's record, by the wallet's own rule. The rule wants a record
 * and a height from every server, and a server that gave neither here already
 * has a line of its own, so the rule is run on the servers that gave both: one
 * probed alone is judged alone. What the rule refuses is a failure of the
 * check and not of a server: the wallet would refuse every swap. The words
 * are the wallet's; what each server shows follows them, because the rule
 * itself says only that it refused.
 */
function judgeFeeName(job, list, feeName, fails, warns) {
  const read = list.filter((r) => answering(r) && r.feeRecord !== undefined && r.height !== undefined)
  if (read.length === 0) return
  const name = feeName.fee.name
  const slots = Array.from({ length: feeName.servers }, (_, i) => read[i % read.length])
  try {
    feeName.check(slots.map((r) => r.feeRecord), slots.map((r) => r.height), feeName.fee)
  } catch (e) {
    fails.push(
      `${job}: the fee name "${name}" fails the wallet's own check of its record, so the wallet refuses every swap ("${e?.message ?? e}"). ` +
        `${read.map((r) => `${r.name} shows ${nameRecordShown(r.feeRecord)}, at block ${r.height}`).join('; ')}.`,
    )
    return
  }
  // the record that runs out first against the newest block, as the rule itself counts
  const ends = Math.min(...read.map((r) => nameEnds(r.feeRecord)))
  const left = ends - Math.max(...read.map((r) => r.height))
  if (left <= NAME_WARN_DAYS * SWAP_BLOCKS_A_DAY) {
    warns.push(
      `${job}: the fee name "${name}" stays registered for about ${Math.floor(left / SWAP_BLOCKS_A_DAY)} more days (${left} blocks, to block ${ends}). ` +
        `The wallet stops swapping a week before it runs out, so renew it on the swap network before then.`,
    )
  }
}

/**
 * The verdict. A service that answers but can't do the job fails the check, and
 * so does a job nothing answered for, unless it is a job of backups alone that
 * a regular service of its chain, serving the same transactions, covers while
 * it answers. The rest is reported and passes: a busy
 * or silent service may be this machine's standing with it, not the service.
 *
 * One job is stricter: the swap network's (`allNeeded`). The wallet swaps only
 * when both of its servers answer and name the same vault, so one of them
 * down is for that job what "nothing answered" is for the others, and fails
 * it; the server keeps its own note beside that. A swap server that is busy or
 * behind a bot check is a note and passes, as for every other service: that
 * may be this machine's standing with it. What the network itself has halted
 * or paused, and two servers listing different active vaults, are reported
 * and pass.
 *
 * `feeName` (see feeNameSet) adds the fee name's record to that job once a
 * name is set: a record the wallet's own rule refuses fails the check, since
 * the wallet then refuses every swap, and one that runs out within
 * NAME_WARN_DAYS is a note.
 */
export function verdictOf(results, feeName = null) {
  const fails = []
  const warns = []
  for (const r of results) {
    const who = `${r.network}: ${r.name}${r.backup ? ' (backup)' : ''}`
    if (r.state === 'broken') fails.push(`${who} answers but can't do the job: ${r.detail}.`)
    else if (r.state === 'down') warns.push(`${who} gave no usable answer here: ${r.detail}. Try again later, or from another network.`)
    else if (r.state === 'busy') warns.push(`${who} is refusing this machine for now: ${r.detail}.`)
    else if (r.state === 'bot-check') warns.push(`${who}: a bot check turned this script away, so it can't tell. Browsers usually get through.`)
    else if (r.state === 'lagging') warns.push(`${who} is ${r.detail}.`)
    else if (r.state === 'slow') warns.push(`${who} answered, but slowly (${(r.ms / 1000).toFixed(1)} s).`)
    if (answering(r)) for (const note of r.notes ?? []) warns.push(`${who} says ${note}.`)
  }
  const jobs = new Map()
  for (const r of results) {
    const key = `${r.network}: ${r.role}`
    jobs.set(key, [...(jobs.get(key) ?? []), r])
  }
  for (const [job, list] of jobs) {
    if (list.every((r) => r.state === 'down')) {
      // A job of backups alone (Dogecoin's raw-transaction source): a regular
      // service of the chain that serves the same transactions covers it while
      // it answers. With none answering, nothing serves them: a send of a coin
      // this device hasn't kept can't be built.
      const cover = list.every((r) => r.backup === true)
        ? results.filter((o) => o.chainId === list[0].chainId && o.rawTx === true && o.backup !== true && answering(o))
        : []
      if (cover.length > 0) warns.push(`${job}: nothing answered; ${cover.map((o) => o.name).join(' and ')} serves the same transactions meanwhile.`)
      else fails.push(`${job}: nothing answered.`)
      continue
    }
    if (!list.some((r) => r.allNeeded === true)) continue
    // a broken server already has its own line above; a busy or bot-checked
    // one is a note there, and decides nothing here
    const silent = list.filter((r) => r.state === 'down')
    if (silent.length > 0) {
      fails.push(
        `${job}: the wallet needs every one of these servers before it swaps, and ${silent.map((r) => r.name).join(' and ')} ` +
          `gave no usable answer here. Until ${list.length === 2 ? 'both' : 'all'} answer, every swap is refused.`,
      )
    }
    const lists = list.filter((r) => answering(r) && r.vaultKeys !== undefined)
    if (new Set(lists.map((r) => r.vaultKeys.join())).size > 1) {
      warns.push(
        `${job}: ${lists.map((r) => r.name).join(' and ')} list different active vaults. The wallet pays only a vault that every server lists, ` +
          `so swaps can be refused until they agree; a vault change on the network does this for a while.`,
      )
    }
    if (feeNameSet(feeName)) judgeFeeName(job, list, feeName, fails, warns)
  }
  // History depth: a note for each server that keeps too little, a failure when
  // no answering server of the chain keeps enough (MIN_HISTORY_HOURS).
  for (const [chainId, need] of Object.entries(MIN_HISTORY_HOURS)) {
    const measured = results.filter((r) => r.chainId === chainId && r.role === 'node' && answering(r) && r.historyHours !== undefined)
    if (measured.length === 0) continue
    const short = measured.filter((r) => r.historyHours < need)
    if (short.length === measured.length) {
      fails.push(
        `${measured[0].network}: no server keeps ${need} hours of history (${measured.map((r) => `${r.name} ${hoursText(r.historyHours)}`).join(', ')}), ` +
          `so a late retry can't be told that the first send went through.`,
      )
    } else {
      for (const r of short) warns.push(`${r.network}: ${r.name} keeps only about ${hoursText(r.historyHours)} of history; another server covers the ${need} hours the wallet needs.`)
    }
  }
  return { fails, warns, exitCode: fails.length > 0 ? 1 : 0 }
}
