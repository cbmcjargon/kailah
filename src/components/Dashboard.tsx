import { lazy, Suspense, useEffect, useState } from 'react'
import type {
  AccountKeys,
  AccountAddressInfo,
  ChainConfig,
  ChainId,
  HardwareAccountKeys,
  NetMode,
  PricePoint,
  TxSummary,
} from '../lib/types'
import { CHAINS } from '../lib/networks'
import { ENGINE_NETWORKS } from '../lib/netprefs'
import { hardwareSlotKey } from '../lib/hwaccount'
import { evmToUsd } from '../lib/units'
import type { DetectedToken, EvmChainConfig, EvmChainId, EvmKey, EvmTx, EvmUiState } from '../lib/evm'
import type { SolChainConfig, SolChainId, SolKey, SolUiState } from '../lib/sol'
import type { TronChainConfig, TronChainId, TronKey, TronUiState } from '../lib/tron'
import type { Engine, EvmEngine, SolEngine, TronEngine } from '../engines'
import type { XSwapRecord } from '../lib/xswaplog'
import type { EngineLoad, XSwapEngines } from './XSwapModal'
import { isXSwapFrom, xswapAsset, xswapOn } from '../lib/xswapcfg'
import type { PriceStamp } from '../lib/pricestamp'
import { IconLock, IconRefresh, IconSettings, IconShield, LogoMark } from './Icons'
import ChainCard from './ChainCard'
import ModeToggle from './ModeToggle'
import PortfolioHeader, { type PortfolioSegment } from './PortfolioHeader'
import ChunkBoundary, { ModalFailed, ModalPending } from './ChunkBoundary'
import XSwapWatch from './XSwapWatch'
import { coinsToUsd, type ChainStates } from './ui'
import { IS_EXTENSION } from '../platform'

// UTXO account modals: each its own chunk (send and Speed up carry the
// transaction builder and the Ledger protocols), fetched the first time it
// opens. The other engines' cards and modals come with their engine (src/engines).
const ReceiveModal = lazy(() => import('./ReceiveModal'))
const SendModal = lazy(() => import('./SendModal'))
const BuyModal = lazy(() => import('./BuyModal'))
const TxDetailModal = lazy(() => import('./TxDetailModal'))
const BumpModal = lazy(() => import('./BumpModal'))
// The swap to another coin: its chunk carries lib/xswap.ts, the module that
// calls the swap network. Nothing else here may value-import that module (the
// card's button and the records come from xswapcfg.ts and xswaplog.ts), and
// the screen mounts in a boundary of its own, below.
const XSwapModal = lazy(() => import('./XSwapModal'))

/** stable empty history, so the EVM send form's lookalike check isn't recomputed every render */
const EMPTY_EVM_TXS: EvmTx[] = []

interface DashboardProps {
  mode: NetMode
  chains: ChainConfig[]
  accounts: Record<ChainId, AccountKeys>
  /** Ledger accounts for the chains of the current mode (always shown, whatever the chooser says) */
  hwAccounts: HardwareAccountKeys[]
  chainStates: ChainStates
  /** each engine's chunk: its cards and modals render once it has loaded */
  evm: Engine<EvmEngine>
  evmChains: EvmChainConfig[]
  evmKey: EvmKey | null
  evmStates: Record<EvmChainId, EvmUiState>
  sol: Engine<SolEngine>
  solChains: SolChainConfig[]
  solKey: SolKey | null
  solStates: Record<SolChainId, SolUiState>
  tron: Engine<TronEngine>
  tronChains: TronChainConfig[]
  tronKey: TronKey | null
  tronStates: Record<TronChainId, TronUiState>
  prices: Record<string, number>
  /** when the price feed last gave each price (the Solana swap's market check asks) */
  priceStamps: Record<string, PriceStamp>
  priceHistory: Record<string, PricePoint[]>
  onRequestModeChange: (mode: NetMode) => void
  /** `quick`: only look for a change (App's refreshChain), as a background poll does */
  onRefreshChain: (chain: ChainConfig, opts?: { silent?: boolean; quick?: boolean }) => void
  onRefreshHw: (account: HardwareAccountKeys) => void
  onAddHardware: () => void
  onRefreshEvm: (chain: EvmChainConfig) => void
  onRefreshSol: (chain: SolChainConfig) => void
  onRefreshTron: (chain: TronChainConfig) => void
  /** the wallet's own swap, stake withdrawal or claim may credit about `amount` of `asset`: not a payment to alert */
  onOwnCredit: (chainId: string, asset: string, amount: bigint) => void
  onRefreshAll: () => void
  /** this mode's networks hidden by Settings › Networks shown */
  hiddenCount: number
  /**
   * this mode's networks the dashboard shows (netprefs ids), whether or not
   * their engine has loaded: the total names the ones it can't count yet, and
   * the swap form tells a network still loading from one hidden in Settings
   */
  shownNetworks: readonly string[]
  onShowHidden: () => void
  onLock: () => void
  /** browser declined (or lacks) persistent storage — remind about the backup */
  storageNudge: boolean
  onDismissStorageNudge: () => void
  onOpenSettings: () => void
}

/**
 * One UTXO account on screen: a seed account (key = chain id) or a hardware
 * account (key = 'hw:<record id>'). Modals address accounts by this key.
 */
interface Slot {
  key: string
  chain: ChainConfig
  account: AccountKeys | HardwareAccountKeys
  hw: HardwareAccountKeys | null
}

type ActiveModal =
  | { kind: 'send'; slot: string }
  // `pinned`: the address to show and check on the device (Buy's own)
  | { kind: 'receive'; slot: string; pinned?: AccountAddressInfo }
  // the delivery address is fixed when the modal opens: a scan finishing
  // meanwhile moved it under the user (bug audit 2026-10-27, BL43)
  | { kind: 'buy'; slot: string; receive: AccountAddressInfo }
  | { kind: 'txdetail'; slot: string; txid: string }
  // Carries the tx snapshot: a successful bump makes the original txid vanish
  // from the next scan, and the modal must stay open on its success screen.
  | { kind: 'bump'; slot: string; tx: TxSummary }
  // a swap from this card's coin to another coin the wallet holds (seed account, real mode)
  | { kind: 'xswap'; slot: string }
  | { kind: 'evm-receive' | 'evm-send' | 'evm-buy'; evmId: EvmChainId }
  | { kind: 'evm-send-custom'; evmId: EvmChainId; token: DetectedToken }
  | { kind: 'sol-receive' | 'sol-send' | 'sol-buy' | 'sol-swap' | 'sol-stake'; solId: SolChainId }
  | { kind: 'tron-receive' | 'tron-send' | 'tron-buy' | 'tron-stake'; tronId: TronChainId }
  | null

export default function Dashboard({
  mode,
  chains,
  accounts,
  hwAccounts,
  chainStates,
  evm,
  evmChains,
  evmKey,
  evmStates,
  sol,
  solChains,
  solKey,
  solStates,
  tron,
  tronChains,
  tronKey,
  tronStates,
  prices,
  priceStamps,
  priceHistory,
  onRequestModeChange,
  onRefreshChain,
  onRefreshHw,
  onAddHardware,
  onRefreshEvm,
  onRefreshSol,
  onRefreshTron,
  onOwnCredit,
  onRefreshAll,
  hiddenCount,
  shownNetworks,
  onShowHidden,
  onLock,
  storageNudge,
  onDismissStorageNudge,
  onOpenSettings,
}: DashboardProps) {
  const [active, setActive] = useState<ActiveModal>(null)
  const closeModal = () => setActive(null)
  // Each engine's components, once its chunk has loaded (null until then).
  const evmUi = evm.lib
  const solUi = sol.lib
  const tronUi = tron.lib

  const slots: Slot[] = [
    ...chains.map((chain) => ({ key: chain.id, chain, account: accounts[chain.id], hw: null })),
    ...hwAccounts.map((a) => ({ key: hardwareSlotKey(a.record), chain: CHAINS[a.chain], account: a, hw: a })),
  ]
  const refreshSlot = (s: Slot) => (s.hw !== null ? onRefreshHw(s.hw) : onRefreshChain(s.chain))

  const priceFor = (chain: ChainConfig): number | undefined =>
    chain.priceSymbol !== undefined ? prices[chain.priceSymbol] : undefined
  const historyFor = (chain: ChainConfig): PricePoint[] =>
    chain.priceSymbol !== undefined ? (priceHistory[chain.priceSymbol] ?? []) : []

  // Per-asset USD segments for the portfolio header (only assets whose price
  // and balance have both loaded; UTXO chains by confirmed balance; EVM,
  // Solana and TRON networks with their assets combined per network).
  const segments: PortfolioSegment[] = []
  // Shown networks with something left out of that total, so the header can
  // say so: a sum that silently skips a network that didn't load reads as
  // money gone (audit 2026-12-16). An asset is left out when it has no dollar
  // figure and isn't known to hold nothing: its balance hasn't loaded (or
  // failed to), or it holds coins whose price is missing.
  const notCounted = new Set<string>()
  const leftOut = (amount: bigint | null | undefined, usd: number | null) => usd === null && amount !== 0n
  // And those whose figures all count but may be out of date: the refresh
  // failed (its card says so), or one lookup of it did after something moved
  // (review 2026-12-23).
  const outOfDate = new Set<string>()
  for (const { key, chain, hw } of slots) {
    if (chain.priceSymbol === undefined) continue
    const price = prices[chain.priceSymbol]
    const account = chainStates[key]?.account
    const balance = account?.balance
    const usd = price !== undefined && balance !== undefined ? coinsToUsd(balance.confirmed, chain.decimals, price) : null
    // a scan that couldn't read every address: its card says the balance may be
    // higher, so what it found counts, and never as the whole (review 2026-12-23)
    if (leftOut(balance?.confirmed, usd) || account?.incomplete?.balance === true) notCounted.add(chain.id)
    else if (chainStates[key]?.error != null) outOfDate.add(chain.id)
    if (usd === null) continue
    segments.push({
      id: key,
      label: hw !== null ? `${chain.ticker} · Ledger` : chain.ticker,
      color: chain.color,
      usd,
    })
  }
  for (const c of evmChains) {
    if (!c.mainnet) continue
    const s = evmStates[c.id]
    const tokenPrice = prices[c.token.priceSymbol]
    const gasPrice = prices[c.gas.priceSymbol]
    // either half counts on its own: a missing USDC price used to drop the
    // network's ETH/BNB too (bug audit 2026-10-27, BM9)
    const tokenUsd = s?.token != null && tokenPrice !== undefined ? evmToUsd(s.token, c.token.decimals, tokenPrice) : null
    const gasUsd = s?.gas != null && gasPrice !== undefined ? evmToUsd(s.gas, 18, gasPrice) : null
    if (leftOut(s?.token, tokenUsd) || leftOut(s?.gas, gasUsd)) notCounted.add(c.id)
    else if (s?.error != null) outOfDate.add(c.id)
    if (tokenUsd === null && gasUsd === null) continue
    segments.push({ id: c.id, label: c.name, color: c.color, usd: (tokenUsd ?? 0) + (gasUsd ?? 0) })
  }
  for (const c of solChains) {
    if (!c.mainnet) continue
    const st = solStates[c.id]
    const price = prices[c.priceSymbol]
    const usdcPrice = prices[c.usdc.priceSymbol]
    // staked SOL is the holder's too (BM9); and USDC counts on its own, as
    // an EVM network's halves do: a SOL read or price that failed used to
    // drop it too (audit 2026-12-16). A stake never read is left out and said
    // to be: 100 SOL staked went missing from a "Total balance" (review 2026-12-23)
    const staked = st?.stakeAccounts?.reduce((sum, a) => sum + a.lamports, 0n) ?? 0n
    const solUsd = st?.balance != null && price !== undefined ? evmToUsd(st.balance + staked, c.decimals, price) : null
    const usdcUsd = st?.usdcBalance != null && usdcPrice !== undefined ? evmToUsd(st.usdcBalance, c.usdc.decimals, usdcPrice) : null
    if (leftOut(st?.balance == null ? null : st.balance + staked, solUsd) || leftOut(st?.usdcBalance, usdcUsd) || st?.stakeAccounts === null) notCounted.add(c.id)
    // the stakes being read after the SOL moved are said once that failed: said
    // at once, a phone's cards jumped down and back with every payment
    else if ((st?.stakesUnread === true && (st.historyPending !== true || st.lookupFailed === true)) || st?.usdcUnread === true || st?.error != null) outOfDate.add(c.id)
    if (solUsd === null && usdcUsd === null) continue
    // named by network, as an EVM network's is: it can hold the USDC alone (final review 2026-12-16)
    segments.push({ id: c.id, label: c.name, color: c.color, usd: (solUsd ?? 0) + (usdcUsd ?? 0) })
  }
  for (const c of tronChains) {
    if (!c.mainnet) continue
    const st = tronStates[c.id]
    const price = prices[c.priceSymbol]
    const usdtPrice = prices[c.usdt.priceSymbol]
    // and so is staked or unstaking TRX (BM9); USDT counts on its own (audit 2026-12-16)
    const trxUsd = st?.balance != null && price !== undefined ? evmToUsd(st.balance + (st.staked ?? 0n), c.decimals, price) : null
    const usdtUsd = st?.usdtBalance != null && usdtPrice !== undefined ? evmToUsd(st.usdtBalance, c.usdt.decimals, usdtPrice) : null
    if (leftOut(st?.balance == null ? null : st.balance + (st.staked ?? 0n), trxUsd) || leftOut(st?.usdtBalance, usdtUsd)) notCounted.add(c.id)
    else if (st?.usdtUnread === true || st?.error != null) outOfDate.add(c.id)
    if (trxUsd === null && usdtUsd === null) continue
    segments.push({ id: c.id, label: c.name, color: c.color, usd: (trxUsd ?? 0) + (usdtUsd ?? 0) })
  }
  // An engine still loading, or that couldn't load, shows no balance yet:
  // every network of it shown here is left out.
  for (const [engine, ids] of [
    [evm, ENGINE_NETWORKS.evm[mode]],
    [sol, ENGINE_NETWORKS.sol[mode]],
    [tron, ENGINE_NETWORKS.tron[mode]],
  ] as const) {
    if (engine.lib !== null || !engine.wanted) continue
    for (const id of ids) if (shownNetworks.includes(id)) notCounted.add(id)
  }

  const activeEvmChain =
    active !== null && 'evmId' in active ? evmChains.find((c) => c.id === active.evmId) : undefined
  const activeSolChain =
    active !== null && 'solId' in active ? solChains.find((c) => c.id === active.solId) : undefined
  const activeTronChain =
    active !== null && 'tronId' in active
      ? tronChains.find((c) => c.id === active.tronId)
      : undefined

  const activeSlot = active !== null && 'slot' in active ? slots.find((s) => s.key === active.slot) : undefined
  const activeChain = activeSlot?.chain
  const activeAccountState = activeSlot !== undefined ? (chainStates[activeSlot.key]?.account ?? null) : null
  // A modal whose network was hidden (the automatic first pick, say) is
  // closed for good: kept open in state, it came back by itself when the
  // network was shown again (bug audit 2026-10-27, BL42).
  const activeGone =
    active !== null &&
    (('slot' in active && activeSlot === undefined) ||
      ('evmId' in active && activeEvmChain === undefined) ||
      ('solId' in active && activeSolChain === undefined) ||
      ('tronId' in active && activeTronChain === undefined))
  useEffect(() => {
    if (activeGone) setActive(null)
  }, [activeGone])
  // txdetail re-derives from the live list (fine — it just closes if the tx
  // confirms away); bump carries its own snapshot so it never unmounts mid-flow.
  const activeTx =
    active?.kind === 'txdetail' && activeAccountState !== null
      ? (activeAccountState.txs.find((t) => t.txid === active.txid) ?? null)
      : null
  const receiveFor = (s: Slot): AccountAddressInfo =>
    chainStates[s.key]?.account?.nextReceive ?? { address: s.account.address(0, 0).address, branch: 0, index: 0, used: false }

  // The wallet's own address on every real network it SHOWS, by network id,
  // for the swap screen: a swap pays one of these and nothing else. Built from
  // the shown lists and the unlocked keys only, so a hidden network, or an
  // engine that hasn't loaded, is simply absent and can't be swapped to (its
  // card isn't being checked). A Bitcoin-style address is derived from the key
  // here, at the scan's next unused index; the address itself is never copied
  // from scan state.
  const ownAddresses = (): Partial<Record<string, string>> => {
    const own: Partial<Record<string, string>> = {}
    if (mode !== 'real') return own
    for (const s of slots) {
      if (s.hw === null && s.chain.mainnet) own[s.chain.id] = s.account.address(0, receiveFor(s).index).address
    }
    if (evmKey !== null) for (const c of evmChains) if (c.mainnet) own[c.id] = evmKey.address
    if (solKey !== null) for (const c of solChains) if (c.mainnet) own[c.id] = solKey.address
    if (tronKey !== null) for (const c of tronChains) if (c.mainnet) own[c.id] = tronKey.address
    return own
  }
  // Where each engine's chunk stands, for the same screen: a network the user
  // shows has no address above until its engine has loaded, and the screen
  // says that, never that the network is hidden. Plain values: no engine is
  // imported here, and no address is made up for one that hasn't loaded.
  const xswapEngines: XSwapEngines = { evm: chunkLoad(evm), sol: chunkLoad(sol), tron: chunkLoad(tron) }

  // A swap ended (XSwapWatch): look at the card its coins arrived on. Paid, or
  // paid in part: the coin swapped to. Returned, or returned in part: the coin
  // sent. The lists are the shown ones, so a hidden network is never asked;
  // a Bitcoin-style card gets the quick look a background poll does (a full
  // Dogecoin scan costs most of an hour's request budget). One swap can end
  // twice, days apart (not found or nothing paid, and later paid or returned
  // after all), so this is told of it twice: it only ever refreshes a card,
  // which is safe to do again. Keep it so.
  const refreshNetwork = (id: string | undefined): void => {
    const utxo = chains.find((c) => c.id === id)
    if (utxo !== undefined) return onRefreshChain(utxo, { quick: true })
    const evmChain = evmChains.find((c) => c.id === id)
    if (evmChain !== undefined) return onRefreshEvm(evmChain)
    const solChain = solChains.find((c) => c.id === id)
    if (solChain !== undefined) return onRefreshSol(solChain)
    const tronChain = tronChains.find((c) => c.id === id)
    if (tronChain !== undefined) onRefreshTron(tronChain)
  }
  const handleSwapSettled = (row: XSwapRecord): void => {
    if (row.state === 'paid' || row.state === 'part') refreshNetwork(xswapAsset(row.to)?.network)
    if (row.state === 'refunded' || row.state === 'part') refreshNetwork(row.from)
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <LogoMark size={26} />
          <span className="brand-name">
            Kailah Wallet
            {/* phishing check: a lookalike site can copy everything but its own hostname
                (in the extension, the hostname is the extension ID) */}
            <span
              className="brand-origin"
              title={
                IS_EXTENSION
                  ? 'This extension’s ID — check it matches the ID in the Chrome Web Store listing’s address'
                  : 'The site you are on — check it matches the address you trust'
              }
            >
              {typeof location !== 'undefined' ? location.hostname : ''}
            </span>
          </span>
        </div>
        <div className="header-actions">
          <ModeToggle mode={mode} onChange={onRequestModeChange} />
          <button type="button" className="icon-btn" aria-label="Lock wallet" onClick={onLock}>
            <IconLock />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Settings"
            onClick={onOpenSettings}
          >
            <IconSettings />
          </button>
        </div>
      </header>

      {mode === 'real' && (
        <PortfolioHeader
          segments={segments}
          partial={hiddenCount > 0}
          notCounted={notCounted.size}
          outOfDate={[...outOfDate].filter((id) => !notCounted.has(id)).length}
        />
      )}

      {mode === 'practice' && (
        <div className="practice-banner">
          Practice mode — these are worthless test coins. Grab some from a faucet and try a real
          send, risk-free.
        </div>
      )}

      {storageNudge && (
        <div className="practice-banner storage-nudge" role="status">
          <div>
            <strong>Keep your recovery phrase somewhere safe.</strong> This browser hasn&rsquo;t
            promised to keep the wallet&rsquo;s saved data if you don&rsquo;t open it for a while.
            Installing the app to your home screen helps — and the phrase restores everything either
            way.
          </div>
          <button type="button" className="btn btn-ghost btn-small" onClick={onDismissStorageNudge}>
            Got it
          </button>
        </div>
      )}

      <div className="row-between section-head">
        <h2 className="section-title">Balances</h2>
        <button
          type="button"
          className="icon-btn icon-btn-small"
          aria-label="Refresh all balances"
          onClick={onRefreshAll}
        >
          <IconRefresh size={17} />
        </button>
      </div>

      <main className="card-list">
        {slots.map((s) => (
          <ChainCard
            key={s.key}
            chain={s.chain}
            account={s.account}
            {...(s.hw !== null && { deviceLabel: 'Ledger' })}
            {...(xswapOn() && mode === 'real' && s.hw === null && s.chain.mainnet && isXSwapFrom(s.chain.id) && { onSwap: () => setActive({ kind: 'xswap', slot: s.key }) })}
            state={chainStates[s.key] ?? { account: null, loading: false, error: null }}
            price={priceFor(s.chain)}
            priceHistory={historyFor(s.chain)}
            onRefresh={() => refreshSlot(s)}
            onReceive={() => setActive({ kind: 'receive', slot: s.key })}
            onSend={() => setActive({ kind: 'send', slot: s.key })}
            onBuy={() => setActive({ kind: 'buy', slot: s.key, receive: receiveFor(s) })}
            onSelectTx={(tx) => setActive({ kind: 'txdetail', slot: s.key, txid: tx.txid })}
          />
        ))}
        {/* an engine with every network hidden isn't loaded, and shows no placeholder */}
        {evmUi === null && evm.wanted && <EnginePending name="Ethereum networks" failed={evm.failed} />}
        {evmUi !== null &&
          evmKey !== null &&
          evmChains.map((chain) => (
            <evmUi.EvmCard
              key={chain.id}
              chain={chain}
              address={evmKey.address}
              state={
                evmStates[chain.id] ?? {
                  token: null,
                  gas: null,
                  others: [],
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              tokenPrice={prices[chain.token.priceSymbol]}
              gasPrice={prices[chain.gas.priceSymbol]}
              history={priceHistory[chain.gasPrimary === true ? chain.gas.priceSymbol : chain.token.priceSymbol]}
              onRefresh={() => onRefreshEvm(chain)}
              onReceive={() => setActive({ kind: 'evm-receive', evmId: chain.id })}
              onSend={() => setActive({ kind: 'evm-send', evmId: chain.id })}
              onSendCustom={(token) =>
                setActive({ kind: 'evm-send-custom', evmId: chain.id, token })
              }
              onBuy={() => setActive({ kind: 'evm-buy', evmId: chain.id })}
              onTxClick={(t) => window.open(chain.explorerTx(t.hash), '_blank', 'noopener')}
            />
          ))}
        {solUi === null && sol.wanted && <EnginePending name="Solana" failed={sol.failed} />}
        {solUi !== null &&
          solKey !== null &&
          solChains.map((chain) => (
            <solUi.SolCard
              key={chain.id}
              chain={chain}
              address={solKey.address}
              state={
                solStates[chain.id] ?? {
                  balance: null,
                  usdcBalance: null,
                  stakeAccounts: null,
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              price={prices[chain.priceSymbol]}
              usdcPrice={prices[chain.usdc.priceSymbol]}
              history={priceHistory[chain.priceSymbol]}
              onRefresh={() => onRefreshSol(chain)}
              onReceive={() => setActive({ kind: 'sol-receive', solId: chain.id })}
              onSend={() => setActive({ kind: 'sol-send', solId: chain.id })}
              onBuy={() => setActive({ kind: 'sol-buy', solId: chain.id })}
              onSwap={() => setActive({ kind: 'sol-swap', solId: chain.id })}
              onStake={() => setActive({ kind: 'sol-stake', solId: chain.id })}
              onTxClick={(t) => window.open(chain.explorerTx(t.signature), '_blank', 'noopener')}
            />
          ))}
        {tronUi === null && tron.wanted && <EnginePending name="TRON" failed={tron.failed} />}
        {tronUi !== null &&
          tronKey !== null &&
          tronChains.map((chain) => (
            <tronUi.TronCard
              key={chain.id}
              chain={chain}
              address={tronKey.address}
              state={
                tronStates[chain.id] ?? {
                  balance: null,
                  usdtBalance: null,
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              price={prices[chain.priceSymbol]}
              usdtPrice={prices[chain.usdt.priceSymbol]}
              onRefresh={() => onRefreshTron(chain)}
              onReceive={() => setActive({ kind: 'tron-receive', tronId: chain.id })}
              onSend={() => setActive({ kind: 'tron-send', tronId: chain.id })}
              onBuy={() => setActive({ kind: 'tron-buy', tronId: chain.id })}
              onStake={() => setActive({ kind: 'tron-stake', tronId: chain.id })}
              onTxClick={(t) => window.open(chain.explorerTx(t.id), '_blank', 'noopener')}
            />
          ))}
        {hiddenCount > 0 && (
          // Hidden networks are never checked — say so, so nothing seems to vanish.
          <button
            type="button"
            className="btn btn-ghost hidden-nets-btn"
            onClick={onShowHidden}
            title="Hidden networks aren’t checked for balances or payments"
          >
            {hiddenCount} {hiddenCount === 1 ? 'network' : 'networks'} hidden — show
          </button>
        )}
        <button type="button" className="btn btn-ghost add-hw-btn" onClick={onAddHardware}>
          <IconShield size={16} />
          {hwAccounts.length > 0 ? 'Add another Ledger account' : 'Add a Ledger hardware wallet'}
        </button>
      </main>

      {/* keyed by modal, so closing one that failed to load resets the boundary */}
      <ChunkBoundary key={active?.kind ?? 'none'} fallback={<ModalFailed onClose={closeModal} />}>
        <Suspense fallback={<ModalPending onClose={closeModal} />}>
          {active?.kind === 'receive' && activeSlot !== undefined && (
            <ReceiveModal
              chain={activeSlot.chain}
              account={activeSlot.account}
              accountState={activeAccountState}
              {...(active.pinned !== undefined && { pinned: active.pinned })}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'buy' && activeSlot !== undefined && (
            <BuyModal
              chain={activeSlot.chain}
              address={active.receive.address}
              onClose={() => setActive(null)}
              // a Ledger address is checked on the device before anyone pays
              // to it: THIS address, not whichever Receive would pick now
              // (review 2026-10-28)
              {...(activeSlot.hw !== null && {
                onVerifyOnDevice: () => setActive({ kind: 'receive', slot: activeSlot.key, pinned: active.receive }),
              })}
            />
          )}

          {active?.kind === 'send' && activeSlot !== undefined && (
            <SendModal
              chain={activeSlot.chain}
              account={activeSlot.account}
              accountState={activeAccountState}
              price={priceFor(activeSlot.chain)}
              onClose={() => setActive(null)}
              onSent={() => refreshSlot(activeSlot)}
            />
          )}

          {active?.kind === 'txdetail' && activeSlot !== undefined && activeChain !== undefined && activeTx !== null && (
            <TxDetailModal
              chain={activeChain}
              tx={activeTx}
              price={priceFor(activeChain)}
              onClose={() => setActive(null)}
              onBump={
                activeTx.bumpable
                  ? () => setActive({ kind: 'bump', slot: activeSlot.key, tx: activeTx })
                  : undefined
              }
            />
          )}

          {active?.kind === 'bump' &&
            activeSlot !== undefined &&
            activeAccountState !== null && (
              <BumpModal
                chain={activeSlot.chain}
                account={activeSlot.account}
                tx={active.tx}
                onClose={() => setActive(null)}
                onBumped={() => refreshSlot(activeSlot)}
              />
            )}

          {active?.kind === 'evm-receive' && activeEvmChain !== undefined && evmKey !== null && evmUi !== null && (
            <evmUi.EvmReceiveModal
              chain={activeEvmChain}
              address={evmKey.address}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'evm-buy' && activeEvmChain !== undefined && evmKey !== null && evmUi !== null && (
            <evmUi.EvmBuyModal
              chain={activeEvmChain}
              address={evmKey.address}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'sol-receive' && activeSolChain !== undefined && solKey !== null && solUi !== null && (
            <solUi.SolReceiveModal
              chain={activeSolChain}
              address={solKey.address}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'sol-buy' && activeSolChain !== undefined && solKey !== null && solUi !== null && (
            <solUi.SolBuyModal
              chain={activeSolChain}
              address={solKey.address}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'sol-send' && activeSolChain !== undefined && solKey !== null && solUi !== null && (
            <solUi.SolSendModal
              chain={activeSolChain}
              solKey={solKey}
              state={
                solStates[activeSolChain.id] ?? {
                  balance: null,
                  usdcBalance: null,
                  stakeAccounts: null,
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              price={prices[activeSolChain.priceSymbol]}
              usdcPrice={prices[activeSolChain.usdc.priceSymbol]}
              onClose={() => setActive(null)}
              onSent={() => onRefreshSol(activeSolChain)}
            />
          )}

          {active?.kind === 'sol-swap' && activeSolChain !== undefined && solKey !== null && solUi !== null && (
            <solUi.SolSwapModal
              chain={activeSolChain}
              solKey={solKey}
              state={
                solStates[activeSolChain.id] ?? {
                  balance: null,
                  usdcBalance: null,
                  stakeAccounts: null,
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              price={prices[activeSolChain.priceSymbol]}
              usdcPrice={prices[activeSolChain.usdc.priceSymbol]}
              priceStamp={priceStamps[activeSolChain.priceSymbol]}
              usdcPriceStamp={priceStamps[activeSolChain.usdc.priceSymbol]}
              onClose={() => setActive(null)}
              onSwapped={() => onRefreshSol(activeSolChain)}
              onOwnCredit={(asset, amount) => onOwnCredit(activeSolChain.id, asset, amount)}
            />
          )}

          {active?.kind === 'sol-stake' && activeSolChain !== undefined && solKey !== null && solUi !== null && (
            <solUi.SolStakeModal
              chain={activeSolChain}
              solKey={solKey}
              state={
                solStates[activeSolChain.id] ?? {
                  balance: null,
                  usdcBalance: null,
                  stakeAccounts: null,
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              price={prices[activeSolChain.priceSymbol]}
              onClose={() => setActive(null)}
              onChanged={() => onRefreshSol(activeSolChain)}
              onOwnCredit={(asset, amount) => onOwnCredit(activeSolChain.id, asset, amount)}
            />
          )}

          {active?.kind === 'tron-receive' && activeTronChain !== undefined && tronKey !== null && tronUi !== null && (
            <tronUi.TronReceiveModal
              chain={activeTronChain}
              address={tronKey.address}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'tron-buy' && activeTronChain !== undefined && tronKey !== null && tronUi !== null && (
            <tronUi.TronBuyModal
              chain={activeTronChain}
              address={tronKey.address}
              onClose={() => setActive(null)}
            />
          )}

          {active?.kind === 'tron-send' && activeTronChain !== undefined && tronKey !== null && tronUi !== null && (
            <tronUi.TronSendModal
              chain={activeTronChain}
              tronKey={tronKey}
              state={
                tronStates[activeTronChain.id] ?? {
                  balance: null,
                  usdtBalance: null,
                  txs: [],
                  loading: false,
                  error: null,
                }
              }
              price={prices[activeTronChain.priceSymbol]}
              usdtPrice={prices[activeTronChain.usdt.priceSymbol]}
              onClose={() => setActive(null)}
              onSent={() => onRefreshTron(activeTronChain)}
            />
          )}

          {active?.kind === 'tron-stake' && activeTronChain !== undefined && tronKey !== null && tronUi !== null && (
            <tronUi.TronStakeModal
              chain={activeTronChain}
              tronKey={tronKey}
              price={prices[activeTronChain.priceSymbol]}
              onClose={() => setActive(null)}
              onChanged={() => onRefreshTron(activeTronChain)}
              onOwnCredit={(asset, amount) => onOwnCredit(activeTronChain.id, asset, amount)}
            />
          )}

          {(active?.kind === 'evm-send' || active?.kind === 'evm-send-custom') &&
            activeEvmChain !== undefined &&
            evmKey !== null &&
            evmUi !== null && (
              <evmUi.EvmSendModal
                chain={activeEvmChain}
                evmKey={evmKey}
                balances={
                  evmStates[activeEvmChain.id]
                    ? { token: evmStates[activeEvmChain.id]!.token, gas: evmStates[activeEvmChain.id]!.gas }
                    : null
                }
                txs={evmStates[activeEvmChain.id]?.txs ?? EMPTY_EVM_TXS}
                tokenPrice={prices[activeEvmChain.token.priceSymbol]}
                gasPrice={prices[activeEvmChain.gas.priceSymbol]}
                {...(active.kind === 'evm-send-custom' && { customToken: active.token })}
                onClose={() => setActive(null)}
                onSent={() => onRefreshEvm(activeEvmChain)}
              />
            )}
        </Suspense>
      </ChunkBoundary>

      {/* The swap screen, in a boundary of its own: if its chunk fails to load,
          that ends here in a message with a way out, and never reaches the
          shell's boundary, which zeroes the keys. Only a seed account on a real
          network gets here, and `accounts` holds seed accounts alone. */}
      {active?.kind === 'xswap' && xswapOn() && mode === 'real' && activeSlot !== undefined && activeSlot.hw === null && activeSlot.chain.mainnet && (
        <ChunkBoundary fallback={<ModalFailed onClose={closeModal} />}>
          <Suspense fallback={<ModalPending onClose={closeModal} />}>
            <XSwapModal
              chain={activeSlot.chain}
              account={accounts[activeSlot.chain.id]}
              accountState={activeAccountState}
              prices={prices}
              ownAddresses={ownAddresses()}
              shownNetworks={shownNetworks}
              engines={xswapEngines}
              onClose={closeModal}
              onSent={() => refreshSlot(activeSlot)}
            />
          </Suspense>
        </ChunkBoundary>
      )}

      {/* keeps time for the status check of the swaps still followed, while the page is visible; renders nothing */}
      <XSwapWatch
        mode={mode}
        shown={chains.filter((c) => c.mainnet).map((c) => c.id)}
        onSettled={handleSwapSettled}
      />
    </div>
  )
}

/** An engine chunk as the swap screen reads it: loaded, still loading, or failed to load (until the page is reloaded). */
function chunkLoad(engine: Engine<unknown>): EngineLoad {
  return engine.lib !== null ? 'loaded' : engine.failed ? 'failed' : 'loading'
}

/** An engine's place on the dashboard while its chunk loads, or if it failed to. */
function EnginePending({ name, failed }: { name: string; failed: boolean }) {
  return (
    <section className="card chain-card" aria-label={name} aria-busy={!failed}>
      <div className="chain-card-head">
        <div className="chain-id">
          <span className="chain-name">{name}</span>
        </div>
      </div>
      <div className="chain-balance">
        {failed ? (
          <p className="form-error" role="alert">
            Couldn’t load. Check your connection, then reload the page.
          </p>
        ) : (
          <>
            <div className="skeleton skeleton-balance" />
            <div className="skeleton skeleton-caption" />
          </>
        )}
      </div>
    </section>
  )
}
