// The cross-chain swap's fixed facts: Kailah's fee, the limits, the two
// servers and the coins a swap can pay out. Nothing here talks to a network.
//
// Contract:
//   XSWAP_FEE_BPS, XSWAP_NAME      — Kailah's fee, and the name the swap
//                                    network collects it under
//   XSWAP_NAME_OWNER, XSWAP_NAME_PAYS, XSWAP_NAME_ASSET, XSWAP_NAME_ASSET_PAYS
//                                  — what that name's record must say: who
//                                    owns it and where the fee is paid
//   XSwapFee, xswapFee()           — all of the above as the one object the
//                                    screens hand to xswap.ts
//   xswapFeeSet(fee), xswapOn()    — whether a fee is whole, and whether the
//                                    wallet offers swaps: on since the name's
//                                    record was written down here (2026-12-16),
//                                    and in released copies since 2.9.0
//   XSWAP_CAP_USD … XSWAP_NAME_MARGIN_BLOCKS, XSWAP_NETWORK_DUST
//                                  — the limits xswap.ts enforces
//   XSWAP_SERVERS                  — the two servers, in the order asked
//   XSWAP_ASSETS, xswapAsset(id)   — every coin a swap can pay out, with
//                                    the step the network pays it in
//   XSwapFrom, XSWAP_FROM, isXSwapFrom(id), xswapSource(from)
//                                  — the three coins a swap can start from
//
// Why it is a module of its own: the dashboard decides whether a card gets a
// Swap button, and Activity labels a swap's row, from code that loads with
// the unlocked wallet. xswap.ts, the one module that calls the swap network,
// loads later with the swap screen (CLAUDE.md, "First load is code-split").
// So what both sides need lives here, with no import that runs: this file
// names the wallet's network ids itself, as netprefs.ts and contacts.ts do.
// check-headers reads the hosts for the CSP from XSWAP_SERVERS, and
// check:health probes the same list, so a host is written in one place.
// Keep this file free of any other web address, in comments too.
//
// The swap network is THORChain. A swap is one ordinary Bitcoin, Dogecoin or
// Litecoin transaction to the network's current address, carrying an
// instruction the wallet writes itself; the network pays the other coin to
// the wallet's own address on the other chain, or returns the coins.

import type { AddressKind } from './addrcheck'

/**
 * Kailah's fee on a cross-chain swap: 0.5%, the same rate as the SOL/USDC
 * swap (fees.ts SWAP_FEE_BPS). The swap network takes it from what it pays
 * out and credits it to XSWAP_NAME; the wallet writes both into every swap's
 * instruction (":NAME:50") and checks the quote's itemized fee against the
 * rate. Changing the rate or the name is a deliberate edit to the form, the
 * review, Settings (which builds its line from this constant), README,
 * PRIVACY.md, the store description, the site and the check expectations,
 * never a side effect.
 */
export const XSWAP_FEE_BPS = 50

/**
 * The name the fee is collected under, registered on the swap network by the
 * owner on 2026-12-16 and copied here from both servers' answers. Three
 * characters, so every coin in XSWAP_ASSETS fits the 80-byte instruction (a
 * fourth would cost USDC on Base: check-xswap C3d). With it and the two
 * addresses below the feature is on: xswapOn() is true, the Swap button shows,
 * and prepareXSwap holds the name's record to them before every swap.
 *
 * Change it only in a release that does so on purpose, never to try
 * something, not even locally: any other name is either unknown to the
 * network, which then returns every swap that carries it, less its own fee,
 * or someone else's, and the fee pays them. Tests pass a recorded stranger's
 * name through the `fee` argument. Emptying it switches the feature off.
 * Lowercase letters, digits, "+", "_" and "-", 30 at most.
 */
export const XSWAP_NAME: string = 'klh'

/**
 * What the name's record on the swap network must say, written down here when
 * the owner registers it. The name alone proves nothing about who is paid: a
 * name that lapses can be registered again by anyone, and its owner can point
 * it at another address at any time. So before each swap xswap.ts reads the
 * record from both servers and holds it to these (checkFeeName), and swaps
 * stop, in every installed copy, the moment the record says anything else.
 *
 * XSWAP_NAME_OWNER is the address on the swap network's own chain that owns
 * the record, and XSWAP_NAME_PAYS the one address the record lists for that
 * chain: the network pays the fee there, in its own coin, on every swap. The
 * two may be the same address, and here they are: the name was registered
 * from the address it pays. Both are "thor1…" in lowercase, copied from both
 * servers' answers on 2026-12-16, never typed.
 *
 * A planned change of either needs a release that accepts the new record
 * before the record changes, or swaps are on hold until one is out.
 */
export const XSWAP_NAME_OWNER: string = 'thor1d59g7mvyu459jn30pkqe0klcqv5duel34lfqug'
export const XSWAP_NAME_PAYS: string = 'thor1d59g7mvyu459jn30pkqe0klcqv5duel34lfqug'

/**
 * Only if the owner chooses to be paid in another coin: that coin's pool id as
 * the network writes it (XSWAP_NAME_ASSET), and the address the record lists
 * on that coin's chain (XSWAP_NAME_ASSET_PAYS). The fee then builds up on the
 * network and is paid there once it passes a threshold. Both set, or both
 * empty. Empty is what this version recommends: the record must then show no
 * payout coin at all, so one added later (which would send the fee elsewhere)
 * puts swaps on hold. None was chosen at registration: the record's payout
 * coin reads ".".
 */
export const XSWAP_NAME_ASSET: string = ''
export const XSWAP_NAME_ASSET_PAYS: string = ''

/**
 * Kailah's fee as a swap carries it and as the name's record is held to it:
 * the name and the rate (written into the instruction), the record's owner
 * and the address it pays, and the payout coin with its address ('' and '':
 * none).
 */
export interface XSwapFee {
  name: string
  bps: number
  owner: string
  pays: string
  asset: string
  assetPays: string
}

/**
 * The fee from the constants above: the one place the screens get it, so no
 * screen writes the object out and leaves a field behind. Tests pass a fee of
 * their own, with a name recorded from the network.
 */
export function xswapFee(): XSwapFee {
  return {
    name: XSWAP_NAME,
    bps: XSWAP_FEE_BPS,
    owner: XSWAP_NAME_OWNER,
    pays: XSWAP_NAME_PAYS,
    asset: XSWAP_NAME_ASSET,
    assetPays: XSWAP_NAME_ASSET_PAYS,
  }
}

/**
 * Whether a fee has everything a swap needs written down: the name, its
 * owner and the address it pays, and the payout coin's pair both there or
 * both empty. Whether each is well formed is xswap.ts's to judge.
 */
export function xswapFeeSet(fee: XSwapFee): boolean {
  return fee.name !== '' && fee.owner !== '' && fee.pays !== '' && (fee.asset === '') === (fee.assetPays === '')
}

/** Whether the wallet offers cross-chain swaps at all. */
export function xswapOn(): boolean {
  return xswapFeeSet(xswapFee())
}

/**
 * Most per swap, in dollars by the wallet's own fresh price. Low on purpose:
 * the check on where a swap is sent rests on two servers agreeing, which is
 * weaker than proof from the network's own signed blocks. Raise it only with
 * that proof in place.
 */
export const XSWAP_CAP_USD = 500
/**
 * How far under the quoted amount a swap may still pay: 1%. The least payout
 * the screens show is the quote less this, and the limit written into the
 * instruction is worked out from it (xswap.ts swapLimit, leastPayout), because
 * the network holds a swap to that limit BEFORE it takes Kailah's fee.
 */
export const XSWAP_SLIPPAGE_BPS = 100
/** A quote whose total cost (all fees against what would arrive without them) is above 5% is refused. */
export const XSWAP_MAX_COST_BPS = 500
/** What a refund would cost, the source chain's payout fee, may be 5% of the amount at most. */
export const XSWAP_REFUND_COST_BPS = 500
/**
 * The least a swap can pay must be worth at least 90% of what is sent, by the
 * wallet's own prices, so a lying quote can't set a minimum near zero.
 */
export const XSWAP_PRICE_FLOOR_BPS = 9000
/**
 * A quote worth more than 105% of what is sent, by the wallet's own prices,
 * is refused. The limit is written from the quote, so a quote that promises
 * too much writes a limit the pool can't meet: the swap comes back, less the
 * network's refund fee and the miner fee already paid. Honest quotes sat 0.3%
 * to 4.9% UNDER the wallet's prices when this was set (2026-12-08). It also
 * refuses a swap to a coin whose pool has drifted from the market (as pools
 * do while trading in them is halted) until the pool is back in line.
 */
export const XSWAP_PRICE_CEILING_BPS = 10_500
/** A quote more than 3% worse than the wallet's own prices warns, on the form and on the review. */
export const XSWAP_WARN_GAP_BPS = 300
/**
 * A review older than this is prepared again: the network's address rotates
 * and a quote goes stale. The age is counted from just before the wallet asks
 * where to send the swap, the last thing it asks (xswap.ts prepareXSwap).
 */
export const XSWAP_REVIEW_MAX_AGE_MS = 60_000
/**
 * A review is shown only with this much of that time left. A swap network
 * that answers slowly would otherwise hand over a review with seconds to read
 * it in, or one that has run out already.
 */
export const XSWAP_REVIEW_MIN_LEFT_MS = 30_000
/**
 * The fee name must stay registered for at least this many of the swap
 * network's blocks past its current height: about a week at six seconds a
 * block, so a swap that waits for confirmations still finds the name there.
 */
export const XSWAP_NAME_MARGIN_BLOCKS = 100_800

/** The coins a swap can start from: seed accounts, real mode. */
export type XSwapFrom = 'btc' | 'doge' | 'ltc'

/**
 * The swap network's own dust limits, from its source: a deposit under this
 * is never credited and never returned. In 1e8 units, which are each chain's
 * smallest (1,000 sat, 100,000 litoshi, 1 DOGE). The servers state the same
 * figures and the wallet takes the larger of theirs and these, so a server
 * that says 0 can't talk the least amount down: no swap is built for this
 * much or less (one unit stricter than the network), whatever any answer
 * says. When this was set, each of 122 live rows read for each of the three
 * coins gave exactly these.
 */
export const XSWAP_NETWORK_DUST: Readonly<Record<XSwapFrom, bigint>> = {
  btc: 1_000n,
  ltc: 100_000n,
  doge: 100_000_000n,
}

/**
 * The swap network's servers a browser can use, in the order they are asked.
 * Two operators (measured 2026-12-08): different machines, node ids and
 * software versions, and both allow any web origin on every call the wallet
 * makes. Requests are plain GETs with no header of the wallet's own, so a
 * browser sends no permission request first.
 *
 * The check on where a swap is sent needs BOTH to answer and agree, and so
 * does the fee name's record. Every other read asks the first and turns to
 * the second only when the first gave no usable answer.
 *
 * A third public host, the cosmos.directory relay, is left out on purpose:
 * its answers carry the marks of the first operator's gateway, so its
 * agreement would prove nothing. Adding or changing a host here changes the
 * CSP (public/_headers and .netlify/netlify.toml) and PRIVACY.md with it.
 */
export const XSWAP_SERVERS: readonly { name: string; base: string }[] = [
  { name: 'Liquify', base: 'https://gateway.liquify.com/chain/thorchain_api' },
  { name: 'Keplr', base: 'https://lcd-thorchain.keplr.app' },
]

/** The coins a swap can start from, in dashboard order. */
export const XSWAP_FROM: readonly XSwapFrom[] = ['btc', 'doge', 'ltc']

export function isXSwapFrom(id: string): id is XSwapFrom {
  return (XSWAP_FROM as readonly string[]).includes(id)
}

/** One coin a swap can pay out. */
export interface XSwapAsset {
  /** this table's own id for the coin */
  id: string
  /** the wallet's network id (netprefs REAL_NETWORKS): the swap pays the wallet's address there */
  network: string
  /** which rules judge that address (addrcheck.ts) */
  kind: AddressKind
  /** the ticker, as the wallet's cards write it */
  symbol: string
  /** the coin in words, for a list or a sentence */
  name: string
  /** the symbol the wallet's own price is asked under (prices.ts) */
  priceSymbol: string
  /** the swap network's pool id, exactly as its pool list writes it */
  pool: string
  /** the swap network's name for the chain: its halt flags and its payouts are listed under it */
  chain: string
  /** the network's short code for a chain's own coin, written into the instruction; a token has none */
  short?: string
  /**
   * The network pays this coin in whole multiples of this many of its 1e8
   * units, rounding DOWN: 100 for a coin its pool list gives 6 decimals, 1
   * for a coin with 8 or more, or none listed (10^(8 - decimals) when the
   * list says 1 to 7). The least payout shown is cut to it (xswap.ts
   * leastPayout); check-xswap holds every row to the recorded pool list.
   */
  step: bigint
}

/**
 * Every coin a swap can pay out. Being listed is not being offered: a coin
 * is offered only while the wallet shows its network and holds its address,
 * the network reports its pool available and trading, neither chain is
 * halted or paused, and its instruction fits (xswap.ts xswapMarket).
 *
 * A token is named by the contract in its pool id, and the three here are
 * the contracts the wallet's own cards hold (evm.ts, tron.ts): USDC on
 * Ethereum and on Base, USDT on TRON. Not in this list (the network's pool
 * list, 2026-12-08): Arbitrum, which the swap network doesn't serve; USDC on
 * Solana, which has no pool; and USDC on BNB Chain, which has one and is
 * left for a later version.
 *
 * A swap's record names its coin by the id here (xswaplog.ts), and a record
 * whose id this table no longer knows stops reading. So a coin is retired by
 * no longer offering it, never by deleting or renaming its row.
 */
export const XSWAP_ASSETS: readonly XSwapAsset[] = [
  {
    id: 'btc',
    network: 'btc',
    kind: 'utxo',
    symbol: 'BTC',
    name: 'Bitcoin',
    priceSymbol: 'BTC',
    pool: 'BTC.BTC',
    chain: 'BTC',
    short: 'b',
    step: 1n,
  },
  {
    id: 'ltc',
    network: 'ltc',
    kind: 'utxo',
    symbol: 'LTC',
    name: 'Litecoin',
    priceSymbol: 'LTC',
    pool: 'LTC.LTC',
    chain: 'LTC',
    short: 'l',
    step: 1n,
  },
  {
    id: 'doge',
    network: 'doge',
    kind: 'utxo',
    symbol: 'DOGE',
    name: 'Dogecoin',
    priceSymbol: 'DOGE',
    pool: 'DOGE.DOGE',
    chain: 'DOGE',
    short: 'd',
    step: 1n,
  },
  {
    id: 'eth',
    network: 'ethereum',
    kind: 'evm',
    symbol: 'ETH',
    name: 'ETH on Ethereum',
    priceSymbol: 'ETH',
    pool: 'ETH.ETH',
    chain: 'ETH',
    short: 'e',
    step: 1n,
  },
  {
    id: 'eth-usdc',
    network: 'ethereum',
    kind: 'evm',
    symbol: 'USDC',
    name: 'USDC on Ethereum',
    priceSymbol: 'USDC',
    pool: 'ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48',
    chain: 'ETH',
    step: 100n,
  },
  {
    id: 'base-eth',
    network: 'base',
    kind: 'evm',
    symbol: 'ETH',
    name: 'ETH on Base',
    priceSymbol: 'ETH',
    pool: 'BASE.ETH',
    chain: 'BASE',
    short: 'f',
    step: 1n,
  },
  {
    id: 'base-usdc',
    network: 'base',
    kind: 'evm',
    symbol: 'USDC',
    name: 'USDC on Base',
    priceSymbol: 'USDC',
    pool: 'BASE.USDC-0X833589FCD6EDB6E08F4C7C32D4F71B54BDA02913',
    chain: 'BASE',
    step: 100n,
  },
  {
    id: 'bnb',
    network: 'bnb',
    kind: 'evm',
    symbol: 'BNB',
    name: 'BNB on BNB Chain',
    priceSymbol: 'BNB',
    pool: 'BSC.BNB',
    chain: 'BSC',
    short: 's',
    step: 1n,
  },
  {
    id: 'sol',
    network: 'sol',
    kind: 'sol',
    symbol: 'SOL',
    name: 'SOL on Solana',
    priceSymbol: 'SOL',
    pool: 'SOL.SOL',
    chain: 'SOL',
    short: 'o',
    step: 1n,
  },
  {
    id: 'trx',
    network: 'tron',
    kind: 'tron',
    symbol: 'TRX',
    name: 'TRX on TRON',
    priceSymbol: 'TRX',
    pool: 'TRON.TRX',
    chain: 'TRON',
    short: 'tr',
    step: 100n,
  },
  {
    id: 'tron-usdt',
    network: 'tron',
    kind: 'tron',
    symbol: 'USDT',
    name: 'USDT on TRON',
    priceSymbol: 'USDT',
    pool: 'TRON.USDT-TR7NHQJEKQXGTCI8Q8ZY4PL8OTSZGJLJ6T',
    chain: 'TRON',
    step: 100n,
  },
]

const BY_ID = new Map(XSWAP_ASSETS.map((a) => [a.id, a]))

/** The coin with this id, or undefined. */
export function xswapAsset(id: string): XSwapAsset | undefined {
  return BY_ID.get(id)
}

/** A source coin's own row: its pool, its chain and its price symbol are the same facts. */
export function xswapSource(from: XSwapFrom): XSwapAsset {
  return BY_ID.get(from)!
}
