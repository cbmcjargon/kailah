// Encrypted-at-rest store for the wallet's scan caches (address map, state
// snapshots, Dogecoin's verified funding transactions) and its records.
// Everything in the caches is public on-chain data, but together they
// reveal the wallet's full address set, balances and history to anyone who can
// read the device while it is LOCKED — and a forged snapshot could put an
// attacker's receive address on screen. So: AES-256-GCM under a key derived
// (HKDF-SHA256) from the BIP39 seed, which exists only while the wallet is
// unlocked. Locked device → ciphertext only. Tampering → authentication
// failure → the cache is simply treated as empty and a cold scan runs.
//
// Shape: a tiny key/value store with an in-memory mirror. unlock() decrypts
// the known blobs once (async); get/set are then synchronous for the scanner
// and the hydration path, and every set writes through as a fresh ciphertext.
// Before unlock (or under Node without a key) reads are empty and writes are
// dropped — nothing is ever persisted in the clear.
//
// Several unlocked windows of the wallet share the same storage. Each keeps
// its mirror current from the others' writes (the `storage` event), and the
// double-pay ledger re-reads its blob before every decision (refreshSecure),
// so one window can't overwrite or miss another's record (bug audit
// 2026-10-27, BM11). A re-read never undoes a write this window made while
// it was reading (review 2026-12-09). A window whose write storage refused
// still re-reads, and puts its own unsaved changes onto the fresh copy
// (setSecureMerge; review 2026-12-11). What a screen built from the mirror
// hears of a change a re-read brought in (onSecureChange): the Ledger list
// and the networks-shown choice were read once, at unlock, so a window
// went on showing, scanning and writing its own old copy (audit
// 2026-12-16, r2storage-2).

import { mnemonicToSeedSync } from '@scure/bip39'
import { base64 } from '@scure/base'

const PREFIX = 'kailah.sec.'
const KNOWN_NAMES = ['addrmap', 'statecache', 'pending', 'hwaccounts', 'netprefs', 'sentto', 'solhistory', 'contacts', 'xswaps', 'rawtxs'] as const
export type SecureName = (typeof KNOWN_NAMES)[number]

let aesKey: CryptoKey | null = null
/** Which wallet is unlocked (storeWallet), null while locked. */
let wallet: string | null = null
const mem = new Map<SecureName, unknown>()
const writes = new Map<SecureName, Promise<void>>()
/** This window's writes of each name, counted, so a re-read can tell one crossed it. */
const written = new Map<SecureName, number>()
/**
 * What storage held of each name as this window last saw it: the copy its
 * newest read found, or its newest write that landed. While a write is
 * unsaved, the mirror's differences from this are the changes storage lacks.
 */
const synced = new Map<SecureName, unknown>()

/** Puts this window's unsaved changes (`mine` against `base`) onto a fresh copy read from storage. */
export type SecureMerge = (base: unknown, mine: unknown, fresh: unknown) => unknown
const merges = new Map<SecureName, SecureMerge>()

/**
 * How a re-read of `name` treats a window whose newest write storage refused
 * (quota full). Without a merge the mirror stands, as it is newer than the
 * disk. With one, the window still reads storage and the merge puts its own
 * unsaved changes onto the fresh copy: kept as it was, the mirror hid every
 * other window's later writes, and this window's next write that landed
 * erased them (the double-pay ledger, review 2026-12-11; the contact book,
 * the Ledger list and the networks-shown choice register one too).
 */
export function setSecureMerge(name: SecureName, merge: SecureMerge): void {
  merges.set(name, merge)
}

const changeListeners = new Map<SecureName, Set<() => void>>()

/**
 * Be told when a re-read changes what this window holds of `name`: another
 * window of the wallet wrote it (its storage event re-reads it here), or a
 * re-read before a change found a newer copy. This window's own writes call
 * nothing: whoever wrote knows. Returns the unsubscribe.
 */
export function onSecureChange(name: SecureName, listener: () => void): () => void {
  const set = changeListeners.get(name) ?? new Set<() => void>()
  changeListeners.set(name, set)
  set.add(listener)
  return () => {
    set.delete(listener)
  }
}

function changed(name: SecureName, before: unknown): void {
  const listeners = changeListeners.get(name)
  if (listeners === undefined || listeners.size === 0) return
  if (JSON.stringify(before) === JSON.stringify(mem.get(name))) return
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      // a listener's failure is its own
    }
  }
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

async function deriveKey(mnemonic: string): Promise<{ key: CryptoKey; id: string }> {
  const seed = mnemonicToSeedSync(mnemonic.trim().toLowerCase().split(/\s+/).join(' '))
  try {
    const ikm = await crypto.subtle.importKey('raw', seed as BufferSource, 'HKDF', false, ['deriveKey', 'deriveBits'])
    const hkdf = (info: string) => ({
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new TextEncoder().encode('kailah-wallet cache salt'),
      info: new TextEncoder().encode(info),
    })
    const key = await crypto.subtle.deriveKey(hkdf('kailah cache key v1'), ikm, { name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ])
    // a name for the wallet, independent of the key (its own HKDF info)
    const id = base64.encode(new Uint8Array(await crypto.subtle.deriveBits(hkdf('kailah wallet name v1'), ikm, 128)))
    return { key, id }
  } finally {
    seed.fill(0)
  }
}

async function decryptBlob(key: CryptoKey, blob: string): Promise<unknown> {
  const [ivB64, ctB64] = blob.split('.')
  if (!ivB64 || !ctB64) throw new Error('bad blob')
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64.decode(ivB64) as BufferSource },
    key,
    base64.decode(ctB64) as BufferSource,
  )
  return JSON.parse(new TextDecoder().decode(pt)) as unknown
}

async function encryptBlob(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  )
  return `${base64.encode(iv)}.${base64.encode(new Uint8Array(ct))}`
}

/**
 * Which unlock this is: every unlock, lock and erase starts a new one.
 * Background work (a scan, a provider failover) takes it when it starts and
 * writes nothing once it has changed, so an erased wallet's scan can't put
 * its caches back, or its address map into the next wallet's store (bug
 * audit 2026-10-27, BL9).
 */
let session = 0

export function storeSession(): number {
  return session
}

/**
 * Which wallet the store is unlocked for: the same through a lock and unlock
 * of one wallet, different for another, null while locked. Unlike
 * storeSession, it survives a lock, so a broadcast that settles after the
 * user locked and unlocked still records its outcome, while one that settles
 * after an erase writes nothing into the next wallet (review 2026-12-09).
 * Derived from the seed apart from the cache key; memory only.
 */
export function storeWallet(): string | null {
  return wallet
}

/** Derive the cache key from the mnemonic and load every known blob. */
export async function unlockSecureStore(mnemonic: string): Promise<void> {
  session += 1
  const { key, id } = await deriveKey(mnemonic)
  mem.clear()
  synced.clear()
  const store = storage()
  for (const name of KNOWN_NAMES) {
    const blob = store?.getItem(PREFIX + name)
    if (!blob) continue
    try {
      const value = await decryptBlob(key, blob)
      mem.set(name, value)
      synced.set(name, value)
    } catch {
      // wrong key (another wallet's cache) or tampering: ignore, rebuild cold
    }
  }
  aesKey = key
  wallet = id
  listen(true)
}

/** Forget the key and the decrypted mirror; ciphertext stays on disk. */
export function lockSecureStore(): void {
  session += 1
  listen(false)
  aesKey = null
  wallet = null
  mem.clear()
  synced.clear()
  unsaved.clear()
}

/**
 * Names whose newest write never reached storage (quota full, storage
 * refusing writes): the mirror is newer than the disk. Re-read from the
 * disk alone, it was wiped, and the double-pay ledger forgot every attempt
 * for the rest of the session (review 2026-10-28). So a refresh keeps the
 * mirror, or, for a name with a merge (setSecureMerge), reads the disk and
 * merges this window's unsaved changes onto it.
 */
const unsaved = new Set<SecureName>()

function isKnownName(name: string): name is SecureName {
  return (KNOWN_NAMES as readonly string[]).includes(name)
}

/**
 * Re-read one blob from storage into the mirror: another window of the
 * wallet may have written it. This window's own write still in flight lands
 * first (otherwise the older blob on disk would overwrite it). A blob this
 * key can't open (another wallet's, or tampered) leaves the mirror as is.
 *
 * A write this window makes while the copy is decrypting is newer than the
 * copy: applied anyway, it undid the write in memory while the disk kept it
 * (an attempt's "failed" mark, and a refused Retry then said "Nothing was
 * sent"; review 2026-12-09). So the copy applies only if this window wrote
 * nothing meanwhile; otherwise the read starts over once that write lands,
 * a few times at most, and then the mirror (this window's newest) stands.
 * Likewise a copy another window replaced on disk while it was decrypting
 * is read again (review 2026-12-11).
 *
 * While this window's newest write of `name` is unsaved (storage refused
 * it), a name with a merge still reads storage, and the mirror becomes the
 * fresh copy with this window's unsaved changes put back on top
 * (setSecureMerge); a name without one keeps its mirror.
 */
export async function refreshSecure(name: SecureName): Promise<void> {
  await reread(name, () => undefined)
}

/**
 * Re-read one blob (as refreshSecure), then run `use` in the same turn the
 * fresh copy reached the mirror, with nothing awaited in between, and return
 * what it returns (a throw from `use` rejects). For a read-modify-write:
 * awaiting refreshSecure and then reading leaves a gap in which another
 * re-read (a storage event's) can put an older copy back (review 2026-12-11).
 */
export async function withFreshSecure<T>(name: SecureName, use: () => T): Promise<T> {
  return reread(name, use)
}

async function reread<T>(name: SecureName, use: () => T): Promise<T> {
  const key = aesKey
  const store = storage()
  if (key === null || store === null) return use()
  for (let tries = 0; tries < 3; tries++) {
    const count = written.get(name)
    await (writes.get(name) ?? Promise.resolve()).catch(() => undefined)
    if (aesKey !== key) return use()
    const merge = merges.get(name)
    if (unsaved.has(name) && merge === undefined) return use()
    if (written.get(name) !== count) continue
    let blob: string | null
    try {
      blob = store.getItem(PREFIX + name)
    } catch {
      return use()
    }
    let value: unknown
    if (blob !== null) {
      try {
        value = await decryptBlob(key, blob)
      } catch {
        return use() // not ours to read: keep the mirror
      }
      if (aesKey !== key) return use()
      if (written.get(name) !== count) continue
      // another window wrote while this copy was decrypting: read the newer one
      if (tries < 2 && currentBlob(store, name) !== blob) continue
    }
    // `unsaved` is current: every write issued before the count was taken
    // has settled, and one issued since would have moved the count
    const before = mem.get(name)
    if (unsaved.has(name) && merge !== undefined) mem.set(name, merge(synced.get(name), mem.get(name), value))
    else if (blob === null) mem.delete(name)
    else mem.set(name, value)
    if (blob === null) synced.delete(name)
    else synced.set(name, value)
    changed(name, before)
    return use()
  }
  return use()
}

function currentBlob(store: Storage, name: SecureName): string | null | undefined {
  try {
    return store.getItem(PREFIX + name)
  } catch {
    return undefined
  }
}

function onStorage(e: StorageEvent): void {
  if (e.key === null) {
    // storage was cleared in another window
    for (const name of KNOWN_NAMES) void refreshSecure(name)
    return
  }
  if (!e.key.startsWith(PREFIX)) return
  const name = e.key.slice(PREFIX.length)
  if (isKnownName(name)) void refreshSecure(name)
}

let listening = false
function listen(on: boolean): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  if (on && !listening) window.addEventListener('storage', onStorage)
  if (!on && listening) window.removeEventListener('storage', onStorage)
  listening = on
}

export function secureGet(name: SecureName): unknown {
  return mem.get(name)
}

/** Update the mirror now; persist the new ciphertext in the background. */
export function secureSet(name: SecureName, value: unknown): void {
  mem.set(name, value)
  written.set(name, (written.get(name) ?? 0) + 1)
  const key = aesKey
  const store = storage()
  if (key === null || store === null) return
  const prev = writes.get(name) ?? Promise.resolve()
  const next = prev
    .then(() => encryptBlob(key, value))
    .then((blob) => {
      // the key may have been dropped (lock) while encrypting — never write then
      if (aesKey !== key) return
      store.setItem(PREFIX + name, blob)
      unsaved.delete(name)
      synced.set(name, value)
    })
    .catch(() => {
      // quota / storage disabled — the cache is best-effort, the mirror stays
      if (aesKey === key) unsaved.add(name)
    })
  writes.set(name, next)
}

/**
 * Whether the newest write of this blob reached storage, once it has been
 * tried: false when the store is locked or the browser refused it (quota
 * full, storage disabled). The caches don't care, a rebuilt cache is the same
 * cache; the contact book does, because what it holds is the user's own.
 */
export async function securePersisted(name: SecureName): Promise<boolean> {
  const key = aesKey
  if (key === null || storage() === null) return false
  await (writes.get(name) ?? Promise.resolve()).catch(() => undefined)
  return aesKey === key && !unsaved.has(name)
}

export function secureRemove(name: SecureName): void {
  mem.delete(name)
  written.set(name, (written.get(name) ?? 0) + 1)
  unsaved.delete(name)
  synced.delete(name)
  try {
    storage()?.removeItem(PREFIX + name)
  } catch {
    // ignore
  }
}

/**
 * Erase: drop the key, the mirror, and every kailah.sec.* blob, a name this
 * build doesn't know included. Walking KNOWN_NAMES alone left the blobs of a
 * name a later build added: an erase in a tab still running this build, with
 * a newer one open beside it, kept that build's records on disk (audit
 * 2026-12-16, r2storage-5).
 */
export function clearSecureStore(): void {
  lockSecureStore()
  const store = storage()
  if (!store) return
  try {
    const keys = new Set<string>(KNOWN_NAMES.map((name) => PREFIX + name))
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key !== null && key.startsWith(PREFIX)) keys.add(key)
    }
    for (const key of keys) store.removeItem(key)
  } catch {
    // ignore
  }
}
