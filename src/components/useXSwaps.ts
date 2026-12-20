// React's view of the swap records (lib/xswaplog.ts): components re-read them
// when this window writes one, and on the next render after a lock, an unlock
// or a re-read from storage (another window's write).
//
// Light on purpose, like the module it reads: Activity rows and the dashboard
// load it with the unlocked wallet, so nothing here may reach lib/xswap.ts
// (the module that calls the swap network).
//
// Records are DISPLAY state. What these hooks return names a row and shows a
// swap's progress; it never makes an address trusted and never feeds a send.
import { useMemo, useSyncExternalStore } from 'react'
import type { XSwapRecord } from '../lib/xswaplog'
import { findXSwap, followedXSwaps, onXSwapsChange, xswaps, xswapsRevision } from '../lib/xswaplog'
import { xswapAsset } from '../lib/xswapcfg'

// The revision is the dependency: it changes exactly when a read would differ.
function useXSwapsRevision(): number {
  return useSyncExternalStore(onXSwapsChange, xswapsRevision, xswapsRevision)
}

/** The swap this transaction SENT (its deposit on `chainId`), if it was one. */
export function useXSwap(chainId: string, txid: string): XSwapRecord | undefined {
  const revision = useXSwapsRevision()
  return useMemo(() => findXSwap(chainId, txid), [revision, chainId, txid])
}

/**
 * The swap this transaction came back FROM, on a Bitcoin-style network: its
 * refund on the chain the swap was sent from ('refund'), or its payout on the
 * chain it was to arrive on ('payout'). The ids are the swap network's word,
 * written in capitals there, so they are compared without case, which is right
 * for these chains' hex ids only: a payout on any other kind of network is
 * never matched here.
 */
export function useXSwapByOut(
  chainId: string,
  txid: string,
): { record: XSwapRecord; kind: 'payout' | 'refund' } | undefined {
  const revision = useXSwapsRevision()
  return useMemo(() => {
    const id = txid.toLowerCase()
    if (id === '') return undefined
    for (const record of xswaps()) {
      if (record.from === chainId && record.refundId !== undefined && record.refundId.toLowerCase() === id) {
        return { record, kind: 'refund' as const }
      }
      if (record.outId === undefined || record.outId.toLowerCase() !== id) continue
      const to = xswapAsset(record.to)
      if (to !== undefined && to.kind === 'utxo' && to.network === chainId) return { record, kind: 'payout' as const }
    }
    return undefined
  }, [revision, chainId, txid])
}

/**
 * The swaps the status check still asks about, newest first: every unfinished
 * one, and one that couldn't be found or paid nothing until a later check has
 * confirmed that ending (xswaplog.ts followedXSwaps). The list is a new one
 * after every write and every re-read from storage, changed or not: an effect
 * that depends on it must go by what it holds.
 */
export function useFollowedXSwaps(): XSwapRecord[] {
  const revision = useXSwapsRevision()
  return useMemo(() => followedXSwaps(), [revision])
}
