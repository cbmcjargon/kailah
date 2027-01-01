# Kailah Wallet — maintenance notes

Self-custody browser wallet, v2.9.4: four engines — UTXO (BTC/DOGE/LTC),
EVM (USDC+ETH on Base/Ethereum/Arbitrum + BNB on BSC, no explorer API there),
Solana (SOL + SPL USDC + Jupiter swaps + native staking via hand-built
stake-program instructions in solstake.ts), TRON (TRX + USDT-TRC20 + Stake 2.0 via tron.ts/tronstake.ts — the node builds raw txs and the wallet DECODES the protobuf bytes
and refuses to sign on any mismatch (check-amounts B17); TronGrid keyless, Nile
practice twin).
Ledger hardware accounts for BTC/LTC (docs/hardware-signing.md): xpub-only
accounts beside the seed ones, signed on the device — Bitcoin app via PSBT
(src/lib/ledger/btcapp.ts), Litecoin via the legacy protocol (legacyapp.ts);
no Ledger npm packages. Cross-chain swap (docs/cross-chain-swap.md): Bitcoin,
Dogecoin or Litecoin into another coin the wallet holds, through THORChain
(xswap.ts, xswapcfg.ts, xswaplog.ts, txbuild.buildSwapTx); built 2026-12-08
on branch xswap, switched ON there on 2026-12-16 once the owner registered
the fee name, klh (XSWAP_NAME and the two pins beside it hold it and its
record), and released in 2.9.0: every build shows a Swap button on those
three cards for seed accounts in real mode and can send REAL swaps
(ops/cross-chain-swap-design.md, "Switching it on").
Live: https://kailah-wallet.netlify.app and the Chrome
Web Store (since 2026-10-31; the owner uploads a CRX signed with their upload
key, never a zip, since 2026-11-13; docs/extension.md).
Read README.md first; contracts live in src/lib/types.ts (header comments are
the module API docs). The project is COMPLETE — sessions here are maintenance,
not feature building, unless the user asks for something new.

## Commands
- `npm run dev` (port 5173; use the wallet-dev launch config, never Bash)
- `node scripts/serve-dist.mjs` (port 4173; the dist-preview launch config) serves
  the production build WITH public/_headers — the only way to exercise the CSP
  (Trusted Types, connect-src) locally; the Vite dev server sends no headers.
- `npm run typecheck` — strict, must stay at zero errors
- `npm run build` → dist/
- `npm run build:extension` → dist-extension/ (MV3 Chrome extension of the same
  source; docs/extension.md). Its CSP is read from public/_headers at build
  time and the build checks its own output, so a provider host change needs
  no extension edit; it also refuses a page without index.html's static
  "Opening Kailah Wallet…" line, which shows only when the app's script
  doesn't load (BOOT_FALLBACK; check-headers G). Extension-only code paths sit behind IS_EXTENSION
  (src/platform.ts), a build constant: the web dist/ must stay byte-identical
  whether or not that code exists.
- Deploy: Netlify (`npx netlify-cli deploy --prod --dir=dist --site …`) and the
  nginx mirror (`deploy/vps-redeploy.sh`, which also regenerates the mirror's
  security headers from public/_headers, so redeploy it whenever the CSP hosts
  change, and gives HTML "Cache-Control: no-cache" through
  deploy/nginx-site.awk, which check-headers C runs offline; verify:live
  fails a page a browser may reuse). The marketing site (site/, a static
  page with its own CSP; site/README.md) is a separate Netlify site and
  mirrors to the same box with `deploy/site-redeploy.sh` as its own server
  block, never through the wallet's. Site ID, host and access live in ops/infrastructure.md, which is
  private (see "Public repository" below): @ops/infrastructure.md
  The Netlify CLI rewrites .netlify/netlify.toml's `publish` to this Mac's
  absolute path on every deploy. Restore `publish = "dist"` before
  committing, and never `git add -A` right after a deploy without checking.
  The public snapshot's leak scan refuses that path (it caught it once,
  2026-10-25).
- Tests: `npm run check:offline` (keys, txbuild, txv2, qrparse, vault, scanner, hw, pending, netprefs, failover, swapgate, lookalike, contacts, trondecode, bitcore, amounts, sw, headers, sitedemo, xswap, xswaplog —
  no network; this is what CI runs on every push) and `npm run check:live`
  (account, evm, sol, solswap, solstake, tron, xswaplive — real networks; a provider being
  down or rate-limited prints SKIP, never FAIL; what the wallet refused to sign
  is a FAIL, though its words name the network: _live.mjs, check-amounts B17d).
  check-providers.mjs is run by
  hand only when provider code changes (it burns BlockCypher's ~100/hr DOGE
  budget); check-sol/check-solswap do REAL devnet broadcasts, which is fine —
  devnet coins are worthless. check-xswaplive only READS (GETs to the swap
  network's two servers, with the public test addresses; about 41 a run,
  stopped at 56; the fee it passes is built in the run from the network's
  own record of a stranger's name, none of it written in the file, except
  D9's one quote, asked with the wallet's own fee (xswapFee(), klh) and
  held to the wallet's own checkQuote; D10 asks the network's own short
  code for each coin that has one and holds the wallet's table to it): no suite
  broadcasts a swap, there is no test network for one, and real swaps are
  the owner's step. It reads a 4xx as xswap.ts's getOne does (outcome()):
  only one in the network's own form (JSON, a numeric code and a message
  that isn't the stale-chain one) is a refusal, which can FAIL a check; any
  other 4xx is a server not answering, a SKIP. A0 holds its two texts to
  xswap.ts's STALE_SERVER and NO_SUCH_NAME, and check-xswap H8g, offline,
  holds outcome() itself to the wallet's reading (it lifts the function
  from the file's text, so keep it self-contained). check-xswap runs on
  answers recorded 2026-12-08, with five one-piece quotes and two name lookups of
  2026-12-09 (scripts/fixtures/thorchain-answers.json: strangers' swaps with
  their addresses and ids replaced by made-up ones; keep it so). check-xswaplog
  holds the record store alone (moves, notes, rows this build can't read, a
  newer list, two windows on one storage).
- `npm run check:health [-- network-or-host]` — LIVE, by hand and before every
  release: gives every host in connect-src the calls the wallet really makes
  and a browser's permission check for both sites and the extension
  (scripts/health-probes.mjs; check-headers E tests how it reads answers). Exit
  1 means a service answers but can't do its job, or a job has nothing
  answering, except a job of backups alone (Dogecoin's raw-transaction
  source, SoChain), which is a note while BlockCypher, serving the same
  transactions, answers, and fails when it doesn't (check-headers E10b,
  E10c). Busy, silent or bot-checked services are notes: that can be this
  machine. It spends ten of BlockCypher's ~100/hr (each of its two services
  gets two calls, then its first call again from each of the three places
  for the permission check). The swap network's two servers (2026-12-08)
  are a job of their own and the one job that needs
  EVERY server, because the wallet refuses every swap unless both answer and
  agree: each gets the eight calls a swap makes (the addresses to pay, the
  vault list, the pools, the network's settings, the block height, the
  addresses as of a block named by number, ten back, a one-piece Dogecoin to
  Bitcoin quote to the public test address, the progress of an id of 64
  zeros), and the job FAILS when either one gave no usable answer (for this
  job one server down is what "nothing answering" is for the others) or
  answers but can't do the work: a settings list with none of the names the
  wallet reads for a pause of payouts, or a named block answered with
  another block's list, is that. The browser permission check asks every
  other service about its first call alone, from both sites and the
  extension, so what it spends of BlockCypher's budget is unchanged; each
  swap server is asked every one of those calls again from the mirror's
  origin and the extension's (the fee name's record too, now that one is
  set: about 27 requests a server, 24 with no name), and the job FAILS
  when a browser at any of the three would be refused one of those
  answers; a busy or silent
  answer there is a note that says what went unchecked (health-probes.mjs
  browserAccess, check-headers E9q). A server saying its own copy of the
  chain is behind (xswap.ts STALE_SERVER, in the network's own form) is
  read as the wallet reads it, as no answer: from the mirror or the
  extension a note, and from the run's own origin a server with no usable
  answer, which fails the job as a 503 does (check-headers E9d2). One that
  is busy or bot-checked is a note, as for every service. What the network
  itself is doing is a note too: a coin or pair it has halted, Bitcoin,
  Dogecoin or Litecoin payouts it has paused, and the two servers listing
  different active vaults (a vault change does that for a while, and the
  wallet refuses meanwhile). XSWAP_NAME is set (klh, since 2026-12-16), so
  each server is also asked for the name's record: the job FAILS when the
  wallet's own checkFeeName refuses what the two answered, and a
  registration ending within 60 days is a note; a build with the name
  empty asks nothing about it. check-headers E9 to E9q2 test that reading
  offline, E9q2 by running the probe itself (health-probes.mjs
  probeService). Since 2.9.0 live copies call those servers whenever
  someone swaps or follows a swap, so a swap failure there is an outage for
  every user who swaps.
- `npm run verify:live [origin …]` — after `npm run build`, fetches every dist/
  file from both origins (or the ones given) and byte-compares it with the
  local build, plus all seven public/_headers headers on every response. Its
  one normalization is Netlify's fixed hosting comment in HTML.
  `npm run digest` prints the build digests CI prints for every push.
  It can only MATCH a build of the commit that was deployed: run
  verify:live from a build of the released commit.
- Git: `main`; CI = .github/workflows/ci.yml. Commit every change.

## Public repository
- ops/ is private: infrastructure, accounts, release steps. Never copy host
  names, account state, keys or local paths into tracked files outside ops/.
  The public copy is cut by `ops/make-public-snapshot.sh`, which exports the
  committed tree without ops/ and fails on any leak it knows to look for
  (ops/public-release.md).

## Hard rules
- The service worker (public/sw.js) must NEVER cache application code — only
  the static offline screen. A cached wallet is a security hole. The offline
  screen's own two files (offline.css, icon.svg) are served from that cache
  when the network fails, by exact path; check-sw runs the worker and
  proves nothing else is cached or answered from the cache. They are cached
  once, at install, past the browser's HTTP cache (C8): a change to any of
  them needs a new OFFLINE_CACHE name (kailah-offline-v2 since 2026-12-16,
  shipped in 2.9.0), or installed copies keep the old files (check-sw C7;
  D1 pins the files' digest to the name, so a change fails CI until it is
  pinned, under a new name once the current one has shipped).
- First load is code-split: Shell.tsx (welcome/lock) is the main chunk, App.tsx
  (unlocked wallet + UTXO stack) loads on unlock, and src/engines/ loads EVM,
  Solana and TRON when the dashboard renders, with modals lazy. A static value
  import of lib/evm|sol|tron (or their components) from Shell, App or Dashboard
  pulls that engine into an earlier chunk (type imports are fine); check the
  chunk sizes `npm run build` prints. lib/xswap.ts, the one module that
  calls the swap network, is held to the same rule (2026-12-08): it is
  value-imported ONLY by components/XSwapModal.tsx and reached elsewhere
  only through a dynamic import('../lib/xswap') (XSwapWatch, the status
  check). Everything the App chunk needs of a swap (Dashboard, ChainCard,
  TxRow, TxDetailModal, BumpModal, SendModal, the hooks, xswapwords.ts)
  comes from the light modules xswapcfg.ts and xswaplog.ts, which import no
  engine, no transaction builder and nothing that calls a network. Write a
  type import as `import type { … } from '…'`, never `import { type … }`:
  the graph walker (check-contacts G7) exempts only the first form.
  XSwapModal is a lazy chunk in its OWN ChunkBoundary, as the Contacts page
  is (below).
- Hardware path: only signatures come back from a device; hwsign.assembleSigned
  verifies each against our own BIP143 digest and the reviewed outputs/fee
  before anything is broadcast. Never accept a device-serialized transaction.
  Any Ledger protocol fix lands with an emulator case in scripts/check-hw.mjs.
- CSP `connect-src` (public/_headers AND .netlify/netlify.toml — keep in sync)
  must list exactly the hosts called by networks.ts providers + prices.ts +
  evm.ts (Base RPCs + blockscout) + the sol.ts/tron.ts RPCs + solswap.ts
  (Jupiter Swap V2, api.jup.ag) + xswap.ts (the swap network's two servers,
  2026-12-08). PRIVACY.md lists the same hosts. It promises
  a new effective date with every change, so move the date on its third line
  in the same commit as any edit to its text.
  check-headers B proves both ways (nothing missing, nothing stale) from the
  modules' own configs, and that no other module calls fetch. xswap.ts's
  hosts are written in ONE place, XSWAP_SERVERS in xswapcfg.ts, which
  check-headers and check:health both read: xswap.ts holds no "https://" at
  all, code or comment (B3c), xswapcfg.ts holds those two addresses and no
  other, comments included (B3d), and PRIVACY.md names each host with its
  operator, gateway.liquify.com (Liquify) and lcd-thorchain.keplr.app
  (Keplr) (B6). B3 greps every file under src/ for the text "fetch(",
  comments included, so a swap screen or helper that so much as mentions it
  fails CI: only the modules B3 counts may hold it.
- The EVM engine (evm.ts, USDC on Base) is intentionally separate from the
  UTXO stack: account model, viem signing with pinned chainId, no address
  rotation. Never blind-retry a failed EVM broadcast with a FRESH nonce: a
  retry after an unclear failure re-signs at the SAME nonce, +10 % fee, so
  it replaces the first attempt instead of paying twice (a fresh nonce is
  the unsafe one). broadcastEvmSend asks each RPC itself (submitEvmTx; a
  yes is the transaction's own hash, or the RPC's error that it already
  has it) and drops the record only when every RPC asked refused (allow-listed reasons);
  never let viem's fallback pick the error (bug audit 2026-10-27, BM1). The
  same-nonce retry ends only in prepareEvmSend, once that nonce is used: an
  attempt on record mined or reverted, or the chain's mined count is past
  it (EvmNonceSettled; BM14) — then the form takes a fresh nonce. Never
  clear the retry nonce on a broadcast failure, "nonce too low" included:
  a refused "Replace it" usually means the send it replaced just mined,
  and only the same-nonce retry finds that out (review 2026-10-28). A
  first try takes the ledger's gate in prepareEvmSend, before the nonce
  and the in-flight check, and broadcastEvmSend records under it: a send
  another window records at that nonce during the review would otherwise
  be replaced by this Confirm (fees fell 10 %), and its payee never paid
  (review 2026-12-11). A same-nonce retry takes no gate. A refusal with
  nothing sent (pending.NotSent) neither sets nor clears the retry nonce.
- Swaps carry a 0.5% fee (SWAP_FEE_BPS, written in fees.ts so Settings can
  state it without the engine; solswap.ts enforces it) into
  SWAP_FEE_ACCOUNT (solswap.ts), disclosed on the form, the review screen,
  Settings (Fees, built from the constant), README, PRIVACY.md and the
  store description. Settings' Fees section is where every Kailah fee is
  stated together: none on sending, receiving, staking or holding, each
  swap's rate from its own constant (check-swapgate F2, check-xswap L15).
  Changing the rate or the account is a deliberate edit to all
  of those plus the check-swapgate expectations, never a side effect. The
  fee wallet itself pays none (swapFeeBpsFor): its USDC account IS the fee
  account. Routes through a third token get a CloseAccount appended for the
  intermediate token account Jupiter opens (intermediateCloses); without it
  the stranded rent trips the SOL-cost bound and the swap is refused.
- The cross-chain swap's fee is the same 0.5% (XSWAP_FEE_BPS, xswapcfg.ts)
  and works nothing like SWAP_FEE_ACCOUNT: the swap network takes it from
  what it pays out and credits it to XSWAP_NAME, which the wallet writes
  into every instruction (":NAME:50"). No simulation proves it: what binds
  is the wallet's own ":50", and checkQuote refuses a quote whose itemized
  fee isn't 0.5% of the swap, within 2% of the fee or two units (recorded
  quotes ran 49.998 to 50.009 bps, 48.8 on a tiny one). It is disclosed on
  the form and the review ("Includes a 0.5% Kailah fee, collected by the
  swap network.", the figure built from the constant), in Settings (Fees,
  only while swaps are on, the same constant), in README,
  PRIVACY.md, docs/cross-chain-swap.md, docs/extension.md, the store
  description and site/ (since 2.9.0).
  Changing the rate or the name is a deliberate edit to all of those plus
  TRADEMARK.md's table (check-swapgate F3) and the check-xswap
  expectations. WHO is paid is the name's record, not the
  name: with no payout coin chosen the network pays the fee in its own
  coin, on every swap, to the one address the record lists for its own
  chain; with one chosen the fee builds up there and is paid in that coin
  past a threshold. A lapsed name can be registered again by anyone and an
  owner can repoint a record, so the record is pinned beside the name:
  XSWAP_NAME_OWNER and XSWAP_NAME_PAYS (both "thor1…"), and, only with a
  payout coin, XSWAP_NAME_ASSET and XSWAP_NAME_ASSET_PAYS (both set or both
  '', and '' is what this version recommends). xswapOn() needs the name and
  the first two. checkFeeName holds BOTH servers' records to the pins before
  every swap, so swaps stop in every installed copy the moment the record
  says anything else: a planned change of owner, paid address or payout
  coin costs a release that accepts both the old pair and the new one FIRST
  (this version holds one; that release changes checkFeeName), or swaps are
  on hold until one is out. The fee is passed into the pure functions whole
  (`fee: XSwapFee`: name, bps, owner, pays, asset, assetPays) so tests can
  use a name recorded from the network; screens pass xswapFee() and never
  write the object out. The name's LENGTH costs destinations,
  because the instruction is 80 bytes: with a 0x address, USDC on Base fits
  only a name of 3 characters or fewer and USDC on Ethereum 4 or fewer. A
  longer name leaves those two "not offered" (xswapMarket's noFit) and
  every other coin fits, up to 11 characters; past that USDT on TRON goes
  too, SOL past 16, Litecoin past 17 (buildMemo with the public test
  addresses, 2026-12-08). The name registered, klh, has three characters,
  so every coin fits.
- Lookalike-address warning (lib/lookalike.ts, LookalikeWarning.tsx) on all
  four send forms. An address is trusted only when the wallet's own send log
  says it paid it ("sent"), when the user saved it as a contact ("contact"),
  or when it is the account's own; history rows never make one trusted (a
  lying data service could plant a "sent" row). It reads only the history the
  form already has (no extra requests). It warns on three matching characters
  at BOTH ends, or on ONE end alone when that end matches for some 22 bits:
  4 base58 characters (Solana, TRON after its T), 5 bech32, 6 hex, and 5 at a
  legacy base58 start, whose first character is the same for every address of
  its kind (ONE_END_* in lookalike.ts). Fakes copy one end at a time, since
  wallets show "first four … last four": on the owner's own wallet, three at
  both ends caught 6 of the 10 fakes that imitated an address it deals with
  (review 2026-11-10). Don't lower a figure without measuring chance matches
  (check-lookalike G), and build fixtures from made-up addresses: a real
  wallet's counterparties never go into a public test or doc.
- Practice-mode keys are separate: Solana devnet and TRON Nile derive at
  coin type 1 (SOL_PRACTICE_PATH / TRON_PRACTICE_PATH), the UTXO testnet
  already did. A chain's binding comes from the node (Solana's blockhash,
  TRON's ref_block), so a practice signature from the REAL key would be
  mainnet-valid if the practice node lied (audit 2026-10-26). App.tsx holds
  both keys and picks by mode; wipe() zeroes both. Base Sepolia is the
  exception: it uses the real 0x key, and what protects real coins there is
  the chain ID from EVM_CHAINS (84532) in every signed transaction. Keep it
  from our config, never from a node. Public wording (README, site/,
  site/rob/) says both halves, so never write that every practice network
  has its own keys.
- All amounts are bigint smallest-units everywhere. No floats in money math.
- Secrets (mnemonic, private keys) exist only in memory; never log/store them.
  Private keys are zeroed on lock/erase; erase must clear every kailah.* key
  (clearSecureStore removes every kailah.sec.* key, not only the names this
  build knows: a later build's blobs went unerased; audit 2026-12-16).
  A lock the user asks for (the header's Lock, Settings › Lock now) reaches
  every open window of the wallet (Shell's BroadcastChannel
  'kailah-session'); the idle auto-lock locks only its own window. The
  biometric record names the vault it was made for (its salt, vaultId()):
  one made for another vault is refused and removed, and an enrollment that
  finishes after the vault changed in another window writes nothing (audit
  2026-12-16; check-vault SH2, SH6). The v1 -> v2 upgrade's record names
  the record it replaced (`from`, vaultUpgradedFrom): the same wallet, so
  a biometric record made for it still opens it (SH6h). A word of the recovery phrase is never
  cut off on screen: phones show the phrase in two columns (check-vault).
- DOGE scans are sequential and cache-seeded on purpose (BlockCypher budget).
  Background polls MUST stay quick-mode (scanAccount quickCheckAgainst) at the
  600s cadence; tip heights come from the kailah.tipcache.v1 fallback (a
  quick poll asks for a live tip only while a payment still shows its
  confirmation count, under 6; review 2026-10-28). Full
  gap scans on every poll previously burned the ~100/hr budget and produced
  CORS-less 429s that browsers report as "Load failed".
- Rate limits are handled in ONE place, the FailoverClient (api.ts). A
  provider that pushes back (a visible 429 from a provider without a
  budget: a budgetLimited one's 429, BlockCypher's or blockstream.info's
  spent hour or SoChain's spent day, is final for the request; or, from a
  burst-limited esplora host, a network error right after a success) is
  paused for every request and retried after 1.5/4/8 s; a budgetLimited
  provider (BlockCypher, blockstream.info, SoChain) is never spent to dodge
  the active provider's pause; a provider that never answered is down
  for 60 s. The start-up probe starts on the first provider IN CONFIGURED
  ORDER that answers, never on the fastest. After a failed scan, background
  polls of that account back off 1→2→4→8→10 min (lib/pollbackoff.ts; a
  refresh, unlock or mode change never waits, and a wait with more than those
  10 left was set before the clock was put back, and is over: K4c): a failed
  full gap walk used to be resent every 60 s. Testnet4's backup is
  blockstream.info, backupOnly
  and budgetLimited like Litecoin's (about 700 requests an hour per IP; one
  restore of the test wallet took ~200 in October and 753 by 2026-12-22,
  its practice account then holding 209 used addresses):
  mempool.emzy.de's testnet4 404s address lookups, so it is no backup.
  The device's clock can be put back while the wallet is open (2.9.3): a pause
  or a cooldown that would end later than any can is over (FailoverClient's
  pauseEnd and isCooling; nothing else may read them, check-failover O7), a
  last answer dated ahead by more than 30 s isn't recent (a clock put right by
  a second or two changes nothing, O4c), and no turn in the queues of
  BlockCypher, Bitcore and SoChain waits longer than its gap (TronGrid's keeps
  no date at all: the next rule). Before,
  lookups could fail, or wait until the clock caught up, a payment too. The
  same rule, a date further ahead than it was ever set is over, holds for
  the other dates in memory that can hold a lookup, a check or a notice back
  (review 2026-12-24; not yet for TRON's ten-minute price cache, nor for the
  age of a quote or a review): the rest of
  an EVM or Solana server (evm.ts live, sol.ts rests; check-amounts A8g,
  check-pending V8), a refresh's start and an account's last full scan
  (pollbackoff.ts pollMayStart, partialRescanDue; check-failover K7b,
  check-scanner), an own swap's credit (alerts.ts creditOpen; check-amounts
  D5e2) and the swap watcher's next check (XSwapWatch due; check-xswap K8q). A
  new one needs it too. Never
  clear a pause on a success: with eight lookups out, one that succeeds would
  end it for the other seven (O5). The two timers that guard the screen, the
  idle auto-lock and the recovery phrase's 60 seconds, go by the device's clock
  or the page's own, whichever says more (lib/elapsed.ts; check-vault CK1, CK2).
  Where nothing answered and a service with a budget of its own
  (budgetLimited) was among those asked and refused, the message says it can
  take up to an hour, as the send form's does, whatever the service asked after
  it answered; a deadline passed, or a device offline, is no spent hour (C7 to
  C7f). A web page a service answers with is never shown, one sent as a success
  included, which each browser's JSON error names in words of its own, or one in
  place of the chain's height, a bare number: it says "busy or rate-limited"
  (C7g). Where not one service answered, the words name the internet connection
  first, and a spent hour only after it: with Wi-Fi on and nothing behind it
  every request fails at once, as BlockCypher's spent hour does (its 429 carries
  no CORS headers), and a page can't tell the two apart (C7, C7b, C7h; review
  2026-12-24: the cards blamed the hour alone).
  check-failover proves all of it but the queues of Bitcore and SoChain
  (check-bitcore G2, G3). Don't add retries inside a provider: a second
  layer multiplies requests, and mempool.space and mempool.emzy.de block a
  whole IP for a while after heavy bursts (2026-10-25). Keep live testnet
  scans and burst tests rare: a restore of the test wallet in a browser
  scans its practice account, ~750 requests if it stays in practice mode,
  and check:live's account suite scans it twice (up to about 1,500).
- TronGrid, TRON's one data service, has a limit of its own, kept in ONE place
  too: the line every TRON request waits in (tron.ts tronCall, tronTuning;
  2026-12-25). Without a key it gives 300 credits in each second of its own
  clock, then refuses everything for five seconds. A node call costs 80, an
  account's lists of TRX and USDT transfers 160 and 200, the list of
  representatives 150. So a second has room for three node calls, or for one
  list and nothing else (`room`); a path added later that costs over 100 is a
  list (TronGrid publishes what each costs). The service counts a request
  somewhere between its going out and its answer, so it keeps its room until a
  second after the answer, or after it failed, and for five seconds at most
  while neither has come; counted from the start alone, a connection slow to
  open put four node calls into one second. Node calls start 350 ms apart and
  go ahead of waiting lists: forms wait on them. In 2.9.3 lists went out 350 ms
  after a node call, and the card lost its activity on most refreshes.
  A lookup refused with a pause named, 5 s at most (what TronGrid gives), is
  asked ONCE more, a second after that pause; those that have waited one out
  give up together at the next, so a service that goes on refusing gets one
  request a pause and a form says "busy" after 6 s, not half a minute (one
  refusal at each step of a form still costs a pause each: 27 s for a USDT send
  with four). Never a second retry above it, and never one for a broadcast:
  that goes out once, after a pause already running, and refused it keeps its
  record (check-pending L2d to L2f). A payment's minute runs from the node's
  build, so a broadcast goes ahead of every waiting lookup and is never given
  up on (B12m, B12n), and what may have to wait is asked BEFORE the build: the
  double-pay guard, for a stake action too (tronstake.ts build, L2i). Asked
  after it, one confirmed in time could reach the node with 0.2 s left. A
  payment still waiting its turn when the wallet is locked or erased goes out
  all the same (L2j): its user confirmed it, and one that silently didn't would
  leave its coins behind in a wallet erased the moment after. A lookup waiting
  then is never asked (B12x to B12x4).
  A refusal is over in seconds and what is asked next gets through, so it is
  never read as "not to be had". Where another failed lookup is let by, this
  one stops what asked for it (refusedAsBusy): a USDT send's test run (B12o:
  the review showed twice the cost, and nothing of a transfer the contract
  refuses). A catch that goes on without a TRON lookup, and doesn't say so on
  screen, needs the same. The double-pay guard stops at ANY question about an
  earlier try that gets no answer, its window over or not (pending.ts
  seenBlock, on TRON alone, where one service is asked one question; L2g, L2h,
  V2c): one lost answer, and the review of a second payment came up with
  nothing said of a first that had landed.
  The line keeps no date, only timers, so the device's clock plays no part. A
  browser runs a hidden tab's timers up to a minute late, one that another
  timer started at least, so once no request counts any more the gap after the
  last is over too (tronWait; B12w): each request there waited one out.
  check-amounts B12 to B12y hold all of it, B12d to B12g by running the card,
  the Stake screen and both sends against a made-up service that counts as
  TronGrid does. check-tron asks through the same line; keep it so.
- Practice Bitcoin's backup has an hourly allowance of the wallet's own
  (2.9.2; ProviderApi.hourlyAllowance, 400 in networks.ts): blockstream.info's
  700 or so an hour are the IP's, both Bitcoin networks together, and one
  practice scan could spend them all in 25 s. The FailoverClient counts every
  request it sends that provider, a history's further pages included, in
  memory and per provider: from one page load, so a reload or another window
  starts its own count, and two clients over one provider spend one allowance.
  Once it is spent, a read passes the provider over as final, sends it nothing
  and says so in words of its own ("...has had all the requests this wallet
  sends it in an hour...", in the send form; the practice card keeps its calm
  note), and a regular host that failed within the last minute isn't asked
  again for every lookup. A broadcast and txSeen (the double-pay guard's
  question) are counted and never refused. A clock set back past a request
  frees it early; set back by less than its age, it holds it that much longer.
  REAL Bitcoin's entry for the same service has none and must get none: the
  wallet's own count refused payments the service would have served (review
  2026-12-23). While its backup answers, practice Bitcoin stays in quick mode,
  as Dogecoin always does (App's stayQuick): a list the allowance cut short,
  scanned in full again every ten minutes, spent it for good. That list stays
  short, and the card says so, until mempool.space returns, or until a refresh
  or a change of balance has it read again, which the allowance can cut short
  again, and shorter. The copy stored for the next unlock keeps the mark
  (statecache.ts `short`): without it the list came back as a whole one, for
  the session on Dogecoin and here, whose checks stay quick (check-scanner
  S20d). Only a backup may carry an allowance, since the start-up probe counts
  nothing (check-failover M, check-scanner S4c, S16).
- A UTXO scan stops once nobody wants its result (2.9.2): scanAccount's
  `wanted`, which App answers by scanStillWanted (pollbackoff.ts): no once a
  newer scan has the slot, a lock, an erase or its Ledger account's removal
  has ended it, its network has been hidden, or its mode has been left.
  Before, a restore that switched to real networks at once left the practice
  scan running to its end beside the real one (753 requests, 2026-12-22), and
  a lock left one that was reading coins and history, or a Ledger account's,
  running to its end (a wiped seed account only derives no further address). A
  mode change alone doesn't stop one where requests are scarce, Dogecoin's or
  a real one that a backup is answering: most of those services count by the
  hour, so what it has asked is spent either way, and a finished scan makes
  the next one quick. The question goes with every lookup (types.ts
  BeforeRequest) and is asked before EVERY request: by the scanner before each
  address, by FailoverClient.run before each try, after a pause too, and by
  the providers before each further page or funding transaction, which the
  client those come through asks again before each of its own tries. Asked
  between addresses alone, eight lookups went on asking a refusing service for
  30 s after the stop (review 2026-12-23). So a provider method that makes a
  second request asks `before` first, outside any catch of its own
  (check-failover N). The requests already out, or already waiting their turn
  in BlockCypher's, Bitcore's or SoChain's queue, up to eight an account,
  finish. A no is final (both
  branches are walked at once, and one must not go on alone; when one fails,
  the other stops as well). It ends with ScanStopped, which is no failure: no
  error, no backoff, not the slot's last full scan, and a full refresh the
  user had asked for is made by the slot's next scan (fullAskedRef). Its slot
  stays `loading`: an undecided wallet's pick (netprefs) must read it as
  pending, never go by the old snapshot it may hold, while hiding a network
  goes by the balances it has (knownFunded). A slot is written through
  putSlot, which updates chainStatesRef at once: a refresh queued behind a
  scan starts before React renders. The forms' own scans (Send, Speed up,
  Swap) pass no `wanted`, so nothing stops them (a lock's wiped keys end one
  still looking for addresses). The EVM, Solana and TRON refreshes
  aren't covered: one under way at a lock finishes, but no refresh of any
  network starts after it (endedRef). A background check never shows as
  loading, so an undecided wallet's pick also waits while one is under way on
  any of the nine networks (2.9.3: 2.9.2 waited for the UTXO chains' alone, and
  hid Solana beside "Received 1 SOL"), and for the render its answer is in
  (App's count of ended checks, checkEnded, kept at once in a ref and in the
  state with what each check found): made by the answer before, it hid Litecoin
  while its check was reading coins that had just arrived, and hiding it
  stopped that check. A background check that fails leaves no error either, so
  the pick reads a network with nothing in it whose last check failed as
  "couldn't tell" (realNetworkActivity's `checkFailed`), and that count runs it
  again then (check-scanner S17 to S20, check-netprefs C24, D7d to D7h).
- Litecoin's backups are backupOnly (ProviderApi.backupOnly), Bitcore first,
  then BlockCypher: used only while litecoinspace.org has failed or is
  cooling down, never raced at startup, never remembered, never used for a
  mere rate limit. While a backup answers, that chain polls on the slow
  600 s cadence (FailoverClient.onBackup). BlockCypher requests from every chain share one 500 ms
  queue (one per-IP budget, ~100/hr). A full LTC scan through it costs ~70
  requests for the test wallet, so browser-test a failover with Dogecoin's
  BlockCypher blocked. `check-providers.mjs ltc` runs only the Litecoin
  section; `check-providers.mjs bitcore` only Bitcore's and `sochain` only
  SoChain's (no BlockCypher).
- Bitcore (bitcore.ts, BitPay's api.bitcore.io, keyless, 2026-10-27) is
  Dogecoin's second regular provider and Litecoin's first backup. It has no
  raw-tx endpoint: Dogecoin's legacy funding txs come from BlockCypher, then
  (2.9.1) SoChain (sochain.ts, keyless, 2,500 a day per IP), a raw-only backup
  (ProviderApi.rawOnly: asked for nothing else, only once BlockCypher failed
  the request or is cooling down, through a FailoverClient of its own in
  api.ts buildProviders) whose transaction answer is rebuilt into the legacy
  bytes, all through rawtxcache.ts, kept only when they hash to their txid (one request
  per tx per DEVICE since 2.9.1: verified copies are kept encrypted in
  kailah.sec.rawtxs, hashed again when read back, and written only by the
  scan that asked, under its own unlock: the scan's storeSession() travels
  with every getAddressUtxos (AddressApi), a provider never takes it itself,
  and a source asked on Bitcore's behalf keeps them in memory only (a form's
  own scan goes on after an erase, and so do requests already out; reads that
  took the unlock they found wrote the erased wallet's coins into the next
  wallet's store, reviews of 2.9.1, check-scanner S15). Bounded, and a write never evicts: room is made only by a complete
  Dogecoin scan (the client's rawTxPruner, getClient; the scanner loads with
  the first chunk, so it never imports the cache: check-scanner S14d), which
  lets go of what no coin needs any more; making room by age cost 191
  fetches for one new coin. check-bitcore I, check-scanner S14); never weaken that check, it is what stops a lying
  provider from inflating a coin's value into a huge fee. Balances come from
  its unspent coins, never /balance (which counts a coin a pending send
  spends). Its input order isn't the tx's; Speed up uses the verified raw
  bytes, never provider input order. check-bitcore proves all of it offline.
- The provider layer (api.ts, esplora, BlockCypher, Bitcore) loads with
  App.tsx: Shell.tsx clears the provider preference through providerpref.ts,
  never by importing api.ts (that import put every provider in the
  first-load chunk until 2026-10-27).
- The browser keeps no copy of a data service's answer (audit 2026-12-16,
  r2storage-1): every fetch call in the provider modules passes
  `cache: 'no-store'` in its own options, after any spread, and viem's
  transport passes it in fetchOptions and in its fetch of our own (evm.ts
  pausableHttp, fetchInTime, which holds one deadline over the whole answer:
  viem's own clock stops once the headers are in; check-amounts A8d; Safari and
  older Chrome end an answer cut off by it with an AbortError, not a
  TimeoutError, so pausableHttp takes both for the deadline: A8e, A8f). Those requests
  name the wallet's addresses, and the browser's HTTP cache is on disk in
  the clear, where neither a lock nor an erase reaches; copies 2.8.2 and
  earlier left there stay until the browser drops them (PRIVACY.md says
  so). prices.ts alone is left to the cache: its URLs name only a coin.
  check-headers B3e to B3h hold all of it, viem handing it on included.
- A card's balance never waits for its explorer (EVM, Solana, TRON; review
  2026-10-30): a refresh publishes the balance with historyPending before it
  reads history, and netprefs reads that as "pending", never as "no history".
  Explorer reads have a 20 s deadline (evm.ts explorerGet). A failed lookup, or
  an EVM list with rows missing (`partial`), or a TRON or Solana list with one
  of its two lists missing (`partial`, audit 2026-12-16), is lookupFailed: the card says so
  (naming only the figure that is always read whole: the stake may be what
  failed, and is then as last read, or said never to have been; check-netprefs J5)
  and the next poll reads it again, as it does a read a poll replaced before it
  finished (`unread`). A background poll leaves a refresh under way alone
  (pollbackoff.ts pollMayStart, up to 3 minutes); a refresh the user asks for
  replaces it at any time. A Solana RPC that gave no answer rests 60 s and is
  asked last (sol.ts rpc), but the double-pay guard (rpcEach) asks every server.
- What a card says of a refresh that failed is always the wallet's own sentence
  (review 2026-12-24): scanErrorText (scanner.ts), evmBalanceErrorText,
  solBalanceErrorText and tronBalanceErrorText pass on only words the wallet
  wrote. Solana's and TRON's cards used to repeat a server's text as it came,
  whatever it said. Never hand a card errMessage(e) (check-netprefs N15,
  check-pending V3, V7, check-scanner); a send form may show a service's reason,
  cut to 200 to 300 characters (Solana's and the swap service's too: check-pending
  V5e, check-swapgate E).
- An answer that says nothing of what was asked is a read that failed, whatever
  its status (review 2026-12-24). Read as an empty one, a gateway's JSON sent
  with a 200 was an account with 0 TRX (the total fell, TRON was hidden on a
  wallet being restored, and the next good answer read as "Received") or a list
  with nothing in it. So a TRON account is read through tron.ts tronAccountJson
  alone, from an answer that names the address asked or java-tron's empty object
  for one never used (check-pending V3 to V3d; a recipient's too, check-amounts
  B8e); an explorer's or TronGrid's list only from an answer that holds one
  (evm.ts explorerItems, fetchTronHistory; A12e, B11g); and an EVM server's
  answer with neither a result nor an error is an error, so the next is asked
  (pausableHttp: viem hands it on as undefined, which it reads of a transaction
  as "not found"; check-pending V9c to V9e). A result of null is an answer. A
  custom token's contract is blamed ("deliberately non-transferable scams") only
  where the answer says the test run ended in it, whatever its reason mentions:
  evm.ts CONTRACT_REFUSED, how the wallet's nine servers word that (V10;
  check-amounts A3d, the network's coin sent to a contract). A new RPC's words
  go in there; "EVM error: OutOfFunds" is an account without the coin.
- A figure that couldn't be read never looks like zero (2.9.3). Never read, it
  is null, not 0n or []: USDC on Solana and USDT on TRON then have a line of
  their own, a Solana account's `stakeAccounts` stays null until a first lookup
  has answered, TRON's voting rewards (tronstake.ts `unclaimedReward`) show "—"
  with a line that says so and a Check again, where "0 TRX" stood with no Claim
  button (check-amounts B16g, B16h; 2026-12-25), and "Nothing here yet" shows
  only once every figure was read as
  nothing and the card lists no payment (J6d; the UTXO cards', nor while their
  history couldn't be read: J6f). Read before and not now, it stands as last read and is marked
  (`usdcUnread`, `usdtUnread`, `stakesUnread`) until a lookup answers: when the
  user had asked for the refresh, when the coin beside it has moved (a stake:
  when the SOL has moved since the list was read), and on Solana while the
  checks after a change are due, since the answer that came with the change may
  be from before it (N10). On Solana and TRON a refresh the user asked for that
  got nothing through counts as asked for at the next check that does
  (manualWaitingRef; N6). A background check that fails with nothing moved says
  nothing, as ever. The card, the Stake screen, the total and the first pick go
  by the null and the mark alike: 100 SOL staked went missing from a "Total
  balance", and the Stake screen said "Nothing staked", over a failed lookup and
  an earlier "none" alike. So do the send and swap forms: a balance that is null
  or marked is not known ("—"), no amount is refused over it (J9), and the swap
  form's MAX, which would fill it in, is off (J10).
  Solana's stakes and history are asked for at the three background checks after
  a change too, as an EVM history is (historyDueRef); the user's own refreshes,
  taps a second apart, don't use those up (N3c, N9), and a figure's first
  reading is no change (N3b), or an unlock costs the free servers up to twice
  the requests. The USDC is read at the SOL's own commitment, "confirmed", as
  its send is test-run (sol.ts; check-amounts F8): with none named the server's
  is "finalized", a dozen seconds behind, and right after a swap the total
  counted the USDC spent beside the SOL it bought.
  The total has a name for each kind: "not fully counted" (after "Total so far")
  for what it leaves out or may, "may be out of date" for what counts as last
  read, an old figure or a network whose refresh failed. Never call an old
  figure short: with a stake taken out since, it is too high (N4, H7k). It says
  so of a stake list once a lookup has failed, and through the next tries, not
  while the first after a movement is out: on a phone the words take a line
  more, and every payment moved every card down and back (N11). And a refresh
  leaves a slot's error alone until one gets through: no card shows it while it
  loads, but the total and the Stake screen go by it (N12). A Solana refresh
  shows its stakes, or that they couldn't be read, once their own lookup has
  ended, and never holds them back for the activity (N13): with the servers
  silent on that alone, 90 staked SOL stayed out of the total, unsaid, for as
  long as it took. "Checking…", on the card and the Stake screen, goes by the
  stakes' own mark (stakesPending), never by historyPending: it stood over a
  refused lookup for as long as the activity was out (N14).
  check-netprefs N runs App's own refreshes on made-up answers; C17b, H3b, H7i
  and J5 to J10 hold the rest, check-amounts F6c and F6d the Stake screen. A
  UTXO balance its scan marked possibly low (incomplete.balance) counts in the
  total, and its network among those "not fully counted"; the next check that
  reads every address and finds the same sum takes the mark away (check-scanner
  S21g). The note about missing activity never stands beside an error. An EVM
  card's error is evmBalanceErrorText's, one of two plain sentences whatever the
  library said; the send form keeps evmErrorText, since there the library's
  headline can be about the payment or a token's contract, and must not read as
  the network being out of reach (check-amounts D1f, D1g, D7b).
- Solana's keyless servers prune (found 2026-11-18: publicnode kept 2.8 days,
  Pocket 8 to 40 hours, differently per answer; no keyless server fit to rely
  on keeps more, and Solana's own refuses browsers). So the wallet remembers
  the activity it has seen (lib/solhistory.ts, kailah.sec.solhistory: rows the
  chain has FINALIZED, 100 per account, written only by the unlock that read
  them, storeSession). fetchSolHistory returns the servers' list joined with
  it and never fetches a remembered row again. Remembered rows are display
  state like a fresh answer: they never make an address trusted and never
  feed a send. An empty Solana list is not "no history": the card says older
  activity may be missing and links the explorer. netprefs still reads a
  Solana account with no funds, no stake and no row the servers or this
  device know as unused (hiding it hides no funds; "couldn't tell" would show
  Solana on every restored wallet for good). The double-pay guard: while an
  attempt can still land, servers that disagree settle nothing (as before);
  once it can't, one server showing a failed attempt means it went through
  (pending.ts SeenBySome: Pocket said "never seen" for 11 of 24 asks about a
  confirmed 16-hour-old transaction), and "never seen" needs every server's
  answer (solTxSeen). check:health measures each server's depth; none keeping
  24 hours (FAILED_KEEP_MS) fails it (health-probes MIN_HISTORY_HOURS).
- Services rot quietly. Ethereum's second RPC, cloudflare-eth.com, came to
  answer only eth_chainId, which left no backup and turned every clean refusal
  of a send into "may still go through" (submitEvmTx needs every RPC to refuse).
  eth.api.pocket.network replaced it (2026-10-30); check:health catches the
  next one. Before adding an EVM RPC, check its refusals read as EVM_REFUSED: a
  stale-nonce send from the test wallet shows them and can't land.
- Networks shown (src/lib/netprefs.ts, kailah.sec.netprefs): hidden networks
  are never scanned or polled — every scan/poll/refresh loop in App.tsx goes
  through shownIn() (check-netprefs E1 enforces it) — and an engine chunk
  whose every network is hidden in the current mode is never fetched
  (useEngine's `wanted` = engineShown; no chunk, no key derived). netprefs
  names chain ids itself so the chooser never value-imports an engine;
  check-netprefs G keeps those ids/labels equal to the engine configs.
  Ledger accounts always show. Several windows of the wallet share the
  choice and the Ledger list: every change is built on a fresh read of
  storage (netprefs setNetworkShown and decideNetworks, hwaccount
  addHardwareRecord and removeHardwareRecord; an automatic pick is stored
  only while storage holds no choice at all), and App takes up what another
  window stored (onNetworkPrefsChange, onHardwareRecordsChange, through
  securestore's onSecureChange). Written from the copy App read at unlock,
  a toggle in one window hid again a network the other had shown, which
  was then never scanned, and an add dropped the other's Ledger account
  (audit 2026-12-16, r2storage-2; check-netprefs M, check-hw L, run as two
  copies of the store on one storage, scripts/second-window.mjs). A window
  whose write storage refused (quota full) still re-reads both and puts its
  own unsaved changes back on top (setSecureMerge: mergeNetworkPrefs by
  network, mergeHardwareRecords by record id), as the ledger and the
  contact book do: kept as it was, its copy never heard another window's
  choice or Ledger account again, and its next write that landed erased
  them (review of round 2, 2026-12-16, r2rev-windows-2; check-netprefs M6 to
  M14b, check-hw L6 to L6h4). Where both windows changed the same network or
  account, the stored change stands (save a later build's copy of an
  account, over which a record this build can load stands: L6c, L6h3): with
  only this window's writes refused, it landed later (this window reads
  storage before each change of its own); with both windows' refused at
  once, nothing records which came first. Once a choice is stored, toggles
  that cancel out are no change. While none was, the stored choice names the
  networks set by hand beside the shown list (`hand`; a pick names none, nor
  does an older build's choice, which reads as one, so a hand choice made in
  an older build's window then yields to this window's earlier one), and
  each network goes as the fresh copy set it by hand, else as this window
  did by hand (toggles that cancel out included), else as the fresh copy's
  pick or undecided has it: the pick yields to any choice stored since, and
  a hand choice never yields to a pick (measured against this window's own
  pick, a network the other window's user hid by hand came back over it, and
  one hidden and shown again here was hidden by the other window's pick:
  final verification of the repair of r2rev-windows-2, 2026-12-17; M12,
  M13). Where that leaves nothing shown, this window's copy goes over the
  other's pick too, and past that the fresh copy stands (M14, M14b). A
  Ledger account it added that storage already holds (a record this build
  reads) takes the stored copy, one it removed and added again is no change
  (the id is the account), and one storage removed since this window last
  read it stays removed, so a removal made afterwards in another window
  sticks (L6c2, L6h, L6h3). An undecided wallet must never hide a network
  whose scan found funds or history, or couldn't tell. A history, token or
  stake lookup that failed is "couldn't tell" (lookupFailed; EVM history that
  couldn't be read throws rather than returning []); staked or unstaking TRX
  is funds (Stake 1.0 and TRX delegated to another account too: counted and
  listed, never managed here; tron.ts tronOwnStake) and an activated TRON
  account is history.
- Sends always build from a fresh scan (no stale-utxo fallback) and change goes
  to the next unused change address. So does Speed up (BumpModal): it waits
  for any attempt the network doesn't show yet (pending.utxoUnseenBlock),
  scans, and adds only confirmed coins no pending payment spends
  (txbuild.bumpExtraUtxos) — a stale snapshot once cancelled a payment.
  When no run of the largest coins pays the amount with change, the
  shortest run that pays it without change is spent (txbuild changelessRun):
  a coin worth less than its own input cost no longer turns a payable send
  into "Insufficient funds" (audit 2026-12-16, check-txv2 N). A send's Sent
  screen shows the id of the bytes the wallet signed, never the data
  service's answer to the broadcast, where a host could put any text
  (utxosend; check-pending I5g). The "Received" alert announces the
  balance's growth since the last complete scan, less what the account's
  own pending sends that left the list gave back, net of what its new
  pending sends took (alerts.ts utxoReceived): the wallet's own payment
  dropping off the network is no payment (check-scanner). A scan whose
  history came back short announces nothing and is no baseline, unless
  there is none yet (utxoAlertBaseline), and gets a full scan within ten
  minutes, as one that missed coins does (pollbackoff.ts partialRescanDue;
  Dogecoin stays quick, and so does practice Bitcoin on its backup;
  check-scanner S13i to S13k, S4c). The portfolio total says how many shown
  networks it doesn't count in full ("Total so far · N networks not fully
  counted", and still "· shown networks" while some are hidden) instead of
  summing one that didn't load as zero, and how many it counts by figures that
  may be out of date ("Total · N networks may be out of date"; H7k), and its
  legend names Solana's and TRON's parts by network, since
  either can hold its stablecoin alone (check-netprefs H7d to H7g, H7i). Its
  header is a block, never a flex row: side by side, a phone's screen had no
  room for the bar and scrolled sideways (H7h).
  The ONE exception to the change rule is a swap's deposit
  (txbuild.buildSwapTx, 2026-12-08): its change returns to INPUT 0's
  address, never a fresh one, because the swap network refunds to that
  address and its documentation requires change there. No screen reuses the
  send form's "fresh address" wording for a swap. It also spends CONFIRMED
  coins only, each once (swapCoins: a coin a data service lists twice is one
  coin, unconfirmed if any copy says so, and copies that differ refuse;
  xswap.ts assertAsReviewed reads the same list), sets every sequence final
  and locktime 0, and has no Speed
  up: the network follows one transaction id, history doesn't offer it
  (check-txv2 S15b) and BumpModal refuses any transaction with a swap
  record (findXSwap; the in-flight mark dies with its entry, the record
  doesn't). The builder proves the key that signs input 0 owns the refund
  address (on Dogecoin from the verified funding transaction, whose output
  must be the exact script for that address), then decodes
  its own signed bytes and compares every output (assertSwapTx) before it
  returns. decodeSwapTx reads the vault's and the change's address only from
  the exact script the wallet writes for it (canonicalAddress: the library
  also reads a hash pushed the long way as the address, and on Bitcoin and
  Litecoin those bytes need no key); the decoders an ordinary send and
  Speed up use stay forgiving on purpose (check-txv2 S47d, S57). A miner fee
  over the ceiling is refused by cause: too many small coins says combine
  them first, anything else says swap a larger amount, and "when fees are
  lower" never on Dogecoin, whose rate is fixed (S28b on).
  check-txv2 Case S proves the shape; Case CB pins three ordinary
  sends' ids and hashes, recorded before the swap builder touched the
  shared coin selection: change those pins only with a reason you can name.
  Keep the four source lines check-sitedemo B3/B4 match in buildTx and
  buildTxV2 as they are.
- What a service says of a transaction counts only when it names THAT
  transaction, on every engine (review 2026-12-24). Any 200 used to do, so a
  maintenance page or a gateway's own JSON showed "Sent", with the payee
  trusted from then on, for a Bitcoin, Litecoin or Solana payment that never
  went out, could read as "went through after all" or as "never seen", which
  end the double-pay guard's hold, and on TRON read as a refusal ("Nothing was
  sent", the record dropped) of a payment that might still land.
  A broadcast's yes: the txid (utxosend.ts), the signature (sol.ts
  submitSolTx), the hash (evm.ts submitEvmTx); java-tron's result: true may
  name no transaction, never another; and a node's own error that it already
  has the transaction (EVM_KNOWN, utxosend.ts KNOWN, Solana's "already
  processed"; TRON's is no yes, see the ledger below). A refusal: only from a list
  (utxoBroadcastOutcome, EVM_REFUSED, TRON_REFUSED, which leaves out
  NOT_ENOUGH_EFFECTIVE_CONNECTION and OTHER_ERROR on purpose, since the node
  may have the transaction by then; Solana's is an error answer in the RPC's
  own form). Seen: esplora's and Bitcore's txid, BlockCypher's hash, TRON's
  txID (an empty object is its "never seen"), an EVM transaction's own hash
  and its receipt's (V9f), a Solana status list of exactly
  one. Any other answer says nothing: the record stays, marked failed, and
  the screen says it may still go through. None of the text of an odd 200 is
  shown or read; an error's reason is shown, cut short. api.ts's broadcast does not go on to the next service after
  an odd 200: the first may have the bytes. check-pending E, E2, I5g, M6 and
  V1 to V9, check-xswap H13b, H13c and K8n.
- The in-flight ledger (lib/pending.ts) covers all four engines: every
  broadcast is recorded BEFORE it goes out, and a new send is refused while
  an attempt may still land (EVM: every attempt per nonce stays recorded,
  a same-nonce retry outbids by 10 %, "unknown" blocks for 10 min; Solana:
  held until the chain's block height passes the blockhash's last valid
  height, 5 min at most (on EVM and Solana, an attempt dated more than its
  10 or 5 min ahead of the clock was recorded while it ran fast: the check
  dates it now, or it held every send on its chain until the clock caught
  up; audit 2026-12-16) — mainnet has two RPCs (publicnode, then Pocket
  Network) and the
  guard asks both (rpcEach): the LOWER height counts, and "landed" or
  "never seen" only when every RPC that answers agrees ("never seen" only
  when every RPC answered; the pruning rule above), so one server alone
  can't end a hold; a refusal after one RPC went quiet keeps the record
  (afterNetworkError) — and a failed broadcast is retried with the SAME
  bytes; TRON: until
  the tx's own window ends on THIS device's clock (holdUntil: the later of
  expiration − timestamp from now and the expiration itself, since nothing
  checks the timestamp), bounded to 10 min and a half (TRON_HOLD_MAX_MS; an
  attempt dated further ahead of the clock than that is dated now, its hold
  with it, and the transaction's own expiration, which is never dated anew,
  holds as well, and keeps the record, however far back the clock was put for
  a check (tronMayLand, retained): check-pending V4 to V4h, review
  2026-12-24), and "Send again"
  re-posts the same signed body; java-tron's DUP_TRANSACTION_ERROR says only
  that the node knows the id, and it can keep every id it was handed for an
  hour, refused ones included: the chain is asked (tronTxStatus), a payment it
  shows is sent, one that failed in its block paid nothing, and any other may
  still go through (L1 to L1e; "Sent" stood over all of them). The node shows
  a transaction still waiting with the result of its own trial run, which its
  block's can differ from, so only a receipt that names the block
  (gettransactioninfobyid) says it failed; without one the next send waits,
  no longer than the window, and "Send again" goes by the same rule
  (paidNothing; L3d, L3e, V2d). Time passes between those questions, the more
  since one can sit out a pause of TronGrid's: how it ended in its block is the
  receipt's own word (SUCCESS there is a payment made), and whether the window
  is over is judged before the first is asked. A payment that landed in between
  read "failed there, so nothing was paid", its record gone (2026-12-25; L3g,
  L3h, V2e). One shown at the first question "went through after all" only once
  the second has been answered (L2h), and not while it can still land and the
  second doesn't show it (L3i). L3j holds all of it, "Send again" included,
  against what became of 1,000 made-up payments, refusals and lost answers
  among them, but for one thing known and left: one the node still shows
  waiting, its trial run good, is said to have gone through, and can yet fail
  in its block;
  UTXO: 30 min (an attempt dated more than that ahead of the clock was
  recorded while it ran fast: the send form's and Speed up's checks date
  it now, or it held every send on its account until the clock caught up;
  audit 2026-12-16, utxo-3. Stamps keep their dates),
  provider txSeen — esplora must ask /tx/:txid, never /tx/:txid/status, which
  answers 200 for any txid). An attempt whose broadcast got no definite
  answer is marked `failed`; if the network later shows it, the next send
  throws EarlierSendLanded ("went through after all") until the user
  dismisses it — never drop it silently (bug audit 2026-10-27, BH1). A node's
  explicit refusal of a FIRST broadcast drops the record; a refused resend
  (or retry) keeps it failed — the refusal is about the resend, and the
  first try may be its reason — and a refusal from a later provider after
  one went quiet (api.ts afterNetworkError) proves nothing either. A resend
  that goes out cleanly clears `failed` (markPendingSent; review
  2026-10-28). Solana's height comes from
  getEpochInfo (publicnode's getBlockHeight returns the slot). Every check
  re-reads the ledger from storage (refreshSecure): other windows write it.
  A re-read never replaces a write this window made while it read, a UTXO
  try of bytes already on record is a resend whatever its flag says, and
  writes after a broadcast (ledger and send log) belong to the wallet it
  began under (storeWallet, kept through a lock: after an erase and another
  wallet's unlock they are dropped; review 2026-12-09). Every write
  re-reads it too, and changes and writes the fresh copy with nothing
  awaited in between (securestore.withFreshSecure): written from this
  window's copy, it erased other windows' entries and their holds. A
  window whose ledger write storage refused (quota full) re-reads too,
  and puts its own unsaved changes back on top (setSecureMerge,
  pending.mergeLedger: a change it made wins, a removal goes unless the
  other window changed the item, and a stamp another window wrote
  meanwhile stands, dated past every stamp this window has for its chain:
  that window never saw the ones storage refused, so after a clock set
  back, or with stamps already ahead of the clock, its own could be dated
  at or before them and pass this window's gates unseen; check-pending S9
  to S12, review 2026-12-14): kept as it was, its copy hid other windows'
  sends from its gate and checks, and its next write that landed erased
  them (review 2026-12-11). A record
  is on the disk before its bytes go out: recordPending waits for the
  write and, if storage refused it or the store locked meanwhile, takes
  the record back out and refuses (RecordNotStored, LOCKED_BEFORE_SEND;
  both pending.NotSent, which the forms show as "Not sent", never with a
  Retry; the UTXO form and Speed up, for bytes they already handed out
  with no clear answer, say they didn't send them again, claiming nothing
  of the earlier try). Not in the store-locked mode Shell's openCaches falls back to
  (the ledger is memory-only there on purpose), and not for bytes already
  on record. What
  is left, by decision (no Web Locks): the ciphertext reaches storage a
  moment after the write (it is encrypted first), so two windows writing
  in that same moment can still lose one of the two writes. A payment
  another window records during a review spends coins the review may
  spend too, and a later Continue anywhere can drop its entry before the
  Confirm (on Bitcoin and Litecoin the Confirm could replace it). So the
  ledger keeps a "last try" stamp per chain and account (recordPending
  writes it; no check, drop or dismissal clears it), a send form takes a
  gate (ledgerGate) BEFORE its in-flight check, and its first try records
  under that gate: a stamp the gate didn't see refuses it before anything
  is recorded or sent (AnotherTryRecorded, in words that say nothing of
  when the other send began). SendModal's Confirm, Ledger signing and
  Retry, Speed up's Replace, and the EVM form's first try do this; an EVM
  same-nonce retry takes no gate, and a form's own tries move its gate.
  A later try of bytes the ledger
  still holds is never refused by a gate: every send recorded since passed
  a check that saw its record, and refusing it said "wasn't sent" of a try
  that may be out (Speed up's Back, then Replace at the same fee). Once
  that record is gone the gate refuses it again, and Speed up says it
  didn't send the replacement AGAIN, claiming nothing of the earlier try
  (review 2026-12-11). SendModal's Retry took no gate until audit
  2026-12-16 (utxo-1): once a check had dropped its record (unseen past
  its half hour), a send another window recorded since could spend the
  same coins, and on Bitcoin and Litecoin the Retry could replace it. Its
  failed screen keeps the form's gate, and a refused Retry says the
  wallet didn't send it again, claiming nothing of the first try (as
  Speed up does, the form remembers what it handed out). Gates compare
  stamps, never clock
  times: a clock set back or forward between the two moments neither
  hides a try nor keeps holding sends back (a stamp the merge above dated
  anew can refuse another window's open review once, with nothing sent).
  Stamps are items of their own kind in the ledger's list, so an older
  build reads past them (review 2026-12-11). Speed up first proves the pending tx carries OUR signatures
  (hwsign.assertSignedByUs): the provider picks what it shows as pending.
  A swap's deposit (2026-12-08) is a UTXO entry like any other, held by the
  same 30-minute rule, and marked `swap` (broadcastUtxo's { swap: true }, or
  the mark already on the record of the same txid, so a retry that forgets
  the option is still a swap's). Its `to` is the swap network's vault and
  NEVER enters the send log, on any outcome: logged, a vault would read
  "paid before", be offered for naming as a contact and silence the
  lookalike warning for an address that rotates (check-pending U). In-flight
  messages name such an entry "swap from …", never by the address it paid.
  The swap's own record is written, confirmed stored and read back from
  storage BEFORE the broadcast (xswap.sendXSwap); a browser that can't
  store it gets no swap. The swap form takes the ledger's gate for the
  seed account (ledgerGate) BEFORE its in-flight check and scan, as
  SendModal does, and the prepared swap carries it. Between the in-flight
  check and the scan it reads the fee name's record from both servers
  (xswapNameCheck, checkFeeName's rule, four requests): a record on hold
  stops the swap before a scan spends Dogecoin's data-service budget
  (audit 2026-12-16, core-2); prepareXSwap still checks it again. Before writing the
  record, a first try refuses (otherTryLately) when the ledger's stamp has
  moved since that gate, or when the ledger, read again, holds another try
  of the seed account on that coin from the last half hour: that try was
  started since, during the prepare or the review (another window), or
  came back flagged after the form's check (its broadcast then got no
  clear answer), and may spend the same coins ("Another payment from this
  wallet was started recently and may spend the same coins. The swap
  wasn't sent; review it again."). The stamp catches a try a further
  Continue has since cleared because the network shows it (H19j), also
  one dated at or before a stamp of this window's that storage refused
  (pending.mergeLedger, from main 2026-12-14; H19v); the entries
  catch one from a window of an older build, which writes no stamp, but
  only while its entry is on the ledger (once a further Continue clears
  it, nothing does). It
  asks the network nothing there: a payment the network shows says
  nothing about coins no scan has read since; a fresh review gates and
  scans again (review 2026-12-09, D2.0; the gap the third review left
  open, closed by main's stamp, 2026-12-11). The first try's broadcast
  then records under the same gate, so a try recorded in the moments
  between refuses it too, before anything is recorded in the ledger or
  sent, and the record is taken back. pending.ts's refusals (every
  NotSent: AnotherTryRecorded, RecordNotStored, LOCKED_BEFORE_SEND) never
  reach the swap screen as they are: sendXSwap puts them in its own words
  (ledgerRefusal; check-xswap K6c, H19j, H19k, H19s to H19u). A first try
  so refused takes its row back, except after a lock, when nothing may be
  written (below); a later try's row stays as it was, and its words speak
  of this try alone. Main's record-before-send (48a2d8f)
  holds for the swap too: an in-flight record the browser won't store
  refuses the try ("try later"), and a Retry of bytes already on record is
  covered by that record.
  Only a FIRST try (no record, and no ledger entry for these bytes) can be
  told "nothing was sent" and lose the record.
  Every other call is a LATER try of the same bytes (Retry with the same
  prepared swap, or a fresh review that built them again): it goes on the
  ledger flagged `failed` before it goes out, so a refusal keeps the record,
  and what it does goes by the row. Like every ledger write, it starts
  from a fresh read of storage (pending.ts), so it keeps the tries other
  windows recorded since, and their holds. EVERY later try is held as a
  first try is: otherTryLately, then its flagged write and its broadcast
  recorded under the gate the prepared swap carries. The swap's own
  records move that gate, so a Retry of the same prepared swap is refused
  only when another try was recorded since its own last one, or one from
  the last half hour is on the ledger (while its entry is on the ledger no
  form gets past its check, so that means the network showed the swap,
  something got past a check, or an earlier payment's entry came back
  flagged), or, rarely, another window whose ledger write storage refused
  dated the stamp anew (pending.mergeLedger dates past every stamp on the
  coin, so a refused try of any account, a Ledger account's too, can do
  it; a refusal with nothing sent); a fresh review
  carries the gate its form took (merge review 2026-12-11: a fresh review
  of a `sent` row went out unchecked, and a rule that waived the check
  while the swap's own entry was under half an hour old was found to
  depend on the device's clock; the stamp doesn't). An own entry older
  than the half hour, kept flagged because a form's check couldn't ask
  about it, would let the gate pass the write (pending.ts: a later try of
  bytes on record is never refused), so the coin's provider is asked first
  (txSeen; on a reported swap, the one answer it already gave): not shown,
  the entry is dropped, as that check drops it;
  shown, it stays (the bytes are out, and a scan sees what they spend); no
  answer refuses as "try later" ("The wallet couldn't ask the network
  whether an earlier try of this swap went out, so it didn't send it
  again. …"). A held try refused by another try is refused in words that
  speak of this try and claim nothing of the earlier one ("…so the wallet
  didn't send this swap again. Review the swap again to send it. If it did
  go out after all, the swap network's tracker shows where it stands.").
  `sent`: the bytes go out again only within XSWAP_RETRY_MAX_AGE_MS (ten
  minutes from PreparedXSwap.at, where the review's minute starts), then
  never, in words that claim nothing. `lost`: only a review at most a
  minute old sends, and its flagged write goes on the ledger under the gate
  BEFORE the row is reopened (reopenXSwap), so a refusal there leaves it
  `lost`; if the row then can't be reopened, the entry stays and nothing
  goes out. A lock between a first try's stored row and its ledger record
  leaves the row `sent` (nothing may be written after a lock) until the
  status check finds nothing; a fresh review of it is held (check-xswap
  H19l to H19q). Any other state is one swap server's
  word, which never touches the ledger: the coin's own provider is asked
  once (txSeen),
  and only its yes clears the flag (that write, like every ledger write,
  starts from a fresh read of storage, so it keeps what other windows
  recorded meanwhile; H19i); otherwise the bytes go out again, held as
  above, inside the ten minutes, and past them the id is returned
  with the ledger left alone. A list a newer build wrote, or a row of this
  swap this build can't read, refuses before anything else, in words that
  claim nothing. pollXSwaps never writes the ledger at all. A record
  another window's write took off the
  disk is put back from the ledger's swap entry, and that call is a later
  try. Two presses of Confirm are one send. sendXSwap resolves the signed
  transaction's id, never the data service's answer to the broadcast: the
  record, the progress screen's "Copy transaction id" and the tracker go by
  it.
- The swap gate pins the Jupiter instruction's source/destination accounts
  and mints to the owner's ATAs, accepts v2 routes only, allows no top-level
  token transfer, and lets helper instructions move value only between the
  owner's own accounts (of the System program, Transfer alone, to our own
  accounts: CreateAccountWithSeed needs only our signature and could fund
  another program's account inside the slippage band; review 2026-12-16);
  the input side must move by exactly the input.
  A route whose simulation fails inside an exchange is named from the
  FIRST "Program … failed" log line (Jupiter repeats an exchange's error
  under its own name, 2026-10-27's 0xffff) via api.jup.ag's
  program-id-to-label, and rebuilt ONCE with excludeDexes; the fresh route
  goes through the whole gate again. Plumbing failures (system, token,
  ATA, compute budget) are never re-routed. A route whose assembled
  transaction is over 1,232 bytes is caught before anything is simulated
  and rebuilt ONCE with maxAccounts=32 (SMALLER_ROUTE_MAX_ACCOUNTS), which
  then also caps the re-route; still too large ends in plain words. The market-rate warning runs on
  the form AND the review, since the route prepared can differ from the
  form's quote (30 s rebuild, re-route), against SOL and USDC prices under
  two minutes old (pricestamp.ts); without one, both say the check couldn't
  run (audit 2026-12-16). The form's quote refreshes every
  20 s while the form shows one and the page is visible (a hidden tab or the
  review asks Jupiter nothing); a request to Jupiter is given up on after 15 s
  (jupFetch; check-swapgate E). Solana activity calls a row "Swapped" only
  when Jupiter's program ran and our SOL and USDC moved opposite ways
  (sol.isSwapDelta), with no other token of ours moved: a fee beside
  arriving USDC is a claim, not a swap (check-swapgate M). History asks for
  transactions up to version 1 (SOL_HISTORY_TX_VERSION; v1 is live on
  mainnet, and at 0 the node refused them, so payments in one never showed);
  raise it only after checking the new version's jsonParsed shape
  (check-swapgate N).
- Cross-chain swap (lib/xswap.ts, xswapcfg.ts, xswaplog.ts,
  txbuild.buildSwapTx; docs/cross-chain-swap.md; built 2026-12-08): Bitcoin,
  Dogecoin or Litecoin, seed accounts, real mode, into another coin at the
  wallet's OWN address (no address field, no contact picker, no "save as
  contact"), through THORChain. It is ON, released in 2.9.0:
  the owner registered the fee name, klh, on 2026-12-16, and XSWAP_NAME,
  XSWAP_NAME_OWNER and XSWAP_NAME_PAYS hold it and its record, copied by
  script from both servers' answers (XSWAP_NAME_ASSET and
  XSWAP_NAME_ASSET_PAYS stay ''). With any of the three empty xswapOn() is
  false, no Swap button shows and prepareXSwap refuses. Never change the
  name or a pin except deliberately, in a release made for it (the owner,
  paid address or payout coin by the two releases of the fee rule above),
  and never by hand or from memory: copy them from both servers' answers.
  Never put another name in, or one that isn't registered, not even
  locally: a name the network doesn't know makes it return every swap,
  less its fee, and someone else's name pays the fee to them (tests pass a
  recorded stranger's name through the `fee` argument). Every build, the
  dev server's included, can send REAL swaps in real mode: a browser walk
  stops at the review and never presses Confirm, and the test wallet never
  swaps (real swaps are the owner's). The secure store's fix this needed
  first (a re-read never undoes this window's own write; the status check
  re-reads the in-flight ledger in the background, which let that race
  strip an ordinary send's `failed` mark in ONE window; review 2026-12-09,
  R3) came in with main on 2026-12-11. The owner's first real swaps
  (2026-12-17 and 18; ops/cross-chain-swap-design.md, "Switching it on", 7
  and its log) showed this layout seen and paid from all three coins with a
  change output and an instruction under 76 bytes (a direct push: every
  coin they paid has a short code), every payout above its "at least", the
  fee at the pinned paid address, SOL and TRX paid to never-used addresses,
  and a return from Bitcoin (a one-off build that doubled the limit) to
  input 0's address less the network's payout fee. Still untried with this
  wallet: a deposit with no change output, a swap into a token (USDC on
  Ethereum or Base, USDT on TRON: buildMemo fills its instruction to 80
  bytes, pushed with OP_PUSHDATA1), and USDT paid to a never-used TRON
  address (strangers' swaps of all three were seen and paid). Say so
  wherever public text describes the feature, and take each out of every
  list once a real swap has shown it. The servers
  are asked, never obeyed; four rules (the header of xswap.ts), none to be
  loosened without its check-xswap section:
  (1) WHERE. BOTH operators (XSWAP_SERVERS: Liquify, then Keplr) must answer
  the vault list and the address list, and BOTH address lists must NAME the
  same key for the source chain: the vault list goes on showing a vault the
  network has flagged compromised or insolvent as active, and only an
  honest address list leaves it out, so one server's naming must never be
  enough. Each named key is accepted only when every vault list has it
  once as ActiveVault and the wallet's OWN derivation from the key
  (vaultAddress: P2WPKH for BTC/LTC, P2PKH for DOGE) is the address they all
  show; neither chain halted or paused on either server, judged first. The
  network picks the vault it names afresh every block, so two honest
  servers a block apart can each name a good key and not the same one (1
  round in 60): then, and only then, both are asked the address list of ONE
  named block, the HIGHER of their two heights (three tries each, 1.5 s
  apart; a server not there yet answers 500), and only the same key from
  both for that block is paid. The figures beside the key are the cautious
  reading of both rows (largest refund cost and dust limit, smallest fee
  rate). The network's settings are read as well (at review both asked, one
  answer enough, one server's pause enough to refuse; the form asks one, as
  it does the pools): payoutsPaused looks up
  exactly HALTSIGNING, HALTSIGNING<CHAIN>, HALTOUTBOUND and
  HALTOUTBOUND<CHAIN> for the source's chain (a refund is a payout) and the
  destination's, and vaultFlagged COMPROMISEDVAULT-<KEY> and
  SOLVENCYHALTVAULT-<KEY>-*; the live list holds look-alike names one
  letter off, which must match nothing. The wallet pays its
  derivation, never a server's string, and never requires it to equal a
  quote's address (quotes name other active vaults). One answer missing or
  any difference refuses (pickVault). Both operators lying alike would
  defeat it, which is why XSWAP_CAP_USD is $500: raise it only with proof
  from the network's own signed blocks. rest.cosmos.directory is NOT a
  second operator: it relays Liquify (check-headers B6). The fee name's
  record and the height are asked of BOTH too. Every other read
  asks the first server and the second only after no usable answer: none,
  a 5xx, a 429, a body that isn't JSON, a 4xx that isn't the network's own
  (its own is JSON with a numeric code and a message, and stands), or a
  server saying its own copy of the chain is behind. A status read goes
  past a refusal too. Every request has a 15 s deadline, by the wallet's
  own timer where the browser has no AbortSignal.timeout, and so has the
  price read.
  (2) WHAT. The instruction is built from OUR values (buildMemo), never
  copied from a quote: `=:ASSET:DESTINATION:LIMIT/1/1:NAME:50`, printable
  ASCII, 80 bytes, one OP_RETURN push. `/1/1` is ONE piece, all or nothing
  (the quote is asked with streaming_quantity=1 to match): left to the
  network (`/1/0`) a swap under the cap could be split and end partly paid,
  and "at least" would not hold. A token's name must land on exactly
  the intended pool by the network's own matching rule, with no other pool
  matching (resolveAsset over the WHOLE pool list: a pool's status plays no
  part there, so a staged look-alike could win). A coin whose instruction
  can't fit is not offered.
  (3) HOW MUCH. A quote is advice. The LIMIT written in is not what
  arrives: the network tests what the swap made, less its payout fee,
  against the limit and only then takes Kailah's fee. So swapLimit sets the
  limit so that the least payout (leastPayout, from the limit AS WRITTEN,
  cut to the coin's step) is the quote less 1%; that least payout is the
  "at least" on screen and in the record (PreparedXSwap.limit and .minimum
  are two figures; never show the first as the second). Both leave room for
  the payout fee doubling, no further. By OUR prices (prices.ts reuses a
  read only while it is under a minute old by BOTH the device's clock and
  the page's monotonic clock, performance.now, which a change of the
  device's clock doesn't move; a negative age is stale. So a clock set
  back, or put right after running ahead, can't hold the cap and the floor
  to an old price, unless the page has no monotonic clock (the device's
  clock alone decides then) or the device slept about as long as its clock
  ran ahead (a monotonic clock may not count sleep); review 2026-12-09, C1,
  and the third review)
  the least payout must
  be worth 90% of what is sent, and a quote worth over 105% of it is
  refused too (a limit written from it could not be met) (checkQuote,
  checkPrices): no price, no swap. More than 3% under our prices warns, on
  the form and the review. Refused in plain words, with the figure: over
  $500 (the figure rounded up to the cent), under the least amount (never
  at or under XSWAP_NETWORK_DUST, whatever a server says, and held again
  just before signing; a "swap at least" worth more than the cap says the
  coin can't be swapped now), a refund cost or a total cost over 5%, a
  miner fee over 5%. A review is good for a minute counted from just before
  the vault is asked about, the LAST thing asked (PreparedXSwap.at,
  goodUntil), and is shown only with 30 s of it left
  (XSWAP_REVIEW_MIN_LEFT_MS): ask nothing after the vault round.
  (4) THE BYTES. buildSwapTx checks its own signed bytes, prepareXSwap
  decodes them again against ITS plan (assertAsReviewed), and sendXSwap once
  more before they go out (the limit as written, not the least payout).
  Before each swap the fee name's record is read too, from BOTH servers
  (checkFeeName): every record the name's, owned by XSWAP_NAME_OWNER,
  listing exactly one THOR address, XSWAP_NAME_PAYS, with no payout coin
  (or exactly the pinned one and its one address), and the record that
  runs out first good for 100,800 blocks past the HIGHER height. Anything
  else is "on hold"; a server that didn't answer is "couldn't reach". An
  unknown name answers 400, code 3, "THORName doesn't exist"; a lapsed one
  200 with an empty record. The network states every amount in 1e8 units
  whatever the coin
  (USDT too): keep them so, and never format one with a token's own
  decimals. Show a lib module's message as it is (XSwapUnavailable: try
  later; XSwapRefused: a rule refused, with the figure). Screens say "swap
  network" and never "memo", "vault", "affiliate" or "instruction".
- Swap records (lib/xswaplog.ts, kailah.sec.xswaps; 2026-12-08) are DISPLAY
  state, like a history answer or a remembered Solana row: they never make
  an address trusted and never feed a send. What was signed (amount,
  instruction, vault, destination, least payout, refund address) is fixed
  when the row is written. A status answer moves a row along the store's
  table of moves and nothing else (xswaplog.ts "Moves"): sent to anything;
  seen, swapping, paying to a later stage or an ending, never `lost`; `lost`
  to anything but sent; `none` to paid, refunded or part; paid, refunded
  and part frozen. Of a whole answer only the state and
  two ids are kept. So a lying status server can end a row with the wrong
  word and nothing more; the destination card's own scan shows what
  arrived. Nor can a first server that lags hold a row back: from an hour
  old, a row the network has shown is asked of the second server too when
  the first says it is still under way or never seen, and the reading
  furthest along moves it (audit 2026-12-16; a move back stays refused).
  readStatus goes by rule, never by position (with a fee, the
  first payout listed is the fee's own transfer): a payout counts only on
  the destination chain, to OUR address, noted OUT:<our txid>; a refund
  only on the source chain, to the refund address, noted REFUND:<our txid>;
  anything else stays `paying`. `lost` and `none` are read from something
  MISSING, and what is missing can turn up (a node keeps an unmined
  transaction two weeks; a row marked `lost` two minutes after a clean send
  once stayed so for good), so one swap server alone can neither say them
  nor undo them. `lost`: only from `sent`, after 30 minutes, with BOTH swap
  servers saying "never seen", no try in the in-flight ledger (re-read)
  from the last half hour, no send of it under way (updateXSwap's
  `unless`), and the coin's own provider saying "never seen" TWICE, ten
  minutes or more apart (the first kept on the row as unseenAt; a hidden
  network isn't asked, so its row waits). `none`: both servers, a row an
  hour old. Out of `lost`: both servers agreeing AND the coin's provider
  showing the deposit. Out of `none`: both agreeing on a payout or a
  refund. Either is settled for good (`final`) only by a check at least 14
  days after the swap was recorded that still says the same (for `lost`,
  the coin's provider asked once more as well), never by age.
  The provider is the scarce one (Dogecoin's ~100/hr): never asked while
  the ledger holds a recent try, nor again once it has shown the deposit
  (`shown`). No status answer puts a row back to `sent`; reopenXSwap does,
  for sendXSwap alone, when a fresh review rebuilt the same bytes. Screens
  never state "not sent" or "nothing left your wallet" as fact of a `lost`
  row. Followed rows (followedXSwaps) are the unfinished ones plus `lost`
  and `none` not yet final. pollXSwaps keeps time itself and returns
  { changed, next }: each row at a pace by its OWN age (30 s in the first
  hour, 5 min to a day, 30 min to a week, 6 h to 30 days, then once per
  unlock; `lost`/`none` once per unlock and every 6 h), four rows a call,
  so one new swap never sets the pace for old rows; the watcher only keeps
  the timer, and must not pace or throttle on its own. The three notes
  (unseenAt, shown, final) are the status check's bookkeeping: never shown
  as facts, safe to lose (a build that doesn't know one writes the row
  without it, and the cost is one more question, never a wrong ending); a
  field added later must be as safe. The list stays `v: 1`. A row this
  build can't read was written by another build: it is CARRIED through
  every write as stored (after our rows, outside XSWAP_KEEP, the first 100;
  an entry with no coin and id to file it under is dropped, and a row this
  build reads for the same swap stands in its place), never recorded over,
  and its swap is never sent (xswapUnreadable); a list with `v` above 1 is
  shown and written by
  NOTHING (xswapsWritable, XSWAPS_NEWER). No Web Locks in this version: two
  windows whose writes cross can lose one change; a lost step is asked for
  again, and a lost new row is put back by sendXSwap from the in-flight
  ledger. A window whose write storage refused re-reads and puts its own
  unsaved changes back on top (setSecureMerge, mergeXSwaps; check-xswaplog
  H5 to H10), as the ledger and the contact book do: a row both windows
  wrote moves on only by the table of moves; its own `lost` overrides
  nothing the other wrote since, and the other's `final`, if that is all
  it changed, gives way to its reading since, and to its removal of the
  row (a prune of one it read as ended; H7f). A row the other took off
  the disk comes back only from `sent`, `lost` or `none` there, settled
  for good or not (H7e: once its reading stood over a `final` it had
  heard, the prune that followed took a swap under way off the list), and
  never from `seen`, `swapping` or `paying` (it left only once the swap
  had ended there), nor as its own `final`, nor as its own `lost` where
  the row wasn't `lost` there (no window drops a `lost` row, settled or
  not); so one the other ended and pruned from those three can show its
  earlier reading until the next status answer (final verification of
  the merge, 2026-12-17). Ids
  from the network are stored as it wrote them (capitals for Bitcoin-style
  ids; a Solana id is case-sensitive): compare the first kind without
  case, never change a stored one. Every write carries the storeSession() its swap or status
  check began under; readers return copies; another window's write calls no
  listener (syncXSwaps() re-reads). Every followed row is kept however
  old; the rest fill what is left of XSWAP_KEEP. Like the send log and the
  contact book, the records stay on the
  device. A coin is retired from XSWAP_ASSETS by no longer offering it,
  never by deleting or renaming its row: a record names its coin by that id
  and stops reading without it. The status check (XSwapWatch) runs only
  while a row is followed, the page is visible and the mode is real, and
  follows a swap whether or not swaps are switched on. check-xswaplog holds
  the store's rules, check-xswap H the status check's.
- The lookalike check trusts only the wallet's own send log (lib/sentlog.ts)
  and the user's contact book (lib/contacts.ts), never history rows.
- Contacts (lib/contacts.ts, kailah.sec.contacts; v2.8.0). A contact is
  TRUSTED, so only the user's hand may write one: addContact is called from
  SaveContact.tsx (the success step of a send, for the address that send
  paid; and "Name it" on a send-log row in ContactPicker.tsx) and from
  ContactsPanel.tsx (Settings, a pasted address, after the lookalike check
  against the book and the send log). Never add a way to save a contact
  from a history row, a transaction detail or a scanned code without that
  check: a poisoner's dust is in the history precisely to be copied
  (check-contacts G1-G6). Scope (CONTACT_NETWORKS): each UTXO chain alone;
  the four real 0x networks share one, and the form says when a contact was
  saved on another of them; practice NEVER shares with real, because this
  wallet's practice keys differ from its real ones (except on Base Sepolia),
  so a practice address paid in real mode could be out of the wallet's
  reach. Within a scope one name means one address. Names hold no control,
  format (bidi, zero-width) or private-use characters, and every place a
  name shows isolates its direction; a review screen shows the name ABOVE
  the full address, never in its place. contacts.ts names chain ids itself and validates through
  addrcheck.ts (EVM, Solana and TRON rules restated; check-contacts B holds
  them to the engines' validators) and utxoaddr.ts (the one UTXO validator,
  re-exported by txbuild), so the book pulls no engine and no transaction
  builder into the App chunk: keep it that way (G7 walks the whole static
  import graph from main, Shell and App). The Contacts page is a lazy chunk
  inside its OWN ChunkBoundary (SettingsModal): a lazy screen without one
  reaches the shell's boundary when its chunk fails to load, which zeroes
  the keys and replaces the unlocked wallet (review 2026-11-21, G7c).
  RecipientNote says who an address is from findKnown alone (contact, own,
  sent); a history-only address is "new". Activity shows a contact's name
  only on what this wallet SENT, and never on a custom token's row: a token
  contract writes the "from" and "to" of its own transfers, so a scam
  airdrop could otherwise arrive under the user's own label (G10b). Settings
  checks a pasted address against everything a send form would (App's
  contactKnown: own addresses and history of the whole scope). Unlike the
  caches, the book is the user's data: screens call syncContacts() before a
  change (another window may have written) and show ContactsUnstored when
  the browser refused a write. An entry this build can't read (another
  build's: a network it doesn't know) is carried through every write as
  stored, never shown or trusted, and a book whose `v` a newer build raised
  is never written over (CONTACTS_NEWER); so are Ledger records it can't
  read and network ids it doesn't know (audit 2026-12-16, r2storage-5).
  A window whose write was refused still reads
  what other windows store, its own unsaved changes put back on top
  (mergeContacts; a stored contact keeps its name and address over an
  unsaved one), and the banner's Try again stores the book
  (storeContactsAgain): kept as it was, that window erased other windows'
  contacts with its next write, and saving the contact again was refused
  as already saved (audit 2026-12-16, r2storage-3). Like the send log,
  contacts stay on the device. Write invisible test characters as \u escapes, through a script:
  the Write tool turns them into the real characters (G13).
- A segwit address in capitals can be valid base58 too: three in ten
  Litecoin addresses written "LTC1Q…" are also 32 bytes, a Solana address
  no key controls, and the Solana form took one typed or scanned until
  2026-11-21. isValidSolAddress (and addrcheck's copy) refuses this wallet's
  bech32 shapes in either case. When a validator is added or loosened, try
  every other network's addresses on it as written, in capitals and in
  lowercase (check-contacts B5 does).
- Store listing text: the title (the manifest's `name`), the summary (its
  `description`) and extension/store/description.txt. The store's search
  reads all three. After the 2026-10-28 keyword rejection (a ticker list in
  the summary, "wallet" 15 times in the description) the text named four
  networks and never said "Dogecoin", and the wallet showed in search for its
  own name only (measured 2026-11-22). Then 2.8.1's summary, "A self-custody
  wallet for Bitcoin, Dogecoin, Litecoin, Solana, TRON and USDC that …", was
  rejected as keyword spam too (Yellow Argon, 2026-11-22), for the names
  alone. Its title, "Kailah Wallet: Bitcoin, Dogecoin & Litecoin", wasn't
  cited, but the owner chose the plain name rather than risk a third
  rejection (2.8.2). So: the title is "Kailah Wallet", the summary names no
  coin or network and says what the wallet does, the description names all
  nine networks in context (in sentences, never as a bare list), no keyword
  appears more than five times and nothing lists tickers (check-netprefs
  I6-I9; the build refuses a ticker list, a coin named in the title or the
  summary, or a name over 75 characters).
  The title and summary change only with a release, since they are in the
  package. Since 2026-12-08 description.txt names the swap from
  Bitcoin, Dogecoin or Litecoin in two places (one bullet under the checks,
  one clause in the staking line), written for 2.9.0, the release that ships
  the swap; since the owner's first swaps (2026-12-17 and 18) the bullet
  ends "New; tested so far with small real amounts, so start small.", as
  the Ledger bullet does, because three shapes stay untried. The file is in
  no package: the owner pastes it into the store
  with that release's package, never before it (docs/extension.md; check-
  xswap M4 holds the privacy disclosure to the release).
  With them eight keywords stand at four uses of the five allowed
  ("bitcoin" and "litecoin" newly; "kailah", "usdc", "swaps", "networks",
  "coins" and "app" as before): count before adding any sentence that
  names a coin (I7).
- The marketing site's demo (site/rob/, "Try to rob Kailah") runs
  copies of lookalike.ts, tron.ts's TRX send check (decodeTronRawTx,
  assertTronEnvelope, prepareTronSend's TRX path, verifyTxId) and
  rawtxcache.ts's coin ID (site/rob-checks.js), and addrcheck.ts's Solana
  and 0x rules (with a Keccak-256 of its own), and quotes LookalikeWarning,
  RecipientNote, EvmSendWaiting and the send forms' invalid-address hints
  word for word. The home page's checks console has a Pause button
  (check-sitedemo G12). check-sitedemo holds it to
  the wallet's code, so changing any of those fails CI until the copy and the
  page's words follow; then site/ needs both its deploys. It names no
  version on purpose. It is a folder (rob/index.html, its own files at the
  root as ../) because Netlify's Pretty URLs rewrites links to .html files
  in the HTML it serves (found 2026-11-24): link any new site page as a
  folder, never x.html.
- Test wallet for dev flows: the public BIP39 vector phrase (abandon ×11 +
  about), password irrelevant — NEVER for real funds; erase after testing.
  It never sends a swap: Swap in real mode is a real swap, so a walk
  stops at the review. Its
  testnet4/mainnet accounts have real history useful for exercising the UI.
  Its mainnet Solana account was reassigned to another program by someone, so
  it can't pay fees: live swap tests simulate from a funded public wallet
  (check-solswap's BINANCE_HOT) instead. That wallet has held about 1,330 wSOL
  of its own since 2026-10-29, and a swap's unwrap hands it back, so its
  simulated SOL change is positive: measure the cost, never the sign.

## Verification habits
After changes: typecheck + relevant check scripts + drive the affected flow in
the browser (restore test wallet → exercise → erase). After every deploy, run
`npm run verify:live` on the deployed commit: both origins must MATCH. After
a new version goes live on the store, compare its package with the tag
(docs/extension.md); before an upload, run the reviewer walk on the exact
build the signed CRX carries (ops/public-release.md).
