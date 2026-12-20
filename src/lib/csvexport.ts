// CSV export of transaction history for Kailah Wallet.
//
// Contract (types.ts):
//   txsToCsv(chain: ChainConfig, txs: TxSummary[]): string
//   csvExportHint(networks: string[], covers: readonly string[]): string
//   csvExportScope(covers: readonly string[]): string
//
// The file holds the Bitcoin-family networks' history only (App.tsx
// handleExportCsv reads chainsForMode and the Ledger accounts): 0x, Solana
// and TRON activity is not in it. Exporting those too is a feature of its
// own; until then Settings says so (audit 2026-12-16, r2journeys-3).
//
// RFC-4180 output: fields containing a comma, double-quote, CR or LF are wrapped
// in double-quotes with embedded quotes doubled. Amounts are exact signed coin
// strings (formatCoin). Deterministic — the row order is whatever caller passes.
//
// The payment that started a cross-chain swap is typed "swap", by the
// wallet's own record of it (xswaplog.ts, read at the moment of export), and
// its counterparty says what it was a swap to instead of giving the address
// it paid: that is the swap network's address of the hour, and a plain
// payment to an address copied from this file would carry no note for the
// swap network and be lost. The transaction id is still there to look it up.
// What the swap network paid or returned stays an ordinary "in" row: its id
// is known only on the swap network's word, which is no ground for rewriting
// a record someone may file.

import { formatCoin } from './format'
import type { ChainConfig, TxSummary } from './types'
import { xswapAsset } from './xswapcfg'
import { findXSwap } from './xswaplog'

/**
 * Serialize a field: neutralize spreadsheet formula injection, then RFC-4180
 * quote. A provider-controlled cell (counterparty address, txid) beginning with
 * = + @ - or a control char is interpreted as a live formula by Excel/Sheets;
 * prefix such text with a single quote so it renders literally. `isNumeric`
 * cells (our own formatted amounts) are exempt so a negative amount like
 * "-0.001" is not mangled.
 */
function csvField(value: string, isNumeric = false): string {
  let v = value
  if (!isNumeric && /^[=+\-@\t\r]/.test(v)) v = `'${v}`
  if (/[",\r\n]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`
  }
  return v
}

/** "A", "A and B", "A, B and C" (or "or"), each name once */
function nameList(names: readonly string[], last: 'and' | 'or'): string {
  const once = names.filter((n, i) => names.indexOf(n) === i)
  return once.length <= 1 ? once.join('') : `${once.slice(0, -1).join(', ')} ${last} ${once[once.length - 1]}`
}

/**
 * The Settings row's hint: the networks the file will hold, by name ("One
 * file: Bitcoin and Dogecoin history"), or, with none, which networks it
 * holds history from ("No Bitcoin, Dogecoin or Litecoin history yet"). The
 * caller passes the networks the export covers (shown, this mode, with
 * history), so the practice set or a hidden network is never named for
 * history the file won't hold (bug audit 2026-10-27, BL2), and `covers`, the
 * networks it can hold at all (this mode's Bitcoin-family networks): a
 * wallet whose activity is all on Solana, TRON or a 0x network read "No
 * history yet" (audit 2026-12-16, r2journeys-3). A name listed twice (a seed
 * and a Ledger account on one network) is named once.
 */
export function csvExportHint(networks: string[], covers: readonly string[], all: readonly string[] = covers): string {
  if (networks.length > 0) return `One file: ${nameList(networks, 'and')} history`
  if (covers.length > 0) return `No ${nameList(covers, 'or')} history yet`
  return all.length > 0 ? `No ${nameList(all, 'or')} network shown` : 'No history yet'
}

/**
 * The line under the row: what the file leaves out. `covers` are the
 * networks the export reads (shown, or a Ledger account's), `all` this
 * mode's Bitcoin-family networks: a hidden one is never scanned, so it is
 * named as hidden, not as history the file holds (review of round 2,
 * 2026-12-16).
 */
export function csvExportScope(covers: readonly string[], all: readonly string[] = covers): string {
  const shown = new Set(covers)
  const hidden = [...new Set(all)].filter((n) => !shown.has(n))
  const others = 'activity on the other networks doesn’t'
  if (covers.length === 0) {
    if (hidden.length === 0) return `Only Bitcoin-family history goes in the file; ${others}.`
    return `Only ${nameList(hidden, 'and')} history goes in the file, and ${hidden.length === 1 ? 'it isn’t' : 'none of them is'} shown; ${others}.`
  }
  if (hidden.length === 0) return `Only ${nameList(covers, 'and')} history goes in the file; ${others}.`
  return `Only ${nameList(covers, 'and')} history goes in the file (${nameList(hidden, 'and')} ${hidden.length === 1 ? 'is' : 'are'} hidden); ${others}.`
}

export function txsToCsv(chain: ChainConfig, txs: TxSummary[]): string {
  // The amount is the net change to the wallet, so a send's fee is already
  // in it; the fee column says so instead of inviting a double count, and an
  // incoming row has none (the sender paid it; bug audit 2026-10-27, BL2).
  const header = [
    'Date',
    'Type',
    `Net amount ${chain.ticker}`,
    `Fee paid ${chain.ticker} (included in net amount)`,
    'Counterparty',
    'Txid',
    'Confirmations',
  ]

  // Column index → treat as numeric (exempt from formula-quoting): Amount(2),
  // Fee(3), Confirmations(6). Date/Type are wallet-controlled constants.
  const numericCols = new Set([2, 3, 6])

  const rows = txs.map((tx) => {
    const date = tx.time !== null ? new Date(tx.time * 1000).toISOString() : 'pending'
    // formatCoin renders the sign, so 'out' amounts come out negative. A
    // row served in part has no amount or direction to export.
    const unknown = tx.partial === true
    const amount = unknown ? '' : formatCoin(tx.amount, chain.decimals)
    const fee = tx.fee !== null && tx.direction !== 'in' && !unknown ? formatCoin(tx.fee, chain.decimals) : ''
    // a swap this wallet sent (never a row that arrived, whatever its id)
    const swap = unknown || tx.direction === 'in' ? undefined : findXSwap(chain.id, tx.txid)
    const type = unknown ? 'unknown' : swap !== undefined ? 'swap' : tx.direction
    const counterparty = unknown
      ? ''
      : swap !== undefined
        ? `THORChain swap to ${xswapAsset(swap.to)?.name ?? 'another coin'}`
        : (tx.counterparty ?? '')
    return [date, type, amount, fee, counterparty, tx.txid, String(tx.confirmations)]
  })

  return [header, ...rows]
    .map((row) => row.map((cell, i) => csvField(cell, numericCols.has(i))).join(','))
    .join('\n')
}
