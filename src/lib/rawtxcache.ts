// Raw transactions for legacy (p2pkh) signing: each verified once, then kept
// on this device.
//
// Dogecoin's legacy inputs are signed with each funding transaction's full
// bytes, so the signer can check the amount it spends (txbuild.ts refuses a
// funding tx that doesn't hash to its txid). Those bytes never change, and
// they are named by their own hash: a copy that hashes to the txid it was
// asked for is THE transaction, whoever served it and whenever. So a copy,
// once verified, is kept: in memory for the page, and in the encrypted
// secure store ('rawtxs' -> kailah.sec.rawtxs) for this device, so a coin's
// funding transaction costs one request per device, not one per unlock (in
// the extension, one per opening of its window).
//
// Why it matters: BlockCypher serves them for Dogecoin on a keyless
// allowance of about 100 requests an hour per IP, shared with Litecoin's
// backup, and every full Dogecoin scan and every send reads the funding
// transaction of every coin. When the allowance ran out, every Dogecoin
// send and swap stopped for up to an hour (2026-10-27; again 2026-12-17,
// during the owner's first real swaps).
//
// Trust: nothing here is taken on trust. A copy read back from the store is
// hashed again before it is used, and txbuild hashes it again before it
// signs. The store is encrypted under the seed's key: a locked device holds
// ciphertext only, and a blob that fails authentication reads as empty.
//
// Which wallet: only the scan that asked for a coin's bytes writes them to
// the device, with the unlock it began under (storeSession; never while
// locked), so a scan still under way when the wallet was erased can't write
// the old wallet's coins into the next wallet's store. The scan's unlock
// travels with every coin read (AddressApi.getAddressUtxos); a provider
// never takes it itself, and a source asked on a scan's behalf (BlockCypher's
// or SoChain's getRawTxHex, through Bitcore) keeps what it serves in memory
// only. (Reviews of 2.9.1, 2026-12-18: a read that took the unlock it found
// wrote an erased wallet's coins into the next wallet's store, first through
// SoChain, then from any read a scan started after the next unlock.)
//
// Size: the device copy is bounded (RAWTX_KEEP entries, RAWTX_KEEP_HEX
// characters of hex in all, none over RAWTX_KEEP_ONE_HEX), far below any
// browser's storage quota: a cache that filled it would get the double-pay
// ledger's writes refused, and a refused record stops every send ("Not
// sent"). A write never pushes anything out: what doesn't fit stays in
// memory for the page. Room is made only by a complete scan of the coins
// (rawTxPruner): entries of that chain the device held when the scan began,
// and that no coin listed needs any more, go. (An eviction by age made room
// in the middle of a scan, pushing out coins the same scan read next: 191
// fetches for one new coin, review of 2.9.1. A scan's own list is exact, and
// needs no clock.)
//
// Only legacy serializations hash to their txid; a segwit tx's bytes include
// the witness and never match, so they are never kept (and never needed
// here: segwit signing takes the prevout amount instead).

import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import type { ChainId } from './types'
import { secureGet, securePersisted, secureSet, setSecureMerge, storeSession, storeWallet, withFreshSecure } from './securestore'

/** In memory, for the page: plenty for a personal wallet's coins; the least recently used goes first. */
const MAX_ENTRIES = 500

/** On the device: at most this many transactions, */
export const RAWTX_KEEP = 200
/** ...this many characters of hex in all (100 KB of transactions; under 300,000 characters stored), */
export const RAWTX_KEEP_HEX = 200_000
/** ...and none over this (a 10 KB transaction; a larger one stays in memory for the page). */
export const RAWTX_KEEP_ONE_HEX = 20_000

const NAME = 'rawtxs'
const TXID = /^[0-9a-f]{64}$/
const HEX = /^[0-9a-f]+$/
const CHAIN = /^[a-z][a-z0-9-]{1,23}$/

/** txid -> bytes (hex), least recently used first */
const cache = new Map<string, string>()

/** One transaction as stored: txid, bytes, and the chain whose coin it funds. */
type Stored = [string, string, string]

/** What a write to the device needs: the unlock the read began under, and the coin's chain. */
export interface KeepOnDevice {
  session: number
  chain: ChainId
}

/** The txid a legacy raw transaction hashes to (double SHA-256, byte-reversed). */
export function txidOfRawHex(hex: string): string {
  return bytesToHex(sha256(sha256(hexToBytes(hex))).reverse())
}

/** Whether `hex` (lowercase) is the transaction `txid` (lowercase). */
function isTx(txid: string, hex: string): boolean {
  try {
    return HEX.test(hex) && hex.length % 2 === 0 && txidOfRawHex(hex) === txid
  } catch {
    return false
  }
}

/**
 * The device copy's entries, in stored order. Anything not shaped like one
 * is left out (another build's, or damaged); the bytes are checked by the
 * callers that serve or write them (goodOf, onDevice).
 */
function storedOf(v: unknown): Stored[] {
  const list = v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as { t?: unknown }).t : undefined
  if (!Array.isArray(list)) return []
  const out: Stored[] = []
  for (const e of list) {
    if (!Array.isArray(e) || typeof e[0] !== 'string' || typeof e[1] !== 'string' || typeof e[2] !== 'string') continue
    if (!TXID.test(e[0]) || e[1].length > RAWTX_KEEP_ONE_HEX || !CHAIN.test(e[2])) continue
    out.push([e[0], e[1], e[2]])
  }
  return out
}

/** The device copy's entries whose bytes are their transaction, once each: what a write starts from, so a bad one goes. */
function goodOf(v: unknown): Stored[] {
  const seen = new Set<string>()
  const out: Stored[] = []
  for (const e of storedOf(v)) {
    if (seen.has(e[0]) || !isTx(e[0], e[1])) continue
    seen.add(e[0])
    out.push(e)
  }
  return out
}

/** Whether a device copy is within its bounds. */
function fits(list: readonly Stored[]): boolean {
  return list.length <= RAWTX_KEEP && list.reduce((n, e) => n + e[1].length, 0) <= RAWTX_KEEP_HEX
}

// The device copy, indexed by txid, rebuilt whenever the store's copy
// changes (an unlock, a write, a re-read of another window's write). Only
// bytes that hash to their txid get in.
let indexedFrom: unknown
let index = new Map<string, string>()

function onDevice(): Map<string, string> {
  const v = secureGet(NAME)
  if (v !== indexedFrom) {
    index = new Map()
    for (const [id, hex] of storedOf(v)) if (!index.has(id) && isTx(id, hex)) index.set(id, hex)
    indexedFrom = v
  }
  return index
}

/** Keep in memory as the most recently used. */
function touch(id: string, hex: string): void {
  cache.delete(id)
  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(id, hex)
}

/** The bytes for this txid, if this page or this device has them (verified). */
export function cachedRawTx(txid: string): string | undefined {
  const id = txid.toLowerCase()
  const hex = cache.get(id) ?? onDevice().get(id)
  if (hex !== undefined) touch(id, hex)
  return hex
}

/**
 * Keep `hex` as the transaction `txid` if, and only if, it hashes to that
 * txid. Returns whether it did: false for a segwit serialization or for
 * bytes that are simply not that transaction. With `keep` (from the scan
 * that asked: the storeSession() it began under, and the coin's chain), it
 * is also kept on the device, in the background, as long as the store is
 * still in that unlock and there is room.
 */
export function rememberRawTx(txid: string, hex: string, keep?: KeepOnDevice): boolean {
  const id = txid.toLowerCase()
  const bytes = hex.toLowerCase()
  if (!isTx(id, bytes)) return false
  touch(id, bytes)
  if (keep !== undefined && bytes.length <= RAWTX_KEEP_ONE_HEX) keepOnDevice(id, bytes, keep)
  return true
}

/** Whether the store is unlocked, and still in the unlock `session` names. */
function sameUnlock(session: number): boolean {
  return storeSession() === session && storeWallet() !== null
}

/** The device writes asked for, one after another (each re-reads the store first). */
let writing: Promise<unknown> = Promise.resolve()

/** Change the device copy: on a fresh read of storage, in the unlock `session` only. `change` returns null to write nothing. */
function deviceWrite(session: number, change: (all: Stored[]) => Stored[] | null): void {
  if (!sameUnlock(session)) return
  writing = writing
    .then(() =>
      // a fresh copy first: another window may have kept or pruned transactions of its own
      withFreshSecure(NAME, () => {
        // and again here: an erase and another unlock can come while earlier writes are queued
        if (!sameUnlock(session)) return
        const next = change(goodOf(secureGet(NAME)))
        if (next !== null) secureSet(NAME, { v: 1, t: next })
      }),
    )
    .catch(() => undefined)
}

function keepOnDevice(id: string, hex: string, keep: KeepOnDevice): void {
  deviceWrite(keep.session, (all) => {
    if (all.some((e) => e[0] === id)) return null // already there (a bad copy was dropped by goodOf)
    const next: Stored[] = [...all, [id, hex, keep.chain]]
    return fits(next) ? next : null // no room: memory only, pushing nothing out
  })
}

/**
 * Taken when a scan of `chain`'s coins begins (`session` is that scan's
 * storeSession()); called with every funding txid the scan's coins need once
 * it has listed them all. The device then keeps, of that chain's entries, the
 * ones still needed and the ones kept since the scan began (another window's
 * new coin, or this scan's own); those it held at the start that no coin
 * needs any more go. A scan with any address unread must not call it.
 */
export function rawTxPruner(chain: ChainId, session: number): (needed: Iterable<string>) => void {
  // only these may go: this chain's entries, as the device held them when the scan began
  const before = new Set(storedOf(secureGet(NAME)).filter((e) => e[2] === chain).map((e) => e[0]))
  return (needed) => {
    if (before.size === 0) return
    const keep = new Set([...needed].map((t) => t.toLowerCase()))
    deviceWrite(session, (all) => {
      const next = all.filter(([id]) => keep.has(id) || !before.has(id))
      return next.length === all.length ? null : next
    })
  }
}

/**
 * A window whose write storage refused (quota full) re-reads what storage
 * holds and puts its own unsaved changes back on top (setSecureMerge): its
 * prunes are applied to the fresh copy, its new transactions are added while
 * there is room, and everything else another window stored stands.
 */
export function mergeRawTxs(base: unknown, mine: unknown, fresh: unknown): unknown {
  const was = new Set(storedOf(base).map((e) => e[0]))
  const now = goodOf(mine)
  const nowIds = new Set(now.map((e) => e[0]))
  let out = goodOf(fresh).filter(([id]) => !(was.has(id) && !nowIds.has(id)))
  const have = new Set(out.map((e) => e[0]))
  for (const e of now) {
    if (was.has(e[0]) || have.has(e[0])) continue
    if (!fits([...out, e])) continue
    out = [...out, e]
    have.add(e[0])
  }
  return { v: 1, t: out }
}

setSecureMerge(NAME, mergeRawTxs)

/** Tests: settles once every device write asked for so far has reached storage, or been refused. */
export async function rawTxWritesSettled(): Promise<void> {
  await writing
  await securePersisted(NAME)
}

/** Tests only: forget what this page holds (the device copy stays). */
export function clearRawTxCache(): void {
  cache.clear()
  indexedFrom = undefined
  index = new Map()
}
