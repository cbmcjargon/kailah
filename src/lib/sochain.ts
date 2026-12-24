// SoChain (Block.io's public API, https://sochain.com/api/v3): a source of
// Dogecoin's raw transactions ALONE, behind BlockCypher (2.9.1).
//
// Why: a Dogecoin coin is spent with its funding transaction's bytes (txbuild
// checks the amount it spends against them), and only BlockCypher served
// them, on a keyless allowance of about 100 requests an hour per IP. When it
// was spent, every Dogecoin send and swap stopped until the hour turned
// (2026-12-17, during the owner's first real swaps). Bitcore lists coins but
// has no raw endpoint.
//
// SoChain has none either, but its transaction answer names every field of
// the transaction's bytes: version and lock time; each input's prevout,
// scriptSig and sequence; each output's value and script. The wallet writes
// the legacy serialization from them (sochainTxBytes) and keeps it only if
// it hashes to the txid asked for (rawtxcache.ts), as it does BlockCypher's
// hex. One field wrong, by a lie or by the answer changing shape, and the
// bytes hash to something else and are refused: the answer is trusted for
// nothing.
//
// Measured 2026-12-17, keyless, from the wallet's three origins:
//   GET /transaction/DOGE/<txid> -> { status: "success", data: { hash,
//     version, locktime, inputs_n, outputs_n, inputs: [{ index,
//     previous_output: { hash, index } (null for a coinbase), scriptSig:
//     { hex }, sequence }], outputs: [{ index, value: "2146.74000000",
//     script: { hex } }] } }; 404 { status: "fail" } for an unknown txid.
//   Rebuilt bytes hashed to their txid for every transaction tried: a
//   coinbase, 1 to 11 inputs, 1 to 5 outputs, confirmed and unconfirmed
//   (scripts/fixtures/sochain-answers.json holds five, one of them still in
//   the mempool when recorded), and 83 of 83 in a
//   reliability probe, up to 90 KB (docs/doge-raw-sources.md).
//   2,500 lookups a UTC day per IP without a key (X-RateLimit-* headers;
//   past that, 429 until midnight UTC); six at once all answered.
//   Access-Control-Allow-Origin: * on answers and refusals alike.
// Terms (Block.io, effective 2026-11-25): keyless lookups are allowed, in
// one's own applications. (Blockchair's and Tatum's keyless tiers exclude
// commercial use, and the wallet's swaps earn a fee; docs/doge-raw-sources.md
// has the rest.)
// Privacy: it sees the funding txids it is asked about, and the IP, as
// BlockCypher does (PRIVACY.md).
//
// Rules (api.ts): a backup that serves getRawTxHex alone (rawOnly). The
// FailoverClient asks it nothing else, and asks it only once the providers
// before it have failed the request or are cooling down. Its 429 is final
// for the request (budgetLimited: the allowance is a day's): no retry inside
// it or above it. Requests to the host queue 250 ms apart, behind one gate
// per host as Bitcore's do (Bitcore's own gap is 330 ms).

import type {
  Balance,
  ChainConfig,
  ChainId,
  FeeOption,
  ProviderApi,
  ProviderSpec,
  RawTxInfo,
  Utxo,
  XpubApi,
} from './types'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import { cachedRawTx, rememberRawTx, txidOfRawHex } from './rawtxcache'

/** SoChain's name for each network the wallet could ask it about. */
const NETWORK: Partial<Record<ChainId, string>> = { doge: 'DOGE' }
const TXID = /^[0-9a-f]{64}$/
const HEX = /^(?:[0-9a-f]{2})*$/
/** A coin amount: whole coins and exactly 8 decimals ("2146.74000000"). */
const AMOUNT = /^(\d{1,11})\.(\d{8})$/
const U32 = 0xffffffff
/** Inputs or outputs past this are past any transaction the wallet signs with. */
const MAX_IO = 100_000

function malformed(what: string): Error {
  return new Error(`sochain returned a malformed ${what}`)
}

function u32(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > U32) throw malformed(what)
  return v
}

function hexOf(v: unknown, what: string): string {
  if (typeof v !== 'string' || !HEX.test(v)) throw malformed(what)
  return v
}

function le(value: bigint | number, bytes: number): number[] {
  const out: number[] = []
  let v = BigInt(value)
  for (let i = 0; i < bytes; i++) {
    out.push(Number(v & 0xffn))
    v >>= 8n
  }
  return out
}

/** Bitcoin's CompactSize. */
function varint(n: number): number[] {
  if (n < 0xfd) return [n]
  if (n <= 0xffff) return [0xfd, ...le(n, 2)]
  return [0xfe, ...le(n, 4)]
}

/** The list sorted by `index`, which must run 0, 1, 2… with none missing (the answer's count). */
function inOrder(list: unknown, count: unknown, what: string): Record<string, unknown>[] {
  if (!Array.isArray(list) || list.length > MAX_IO || count !== list.length) throw malformed(`${what} list`)
  const sorted = [...list].sort((a, b) => Number((a as { index?: unknown })?.index) - Number((b as { index?: unknown })?.index))
  sorted.forEach((x, i) => {
    if (x === null || typeof x !== 'object' || (x as { index?: unknown }).index !== i) throw malformed(`${what} list`)
  })
  return sorted as Record<string, unknown>[]
}

/**
 * The legacy serialization of the transaction SoChain's answer describes:
 * version, inputs (prevout, scriptSig, sequence), outputs (value, script),
 * lock time. Throws on anything not shaped like that. Says nothing about
 * whether it IS the transaction: the caller hashes it.
 */
export function sochainTxBytes(answer: unknown): Uint8Array {
  const t = (answer as { data?: unknown } | null)?.data as Record<string, unknown> | undefined
  if ((answer as { status?: unknown } | null)?.status !== 'success' || t === null || typeof t !== 'object') {
    throw malformed('transaction')
  }
  const version = t.version
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < -0x80000000 || version > U32) {
    throw malformed('version')
  }
  const out: number[] = [...le(version >>> 0, 4)]
  const inputs = inOrder(t.inputs, t.inputs_n, 'input')
  out.push(...varint(inputs.length))
  for (const i of inputs) {
    const prev = i.previous_output as { hash?: unknown; index?: unknown } | null | undefined
    if (prev === null) {
      out.push(...new Array<number>(32).fill(0), ...le(U32, 4)) // a coinbase
    } else {
      if (prev === undefined || typeof prev.hash !== 'string' || !TXID.test(prev.hash)) throw malformed('input')
      out.push(...hexToBytes(prev.hash).reverse(), ...le(u32(prev.index, 'input'), 4))
    }
    const sig = hexToBytes(hexOf((i.scriptSig as { hex?: unknown } | null | undefined)?.hex, 'input script'))
    out.push(...varint(sig.length), ...sig, ...le(u32(i.sequence, 'input sequence'), 4))
  }
  const outputs = inOrder(t.outputs, t.outputs_n, 'output')
  out.push(...varint(outputs.length))
  for (const o of outputs) {
    const m = typeof o.value === 'string' ? AMOUNT.exec(o.value) : null
    if (m === null) throw malformed('amount')
    const value = BigInt(m[1]!) * 100_000_000n + BigInt(m[2]!)
    if (value >= 1n << 63n) throw malformed('amount') // past what 8 bytes hold
    const script = hexToBytes(hexOf((o.script as { hex?: unknown } | null | undefined)?.hex, 'output script'))
    out.push(...le(value, 8), ...varint(script.length), ...script)
  }
  out.push(...le(u32(t.locktime, 'lock time'), 4))
  return Uint8Array.from(out)
}

/** The txid the bytes rebuilt from an answer hash to (check:health asks with it). */
export function sochainTxid(answer: unknown): string {
  return txidOfRawHex(bytesToHex(sochainTxBytes(answer)))
}

// One gate per host, as Bitcore's: concurrent requests take turns, and no turn
// waits longer than the gap, whatever the device's clock did.
const lastRequestAt = new Map<string, number>()
const queues = new Map<string, Promise<void>>()

function throttle(host: string, gapMs: number): Promise<void> {
  const turn = (queues.get(host) ?? Promise.resolve()).then(async () => {
    const wait = Math.min(gapMs, (lastRequestAt.get(host) ?? 0) + gapMs - Date.now())
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastRequestAt.set(host, Date.now())
  })
  queues.set(host, turn)
  return turn
}

export class SochainProvider implements ProviderApi {
  /** the gap between requests to the host (tests shorten it) */
  static requestGapMs = 250

  readonly providerName: string
  readonly xpub: XpubApi | undefined = undefined
  readonly rawOnly = true
  // a raw-transaction source is never a chain's regular provider
  readonly backupOnly = true
  readonly budgetLimited = true

  private readonly base: string
  private readonly host: string
  private readonly network: string

  constructor(spec: ProviderSpec, chain: ChainConfig) {
    const network = NETWORK[chain.id]
    if (network === undefined) throw new Error(`sochain: ${chain.name} isn't a network it is asked about`)
    this.providerName = spec.name
    this.base = spec.base
    this.host = new URL(spec.base).host
    this.network = network
  }

  async getRawTxHex(txid: string): Promise<string> {
    const id = txid.toLowerCase()
    if (!TXID.test(id)) throw new Error(`${this.providerName}: not a txid`)
    const kept = cachedRawTx(id)
    if (kept !== undefined) return kept
    await throttle(this.host, SochainProvider.requestGapMs)
    // Hard deadline so a host that hangs fails over in seconds. The browser
    // keeps no copy: the path names a coin of the wallet's (audit 2026-12-16,
    // r2storage-1).
    const signal =
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15_000) : undefined
    const res = await fetch(`${this.base}/transaction/${this.network}/${id}`, { signal, cache: 'no-store' })
    const text = await res.text()
    if (!res.ok) {
      throw Object.assign(
        new Error(`${this.providerName}: ${text.replace(/\s+/g, ' ').trim().slice(0, 120) || `HTTP ${res.status}`}`),
        res.status === 404 ? { notFound: true } : {},
        res.status === 429 ? { rateLimited: true } : {},
      )
    }
    let answer: unknown
    try {
      answer = JSON.parse(text)
    } catch {
      throw malformed('response')
    }
    const hex = bytesToHex(sochainTxBytes(answer))
    // used only if they are that transaction, and kept in memory: asked on a
    // scan's behalf (Bitcore's), it can't know which unlock asked, so the
    // scan keeps them on the device (rawtxcache.ts)
    if (!rememberRawTx(id, hex)) {
      throw new Error(`${this.providerName}: the transaction rebuilt from its answer is not ${id}`)
    }
    return hex
  }

  // Everything else belongs to the providers that list coins; the
  // FailoverClient never asks a raw-only source for it (ProviderApi.rawOnly).
  getAddressStats(): Promise<{ balance: Balance; txCount: number }> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }

  getAddressUtxos(): Promise<Utxo[]> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }

  getAddressTxs(): Promise<RawTxInfo[]> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }

  getTipHeight(): Promise<number> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }

  getFeeOptions(): Promise<FeeOption[]> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }

  broadcast(): Promise<string> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }

  txSeen(): Promise<boolean> {
    return Promise.reject(new Error(`${this.providerName} serves raw transactions only`))
  }
}
