# Dogecoin's funding transactions: where they come from (2.9.1)

Status: **released in 2.9.1**. Measured 2026-12-17
and 2026-12-18 (UTC) from one Mac, keyless, with the `Origin` of each place
the wallet runs: the web app, the mirror and the extension.

## 1. The problem

A Dogecoin coin is spent with its funding transaction's full bytes: legacy
(p2pkh) signing commits to the amount only through them, so `txbuild.ts`
refuses a funding transaction that doesn't hash to its txid. That check is
what stops a lying data service from inflating a coin's value into a huge
fee, and it stays as it is.

The bytes came from BlockCypher alone, on its keyless allowance of about 100
requests an hour per IP (shared with Litecoin's last backup). Bitcore lists
coins but has no raw endpoint. They were kept in memory for the page only,
so every reload, and every opening of the extension's window, asked for
every coin's bytes again. On 2026-12-17, during the owner's first real
swaps, BlockCypher answered 429 while Bitcore answered: the scan marked its
coins incomplete, and every Dogecoin send and swap stopped ("Couldn't load
every coin in the wallet just now…") until the hour turned. Shared IPs (VPN
exits, offices) would hit it more. A paid key would be shared by every user
and can't stay secret in a browser wallet, and the owner chose no proxy.

## 2. Step 1: each funding transaction once per device

`rawtxcache.ts` keeps verified bytes in the encrypted secure store
(`kailah.sec.rawtxs`, a known name: loaded at unlock, removed by erase),
across reloads. Hashed again when read back; written only by the scan that
asked for them, under the unlock it began in, never while locked (a source
asked on Bitcore's behalf keeps them in memory only); bounded (200
transactions, 200,000 hex characters in all, none over 20,000). A write never
pushes anything out: what doesn't fit stays in memory for the page. Room is
made only by a complete Dogecoin scan (`scanner.ts`, `rawTxPruner`), which
lets go of the entries it held at its start that no coin needs any more,
never another window's new coin or another chain's. Two windows keep each
other's entries, refused writes and prunes included (`setSecureMerge`).
check-bitcore I1 to I10b, check-scanner S14.

An independent review of the first version (2026-12-18) found two real bugs,
fixed as above: bytes Bitcore borrowed from SoChain or BlockCypher were
written under the session of the moment, so after an erase and another
wallet's unlock they landed in the new wallet's store; and an eviction by
age (entries unused for 30 days gave way when full) dated an entry only when
written, so after weeks of reads with no new coin one new coin pushed out,
one by one, the coins the same scan read next: 191 fetches for one coin. The
scan's own list of coins replaced the clock.

A second, multi-agent review (five reviewers, each finding verified by one
that tried to refute it) confirmed one more way the first bug happened: a
scan went on after an erase (since 2.9.2 only a form's own does), and each
coin read it started after the next
wallet's unlock took that unlock. The scan's own unlock now travels with
every coin read (`AddressApi.getAddressUtxos`), and a provider never takes it
itself (check-scanner S15). It also had the health check fail, not excuse,
SoChain being down while BlockCypher is down too, and PRIVACY.md name the one
case an erase leaves these copies behind: a website tab still running 2.8.2
or earlier.

**Measured, live, through the real providers.** The public test wallet's
Dogecoin account holds no coins any more (its coins were swept), so its
encrypted store was opened and two public addresses holding one coin each
were read the way a send's fresh scan reads them, as two page loads:

| | BlockCypher requests, first page | after a reload |
| --- | --- | --- |
| before (2.9.0) | 5 (tip 1, coin lists 2, raw 2) | 5 (raw 2 again) |
| after (step 1) | 5 (tip 1, coin lists 2, raw 2) | 3 (raw 0) |

So a coin's funding transaction now costs one request per device instead of
one per page load. The two transactions take 3,341 characters of storage.

## 3. Step 2: a second source, behind BlockCypher

Wanted: keyless; raw bytes (or enough to rebuild them) by txid; readable by
a browser at all three origins; unconfirmed transactions too (a coin just
received is often still in the mempool); reliable over hours; and terms that
allow a wallet like this one, whose swaps earn a fee.

| Service | Bytes by txid | Keyless limit | CORS, three origins | Unconfirmed | Terms, keyless | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **SoChain** (Block.io), `sochain.com/api/v3` | rebuilt from `/transaction/DOGE/<txid>`, which names every field; `/unspent_outputs` also carries `tx_hex`, by address | 2,500 a UTC day per IP; six at once all answered | `*`, on refusals too | yes | allowed, in one's own applications | **chosen** |
| Tatum gateway, `dogecoin-mainnet.gateway.tatum.io` | `/rest/tx/<txid>.hex`, and JSON-RPC `getrawtransaction` | 5 a minute per IP (documented; the 6th answered 429 with `Retry-After: 60`, readable); batches paid only | echoes the origin, preflight allowed | yes | "Free-tier customers without a Paid Subscription may not use the Platforms and/or Services for commercial purposes" | works, terms rule it out |
| Blockchair, `api.blockchair.com` | `/dogecoin/raw/transaction/<txid>` | 1,440 a day and 30 a minute | `*` | missed fresh mempool transactions | keyless only for personal, testing, non-commercial or academic use; it blocked all keyless requests for a while in July 2025 | ruled out |
| Trezor's Blockbook, `doge1.trezor.io` | `/api/v2/tx/<txid>` has `hex` | — | — | — | — | 403, a Cloudflare bot check (scripts) |
| dogechain.info → dogechain.com | no hex, no scripts (can't rebuild) | 120 a minute | yes | — | — | ruled out |
| Others | SoChain v2 is retired; chain.so redirects; cryptoID no longer serves Dogecoin; NOWNodes, QuickNode, GetBlock need a key; Atomic Wallet's Blockbook 404s; dogeblocks.com answered 502 | | | | | ruled out |

**How SoChain is used.** It has no raw endpoint, but its transaction answer
names every field of the legacy serialization: version and lock time; each
input's prevout (null for a coinbase), scriptSig and sequence; each output's
value (a decimal string with 8 decimals) and script. `sochain.ts` writes the
bytes from them and `rawtxcache.ts` keeps them only if they hash to the txid
asked for, exactly as it does BlockCypher's hex: a field wrong, by a lie or
by the answer changing shape, and the bytes hash to something else and are
refused. Rebuilt bytes matched for every transaction tried by hand: a
coinbase, 1 to 11 inputs, 1 to 5 outputs, confirmed and unconfirmed, and the
test address's 3-input funding transaction byte for byte with BlockCypher's.

**Its place.** `networks.ts` lists it third for Dogecoin, a backup with a
budget that serves raw transactions alone (`ProviderApi.rawOnly`). The
FailoverClient asks it for nothing else, and only once BlockCypher has failed
that request or is cooling down; Bitcore's borrowed bytes go through a
FailoverClient of their own (`api.ts` `buildProviders`), so a BlockCypher
that has spent its hour is asked once and then left to cool down for 60 s,
not once per coin. SoChain's 429 is final for the request. Its answers never
make the chain read as running on a backup. check-bitcore J, check-failover
L, check-headers B and E10 to E10c; `check-providers.mjs sochain` and
`npm run check:health` live.

**The incident, replayed live.** BlockCypher refused on this Mac the way a
browser sees its spent hour (every request a network error, as its
CORS-less 429 reads); Bitcore and SoChain real; the same two public
addresses, now holding three coins:

| | Coins read | Coins with verified bytes | Requests |
| --- | --- | --- | --- |
| before (2.9.0) | none: both addresses failed, "Couldn't reach the network data service…" | — | BlockCypher tried 5 times |
| after, first page | 3 | 3, from SoChain | BlockCypher tried twice (start-up and one coin, then it cools down), SoChain 3 |
| after, a reload | 3 | 3, from the device | BlockCypher tried once (start-up), SoChain none |

**Reliability.** §4.

## 4. Reliability probes

Every 5 minutes, each request from one of the three origins in turn (the web
app, the mirror, the extension), from one Mac:

- **SoChain, the chosen source:** a fresh unconfirmed transaction (picked
  from a mempool listing) and a fixed old one, the bytes rebuilt from the
  answer and hashed.
- **The others, beside it:** the same old transaction and a fresh one from
  Tatum, Blockchair and Trezor's Blockbook, and an unspent-outputs page from
  SoChain.

The Mac slept for most of the first night's run (macOS deep idle), so that run
sampled only while it woke; the third ran awake, every 5 minutes without a
gap.

| Source and call | Verified | Typical time (95th percentile) | Notes |
| --- | --- | --- | --- |
| **SoChain** `/transaction`, rebuilt, unconfirmed | 41 of 41 | 0.16 s (1.1 s) | 129 bytes to 90 KB |
| **SoChain** `/transaction`, rebuilt, old | 42 of 42 | 0.09 s (0.2 s) | |
| SoChain `/unspent_outputs` page (`tx_hex`) | 17 of 17 | 0.2 s (0.8 s) | over 5 hours, sparse |
| Tatum `/rest/tx/<txid>.hex`, old | 16 of 17 | 0.2 s | the miss: a network error as the Mac woke |
| Tatum, unconfirmed | 14 of 17 | 0.2 s | one 429 (this Mac's own sixth request in a minute), two network errors as the Mac woke |
| Blockchair raw, old | 8 of 9 | 0.3 s | the miss: a network error as the Mac woke |
| Blockchair raw, unconfirmed | 11 of 17 | 0.9 s | five answers without the fresh transaction, one timeout as the Mac woke |
| Trezor Blockbook | 0 of 17 | 0.1 s | 403 (Cloudflare) |

SoChain: 83 of 83 transactions rebuilt and verified (2026-12-18, 03:17 to
04:35 and 13:57 to 16:52 UTC), every answer readable from all three origins,
76 of the day's 2,500 keyless lookups spent by the three-hour run. Its
unconfirmed answers take longer at times (up to about 2 s overnight) than its
old ones. Every failure the other sources showed outside their own refusals
came in the seconds the Mac woke, at the same moments for all of them.
