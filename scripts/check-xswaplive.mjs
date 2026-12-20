// check-xswaplive.mjs — LIVE, read-only. The cross-chain swap (src/lib/xswap.ts,
// xswapcfg.ts) against the swap network as it answers today.
//
// Run from the repo root: npx tsx scripts/check-xswaplive.mjs
//
// check-xswap.mjs proves the wallet's rules offline, on answers recorded on
// 2026-12-08. This suite asks the network's two servers now and hands what
// they say to the same functions, so a change on the network's side shows
// here before it shows in a wallet:
//   A. both servers answer every call a swap makes, with JSON a browser may
//      read (Access-Control-Allow-Origin), and their address lists still have
//      the rows and fields the wallet reads (a renamed field would otherwise
//      look like "everything is halted today"); the network's settings come
//      as one list of names that still holds names the wallet reads for a
//      pause of payouts, and the wallet's reading of them (payoutsPaused,
//      vaultFlagged) is this suite's own reading of the same names;
//   B. the two vault lists agree on key, status and address; the wallet's own
//      derivation (vaultAddress) gives every Bitcoin, Litecoin and Dogecoin
//      address they list; pickVault pays only a vault BOTH servers name
//      today, with the cautious figure of their two rows, refuses when each
//      names a good vault and not the same one, and refuses a coin the
//      network has stopped; asked for the address list as of ONE block, the
//      higher of their two heights, each server answers for that block
//      (asked again, as the wallet asks, while the slower one hasn't reached
//      it), and for that one block the two name the same vault;
//   C. the pool lists read whole and hold every pool the wallet names
//      (XSWAP_ASSETS); each coin's instruction fits in 80 bytes and its coin
//      text lands on that coin's pool among today's pools;
//   D. for each coin a swap can start from: xswapMarket offers what the lists
//      and the settings allow; the wallet's own quote call, for a swap in ONE
//      piece, is answered, adds up and itemizes the 0.5% fee within the
//      wallet's tolerance (checkQuote, and this suite's own sum of the same
//      rule); the limit the wallet would write (swapLimit) sits under what
//      the quote's own figures would pass, and the least payout it then
//      states (leastPayout) is the quote less 1%, under what the quote
//      expects, for the limit asked and for the limit as the instruction
//      writes it; the second server answers the same call; asked with the
//      wallet's address, as prepareXSwap asks, the network's own instruction
//      names that address, asks for one piece, and its text for the coin
//      never reads as another pool; and an amount too small is refused in
//      plain words. With swaps switched on (since 2026-12-16), one quote
//      from Dogecoin to Bitcoin, in one piece, asked with the wallet's OWN
//      fee (xswapFee(): the name the network knows as the wallet's), is
//      answered and itemizes that fee within the wallet's tolerance
//      (checkQuote, and this suite's own sum): D9;
//   E. the fee name's record as BOTH servers give it, against both heights
//      (checkFeeName), with the fee built from the record itself: the rule
//      takes it, and puts swaps on hold with any one of its facts changed;
//   F. an id the network has never seen reads as "never seen" (readStatus).
//
// SKIP, never FAIL, when a server is down, busy or behind a bot check for this
// machine, when the two servers are a vault change apart, or when the network
// has halted a coin or a pair: none of that is a fault in the wallet, which
// refuses or waits. FAIL when a server answered and the wallet's reading of
// the answer is wrong, or a call the wallet depends on is refused outright.
// A refusal is the network's own, read as the wallet reads one (outcome(),
// below): a 4xx in the network's JSON form. Any other 4xx (a gateway's page,
// a proxy's "bad request", a bot check, a server saying its own copy of the
// chain is behind) is a server not answering, here as in the wallet, which
// asks the other server. This suite decides all of that from what each
// request returned, never from the words of an error: _live.mjs's NET_ISSUE
// matches the bare word "network", which is in most of this module's messages.
//
// What it sends: plain GETs to the two swap servers and nothing else. Every
// request, the wallet's own included, goes through one gate below that turns
// away any other host, anything that isn't a GET, and the 57th request of a
// run. A full run makes about 41. The stop is the first version's 40 plus the
// 11 that the reads added on 2026-12-09 can need: the settings from both
// servers, the settings again with each of xswapMarket's three calls, and
// the address list of the one named block, up to three tries from each
// server. D9's one quote (2026-12-16) fits under it: with every read that
// can be asked again asked again, a run makes 50. D10's five quotes (the
// short codes, 2026-12-16) raised the stop by five, to 56. NOTHING is signed,
// recorded or broadcast: prepareXSwap and sendXSwap are never called (the
// first would ask the price services, the second sends). The fee name is
// `t`, a stranger's public name, the one the fixtures were recorded with,
// in every check but D9. The wallet's functions take a whole fee now (the
// name, the rate, and what the name's record must say), so the owner and the
// addresses of that record are read from the network in this run and the
// fee is built from them. They are that stranger's: none is written in this
// file or sent in a request, and nothing of it is the wallet's. The wallet's
// own name (XSWAP_NAME, set since 2026-12-16) is sent once, in D9's quote,
// as every quote of the wallet's sends it; its record is check:health's to
// read and judge, and nothing of that record is read or printed here. The
// only addresses sent are the public BIP39 test vector's ("abandon …
// about"). The Origin sent is a neutral one, so a server that answers "*" is
// known to answer every place the wallet runs.
//
// First runs, 2026-12-09 (01:15 and 01:21 UTC): every check passed in 28
// requests, with four skips, all for Ethereum and Base, which the network had
// halted (their pools still read "Available"). The address a swap pays was a
// different one of the five active vaults in each run, and neither was the
// one recorded on 2026-12-08: it moves from one minute to the next, and both
// servers named the same one each time. With the added reads (04:22 and
// 04:25 UTC the same day): every check passed in 35 requests, 24 to the first
// server and 11 to the second, with the same four skips. Both servers were at
// one height and named one vault, so two things had no live case that day: a
// server asked again because it was a block behind, and two servers naming
// different vaults until one block is named. Both paths were run only
// against recorded answers, in a scratch copy of the tree.

import { readFileSync } from 'node:fs'
import { installLiveGuard } from './_live.mjs'
installLiveGuard('check-xswaplive')

const store = new Map()
globalThis.localStorage ??= {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}

const { XSWAP_ASSETS, XSWAP_FEE_BPS, XSWAP_FROM, XSWAP_NAME_MARGIN_BLOCKS, XSWAP_SERVERS, XSWAP_SLIPPAGE_BPS, xswapAsset, xswapFee, xswapOn, xswapSource } =
  await import('../src/lib/xswapcfg.ts')

// --- the gate every request goes through -------------------------------------
const MAX_REQUESTS = 56
const DEADLINE_MS = 15_000
const GAP_MS = 250
/** A browser names the page it runs on; this stands in for it and is nobody's. */
const ORIGIN = 'https://example.org'
/** The header in which a swap server states the block its answer is for (both sent it on 2026-12-08). */
const BLOCK_HEADER = 'grpc-metadata-x-cosmos-block-height'
const NO_BODY = [101, 204, 205, 304]
const send = globalThis.fetch.bind(globalThis)
/** Every request of the run, in order: what was asked and what came back. */
const LOG = []
/** Requests the gate refused to send. Must stay empty. */
const turnedAway = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** One GET through the gate. Resolves the log entry (its `error` set when no answer came); throws only for a request the gate won't send. */
async function exchange(url, init = {}, byWallet = false) {
  const server = XSWAP_SERVERS.find((s) => typeof url === 'string' && url.startsWith(`${s.base}/thorchain/`))
  const problem =
    server === undefined
      ? 'not a call to one of the two swap servers'
      : (init.method ?? 'GET') !== 'GET' || init.body !== undefined
        ? 'not a plain GET'
        : LOG.length >= MAX_REQUESTS
          ? `more than ${MAX_REQUESTS} requests in one run`
          : null
  if (problem !== null) {
    turnedAway.push(`${String(url).slice(0, 100)} (${problem})`)
    throw new Error(`check-xswaplive doesn't send this: ${problem}`)
  }
  const entry = {
    server,
    path: url.slice(server.base.length),
    byWallet,
    // as the wallet's module must ask: no method, no header of its own, never from a cache
    bare: init.method === undefined && init.headers === undefined && init.cache === 'no-store',
    status: 0,
    acao: null,
    block: null,
    text: '',
    json: undefined,
    error: null,
  }
  LOG.push(entry)
  try {
    const res = await send(url, { cache: 'no-store', headers: { Origin: ORIGIN }, signal: init.signal ?? AbortSignal.timeout(DEADLINE_MS) })
    entry.status = res.status
    entry.acao = res.headers.get('access-control-allow-origin')
    entry.block = res.headers.get(BLOCK_HEADER)
    entry.text = await res.text()
  } catch (e) {
    entry.error = e instanceof Error ? e : new Error(String(e))
    return entry
  }
  try {
    entry.json = JSON.parse(entry.text)
  } catch {
    // not JSON: `json` stays undefined
  }
  return entry
}

// The wallet's own requests (xswap.ts) go through the same gate.
globalThis.fetch = async (input, init) => {
  const entry = await exchange(input, init ?? {}, true)
  if (entry.error !== null) throw entry.error
  return new Response(NO_BODY.includes(entry.status) ? null : entry.text, { status: entry.status })
}

const { addressKey, isAddressOn } = await import('../src/lib/addrcheck.ts')
const { CHAINS } = await import('../src/lib/networks.ts')
const {
  XSWAP_WHY,
  XSwapRefused,
  XSwapUnavailable,
  buildMemo,
  checkFeeName,
  checkQuote,
  leastPayout,
  parseMemo,
  payoutsPaused,
  pickVault,
  readPools,
  readQuote,
  readStatus,
  resolveAsset,
  swapLimit,
  vaultAddress,
  vaultFlagged,
  xswapMarket,
  xswapQuote,
} = await import('../src/lib/xswap.ts')

/** A raw GET of this suite's own. Never throws for a network reason. */
const get = (server, path) => exchange(server.base + path, {})

/**
 * How a request ended, as xswap.ts's getOne reads one, test for test:
 *   'ok'      HTTP 200 with JSON;
 *   'refused' the network's own refusal: a 4xx other than 429 whose body is
 *             JSON with a numeric `code` and a string `message`, that message
 *             not the one a server gives when its own copy of the chain is
 *             behind (getOne's STALE_SERVER, word for word; A0 holds the two
 *             to each other). The wallet takes it as an answer that stands
 *             where a read asks one server at a time through xswap.ts ask()
 *             (the form's reads, and the review's quote and pools): that
 *             read ends there and the other server isn't asked. The status
 *             check, which also asks one server at a time, goes on to the
 *             other server past it (statusOf), and a read of both counts it
 *             as no answer from that one;
 *   'away'    what the wallet reads as silence, and asks the other server
 *             after: no answer, a server error, "too many requests", any other
 *             status under 400, a 200 that isn't JSON, and every other 4xx (a
 *             gateway's page, a proxy's "bad request", a bot check, a body cut
 *             short, the stale-state refusal).
 * A 401 or 403 is read like any 4xx: a bot check's page isn't JSON, so it is
 * 'away', while one in the network's own form stops the wallet, so it is
 * 'refused'. Kept self-contained (no name from outside it), so the function
 * can be lifted out of this file's text and run on recorded answers.
 */
function outcome(entry) {
  if (entry.error !== null) return 'away'
  const s = entry.status
  if (s === 200) return entry.json !== undefined ? 'ok' : 'away'
  if (s === 429 || s < 400 || s >= 500) return 'away'
  const body = entry.json
  const ownForm = typeof body === 'object' && body !== null && !Array.isArray(body) && typeof body.code === 'number' && typeof body.message === 'string'
  return ownForm && !/refusing quote on node with stale state/i.test(body.message) ? 'refused' : 'away'
}
/** A body in the network's own form for a refusal: JSON with a numeric code and a string message. */
const inOwnForm = (entry) => isObj(entry.json) && typeof entry.json.code === 'number' && typeof entry.json.message === 'string'
/** The network's words for a name it has no record of: xswap.ts's NO_SUCH_NAME, word for word (A0). */
const NO_SUCH_NAME = /THORName doesn't exist/i
/** The network's "no such name", by the wallet's own rule (xswap.ts nameRecords): a refusal, HTTP 400, code 3, those words. */
const noSuchName = (entry) => outcome(entry) === 'refused' && entry.status === 400 && entry.json.code === 3 && NO_SUCH_NAME.test(entry.json.message)
/**
 * What the wallet does with the network's own refusal of each call A asks
 * (xswap.ts): the form's reads and the review's pools ask one server at a
 * time; the review asks both for the lists, the heights, the settings and
 * the name's record; the status check asks both before it calls a swap lost.
 */
const ON_REFUSAL = {
  inbound: "the form stops on it when it asks this server, and the review, which needs both servers' lists, refuses the swap",
  vaults: "the review, which needs both servers' lists, refuses the swap",
  pools: 'the form and the review stop on it when they ask this server',
  settings: "the form stops on it when it asks this server; the review goes by the other server's",
  name: `the review takes it as no record ("couldn't reach") and refuses the swap`,
  height: "the review, which needs both servers' heights, refuses the swap",
  status: "the status check takes it as no answer, so it can't settle a swap that needs both servers' word (lost, or finished with nothing paid)",
}
const short = (text, n = 110) => String(text).replace(/\s+/g, ' ').trim().slice(0, n)
/** Why an 'away' entry says nothing. A 4xx in the network's own form is 'away' only as the stale-state refusal, so it is shown in its own words. */
const whyAway = (entry) =>
  entry.error !== null
    ? entry.error.name === 'TimeoutError' || entry.error.name === 'AbortError'
      ? `nothing in ${DEADLINE_MS / 1000} s`
      : `the connection failed: ${entry.error.cause?.code ?? short(entry.error.message, 40)}`
    : entry.status === 200
      ? 'not JSON'
      : entry.status === 429
        ? 'HTTP 429, too many requests'
        : entry.status >= 400 && entry.status < 500
          ? `HTTP ${entry.status}, ${inOwnForm(entry) ? `"${short(entry.json.message, 60)}"` : "not in the network's own form"}`
          : `HTTP ${entry.status}`
const tell = (entry) =>
  `${entry.server.name} ${entry.path.split('?')[0].replace('/thorchain/', '')}: ${outcome(entry) === 'away' ? whyAway(entry) : `HTTP ${entry.status}`}`
const saidByServer = (entry) => (isObj(entry.json) && typeof entry.json.message === 'string' ? entry.json.message : short(entry.text))
const browserMayRead = (entry) => entry.acao === '*' || entry.acao === ORIGIN
/** What the wallet's `ask` ended on, per path: it stops at the first answer or refusal, so the last request of a path is the one it read. */
const lastPerPath = (entries) => [...new Map(entries.map((e) => [e.path, e])).values()]
/** A call of the wallet's own that threw had nothing to read when some path ended with no server answering. */
const nothingToRead = (entries) => entries.length === 0 || lastPerPath(entries).some((e) => outcome(e) === 'away')

// --- reporting ----------------------------------------------------------------
let failures = 0
let skipped = 0
const pass = (name) => console.log(`PASS  ${name}`)
const fail = (name, detail = '') => {
  failures++
  console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`)
}
const skip = (name, why) => {
  skipped++
  console.log(`SKIP  ${name} — ${why}`)
}
const check = (name, cond, detail = '') => (cond ? pass(name) : fail(name, detail))
const said = (e) => (e instanceof Error ? e.message : String(e))
// A section that stops on a slip of this script's own is one FAIL line, never
// a silent skip (the live guard reads any TypeError as a network issue).
const group = async (label, fn) => {
  try {
    await fn()
  } catch (e) {
    fail(`${label} ran to its end`, `stopped by ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
  }
}

// --- the facts this suite brings ------------------------------------------------
/** The stranger's public fee name the fixtures were recorded with (see the header). */
const NAME = 't'
/**
 * The fee every call of the wallet's takes, D9's quote apart (which carries
 * the wallet's own, xswapFee()): that name at the wallet's own rate, with
 * what the name's record says today (its owner, the address it pays, its
 * payout coin if it has one). Built once section A has read the
 * record; null when it couldn't be, and then `noFee` says why and every
 * check that needs a fee is skipped.
 */
let FEE = null
let noFee = `the record of the name "${NAME}" wasn't read (section A)`
const VEC = {
  btc: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
  ltc: 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh',
  doge: 'DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC',
  evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
  tron: 'TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH',
  // used offline only (does an instruction to it fit?): never sent in a request
  sol: 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk',
}
/** The test wallet's own address per network id, as the dashboard would hand it to the swap screen. */
const HAVE = { btc: VEC.btc, ltc: VEC.ltc, doge: VEC.doge, ethereum: VEC.evm, base: VEC.evm, bnb: VEC.evm, sol: VEC.sol, tron: VEC.tron }
/**
 * What each quote sends, in the coin's smallest units: about $195 each on
 * 2026-12-08, under the $500 cap and far above the network's minimums. (The
 * cap is by the wallet's own prices, which this suite never asks for.)
 */
const AMOUNT = { btc: 400_000n, doge: 400_000_000_000n, ltc: 550_000_000n }
/** An amount the network won't take: 0.00002 BTC. */
const TOO_SMALL = 2_000n
/**
 * The coin each quote asks for: the first of these on offer today. Between
 * them they cover a token with a long instruction, a Bitcoin-style address
 * and a 0x address. Solana is left out: its address is never sent.
 */
const PREFER = {
  btc: ['tron-usdt', 'eth-usdc', 'base-usdc', 'trx', 'ltc', 'doge'],
  doge: ['btc', 'ltc', 'bnb', 'trx'],
  ltc: ['eth', 'base-eth', 'bnb', 'trx', 'btc', 'doge'],
}
/** As long as any minimum the cap allows (xswap.ts probes a coin's fit with the same). */
const PROBE_LIMIT = 10n ** 13n
/** An id the network has never seen. */
const UNSEEN = '0'.repeat(64)
/** A server that hasn't reached the block asked about is asked again after this long, this many times in all: xswap.ts's own figures. */
const BLOCK_WAIT_MS = 1_500
const BLOCK_TRIES = 3
/** A server's answer (a server error) about a block it hasn't reached, recorded 2026-12-08. */
const NOT_REACHED = /cannot query with height in the future/i
/** The wallet's words when it can't settle where a swap goes, and when the fee name's record fails its rule. */
const CANT_CONFIRM = "Can't confirm where to send this swap right now. Nothing was sent."
const NAME_HOLD = "Swaps are on hold: the wallet can't confirm its fee record on the swap network. Nothing was sent."
/** A made-up address on the network's own chain (twenty bytes of 0x11): nobody's, for a fee with one fact changed. */
const NOBODY = 'thor1zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg386we8s'
/** The calls a swap makes, as xswap.ts asks them (its PATH); a quote is asked through the wallet's own function below. */
const PATH = {
  inbound: '/thorchain/inbound_addresses',
  vaults: '/thorchain/vaults/asgard',
  pools: '/thorchain/pools',
  settings: '/thorchain/mimir',
  name: `/thorchain/thorname/${NAME}`,
  height: '/thorchain/lastblock/BTC',
  status: `/thorchain/tx/status/${UNSEEN}`,
}
const WHAT = {
  inbound: 'where to send',
  vaults: 'the vault list',
  pools: 'the pools',
  settings: 'the settings',
  name: 'a fee name',
  height: 'the block height',
  status: "a swap's progress",
}

// --- this suite's own reading of an answer, to hold the wallet's against --------
function isObj(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
/** 1e8 units as a decimal, trailing zeros trimmed. */
const coins = (v) => {
  const frac = (v % 100_000_000n).toString().padStart(8, '0').replace(/0+$/, '')
  return `${v / 100_000_000n}${frac ? `.${frac}` : ''}`
}
/** The one row an address list has for a chain, or null. */
const rowFor = (list, chain) => {
  const rows = Array.isArray(list) ? list.filter((r) => isObj(r) && r.chain === chain) : []
  return rows.length === 1 ? rows[0] : null
}
/** true: the row says swaps are stopped; false: running; null: it doesn't say. */
const stopped = (row) => {
  if (row === null) return null
  const flags = [row.halted, row.global_trading_paused, row.chain_trading_paused]
  return flags.every((f) => typeof f === 'boolean') ? flags.some((f) => f) : null
}
/** 'open', 'stopped' (halted or paused) or 'untraded' (not listed once, not available, or the lists don't say). */
function standing(asset, inbound, pools) {
  const state = stopped(rowFor(inbound, asset.chain))
  const rows = Array.isArray(pools) ? pools.filter((p) => isObj(p) && p.asset === asset.pool) : []
  if (state === null || rows.length !== 1 || rows[0].status !== 'Available') return 'untraded'
  return state || rows[0].trading_halted !== false ? 'stopped' : 'open'
}
/** This suite's own reading of one setting: in force when it is there and above 0, or there and no number at all. */
const inForce = (v) => v !== undefined && (typeof v === 'number' ? v > 0 : typeof v !== 'string' || !/^\d{1,30}$/.test(v) || BigInt(v) > 0n)
/** The four names a pause of payouts on a chain can be written under: signing, and "outbound", for everything or for that chain. */
const pauseNames = (chain) => ['HALTSIGNING', `HALTSIGNING${chain}`, 'HALTOUTBOUND', `HALTOUTBOUND${chain}`]
/** Whether any of these settings lists pauses payouts on a chain, by those four names and no other. */
const pausedOwn = (lists, chain) => lists.filter(isObj).some((list) => pauseNames(chain).some((name) => inForce(list[name])))
/** Whether any of these settings lists flags a vault's key: compromised, or halted for insolvency on any chain. */
const flaggedOwn = (lists, key) => {
  const caps = key.toUpperCase()
  return lists.filter(isObj).some((list) => Object.keys(list).some((name) => (name === `COMPROMISEDVAULT-${caps}` || name.startsWith(`SOLVENCYHALTVAULT-${caps}-`)) && inForce(list[name])))
}
/**
 * The reason xswapMarket should give for `to`, from the two lists and the
 * settings it read (the test wallet shows every network, and each instruction
 * fits: section C). A refund is a payout on the source chain, so a pause of
 * payouts there stops swaps from the coin, as one on the destination's chain
 * pauses that coin.
 */
function reasonFor(from, to, inbound, pools, settings) {
  const source = xswapSource(from)
  if (standing(source, inbound, pools) !== 'open' || pausedOwn([settings], source.chain)) return XSWAP_WHY.sourcePaused
  const s = standing(to, inbound, pools)
  if (s === 'untraded') return XSWAP_WHY.notTraded
  return s === 'stopped' || pausedOwn([settings], to.chain) ? XSWAP_WHY.paused : undefined
}
/** The one address a name's record lists for a chain, or null (none, or more than one). */
const aliasOn = (record, chain) => {
  const found = (Array.isArray(record.aliases) ? record.aliases : []).filter((a) => isObj(a) && a.chain === chain && typeof a.address === 'string')
  return found.length === 1 ? found[0].address : null
}
/** The fee a record of NAME stands for, as xswapcfg.ts would have it written down; or words saying why none can be built from it. */
function feeFrom(record) {
  if (!isObj(record) || typeof record.name !== 'string' || record.name.toLowerCase() !== NAME) return 'the answer is no record of that name'
  const pays = aliasOn(record, 'THOR')
  if (typeof record.owner !== 'string' || pays === null) return "the record has no owner, or not exactly one address on the network's own chain"
  const coin = record.preferred_asset
  if (coin === '.' || coin === '') return { name: NAME, bps: XSWAP_FEE_BPS, owner: record.owner, pays, asset: '', assetPays: '' }
  const assetPays = typeof coin === 'string' ? aliasOn(record, coin.split('.')[0]) : null
  if (assetPays === null) return 'the record names a payout coin, and not exactly one address on that coin\'s chain'
  return { name: NAME, bps: XSWAP_FEE_BPS, owner: record.owner, pays, asset: coin, assetPays }
}
/** Two addresses as the rule compares them: a 0x address in any capitals, every other kind as written. */
const samePlace = (a, b) => (/^0x[0-9a-fA-F]{40}$/.test(a) && /^0x[0-9a-fA-F]{40}$/.test(b) ? a.toLowerCase() === b.toLowerCase() : a === b)
/** The network's height from its last-block answer, or null. */
const heightFrom = (answer) => {
  for (const row of Array.isArray(answer) ? answer : []) {
    if (isObj(row) && Number.isSafeInteger(row.thorchain) && row.thorchain > 0) return row.thorchain
  }
  return null
}
const TRADING_HALTED = /trading is halted/i
/**
 * checkQuote's refusals that are about the amount (the least amount, what a
 * refund would cost, the total cost, nothing left after fees). It judges a
 * quote's date, its sums and the fee before any of them, so one of these
 * means those three passed.
 */
const AMOUNT_RULE = /^(The least you can swap right now is |If this swap couldn't finish, |This swap would lose |After fees this swap would pay nothing)/
const sourceChains = XSWAP_FROM.map((from) => [from, xswapSource(from).chain])

// --- A. both servers answer the calls a swap makes ------------------------------
console.log('--- A. the two servers ---')
// A0 no request: the two texts a 4xx is read by are the wallet's own
await group('A0 the texts a refusal is read by', async () => {
  const wallet = readFileSync(new URL('../src/lib/xswap.ts', import.meta.url), 'utf8')
  const literal = (name) => new RegExp(`^const ${name} = (/.+/[a-z]*)$`, 'm').exec(wallet)?.[1] ?? null
  const stale = literal('STALE_SERVER')
  const noName = literal('NO_SUCH_NAME')
  check(
    `A0 this suite reads a server whose copy of the chain is behind (outcome()) and a name the network doesn't know (sections A and E) by xswap.ts's own texts, STALE_SERVER and NO_SUCH_NAME`,
    stale !== null && String(outcome).includes(stale) && noName === String(NO_SUCH_NAME),
    `xswap.ts has STALE_SERVER ${stale ?? 'nowhere'}, which outcome() ${stale !== null && String(outcome).includes(stale) ? 'holds' : "doesn't hold"}, and NO_SUCH_NAME ${noName ?? 'nowhere'}, where this file has ${NO_SUCH_NAME}`,
  )
})
/** got[server name][call] = the entry */
const got = Object.fromEntries(XSWAP_SERVERS.map((s) => [s.name, {}]))
await group('A asking both servers', async () => {
  // each call goes to both servers at once, as the wallet's vault check asks them: the lists compared are from one moment
  for (const [key, path] of Object.entries(PATH)) {
    const both = await Promise.all(XSWAP_SERVERS.map((s) => get(s, path)))
    XSWAP_SERVERS.forEach((s, i) => (got[s.name][key] = both[i]))
    await sleep(GAP_MS)
  }
  check('A1 there are two servers, each asked under its own base', XSWAP_SERVERS.length === 2 && new Set(XSWAP_SERVERS.map((s) => new URL(s.base).host)).size === 2)
  for (const server of XSWAP_SERVERS) {
    const asked = Object.keys(PATH).map((key) => ({ key, entry: got[server.name][key] }))
    const away = asked.filter((a) => outcome(a.entry) === 'away')
    // a name the network no longer knows is the name's matter (section E), not the server's; any other refusal of it is the server's
    const refused = asked.filter((a) => outcome(a.entry) === 'refused' && !(a.key === 'name' && noSuchName(a.entry)))
    const unreadable = asked.filter((a) => outcome(a.entry) !== 'away' && !browserMayRead(a.entry))
    // "*" speaks for every place the wallet runs; an echo of the asking origin only for a web page
    const echoed = asked.some((a) => outcome(a.entry) !== 'away' && a.entry.acao === ORIGIN)
    const name = `A2 ${server.name} answers the ${asked.length} calls with JSON a browser may read (Access-Control-Allow-Origin: ${echoed ? 'the asking origin echoed, which says nothing for the extension' : '*'})`
    if (refused.length > 0 || unreadable.length > 0) {
      fail(
        name,
        [
          ...refused.map((a) => `it refuses ${WHAT[a.key]} in the network's own form (HTTP ${a.entry.status}: ${short(saidByServer(a.entry), 70)}): ${ON_REFUSAL[a.key]}`),
          ...unreadable.map((a) => `a browser may not read ${WHAT[a.key]} (Access-Control-Allow-Origin: ${a.entry.acao ?? 'none'})`),
        ].join('; '),
      )
    } else if (away.length > 0) {
      skip(name, `${away.length} of ${asked.length} weren't answered here: ${away.map((a) => `${WHAT[a.key]} (${whyAway(a.entry)})`).join(', ')}`)
    } else {
      pass(name)
    }
  }
})
const answerOf = (server, key) => (got[server.name][key] !== undefined && outcome(got[server.name][key]) === 'ok' ? got[server.name][key].json : null)
const vaultLists = XSWAP_SERVERS.map((s) => answerOf(s, 'vaults'))
const inboundLists = XSWAP_SERVERS.map((s) => answerOf(s, 'inbound'))
const poolLists = XSWAP_SERVERS.map((s) => answerOf(s, 'pools'))
const settingsLists = XSWAP_SERVERS.map((s) => answerOf(s, 'settings'))
const names = XSWAP_SERVERS.map((s) => s.name).join(' and ')
// A chain the lists say nothing readable about is "not traded" to the wallet,
// and to the sections below a coin to skip. So the shape itself is held here:
// a renamed field must fail, never pass as "everything is halted today".
await group('A3 the address lists', async () => {
  const chains = [...new Set(XSWAP_ASSETS.map((a) => a.chain))]
  const digits = (v) => typeof v === 'string' && /^\d{1,30}$/.test(v)
  for (const [i, server] of XSWAP_SERVERS.entries()) {
    const name = `A3 ${server.name}: its address list has one row for each of the ${chains.length} chains the wallet names, with the three true-or-false flags, and a key, an address and the three figures for each coin a swap starts from`
    if (inboundLists[i] === null) {
      skip(name, 'no address list (above)')
      continue
    }
    const off = [
      ...chains.filter((chain) => stopped(rowFor(inboundLists[i], chain)) === null).map((chain) => `${chain}: no single row with the three flags`),
      ...sourceChains
        .filter(([, chain]) => {
          const row = rowFor(inboundLists[i], chain)
          return row === null || typeof row.pub_key !== 'string' || typeof row.address !== 'string' || !digits(row.gas_rate) || !digits(row.outbound_fee) || !digits(row.dust_threshold)
        })
        .map(([, chain]) => `${chain}: a key, an address or a figure is missing`),
    ]
    check(name, off.length === 0, off.join('; '))
  }
})

// The settings: a pause of payouts is written there and nowhere else, under
// names the wallet looks up one by one. A list that has lost those names would
// read as "nothing is paused", so their presence is held here, and the wallet's
// reading of today's lists is held to this suite's own.
await group('A4 the settings', async () => {
  const chains = [...new Set([...sourceChains.map(([, chain]) => chain), ...XSWAP_ASSETS.map((a) => a.chain)])]
  const read = [...new Set(chains.flatMap(pauseNames))]
  for (const [i, server] of XSWAP_SERVERS.entries()) {
    const name = `A4 ${server.name}: the network's settings come as one list of names, holding names the wallet reads for a pause of payouts, each with a whole number`
    const list = settingsLists[i]
    if (list === null) {
      skip(name, 'no settings list (above)')
      continue
    }
    if (!isObj(list)) {
      fail(name, `the answer is no list of names: ${short(JSON.stringify(list))}`)
      continue
    }
    const there = read.filter((n) => Object.hasOwn(list, n))
    const odd = there.filter((n) => typeof list[n] !== 'number' || !Number.isInteger(list[n]))
    check(
      `${name} (${Object.keys(list).length} settings; ${there.length} of the ${read.length} names a pause could be written under are set)`,
      there.length > 0 && odd.length === 0,
      there.length === 0 ? 'none of those names is in the list: a renamed setting would read as "nothing is paused"' : `not whole numbers: ${odd.join(', ')}`,
    )
  }
  const lists = settingsLists.filter(isObj)
  if (lists.length === 0) {
    skip('A5 payoutsPaused reads the settings by the names this suite reads', 'no settings list to read (above)')
    return
  }
  // each server's list alone, and both as prepareXSwap hands them over (null where a server gave none)
  const handed = [...lists.map((list) => [list]), settingsLists]
  // On most days nothing is paused, and a reading that had lost a name would
  // agree with this one all the same. So the first list is read again with
  // each name switched on and then off, once with names that only look like
  // them switched on (the live list holds such names), and with the values a
  // number could turn into: text reads as a pause, the cautious way, and a
  // number under 0 as none.
  const alike = Object.fromEntries(chains.flatMap((chain) => [`HALT${chain}SIGNING`, `HALT${chain}OUTBOUND`, `HALTSIGNING${chain}2`, `HALT${chain}CHAIN`]).map((n) => [n, 1]))
  const turned = [
    ...read.flatMap((n) => [[{ ...lists[0], [n]: 1 }], [{ ...lists[0], [n]: 0 }]]),
    [{ ...lists[0], ...alike }],
    ...['yes', '1', '0', -1, null].map((value) => [{ ...lists[0], [read[1]]: value }]),
  ]
  const off = []
  for (const given of [...handed, ...turned]) {
    for (const chain of chains) {
      let wallet
      try {
        wallet = payoutsPaused(given, chain)
      } catch (e) {
        wallet = said(e)
      }
      if (wallet !== pausedOwn(given, chain)) off.push(`${chain}: the wallet says ${wallet}, the four names say ${pausedOwn(given, chain)}`)
    }
  }
  const pausedNow = chains.filter((chain) => pausedOwn(lists, chain))
  check(
    `A5 payoutsPaused reads today's settings as this suite reads the same four names, for each of the ${chains.length} chains the wallet names, from each server alone and from both ` +
      `(and with each of the ${read.length} names switched on and off in a copy, look-alike names switched on, and a value that is no whole number): ` +
      (pausedNow.length > 0 ? `payouts are paused today on ${pausedNow.join(', ')}` : 'no payouts are paused today'),
    off.length === 0,
    off.slice(0, 4).join('; '),
  )
  const keys = [...new Set(vaultLists.flatMap((list) => (Array.isArray(list) ? list : []).filter((v) => isObj(v) && typeof v.pub_key === 'string').map((v) => v.pub_key)))]
  const named = [...new Set(inboundLists.flatMap((list) => sourceChains.map(([, chain]) => rowFor(list, chain)?.pub_key).filter((key) => typeof key === 'string')))]
  const name = 'A6 vaultFlagged reads the flags against a vault (compromised, or halted for insolvency) as this suite reads them'
  if (keys.length === 0) {
    skip(name, 'no vault list to take keys from (above)')
    return
  }
  // today's lists, and (few days have a flag to read) a copy with each kind of flag set against the first key
  const caps = keys[0].toUpperCase()
  const tried = [settingsLists, [{ ...lists[0], [`COMPROMISEDVAULT-${caps}`]: 1 }], [{ ...lists[0], [`SOLVENCYHALTVAULT-${caps}-BTC`]: 1 }]]
  const offKeys = []
  for (const given of tried) {
    for (const key of [...new Set([...keys, ...named])]) {
      let wallet
      try {
        wallet = vaultFlagged(given, key)
      } catch (e) {
        wallet = said(e)
      }
      if (wallet !== flaggedOwn(given, key)) offKeys.push(`${key.slice(-8)}: the wallet says ${wallet}, the names say ${flaggedOwn(given, key)}`)
    }
  }
  const flagged = keys.filter((key) => flaggedOwn(lists, key))
  const namedFlagged = named.filter((key) => flaggedOwn(lists, key))
  const whole = `${name}, for each of the ${keys.length} keys in the vault lists (${flagged.length} flagged today), and no vault either server names to pay is flagged`
  if (offKeys.length > 0) fail(whole, offKeys.slice(0, 4).join('; '))
  else if (namedFlagged.length > 0) skip(whole, `a server names a vault the settings flag right now (…${namedFlagged.map((key) => key.slice(-8)).join(', …')}); the wallet refuses it, as it must`)
  else pass(whole)
})

// The fee the rest of the run carries, from the first record of the name that came.
{
  const answered = XSWAP_SERVERS.map((s) => got[s.name].name).find((e) => e !== undefined && outcome(e) === 'ok')
  if (answered === undefined) {
    noFee = `neither server gave a record of the name "${NAME}" (section A); it is a stranger's, and may be gone`
  } else {
    const built = feeFrom(answered.json)
    let taken = typeof built !== 'string'
    if (taken) {
      // the wallet refuses a fee that isn't whole in its own words, before it looks at anything else
      try {
        checkFeeName([], [], built)
      } catch (e) {
        taken = !(e instanceof XSwapRefused)
      }
    }
    if (taken) FEE = built
    else noFee = `no fee the wallet takes can be built from the record of "${NAME}" as ${answered.server.name} gives it today (${typeof built === 'string' ? built : 'its owner or an address is not in the form the wallet holds one in'}); it is a stranger's`
  }
  console.log(
    FEE !== null
      ? `NOTE  the fee every call below but D9's carries is built from the network's own record of "${NAME}", read just now from ${answered.server.name}: ` +
          `its owner, the one address it lists on the network's own chain, and ${FEE.asset === '' ? 'no payout coin' : `its payout coin, ${FEE.asset.split('-')[0]}, with the one address it lists on that coin's chain`}. ` +
          "The name is a stranger's public one, the one the fixtures were recorded with. The owner and the addresses are that stranger's (so they are not printed here), and nothing of the wallet's: " +
          (xswapOn()
            ? "the wallet's own name is sent once, in D9's quote, and its record is check:health's to judge."
            : 'swaps are switched off in this build, so the wallet has no name of its own to send.')
      : `NOTE  ${noFee}. Every check that needs a fee is skipped.`,
  )
}

// --- B. where a swap would be sent -------------------------------------------
console.log('--- B. the address a swap pays ---')
/** Whether both vault lists show `key` once, as an active vault, with `address` as its one address on `chain`. */
function activeInBoth(key, chain, address) {
  return vaultLists.every((list) => {
    const same = Array.isArray(list) ? list.filter((v) => isObj(v) && v.pub_key === key) : []
    if (same.length !== 1 || same[0].status !== 'ActiveVault' || !Array.isArray(same[0].addresses)) return false
    const shown = same[0].addresses.filter((a) => isObj(a) && a.chain === chain)
    return shown.length === 1 && shown[0].address === address
  })
}
/**
 * What two address lists make of a coin, by this suite's own reading of the
 * wallet's rule: 'same' (both name one vault, active with that address in
 * both vault lists), 'differ' (each names such a vault, and not the same one:
 * two honest servers a block apart), 'unlisted' (a named vault isn't active
 * with that address in both vault lists: a vault change), or 'unreadable'.
 */
function naming(from, lists) {
  const chain = xswapSource(from).chain
  const rows = lists.map((list) => rowFor(list, chain))
  if (rows.some((r) => r === null || typeof r.pub_key !== 'string' || typeof r.address !== 'string')) return { state: 'unreadable', rows }
  if (!rows.every((r) => activeInBoth(r.pub_key, chain, r.address))) return { state: 'unlisted', rows }
  return { state: rows.every((r) => r.pub_key === rows[0].pub_key) ? 'same' : 'differ', rows }
}
/** The cautious reading of two rows' figures: the larger refund cost and dust limit, the smaller fee rate; null when one can't be read. */
function cautious(rows) {
  const digits = (v) => (typeof v === 'string' && /^\d{1,30}$/.test(v) ? BigInt(v) : null)
  const read = rows.map((r) => ({ rate: digits(r.gas_rate), refund: digits(r.outbound_fee), dust: digits(r.dust_threshold) }))
  if (read.some((r) => r.rate === null || r.refund === null || r.dust === null)) return null
  const most = (list) => list.reduce((a, b) => (a > b ? a : b))
  const least = (list) => list.reduce((a, b) => (a < b ? a : b))
  return { gasRate: least(read.map((r) => r.rate)), outboundFee: most(read.map((r) => r.refund)), dust: most(read.map((r) => r.dust)) }
}
/**
 * pickVault on two address lists (with today's two vault lists), held to this
 * suite's own reading of the same lists. `verdict`: 'pass' (it pays the one
 * vault both name, with the cautious figures), 'differ' (each names a good
 * vault and not the same one, and it refuses in the words for that), 'skip'
 * (the network's own state: a stop, a vault change) or 'fail'.
 */
function heldToTheRule(from, to, lists) {
  const source = xswapSource(from)
  const states = lists.flatMap((list) => [source.chain, to.chain].map((chain) => stopped(rowFor(list, chain))))
  const anyStopped = states.some((state) => state === true)
  const allSay = states.every((state) => state !== null)
  const named = naming(from, lists)
  let pick
  try {
    pick = pickVault(from, to, vaultLists, lists)
  } catch (e) {
    const words = said(e)
    const plain = e instanceof XSwapUnavailable && words === CANT_CONFIRM
    if (anyStopped) return e instanceof XSwapUnavailable && /has paused/.test(words) ? { verdict: 'skip', words: 'a server reports one of the two chains stopped right now' } : { verdict: 'fail', words }
    if (!allSay) return { verdict: 'fail', words: `${words} (an address list doesn't say, in the fields the wallet reads, whether one of the two chains is running)` }
    if (named.state === 'differ' && plain) return { verdict: 'differ', words: `${names} each name a good vault and not the same one (…${named.rows.map((r) => r.pub_key.slice(-8)).join(' and …')})` }
    if (named.state === 'unlisted' && plain) {
      return { verdict: 'skip', words: "a vault a server names isn't an active vault with that address in both vault lists right now (a vault change does this for a while); the wallet refuses, as it must" }
    }
    return { verdict: 'fail', words: `${words} (this suite reads the two lists as "${named.state}")` }
  }
  const figures = named.state === 'same' ? cautious(named.rows) : null
  const ok =
    !anyStopped &&
    allSay &&
    figures !== null &&
    pick.pubKey === named.rows[0].pub_key &&
    named.rows.every((r) => r.address === pick.address) &&
    pick.address === vaultAddress(from, pick.pubKey) &&
    isAddressOn('utxo', from, pick.address) &&
    pick.gasRate === figures.gasRate &&
    pick.outboundFee === figures.outboundFee &&
    pick.dust === figures.dust &&
    pick.gasRate > 0n &&
    pick.outboundFee > 0n
  return ok
    ? { verdict: 'pass', pick, words: `pays its own derivation, ${pick.address}, the address both show for the one key both name, with the larger refund cost and dust limit and the smaller fee rate of the two rows` }
    : {
        verdict: 'fail',
        words: `pickVault accepted what this suite reads as "${named.state}"${anyStopped ? ', with a chain stopped' : ''}: ${JSON.stringify({ address: pick.address, gasRate: String(pick.gasRate), outboundFee: String(pick.outboundFee), dust: String(pick.dust) })}`,
      }
}
/** A coin to pay out in, for a check that is about where the coins go: the first the address lists both show running. */
const openTo = (from, lists) => XSWAP_ASSETS.find((a) => a.id !== from && lists.every((list) => stopped(rowFor(list, a.chain)) === false))
/** One server's address list as of one block, asked as xswap.ts asks it: again, a little later, while the server hasn't reached the block. */
async function listAt(server, height) {
  for (let tries = 1; ; tries++) {
    const entry = await get(server, `${PATH.inbound}?height=${height}`)
    if (outcome(entry) !== 'away' || tries >= BLOCK_TRIES) return { entry, tries }
    await sleep(BLOCK_WAIT_MS)
  }
}
/** Both servers' address lists as of the one named block (B5): null until read, and null in a place where a server gave none. */
let atOneBlock = null
let oneBlock = null
await group('B the vault lists', async () => {
  if (vaultLists.some((l) => l === null)) {
    skip('B1 the two vault lists agree on key, status and address', 'a vault list is missing (section A)')
  } else if (!vaultLists.every(Array.isArray)) {
    fail('B1 the two vault lists agree on key, status and address', 'a vault list is not a list')
  } else {
    const digest = (list) =>
      new Map(
        list
          .filter((v) => isObj(v) && typeof v.pub_key === 'string')
          .map((v) => [
            v.pub_key,
            {
              status: v.status,
              addresses: sourceChains.map(([, chain]) => (Array.isArray(v.addresses) ? v.addresses : []).filter((a) => isObj(a) && a.chain === chain).map((a) => a.address).join('|')).join(' '),
            },
          ]),
      )
    const [a, b] = vaultLists.map(digest)
    const keys = [...new Set([...a.keys(), ...b.keys()])]
    const otherAddress = keys.filter((k) => a.has(k) && b.has(k) && a.get(k).addresses !== b.get(k).addresses)
    const apart = keys.filter((k) => !a.has(k) || !b.has(k) || a.get(k).status !== b.get(k).status)
    const active = keys.filter((k) => a.get(k)?.status === 'ActiveVault').length
    const name = `B1 the two vault lists agree on key, status and address (${keys.length} vaults, ${active} active)`
    if (otherAddress.length > 0) fail(name, `the same key with different addresses: ${otherAddress.map((k) => `${k.slice(0, 16)}…`).join(', ')}`)
    else if (keys.length === 0 || active === 0) fail(name, 'no vault, or no active one, in the lists')
    else if (apart.length > 0) {
      skip(name, `${apart.length} of ${keys.length} keys are listed or marked differently right now (a vault change on the network does this for a while); the wallet pays only a vault both list as active`)
    } else pass(name)
  }

  let derived = 0
  const wrong = []
  const derive = (from, key, address, where) => {
    derived++
    try {
      const ours = vaultAddress(from, key)
      if (ours !== address) wrong.push(`${where}: ${address} is listed, the wallet derives ${ours}`)
    } catch (e) {
      wrong.push(`${where}: ${address} is listed, the wallet can't derive it (${said(e)})`)
    }
  }
  XSWAP_SERVERS.forEach((server, i) => {
    for (const v of Array.isArray(vaultLists[i]) ? vaultLists[i] : []) {
      for (const [from, chain] of sourceChains) {
        for (const row of (isObj(v) && Array.isArray(v.addresses) ? v.addresses : []).filter((r) => isObj(r) && r.chain === chain)) {
          derive(from, v.pub_key, row.address, `${server.name}'s vault list, ${chain}`)
        }
      }
    }
    for (const [from, chain] of sourceChains) {
      const row = rowFor(inboundLists[i], chain)
      if (row !== null) derive(from, row.pub_key, row.address, `${server.name}'s address list, ${chain}`)
    }
  })
  const name = `B2 vaultAddress gives every Bitcoin, Litecoin and Dogecoin address the servers list, from the key beside it (${derived} of ${derived})`
  if (derived === 0) {
    if (vaultLists.every((l) => l === null) && inboundLists.every((l) => l === null)) skip(name, 'no list to read (section A)')
    else fail(name, 'the lists that came hold no such address')
  } else check(name, wrong.length === 0, `${wrong.length} wrong: ${wrong.slice(0, 3).join(' | ')}`)

  // A coin whose chain the network has stopped: pickVault must refuse it, in words.
  if (vaultLists.some((l) => l === null) || inboundLists.some((l) => l === null)) {
    skip('B3 pickVault refuses a coin whose chain the network has stopped', 'a list is missing (section A)')
  } else {
    const halted = XSWAP_ASSETS.filter((to) => to.id !== 'btc' && inboundLists.some((list) => stopped(rowFor(list, to.chain)) === true))
    const btcOpen = inboundLists.every((list) => stopped(rowFor(list, 'BTC')) === false)
    if (halted.length === 0) {
      skip('B3 pickVault refuses a coin whose chain the network has stopped', 'no chain the wallet swaps to is stopped today')
    } else if (!btcOpen) {
      skip('B3 pickVault refuses a coin whose chain the network has stopped', "Bitcoin itself is stopped, so the refusal wouldn't be about the coin")
    } else {
      // a stop is judged before the keys are compared, so this holds whatever vault each server names
      const words = halted.map((to) => {
        try {
          pickVault('btc', to, vaultLists, inboundLists)
          return `${to.name}: accepted`
        } catch (e) {
          return e instanceof XSwapUnavailable && said(e) === `The swap network has paused ${to.name} for now. Nothing was sent; try again later.` ? null : `${to.name}: ${said(e)}`
        }
      })
      check(`B3 pickVault refuses a coin whose chain the network has stopped today, by name: ${halted.map((to) => to.name).join(', ')}`, words.every((w) => w === null), words.filter((w) => w !== null).join(' | '))
    }
  }

  // B4 the vault BOTH servers name, on today's two address lists
  for (const from of XSWAP_FROM) {
    const source = xswapSource(from)
    const name = `B4 ${source.name}: pickVault pays only a vault both servers name`
    if (vaultLists.some((l) => l === null) || inboundLists.some((l) => l === null)) {
      skip(name, 'a list is missing (section A)')
      continue
    }
    const to = openTo(from, inboundLists)
    if (to === undefined) {
      skip(name, 'every other chain the wallet swaps to is stopped today')
      continue
    }
    const held = heldToTheRule(from, to, inboundLists)
    if (held.verdict === 'pass') pass(`${name}: on today's lists it ${held.words}`)
    else if (held.verdict === 'differ') pass(`${name}: right now ${held.words}, and it refuses, as it must; one named block settles it (B5)`)
    else if (held.verdict === 'skip') skip(name, held.words)
    else fail(name, held.words)
  }

  // B5 the address list of ONE block, the higher of the two heights: what
  // prepareXSwap asks both servers when each names a good vault and not the same one
  const heightsRead = XSWAP_SERVERS.map((s) => {
    const entry = got[s.name].height
    return entry !== undefined && outcome(entry) === 'ok' ? heightFrom(entry.json) : null
  })
  if (heightsRead.some((h) => h === null)) {
    skip('B5 each server answers for one named block, the higher of the two heights', "a server's height wasn't read (sections A and E)")
    return
  }
  oneBlock = Math.max(...heightsRead)
  await sleep(GAP_MS)
  const answers = await Promise.all(XSWAP_SERVERS.map((s) => listAt(s, oneBlock)))
  atOneBlock = answers.map(({ entry }) => (outcome(entry) === 'ok' ? entry.json : null))
  for (const [i, server] of XSWAP_SERVERS.entries()) {
    const { entry, tries } = answers[i]
    const name = `B5 ${server.name}: asked for the address list as of block ${oneBlock}, the higher of the two heights (${XSWAP_SERVERS.map((s, j) => `${s.name} ${heightsRead[j]}`).join(', ')}), it answers for that block`
    if (outcome(entry) === 'away') {
      atOneBlock[i] = null
      if (NOT_REACHED.test(entry.text)) skip(name, `it hadn't reached that block after ${tries} tries, ${BLOCK_WAIT_MS / 1000} s apart; the wallet then has no list from it, and refuses`)
      else skip(name, `not answered here: ${whyAway(entry)}`)
    } else if (outcome(entry) === 'refused') {
      atOneBlock[i] = null
      // the wallet asks again only after silence, never after the network's own refusal
      fail(name, `HTTP ${entry.status}: ${short(saidByServer(entry))}; the wallet takes that as no list from it for that block, and refuses a swap whenever the two servers name different vaults`)
    } else {
      const whole = sourceChains.every(([, chain]) => {
        const row = rowFor(entry.json, chain)
        return row !== null && typeof row.pub_key === 'string' && typeof row.address === 'string'
      })
      // B5b and D2 compare the two lists as lists of ONE block, so a list this can't show to be of that block is left out of them
      const ofThatBlock = entry.block !== null && entry.block.trim() === String(oneBlock)
      if (!whole || !ofThatBlock) atOneBlock[i] = null
      if (!whole) fail(name, `the answer has no single row with a key and an address for each coin a swap starts from: ${short(entry.text, 160)}`)
      else if (entry.block === null) skip(name, "its answer no longer states which block it is for, so this can't tell it from the newest list")
      else {
        check(
          `${name}${tries > 1 ? ` (on try ${tries}: it was behind, and was asked again as the wallet asks)` : ''}, in JSON a browser may read`,
          ofThatBlock && browserMayRead(entry),
          `it states block ${entry.block}; Access-Control-Allow-Origin: ${entry.acao ?? 'none'}`,
        )
      }
    }
  }
  for (const from of XSWAP_FROM) {
    const source = xswapSource(from)
    const name = `B5b ${source.name}: for that one block both servers name the same vault, and pickVault takes the two lists`
    if (atOneBlock.some((l) => l === null) || vaultLists.some((l) => l === null)) {
      skip(name, "a list is missing, or isn't known to be of that block (above)")
      continue
    }
    const to = openTo(from, atOneBlock)
    if (to === undefined) {
      skip(name, 'every other chain the wallet swaps to was stopped at that block')
      continue
    }
    const held = heldToTheRule(from, to, atOneBlock)
    if (held.verdict === 'pass') pass(`${name}: it ${held.words}`)
    else if (held.verdict === 'differ') fail(name, `for ONE block, ${held.words}: the second look the wallet relies on would settle nothing`)
    else if (held.verdict === 'skip') skip(name, held.words)
    else fail(name, held.words)
  }
})

// --- C. pools and the instruction ----------------------------------------------
console.log('--- C. pools and the instruction ---')
/** The first pool list that came, as the wallet reads it; null when none did or it can't be read. */
let pools = null
await group('C pools', async () => {
  for (const [i, server] of XSWAP_SERVERS.entries()) {
    const name = `C1 ${server.name}: readPools reads the whole pool list, and each of the wallet's ${XSWAP_ASSETS.length} pools is in it once`
    if (poolLists[i] === null) {
      skip(name, 'no pool list (section A)')
      continue
    }
    let read
    try {
      read = readPools(poolLists[i])
    } catch (e) {
      fail(name, said(e))
      continue
    }
    pools ??= read
    const off = XSWAP_ASSETS.filter((a) => read.filter((p) => p.asset === a.pool).length !== 1)
    check(`${name} (${read.length} pools)`, off.length === 0 && read.length === poolLists[i].length, `not listed once: ${off.map((a) => a.pool).join(', ')}`)
  }
  const first = XSWAP_SERVERS.findIndex((_, i) => poolLists[i] !== null && inboundLists[i] !== null)
  if (first >= 0) {
    for (const a of XSWAP_ASSETS) {
      const s = standing(a, inboundLists[first], poolLists[first])
      if (s === 'open') continue
      const row = rowFor(inboundLists[first], a.chain)
      const pool = poolLists[first].find((p) => isObj(p) && p.asset === a.pool)
      const how = [
        stopped(row) === true ? 'its chain is halted or paused' : null,
        pool?.trading_halted === true ? "its pool's trading is halted" : null,
        pool !== undefined && pool.status !== 'Available' ? `its pool is "${pool.status}"` : null,
      ].filter((x) => x !== null)
      skip(`C2 swaps with ${a.name} (${a.pool})`, `the network has stopped it for now: ${how.join(', ') || 'the lists don\'t say it runs'} (${XSWAP_SERVERS[first].name})`)
    }
  }
  if (pools === null) {
    skip('C3 each coin\'s instruction fits and names its pool', 'no pool list to read it against')
    return
  }
  if (FEE === null) {
    skip('C3 each coin\'s instruction fits and names its pool', noFee)
    return
  }
  const lines = []
  const bad = []
  for (const to of XSWAP_ASSETS) {
    try {
      const { memo, limit } = buildMemo({ to, pools, destination: HAVE[to.network], limit: PROBE_LIMIT, fee: FEE })
      const back = parseMemo(memo)
      const ok =
        Buffer.byteLength(memo, 'utf8') <= 80 &&
        /^[\x20-\x7e]+$/.test(memo) &&
        back !== null &&
        back.destination === HAVE[to.network] &&
        back.name === FEE.name &&
        back.bps === FEE.bps &&
        back.limit === limit &&
        back.interval === '1' &&
        back.quantity === '1' &&
        limit > 0n &&
        limit <= PROBE_LIMIT &&
        resolveAsset(back.asset, pools) === to.pool
      lines.push({ to, memo })
      if (!ok) bad.push(`${to.id}: ${memo}`)
    } catch (e) {
      bad.push(`${to.id}: ${said(e)}`)
    }
  }
  const longest = lines.reduce((best, l) => (best === null || l.memo.length > best.memo.length ? l : best), null)
  check(
    `C3 the instruction for each of the ${XSWAP_ASSETS.length} coins fits in 80 bytes with a 13-digit limit, asks for the swap in one piece, reads back, and its coin text lands on that coin's pool among today's ${pools.length}` +
      (longest === null ? '' : ` (longest: ${longest.to.name}, ${longest.memo.length} bytes)`),
    bad.length === 0,
    bad.join(' | '),
  )
})

// --- D. quotes, through the wallet's own calls ------------------------------------
console.log('--- D. quotes ---')
/** What section D learned per coin, for the small-amount case after it. */
const quoted = {}
for (const from of XSWAP_FROM) {
  const source = xswapSource(from)
  const ticker = CHAINS[from].ticker
  const amount = AMOUNT[from]
  await group(`D ${source.name}`, async () => {
    if (FEE === null) {
      skip(`D ${source.name}: what it can be swapped to, and a quote`, noFee)
      return
    }
    // D1 what can be swapped to
    let mark = LOG.length
    let market
    try {
      market = await xswapMarket(from, HAVE, FEE)
    } catch (e) {
      const asked = LOG.slice(mark)
      const name = `D1 ${source.name}: xswapMarket says which coins can be swapped to`
      if (turnedAway.length === 0 && nothingToRead(asked)) skip(name, `not answered here: ${asked.map(tell).join(', ') || 'nothing was asked'}`)
      else fail(name, `${said(e)} [${asked.map(tell).join(', ')}]`)
      return
    }
    const read = lastPerPath(LOG.slice(mark))
    const inboundRead = read.find((e) => e.path === PATH.inbound)?.json
    const poolsRead = read.find((e) => e.path === PATH.pools)?.json
    const settingsRead = read.find((e) => e.path === PATH.settings)?.json
    const others = XSWAP_ASSETS.filter((a) => a.id !== from)
    const own = others.map((a) => ({ id: a.id, reason: reasonFor(from, a, inboundRead, poolsRead, settingsRead) }))
    const open = market.offered.filter((o) => o.reason === undefined).map((o) => o.id)
    // what the settings alone hold back: the lists show these running
    const sourceHeld = isObj(settingsRead) && standing(source, inboundRead, poolsRead) === 'open' && pausedOwn([settingsRead], source.chain)
    const heldBack = others.filter((a) => isObj(settingsRead) && standing(a, inboundRead, poolsRead) === 'open' && pausedOwn([settingsRead], a.chain)).map((a) => a.id)
    check(
      `D1 ${source.name}: xswapMarket offers what the two lists and the settings it read allow, with the right reason for each coin held back: ${open.length} of ${others.length} on offer${open.length > 0 ? ` (${open.join(', ')})` : ''}` +
        (sourceHeld ? `; every coin is held back by a pause of payouts on ${source.name} itself, where a refund would be paid` : heldBack.length > 0 ? `; held back by a pause of payouts alone: ${heldBack.join(', ')}` : ''),
      isObj(settingsRead) && market.offered.length === own.length && own.every((w, i) => market.offered[i].id === w.id && market.offered[i].reason === w.reason),
      JSON.stringify({ wallet: market.offered, own }),
    )
    const sourceRow = rowFor(inboundRead, source.chain)
    const listed = sourceRow !== null && typeof sourceRow.outbound_fee === 'string' && /^\d{1,30}$/.test(sourceRow.outbound_fee) ? BigInt(sourceRow.outbound_fee) : null
    check(
      `D1b ${source.name}: what a refund would cost is the address list's own figure, ${coins(market.refundCost)} ${ticker}`,
      listed !== null && listed > 0n && market.refundCost === listed,
      `the wallet says ${market.refundCost}, the list ${sourceRow?.outbound_fee}`,
    )
    const to = PREFER[from].map(xswapAsset).find((a) => a !== undefined && open.includes(a.id))
    if (to === undefined) {
      skip(`D2 ${source.name}: a quote`, `the network has none of ${PREFER[from].join(', ')} on offer from ${source.name} right now`)
      return
    }
    const pair = `${source.name} to ${to.name}`
    const destination = HAVE[to.network]

    // D2 where it would be sent: today's lists, and when each server names a
    // good vault and not the same one, the lists of the one named block (B5),
    // which is the second look prepareXSwap takes
    {
      const name = `D2 ${pair}: pickVault on today's answers from both servers`
      if (vaultLists.some((l) => l === null) || inboundLists.some((l) => l === null)) {
        skip(name, 'a list is missing (section A)')
      } else {
        const held = heldToTheRule(from, to, inboundLists)
        if (held.verdict === 'pass') pass(`${name} ${held.words}`)
        else if (held.verdict === 'skip') skip(name, held.words)
        else if (held.verdict === 'fail') fail(name, held.words)
        else if (atOneBlock === null || atOneBlock.some((l) => l === null)) {
          skip(name, `${held.words}, so it refuses; the two lists of one named block, which would settle it, weren't both read (B5)`)
        } else {
          const again = heldToTheRule(from, to, atOneBlock)
          if (again.verdict === 'pass') pass(`${name}: ${held.words}, so it refuses; with both lists as of block ${oneBlock} it ${again.words}`)
          else if (again.verdict === 'skip') skip(name, again.words)
          else if (again.verdict === 'differ') skip(name, `${held.words}, and for block ${oneBlock} too: that is B5b's failure above, not a second one`)
          else fail(name, `${held.words}; with both lists as of block ${oneBlock}: ${again.words}`)
        }
      }
    }

    // D3 the form's quote: the wallet's own request
    mark = LOG.length
    let view
    try {
      view = await xswapQuote(from, to, amount, FEE)
    } catch (e) {
      const asked = LOG.slice(mark)
      const name = `D3 ${pair}: the wallet's own quote call (${coins(amount)} ${ticker})`
      if (turnedAway.length === 0 && nothingToRead(asked)) skip(name, `not answered here: ${asked.map(tell).join(', ') || 'nothing was asked'}`)
      else if (e instanceof XSwapUnavailable && /has paused/.test(said(e))) skip(name, 'trading is halted for this pair right now')
      else if (e instanceof XSwapRefused && /^The least you can swap right now is /.test(said(e))) skip(name, `the network's minimum for this pair is above the test amount today: "${said(e)}"`)
      else fail(name, `${said(e)} [${asked.map((x) => `${tell(x)} ${short(saidByServer(x), 80)}`).join(', ')}]`)
      return
    }
    const quoteEntry = lastPerPath(LOG.slice(mark)).find((e) => e.path.startsWith('/thorchain/quote/swap?'))
    check(
      `D3 ${pair}: the wallet's own quote call is answered by ${quoteEntry?.server.name}, asks for the swap in one piece, carries the fee name and rate, and sends no address`,
      quoteEntry !== undefined &&
        quoteEntry.path.includes(`&amount=${amount}&`) &&
        quoteEntry.path.endsWith(`&streaming_interval=1&streaming_quantity=1&affiliate=${FEE.name}&affiliate_bps=${FEE.bps}`) &&
        !/destination=/.test(quoteEntry.path) &&
        browserMayRead(quoteEntry),
      quoteEntry?.path ?? 'no quote request was made',
    )
    const swapped = view.expected + view.fees.outbound + view.fees.affiliate
    const feeBps = swapped > 0n ? Number((view.fees.affiliate * 1_000_000n) / swapped) / 100 : NaN
    const figures = `${coins(amount)} ${ticker} for about ${coins(view.expected)} ${to.symbol}; fee ${coins(view.fees.affiliate)} ${to.symbol}, ${feeBps} bps of the swap`
    // this suite's own sum of the same two rules: the parts make the total, and
    // the fee is FEE.bps of the swap within the larger of 2% of itself and 2 units
    const due = swapped * BigInt(FEE.bps)
    const off = view.fees.affiliate * 10_000n > due ? view.fees.affiliate * 10_000n - due : due - view.fees.affiliate * 10_000n
    const ownSum = view.fees.total === view.fees.affiliate + view.fees.outbound + view.fees.liquidity && off <= (due / 50n > 20_000n ? due / 50n : 20_000n)
    const disagrees = "checkQuote accepted a quote that this suite's own sum of the fee rule refuses"
    let rules = null
    try {
      rules = checkQuote({ from, amount, quote: view, fee: FEE, outboundFee: market.refundCost, now: Date.now() })
      check(`D4 ${pair}: the quote is in date, adds up, and itemizes the ${XSWAP_FEE_BPS / 100}% fee within the wallet's tolerance (checkQuote, and this suite's own sum): ${figures}; cost ${rules.costBps / 100}%`, ownSum, disagrees)
    } catch (e) {
      const name = `D4 ${pair}: the quote is in date, adds up, and itemizes the ${XSWAP_FEE_BPS / 100}% fee within the wallet's tolerance (checkQuote, and this suite's own sum)`
      // a refusal about the amount comes after the date, the sums and the fee were judged
      if (e instanceof XSwapRefused && AMOUNT_RULE.test(said(e))) {
        check(`${name}: ${figures}`, ownSum, disagrees)
        skip(`D4b ${pair}: the rest of the limits`, `the test amount is outside the wallet's own limits today: "${said(e)}"`)
      } else fail(name, `${said(e)} (${figures}; expiry ${view.expiry}, now ${Math.floor(Date.now() / 1000)})`)
    }
    quoted[from] = { to, market }

    // The network holds what a swap made, less the payout fee, to the limit,
    // and takes Kailah's fee (half up) only after that test. At the quote's own
    // figures that amount is what the quote expects with the fee put back.
    const rate = BigInt(FEE.bps)
    const payoutFee = view.fees.outbound
    const wouldPass = view.expected + view.fees.affiliate
    /** This suite's own sum of the least a swap can pay under a limit: the test passed with nothing to spare, the payout fee doubled since the quote, the fee rounded against the user, cut to the coin's step. */
    const leastOwn = (limit) => {
      const left = limit - (rate * (limit + 2n * payoutFee) + 9_999n) / 10_000n
      return left > 0n ? left - (left % to.step) : 0n
    }

    // D4c the limit and the least payout, by the wallet's two functions, on this quote
    if (rules !== null) {
      const quoteLess = (view.expected * BigInt(10_000 - XSWAP_SLIPPAGE_BPS)) / 10_000n
      let limitFor = null
      let leastFor = null
      let words = ''
      try {
        limitFor = swapLimit({ expected: view.expected, outbound: payoutFee, bps: FEE.bps })
        leastFor = leastPayout({ limit: limitFor, outbound: payoutFee, bps: FEE.bps, step: to.step })
      } catch (e) {
        words = said(e)
      }
      check(
        `D4c ${pair}: the limit the wallet would write, ${coins(rules.limit)} ${to.symbol}, is swapLimit's for this quote and sits under the ${coins(wouldPass)} the quote's own figures would pass; ` +
          `the least payout it states, ${coins(rules.minimum)}, is leastPayout's for that limit, the quote less ${XSWAP_SLIPPAGE_BPS / 100}% cut to the coin's step, under the ${coins(view.expected)} expected`,
        limitFor !== null &&
          rules.limit === limitFor &&
          rules.limit > 0n &&
          rules.limit <= wouldPass &&
          rules.minimum === leastFor &&
          rules.minimum === leastOwn(rules.limit) &&
          rules.minimum === quoteLess - (quoteLess % to.step) &&
          rules.minimum > 0n &&
          rules.minimum <= view.expected,
        words || JSON.stringify({ limit: String(rules.limit), swapLimit: String(limitFor), wouldPass: String(wouldPass), minimum: String(rules.minimum), leastPayout: String(leastFor), own: String(leastOwn(rules.limit)), quoteLess: String(quoteLess), step: String(to.step) }),
      )
    }

    // D5 the instruction this swap would carry
    if (rules !== null && pools !== null) {
      try {
        const { memo, limit } = buildMemo({ to, pools, destination, limit: rules.limit, fee: FEE })
        const back = parseMemo(memo)
        const least = leastPayout({ limit, outbound: payoutFee, bps: FEE.bps, step: to.step })
        check(
          `D5 ${pair}: the instruction for it is ${memo.length} bytes, lands on ${to.pool}, asks for one piece, and holds the limit as written (${coins(limit)} ${to.symbol}): no more than the limit asked, ` +
            `under what the quote's figures would pass, and with a least payout of ${coins(least)}, under the ${coins(view.expected)} expected`,
          Buffer.byteLength(memo, 'utf8') <= 80 &&
            back !== null &&
            resolveAsset(back.asset, pools) === to.pool &&
            back.destination === destination &&
            back.limit === limit &&
            back.interval === '1' &&
            back.quantity === '1' &&
            back.name === FEE.name &&
            back.bps === FEE.bps &&
            limit > 0n &&
            limit <= rules.limit &&
            limit * 10_000n >= rules.limit * 9_999n &&
            limit <= wouldPass &&
            least === leastOwn(limit) &&
            least > 0n &&
            least <= rules.minimum &&
            least <= view.expected,
          `${memo} (asked ${rules.limit}, written ${limit}, would pass ${wouldPass}, least ${least}, expected ${view.expected})`,
        )
      } catch (e) {
        fail(`D5 ${pair}: the instruction for it`, said(e))
      }
    }

    // D6 the second server answers the same call
    const second = XSWAP_SERVERS[1]
    if (quoteEntry !== undefined && quoteEntry.server !== second) {
      await sleep(GAP_MS)
      const again = await get(second, quoteEntry.path)
      const name = `D6 ${pair}: ${second.name} answers the same call, and its quote passes the same rules`
      if (outcome(again) === 'away') skip(name, `not answered here: ${whyAway(again)}`)
      else if (outcome(again) === 'refused' && TRADING_HALTED.test(saidByServer(again))) skip(name, 'trading is halted for this pair there right now')
      else if (outcome(again) === 'refused') {
        fail(name, `HTTP ${again.status}: ${short(saidByServer(again))}; a refusal in the network's own form, which ends the wallet's quote whenever it asks ${second.name} (after no answer from ${XSWAP_SERVERS[0].name})`)
      } else {
        try {
          const other = readQuote(again.json)
          let within = true
          try {
            checkQuote({ from, amount, quote: other, fee: FEE, outboundFee: market.refundCost, now: Date.now() })
          } catch (e) {
            within = e instanceof XSwapRefused && AMOUNT_RULE.test(said(e))
            if (!within) throw e
          }
          check(`${name} (about ${coins(other.expected)} ${to.symbol} there)`, within && browserMayRead(again), `Access-Control-Allow-Origin: ${again.acao ?? 'none'}`)
        } catch (e) {
          fail(name, said(e))
        }
      }
    } else {
      skip(`D6 ${pair}: ${second.name} answers the same call`, `${XSWAP_SERVERS[0].name} gave the wallet no answer, so ${second.name} already answered D3`)
    }

    // D7 asked with the wallet's own address, as prepareXSwap asks (its quoteFor
    // puts the address after the amount): the network checks the address and
    // writes an instruction of its own, which must be for that same address
    if (quoteEntry !== undefined) {
      const withAddress = quoteEntry.path.replace(`&amount=${amount}&`, `&amount=${amount}&destination=${encodeURIComponent(destination)}&`)
      const name = `D7 ${pair}: asked with the wallet's own address, the network takes it and its own instruction names that address and asks for one piece`
      if (withAddress === quoteEntry.path) {
        fail(name, "the wallet's quote call no longer has the shape this check adds the address to")
        return
      }
      await sleep(GAP_MS)
      const answer = await get(quoteEntry.server, withAddress)
      if (outcome(answer) === 'away') skip(name, `not answered here: ${whyAway(answer)}`)
      else if (outcome(answer) === 'refused' && TRADING_HALTED.test(saidByServer(answer))) skip(name, 'trading is halted for this pair right now')
      else if (outcome(answer) === 'refused') {
        fail(name, `HTTP ${answer.status}: ${short(saidByServer(answer))}; a refusal in the network's own form, which ends the review's quote for this pair whenever it asks ${quoteEntry.server.name}`)
      } else {
        try {
          readQuote(answer.json)
          // prepareXSwap's own rule, word for word: a quote that carries an instruction must name our address in it
          const theirs = answer.json.memo === undefined ? null : typeof answer.json.memo === 'string' ? answer.json.memo.split('|')[0].split(':')[2] : undefined
          const same = theirs === null || (theirs !== undefined && addressKey(to.kind, theirs.split('/')[0]) === addressKey(to.kind, destination))
          // The network's own text for the coin, read by the wallet's copy of the
          // network's matching rule: it may be a text that rule doesn't cover
          // (null), never one that lands on another pool.
          const theirCoin = typeof answer.json.memo === 'string' ? answer.json.memo.split('|')[0].split(':')[1] : undefined
          const landed = theirCoin === undefined || pools === null ? null : resolveAsset(theirCoin, pools)
          // the wallet asked for one piece, and the network's own text says how it took that: limit/interval/quantity
          const theirLimit = typeof answer.json.memo === 'string' ? answer.json.memo.split('|')[0].split(':')[3] : undefined
          const onePiece = theirs === null || (typeof theirLimit === 'string' && /\/1\/1$/.test(theirLimit))
          check(
            theirs === null
              ? `${name} (the answer carries no instruction of its own)`
              : `${name}${landed === null ? '' : `; its own text for the coin, "${theirCoin}", reads as ${landed} by the wallet's rule`}`,
            same && onePiece && browserMayRead(answer) && (landed === null || landed === to.pool),
            `the network wrote ${short(answer.json.memo, 100)}; the wallet's rule reads its coin text as ${landed}; Access-Control-Allow-Origin: ${answer.acao ?? 'none'}`,
          )
        } catch (e) {
          fail(name, said(e))
        }
      }
    }
  })
}

// D8 an amount the network won't take ends in plain words, from its refusal or from the wallet's own rule
await group('D8 a small amount', async () => {
  const from = 'btc'
  const name = `D8 an amount too small (${coins(TOO_SMALL)} BTC) is refused in plain words, with the least amount when the network gives one`
  if (quoted[from] === undefined) {
    skip(name, 'no Bitcoin quote was read above')
    return
  }
  const { to, market } = quoted[from]
  const mark = LOG.length
  let words = null
  let slip = null
  try {
    const view = await xswapQuote(from, to, TOO_SMALL, FEE)
    // the network has answered 200 under its own minimum before (2026-12-08): then the wallet's rule refuses
    checkQuote({ from, amount: TOO_SMALL, quote: view, fee: FEE, outboundFee: market.refundCost, now: Date.now() })
  } catch (e) {
    if (e instanceof XSwapRefused) words = said(e)
    else slip = e
  }
  const asked = LOG.slice(mark)
  const last = lastPerPath(asked)[0]
  if (slip !== null && turnedAway.length === 0 && nothingToRead(asked)) skip(name, `not answered here: ${asked.map(tell).join(', ') || 'nothing was asked'}`)
  else if (slip instanceof XSwapUnavailable && /has paused/.test(said(slip))) skip(name, 'trading is halted for this pair right now')
  else {
    const figure = last !== undefined && outcome(last) === 'refused' ? /recommended_min_amount_in:\s*(\d{1,30})/.exec(saidByServer(last)) : null
    check(
      `${name}: "${words}"`,
      slip === null &&
        words !== null &&
        (/^(The least you can swap right now is \d+(\.\d+)? BTC\.|That is less than the swap network takes\. Swap a larger amount\.)$/.test(words) || AMOUNT_RULE.test(words)) &&
        (figure === null || words === `The least you can swap right now is ${coins(BigInt(figure[1]))} BTC.`) &&
        // a refusal a browser can't read would reach the wallet as silence
        (last === undefined || outcome(last) !== 'refused' || browserMayRead(last)),
      slip !== null ? said(slip) : `${asked.map((x) => `${tell(x)} ${short(saidByServer(x), 90)} (Access-Control-Allow-Origin: ${x.acao ?? 'none'})`).join(', ')}`,
    )
  }
})

// D9 the wallet's own fee (2026-12-16). Every check above carries the stranger's name; the form and the
// review carry the wallet's (xswapFee()), so one quote is asked with it: Dogecoin to Bitcoin, or, while the
// network has stopped one of the two, the first of Dogecoin to Litecoin and Litecoin to Dogecoin whose two
// coins the first server's own lists (section A) show open, chosen without a request; in one piece,
// in the form's shape (xswap.ts quoteFor, no address), as ONE GET to the first server, the one the wallet
// asks first. The answer is held to the wallet's own rule for a quote and to this suite's sum of the fee.
// Nothing of the name's record is read here: check:health judges it.
await group('D9 the wallet\'s own fee', async () => {
  const open = (id) => inboundLists[0] !== null && poolLists[0] !== null && standing(xswapAsset(id), inboundLists[0], poolLists[0]) === 'open'
  const [from, toId] = [['doge', 'btc'], ['doge', 'ltc'], ['ltc', 'doge']].find(([f, t]) => open(f) && open(t)) ?? ['doge', 'btc']
  const to = xswapAsset(toId)
  const amount = AMOUNT[from]
  const ticker = CHAINS[from].ticker
  const name = `D9 a one-piece quote from ${xswapAsset(from).name} to ${to.name} (${coins(amount)} ${ticker}) asked with the wallet's own fee is answered, and itemizes that fee within the wallet's tolerance (checkQuote, and this suite's own sum)`
  if (!xswapOn()) {
    skip(name, 'swaps are switched off in this build: the wallet has no fee name of its own to ask with')
    return
  }
  const own = xswapFee()
  // the refund cost checkQuote weighs, as the form has it: the first address list that gave one (section A)
  const listed = inboundLists.map((list) => rowFor(list, xswapSource(from).chain)?.outbound_fee).find((v) => typeof v === 'string' && /^\d{1,30}$/.test(v))
  if (listed === undefined) {
    skip(name, "no address list gave Dogecoin's refund cost (section A), so the quote can't be held to the whole rule")
    return
  }
  const path =
    `/thorchain/quote/swap?from_asset=${encodeURIComponent(xswapSource(from).pool)}&to_asset=${encodeURIComponent(to.pool)}&amount=${amount}` +
    `&streaming_interval=1&streaming_quantity=1&affiliate=${encodeURIComponent(own.name)}&affiliate_bps=${own.bps}`
  await sleep(GAP_MS)
  const entry = await get(XSWAP_SERVERS[0], path)
  const named = `${name}: "${own.name}" at ${own.bps / 100}%, asked of ${XSWAP_SERVERS[0].name}`
  if (outcome(entry) === 'away') {
    skip(named, `not answered here: ${whyAway(entry)}`)
    return
  }
  if (outcome(entry) === 'refused') {
    const words = saidByServer(entry)
    if (TRADING_HALTED.test(words)) skip(named, 'trading is halted for this pair right now')
    else if (/recommended_min_amount_in:\s*\d/.test(words)) skip(named, `the network's minimum for this pair is above the test amount today: "${short(words, 90)}"`)
    else fail(named, `HTTP ${entry.status}: ${short(words)}; a refusal in the network's own form, which the form's every quote would end on`)
    return
  }
  try {
    const view = readQuote(entry.json)
    if (view.asset !== to.pool) {
      fail(named, `the answer is a quote for ${view.asset}, not ${to.pool}: the wallet reads that as no quote`)
      return
    }
    const swapped = view.expected + view.fees.outbound + view.fees.affiliate
    const feeBps = swapped > 0n ? Number((view.fees.affiliate * 1_000_000n) / swapped) / 100 : NaN
    const figures = `${coins(amount)} ${ticker} for about ${coins(view.expected)} ${to.symbol}; fee ${coins(view.fees.affiliate)} ${to.symbol}, ${feeBps} bps of the swap`
    // this suite's own sum, as D4's: the parts make the total, and the fee is own.bps of the swap within the larger of 2% of itself and 2 units
    const due = swapped * BigInt(own.bps)
    const off = view.fees.affiliate * 10_000n > due ? view.fees.affiliate * 10_000n - due : due - view.fees.affiliate * 10_000n
    const ownSum = view.fees.affiliate > 0n && view.fees.total === view.fees.affiliate + view.fees.outbound + view.fees.liquidity && off <= (due / 50n > 20_000n ? due / 50n : 20_000n)
    let rules = null
    let amountRule = null
    try {
      rules = checkQuote({ from, amount, quote: view, fee: own, outboundFee: BigInt(listed), now: Date.now() })
    } catch (e) {
      // a refusal about the amount comes after the date, the sums and the fee were judged
      if (e instanceof XSwapRefused && AMOUNT_RULE.test(said(e))) amountRule = said(e)
      else throw e
    }
    check(
      `${named}: ${figures}; ${rules !== null ? `cost ${rules.costBps / 100}%` : `the test amount is outside the wallet's other limits today ("${amountRule}"), which it judges after the fee`}`,
      ownSum,
      "checkQuote accepted a quote that this suite's own sum of the fee rule refuses",
    )
  } catch (e) {
    fail(named, said(e))
  }
})

// --- E. the fee name and the height ------------------------------------------------
console.log('--- E. the fee name ---')
// D10 the short codes (2026-12-16, audit core-3). The wallet writes a chain's own coin into its
// instruction by a short code from its own table (XSWAP_ASSETS' `short`), and offline that table is
// held only to itself: a code the network doesn't read as that coin would have every swap to it
// returned, less fees. The network writes its own code into a quote asked with a destination, so one
// such quote per coin shows whether the two agree. b, l and d are in the network's own instructions
// recorded in the fixture; the other five are asked here, from Litecoin, in one piece, to the test
// wallet's address (a made-up one for SOL: the test wallet's Solana address is never sent). Read live
// on 2026-12-16: f, s, o and tr were the network's; e couldn't be asked (Ethereum's trading halted).
const MADE_UP_SOL = '2hY8XBQCnEZzop47XAmhUpjyj6wUiRrqrzMjoupiiovq'
await group('D10 the short codes', async () => {
  for (const a of XSWAP_ASSETS.filter((x) => x.short !== undefined && !['b', 'l', 'd'].includes(x.short))) {
    const destination = a.kind === 'sol' ? MADE_UP_SOL : HAVE[a.network]
    const name = `D10 ${a.name}: the network's own instruction names it '${a.short}', the code the wallet writes`
    if (destination === undefined) {
      skip(name, 'no test address for that network')
      continue
    }
    const path =
      `/thorchain/quote/swap?from_asset=${encodeURIComponent(xswapSource('ltc').pool)}&to_asset=${encodeURIComponent(a.pool)}&amount=${AMOUNT.ltc}` +
      `&destination=${encodeURIComponent(destination)}&streaming_interval=1&streaming_quantity=1`
    await sleep(GAP_MS)
    const entry = await get(XSWAP_SERVERS[0], path)
    if (outcome(entry) === 'away') {
      skip(name, `not answered here: ${whyAway(entry)}`)
      continue
    }
    if (outcome(entry) === 'refused') {
      const words = saidByServer(entry)
      skip(name, TRADING_HALTED.test(words) ? 'trading is halted for this pair right now' : `refused: ${short(words, 90)}`)
      continue
    }
    const memo = typeof entry.json?.memo === 'string' ? entry.json.memo.split('|')[0] : null
    if (memo === null) {
      skip(name, 'the answer carries no instruction to compare')
      continue
    }
    const code = memo.split(':')[1]
    check(name, code === a.short, `the network wrote '${code}'`)
  }
})

await group('E the fee name', async () => {
  const records = XSWAP_SERVERS.map((s) => got[s.name].name)
  const lasts = XSWAP_SERVERS.map((s) => got[s.name].height)
  const heights = lasts.map((e) => (e !== undefined && outcome(e) === 'ok' ? heightFrom(e.json) : null))
  for (const [i, server] of XSWAP_SERVERS.entries()) {
    const last = lasts[i]
    const name = `E0 ${server.name}: its last-block answer holds the network's height`
    if (last === undefined || outcome(last) === 'away') skip(name, "the height wasn't answered here (section A)")
    else if (outcome(last) === 'refused') fail(name, `the height is refused in the network's own form (HTTP ${last.status}: ${short(saidByServer(last), 70)}): ${ON_REFUSAL.height}`)
    else check(`${name} (${heights[i]})`, heights[i] !== null, `no height in ${short(last.text)}`)
  }

  const name = `E1 checkFeeName takes the record of "${NAME}" as both servers give it today, against both heights`
  if (FEE === null) {
    skip(name, noFee)
  } else if (records.some((e) => e === undefined || outcome(e) === 'away') || heights.some((h) => h === null)) {
    skip(name, "a server's record of the name, or its height, wasn't read (above)")
  } else if (records.some(noSuchName)) {
    const gone = records.find(noSuchName)
    skip(name, `${gone.server.name} no longer knows the name (HTTP ${gone.status}: ${short(saidByServer(gone), 60)}); it is a stranger's, and the wallet would put swaps on hold`)
  } else if (records.some((e) => outcome(e) === 'refused')) {
    // any other refusal of the record is the server's matter, and A2 has failed it already
    const no = records.find((e) => outcome(e) === 'refused')
    skip(name, `${no.server.name} refused the record of the name, and not as a name it doesn't know (HTTP ${no.status}: ${short(saidByServer(no), 60)}): ${ON_REFUSAL.name}; A2 fails on it`)
  } else {
    const recs = records.map((e) => e.json)
    const top = Math.max(...heights)
    // this suite's own reading of the rule: every record says what the fee
    // says, and the one that runs out first outlasts the higher height by the margin
    const ends = recs.map((r) => {
      const written = isObj(r) ? r.expire_block_height : undefined
      return typeof written === 'string' && /^\d{1,15}$/.test(written) ? Number(written) : written
    })
    const sameFacts = recs.every((r) => {
      const says = feeFrom(r)
      return typeof says !== 'string' && says.owner === FEE.owner && says.pays === FEE.pays && says.asset === FEE.asset && samePlace(says.assetPays, FEE.assetPays)
    })
    const shaped = ends.every((end) => Number.isSafeInteger(end))
    const first = Math.min(...ends)
    const lasting = sameFacts && shaped && first > top + XSWAP_NAME_MARGIN_BLOCKS
    const holds = (records_, heights_, fee) => {
      try {
        checkFeeName(records_, heights_, fee)
        return null
      } catch (e) {
        return e
      }
    }
    const refused = holds(recs, heights, FEE)
    const days = Math.floor(((first - top) * 6) / 86_400)
    // what each record says, without the stranger's owner or addresses
    const shown = records.map((e, i) => `${e.server.name}: runs out at ${JSON.stringify(ends[i])}, ${typeof feeFrom(e.json) === 'string' ? feeFrom(e.json) : 'an owner, one address paid'}`).join(' | ')
    if (!shaped) {
      fail(name, `a record doesn't say, as a whole number, the block it runs out at (${shown})`)
    } else if (lasting) {
      check(
        `${name}: both say the owner and the address paid that the fee was built from, and ${FEE.asset === '' ? 'no payout coin' : 'its payout coin with its one address'}; ` +
          `the record runs out ${first - top} blocks (about ${days} days) past the higher height, ${top}, more than the ${XSWAP_NAME_MARGIN_BLOCKS} the wallet asks`,
        refused === null,
        refused === null ? '' : said(refused),
      )
    } else if (refused !== null) {
      skip(
        name,
        sameFacts
          ? `the stranger's name is running out (it ends at block ${first}, and the height is ${top}); the wallet puts swaps on hold, as it must`
          : "the two servers' records of the stranger's name don't say the same owner and addresses right now (a change by its owner between two blocks does that); the wallet puts swaps on hold, as it must",
      )
    } else {
      fail(name, `checkFeeName took records this suite reads as ${sameFacts ? 'running out' : 'not saying the same'} (${shown}; the higher height is ${top})`)
    }

    // E1b the rule reads the record it was given: one fact changed at a time
    if (lasting && refused === null) {
      const onHold = (e) => e instanceof XSwapUnavailable && said(e) === NAME_HOLD
      const elsewhere = FEE.assetPays.startsWith('0x') ? (samePlace(FEE.assetPays, VEC.evm) ? `0x${'11'.repeat(20)}` : VEC.evm) : VEC.btc
      const changed = [
        ['another owner', { ...FEE, owner: NOBODY }],
        ['another address paid', { ...FEE, pays: NOBODY }],
        FEE.asset === '' ? ["a payout coin the record doesn't have", { ...FEE, asset: 'BTC.BTC', assetPays: VEC.btc }] : ['no payout coin, where the record has one', { ...FEE, asset: '', assetPays: '' }],
        ...(FEE.asset === '' ? [] : [['another address for the payout coin', { ...FEE, assetPays: elsewhere }]]),
      ]
      const slipped = changed.filter(([, fee]) => !onHold(holds(recs, heights, fee))).map(([what]) => what)
      // the margin, to the block: at "a week before it runs out" swaps are on hold, one block earlier they are not
      const atMargin = holds(recs, heights.map(() => first - XSWAP_NAME_MARGIN_BLOCKS), FEE)
      const before = holds(recs, heights.map(() => first - XSWAP_NAME_MARGIN_BLOCKS - 1), FEE)
      // the HIGHER height counts: with only one server at that block, swaps are on hold all the same
      const oneAhead = holds(recs, [heights[0], first - XSWAP_NAME_MARGIN_BLOCKS], FEE)
      const oneSilent = holds([recs[0], null], heights, FEE)
      const unknown = holds([recs[0], {}], heights, FEE)
      check(
        `E1b the rule reads that record: with ${changed.map(([what]) => what).join(', ')} it puts swaps on hold; ${XSWAP_NAME_MARGIN_BLOCKS} blocks before the record runs out it does too, by the higher of the two heights, and one block earlier it doesn't; ` +
          `a server that knows no such name puts swaps on hold, and one that gave no record is "couldn't reach", not "on hold"`,
        slipped.length === 0 && onHold(atMargin) && before === null && onHold(oneAhead) && onHold(unknown) && oneSilent instanceof XSwapUnavailable && !onHold(oneSilent) && /^Couldn't reach the swap network/.test(said(oneSilent)),
        JSON.stringify({ slipped, atMargin: atMargin && said(atMargin), before: before && said(before), oneAhead: oneAhead && said(oneAhead), unknown: unknown && said(unknown), oneSilent: oneSilent && said(oneSilent) }),
      )
    }
  }

  if (heights.every((h) => h !== null)) {
    const gap = Math.abs(heights[0] - heights[1])
    const gapName = `E2 the two servers are at the same height, within a minute of blocks (${XSWAP_SERVERS.map((server, i) => `${server.name} ${heights[i]}`).join(', ')})`
    if (gap <= 10) pass(gapName)
    else skip(gapName, `they are ${gap} blocks apart right now: one of them is behind, and until it catches up the two can list different vaults`)
  }
})

// --- F. progress -----------------------------------------------------------------
console.log('--- F. a swap\'s progress ---')
await group('F progress', async () => {
  const rec = { from: 'btc', txid: UNSEEN, to: 'ltc', toAddress: VEC.ltc, refundAddress: VEC.btc }
  for (const server of XSWAP_SERVERS) {
    const name = `F1 ${server.name}: readStatus of an id the network has never seen is null, and the answer has the "never seen" shape the status check waits for`
    const entry = got[server.name].status
    if (entry === undefined || outcome(entry) === 'away') {
      skip(name, `not answered here: ${entry === undefined ? 'it was never asked' : whyAway(entry)}`)
    } else if (outcome(entry) === 'refused') {
      // the status check reads a refusal as no answer, as it reads silence; unlike silence, the network's own refusal won't pass
      fail(name, `HTTP ${entry.status}, in the network's own form: ${short(saidByServer(entry))}; ${ON_REFUSAL.status}`)
    } else {
      try {
        const state = readStatus(entry.json, rec)
        const observed = isObj(entry.json) && isObj(entry.json.stages) ? entry.json.stages.inbound_observed : undefined
        check(name, state === null && isObj(observed) && observed.completed !== true, `readStatus says ${JSON.stringify(state)} of ${short(entry.text, 160)}`)
      } catch (e) {
        fail(name, said(e))
      }
    }
  }
})

// --- G. what this run sent ---------------------------------------------------------
console.log('--- G. what this run sent ---')
{
  const own = LOG.filter((e) => e.byWallet)
  const quotes = own.filter((e) => e.path.startsWith('/thorchain/quote/swap?'))
  if (own.length === 0) skip("G1 the wallet's own requests are plain GETs", 'the wallet made none in this run')
  else {
    check(
      `G1 the wallet's own ${own.length} requests were plain GETs with no header of their own, never answered from a cache, and its ${quotes.length} quotes for the form carried no address`,
      own.every((e) => e.bare) && quotes.every((e) => !/destination=/.test(e.path)),
      own.filter((e) => !e.bare).map(tell).join(', '),
    )
  }
  const perServer = XSWAP_SERVERS.map((s) => `${LOG.filter((e) => e.server === s).length} to ${s.name}`).join(', ')
  check(
    `G2 nothing was asked of any other host, nothing was posted, and the run stayed within its ${MAX_REQUESTS} requests (${LOG.length}: ${perServer})`,
    turnedAway.length === 0 && LOG.length <= MAX_REQUESTS,
    turnedAway.join(' | '),
  )
}

console.log(failures === 0 ? `\nAll checks passed.${skipped > 0 ? ` (${skipped} skipped: see SKIP above)` : ''}` : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
