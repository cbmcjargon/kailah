// TRON engine for Kailah Wallet: TRX + USDT-TRC20 on mainnet, Nile practice.
//
// Fourth self-contained engine. TRON is an account-model chain on secp256k1
// (same curve as Bitcoin/Ethereum): BIP44 path m/44'/195'/0'/0/0 (TronLink/
// Ledger standard), address = base58check(0x41 || keccak256(pubkey)[12..]).
//
// Live-verified groundwork (2026-08-01, from the wallet origin, CORS *):
//   mainnet  https://api.trongrid.io   (getaccount, /v1 history, createtransaction)
//   practice https://nile.trongrid.io  (same surface; TetherToken at TXYZopYR…)
//
// SECURITY CORE — the node builds unsigned transactions (createtransaction /
// triggersmartcontract), and this wallet NEVER signs those bytes blind:
// a hand-rolled protobuf reader decodes raw_data_hex and the wallet refuses
// to sign unless the decoded contract says EXACTLY what the user asked
// (type, owner, recipient, amount — and for USDT, the contract address and
// the calldata WE built ourselves, byte for byte). The transaction id is
// sha256(raw bytes), recomputed locally, signed with our own key.
//
// Fee honesty: TRX transfers ride free daily bandwidth (~2/day) or burn
// ~0.27 TRX; paying a brand-new address burns ~1.1 TRX extra to create it;
// USDT transfers burn energy (commonly 5–30 TRX) unless energy is staked —
// the send flow estimates this live and shows it before confirmation.

import { deriveNodeWiped } from './keys'
import { createBase58check } from '@scure/base'
import { keccak_256 } from '@noble/hashes/sha3'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import { secp256k1 } from '@noble/curves/secp256k1'
import { formatEvmAmount } from './units'
import type { NetMode } from './types'
import { recordSentTo } from './sentlog'
import { storeSession, storeWallet } from './securestore'
import {
  agoText,
  dismissLanded,
  dropPending,
  EarlierSendLanded,
  markPendingFailed,
  markPendingSent,
  pendingTron,
  recordPending,
  tronInFlightBlock,
  tronMayLand,
  type PendingTron,
} from './pending'

const b58check = createBase58check(sha256)

export type TronChainId = 'tron' | 'tron-nile'

export interface TronChainConfig {
  id: TronChainId
  name: string
  networkName: string
  feeNote: string
  mainnet: boolean
  api: string
  explorerTx: (id: string) => string
  explorerAddr: (addr: string) => string
  decimals: 6
  priceSymbol: string
  color: string
  usdt: { contract: string; decimals: number; symbol: string; priceSymbol: string }
}

export const TRON_CHAINS: Record<TronChainId, TronChainConfig> = {
  tron: {
    id: 'tron',
    name: 'TRON',
    networkName: 'TRON',
    feeNote:
      'TRX sends ride free daily bandwidth (about two a day) or burn ~0.27 TRX. USDT sends burn energy — the exact cost shows before you confirm.',
    mainnet: true,
    api: 'https://api.trongrid.io',
    explorerTx: (t) => `https://tronscan.org/#/transaction/${t}`,
    explorerAddr: (a) => `https://tronscan.org/#/address/${a}`,
    decimals: 6,
    priceSymbol: 'TRX',
    color: '#ff0013',
    usdt: {
      contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      decimals: 6,
      symbol: 'USDT',
      priceSymbol: 'USDT',
    },
  },
  'tron-nile': {
    id: 'tron-nile',
    name: 'TRON (practice)',
    networkName: 'TRON Nile testnet',
    feeNote: 'Practice network — fees are paid in worthless test TRX.',
    mainnet: false,
    api: 'https://nile.trongrid.io',
    explorerTx: (t) => `https://nile.tronscan.org/#/transaction/${t}`,
    explorerAddr: (a) => `https://nile.tronscan.org/#/address/${a}`,
    decimals: 6,
    priceSymbol: 'TRX',
    color: '#ff0013',
    usdt: {
      // TetherToken on Nile — live-verified via wallet/getcontract
      contract: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
      decimals: 6,
      symbol: 'USDT',
      priceSymbol: 'USDT',
    },
  },
}

export function tronChainsForMode(mode: NetMode): TronChainConfig[] {
  const all = Object.values(TRON_CHAINS)
  return mode === 'practice' ? all.filter((c) => !c.mainnet) : all.filter((c) => c.mainnet)
}

// ---------------------------------------------------------------------------
// Keys + addresses.

export const TRON_DERIVATION_PATH = "m/44'/195'/0'/0/0"
/**
 * Practice mode (Nile) signs with a different key, at BIP44's testnet coin
 * type: the node builds the raw transaction and nothing the wallet can check
 * binds it to Nile (its ref_block is the node's word), so a hostile Nile node
 * could otherwise get a mainnet-valid signature from the real key (audit
 * 2026-10-26, H3). No mainnet wallet derives TRON at coin type 1.
 */
export const TRON_PRACTICE_PATH = "m/44'/1'/0'/0/0"

export interface TronKey {
  address: string
  privateKey: Uint8Array
  zero: () => void
}

export function tronAddressFromPublicKey(uncompressedPub: Uint8Array): string {
  // keccak over the 64-byte point (skip the 0x04 prefix), take the low 20.
  const hash = keccak_256(uncompressedPub.slice(1))
  const payload = new Uint8Array(21)
  payload[0] = 0x41
  payload.set(hash.slice(12), 1)
  return b58check.encode(payload)
}

export function deriveTronKey(mnemonic: string, practice = false): TronKey {
  // step-wise derivation: seed, root and intermediates wiped as it goes
  const node = deriveNodeWiped(mnemonic, practice ? TRON_PRACTICE_PATH : TRON_DERIVATION_PATH)
  if (!node.privateKey) throw new Error('TRON key derivation failed')
  const privateKey = new Uint8Array(node.privateKey)
  node.wipePrivateData() // we keep only our copy
  const pub = secp256k1.getPublicKey(privateKey, false)
  const address = tronAddressFromPublicKey(pub)
  return {
    address,
    privateKey,
    zero: () => privateKey.fill(0),
  }
}

export function isValidTronAddress(addr: string): boolean {
  try {
    const decoded = b58check.decode(addr)
    return decoded.length === 21 && decoded[0] === 0x41
  } catch {
    return false
  }
}

/** T… base58check → 21-byte hex (41…), the node's non-visible form. */
export function tronAddressToHex(addr: string): string {
  return bytesToHex(b58check.decode(addr))
}

// ---------------------------------------------------------------------------
// HTTP helper.

/**
 * What TronGrid lets a caller without a key do (read and measured 2026-12-25):
 * 300 credits in each second of its clock, then five seconds of refusing
 * everything. A node call costs 80, so a second has room for three. A list (an
 * account's TRX and USDT transfers, 160 and 200; the representatives, 150) is
 * too much beside two of them and gets a second to itself. When the service
 * counts a request isn't known here, only that it is between its going out and
 * its answer: so each one keeps its room until `countMs` after its answer, or
 * after it failed, and for five times that at most while neither has come (a
 * lookup left hanging would hold up the others until its deadline). Requests
 * start `gapMs` apart besides.
 *
 * In 2.9.3 and before, a list went out 350 ms after a node call, and the card
 * lost its activity on most refreshes (3 of 8 came whole, and 6 of 8 Stake
 * screens; as four requests at once had, bug audit 2026-10-27, BM22). Tests
 * set both to 0.
 */
export const tronTuning = { gapMs: 350, countMs: 1_000 }
/** A second's room, in node calls. A list takes up all of it. */
const TRON_SECOND = 3
/**
 * A pause the service names is sat out a second longer: it counts down in
 * whole seconds, so up to one is missing from what it says (a request refused
 * 0.6 s after the first was told 4 s, not 5).
 */
const TRON_PAUSE_MARGIN_MS = 1_000
/**
 * The pause TronGrid gives, and the longest that is sat out: after a longer
 * one a form says at once that the service is busy. A payment waits a pause out
 * with its minute running, and one confirmed as its review runs out
 * (TRON_REVIEW_FRESH_MS) must still reach the node in time.
 */
const TRON_PAUSE_MAX_MS = 5_000

/** One request, from its place in the line to its answer. */
interface TronTurn {
  /** how much of a second it takes up (TRON_SECOND) */
  room: number
  /** anything but a broadcast: may be asked once more, and gives up at a second pause */
  lookup: boolean
  /** has sat out a pause already, its own or one another request was refused with */
  satOut: boolean
  /** how many pauses the service had named when it went out */
  pauses: number
  /** true: its turn has come; false: the service goes on refusing */
  settle: (go: boolean) => void
}

/** Everything the wallet asks of one host waits in one line (tronstake.ts's requests too). */
interface TronLine {
  waiting: TronTurn[]
  /**
   * What the line waits for, each on a timer of its own: the gap after the
   * last request, a pause the service named, and the requests it may still
   * count. No date is kept, so the device's clock put back (or forward) makes
   * no wait longer, and ends none.
   */
  waits: Map<'gap' | 'pause' | TronTurn, ReturnType<typeof setTimeout>>
  /** how many pauses the service has named */
  pauses: number
}
const tronLines = new Map<string, TronLine>()

function tronLine(host: string): TronLine {
  const line = tronLines.get(host) ?? { waiting: [], waits: new Map(), pauses: 0 }
  tronLines.set(host, line)
  return line
}

/** Starts one of a line's waits, or starts it over; the line moves on when it ends. */
function tronWait(line: TronLine, what: 'gap' | 'pause' | TronTurn, ms: number): void {
  clearTimeout(line.waits.get(what))
  line.waits.delete(what)
  if (ms <= 0) return
  const over = () => {
    line.waits.delete(what)
    // once no request counts any more, the gap after the last one is over too,
    // whatever its timer says: a browser runs a hidden tab's timers late, one
    // that another timer started by up to a minute, and every request there
    // waited one out (review 2026-12-25)
    if (![...line.waits.keys()].some((w) => typeof w === 'object')) tronWait(line, 'gap', 0)
    tronNext(line)
  }
  line.waits.set(what, setTimeout(over, ms))
}

/** Lets the next request out, if one may go now. */
function tronNext(line: TronLine): void {
  while (!line.waits.has('gap') && !line.waits.has('pause')) {
    // a broadcast goes first: its transaction expires a minute after it was
    // built. Then a node call, ahead of a list: forms wait on it, and the list
    // would hold it up for a second
    const turn =
      line.waiting.find((t) => !t.lookup) ?? line.waiting.find((t) => t.room < TRON_SECOND) ?? line.waiting[0]
    let room = TRON_SECOND
    for (const w of line.waits.keys()) if (typeof w === 'object') room -= w.room
    if (turn === undefined || turn.room > room) return
    line.waiting = line.waiting.filter((t) => t !== turn)
    turn.pauses = line.pauses
    tronWait(line, 'gap', tronTuning.gapMs)
    tronWait(line, turn, 5 * tronTuning.countMs) // until its answer is in (tronCall)
    turn.settle(true)
  }
}

/** Waits for a request's turn; false for a lookup once the service goes on refusing after a pause (tronPause). */
function tronTurn(line: TronLine, turn: TronTurn): Promise<boolean> {
  return new Promise((settle) => {
    turn.settle = settle
    if (line.waits.has('pause')) turn.satOut = true
    line.waiting.push(turn)
    tronNext(line)
  })
}

/** How long to sit out the pause a refusal names ("…the query server is suspended for 5 s"); 0 for none, or one too long. */
function namedPause(refusal: string): number {
  const ms = Number(/suspended for (\d+) ?s\b/i.exec(refusal)?.[1] ?? Infinity) * 1_000
  return ms <= TRON_PAUSE_MAX_MS ? ms + TRON_PAUSE_MARGIN_MS : 0
}

/**
 * The service refused a request and named how long it refuses everything:
 * nothing goes out until that is over, a broadcast included. A lookup sits
 * out one pause and no more. When a second one is named, those still waiting
 * give up with the one refused: asked in turn, a pause each, a send form's
 * five would take half a minute to say that the service is busy. The refusal
 * of a request that was out already when a pause was named is that same pause,
 * which it neither lengthens nor cuts short.
 */
function tronPause(line: TronLine, refused: TronTurn, ms: number): void {
  if (refused.pauses !== line.pauses) return
  line.pauses += 1
  tronWait(line, 'pause', ms)
  const over = line.waiting.filter((t) => t.lookup && t.satOut)
  line.waiting = line.waiting.filter((t) => !over.includes(t))
  for (const t of line.waiting) t.satOut = true
  for (const t of over) t.settle(false)
}

/**
 * One request to the chain's node API, paced with every other TRON request
 * (tronTuning); tronstake.ts sends through it too. A lookup the service
 * refuses with a pause it names is asked once more after it, here alone: a
 * second layer would multiply requests. A broadcast goes out once, whatever
 * the answer (postTronBroadcast says what each one means).
 *
 * A lookup still waiting here when the wallet is locked or erased is never
 * asked: it would name the address of a wallet nobody has open. A payment
 * goes out all the same. Its user confirmed it, and one that silently didn't
 * go would leave its coins behind in a wallet erased the moment after
 * (review 2026-12-25).
 */
export async function tronCall<T>(chain: TronChainConfig, path: string, body?: unknown): Promise<T> {
  const line = tronLine(chain.api)
  const turn: TronTurn = {
    room: path.startsWith('/v1/') || path === '/wallet/listwitnesses' ? TRON_SECOND : 1,
    lookup: !path.startsWith('/wallet/broadcast'),
    satOut: false,
    pauses: 0,
    settle: () => {},
  }
  // TronGrid's keyless limit answers 429 and suspends the caller for a few
  // seconds; say so in plain words (bug audit 2026-10-27, BM22)
  const busy = () =>
    Object.assign(
      new Error(`The ${chain.networkName} data service is busy (too many requests just now). Your coins are safe; try again in a few seconds.`),
      { rateLimited: true },
    )
  const session = storeSession()
  let res: Response
  for (;;) {
    if (!(await tronTurn(line, turn))) throw busy()
    if (turn.lookup && storeSession() !== session) {
      // its turn goes to the next one
      tronWait(line, turn, 0)
      tronWait(line, 'gap', 0)
      tronNext(line)
      throw new Error('The wallet was locked before this was looked up.')
    }
    try {
      res = await fetch(chain.api + path, {
        method: body !== undefined ? 'POST' : 'GET',
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // The browser keeps no copy: the path or body names the wallet's
        // address, and its own cache, on disk in the clear, outlasts a lock
        // and an erase (audit 2026-12-16, r2storage-1).
        cache: 'no-store',
        signal:
          typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
            ? AbortSignal.timeout(15_000)
            : undefined,
      })
    } catch {
      throw Object.assign(
        new Error(`Couldn't reach the ${chain.networkName} network right now. Your coins are safe; try again in a few minutes.`),
        { unreachable: true },
      )
    } finally {
      tronWait(line, turn, tronTuning.countMs)
    }
    if (res.status !== 429) break
    const pause = namedPause(await res.text().catch(() => ''))
    if (pause > 0) tronPause(line, turn, pause)
    if (pause === 0 || !turn.lookup || turn.satOut) throw busy()
    turn.satOut = true
  }
  let json: (T & { Error?: unknown; error?: unknown }) | null
  try {
    json = (await res.json()) as (T & { Error?: unknown; error?: unknown }) | null
  } catch {
    throw new Error(`${chain.name} API error (HTTP ${res.status})`)
  }
  // every answer of the node's is an object; "null" or "ok" is somebody else's
  const err = typeof json === 'object' && json !== null ? (json.Error ?? json.error) : undefined
  if (!res.ok || err || typeof json !== 'object' || json === null) {
    // the service's text, kept short: a form can show it (review 2026-12-24)
    throw new Error(typeof err === 'string' && err !== '' ? err.slice(0, 200) : `${chain.name} API error (HTTP ${res.status})`)
  }
  return json
}

/**
 * A lookup the service refused for too many requests, after its one retry
 * (tronCall). It says nothing of what was asked, and a request a few seconds
 * later gets through: where other failures are read as "not to be had", this
 * one has to stop what it was asked for.
 */
const refusedAsBusy = (e: unknown): boolean => (e as { rateLimited?: unknown } | null)?.rateLimited === true

/**
 * What TRON's card says when a refresh couldn't read its balance: always the
 * wallet's own words. The card showed the data service's error text as it
 * came, whatever it said and however long, and TRON has one service (review
 * 2026-12-24).
 */
export function tronBalanceErrorText(e: unknown, chain: TronChainConfig): string {
  const own = e as { unreachable?: unknown } | null
  return e instanceof Error && (own?.unreachable === true || refusedAsBusy(e))
    ? e.message
    : `Couldn't read your balance on ${chain.networkName} right now. Your coins are safe; try again in a moment.`
}

// ---------------------------------------------------------------------------
// Balances.

/**
 * What getaccount says of an account's stake (visible: true). The
 * acquired_* fields are left out on purpose: they are TRX other accounts
 * staked and delegated TO this one, theirs and not this account's.
 */
export interface TronAccountStakeJson {
  /** Stake 2.0, this account's own; a missing type is BANDWIDTH */
  frozenV2?: { type?: string; amount?: number }[]
  unfrozenV2?: { unfreeze_amount?: number; unfreeze_expire_time?: number }[]
  /** Stake 1.0, still on accounts that staked before 2023 (bandwidth) */
  frozen?: { frozen_balance?: number }[]
  /** Stake 1.0 for voting power alone (the network's newer resource model) */
  tron_power?: { frozen_balance?: number }
  /** this account's TRX, staked and delegated to another account: Stake 1.0, Stake 2.0 */
  delegated_frozen_balance_for_bandwidth?: number
  delegated_frozenV2_balance_for_bandwidth?: number
  /** java-tron's snapshot of the account's voting power (getAllTronPower); 0 or missing: none */
  old_tron_power?: number
  account_resource?: {
    frozen_balance_for_energy?: { frozen_balance?: number }
    delegated_frozen_balance_for_energy?: number
    delegated_frozenV2_balance_for_energy?: number
  }
}

interface GetAccountResult extends TronAccountStakeJson {
  balance?: number
  address?: string
  /** "Contract" for a smart contract's account */
  type?: string
}

/**
 * All of an account's own staked TRX, in sun, from one getaccount answer,
 * the way java-tron counts it (AccountCapsule getTronPower and
 * getAllTronPower). The card and the stake screen read it alike: the card
 * once counted only Stake 2.0 the account kept for itself and Stake 1.0,
 * so TRX it had delegated to another account was missing from the card and
 * the portfolio, and the stake screen took voting power from its own Stake
 * 2.0 alone (audit 2026-12-16, r2money2-2).
 */
export interface TronOwnStake {
  /** Stake 2.0 the account keeps for itself: what UnfreezeBalanceV2 can unstake */
  bandwidth: bigint
  energy: bigint
  /** Stake 2.0 for voting power alone (and any kind this version doesn't know) */
  power: bigint
  /** Stake 2.0 delegated to other accounts, still this account's TRX */
  delegated: bigint
  /** every kind of Stake 1.0: kept, delegated, and for voting power alone */
  legacy: bigint
  /** Stake 2.0 unstaking, waiting out the 14 days */
  unstaking: bigint
  /** the voting power the chain grants, in sun (getAllTronPower) */
  votingPower: bigint
}

const sunOf = (v: unknown): bigint =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? BigInt(Math.trunc(v)) : 0n

export function tronOwnStake(r: TronAccountStakeJson): TronOwnStake {
  const res = r.account_resource
  let bandwidth = 0n
  let energy = 0n
  let powerOnly = 0n
  let otherKind = 0n
  for (const f of r.frozenV2 ?? []) {
    if (f.type === undefined || f.type === 'BANDWIDTH') bandwidth += sunOf(f.amount)
    else if (f.type === 'ENERGY') energy += sunOf(f.amount)
    else if (f.type === 'TRON_POWER') powerOnly += sunOf(f.amount)
    else otherKind += sunOf(f.amount) // still the account's TRX; java-tron counts it as power
  }
  const delegated = sunOf(r.delegated_frozenV2_balance_for_bandwidth) + sunOf(res?.delegated_frozenV2_balance_for_energy)
  let legacyKept = sunOf(res?.frozen_balance_for_energy?.frozen_balance)
  for (const f of r.frozen ?? []) legacyKept += sunOf(f.frozen_balance)
  const legacyDelegated = sunOf(r.delegated_frozen_balance_for_bandwidth) + sunOf(res?.delegated_frozen_balance_for_energy)
  const legacyPower = sunOf(r.tron_power?.frozen_balance)
  let unstaking = 0n
  for (const u of r.unfrozenV2 ?? []) unstaking += sunOf(u.unfreeze_amount)
  // getTronPower: Stake 1.0 kept and delegated, Stake 2.0 kept (but for
  // voting power alone) and delegated; getAllTronPower adds what was
  // staked for voting power alone, to the snapshot when there is one
  // (-1: a snapshot of nothing)
  const tronPower = legacyKept + legacyDelegated + bandwidth + energy + otherKind + delegated
  const old = typeof r.old_tron_power === 'number' && Number.isSafeInteger(r.old_tron_power) ? r.old_tron_power : 0
  const base = old === -1 ? 0n : old > 0 ? BigInt(old) : tronPower
  return {
    bandwidth,
    energy,
    power: powerOnly + otherKind,
    delegated,
    legacy: legacyKept + legacyDelegated + legacyPower,
    unstaking,
    votingPower: base + legacyPower + powerOnly,
  }
}

/** One getaccount read for the card: liquid TRX, TRX staked or unstaking, and whether the account exists. */
export interface TronAccountView {
  balance: bigint
  /**
   * Staked (Stake 2.0 and legacy Stake 1.0, kept or delegated to another
   * account) plus unstaking TRX: still the holder's, not spendable. The
   * balance alone left it out of the card, the portfolio and the
   * networks-shown check (bug audit 2026-10-27, BM8/BM9).
   */
  staked: bigint
  /** the account exists on chain: only an incoming transaction activates one, so it has history */
  activated: boolean
}

/**
 * One account as the node has it: an answer that names it, or the empty
 * object java-tron gives for one never used, a genuine zero. Any other says
 * nothing of the account and throws, as tronTxById's do: read as 0 TRX,
 * {"message":"Service degraded"} emptied the card and the total, hid TRON on
 * a wallet being restored, and the next good answer read as "Received"
 * (review 2026-12-24). The stake screen and a send's checks read theirs here
 * too.
 */
export async function tronAccountJson<T extends { address?: unknown }>(chain: TronChainConfig, address: string): Promise<T> {
  const r = await tronCall<T>(chain, '/wallet/getaccount', { address, visible: true })
  const named = typeof r.address === 'string' ? r.address : ''
  if (named !== '' && (named === address || hexAddrToBase58(named) === address)) return r
  if (!Array.isArray(r) && Object.keys(r).length === 0) return r
  throw new Error(`Couldn't read an account on ${chain.networkName} right now. Your coins are safe; try again in a moment.`)
}

export async function getTronAccount(chain: TronChainConfig, address: string): Promise<TronAccountView> {
  const r = await tronAccountJson<GetAccountResult>(chain, address)
  const s = tronOwnStake(r)
  const staked = s.bandwidth + s.energy + s.power + s.delegated + s.legacy + s.unstaking
  return { balance: BigInt(r.balance ?? 0), staked, activated: typeof r.address === 'string' && r.address !== '' }
}

export async function getTronBalance(chain: TronChainConfig, address: string): Promise<bigint> {
  return BigInt((await tronAccountJson<GetAccountResult>(chain, address)).balance ?? 0)
}

interface ConstantResult {
  constant_result?: unknown
  energy_used?: number
  result?: { result?: boolean; message?: string }
  transaction?: { ret?: { ret?: string }[] }
}

/**
 * USDT held by an address, read from the token contract itself. TronGrid's
 * /v1/accounts answers `data: []` for an address that holds USDT but was
 * never activated (TRC-20 transfers don't activate an account) — the usual
 * first deposit from an exchange — and the wallet showed 0 (bug audit
 * 2026-10-27, BH4). A constant call works for inactive owners.
 */
export async function getTronUsdtBalance(
  chain: TronChainConfig,
  address: string,
): Promise<bigint> {
  const r = await tronCall<ConstantResult>(chain, '/wallet/triggerconstantcontract', {
    owner_address: address,
    contract_address: chain.usdt.contract,
    function_selector: 'balanceOf(address)',
    parameter: tronAddressToHex(address).slice(2).padStart(64, '0'),
    visible: true,
  })
  const hex = Array.isArray(r.constant_result) ? r.constant_result[0] : undefined
  if (r.result?.result === false || typeof hex !== 'string' || !/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error(`Couldn't read the ${chain.usdt.symbol} balance on ${chain.networkName} right now.`)
  }
  return BigInt('0x' + hex)
}

/** What the chain charges (sun): per unit of energy, per byte of bandwidth; plus the account-creation fees. */
interface TronPrices {
  energySun: bigint
  bandwidthSun: bigint
  createAccountSun: bigint
}
const PRICE_TTL_MS = 10 * 60_000
const priceCache = new Map<string, { at: number; p: TronPrices }>()

/** Forget the cached chain prices (tests; a parameter change shows up within 10 minutes anyway). */
export function clearTronPriceCache(): void {
  priceCache.clear()
}

/** Live chain parameters (cached 10 min); the old code assumed 420 sun per energy unit, the chain charges 100. */
async function tronPrices(chain: TronChainConfig): Promise<TronPrices> {
  const hit = priceCache.get(chain.id)
  if (hit !== undefined && Date.now() - hit.at < PRICE_TTL_MS) return hit.p
  const r = await tronCall<{ chainParameter?: { key?: string; value?: number }[] }>(chain, '/wallet/getchainparameters')
  const param = (k: string): bigint | null => {
    const v = r.chainParameter?.find((x) => x.key === k)?.value
    return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? BigInt(v) : null
  }
  const energySun = param('getEnergyFee')
  const bandwidthSun = param('getTransactionFee')
  if (energySun === null || bandwidthSun === null || energySun === 0n) {
    throw new Error(`Couldn't read the ${chain.networkName} network's fees right now.`)
  }
  const createAccountSun =
    (param('getCreateNewAccountFeeInSystemContract') ?? 1_000_000n) + (param('getCreateAccountFee') ?? 100_000n)
  const p = { energySun, bandwidthSun, createAccountSun }
  priceCache.set(chain.id, { at: Date.now(), p })
  return p
}

/**
 * The account's spare bandwidth and energy right now. A transaction takes
 * its bandwidth from ONE pool, staked first, else the daily free allowance,
 * else it burns TRX for all of it: the pools are never combined, so the
 * larger one is what a send can count on (adding them read 200 + 200 spare
 * as covering a 270-byte send; review 2026-10-28).
 */
async function tronFreeResources(chain: TronChainConfig, address: string): Promise<{ bandwidth: bigint; energy: bigint }> {
  const r = await tronCall<{
    freeNetLimit?: number
    freeNetUsed?: number
    NetLimit?: number
    NetUsed?: number
    EnergyLimit?: number
    EnergyUsed?: number
  }>(chain, '/wallet/getaccountresource', { address, visible: true })
  const n = (v: number | undefined) => BigInt(typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0)
  const spare = (limit: number | undefined, used: number | undefined) => {
    const d = n(limit) - n(used)
    return d > 0n ? d : 0n
  }
  return {
    bandwidth: (() => {
      const free = spare(r.freeNetLimit, r.freeNetUsed)
      const staked = spare(r.NetLimit, r.NetUsed)
      return free > staked ? free : staked
    })(),
    energy: spare(r.EnergyLimit, r.EnergyUsed),
  }
}

// ---------------------------------------------------------------------------
// Minimal protobuf reader — just enough to decode protocol.Transaction.raw and
// refuse to sign anything that doesn't match the user's intent. Unknown
// fields are skipped structurally; unknown WIRE TYPES abort (fail closed).

interface PbField {
  num: number
  wire: number
  varint?: bigint
  bytes?: Uint8Array
}

function readVarint(buf: Uint8Array, pos: number): { value: bigint; next: number } {
  let value = 0n
  let shift = 0n
  let p = pos
  for (;;) {
    if (p >= buf.length) throw new Error('truncated varint')
    const b = buf[p]!
    value |= BigInt(b & 0x7f) << shift
    p += 1
    if ((b & 0x80) === 0) break
    shift += 7n
    if (shift > 70n) throw new Error('varint too long')
  }
  return { value, next: p }
}

function readFields(buf: Uint8Array): PbField[] {
  const out: PbField[] = []
  let p = 0
  while (p < buf.length) {
    const tag = readVarint(buf, p)
    const num = Number(tag.value >> 3n)
    const wire = Number(tag.value & 7n)
    p = tag.next
    if (wire === 0) {
      const v = readVarint(buf, p)
      out.push({ num, wire, varint: v.value })
      p = v.next
    } else if (wire === 2) {
      const len = readVarint(buf, p)
      const start = len.next
      const end = start + Number(len.value)
      if (end > buf.length) throw new Error('truncated length-delimited field')
      out.push({ num, wire, bytes: buf.slice(start, end) })
      p = end
    } else if (wire === 5) {
      out.push({ num, wire })
      p += 4
    } else if (wire === 1) {
      out.push({ num, wire })
      p += 8
    } else {
      throw new Error(`unsupported protobuf wire type ${wire}`)
    }
  }
  return out
}

const CONTRACT_TYPE_TRANSFER = 1n
const CONTRACT_TYPE_TRIGGER = 31n
// Stake 2.0 family (protocol.Transaction.Contract.ContractType values)
const CONTRACT_TYPE_VOTE = 4n
const CONTRACT_TYPE_WITHDRAW_REWARD = 13n
const CONTRACT_TYPE_FREEZE_V2 = 54n
const CONTRACT_TYPE_UNFREEZE_V2 = 55n
const CONTRACT_TYPE_WITHDRAW_UNFREEZE = 56n

export type TronContractType =
  | 'TransferContract'
  | 'TriggerSmartContract'
  | 'VoteWitnessContract'
  | 'WithdrawBalanceContract'
  | 'FreezeBalanceV2Contract'
  | 'UnfreezeBalanceV2Contract'
  | 'WithdrawExpireUnfreezeContract'
  | 'other'

export interface DecodedTronTx {
  expiration: bigint
  /** when the node built it (unix ms, the node's clock): expiration − timestamp is the transaction's window */
  timestamp: bigint
  feeLimit: bigint
  contracts: {
    type: TronContractType
    /** T… addresses */
    owner: string | null
    to: string | null
    amount: bigint
    contractAddress: string | null
    dataHex: string | null
    /** TriggerSmartContract: TRX attached to the call — must be 0 for USDT */
    callValue: bigint
    /** TriggerSmartContract: TRC-10 amount/id attached — must be 0 for USDT */
    callTokenValue: bigint
    tokenId: bigint
    /** freeze/unfreeze: which resource the stake buys */
    resource: 'BANDWIDTH' | 'ENERGY' | null
    /** vote: SR address + vote count pairs */
    votes: { address: string; count: bigint }[] | null
  }[]
}

function addrFromBytes(b: Uint8Array | undefined): string | null {
  if (!b || b.length !== 21 || b[0] !== 0x41) return null
  return b58check.encode(b)
}

const UNEXPECTED =
  'The transaction bytes the node returned contain unexpected or duplicate fields — refusing to sign them. Nothing was sent.'

/**
 * Deny-by-default field reader: every present field must be in `spec` with
 * the expected wire type, and may appear at most once. Protobuf lets a
 * hostile node ADD fields an allow-by-omission decoder never sees (they still
 * get signed and executed), or REPEAT one — TRON's Java stack resolves
 * duplicate scalars last-wins, so a first-wins read here would verify a
 * different value than the chain executes. Both games end in this throw.
 */
function fieldsOnce(fields: PbField[], spec: Record<number, number>): Map<number, PbField> {
  const out = new Map<number, PbField>()
  for (const f of fields) {
    if (spec[f.num] !== f.wire || out.has(f.num)) throw new Error(UNEXPECTED)
    out.set(f.num, f)
  }
  return out
}

const TYPE_BY_ENUM = new Map<bigint, TronContractType>([
  [CONTRACT_TYPE_TRANSFER, 'TransferContract'],
  [CONTRACT_TYPE_TRIGGER, 'TriggerSmartContract'],
  [CONTRACT_TYPE_VOTE, 'VoteWitnessContract'],
  [CONTRACT_TYPE_WITHDRAW_REWARD, 'WithdrawBalanceContract'],
  [CONTRACT_TYPE_FREEZE_V2, 'FreezeBalanceV2Contract'],
  [CONTRACT_TYPE_UNFREEZE_V2, 'UnfreezeBalanceV2Contract'],
  [CONTRACT_TYPE_WITHDRAW_UNFREEZE, 'WithdrawExpireUnfreezeContract'],
])

/** Allowed inner fields per contract type (field number → wire type). */
const INNER_SPEC: Record<string, Record<number, number>> = {
  TransferContract: { 1: 2, 2: 2, 3: 0 }, // owner, to, amount
  TriggerSmartContract: { 1: 2, 2: 2, 3: 0, 4: 2, 5: 0, 6: 0 }, // owner, contract, call_value, data, call_token_value, token_id
  WithdrawBalanceContract: { 1: 2 }, // owner
  FreezeBalanceV2Contract: { 1: 2, 2: 0, 3: 0 }, // owner, frozen_balance, resource
  UnfreezeBalanceV2Contract: { 1: 2, 2: 0, 3: 0 }, // owner, unfreeze_balance, resource
  WithdrawExpireUnfreezeContract: { 1: 2 }, // owner
}

function decodeContract(bytes: Uint8Array): DecodedTronTx['contracts'][number] {
  // Transaction.Contract: 1 type, 2 parameter (Any). provider(3),
  // ContractName(4) and Permission_id(5) never appear on wallet-requested
  // transactions — Permission_id especially would switch which account
  // authority the signature exercises — so their presence is refusal.
  const c = fieldsOnce(readFields(bytes), { 1: 0, 2: 2 })
  const typeField = c.get(1)
  const paramField = c.get(2)
  if (typeField?.varint === undefined || !paramField?.bytes) throw new Error(UNEXPECTED)
  const type = TYPE_BY_ENUM.get(typeField.varint) ?? 'other'

  const empty = {
    owner: null,
    to: null,
    amount: 0n,
    contractAddress: null,
    dataHex: null,
    callValue: 0n,
    callTokenValue: 0n,
    tokenId: 0n,
    resource: null,
    votes: null,
  }
  // Unknown contract type: nothing to model — every verify path rejects it.
  if (type === 'other') return { type, ...empty }

  // google.protobuf.Any: 1 type_url, 2 value. The url must agree with the
  // type enum, or the node is labelling one contract while encoding another.
  const any = fieldsOnce(readFields(paramField.bytes), { 1: 2, 2: 2 })
  const typeUrl = new TextDecoder().decode(any.get(1)?.bytes ?? new Uint8Array())
  const valueBytes = any.get(2)?.bytes
  if (!valueBytes || !typeUrl.endsWith(`/protocol.${type}`)) throw new Error(UNEXPECTED)

  if (type === 'VoteWitnessContract') {
    // owner(1) at most once; votes(2) legitimately repeated
    let owner: string | null = null
    let ownerSeen = false
    const votes: { address: string; count: bigint }[] = []
    for (const f of readFields(valueBytes)) {
      if (f.num === 1 && f.wire === 2 && !ownerSeen) {
        ownerSeen = true
        owner = addrFromBytes(f.bytes)
      } else if (f.num === 2 && f.wire === 2 && f.bytes) {
        const vf = fieldsOnce(readFields(f.bytes), { 1: 2, 2: 0 })
        const addr = addrFromBytes(vf.get(1)?.bytes)
        if (addr === null) throw new Error(UNEXPECTED)
        votes.push({ address: addr, count: vf.get(2)?.varint ?? 0n })
      } else {
        throw new Error(UNEXPECTED)
      }
    }
    return { type, ...empty, owner, votes }
  }

  const inner = fieldsOnce(readFields(valueBytes), INNER_SPEC[type]!)
  const isStakeAmount =
    type === 'TransferContract' ||
    type === 'FreezeBalanceV2Contract' ||
    type === 'UnfreezeBalanceV2Contract'
  return {
    type,
    ...empty,
    owner: addrFromBytes(inner.get(1)?.bytes),
    to: type === 'TransferContract' ? addrFromBytes(inner.get(2)?.bytes) : null,
    // TransferContract amount, FreezeV2 frozen_balance and UnfreezeV2
    // unfreeze_balance all live in fields 2/3 with the same varint shape
    amount: isStakeAmount ? (inner.get(type === 'TransferContract' ? 3 : 2)?.varint ?? 0n) : 0n,
    contractAddress: type === 'TriggerSmartContract' ? addrFromBytes(inner.get(2)?.bytes) : null,
    dataHex:
      type === 'TriggerSmartContract' ? bytesToHex(inner.get(4)?.bytes ?? new Uint8Array()) : null,
    callValue: type === 'TriggerSmartContract' ? (inner.get(3)?.varint ?? 0n) : 0n,
    callTokenValue: type === 'TriggerSmartContract' ? (inner.get(5)?.varint ?? 0n) : 0n,
    tokenId: type === 'TriggerSmartContract' ? (inner.get(6)?.varint ?? 0n) : 0n,
    resource:
      type === 'FreezeBalanceV2Contract' || type === 'UnfreezeBalanceV2Contract'
        ? decodeResource(inner.get(3)?.varint ?? 0n)
        : null,
  }
}

/** protocol.ResourceCode: 0 BANDWIDTH, 1 ENERGY; anything else is not something this wallet asked for. */
function decodeResource(v: bigint): 'BANDWIDTH' | 'ENERGY' {
  if (v === 0n) return 'BANDWIDTH'
  if (v === 1n) return 'ENERGY'
  throw new Error(UNEXPECTED)
}

/** Decode protocol.Transaction.raw (the exact bytes that get signed). */
export function decodeTronRawTx(rawHex: string): DecodedTronTx {
  const fields = readFields(hexToBytes(rawHex))
  const out: DecodedTronTx = { expiration: 0n, timestamp: 0n, feeLimit: 0n, contracts: [] }
  // protocol.Transaction.raw: 1 ref_block_bytes, 3 ref_block_num,
  // 4 ref_block_hash, 8 expiration, 11 contract (repeated), 14 timestamp,
  // 18 fee_limit. Anything else — data/memo(10), scripts(12), auths(9) — is
  // nothing a wallet-requested transaction carries, so it is refused rather
  // than signed unseen.
  const TOP_SPEC: Record<number, number> = { 1: 2, 3: 0, 4: 2, 8: 0, 14: 0, 18: 0 }
  const seen = new Set<number>()
  for (const f of fields) {
    if (f.num === 11) {
      if (f.wire !== 2 || !f.bytes) throw new Error(UNEXPECTED)
      out.contracts.push(decodeContract(f.bytes))
      continue
    }
    if (TOP_SPEC[f.num] !== f.wire || seen.has(f.num)) throw new Error(UNEXPECTED)
    seen.add(f.num)
    if (f.num === 8) out.expiration = f.varint ?? 0n
    if (f.num === 14) out.timestamp = f.varint ?? 0n
    if (f.num === 18) out.feeLimit = f.varint ?? 0n
  }
  return out
}

/**
 * How far ahead a transaction's expiration may sit. The node sets ~60 s;
 * the chain's own maximum is 24 h, which is how long a captured signature
 * would stay replayable. Ten minutes leaves room for clock skew and bounds
 * the in-flight ledger's hold to the same (audit 2026-10-26, M4).
 */
export const TRON_MAX_EXPIRATION_MS = 10 * 60_000

/**
 * Envelope checks shared by every signing path: fee_limit must be exactly
 * what the flow pins (0 for bandwidth-only contracts — an inflated limit is
 * budget a hostile node could burn as energy), and expiration must sit
 * within TRON_MAX_EXPIRATION_MS of now. A device clock that runs fast would
 * make a fresh transaction look expired, so the past is tolerated by the
 * same margin: the chain refuses anything truly expired anyway.
 */
export function assertTronEnvelope(decoded: DecodedTronTx, feeLimit: bigint): void {
  if (decoded.feeLimit !== feeLimit) throw new Error(UNEXPECTED)
  const now = Date.now()
  if (
    decoded.expiration <= BigInt(now - TRON_MAX_EXPIRATION_MS) ||
    decoded.expiration > BigInt(now + TRON_MAX_EXPIRATION_MS)
  ) {
    // most often this device's clock, so say so (bug audit 2026-10-27, BM3)
    throw new Error(CLOCK_OR_NODE)
  }
}

const CLOCK_OR_NODE =
  "The transaction's expiry is more than 10 minutes away from this device's clock. If the clock is wrong, set it to update automatically and try again; otherwise the network node is misbehaving. Nothing was signed."

// ---------------------------------------------------------------------------
// Sending.

export type TronAsset = 'trx' | 'usdt'

export interface PreparedTronSend {
  chain: TronChainConfig
  asset: TronAsset
  to: string
  /** sun for TRX; USDT smallest-units for USDT */
  amount: bigint
  /** estimated network burn in sun (bandwidth / energy), display-only */
  estimatedFeeSun: bigint
  /** hard cap the transaction commits to (USDT only; 0 for TRX) */
  feeLimitSun: bigint
  /** true when the recipient account does not exist yet (TRX burns ~1.1 extra) */
  createsAccount: boolean
  /** the recipient is a smart contract: what it receives is lost unless it was built to hold it */
  recipientIsContract?: boolean
  /** the exact bytes to sign (verified by our own decoder) */
  rawDataHex: string
  /** verbatim node response pieces needed to broadcast */
  rawData: unknown
  txID: string
  /** the transaction's own expiration (unix ms), from the verified bytes */
  expiration: number
  /** when the node built it (unix ms), from the verified bytes; 0 when absent */
  timestamp: number
}

/**
 * How long a reviewed TRON transaction stays confirmable: the node builds it
 * to expire a minute after it was made, so a review left open longer is
 * built again before it is signed instead of failing as expired (bug audit
 * 2026-10-27, BL32).
 */
export const TRON_REVIEW_FRESH_MS = 45_000

interface TronTxById {
  txID?: unknown
  ret?: { contractRet?: unknown }[]
}

/**
 * What the node says of one transaction: the transaction, or null when it
 * doesn't know it, which java-tron answers with an empty object. Any other
 * answer says nothing of it and throws, as a failed call does: read as "never
 * seen", {"message":"Service degraded"} could end the double-pay guard's hold
 * (review 2026-12-24).
 */
async function tronTxById(chain: TronChainConfig, txid: string): Promise<TronTxById | null> {
  const r = await tronCall<TronTxById>(chain, '/wallet/gettransactionbyid', { value: txid, visible: true })
  if (typeof r.txID === 'string' && r.txID.toLowerCase() === txid.toLowerCase()) return r
  if (!Array.isArray(r) && Object.keys(r).length === 0) return null
  throw new Error(`${chain.name} API error (an answer about no transaction)`)
}

/** True once the node knows this transaction (pool or chain). A failed call throws. */
export async function tronTxSeen(chain: TronChainConfig, txid: string): Promise<boolean> {
  return (await tronTxById(chain, txid)) !== null
}

/**
 * Where a transaction stands: known and not failed ('ok': a TRX transfer
 * carries no contract result), in a block but failed there ('failed': a
 * USDT send out of energy spent its fee and moved nothing), known with a
 * failure no block is known to have given it ('waiting'), or unknown to the
 * node. "Seen" alone read a failed USDT send as "went through" (review
 * 2026-10-28). The node shows a transaction still in its pool with the result
 * of its own trial run, and the run in its block can end otherwise, so only a
 * receipt that names the block says nothing was paid (review 2026-12-24), and
 * not one whose own result is SUCCESS: the transaction can reach its block
 * between the two lookups, the more so when the second sits out a pause of
 * the service's (tronPause; 2026-12-25). A failed lookup throws; a failed one
 * of the receipt is 'waiting'.
 */
export async function tronTxStatus(
  chain: TronChainConfig,
  txid: string,
): Promise<'ok' | 'failed' | 'waiting' | 'unseen'> {
  const r = await tronTxById(chain, txid)
  if (r === null) return 'unseen'
  const ret = r.ret?.[0]?.contractRet
  if (typeof ret !== 'string' || ret === 'SUCCESS') return 'ok'
  const receipt = await tronCall<{ id?: unknown; blockNumber?: unknown; receipt?: { result?: unknown } | null } | null>(
    chain,
    '/wallet/gettransactioninfobyid',
    { value: txid },
  ).catch(() => null)
  const inBlock =
    typeof receipt?.id === 'string' &&
    receipt.id.toLowerCase() === txid.toLowerCase() &&
    typeof receipt.blockNumber === 'number'
  if (!inBlock) return 'waiting'
  return receipt.receipt?.result === 'SUCCESS' ? 'ok' : 'failed'
}

/**
 * Whether an attempt paid nothing and never will: it failed in a block, or
 * the node shows it with a failure, has no receipt to give, and its window was
 * over (`mayLand`) before the node was asked. Judged after the answer, a
 * window that ended while the lookup sat out a pause said so of a payment that
 * had landed in it (2026-12-25). The next send's check and "Send again" go by
 * the same rule.
 */
const paidNothing = (status: Awaited<ReturnType<typeof tronTxStatus>> | null, mayLand: boolean): boolean =>
  status === 'failed' || (status === 'waiting' && !mayLand)

/** The message for an attempt that reached a block but failed there. */
const TRON_LANDED_FAILED =
  'reached the network but failed there, so nothing was paid (its network fee was spent). You can go ahead now.'

/**
 * Refuse a new TRON send or stake while a recent attempt on this chain is
 * neither seen by the node nor past its own expiration: TRON has no nonce,
 * so a rebuilt transaction would land beside the first if the first's
 * answer was merely lost (audit 2026-10-26, H2). A question about it that
 * gets no answer stops the send too, its window over or not (pending.ts
 * seenBlock): until the node answers once, and no longer than the record is
 * kept, a day.
 */
export async function assertNoTronInFlight(chain: TronChainConfig): Promise<void> {
  const block = await tronInFlightBlock(chain.id, (txid) => tronTxSeen(chain, txid))
  if (block === null) return
  let { reason } = block
  if (reason === 'landed') {
    const mayLand = tronMayLand(block.entry)
    const status = await tronTxStatus(chain, block.entry.txid).catch(() => null)
    // in a block, but failed there: nothing was paid, so say that instead
    if (paidNothing(status, mayLand)) {
      await dismissLanded(block.entry)
      throw new Error(`Your transaction from ${agoText(block.entry.ts)} on ${chain.networkName} ${TRON_LANDED_FAILED}`)
    }
    // the node showed it a moment ago, and how it ended couldn't be asked: "went through" could be untrue
    if (status === null) reason = 'unreachable'
    // shown a moment ago and not any more, while it can still land: the node can have let it go unmined
    else if (status !== 'waiting' && !(status === 'unseen' && mayLand)) {
      throw new EarlierSendLanded(
        block.entry,
        `Your transaction from ${agoText(block.entry.ts)} (to ${block.entry.to.slice(0, 8)}…) on ${chain.networkName}`,
      )
    }
  }
  throw new Error(
    reason === 'unreachable'
      ? `Couldn't check whether your transaction from ${agoText(block.entry.ts)} went through. Wait a minute and try again — sending without knowing could pay twice.`
      : `A transaction from ${agoText(block.entry.ts)} may still go through — its window hasn't closed. Wait a few minutes, then try again; sending now could pay twice.`,
  )
}

const MISMATCH =
  'The transaction the network node returned does not match your request — refusing to sign it. Nothing was sent and your coins are untouched.'

/** Bandwidth a plain TRX transfer uses (bytes). */
const TRX_TRANSFER_BYTES = 270n
/** Bandwidth a USDT transfer uses (bytes). */
const USDT_TRANSFER_BYTES = 350n
/** Energy assumed when the free estimate call fails: a transfer to a fresh holder, the costly case. */
const USDT_ENERGY_FALLBACK = 131_000n
/** fee_limit floor and ceiling for USDT sends (the limit itself is sized from the estimate). */
const USDT_FEE_LIMIT_MIN_SUN = 30_000_000n
const USDT_FEE_LIMIT_MAX_SUN = 150_000_000n

interface CreateTxResult {
  raw_data?: unknown
  raw_data_hex?: string
  txID?: string
  Error?: string
}

function verifyTxId(rawHex: string, claimed: string | undefined): string {
  const computed = bytesToHex(sha256(hexToBytes(rawHex)))
  if (claimed !== undefined && claimed !== computed) throw new Error(MISMATCH)
  return computed
}

export async function prepareTronSend(
  chain: TronChainConfig,
  key: TronKey,
  asset: TronAsset,
  to: string,
  requested: bigint,
  /** sendMax: everything (TRX: after this send's own network costs); `requested` is ignored (BL33) */
  opts?: { sendMax?: boolean },
): Promise<PreparedTronSend> {
  const sendMax = opts?.sendMax === true
  let amount = requested
  if (!isValidTronAddress(to)) {
    throw new Error(`"${to}" is not a valid TRON address (they start with T).`)
  }
  if (to === key.address) {
    throw new Error('That is your own address — sending to yourself only burns fees.')
  }
  // Where nothing comes back: the zero address, and the USDT contract itself
  // (tokens sent to their own contract are stuck there for good; bug audit
  // 2026-10-27, BM23)
  if (tronAddressToHex(to).toLowerCase() === '41' + '0'.repeat(40)) {
    throw new Error('That is the zero address. Anything sent there is lost for good.')
  }
  if (to === chain.usdt.contract) {
    throw new Error(`That is the ${chain.usdt.symbol} token contract itself, not a wallet. Anything sent there is lost for good.`)
  }
  if (!sendMax && amount <= 0n) throw new Error('Enter an amount to send.')
  await assertNoTronInFlight(chain)

  const [balance, usdtBalance, toAccount, prices, free] = await Promise.all([
    getTronBalance(chain, key.address),
    asset === 'usdt' ? getTronUsdtBalance(chain, key.address) : Promise.resolve(0n),
    tronAccountJson<GetAccountResult>(chain, to),
    tronPrices(chain),
    tronFreeResources(chain, key.address),
  ])
  const createsAccount = toAccount.address === undefined
  const recipientIsContract = toAccount.type === 'Contract'

  if (asset === 'trx') {
    // Creating the recipient's account burns the creation fees instead of
    // bandwidth; otherwise bandwidth is free while the account has some
    // spare (free daily or staked), and burned at the chain's price if not.
    const feeEstimate = createsAccount
      ? prices.createAccountSun
      : free.bandwidth >= TRX_TRANSFER_BYTES
        ? 0n
        : TRX_TRANSFER_BYTES * prices.bandwidthSun
    if (sendMax) {
      amount = balance - feeEstimate
      if (amount <= 0n) throw new Error(`Nothing to send after the ~${formatTron(feeEstimate)} TRX network cost.`)
    }
    if (amount + feeEstimate > balance) {
      throw new Error(
        `Insufficient TRX: amount plus ~${formatTron(feeEstimate)} TRX in network costs exceeds your ${formatTron(balance)} TRX.`,
      )
    }
    const r = await tronCall<CreateTxResult>(chain, '/wallet/createtransaction', {
      owner_address: key.address,
      to_address: to,
      amount: Number(amount),
      visible: true,
    })
    if (!r.raw_data_hex) throw new Error(MISMATCH)
    const decoded = decodeTronRawTx(r.raw_data_hex)
    assertTronEnvelope(decoded, 0n)
    const c = decoded.contracts[0]
    if (
      decoded.contracts.length !== 1 ||
      c === undefined ||
      c.type !== 'TransferContract' ||
      c.owner !== key.address ||
      c.to !== to ||
      c.amount !== amount
    ) {
      throw new Error(MISMATCH)
    }
    return {
      chain,
      asset,
      to,
      amount,
      estimatedFeeSun: feeEstimate,
      feeLimitSun: 0n,
      createsAccount,
      recipientIsContract,
      rawDataHex: r.raw_data_hex,
      rawData: r.raw_data,
      txID: verifyTxId(r.raw_data_hex, r.txID),
      expiration: Number(decoded.expiration),
      timestamp: Number(decoded.timestamp),
    }
  }

  // USDT: build the calldata ourselves — transfer(address,uint256).
  if (sendMax) {
    amount = usdtBalance
    if (amount <= 0n) throw new Error(`There is no ${chain.usdt.symbol} to send.`)
  }
  if (amount > usdtBalance) {
    throw new Error(
      `Insufficient ${chain.usdt.symbol}: you have ${formatTronUsdt(chain, amount > usdtBalance ? usdtBalance : amount)} ${chain.usdt.symbol}.`,
    )
  }
  const toHex20 = tronAddressToHex(to).slice(2) // drop the 41 prefix
  const param = toHex20.padStart(64, '0') + amount.toString(16).padStart(64, '0')
  const calldata = 'a9059cbb' + param

  // Energy from a free test run of the transfer. A run the contract refuses
  // would fail on chain and still burn TRX: refuse it now. If the test run
  // can't be made at all, assume the costly case (a fresh recipient); one the
  // service refused for too many requests can be, in a moment, and the review
  // that came up without it showed twice the cost, and nothing of a transfer
  // the contract refuses (review 2026-12-25).
  let energy = USDT_ENERGY_FALLBACK
  let est: ConstantResult | null = null
  try {
    est = await tronCall<ConstantResult>(chain, '/wallet/triggerconstantcontract', {
      owner_address: key.address,
      contract_address: chain.usdt.contract,
      function_selector: 'transfer(address,uint256)',
      parameter: param,
      visible: true,
    })
  } catch (e) {
    if (refusedAsBusy(e)) throw e
    est = null
  }
  if (est !== null) {
    const ret = est.transaction?.ret?.[0]?.ret
    if (est.result?.result === false || (ret !== undefined && ret !== 'SUCCESS')) {
      throw new Error(
        `The ${chain.usdt.symbol} contract refused this transfer in a test run, so it would fail on the network and still cost TRX. Nothing was sent.`,
      )
    }
    if (typeof est.energy_used === 'number' && Number.isSafeInteger(est.energy_used) && est.energy_used > 0) {
      energy = BigInt(est.energy_used)
    }
  }
  // TRX burns only for the energy and bandwidth the account doesn't have
  // spare (staking for energy makes USDT sends cheap, often free), at the
  // chain's own prices (bug audit 2026-10-27, BH3: the old code charged 420
  // sun per energy unit when the chain charges 100, and ignored staking).
  const energyShort = energy > free.energy ? energy - free.energy : 0n
  const energyBurn = energyShort * prices.energySun
  const bandwidthBurn = free.bandwidth >= USDT_TRANSFER_BYTES ? 0n : USDT_TRANSFER_BYTES * prices.bandwidthSun
  const estimatedFeeSun = energyBurn + bandwidthBurn
  // Past the ceiling the network is abnormally expensive.
  if ((energyBurn * 3n + 1n) / 2n > USDT_FEE_LIMIT_MAX_SUN) {
    throw new Error(
      `Sending ${chain.usdt.symbol} would cost about ${formatTron(estimatedFeeSun)} TRX in network fees right now, which is unusually high. Try again later.`,
    )
  }
  // fee_limit caps ALL the energy the call may use, staked energy included
  // (java-tron: the smaller of what the account has and fee_limit / price),
  // so it is sized from all of it at the chain's price, half again, never
  // below 30 TRX nor above the ceiling. Sized from the burned part alone, a
  // partly staked account ran out of energy at a higher price (review
  // 2026-10-28).
  const energyCostSun = energy * prices.energySun
  if (energyCostSun > USDT_FEE_LIMIT_MAX_SUN) {
    throw new Error(
      `Energy on ${chain.networkName} is unusually expensive right now, so this ${chain.usdt.symbol} send could run out of it and fail. Try again later.`,
    )
  }
  const sized = (energyCostSun * 3n + 1n) / 2n
  const feeLimitSun =
    sized > USDT_FEE_LIMIT_MAX_SUN ? USDT_FEE_LIMIT_MAX_SUN : sized > USDT_FEE_LIMIT_MIN_SUN ? sized : USDT_FEE_LIMIT_MIN_SUN
  if (balance < estimatedFeeSun) {
    throw new Error(
      `Sending ${chain.usdt.symbol} burns about ${formatTron(estimatedFeeSun)} TRX in network fees now. ` +
        `You have ${formatTron(balance)} TRX — top up a little TRX first` +
        (free.energy > 0n ? '.' : ', or stake TRX for energy to make USDT sends cheaper.'),
    )
  }

  const r = await tronCall<{ transaction?: CreateTxResult; result?: { result?: boolean } }>(
    chain,
    '/wallet/triggersmartcontract',
    {
      owner_address: key.address,
      contract_address: chain.usdt.contract,
      function_selector: 'transfer(address,uint256)',
      parameter: param,
      fee_limit: Number(feeLimitSun),
      call_value: 0,
      visible: true,
    },
  )
  const tx = r.transaction
  if (!tx?.raw_data_hex) throw new Error(MISMATCH)
  const decoded = decodeTronRawTx(tx.raw_data_hex)
  assertTronEnvelope(decoded, feeLimitSun)
  const c = decoded.contracts[0]
  if (
    decoded.contracts.length !== 1 ||
    c === undefined ||
    c.type !== 'TriggerSmartContract' ||
    c.owner !== key.address ||
    c.contractAddress !== chain.usdt.contract ||
    c.dataHex !== calldata ||
    // transfer() is non-payable, so any attached TRX/TRC-10 value is a
    // hostile rider the calldata compare alone would never see
    c.callValue !== 0n ||
    c.callTokenValue !== 0n ||
    c.tokenId !== 0n
  ) {
    throw new Error(MISMATCH)
  }
  return {
    chain,
    asset,
    to,
    amount,
    estimatedFeeSun,
    feeLimitSun,
    createsAccount,
    recipientIsContract,
    rawDataHex: tx.raw_data_hex,
    rawData: tx.raw_data,
    txID: verifyTxId(tx.raw_data_hex, tx.txID),
    expiration: Number(decoded.expiration),
    timestamp: Number(decoded.timestamp),
  }
}

/** The exact body a TRON broadcast posts: kept so "Send again" re-sends the SAME signed transaction. */
export interface TronBroadcastBody {
  raw_data: unknown
  raw_data_hex: string
  txID: string
  signature: string[]
  visible: true
}

/**
 * A broadcast with no definite answer: it may have gone out. Carries the
 * signed body, so the UI can re-send the same transaction (which can't pay
 * twice) instead of building a new one (which could).
 */
export class TronBroadcastError extends Error {
  readonly body: TronBroadcastBody
  constructor(message: string, body: TronBroadcastBody) {
    super(message)
    this.name = 'TronBroadcastError'
    this.body = body
  }
}

/** The attempt's window closed and the chain never saw it: it can't land, so a new send is safe. */
export class TronExpiredError extends Error {
  constructor() {
    super('That attempt expired on the network without going through. You can send again.')
    this.name = 'TronExpiredError'
  }
}

/** Extra hold beyond the transaction's own window, on this device's clock. */
const TRON_HOLD_MARGIN_MS = 30_000

/** What a node's answer to a broadcast holds, once it is the node's (java-tron api.proto, Return). */
interface TronBroadcastAnswer {
  result?: unknown
  /** the transaction the answer is about; not every node sends it */
  txid?: unknown
  code?: unknown
  message?: unknown
}

/**
 * The codes java-tron answers with when it took nothing (Wallet.java,
 * broadcastTransaction, read 2026-12-24). Two others prove nothing and are
 * left out on purpose: NOT_ENOUGH_EFFECTIVE_CONNECTION also comes after the
 * node has taken the transaction and couldn't pass it on, and OTHER_ERROR is
 * any fault of the node's, that late one included.
 */
const TRON_REFUSED: ReadonlySet<string> = new Set([
  'SIGERROR',
  'CONTRACT_VALIDATE_ERROR',
  'CONTRACT_EXE_ERROR',
  'BANDWITH_ERROR',
  'TAPOS_ERROR',
  'TOO_BIG_TRANSACTION_ERROR',
  'SERVER_BUSY',
  'NO_CONNECTION',
  'BLOCK_UNSOLIDIFIED',
])

function nodeMessage(message: unknown, code: string): string {
  let detail = typeof message === 'string' && message !== '' ? message : code
  try {
    // node messages arrive hex-encoded
    detail = new TextDecoder().decode(hexToBytes(detail))
  } catch {
    // keep as-is
  }
  return detail.slice(0, 200)
}

/**
 * Post a signed TRON transaction: the one path for a first broadcast and a
 * resend (bug audit 2026-10-27, BH1). Accepted is success.
 * DUP_TRANSACTION_ERROR (the node knows it, from an earlier try whose answer
 * was lost, say) and an expiry error ask the chain how it stands before
 * either is called sent or dead: a node can keep the ids it was handed and
 * answer DUP for one it refused, or for one that failed in its block, and
 * "Sent" stood over both (review 2026-12-24). A refusal the node names
 * (TRON_REFUSED) of a first broadcast took
 * nothing: the record goes. A refused RESEND keeps it: the refusal is about
 * the resend, and the first try may be its very reason (the balance it
 * spent). No answer at all, or one that is neither (JSON that isn't the
 * node's read as a refusal, "Nothing was sent", and its record went; review
 * 2026-12-24): the record stays, marked failed, and the error carries the
 * body to resend.
 */
async function postTronBroadcast(
  chain: TronChainConfig,
  body: TronBroadcastBody,
  entry: PendingTron | undefined,
): Promise<string> {
  const resend = entry?.failed === true
  const unclear = async (): Promise<never> => {
    if (entry !== undefined) await markPendingFailed(entry)
    throw new TronBroadcastError(
      "The network didn't confirm it received this transaction. It may still go through.",
      body,
    )
  }
  let r: TronBroadcastAnswer
  try {
    r = await tronCall<TronBroadcastAnswer>(chain, '/wallet/broadcasttransaction', body)
  } catch {
    return unclear()
  }
  const sent = async (): Promise<string> => {
    if (resend) await markPendingSent(entry)
    return body.txID
  }
  // java-tron's code is DUP_TRANSACTION_ERROR (api.proto Return.response_code);
  // checking for DUP_TRANSACTION read "I already have it" as a refusal and
  // dropped the record of a send that was on its way (review 2026-10-28)
  const code = typeof r.code === 'string' ? r.code : ''
  const known = code === 'DUP_TRANSACTION_ERROR' || code === 'DUP_TRANSACTION'
  if (r.result === true && !known) {
    // a yes about another transaction is no word on this one
    const about = typeof r.txid === 'string' ? r.txid.toLowerCase() : null
    return about === null || about === body.txID.toLowerCase() ? sent() : unclear()
  }
  const refused = TRON_REFUSED.has(code)
  const detail = nodeMessage(r.message, code)
  if (known || code === 'TRANSACTION_EXPIRATION_ERROR' || (refused && /expired/i.test(detail))) {
    const mayLand = entry === undefined || tronMayLand(entry)
    const status = await tronTxStatus(chain, body.txID).catch(() => null)
    if (status === 'ok') return sent()
    if (paidNothing(status, mayLand)) {
      if (entry !== undefined) await dropPending(entry)
      throw new Error(`The transaction ${TRON_LANDED_FAILED}`)
    }
    // the node knows its id and can't show it, or only its own trial run of
    // it, which failed: it may be on its way or not
    if (known) return unclear()
    if (status === 'unseen') {
      if (entry !== undefined) await dropPending(entry)
      throw new TronExpiredError()
    }
    if (entry !== undefined) await markPendingFailed(entry)
    throw new TronBroadcastError(
      "The transaction's network window closed, and the wallet couldn't ask whether it landed first.",
      body,
    )
  }
  if (!refused) return unclear()
  if (resend) {
    throw new TronBroadcastError(
      `The network refused this second try (${detail}). The first try may still go through, so new sends on ${chain.networkName} wait until the wallet can tell.`,
      body,
    )
  }
  // The node answered a first broadcast with a rejection, so nothing was
  // taken: the record would only block the user for nothing.
  if (entry !== undefined) await dropPending(entry)
  throw new Error(`The network refused this transaction: ${detail}. Nothing was sent.`)
}

export async function broadcastTronSend(
  key: TronKey,
  prepared: PreparedTronSend,
): Promise<string> {
  // txID = sha256(raw bytes) — recomputed at prepare; sign exactly that.
  const digest = hexToBytes(prepared.txID)
  // The hold runs on THIS device's clock: the transaction's own window
  // (expiration − timestamp, both the node's clock) from now, plus a margin
  // (bug audit 2026-10-27, BM3: comparing the node's expiration with a clock
  // running fast dropped the record the moment it was written). Nothing
  // checks the timestamp, though, and a node that set it just short of the
  // expiration shrank the hold to the margin while the transaction stayed
  // valid for minutes: the hold also lasts to the expiration itself, on
  // this clock, whichever ends later (review 2026-10-28).
  const now = Date.now()
  const windowMs =
    prepared.timestamp !== undefined && prepared.timestamp > 0
      ? Math.min(
          Math.max(prepared.expiration - prepared.timestamp, prepared.expiration - now, 0),
          TRON_MAX_EXPIRATION_MS,
        )
      : TRON_MAX_EXPIRATION_MS
  const entry: PendingTron = {
    kind: 'tron',
    chainId: prepared.chain.id,
    txid: prepared.txID,
    to: prepared.to,
    expiration: prepared.expiration,
    holdUntil: now + windowMs + TRON_HOLD_MARGIN_MS,
    ts: now,
  }
  // recorded BEFORE the send so even a timed-out attempt leaves a trace
  const wallet = storeWallet()
  await recordPending(entry)
  const sig = secp256k1.sign(digest, key.privateKey)
  const signature = bytesToHex(sig.toCompactRawBytes()) + (sig.recovery === 1 ? '01' : '00')
  // the send log trusts an address paid, or maybe paid: not one the node
  // refused, nor an attempt that expired unseen (bug audit 2026-10-27, BL19),
  // and only in the wallet that sent it (review 2026-12-09)
  try {
    const txid = await postTronBroadcast(
      prepared.chain,
      {
        raw_data: prepared.rawData,
        raw_data_hex: prepared.rawDataHex,
        txID: prepared.txID,
        signature: [signature],
        visible: true,
      },
      entry,
    )
    recordSentTo(prepared.chain.id, prepared.to, wallet)
    return txid
  } catch (e) {
    if (e instanceof TronBroadcastError) recordSentTo(prepared.chain.id, prepared.to, wallet)
    throw e
  }
}

/** "Send again" after a failed broadcast: the SAME signed transaction, never a new one. */
export function rebroadcastTron(chain: TronChainConfig, err: TronBroadcastError): Promise<string> {
  const entry = pendingTron(chain.id).find((p) => p.txid === err.body.txID)
  return postTronBroadcast(chain, err.body, entry)
}

// ---------------------------------------------------------------------------
// History: native transfers + TRC20 USDT transfers, merged newest-first.

export interface TronTx {
  id: string
  direction: 'in' | 'out' | 'self'
  /** signed; sun for trx rows, USDT units for usdt rows */
  amount: bigint
  asset: TronAsset
  time: number | null
  counterparty: string | null
  failed: boolean
}

interface V1TxContractValue {
  amount?: number
  owner_address?: string
  to_address?: string
  /** TriggerSmartContract: the contract called and its call data */
  contract_address?: string
  data?: string
}

/** a transaction id as the explorer links expect it; anything else from the API is dropped (BL35) */
const TRON_TXID = /^[0-9a-f]{64}$/i

interface V1Tx {
  txID?: string
  ret?: { contractRet?: string }[]
  block_timestamp?: number
  raw_data?: { contract?: { type?: string; parameter?: { value?: V1TxContractValue } }[] }
}

interface V1Trc20Tx {
  transaction_id?: string
  from?: string
  to?: string
  value?: string
  block_timestamp?: number
  token_info?: { address?: string }
}

export function hexAddrToBase58(hex: string | undefined): string | null {
  if (!hex || hex.length !== 42 || !hex.startsWith('41')) return null
  try {
    return b58check.encode(hexToBytes(hex))
  } catch {
    return null
  }
}

/**
 * `partial`: one of the two lists couldn't be read, and its rows are the
 * previous ones, so a new payment there can be missing (audit 2026-12-16,
 * engines-3).
 */
export type TronHistory = TronTx[] & { partial?: true }

/**
 * Recent TRX and USDT transfers. A half that fails (a rate limit, say)
 * keeps that half's rows from `prev`, so a refresh doesn't empty them (bug
 * audit 2026-10-27, BM22), and marks the list `partial`; both failing is an
 * error. Zero-value transfers are poisoning bait, not history (BM24).
 */
/** A row for this address's own USDT transfer that the chain ran and refused, or null. */
function failedUsdtSend(chain: TronChainConfig, address: string, t: V1Tx): TronTx | null {
  const contract = t.raw_data?.contract?.[0]
  const ret = t.ret?.[0]?.contractRet
  if (contract?.type !== 'TriggerSmartContract' || ret === undefined || ret === 'SUCCESS') return null
  const v = contract.parameter?.value
  const owner = hexAddrToBase58(v?.owner_address) ?? v?.owner_address
  const target = hexAddrToBase58(v?.contract_address) ?? v?.contract_address
  if (owner !== address || target !== chain.usdt.contract) return null
  const m = /^a9059cbb0{24}([0-9a-f]{40})([0-9a-f]{64})$/i.exec(v?.data ?? '')
  if (m === null) return null
  return {
    id: t.txID!,
    direction: 'out',
    amount: -BigInt('0x' + m[2]!),
    asset: 'usdt',
    time: t.block_timestamp != null ? Math.floor(t.block_timestamp / 1000) : null,
    counterparty: hexAddrToBase58('41' + m[1]!),
    failed: true,
  }
}

export async function fetchTronHistory(
  chain: TronChainConfig,
  address: string,
  prev: readonly TronTx[] = [],
): Promise<TronHistory> {
  // an account with no transfers is answered with an empty list; an answer
  // with none at all is a lookup that failed (review 2026-12-24)
  const listed = async <T,>(path: string): Promise<T[]> => {
    const { data } = await tronCall<{ data?: unknown }>(chain, `/v1/accounts/${encodeURIComponent(address)}/${path}`)
    if (!Array.isArray(data)) throw new Error(`${chain.name} API error (no list of transfers)`)
    return data as T[]
  }
  const [nativeRes, trc20Res] = await Promise.allSettled([
    listed<V1Tx>('transactions?limit=12'),
    listed<V1Trc20Tx>(`transactions/trc20?limit=10&contract_address=${chain.usdt.contract}`),
  ])
  if (nativeRes.status === 'rejected' && trc20Res.status === 'rejected') throw nativeRes.reason
  const out: TronTx[] = []
  if (nativeRes.status === 'fulfilled') {
    for (const t of nativeRes.value) {
      const contract = t.raw_data?.contract?.[0]
      if (!t.txID || !TRON_TXID.test(t.txID)) continue
      // A USDT send that failed on chain (out of energy, say) burned its fee
      // but moved nothing; TRC-20 history lists only transfers that
      // happened, so it never showed (bug audit 2026-10-27, BL29)
      const failedUsdt = failedUsdtSend(chain, address, t)
      if (failedUsdt !== null) {
        out.push(failedUsdt)
        continue
      }
      if (contract?.type !== 'TransferContract') continue
      const v = contract.parameter?.value
      const from = hexAddrToBase58(v?.owner_address) ?? v?.owner_address ?? null
      const to = hexAddrToBase58(v?.to_address) ?? v?.to_address ?? null
      if (!t.txID || typeof v?.amount !== 'number' || v.amount <= 0) continue
      const isOut = from === address
      const isIn = to === address
      out.push({
        id: t.txID,
        direction: isOut && isIn ? 'self' : isOut ? 'out' : 'in',
        amount: isOut ? -BigInt(v.amount) : BigInt(v.amount),
        asset: 'trx',
        time: t.block_timestamp != null ? Math.floor(t.block_timestamp / 1000) : null,
        counterparty: isOut ? to : from,
        failed: t.ret?.[0]?.contractRet !== undefined && t.ret[0].contractRet !== 'SUCCESS',
      })
    }
  }
  if (nativeRes.status === 'rejected') out.push(...prev.filter((t) => t.asset === 'trx'))
  const seen = new Set(out.map((t) => t.id))
  if (trc20Res.status === 'rejected') {
    for (const t of prev) if (t.asset === 'usdt' && !seen.has(t.id)) out.push(t)
  } else {
    for (const t of trc20Res.value) {
      if (!t.transaction_id || !TRON_TXID.test(t.transaction_id) || seen.has(t.transaction_id)) continue
      if (t.token_info?.address !== chain.usdt.contract) continue
      if (!/^\d+$/.test(t.value ?? '') || BigInt(t.value ?? '0') === 0n) continue
      const isOut = t.from === address
      out.push({
        id: t.transaction_id,
        direction: isOut && t.to === address ? 'self' : isOut ? 'out' : 'in',
        amount: isOut ? -BigInt(t.value ?? '0') : BigInt(t.value ?? '0'),
        asset: 'usdt',
        time: t.block_timestamp != null ? Math.floor(t.block_timestamp / 1000) : null,
        counterparty: isOut ? (t.to ?? null) : (t.from ?? null),
        failed: false,
      })
    }
  }
  out.sort((a, b) => (b.time ?? Number.MAX_SAFE_INTEGER) - (a.time ?? Number.MAX_SAFE_INTEGER))
  const rows: TronHistory = out.slice(0, 15)
  // A half kept from before is a lookup that failed: the card says so and
  // the next poll reads it again, rather than waiting for the balance to move.
  if (nativeRes.status === 'rejected' || trc20Res.status === 'rejected') rows.partial = true
  return rows
}

// ---------------------------------------------------------------------------
// Display + QR parsing.

export function formatTron(v: bigint): string {
  return formatEvmAmount(v, 6)
}

export function formatTronUsdt(chain: TronChainConfig, v: bigint): string {
  return formatEvmAmount(v, chain.usdt.decimals)
}

/** Bare T… address or a tron: URI. Explains wrong-family scans. */
export function parseTronScanned(text: string): { address: string } {
  const trimmed = text.trim()
  if (trimmed.length === 0) throw new Error('The scanned code was empty.')
  // "tron:T…?amount=…": the address is what this form takes from it (a
  // query used to make the whole code read as no address; BL34)
  const candidate = trimmed.replace(/^tron:(\/\/)?/i, '').split('?')[0]!
  if (isValidTronAddress(candidate)) return { address: candidate }
  if (/^0x/i.test(candidate)) {
    throw new Error("That's an Ethereum-style address — TRON addresses start with T.")
  }
  if (/^(bc1|tb1|ltc1|bitcoin:|dogecoin:|litecoin:)/i.test(candidate)) {
    throw new Error('That looks like a Bitcoin-family address, not a TRON address.')
  }
  throw new Error("That code doesn't contain a valid TRON address.")
}

/** Per-chain UI state held by App (null balance = not yet loaded). */
export interface TronUiState {
  balance: bigint | null
  usdtBalance: bigint | null
  /** the USDT above is as last read, and may be out of date (as SolUiState.usdcUnread) */
  usdtUnread?: boolean
  /** TRX staked or unstaking (TronAccountView.staked); undefined until read */
  staked?: bigint
  /** the account exists on chain, so it has history even if none is listed */
  activated?: boolean
  txs: TronTx[]
  /** the last refresh's history lookup failed, so the list may be out of date */
  lookupFailed?: boolean
  /** the balance above is fresh and its history is still being read: nothing can be concluded yet */
  historyPending?: boolean
  loading: boolean
  error: string | null
}
