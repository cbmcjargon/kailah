// Transaction validation + construction for Kailah Wallet.
//
// Contract (types.ts):
//   isValidAddress(addr: string, chain: ChainConfig): boolean
//   buildTx(args: BuildTxArgs): BuiltTx — throws Error with user-readable message
//
// Coin selection: largest-first accumulation until inputs cover amount + fee,
// with the fee re-estimated as inputs are added. Change returns to the wallet's
// own address; sub-dust change is folded into the fee.
//
// buildSwapTx (at the end of this file) is the one builder whose change does
// NOT go to a fresh change address: a swap's change returns to input 0's
// address, because that is where the swap network would send a refund.

import { Address, OutScript, Script, Transaction, p2pkh, p2wpkh } from '@scure/btc-signer'
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import { formatCoin as fmtCoin } from './format'
import { isValidAddress } from './utxoaddr'
import type {
  AccountState,
  AccountUtxo,
  BuildTxArgs,
  BuildTxArgsV2,
  BuiltSwapTx,
  BuiltTx,
  BumpArgs,
  ChainConfig,
  DecodedSwapTx,
  DerivedKey,
  PlannedInput,
  PlannedOutput,
  PrepareBumpArgs,
  PrepareTxArgsV2,
  PublicAddressKey,
  RawTxInfo,
  SwapTxArgs,
  UnsignedTx,
  Utxo,
} from './types'

/** txid of a raw transaction: double-SHA256, byte-reversed, hex */
function txidOfRawTx(rawTxHex: string): string {
  return bytesToHex(sha256(sha256(hexToBytes(rawTxHex))).reverse())
}

// ---------------------------------------------------------------------------
// Address validation: one implementation, in utxoaddr.ts, so the contact book
// can use it without loading this module.

export { isValidAddress }

/**
 * Dust is a property of the OUTPUT SCRIPT, not the chain: Bitcoin Core's
 * policy floor is 546 sat for p2pkh and 540 for p2sh, while chain.dustLimit
 * (294) is the p2wpkh figure. Sending 300 sat to a legacy address builds a
 * transaction every node rejects. DOGE's chain-wide limit dwarfs these, so
 * taking the larger of the two is right everywhere.
 *
 * Core's rule (GetDustThreshold): an output is dust when it is worth less than
 * the fee, at the dust relay fee, for its own bytes plus the input that would
 * spend it (148 bytes legacy, 67 vbytes segwit). These are those sizes; at
 * Bitcoin's 3,000 per kvB they give the figures above, and at Litecoin's
 * 30,000 ten times them (review 2026-12-09).
 */
const DUST_SPEND_BYTES: Record<string, bigint> = { pkh: 182n, sh: 180n, wpkh: 98n, wsh: 110n, tr: 110n }

function destinationDustLimit(chain: ChainConfig, address: string): bigint {
  let byScript = 0n
  try {
    const bytes = DUST_SPEND_BYTES[Address(chain.network).decode(address).type] ?? 0n
    byScript = (bytes * (chain.dustRelayFee ?? 3_000n)) / 1_000n
  } catch {
    // invalid address: validation elsewhere rejects it; chain limit applies
  }
  return byScript > chain.dustLimit ? byScript : chain.dustLimit
}

// ---------------------------------------------------------------------------
// The coin list, as it enters selection

const outpoint = (u: Utxo): string => `${u.txid}:${u.vout}`

/**
 * One outpoint is one coin. A list naming the same txid:vout twice (BlockCypher
 * joins a confirmed and an unconfirmed list) was signed as two inputs: every
 * node refuses that, so nothing was lost, but the fee and change shown were
 * wrong (review 2026-12-09). Copies that agree are one coin, unconfirmed if
 * any copy says so; `disputed` names the outpoints whose copies disagree on
 * the amount, the address or the funding bytes. A list with no repeat comes
 * back as it was, in its order.
 */
function oneCoinEach<U extends Utxo & { address?: string }>(utxos: readonly U[]): { coins: U[]; disputed: Set<string> } {
  const coins = new Map<string, U>()
  const disputed = new Set<string>()
  for (const u of utxos) {
    const at = outpoint(u)
    const seen = coins.get(at)
    if (seen === undefined) coins.set(at, u)
    else if (seen.value !== u.value || seen.address !== u.address || seen.rawTxHex !== u.rawTxHex) disputed.add(at)
    else if (u.confirmed === false && seen.confirmed !== false) coins.set(at, { ...seen, confirmed: false })
  }
  return { coins: [...coins.values()], disputed }
}

/** The coins to select from; a coin listed twice with different details is refused, since the wallet can't tell which is true. */
function coinsToSpend<U extends Utxo & { address?: string }>(chain: ChainConfig, utxos: readonly U[]): U[] {
  const { coins, disputed } = oneCoinEach(utxos)
  const [at] = disputed
  if (at !== undefined) {
    throw new Error(
      `The ${chain.name} data service listed the coin ${at} twice, with different details, so the wallet ` +
        `can't tell which is right. Nothing was signed. Try again in a moment.`,
    )
  }
  return coins
}

// ---------------------------------------------------------------------------
// Size / fee estimation (virtual bytes; legacy chains: vbytes === bytes)

/** output size in vB by destination script type */
const OUTPUT_VSIZE: Record<string, number> = {
  wpkh: 31, // 8 amount + 1 len + 22 script
  pkh: 34, //  8 + 1 + 25
  sh: 32, //   8 + 1 + 23
  tr: 43, //   8 + 1 + 34
  wsh: 43, //  8 + 1 + 34
}

// Integer math in half-vbytes so the segwit 10.5 vB overhead stays exact.
const SEGWIT_OVERHEAD_2 = 21 // 10.5 vB
const LEGACY_OVERHEAD_2 = 20 // 10 B
const SEGWIT_INPUT_2 = 136 // 68 vB (p2wpkh)
const LEGACY_INPUT_2 = 296 // 148 B (p2pkh)

function estimateVbytes(segwit: boolean, nInputs: number, outputSizes: number[]): number {
  let half = (segwit ? SEGWIT_OVERHEAD_2 : LEGACY_OVERHEAD_2)
  half += nInputs * (segwit ? SEGWIT_INPUT_2 : LEGACY_INPUT_2)
  for (const s of outputSizes) half += 2 * s
  return Math.ceil(half / 2)
}

/**
 * No run of the largest coins pays the amount and a fee with a change output.
 * A send with no change output needs less: this finds the SHORTEST run that
 * pays the amount and its own change-less fee (what is left over, less than a
 * change output would cost, goes to the fee), or, when none does, how much is
 * missing, measured against the run that would send the most. Trying only
 * every coin together refused a send fewer coins pay whenever a coin worth
 * less than the fee for its own input came last (address-poisoning dust of
 * 546 sat does from 9 sat/vB up), and named a shortfall that wasn't there
 * (audit 2026-12-16, utxo-4).
 */
function changelessRun(
  sorted: readonly Utxo[],
  amount: bigint,
  feeNoChange: (nInputs: number) => bigint,
): { count: number; fee: bigint; short: bigint } {
  let total = 0n
  let most: bigint | null = null
  for (let k = 1; k <= sorted.length; k++) {
    total += sorted[k - 1]!.value
    const sends = total - feeNoChange(k)
    if (sends >= amount) return { count: k, fee: total - amount, short: 0n }
    if (most === null || sends > most) most = sends
  }
  return { count: 0, fee: 0n, short: amount - (most ?? -feeNoChange(0)) }
}

// (Amount formatting for error messages uses the shared formatCoin — see imports.)

// ---------------------------------------------------------------------------
// buildTx

export function buildTx(args: BuildTxArgs): BuiltTx {
  const { chain, key, toAddress, feeRate, sendMax } = args

  if (!isValidAddress(toAddress, chain)) {
    throw new Error(`"${toAddress}" is not a valid ${chain.name} address.`)
  }
  const destType = Address(chain.network).decode(toAddress).type
  const destSize = OUTPUT_VSIZE[destType] ?? 43
  const segwit = chain.addressType === 'p2wpkh'
  const changeSize = segwit ? OUTPUT_VSIZE['wpkh']! : OUTPUT_VSIZE['pkh']!

  const feeFor = (nInputs: number, outputSizes: number[]): bigint =>
    BigInt(estimateVbytes(segwit, nInputs, outputSizes)) * feeRate

  const sorted = coinsToSpend(chain, args.utxos).sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
  const totalAvailable = sorted.reduce((acc, u) => acc + u.value, 0n)

  let selected: Utxo[]
  let sendAmount: bigint
  let fee: bigint
  let change = 0n

  if (sendMax) {
    // Sweep: every utxo, single output, amount = total - fee.
    selected = sorted
    fee = feeFor(selected.length, [destSize])
    sendAmount = totalAvailable - fee
    if (selected.length === 0 || sendAmount <= destinationDustLimit(chain, args.toAddress)) {
      throw new Error(
        `Balance is too small to send: after the network fee of ${fmtCoin(fee, chain.decimals)} ` +
          `${chain.ticker}, the remainder would be below the dust limit.`,
      )
    }
  } else {
    const amount = args.amount
    const dust = destinationDustLimit(chain, args.toAddress)
    if (amount < dust) {
      throw new Error(
        `Amount is below the dust limit: the minimum you can send to that address is ` +
          `${fmtCoin(dust, chain.decimals)} ${chain.ticker} (${dust} ${chain.unitName}).`,
      )
    }

    // Largest-first selection; fee re-estimated as each input is added,
    // assuming a destination output plus a change output.
    selected = []
    let total = 0n
    let covered = false
    for (const u of sorted) {
      selected.push(u)
      total += u.value
      if (total >= amount + feeFor(selected.length, [destSize, changeSize])) {
        covered = true
        break
      }
    }

    if (covered) {
      const feeWithChange = feeFor(selected.length, [destSize, changeSize])
      change = total - amount - feeWithChange
      if (change < chain.dustLimit) {
        // Sub-dust change: fold it into the fee, drop the change output.
        fee = total - amount
        change = 0n
      } else {
        fee = feeWithChange
      }
      sendAmount = amount
    } else {
      // Could not cover amount + fee-with-change. A change-less tx needs less:
      // the shortest run of coins that pays it (remainder folds into the fee),
      // otherwise report the shortfall (changelessRun).
      const run = changelessRun(selected, amount, (n) => feeFor(n, [destSize]))
      if (run.count > 0) {
        selected = selected.slice(0, run.count)
        fee = run.fee
        sendAmount = amount
      } else {
        throw new Error(
          `Insufficient funds: you need ${fmtCoin(run.short, chain.decimals)} ${chain.ticker} more ` +
            `to cover this amount plus the network fee.`,
        )
      }
    }
  }

  // -------------------------------------------------------------------------
  // Construct, sign, finalize

  const sequence = chain.id === 'doge' ? 0xffffffff : 0xfffffffd // RBF on BTC chains
  const tx = new Transaction({ version: chain.txVersion })

  for (const u of selected) {
    if (chain.addressType === 'p2wpkh') {
      tx.addInput({
        txid: u.txid,
        index: u.vout,
        sequence,
        witnessUtxo: { script: p2wpkh(key.publicKey, chain.network).script, amount: u.value },
      })
    } else {
      if (!u.rawTxHex) {
        throw new Error(
          `Cannot sign coin ${u.txid}:${u.vout}: the raw funding transaction is missing ` +
            `(required to sign ${chain.name} legacy inputs).`,
        )
      }
      // Fail fast if the API handed us hex for the wrong transaction —
      // btc-signer's addInput does not verify this, and a mismatch would
      // otherwise only surface as a rejected broadcast.
      if (txidOfRawTx(u.rawTxHex) !== u.txid) {
        throw new Error(
          `The ${chain.name} API returned mismatched transaction data for coin ` +
            `${u.txid}:${u.vout}. Try again in a moment.`,
        )
      }
      tx.addInput({ txid: u.txid, index: u.vout, sequence, nonWitnessUtxo: u.rawTxHex })
    }
  }

  tx.addOutputAddress(toAddress, sendAmount, chain.network)
  if (change > 0n) tx.addOutputAddress(key.address, change, chain.network)

  tx.sign(key.privateKey)
  tx.finalize()

  const actualFee = tx.fee // sum(inputs) - sum(outputs)
  if (actualFee !== fee) {
    throw new Error(`Internal error: fee mismatch (charged ${fee}, transaction pays ${actualFee}).`)
  }

  return {
    hex: tx.hex,
    txid: tx.id,
    amount: sendAmount,
    fee: actualFee,
    change,
    toAddress,
    vbytes: tx.vsize,
  }
}

// ---------------------------------------------------------------------------
// buildTxV2 — HD version of buildTx.
//
// Inputs are AccountUtxos, each signed with its OWN key (different addresses ⇒
// different keys), and change goes to a FRESH change address rather than an
// input address. Same largest-first coin selection, fee re-estimation and
// sub-dust change folding as buildTx. sendMax sweeps every utxo to toAddress.

/** Result of buildTxV2's coin selection, shared with the hardware path. */
interface CoinSelectionV2 {
  selected: AccountUtxo[]
  sendAmount: bigint
  fee: bigint
  change: bigint
  /** vsize contribution of the destination output */
  destSize: number
  /** vsize contribution of a change output */
  changeSize: number
}

/**
 * Validation + largest-first coin selection for buildTxV2 (and prepareTxV2,
 * so a hardware account selects exactly like a software one). Pure: no keys.
 *
 * `extraOutputSizes` (buildSwapTx's OP_RETURN) are outputs beyond the
 * destination and the change: they carry no value, so they only add to the
 * size every fee below is worked out from. Left out, nothing changes.
 */
function selectCoinsV2(
  args: Pick<BuildTxArgsV2, 'chain' | 'utxos' | 'toAddress' | 'amount' | 'feeRate' | 'sendMax'> & {
    /** vsize of each output beyond destination and change */
    extraOutputSizes?: number[]
  },
): CoinSelectionV2 {
  const { chain, toAddress, feeRate, sendMax } = args
  const extraOutputSizes = args.extraOutputSizes ?? []

  if (!isValidAddress(toAddress, chain)) {
    throw new Error(`"${toAddress}" is not a valid ${chain.name} address.`)
  }
  const destType = Address(chain.network).decode(toAddress).type
  const destSize = OUTPUT_VSIZE[destType] ?? 43
  const segwit = chain.addressType === 'p2wpkh'
  const changeSize = segwit ? OUTPUT_VSIZE['wpkh']! : OUTPUT_VSIZE['pkh']!

  const feeFor = (nInputs: number, outputSizes: number[]): bigint =>
    BigInt(estimateVbytes(segwit, nInputs, [...outputSizes, ...extraOutputSizes])) * feeRate

  const sorted = coinsToSpend(chain, args.utxos).sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
  const totalAvailable = sorted.reduce((acc, u) => acc + u.value, 0n)

  let selected: AccountUtxo[]
  let sendAmount: bigint
  let fee: bigint
  let change = 0n

  if (sendMax) {
    selected = sorted
    fee = feeFor(selected.length, [destSize])
    sendAmount = totalAvailable - fee
    if (selected.length === 0 || sendAmount <= destinationDustLimit(chain, args.toAddress)) {
      throw new Error(
        `Balance is too small to send: after the network fee of ${fmtCoin(fee, chain.decimals)} ` +
          `${chain.ticker}, the remainder would be below the dust limit.`,
      )
    }
  } else {
    const amount = args.amount
    const dust = destinationDustLimit(chain, args.toAddress)
    if (amount < dust) {
      throw new Error(
        `Amount is below the dust limit: the minimum you can send to that address is ` +
          `${fmtCoin(dust, chain.decimals)} ${chain.ticker} (${dust} ${chain.unitName}).`,
      )
    }

    selected = []
    let total = 0n
    let covered = false
    for (const u of sorted) {
      selected.push(u)
      total += u.value
      if (total >= amount + feeFor(selected.length, [destSize, changeSize])) {
        covered = true
        break
      }
    }

    if (covered) {
      const feeWithChange = feeFor(selected.length, [destSize, changeSize])
      change = total - amount - feeWithChange
      if (change < chain.dustLimit) {
        fee = total - amount
        change = 0n
      } else {
        fee = feeWithChange
      }
      sendAmount = amount
    } else {
      // the shortest run of coins that pays it with no change output (changelessRun)
      const run = changelessRun(selected, amount, (n) => feeFor(n, [destSize]))
      if (run.count > 0) {
        selected = selected.slice(0, run.count)
        fee = run.fee
        sendAmount = amount
      } else {
        throw new Error(
          `Insufficient funds: you need ${fmtCoin(run.short, chain.decimals)} ${chain.ticker} more ` +
            `to cover this amount plus the network fee.`,
        )
      }
    }
  }

  return { selected, sendAmount, fee, change, destSize, changeSize }
}

export function buildTxV2(args: BuildTxArgsV2): BuiltTx {
  const { chain, toAddress, changeAddress } = args
  const segwit = chain.addressType === 'p2wpkh'
  const { selected, sendAmount, fee, change } = selectCoinsV2(args)

  // Resolve the per-input signing keys once (each utxo may need a different key).
  const keys = selected.map((u) => args.keyFor(u))

  const sequence = chain.id === 'doge' ? 0xffffffff : 0xfffffffd // RBF on BTC/LTC
  const tx = new Transaction({ version: chain.txVersion })

  selected.forEach((u, i) => {
    const key = keys[i]!
    if (segwit) {
      // Real wrong-key guard: the script must be derived from the key, but the
      // key must actually own the utxo's on-chain address — otherwise the build
      // would "succeed" and every node would reject the broadcast.
      const derived = p2wpkh(key.publicKey, chain.network)
      if (derived.address !== u.address) {
        throw new Error(
          `Internal error: wrong key supplied for coin ${u.txid}:${u.vout} — refresh and try again.`,
        )
      }
      tx.addInput({
        txid: u.txid,
        index: u.vout,
        sequence,
        witnessUtxo: { script: derived.script, amount: u.value },
      })
    } else {
      if (!u.rawTxHex) {
        throw new Error(
          `Cannot sign coin ${u.txid}:${u.vout}: the raw funding transaction is missing ` +
            `(required to sign ${chain.name} legacy inputs).`,
        )
      }
      if (txidOfRawTx(u.rawTxHex) !== u.txid) {
        throw new Error(
          `The ${chain.name} API returned mismatched transaction data for coin ` +
            `${u.txid}:${u.vout}. Try again in a moment.`,
        )
      }
      tx.addInput({ txid: u.txid, index: u.vout, sequence, nonWitnessUtxo: u.rawTxHex })
    }
  })

  tx.addOutputAddress(toAddress, sendAmount, chain.network)
  if (change > 0n) tx.addOutputAddress(changeAddress, change, chain.network)

  // Sign each input with its own key (tx.sign would use one key for all).
  selected.forEach((u, i) => {
    const signed = tx.signIdx(keys[i]!.privateKey, i)
    if (!signed) {
      throw new Error(`Could not sign coin ${u.txid}:${u.vout}: wrong key supplied for this input.`)
    }
  })
  tx.finalize()

  const actualFee = tx.fee
  if (actualFee !== fee) {
    throw new Error(`Internal error: fee mismatch (charged ${fee}, transaction pays ${actualFee}).`)
  }

  return {
    hex: tx.hex,
    txid: tx.id,
    amount: sendAmount,
    fee: actualFee,
    change,
    toAddress,
    vbytes: tx.vsize,
  }
}

// ---------------------------------------------------------------------------
// Raw-byte verification for RBF bumps. A bump re-pays the original recipients
// from scratch, so their addresses and values — and the original fee that
// anchors the BIP125 floor — must come from bytes that hash to the claimed
// txid, never from provider JSON a lying host could rewrite.

const FROM_RAW_OPTS = {
  allowUnknownOutputs: true,
  allowUnknownInputs: true,
  disableScriptCheck: true,
} as const

function outputAddress(chain: ChainConfig, script: Uint8Array): string | null {
  try {
    return Address(chain.network).encode(OutScript.decode(script))
  } catch {
    return null
  }
}

export interface DecodedOriginalTx {
  inputs: { prevTxid: string; prevVout: number }[]
  outputs: { address: string | null; value: bigint }[]
  rbfSignaled: boolean
}

/** Parse a transaction's raw bytes and bind them to the claimed txid. */
export function decodeVerifiedTx(
  chain: ChainConfig,
  claimedTxid: string,
  rawTxHex: string,
): DecodedOriginalTx {
  const BAD = 'The transaction data the provider returned does not match this transaction.'
  let tx: Transaction
  try {
    tx = Transaction.fromRaw(hexToBytes(rawTxHex), FROM_RAW_OPTS)
  } catch {
    throw new Error(BAD)
  }
  // Transaction.id strips witnesses, so this binding is correct on segwit too.
  if (tx.id !== claimedTxid) throw new Error(BAD)
  const inputs: DecodedOriginalTx['inputs'] = []
  let rbfSignaled = false
  for (let i = 0; i < tx.inputsLength; i++) {
    const inp = tx.getInput(i)
    if (inp.txid === undefined || inp.index === undefined) throw new Error(BAD)
    if (typeof inp.sequence === 'number' && inp.sequence < 0xfffffffe) rbfSignaled = true
    inputs.push({
      // btc-signer keeps input txids in display order (its raw coder reverses on
      // the wire), so this is already the txid providers know — no reversal.
      prevTxid: bytesToHex(inp.txid),
      prevVout: inp.index,
    })
  }
  const outputs: DecodedOriginalTx['outputs'] = []
  for (let i = 0; i < tx.outputsLength; i++) {
    const o = tx.getOutput(i)
    if (o.amount === undefined || o.script === undefined) throw new Error(BAD)
    outputs.push({ address: outputAddress(chain, o.script), value: o.amount })
  }
  return { inputs, outputs, rbfSignaled }
}

/** Read output `vout` of a funding transaction, binding its bytes to prevTxid. */
export function verifiedPrevout(
  chain: ChainConfig,
  prevTxid: string,
  fundingRawHex: string,
  vout: number,
): { address: string | null; value: bigint } {
  const BAD = 'The funding transaction the provider returned does not match its id.'
  let tx: Transaction
  try {
    tx = Transaction.fromRaw(hexToBytes(fundingRawHex), FROM_RAW_OPTS)
  } catch {
    throw new Error(BAD)
  }
  if (tx.id !== prevTxid) throw new Error(BAD)
  if (vout >= tx.outputsLength) throw new Error(BAD)
  const o = tx.getOutput(vout)
  if (o.amount === undefined || o.script === undefined) throw new Error(BAD)
  return { address: outputAddress(chain, o.script), value: o.amount }
}

/**
 * Assemble the RawTxInfo a bump builds from entirely out of verified bytes:
 * outputs and outpoints from the transaction itself, input values/addresses
 * from each funding transaction, fee recomputed as inputs minus outputs.
 * height/time are display-only and may keep the provider's values.
 */
export function verifiedRawTxInfo(
  base: { txid: string; height: number | null; time: number | null },
  decoded: DecodedOriginalTx,
  prevoutFor: (prevTxid: string, vout: number) => { address: string | null; value: bigint },
): RawTxInfo {
  const inputs = decoded.inputs.map((inp) => {
    const prev = prevoutFor(inp.prevTxid, inp.prevVout)
    return { address: prev.address, value: prev.value, prevTxid: inp.prevTxid, prevVout: inp.prevVout }
  })
  const inTotal = inputs.reduce((s, i) => s + i.value, 0n)
  const outTotal = decoded.outputs.reduce((s, o) => s + o.value, 0n)
  const fee = inTotal - outTotal
  if (fee < 0n) {
    throw new Error('The verified transaction pays out more than it spends — refusing to use it.')
  }
  return {
    txid: base.txid,
    height: base.height,
    time: base.time,
    fee,
    inputs,
    outputs: decoded.outputs,
    rbfSignaled: decoded.rbfSignaled,
  }
}

// ---------------------------------------------------------------------------
// buildBump — BIP125 RBF replacement of a pending tx at a higher fee rate.
//
// Re-spends every original input, keeps the real recipient outputs at their
// original values, drops the original change, and recomputes change at the new
// rate. If the higher fee needs more than the recovered value, extra confirmed
// utxos are pulled in largest-first. The replacement must pay strictly more
// absolute fee AND a strictly higher fee rate than the original (rules 3 & 4).

interface BumpSpend<K extends { publicKey: Uint8Array }> {
  txid: string
  vout: number
  value: bigint
  key: K
  rawTxHex?: string
}

/** BumpArgs without the software key types, so the hardware path can plan too. */
interface BumpPlanArgs<K extends { publicKey: Uint8Array }> {
  chain: ChainConfig
  original: RawTxInfo
  ourAddresses: Set<string>
  keyFor: (address: string) => K | null
  originalUtxos: AccountUtxo[]
  extraUtxos: AccountUtxo[]
  extraKeyFor: (u: AccountUtxo) => K
  newFeeRate: bigint
  conflictExtraFees?: bigint
  absoluteFeeFloor?: bigint
}

interface BumpPlan<K extends { publicKey: Uint8Array }> {
  segwit: boolean
  sequence: number
  spends: BumpSpend<K>[]
  recipients: { address: string; value: bigint }[]
  recipientTotal: bigint
  fee: bigint
  change: bigint
  conflictExtra: bigint
}

/**
 * Coins a Speed up may add, from a FRESH scan: confirmed ones only (BIP125
 * rule 2: a replacement may not add unconfirmed inputs), never an output of
 * the transaction being replaced, and never a coin a pending transaction
 * already spends — a provider may still list it, and taking it would cancel
 * that payment (bug audit 2026-10-27, BH5).
 */
export function bumpExtraUtxos(state: Pick<AccountState, 'utxos' | 'rawTxs'>, replacing: string): AccountUtxo[] {
  const spentByPending = new Set(
    state.rawTxs.filter((r) => r.height === null).flatMap((r) => r.inputs.map((i) => `${i.prevTxid}:${i.prevVout}`)),
  )
  // a coin listed twice is one coin, unconfirmed if either copy says so; one
  // whose copies disagree is no coin to add (review 2026-12-09)
  const { coins, disputed } = oneCoinEach(state.utxos)
  return coins.filter(
    (u) =>
      u.txid !== replacing && u.confirmed !== false && !spentByPending.has(outpoint(u)) && !disputed.has(outpoint(u)),
  )
}

/**
 * Selection half of buildBump (also used by prepareBump): resolves every
 * original input's key, keeps the recipients, pulls extra confirmed utxos
 * largest-first if needed, and settles fee/change against every BIP125 floor.
 */
function planBump<K extends { publicKey: Uint8Array }>(args: BumpPlanArgs<K>): BumpPlan<K> {
  const { chain, original, ourAddresses, keyFor, originalUtxos, extraUtxos, extraKeyFor, newFeeRate } = args

  const CANT = "This transaction can't be sped up."

  // Preconditions: must signal replaceability, and we need the original fee to
  // prove the replacement pays strictly more (BIP125 rule 3).
  if (!original.rbfSignaled) throw new Error(CANT)
  if (original.fee === null) throw new Error(CANT)

  const segwit = chain.addressType === 'p2wpkh'
  const sequence = chain.id === 'doge' ? 0xffffffff : 0xfffffffd

  // Every original output must be reconstructable from its address.
  for (const o of original.outputs) {
    if (o.address === null) throw new Error(CANT)
  }

  // Resolve every original input to a spendable entry with its signing key.
  const baseSpends: BumpSpend<K>[] = []
  for (const inp of original.inputs) {
    if (inp.address === null || inp.prevTxid === null || inp.prevVout === null) throw new Error(CANT)
    const key = keyFor(inp.address)
    if (!key) throw new Error(CANT)
    const spend: BumpSpend<K> = { txid: inp.prevTxid, vout: inp.prevVout, value: inp.value, key }
    if (!segwit) {
      const match = originalUtxos.find((u) => u.txid === inp.prevTxid && u.vout === inp.prevVout)
      if (!match || !match.rawTxHex) throw new Error(CANT)
      spend.rawTxHex = match.rawTxHex
    }
    baseSpends.push(spend)
  }

  // Recipients = every output that isn't one of our own addresses (the original
  // change output, which IS ours, is dropped). Kept at their original values.
  const recipients = original.outputs.filter(
    (o) => !ourAddresses.has(o.address as string),
  ) as { address: string; value: bigint }[]
  const recipientSizes = recipients.map(
    (r) => OUTPUT_VSIZE[Address(chain.network).decode(r.address).type] ?? 43,
  )
  const recipientTotal = recipients.reduce((s, r) => s + r.value, 0n)

  const changeSize = segwit ? OUTPUT_VSIZE['wpkh']! : OUTPUT_VSIZE['pkh']!
  const feeFor = (nInputs: number, outputSizes: number[]): bigint =>
    BigInt(estimateVbytes(segwit, nInputs, outputSizes)) * newFeeRate

  // BIP125 rule 3 floor: the replacement must outbid the WHOLE conflicting
  // set — the original's fee, plus any unconfirmed transactions that spend
  // its outputs (theirs die too), plus the incremental relay fee for the
  // replacement's own size. A node-reported floor (absoluteFeeFloor) from a
  // prior rejection overrides everything when higher.
  const origFee = original.fee
  const conflictExtra = args.conflictExtraFees ?? 0n
  const floorFor = (nInputs: number): bigint => {
    const ruleFloor = origFee + conflictExtra + BigInt(estimateVbytes(segwit, nInputs, [...recipientSizes, changeSize]))
    return (args.absoluteFeeFloor ?? 0n) > ruleFloor ? args.absoluteFeeFloor! : ruleFloor
  }

  // Selection: original inputs are mandatory; add extra utxos largest-first
  // only if the fee outruns the value we recovered from the original. The
  // fee to cover is the rate's or the floor's, whichever is higher, at the
  // size with the inputs so far (bug audit 2026-10-27, BM25: covering the
  // rate alone stopped short of the floor and reported "not enough funds"
  // with a spare coin left).
  const extraSorted = coinsToSpend(chain, extraUtxos).sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
  const spends: BumpSpend<K>[] = [...baseSpends]
  let total = baseSpends.reduce((s, sp) => s + sp.value, 0n)

  const withChangeFee = (): bigint => {
    const atRate = feeFor(spends.length, [...recipientSizes, changeSize])
    const floor = floorFor(spends.length)
    return atRate > floor ? atRate : floor
  }

  let covered = total >= recipientTotal + withChangeFee()
  if (!covered) {
    for (const u of extraSorted) {
      const key = extraKeyFor(u)
      const sp: BumpSpend<K> = { txid: u.txid, vout: u.vout, value: u.value, key }
      if (!segwit) {
        if (!u.rawTxHex) {
          throw new Error(
            `Cannot sign coin ${u.txid}:${u.vout}: the raw funding transaction is missing ` +
              `(required to sign ${chain.name} legacy inputs).`,
          )
        }
        sp.rawTxHex = u.rawTxHex
      }
      spends.push(sp)
      total += u.value
      if (total >= recipientTotal + withChangeFee()) {
        covered = true
        break
      }
    }
  }

  const feeFloor = floorFor(spends.length)

  let fee: bigint
  let change = 0n
  const NEED_MORE = "There aren't enough funds to speed up this transaction at that fee rate."
  if (covered) {
    const feeWithChange = withChangeFee()
    change = total - recipientTotal - feeWithChange
    if (change < chain.dustLimit) {
      fee = total - recipientTotal
      change = 0n
      if (fee < feeFloor) throw new Error(NEED_MORE)
    } else {
      fee = feeWithChange
    }
  } else {
    const feeNoChange = feeFor(spends.length, recipientSizes)
    if (total >= recipientTotal + feeNoChange && total - recipientTotal > 0n) {
      fee = total - recipientTotal
      change = 0n
      if (fee < feeFloor) throw new Error(NEED_MORE)
    } else {
      throw new Error(NEED_MORE)
    }
  }

  return { segwit, sequence, spends, recipients, recipientTotal, fee, change, conflictExtra }
}

/**
 * BIP125 rules 3 & 4 plus the fee-rate ceiling for a replacement paying
 * `fee` at `vsize`. buildBump runs it on the signed size; the hardware path
 * runs it before signing on the size upper bound and again on the real size.
 */
export function assertBumpRules(
  chain: ChainConfig,
  original: RawTxInfo,
  conflictExtra: bigint,
  fee: bigint,
  vsize: number,
): void {
  if (original.fee === null) throw new Error("This transaction can't be sped up.")
  const segwit = chain.addressType === 'p2wpkh'
  // BIP125 rule 3 — the replacement must pay not just a higher absolute fee but
  // at least the original fee PLUS the incremental relay fee (1 sat/vB default)
  // times the new size, or nodes reject it. Without this term a marginal bump
  // passes the wallet's check and fails at broadcast with a raw node error.
  const oldFee = original.fee + conflictExtra
  if (fee < oldFee + BigInt(vsize)) {
    throw new Error(
      'That fee is only slightly higher — pick a larger increase so the network accepts the replacement.',
    )
  }
  // BIP125 rule 4 — a strictly higher fee rate than the transaction it
  // directly replaces: the original's OWN rate. Outside spenders' fees count
  // toward the absolute fee above, not here; dividing them by the original's
  // size asked ~15x the needed rate once an input was added (bug audit
  // 2026-10-27, BM26). Compare without float division:
  // newFee/newVsize > origFee/origVsize ⇔ newFee*origVsize > origFee*newVsize.
  const oldOutSizes = original.outputs.map(
    (o) => OUTPUT_VSIZE[Address(chain.network).decode(o.address as string).type] ?? 43,
  )
  const oldVsize = estimateVbytes(segwit, original.inputs.length, oldOutSizes)
  if (fee * BigInt(oldVsize) <= original.fee * BigInt(vsize)) {
    throw new Error("The new fee rate isn't higher than the original — choose a higher fee rate.")
  }
  // Hard ceiling mirroring the fee-API clamp: no combination of floors (the
  // original fee, conflict fees, a node-reported floor) may push the
  // replacement past this rate — a lying source could otherwise burn funds.
  const MAX_BUMP_FEE_RATE = 2000n
  if (fee > MAX_BUMP_FEE_RATE * BigInt(vsize)) {
    throw new Error(
      'The required replacement fee is unreasonably high — refusing to build this transaction.',
    )
  }
}

export function buildBump(args: BumpArgs): BuiltTx {
  const { chain, original, changeAddress } = args
  const { segwit, sequence, spends, recipients, recipientTotal, fee, change, conflictExtra } =
    planBump<DerivedKey>(args)

  // Build, sign (each input with its own key), finalize.
  const tx = new Transaction({ version: chain.txVersion })
  for (const sp of spends) {
    if (segwit) {
      tx.addInput({
        txid: sp.txid,
        index: sp.vout,
        sequence,
        witnessUtxo: { script: p2wpkh(sp.key.publicKey, chain.network).script, amount: sp.value },
      })
    } else {
      if (!sp.rawTxHex) {
        throw new Error(`Cannot sign coin ${sp.txid}:${sp.vout}: the raw funding transaction is missing.`)
      }
      if (txidOfRawTx(sp.rawTxHex) !== sp.txid) {
        throw new Error(`Mismatched transaction data for coin ${sp.txid}:${sp.vout}.`)
      }
      tx.addInput({ txid: sp.txid, index: sp.vout, sequence, nonWitnessUtxo: sp.rawTxHex })
    }
  }
  for (const r of recipients) tx.addOutputAddress(r.address, r.value, chain.network)
  if (change > 0n) tx.addOutputAddress(changeAddress, change, chain.network)

  spends.forEach((sp, i) => {
    const signed = tx.signIdx(sp.key.privateKey, i)
    if (!signed) throw new Error(`Could not sign coin ${sp.txid}:${sp.vout} while rebuilding the transaction.`)
  })
  tx.finalize()

  const actualFee = tx.fee
  if (actualFee !== fee) {
    throw new Error(`Internal error: fee mismatch (charged ${fee}, transaction pays ${actualFee}).`)
  }

  const newVsize = tx.vsize
  assertBumpRules(chain, original, conflictExtra, actualFee, newVsize)

  return {
    hex: tx.hex,
    txid: tx.id,
    amount: recipientTotal,
    fee: actualFee,
    change,
    toAddress: recipients.length > 0 ? recipients[0]!.address : changeAddress,
    vbytes: newVsize,
  }
}

// ---------------------------------------------------------------------------
// Hardware path (docs/hardware-signing.md §6): the same selection as
// buildTxV2/buildBump, stopped before signing. The result carries public keys
// and account positions only; hwsign.ts turns it into a device request and
// assembles the device's signatures into the broadcast bytes.

const HW_ONLY_SEGWIT = (chain: ChainConfig) =>
  `${chain.name} can't be signed by a hardware wallet in this version (native segwit only).`

function checkPublicKey(chain: ChainConfig, key: PublicAddressKey, coin: string): void {
  if (p2wpkh(key.publicKey, chain.network).address !== key.address) {
    throw new Error(`Internal error: wrong key supplied for ${coin} — refresh and try again.`)
  }
}

function plannedChange(key: PublicAddressKey, amount: bigint): PlannedOutput {
  // Only a change-branch output is marked as change: the device re-derives it
  // from that path to hide it. Anything else stays a displayed payment.
  return {
    address: key.address,
    amount,
    change: key.branch === 1 ? { publicKey: key.publicKey, branch: key.branch, index: key.index } : null,
  }
}

function outputVsize(chain: ChainConfig, address: string): number {
  return OUTPUT_VSIZE[Address(chain.network).decode(address).type] ?? 43
}

function checkBalanced(inputs: PlannedInput[], outputs: PlannedOutput[], fee: bigint): void {
  const inTotal = inputs.reduce((s, i) => s + i.value, 0n)
  const outTotal = outputs.reduce((s, o) => s + o.amount, 0n)
  if (inTotal - outTotal !== fee) {
    throw new Error(`Internal error: fee mismatch (charged ${fee}, transaction pays ${inTotal - outTotal}).`)
  }
}

/** buildTxV2, unsigned: same validation, selection, fee and change. */
export function prepareTxV2(args: PrepareTxArgsV2): UnsignedTx {
  const { chain, toAddress, change: changeKey } = args
  if (chain.addressType !== 'p2wpkh') throw new Error(HW_ONLY_SEGWIT(chain))
  const { selected, sendAmount, fee, change } = selectCoinsV2(args)

  const inputs: PlannedInput[] = selected.map((u) => {
    const key = args.keyFor(u)
    checkPublicKey(chain, key, `coin ${u.txid}:${u.vout}`)
    if (key.address !== u.address || key.branch !== u.branch || key.index !== u.index) {
      throw new Error(
        `Internal error: wrong key supplied for coin ${u.txid}:${u.vout} — refresh and try again.`,
      )
    }
    return {
      txid: u.txid,
      vout: u.vout,
      value: u.value,
      address: u.address,
      publicKey: key.publicKey,
      branch: u.branch,
      index: u.index,
    }
  })

  const outputs: PlannedOutput[] = [{ address: toAddress, amount: sendAmount, change: null }]
  if (change > 0n) {
    checkPublicKey(chain, changeKey, 'the change address')
    outputs.push(plannedChange(changeKey, change))
  }
  checkBalanced(inputs, outputs, fee)

  return {
    chain,
    version: chain.txVersion,
    lockTime: 0,
    sequence: chain.id === 'doge' ? 0xffffffff : 0xfffffffd,
    inputs,
    outputs,
    amount: sendAmount,
    fee,
    change,
    toAddress,
    vbytesEstimate: estimateVbytes(
      true,
      inputs.length,
      outputs.map((o) => outputVsize(chain, o.address)),
    ),
  }
}

/** buildBump, unsigned; BIP125 checks run on the size upper bound. */
export function prepareBump(args: PrepareBumpArgs): UnsignedTx {
  const { chain, original, change: changeKey } = args
  if (chain.addressType !== 'p2wpkh') throw new Error(HW_ONLY_SEGWIT(chain))
  const { sequence, spends, recipients, recipientTotal, fee, change, conflictExtra } =
    planBump<PublicAddressKey>(args)

  const inputs: PlannedInput[] = spends.map((sp) => {
    checkPublicKey(chain, sp.key, `coin ${sp.txid}:${sp.vout}`)
    return {
      txid: sp.txid,
      vout: sp.vout,
      value: sp.value,
      address: sp.key.address,
      publicKey: sp.key.publicKey,
      branch: sp.key.branch,
      index: sp.key.index,
    }
  })
  const outputs: PlannedOutput[] = recipients.map((r) => ({ address: r.address, amount: r.value, change: null }))
  if (change > 0n) {
    checkPublicKey(chain, changeKey, 'the change address')
    outputs.push(plannedChange(changeKey, change))
  }
  checkBalanced(inputs, outputs, fee)

  const vbytesEstimate = estimateVbytes(
    true,
    inputs.length,
    outputs.map((o) => outputVsize(chain, o.address)),
  )
  // Upper bound first: the signed size can only be smaller, which makes rules
  // 3 and 4 easier; assembleSigned re-runs this on the real size.
  assertBumpRules(chain, original, conflictExtra, fee, vbytesEstimate)

  return {
    chain,
    version: chain.txVersion,
    lockTime: 0,
    sequence,
    inputs,
    outputs,
    amount: recipientTotal,
    fee,
    change,
    toAddress: recipients.length > 0 ? recipients[0]!.address : changeKey.address,
    vbytesEstimate,
    bump: { original, conflictExtraFees: conflictExtra },
  }
}

// ---------------------------------------------------------------------------
// buildSwapTx — the deposit that starts a swap to another chain. xswap.ts
// decides the vault, the amount and the instruction; this builds, signs and
// checks the one transaction that carries them. Seed accounts on Bitcoin,
// Litecoin and Dogecoin; it returns SIGNED bytes, like buildTxV2 (prepareTxV2
// and prepareBump are the unsigned, hardware planners).
//
// The shape is the swap network's, read from its observer's source and its
// documentation on 2026-12-08:
//   output 0  the network's address (the vault), the exact amount. Only the
//             first output that pays a vault is credited;
//   output 1  change, when there is any above dust, to INPUT 0's ADDRESS;
//   last      one OP_RETURN of value 0 whose single push is the instruction:
//             printable ASCII (0x20-0x7E), 1 to 80 bytes. With any other
//             byte in it the network reads the instruction as empty, and
//             an empty one is matched against memo-less references by the
//             amount's last five digits: it could run someone else's
//             instruction, not just come back (evidence 2026-12-16).
// The network knows the sender only as the address of the coin input 0
// spends, and returns the coins there when a swap can't finish. So input 0's
// address is the refund address, and change goes back to it: the network's
// documentation requires that, although its code today would let change go
// elsewhere. This is the one exception to "change goes to the next unused
// change address". The builder proves the key that signs each input owns the
// coin's address, and on Dogecoin that the verified funding transaction pays
// that address the value the scan reported, in the one script the wallet
// itself would write for it (canonicalAddress). Only that script is read as
// the same address by every reader; for one that merely reads as it through
// a forgiving decoder, the wallet can't know which address, if any, the
// network would take as the sender.
//
// Also the network's: locktime 0 (a deposit whose locktime is above the block
// height is never seen, and never refunded) and few outputs (more than ten
// with value are ignored the same way). Ours:
//   - confirmed coins only: a swap funded by an unconfirmed payment dies with
//     it if that payment is replaced, and a swap is followed by one
//     transaction id;
//   - every coin once: a coin the list names twice is one coin (swapCoins);
//   - every sequence final, so history never offers Speed up for it (the
//     network acts on deposits only once mined, so signalling replace-by-fee
//     would buy nothing);
//   - a ceiling on the fee (maxFee): part of the rate can come from the
//     network's own figure;
//   - the vault must be the kind of address the network derives from its
//     keys: P2WPKH on Bitcoin and Litecoin, P2PKH on Dogecoin.
// Dogecoin relays it as it stands: one OP_RETURN per transaction, its script
// at most 83 bytes (80 of instruction), and a zero-value OP_RETURN is not
// dust there (Dogecoin Core's policy, read 2026-12-08).
//
// Before it returns, the builder decodes its own signed bytes and holds every
// input and output to what it meant (assertSwapTx): a transaction that pays
// another address, carries other words or has an output too many is never
// handed back. That decoder (decodeSwapTx) names an output's address only
// when the script is, byte for byte, the one the wallet writes for it.

/** Every input of a swap deposit: final, so the transaction doesn't signal replace-by-fee. */
const SWAP_SEQUENCE = 0xffffffff
const SWAP_MEMO_MAX = 80

/**
 * The address an output script pays, only when the script is, byte for byte,
 * the one script the wallet itself would write for that address; null for
 * anything else. outputAddress alone is not that test: the library's decoder
 * also reads a hash pushed the long way (OP_PUSHDATA1, 2 or 4 before the 20
 * bytes) as the ordinary address, and such bytes are not that payment. On
 * Bitcoin and Litecoin they are not a witness program at all: the coins
 * would sit in a script that needs no key. Swap paths only: the decoders an
 * ordinary send and Speed up use are left as they are.
 */
function canonicalAddress(chain: ChainConfig, script: Uint8Array): string | null {
  const address = outputAddress(chain, script)
  if (address === null) return null
  let canonical: Uint8Array
  try {
    canonical = OutScript.encode(Address(chain.network).decode(address))
  } catch {
    return null
  }
  if (canonical.length !== script.length) return null
  for (let i = 0; i < script.length; i++) if (canonical[i] !== script[i]) return null
  return address
}

/**
 * A swap's coin list with every coin (transaction id and output number) in it
 * once, in the order first listed. A data service can name one coin twice
 * (BlockCypher's answer is two lists joined, confirmed and unconfirmed), and
 * selection would then count its value twice and sign a transaction that
 * spends it twice, which every node refuses. A coin listed twice is one coin,
 * unconfirmed if ANY copy says so, the cautious reading. Copies that differ
 * in value, address or funding bytes can't both be true, so that list is
 * refused. buildSwapTx selects from this list and the review's check
 * (xswap.ts assertAsReviewed) reads the same one, so the two can't disagree
 * about which coins there are.
 */
export function swapCoins(utxos: AccountUtxo[]): AccountUtxo[] {
  const byOutpoint = new Map<string, AccountUtxo>()
  for (const u of utxos) {
    const id = `${u.txid}:${u.vout}`
    const seen = byOutpoint.get(id)
    if (seen === undefined) {
      byOutpoint.set(id, u)
      continue
    }
    if (seen.value !== u.value || seen.address !== u.address || seen.rawTxHex !== u.rawTxHex) {
      throw new Error('The list of your coins names one coin twice with different details. Refresh and try again.')
    }
    if (u.confirmed === false && seen.confirmed !== false) byOutpoint.set(id, { ...seen, confirmed: false })
  }
  return [...byOutpoint.values()]
}

function isPrintableAscii(byte: number): boolean {
  return byte >= 0x20 && byte <= 0x7e
}

/** The instruction as bytes; refuses anything but 1 to 80 printable ASCII characters. */
function swapMemoBytes(memo: string): Uint8Array {
  const BAD = "Internal error: a swap's note to the swap network must be 1 to 80 plain characters — refresh and try again."
  if (typeof memo !== 'string' || memo.length < 1 || memo.length > SWAP_MEMO_MAX) throw new Error(BAD)
  const bytes = new Uint8Array(memo.length)
  for (let i = 0; i < memo.length; i++) {
    const c = memo.charCodeAt(i)
    if (!isPrintableAscii(c)) throw new Error(BAD)
    bytes[i] = c
  }
  return bytes
}

/**
 * The instruction a zero-value OP_RETURN output carries, read byte by byte
 * (not through the library's script coder, which wrote it): OP_RETURN, then
 * ONE push of 1 to 80 printable ASCII bytes, pushed the short way (a direct
 * push up to 75 bytes, OP_PUSHDATA1 above), and nothing after it. Anything
 * else is null.
 */
function swapMemoOf(script: Uint8Array, value: bigint): string | null {
  if (value !== 0n || script.length < 3 || script[0] !== 0x6a) return null
  const op = script[1]!
  let data: Uint8Array
  if (op >= 1 && op <= 75) {
    data = script.subarray(2)
    if (data.length !== op) return null
  } else if (op === 0x4c) {
    data = script.subarray(3)
    if (data.length !== script[2]! || data.length <= 75) return null
  } else {
    return null
  }
  if (data.length > SWAP_MEMO_MAX) return null
  let text = ''
  for (const b of data) {
    if (!isPrintableAscii(b)) return null
    text += String.fromCharCode(b)
  }
  return text
}

/**
 * What raw transaction bytes say, read as a swap deposit: output 0 as the
 * vault, the last output as the instruction, and (of exactly three outputs)
 * the middle one as change. The vault's and the change's address are read
 * strictly (canonicalAddress): null unless the script is exactly the one the
 * wallet writes for that address. Parses only: nothing is compared with a
 * plan and no signature is checked. Throws when the bytes are not a
 * transaction.
 */
export function decodeSwapTx(chain: ChainConfig, hex: string): DecodedSwapTx {
  const BAD = 'These bytes are not a transaction the wallet can read.'
  let tx: Transaction
  try {
    tx = Transaction.fromRaw(hexToBytes(hex), FROM_RAW_OPTS)
  } catch {
    throw new Error(BAD)
  }
  const inputs: DecodedSwapTx['inputs'] = []
  for (let i = 0; i < tx.inputsLength; i++) {
    const inp = tx.getInput(i)
    if (inp.txid === undefined || inp.index === undefined || typeof inp.sequence !== 'number') throw new Error(BAD)
    // display order, as in decodeVerifiedTx
    inputs.push({ prevTxid: bytesToHex(inp.txid), prevVout: inp.index, sequence: inp.sequence })
  }
  const outputs: { script: Uint8Array; value: bigint }[] = []
  for (let i = 0; i < tx.outputsLength; i++) {
    const o = tx.getOutput(i)
    if (o.amount === undefined || o.script === undefined) throw new Error(BAD)
    outputs.push({ script: o.script, value: o.amount })
  }
  const first = outputs[0]
  const last = outputs[outputs.length - 1]
  if (first === undefined || last === undefined) throw new Error(BAD)
  const middle = outputs.length === 3 ? outputs[1]! : null
  return {
    txid: tx.id,
    version: tx.version,
    locktime: tx.lockTime,
    inputs,
    vault: { address: canonicalAddress(chain, first.script), value: first.value },
    change: middle === null ? null : { address: canonicalAddress(chain, middle.script), value: middle.value },
    // an output besides vault, change and instruction is not a swap's: say so
    // by reading no instruction, so a caller that forgets to count the
    // outputs still can't take such a transaction for the one it planned
    memo: outputs.length === 2 || outputs.length === 3 ? swapMemoOf(last.script, last.value) : null,
    outputCount: outputs.length,
  }
}

/**
 * Hold a swap deposit's BYTES to what was meant, field by field: its id, the
 * version, locktime 0, the coins spent in order with final sequences, the
 * vault and the exact amount at output 0, change (if any) at the refund
 * address and nowhere else, the instruction character for character, and no
 * other output. buildSwapTx runs it on what it signed; it throws on the
 * first difference.
 */
export function assertSwapTx(
  chain: ChainConfig,
  hex: string,
  want: {
    txid: string
    inputs: { txid: string; vout: number }[]
    vaultAddress: string
    amount: bigint
    refundAddress: string
    /** 0n: no change output at all */
    change: bigint
    memo: string
  },
): void {
  const differs = (what: string): never => {
    throw new Error(
      `Internal error: the swap transaction that was built is not the one that was planned (${what}). Nothing was sent.`,
    )
  }
  let d: DecodedSwapTx
  try {
    d = decodeSwapTx(chain, hex)
  } catch {
    return differs('unreadable')
  }
  if (d.txid !== want.txid) differs('id')
  if (d.version !== chain.txVersion) differs('version')
  if (d.locktime !== 0) differs('locktime')
  if (want.inputs.length === 0 || d.inputs.length !== want.inputs.length) differs('coins spent')
  d.inputs.forEach((inp, i) => {
    const w = want.inputs[i]!
    if (inp.prevTxid !== w.txid || inp.prevVout !== w.vout) differs('coins spent')
    if (inp.sequence !== SWAP_SEQUENCE) differs('sequence')
  })
  if (d.outputCount !== (want.change > 0n ? 3 : 2)) differs('outputs')
  if (d.vault.address !== want.vaultAddress || d.vault.value !== want.amount) differs('payment')
  if (want.change > 0n) {
    if (d.change === null || d.change.address !== want.refundAddress || d.change.value !== want.change) differs('change')
  } else if (d.change !== null) {
    differs('change')
  }
  if (d.memo === null || d.memo !== want.memo) differs('note to the swap network')
}

export function buildSwapTx(args: SwapTxArgs): BuiltSwapTx {
  const { chain, vaultAddress, amount, memo, feeRate, maxFee } = args
  if (!chain.mainnet) throw new Error(`Swaps aren't available on ${chain.name}.`)
  const segwit = chain.addressType === 'p2wpkh'
  const memoBytes = swapMemoBytes(memo)
  if (feeRate < 1n) {
    throw new Error('Internal error: a swap needs a network fee rate — refresh and try again.')
  }
  // The network derives its vaults' addresses from their keys, one kind per
  // chain. Coins sent to any other kind of address would not be a deposit.
  if (
    !isValidAddress(vaultAddress, chain) ||
    Address(chain.network).decode(vaultAddress).type !== (segwit ? 'wpkh' : 'pkh')
  ) {
    throw new Error(
      `Internal error: "${vaultAddress}" is not an address the swap network uses on ${chain.name} — refresh and try again.`,
    )
  }

  const memoScript = Script.encode(['RETURN', memoBytes])
  // 8 amount + 1 length + script, as OUTPUT_VSIZE counts the others
  const memoSize = 8 + 1 + memoScript.length
  const pick = { chain, toAddress: vaultAddress, amount, feeRate, extraOutputSizes: [memoSize] }

  // Every coin once, then confirmed coins only: the test bumpExtraUtxos
  // applies (a coin whose provider didn't say counts as confirmed, as it does
  // there).
  const all = swapCoins(args.utxos)
  const confirmed = all.filter((u) => u.confirmed !== false)
  let selection: CoinSelectionV2
  try {
    selection = selectCoinsV2({ ...pick, utxos: confirmed })
  } catch (e) {
    if (confirmed.length === all.length) throw e
    // Short of confirmed coins. If the whole balance is short too, this
    // throws that refusal, measured on everything the wallet holds.
    selectCoinsV2({ ...pick, utxos: all })
    const ready = confirmed.reduce((acc, u) => acc + u.value, 0n)
    throw new Error(
      `Some of your coins are still confirming, and a swap can only spend confirmed coins ` +
        `(${fmtCoin(ready, chain.decimals)} ${chain.ticker} so far). Swap less, or try again in a few minutes.`,
    )
  }
  const { selected, sendAmount, fee, change } = selection
  if (sendAmount !== amount) {
    throw new Error(`Internal error: amount mismatch (asked ${amount}, selected ${sendAmount}).`)
  }
  if (fee > maxFee) {
    // Say why, because the two causes need different advice. When the same
    // swap from ONE coin would fit under the ceiling, it is the number of
    // coins this one takes that costs too much: a larger amount would only
    // spend more of them at the same cost each, and combining them is what
    // helps. Otherwise the amount is too small for the fee whatever it
    // spends. "When fees are lower" is offered only where the rate moves:
    // Dogecoin's is fixed, so its fee is the same on any day.
    const opening =
      `The network fee for this swap would be ${fmtCoin(fee, chain.decimals)} ${chain.ticker}, more than the ` +
      `${fmtCoin(maxFee, chain.decimals)} ${chain.ticker} a swap of this size may pay.`
    const ending = chain.fixedFeeRate === undefined ? ', or try again when fees are lower.' : '.'
    // one coin in; the vault, the change and the instruction out
    const lean = BigInt(estimateVbytes(segwit, 1, [selection.destSize, selection.changeSize, memoSize])) * feeRate
    if (selected.length > 1 && lean <= maxFee) {
      throw new Error(
        `${opening} It is that high because the swap would spend ${selected.length} of your coins. ` +
          `Combine them first (send your whole balance to one of your own addresses; that send pays a ` +
          `network fee of its own), then swap${ending}`,
      )
    }
    throw new Error(`${opening} Swap a larger amount${ending}`)
  }

  // Input 0 is the largest confirmed coin (largest-first selection). The
  // network refunds to its address, and change returns there.
  const refundAddress = selected[0]!.address
  if (selected.some((u) => u.address === vaultAddress)) {
    throw new Error("Internal error: the swap network's address is one of this wallet's own — refresh and try again.")
  }

  const keys = selected.map((u) => args.keyFor(u))
  const sequence = SWAP_SEQUENCE
  const tx = new Transaction({ version: chain.txVersion, allowUnknownOutputs: true })

  selected.forEach((u, i) => {
    const key = keys[i]!
    const WRONG_KEY = `Internal error: wrong key supplied for coin ${u.txid}:${u.vout} — refresh and try again.`
    if (segwit) {
      // as buildTxV2: the key must own the coin's address
      const derived = p2wpkh(key.publicKey, chain.network)
      if (derived.address !== u.address) throw new Error(WRONG_KEY)
      tx.addInput({
        txid: u.txid,
        index: u.vout,
        sequence,
        witnessUtxo: { script: derived.script, amount: u.value },
      })
    } else {
      // buildTxV2 leaves a wrong legacy key to the signature. Here the
      // address matters before any signature: input 0's is where a refund
      // goes, so the key must own it...
      if (p2pkh(key.publicKey, chain.network).address !== u.address) throw new Error(WRONG_KEY)
      if (!u.rawTxHex) {
        throw new Error(
          `Cannot sign coin ${u.txid}:${u.vout}: the raw funding transaction is missing ` +
            `(required to sign ${chain.name} legacy inputs).`,
        )
      }
      const MISMATCH =
        `The ${chain.name} API returned mismatched transaction data for coin ` +
        `${u.txid}:${u.vout}. Try again in a moment.`
      if (txidOfRawTx(u.rawTxHex) !== u.txid) {
        throw new Error(MISMATCH)
      }
      // ...and the funding transaction's own bytes must pay that address the
      // value the scan reported: the network reads the sender from them.
      const funded = verifiedPrevout(chain, u.txid, u.rawTxHex, u.vout)
      if (funded.address !== u.address || funded.value !== u.value) throw new Error(MISMATCH)
      // verifiedPrevout reads the address through the forgiving decoder (it
      // serves Speed up too, and stays as it is). A refund needs more: the
      // funding output must be the ordinary script for that address, exactly,
      // the one script every reader takes for it.
      const fundedScript = Transaction.fromRaw(hexToBytes(u.rawTxHex), FROM_RAW_OPTS).getOutput(u.vout).script
      if (fundedScript === undefined || canonicalAddress(chain, fundedScript) !== u.address) throw new Error(MISMATCH)
      tx.addInput({ txid: u.txid, index: u.vout, sequence, nonWitnessUtxo: u.rawTxHex })
    }
  })

  tx.addOutputAddress(vaultAddress, amount, chain.network)
  if (change > 0n) tx.addOutputAddress(refundAddress, change, chain.network)
  tx.addOutput({ script: memoScript, amount: 0n })

  selected.forEach((u, i) => {
    let signed = false
    try {
      signed = tx.signIdx(keys[i]!.privateKey, i)
    } catch {
      // the library throws when the private key isn't the public key's
    }
    if (!signed) {
      throw new Error(`Could not sign coin ${u.txid}:${u.vout}: wrong key supplied for this input.`)
    }
  })
  tx.finalize()

  const actualFee = tx.fee
  if (actualFee !== fee) {
    throw new Error(`Internal error: fee mismatch (charged ${fee}, transaction pays ${actualFee}).`)
  }

  const hex = tx.hex
  assertSwapTx(chain, hex, {
    txid: tx.id,
    inputs: selected.map((u) => ({ txid: u.txid, vout: u.vout })),
    vaultAddress,
    amount,
    refundAddress,
    change,
    memo,
  })

  return {
    hex,
    txid: tx.id,
    amount,
    fee: actualFee,
    change,
    toAddress: vaultAddress,
    vbytes: tx.vsize,
    refundAddress,
    memo,
  }
}
