// Hardware accounts: watch-only HD accounts whose keys live in a device.
// Design: docs/hardware-signing.md §4–5.
//
// The browser holds the account xpub only. address() derives public children
// (non-hardened, so no secret is needed); zero() just drops the memo — there
// is no private material to wipe. Records persist in the encrypted secure
// store under 'hwaccounts' (kailah.sec.hwaccounts): ciphertext while locked,
// removed by erase with every other kailah.sec.* blob. Several windows of
// the wallet share that list: an add or a removal is built on a fresh read
// of it (addHardwareRecord, removeHardwareRecord), and a window hears of a
// list another window stored (onHardwareRecordsChange). A window whose write
// storage refused still reads what other windows store, its own unsaved
// changes put back on top (mergeHardwareRecords).

import { HDKey } from '@scure/bip32'
import { p2wpkh } from '@scure/btc-signer'
import { createBase58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import { CHAINS } from './networks'
import { onSecureChange, secureGet, secureSet, setSecureMerge, storeSession, withFreshSecure } from './securestore'
import type {
  ChainConfig,
  HardwareAccountKeys,
  HardwareAccountRecord,
  HardwareChainId,
  PublicAddressKey,
  WatchAccountKeys,
} from './types'

const base58check = createBase58check(sha256)
const HARDENED = 0x80000000

/** BIP32 public/private version bytes by network. */
const XPUB = { public: 0x0488b21e, private: 0x0488ade4 }
const TPUB = { public: 0x043587cf, private: 0x04358394 }

/** Which device app signs for each hardware-capable chain. */
export const HARDWARE_CHAINS: Record<
  HardwareChainId,
  { app: HardwareAccountRecord['app']; appName: string }
> = {
  btc: { app: 'bitcoin', appName: 'Bitcoin' },
  'btc-testnet': { app: 'bitcoin', appName: 'Bitcoin Test' },
  ltc: { app: 'litecoin-legacy', appName: 'Litecoin' },
}

export function isHardwareChain(id: string): id is HardwareChainId {
  return id in HARDWARE_CHAINS
}

export function isHardwareAccount(a: WatchAccountKeys): a is HardwareAccountKeys {
  return (a as Partial<HardwareAccountKeys>).kind === 'hardware'
}

/** Which account a UTXO send comes from, for the in-flight ledger: 'seed', or the Ledger account's id. */
export function ledgerAccountKey(a: WatchAccountKeys): string {
  return isHardwareAccount(a) ? a.record.id : 'seed'
}

/** "m/84'/0'/0'" → [0x80000054, 0x80000000, 0x80000000] */
export function parsePath(path: string): number[] {
  const parts = path.split('/')
  if (parts[0] !== 'm') throw new Error(`Bad derivation path ${path}`)
  return parts.slice(1).map((seg) => {
    const hardened = seg.endsWith("'") || seg.endsWith('h')
    const n = Number(hardened ? seg.slice(0, -1) : seg)
    if (!Number.isInteger(n) || n < 0 || n >= HARDENED) throw new Error(`Bad derivation path ${path}`)
    return hardened ? n + HARDENED : n
  })
}

/** [0x80000054, 0x80000000, 0x80000000] → "84'/0'/0'" (no leading m) */
export function formatPath(indices: number[]): string {
  return indices.map((i) => (i >= HARDENED ? `${i - HARDENED}'` : `${i}`)).join('/')
}

function versionOf(xpub: string): number {
  const payload = base58check.decode(xpub)
  if (payload.length !== 78) throw new Error('That extended public key is malformed.')
  return ((payload[0]! << 24) | (payload[1]! << 16) | (payload[2]! << 8) | payload[3]!) >>> 0
}

function reEncode(xpub: string, version: number): string {
  const payload = base58check.decode(xpub).slice()
  payload[0] = (version >>> 24) & 0xff
  payload[1] = (version >>> 16) & 0xff
  payload[2] = (version >>> 8) & 0xff
  payload[3] = version & 0xff
  return base58check.encode(payload)
}

/**
 * Parse an account-level extended public key and bind it to `chain`'s account
 * path: right network version, depth 3, the expected hardened child index, and
 * public only. Throws a readable error otherwise.
 */
export function parseAccountXpub(chain: ChainConfig, xpub: string): HDKey {
  let version: number
  try {
    version = versionOf(xpub)
  } catch {
    throw new Error('That extended public key is malformed.')
  }
  const versions = chain.mainnet ? XPUB : TPUB
  // Litecoin's legacy app has no xpub command: the wallet assembles the key
  // itself, always with standard xpub bytes. Testnet devices answer tpub.
  if (version !== versions.public) {
    throw new Error(`That key is for a different network than ${chain.name}.`)
  }
  let node: HDKey
  try {
    node = HDKey.fromExtendedKey(xpub, versions)
  } catch {
    throw new Error('That extended public key is malformed.')
  }
  const path = parsePath(chain.accountPath)
  if (node.privateKey !== null) throw new Error('Refusing a private extended key.')
  if (node.depth !== path.length || node.index !== path[path.length - 1]) {
    throw new Error(`That key is not the ${chain.accountPath} account key.`)
  }
  return node
}

/** Canonical (0488b21e) encoding — the addrcache key, as for software accounts. */
export function canonicalXpub(chain: ChainConfig, xpub: string): string {
  return chain.mainnet ? xpub : reEncode(xpub, XPUB.public)
}

/** Address at branch/index of an account xpub (public derivation only). */
export function xpubAddress(chain: ChainConfig, xpub: string, branch: 0 | 1, index: number): string {
  const pub = parseAccountXpub(chain, xpub).deriveChild(branch).deriveChild(index).publicKey
  const addr = pub ? p2wpkh(pub, chain.network).address : undefined
  if (!addr) throw new Error(`Could not derive a ${chain.name} address`)
  return addr
}

export function hardwareRecordId(chain: HardwareChainId, xpub: string): string {
  const digest = bytesToHex(sha256(new TextEncoder().encode(xpub))).slice(0, 16)
  return `ledger:${chain}:${digest}`
}

/** Key for this account's UI slot and state snapshot (never collides with a ChainId). */
export function hardwareSlotKey(record: HardwareAccountRecord): string {
  return `hw:${record.id}`
}

/** Build the in-memory account for a record. Throws if the record is inconsistent. */
export function hardwareAccount(record: HardwareAccountRecord): HardwareAccountKeys {
  if (record.v !== 1 || record.device !== 'ledger' || !isHardwareChain(record.chain)) {
    throw new Error('Unknown hardware account record.')
  }
  const chain = CHAINS[record.chain]
  if (record.accountPath !== chain.accountPath) throw new Error('Hardware account path mismatch.')
  if (record.app !== HARDWARE_CHAINS[record.chain].app) throw new Error('Hardware account app mismatch.')
  if (record.masterFingerprint !== null && !/^[0-9a-f]{8}$/.test(record.masterFingerprint)) {
    throw new Error('Hardware account fingerprint is malformed.')
  }
  if (record.id !== hardwareRecordId(record.chain, record.xpub)) {
    throw new Error('Hardware account id mismatch.')
  }
  const node = parseAccountXpub(chain, record.xpub)
  const canonical = canonicalXpub(chain, record.xpub)
  const slip132 = chain.slip132 ? reEncode(canonical, chain.slip132.public) : canonical

  const branches = new Map<0 | 1, HDKey>()
  const memo = new Map<string, PublicAddressKey>()
  const address = (branch: 0 | 1, index: number): PublicAddressKey => {
    const k = `${branch}/${index}`
    const hit = memo.get(k)
    if (hit) return hit
    if (!Number.isInteger(index) || index < 0 || index >= HARDENED) {
      throw new Error(`Bad address index ${index}`)
    }
    let b = branches.get(branch)
    if (!b) {
      b = node.deriveChild(branch)
      branches.set(branch, b)
    }
    const publicKey = b.deriveChild(index).publicKey
    if (!publicKey) throw new Error('Public derivation failed')
    const addr = p2wpkh(publicKey, chain.network).address
    if (!addr) throw new Error(`Could not derive a ${chain.name} address`)
    const out: PublicAddressKey = {
      chain: chain.id,
      address: addr,
      path: `${chain.accountPath}/${branch}/${index}`,
      publicKey,
      branch,
      index,
    }
    memo.set(k, out)
    return out
  }

  // The import flow stored the address the user confirmed on the device; a
  // record whose xpub no longer derives it is not this account.
  if (address(0, 0).address !== record.verifiedAddress) {
    throw new Error('Hardware account does not derive its verified address.')
  }

  return {
    kind: 'hardware',
    record,
    chain: chain.id,
    accountPath: chain.accountPath,
    accountPathIndices: parsePath(chain.accountPath),
    xpubs: { xpub: canonical, slip132, native: canonical },
    address,
    zero: () => {
      memo.clear()
      branches.clear()
    },
  }
}

// ---------------------------------------------------------------------------
// Persistence (encrypted secure store; available only while unlocked)

const NAME = 'hwaccounts'

/**
 * Records that validate; anything else is never used rather than trusted
 * (and is kept in storage as it is: see unreadRecords).
 */
export function loadHardwareRecords(): HardwareAccountRecord[] {
  const raw = secureGet(NAME)
  if (!Array.isArray(raw)) return []
  const out: HardwareAccountRecord[] = []
  for (const r of raw) {
    try {
      hardwareAccount(r as HardwareAccountRecord)
      out.push(r as HardwareAccountRecord)
    } catch {
      // skip an invalid record; the user can re-add it from the device
    }
  }
  return out
}

export function saveHardwareRecords(records: HardwareAccountRecord[]): void {
  secureSet(NAME, records)
}

/**
 * Change the list on a fresh read of storage, with nothing awaited between
 * the read and the write (withFreshSecure). Another window of the wallet may
 * have changed it since this one read it: built on this window's copy, an
 * add dropped an account that window had added, and a removal put back one
 * it had removed (audit 2026-12-16, r2storage-2). Resolves to the records
 * now held, or to null with nothing written when the wallet locked meanwhile.
 */
function changeRecords(
  change: (records: HardwareAccountRecord[]) => HardwareAccountRecord[],
): Promise<HardwareAccountRecord[] | null> {
  const session = storeSession()
  return withFreshSecure(NAME, () => {
    if (storeSession() !== session) return null
    const unread = unreadRecords()
    const next = change(loadHardwareRecords())
    const ids = new Set(next.map((r) => r.id))
    secureSet(NAME, [...next, ...unread.filter(([id]) => !ids.has(id)).map(([, r]) => r)])
    return next
  })
}

/**
 * Stored records this build can't read, exactly as stored, by id: another
 * build of the wallet wrote them (a Ledger account on a network this one
 * doesn't know, say). Never used here, and kept through every change here:
 * written back without them, an account added in a newer tab was dropped by
 * the next add or removal made in a tab still running this build (audit
 * 2026-12-16, r2storage-5). One with no id can't be told from rubbish and
 * goes; a record this build reads, or adds, with the same id stands in its
 * place.
 */
function unreadRecords(): [string, unknown][] {
  const raw = secureGet(NAME)
  if (!Array.isArray(raw)) return []
  const readable = new Set(loadHardwareRecords().map((r) => r.id))
  const out = new Map<string, unknown>()
  for (const r of raw) {
    const id = r !== null && typeof r === 'object' ? (r as { id?: unknown }).id : undefined
    if (typeof id !== 'string' || readable.has(id) || out.has(id)) continue
    try {
      hardwareAccount(r as HardwareAccountRecord)
    } catch {
      out.set(id, r)
    }
  }
  return [...out]
}

/** Add a record (one with the same id is replaced), on a fresh read of storage (changeRecords). */
export function addHardwareRecord(record: HardwareAccountRecord): Promise<HardwareAccountRecord[] | null> {
  return changeRecords((records) => [...records.filter((r) => r.id !== record.id), record])
}

/** Remove the record with this id, on a fresh read of storage (changeRecords). */
export function removeHardwareRecord(id: string): Promise<HardwareAccountRecord[] | null> {
  return changeRecords((records) => records.filter((r) => r.id !== id))
}

/** Be told when a re-read changes the list this window holds (another window stored one). Returns the unsubscribe. */
export function onHardwareRecordsChange(listener: () => void): () => void {
  return onSecureChange(NAME, listener)
}

/** Whether this build reads a stored entry as a Ledger account (hardwareAccount accepts it). */
function readsAsRecord(entry: unknown): boolean {
  try {
    hardwareAccount(entry as HardwareAccountRecord)
    return true
  } catch {
    return false
  }
}

/**
 * A stored list's entries by record id, in its order, as changeRecords keeps
 * them: one entry per id, a record this build reads standing in the place
 * of one it can't, and nothing for an entry with no id (which can't be told
 * from rubbish). Anything but a list holds none. The id is the account: the
 * chain and a digest of the key the device gave for that chain's account
 * path (hardwareRecordId), as the import's duplicate check has it.
 */
function entriesById(list: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (!Array.isArray(list)) return out
  for (const entry of list) {
    const id = entry !== null && typeof entry === 'object' ? (entry as { id?: unknown }).id : undefined
    if (typeof id !== 'string') continue
    if (!out.has(id)) out.set(id, entry)
    else if (!readsAsRecord(out.get(id)) && readsAsRecord(entry)) out.set(id, entry)
  }
  return out
}

/** The same JSON text (false for a value that has none). */
function sameText(a: unknown, b: unknown): boolean {
  try {
    const text = JSON.stringify(a)
    return text !== undefined && text === JSON.stringify(b)
  } catch {
    return false
  }
}

/**
 * A fresh copy of the list with this window's unsaved changes put back on
 * top: the secure store's merge for a window whose write storage refused
 * (quota full). Without it that window kept its own copy for good: it never
 * heard of an account another window added or removed, and its next add or
 * removal that landed erased that window's change (review of round 2,
 * 2026-12-16, r2rev-windows-2). `base` is what storage held when this
 * window last saw it, `mine` this window's copy, `fresh` what storage holds
 * now. By record id, which is the account (the chain and the key the
 * device gave). An account this window held then and holds now, both
 * copies records this build reads, is no change of this window's, even
 * when it was removed and added again (the copies differ by their import
 * time). An account storage removed since this window last read it stays
 * removed, whatever this window did with it: with only this window's
 * writes refused, the removal came later, as this window reads storage
 * before each change of its own (with both windows' refused at once,
 * nothing records which came first). Kept as a change of this window's, an
 * account it removed and added again, or added over a later build's copy
 * it couldn't read, came back after another window removed it, with this
 * window's next write that landed, in every window (final verification of
 * the repair of r2rev-windows-2, 2026-12-17, and of its fix). Otherwise
 * what this window added or changed goes in where storage holds no record
 * this build reads under its id, in the place of the entry with that id
 * (one this build can't read, even one written there since: a record this
 * window can load stands over a later build's copy, L6c) or after the
 * rest; where storage holds one, the account is stored already and the
 * stored copy stands, so this window's copy comes to match storage (kept
 * as it was, an account added in both windows differed here by its import
 * time alone, read as a change of this window's for good, and came back
 * after the other window removed it: verification of r2rev-windows-2,
 * 2026-12-16). What it removed goes, unless another window changed that
 * entry meanwhile (its change stands); everything else is as storage has
 * it, other windows' accounts and removals included, and the records this
 * build can't read. No id is held twice. A list in a shape this build
 * can't read (a later build's) stands exactly as stored. Pure, and it
 * never throws.
 */
export function mergeHardwareRecords(base: unknown, mine: unknown, fresh: unknown): unknown {
  if (fresh !== undefined && fresh !== null && !Array.isArray(fresh)) return fresh
  if (!Array.isArray(mine)) return fresh // nothing here this window could have changed
  const was = entriesById(base)
  const now = entriesById(mine)
  const theirs = entriesById(fresh)
  const out = new Map(theirs)
  for (const [id, entry] of now) {
    // unchanged here: the same entry, or the same account read both times (removed and added again)
    if (was.has(id) && (sameText(was.get(id), entry) || (readsAsRecord(was.get(id)) && readsAsRecord(entry)))) continue
    // removed there since this window last read storage, so after its own change: the removal stands
    if (was.has(id) && !theirs.has(id)) continue
    if (theirs.has(id) && readsAsRecord(theirs.get(id))) continue // stored already: the stored copy stands
    out.set(id, entry)
  }
  for (const [id, entry] of was) {
    if (now.has(id)) continue
    if (theirs.has(id) && sameText(theirs.get(id), entry)) out.delete(id) // removed here, unchanged there
  }
  return [...out.values()]
}

setSecureMerge(NAME, mergeHardwareRecords)
