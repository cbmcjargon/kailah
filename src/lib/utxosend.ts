// Broadcasting a signed UTXO transaction (Bitcoin, Litecoin, Dogecoin) — the
// one path every send, Ledger send and Speed up goes through, so the
// double-pay ledger hears the same story from all three (bug audit
// 2026-10-27, BH1):
//   - the attempt is recorded BEFORE it goes out;
//   - a node's explicit refusal (it validated the bytes and said no) drops
//     the record: nothing was taken, and holding the user back 30 minutes
//     helped nobody. Not so for a Retry of an attempt whose answer was lost
//     (same bytes): "inputs missing or spent" is exactly what a node says
//     once the first try went through, so that record stays failed. Nor
//     for a refusal that followed another provider's network error, which
//     may have taken the bytes (review 2026-10-28);
//   - "already in the mempool / chain" is the network saying it HAS it:
//     that is a success;
//   - a success names the transaction: an answer with anything but this
//     transaction's own id (a maintenance page sent as a 200, say) is no
//     word on whether the network has it (review 2026-12-24);
//   - anything else (a timeout, a lost connection, a 5xx) leaves the record
//     marked failed: if the network shows it later, the next send says so;
//   - a Speed up that went out supersedes the transaction it replaces, whose
//     record would otherwise block sends for half an hour once the network
//     forgets the evicted original;
//   - what it writes after the broadcast belongs to the wallet it began
//     under: after an erase and another wallet's unlock, nothing is written
//     (review 2026-12-09);
//   - a form's try carries the form's gate (pending.ts LedgerGate): a try
//     another window recorded since the form's in-flight check refuses it
//     before anything is recorded or sent (AnotherTryRecorded; review
//     2026-12-11). A later try of bytes still on record is never refused by
//     one (pending.ts recordPending). The send form's Retry carries it too:
//     once the first try's record is gone (dropped unseen after half an
//     hour), a send recorded since may spend the same coins, and the Retry
//     could replace it (audit 2026-12-16, utxo-1). A swap's every try
//     carries the prepared swap's gate (xswap.ts sendOnce), which keeps it
//     in step with the swap's own records;
//   - a swap's deposit (`swap: true`) is recorded and held like any send, but
//     the address it pays is never written to the send log, whatever the
//     outcome. That address is the swap network's of the hour, not someone
//     the user chose to pay: logged, it would read "you've paid this address
//     before", be offered for naming as a contact, and silence the lookalike
//     warning for an address that rotates. The mark is taken from the option
//     or from the record of the same transaction id, so a retry that forgot
//     the option still logs nothing.

import type { ChainConfig, FailoverClient } from './types'
import {
  dropPending,
  LOCKED_BEFORE_SEND,
  markPendingFailed,
  markPendingSent,
  pendingUtxo,
  recordPending,
  type LedgerGate,
  type PendingUtxo,
} from './pending'
import { storeWallet, withFreshSecure } from './securestore'
import { recordSentTo } from './sentlog'

export type UtxoBroadcastOutcome = 'known' | 'rejected' | 'ambiguous'

const NO_ANSWER = /could not reach any provider|timed? ?out|abort|load failed|failed to fetch|networkerror/i
const KNOWN =
  /already (in (the )?(block ?chain|mempool)|known|exists)|txn-already-(in-mempool|known)|outputs already in utxo set|"code"\s*:\s*-27\b/i
const REJECTED =
  /sendrawtransaction RPC error|bad-txns|mandatory-script|non-mandatory-script|min(imum)? relay fee|insufficient fee|dust|txn-mempool-conflict|missing ?inputs|missingorspent|non-final|absurdly-high-fee|max-fee-exceeded|tx-size|too-long-mempool-chain|TX decode failed|decode failed|Error validating transaction|rate limited|too many requests/i

/** What a failed broadcast means for the record. Unrecognised failures count as "may have gone out". */
export function utxoBroadcastOutcome(err: unknown): UtxoBroadcastOutcome {
  if (err instanceof TypeError) return 'ambiguous'
  const msg = err instanceof Error ? err.message : String(err)
  if (NO_ANSWER.test(msg)) return 'ambiguous'
  if (KNOWN.test(msg)) return 'known'
  // a refusal from a later provider says nothing of the one that went quiet
  if ((err as { afterNetworkError?: unknown } | null)?.afterNetworkError === true) return 'ambiguous'
  if (REJECTED.test(msg)) return 'rejected'
  return 'ambiguous'
}

/**
 * An answer to a broadcast that doesn't hold this transaction's id. Its text
 * is the service's and is never shown, nor read for what it might mean.
 */
class AnswerWithoutId extends Error {
  constructor() {
    super("A data service answered, but not with this transaction's id, so the wallet can't tell whether the network has it.")
    this.name = 'AnswerWithoutId'
  }
}

/** A broadcast that did not go out cleanly. `definite`: the network refused it, so a new send is safe. */
export class UtxoBroadcastError extends Error {
  readonly definite: boolean
  constructor(message: string, definite: boolean) {
    super(message)
    this.name = 'UtxoBroadcastError'
    this.definite = definite
  }
}

/**
 * The total fee a node's BIP125 refusal says a replacement must beat ("…less
 * fees than conflicting txs; 0.00000564 < 0.00001046"), in smallest units;
 * null when the message isn't one. Exact decimal-string math. The number
 * may end a sentence: broadcastUtxo's own wording adds ". Nothing was
 * sent.", and refusing a trailing period hid the floor from Speed up
 * (review 2026-10-28); a longer number ("1.2.3", 13+ digits) still isn't one.
 */
export function replacementFloorFrom(message: string, decimals: number): bigint | null {
  const m = /less fees than conflicting txs;\s*[\d.]+\s*<\s*(\d{1,12})(?:\.(\d{1,12}))?(?!\d|\.\d)/i.exec(message)
  if (!m) return null
  const frac = (m[2] ?? '').padEnd(decimals, '0').slice(0, decimals)
  return BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt(frac === '' ? '0' : frac)
}

/**
 * Speed up's words for a replacement the network refused for its fee (the
 * floor read by replacementFloorFrom). Only a definite refusal of a first
 * try says nothing was sent: a later try of bytes handed out before may
 * have gone out (review of round 2, 2026-12-16).
 */
export function replacementFloorText(floor: bigint, unit: string, definite: boolean, chainName: string): string {
  return (
    `Other pending transactions depend on this payment, so the network requires a total fee above ` +
    `${floor.toString()} ${unit} to replace it. ` +
    (definite
      ? 'Nothing was sent.'
      : `The earlier try of this replacement may still have gone through, so new sends on ${chainName} wait until the wallet can tell.`)
  )
}

export async function broadcastUtxo(
  client: Pick<FailoverClient, 'broadcast'>,
  chain: ChainConfig,
  built: { txid: string; hex: string; toAddress: string },
  opts?: {
    replaces?: string
    account?: string
    swap?: true
    gate?: LedgerGate
    /**
     * The form handed these bytes out before and got no clear answer: a
     * later try even when their record has since left the ledger (another
     * window's check dropped it, unseen past its half hour). A refusal then
     * keeps it and never says "Nothing was sent": the first try may be out
     * (final review 2026-12-16).
     */
    laterTry?: boolean
  },
): Promise<string> {
  // a Retry of an attempt whose answer was lost: it stays failed until a
  // try goes out cleanly (re-recording it used to clear the flag). ANY
  // record of these bytes makes this a later try, flagged or not: the flag
  // in memory can be missing while the disk has it (review 2026-12-09), and
  // a refusal of a later try never means "Nothing was sent". Read from
  // storage: another window may hold the record. The same bytes are a
  // swap's deposit on every try, said again or not.
  const wallet = storeWallet()
  const { retry, swap } = await withFreshSecure('pending', () => {
    if (storeWallet() !== wallet) throw new Error(LOCKED_BEFORE_SEND)
    const same = pendingUtxo(chain.id).filter((p) => p.txid === built.txid)
    return {
      retry: same.length > 0 || opts?.laterTry === true,
      swap: opts?.swap === true || same.some((p) => p.swap === true),
    }
  })
  const entry: PendingUtxo = {
    kind: 'utxo',
    chainId: chain.id,
    txid: built.txid,
    to: built.toAddress,
    ts: Date.now(),
    ...(opts?.account !== undefined && { account: opts.account }),
    ...(swap && { swap: true as const }),
    ...(retry && { failed: true as const }),
  }
  await recordPending(entry, opts?.gate !== undefined ? { gate: opts.gate } : {})
  // the send log trusts an address paid, or maybe paid: never one the node
  // refused (bug audit 2026-10-27, BL19), and never a swap's vault
  const trust = () => {
    if (!swap) recordSentTo(chain.id, built.toAddress, wallet)
  }
  const supersede = async () => {
    if (opts?.replaces === undefined || storeWallet() !== wallet) return
    for (const p of pendingUtxo(chain.id)) if (p.txid === opts.replaces) await dropPending(p)
  }
  try {
    const answer: unknown = await client.broadcast(built.hex)
    if (typeof answer !== 'string' || answer.trim().toLowerCase() !== built.txid.toLowerCase()) throw new AnswerWithoutId()
    trust()
    await supersede()
    if (retry) await markPendingSent(entry)
    // The signed transaction's own id, never the data service's answer: a
    // hostile or broken host could put any text there, and the Sent and Fee
    // raised screens show it, copy it and link it (audit 2026-12-16, utxo-2;
    // the "already known" branch below already did this).
    return built.txid
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    const outcome = e instanceof AnswerWithoutId ? 'ambiguous' : utxoBroadcastOutcome(e)
    if (outcome === 'known') {
      trust()
      await supersede()
      if (retry) await markPendingSent(entry)
      return built.txid
    }
    if (outcome === 'rejected' && retry) {
      throw new UtxoBroadcastError(
        `The network refused this try: ${detail}. The first try may still have gone through, so new sends on ${chain.name} wait until the wallet can tell.`,
        false,
      )
    }
    if (outcome === 'rejected') {
      await dropPending(entry)
      throw new UtxoBroadcastError(`The network refused this transaction: ${detail}. Nothing was sent.`, true)
    }
    trust()
    await markPendingFailed(entry)
    throw new UtxoBroadcastError(detail, false)
  }
}
