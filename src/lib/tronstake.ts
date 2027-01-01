// TRON Stake 2.0 for Kailah Wallet: freeze TRX for resources + voting power,
// vote for a Super Representative to earn (~3–5%/yr, set by the network),
// claim rewards (24h cooldown), unstake (fixed 14-day wait), withdraw.
//
// Same security spine as every TRON action: the node builds the unsigned
// transaction, the wallet decodes the raw bytes with its own protobuf reader
// (tron.ts) and REFUSES to sign on any mismatch with the user's request.
// Build-time validation on the node's side (live-verified: it rejects votes
// exceeding TRON Power before anything is signed) plus fail-closed decoding
// means a wrong assumption can only ever block an action, never mis-sign one.
//
// Honesty requirements carried into the UI: unstaking takes a fixed 14 days
// before withdrawal; rewards require voting (staking alone earns nothing);
// staking for ENERGY also makes USDT sends cheaper — often free.
//
// Stake made in another wallet with the same key is read and counted, never
// managed: Stake 1.0 (unstaking it needs UnfreezeBalanceContract) and Stake
// 2.0 delegated to another account (taking it back needs
// UnDelegateResourceContract) are shown as what they are, count toward the
// voting power as the chain counts them, and are left to the wallet that
// made them. Managing them here would be a feature of its own.

import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils'
import {
  assertNoTronInFlight,
  assertTronEnvelope,
  decodeTronRawTx,
  hexAddrToBase58,
  tronAccountJson,
  tronCall,
  tronOwnStake,
  type PreparedTronSend,
  type TronAccountStakeJson,
  type TronChainConfig,
  type TronKey,
} from './tron'

// Through tron.ts's tronCall, paced with every other TRON request: a local
// fetch here skipped the pacing that keeps TronGrid's keyless limit from
// suspending the wallet (bug audit 2026-10-27, BM22; review 2026-10-28).
function stakeCall<T>(chain: TronChainConfig, path: string, body: unknown): Promise<T> {
  return reasonAlone(tronCall<T>(chain, path, body))
}

/** Node validation errors are long Java class names + reason — keep the reason. */
async function reasonAlone<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked
  } catch (e) {
    if (e instanceof Error && /^class [^:]+:/.test(e.message)) throw new Error(e.message.replace(/^class [^:]+:\s*/, ''))
    throw e
  }
}

// ---------------------------------------------------------------------------
// Stake state.

export type TronResource = 'BANDWIDTH' | 'ENERGY'

export interface TronStakeView {
  /** sun the account staked for itself per resource (Stake 2.0): what Unstake can free */
  stakedBandwidth: bigint
  stakedEnergy: bigint
  /**
   * sun of the account's own stake this screen can't unstake or take back,
   * made in another wallet: Stake 1.0 (kept or delegated), Stake 2.0
   * delegated to other accounts, and Stake 2.0 for voting power alone. Still
   * the holder's TRX, and the chain counts all of it as voting power
   * (audit 2026-12-16, r2money2-2).
   */
  legacyStaked: bigint
  delegatedStaked: bigint
  powerStaked: bigint
  /** whole-TRX voting power the chain grants (getAllTronPower), and the votes using it */
  powerTotal: bigint
  powerUsed: bigint
  /** current votes */
  votes: { address: string; count: bigint }[]
  /** claimable voting reward in sun; null when it couldn't be read, which is never 0 */
  unclaimedReward: bigint | null
  /** unstakes waiting out the 14 days */
  pendingUnfreezes: { amount: bigint; availableAtMs: number; withdrawable: boolean }[]
}

interface GetAccountStake extends TronAccountStakeJson {
  address?: string
  votes?: { vote_address?: string; vote_count?: number }[]
}

export async function fetchTronStake(
  chain: TronChainConfig,
  address: string,
): Promise<TronStakeView> {
  const [acc, unclaimedReward] = await Promise.all([
    reasonAlone(tronAccountJson<GetAccountStake>(chain, address)),
    // A lookup that failed, or an answer with no figure in it, is a reward not
    // known. Read as 0 it stood as "Unclaimed rewards 0 TRX", with nothing
    // said and no Claim button (2.9.3 and before).
    stakeCall<{ reward?: unknown }>(chain, '/wallet/getReward', { address, visible: true }).then(
      ({ reward }) => (typeof reward === 'number' && Number.isSafeInteger(reward) && reward >= 0 ? BigInt(reward) : null),
      () => null,
    ),
  ])
  // the same reading of the account as the card's (tron.ts getTronAccount)
  const own = tronOwnStake(acc)
  const votes = (acc.votes ?? [])
    .filter((v) => v.vote_address !== undefined)
    .map((v) => {
      const raw = v.vote_address as string
      return {
        address: raw.startsWith('41') && raw.length === 42 ? (hexAddrToBase58(raw) ?? raw) : raw,
        count: BigInt(v.vote_count ?? 0),
      }
    })
  const powerTotal = own.votingPower / 1_000_000n
  const powerUsed = votes.reduce((s, v) => s + v.count, 0n)
  const now = Date.now()
  const pendingUnfreezes = (acc.unfrozenV2 ?? [])
    .filter((u) => (u.unfreeze_amount ?? 0) > 0)
    .map((u) => ({
      amount: BigInt(u.unfreeze_amount ?? 0),
      availableAtMs: u.unfreeze_expire_time ?? 0,
      withdrawable: (u.unfreeze_expire_time ?? 0) <= now,
    }))
  return {
    stakedBandwidth: own.bandwidth,
    stakedEnergy: own.energy,
    legacyStaked: own.legacy,
    delegatedStaked: own.delegated,
    powerStaked: own.power,
    powerTotal,
    powerUsed,
    votes,
    unclaimedReward,
    pendingUnfreezes,
  }
}

// ---------------------------------------------------------------------------
// Super Representatives to vote for.

export interface TronWitness {
  address: string
  /** display label derived from the SR's published URL */
  label: string
  voteCount: number
}

export async function fetchTronWitnesses(chain: TronChainConfig): Promise<TronWitness[]> {
  const r = await stakeCall<{ witnesses?: { address?: string; voteCount?: number; url?: string }[] }>(
    chain,
    '/wallet/listwitnesses',
    { visible: true },
  )
  return (r.witnesses ?? [])
    .filter((w) => w.address !== undefined && (w.voteCount ?? 0) > 0)
    .sort((a, b) => (b.voteCount ?? 0) - (a.voteCount ?? 0))
    .slice(0, 20)
    .map((w) => {
      // Nile returns hex (41…) addresses even with visible:true — normalize so
      // the UI shows T… addresses and votes verify against decoded bytes.
      const raw = w.address as string
      const address = raw.startsWith('41') && raw.length === 42 ? (hexAddrToBase58(raw) ?? raw) : raw
      // The hostname is self-published by the SR, so a lookalike can brand
      // itself as anyone; the short address beside it is what to verify.
      const shortAddr = `${address.slice(0, 4)}…${address.slice(-4)}`
      let label = address
      try {
        const host = new URL(w.url ?? '').hostname.replace(/^www\./, '')
        if (host) label = `${host} · ${shortAddr}`
      } catch {
        // keep address as label
      }
      return { address, label, voteCount: w.voteCount ?? 0 }
    })
}

// ---------------------------------------------------------------------------
// Prepared actions. All reuse PreparedTronSend so broadcastTronSend signs and
// sends them identically (txID recomputed from raw bytes, decode-verified).

export type TronStakeAction = 'freeze' | 'vote' | 'claim' | 'unfreeze' | 'withdraw'

export interface PreparedTronStake extends PreparedTronSend {
  action: TronStakeAction
  resource: TronResource | null
  votes: { address: string; count: bigint }[] | null
}

const MISMATCH =
  'The transaction the network node returned does not match your request — refusing to sign it. Nothing was sent and your coins are untouched.'

interface BuildResult {
  raw_data?: unknown
  raw_data_hex?: string
  txID?: string
}

/**
 * Has the node build a stake action. One TRON transaction is in flight at a
 * time, stake actions included, and that is asked BEFORE the build: the
 * transaction expires a minute after it, and the question can sit out a pause
 * of the service's (tron.ts tronPause). Asked after it, an action confirmed
 * within its review's time could reach the node with less than a second left
 * (review 2026-12-25).
 */
async function build(chain: TronChainConfig, path: string, body: unknown): Promise<BuildResult> {
  await assertNoTronInFlight(chain)
  return stakeCall<BuildResult>(chain, path, body)
}

function finish(
  chain: TronChainConfig,
  key: TronKey,
  action: TronStakeAction,
  r: BuildResult,
  verify: (d: ReturnType<typeof decodeTronRawTx>) => boolean,
  extras: { resource?: TronResource | null; votes?: { address: string; count: bigint }[] | null; amount?: bigint },
): PreparedTronStake {
  if (!r.raw_data_hex) throw new Error(MISMATCH)
  const decoded = decodeTronRawTx(r.raw_data_hex)
  assertTronEnvelope(decoded, 0n) // stake ops are bandwidth-only: fee_limit stays 0
  if (decoded.contracts.length !== 1 || decoded.contracts[0]?.owner !== key.address || !verify(decoded)) {
    throw new Error(MISMATCH)
  }
  const computedId = bytesToHex(sha256(hexToBytes(r.raw_data_hex)))
  if (r.txID !== undefined && r.txID !== computedId) throw new Error(MISMATCH)
  return {
    chain,
    asset: 'trx',
    to: key.address,
    amount: extras.amount ?? 0n,
    estimatedFeeSun: 270_000n, // bandwidth-only actions; shown as "~0.27 TRX or free"
    feeLimitSun: 0n,
    createsAccount: false,
    rawDataHex: r.raw_data_hex,
    rawData: r.raw_data,
    txID: computedId,
    expiration: Number(decoded.expiration),
    timestamp: Number(decoded.timestamp),
    action,
    resource: extras.resource ?? null,
    votes: extras.votes ?? null,
  }
}

export async function prepareFreeze(
  chain: TronChainConfig,
  key: TronKey,
  amount: bigint,
  resource: TronResource,
): Promise<PreparedTronStake> {
  if (amount < 1_000_000n) throw new Error('Stake at least 1 TRX.')
  const r = await build(chain, '/wallet/freezebalancev2', {
    owner_address: key.address,
    frozen_balance: Number(amount),
    resource,
    visible: true,
  })
  return finish(chain, key, 'freeze', r, (d) => {
    const c = d.contracts[0]!
    return c.type === 'FreezeBalanceV2Contract' && c.amount === amount && c.resource === resource
  }, { resource, amount })
}

export async function prepareUnfreeze(
  chain: TronChainConfig,
  key: TronKey,
  amount: bigint,
  resource: TronResource,
): Promise<PreparedTronStake> {
  const r = await build(chain, '/wallet/unfreezebalancev2', {
    owner_address: key.address,
    unfreeze_balance: Number(amount),
    resource,
    visible: true,
  })
  return finish(chain, key, 'unfreeze', r, (d) => {
    const c = d.contracts[0]!
    return c.type === 'UnfreezeBalanceV2Contract' && c.amount === amount && c.resource === resource
  }, { resource, amount })
}

export async function prepareVote(
  chain: TronChainConfig,
  key: TronKey,
  votes: { address: string; count: bigint }[],
): Promise<PreparedTronStake> {
  if (votes.length === 0 || votes.some((v) => v.count <= 0n)) {
    throw new Error('Nothing to vote with — stake TRX first.')
  }
  const r = await build(chain, '/wallet/votewitnessaccount', {
    owner_address: key.address,
    votes: votes.map((v) => ({ vote_address: v.address, vote_count: Number(v.count) })),
    visible: true,
  })
  return finish(chain, key, 'vote', r, (d) => {
    const c = d.contracts[0]!
    if (c.type !== 'VoteWitnessContract' || c.votes === null || c.votes.length !== votes.length) {
      return false
    }
    return votes.every((v, i) => c.votes![i]!.address === v.address && c.votes![i]!.count === v.count)
  }, { votes })
}

export async function prepareClaimReward(
  chain: TronChainConfig,
  key: TronKey,
): Promise<PreparedTronStake> {
  const r = await build(chain, '/wallet/withdrawbalance', {
    owner_address: key.address,
    visible: true,
  })
  return finish(chain, key, 'claim', r, (d) => d.contracts[0]!.type === 'WithdrawBalanceContract', {})
}

export async function prepareWithdrawUnfrozen(
  chain: TronChainConfig,
  key: TronKey,
): Promise<PreparedTronStake> {
  const r = await build(chain, '/wallet/withdrawexpireunfreeze', {
    owner_address: key.address,
    visible: true,
  })
  return finish(
    chain,
    key,
    'withdraw',
    r,
    (d) => d.contracts[0]!.type === 'WithdrawExpireUnfreezeContract',
    {},
  )
}
