# Kailah Wallet — maintenance notes

Self-custody browser wallet, v2.8.2: four engines — UTXO (BTC/DOGE/LTC),
EVM (USDC+ETH on Base/Ethereum/Arbitrum + BNB on BSC, no explorer API there),
Solana (SOL + SPL USDC + Jupiter swaps + native staking via hand-built
stake-program instructions in solstake.ts), TRON (TRX + USDT-TRC20 + Stake 2.0 via tron.ts/tronstake.ts — the node builds raw txs and the wallet DECODES the protobuf bytes
and refuses to sign on any mismatch; TronGrid keyless, Nile practice twin).
Ledger hardware accounts for BTC/LTC (docs/hardware-signing.md): xpub-only
accounts beside the seed ones, signed on the device — Bitcoin app via PSBT
(src/lib/ledger/btcapp.ts), Litecoin via the legacy protocol (legacyapp.ts);
no Ledger npm packages. Live: https://kailah-wallet.netlify.app and the Chrome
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
  no extension edit. Extension-only code paths sit behind IS_EXTENSION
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
- Tests: `npm run check:offline` (keys, txbuild, txv2, qrparse, vault, scanner, hw, pending, netprefs, failover, swapgate, lookalike, contacts, trondecode, bitcore, amounts, sw, headers, sitedemo —
  no network; this is what CI runs on every push) and `npm run check:live`
  (account, evm, sol, solswap, solstake, tron — real networks; a provider being
  down or rate-limited prints SKIP, never FAIL). check-providers.mjs is run by
  hand only when provider code changes (it burns BlockCypher's ~100/hr DOGE
  budget); check-sol/check-solswap do REAL devnet broadcasts, which is fine —
  devnet coins are worthless.
- `npm run check:health [-- network-or-host]` — LIVE, by hand and before every
  release: gives every host in connect-src the calls the wallet really makes
  and a browser's permission check for both sites and the extension
  (scripts/health-probes.mjs; check-headers E tests how it reads answers). Exit
  1 means a service answers but can't do its job, or a job has nothing
  answering. Busy, silent or bot-checked services are notes: that can be this
  machine. It spends four of BlockCypher's ~100/hr.
- `npm run verify:live [origin …]` — after `npm run build`, fetches every dist/
  file from both origins (or the ones given) and byte-compares it with the
  local build, plus all seven public/_headers headers on every response. Its
  one normalization is Netlify's fixed hosting comment in HTML.
  `npm run digest` prints the build digests CI prints for every push.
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
  proves nothing else is cached or answered from the cache.
- First load is code-split: Shell.tsx (welcome/lock) is the main chunk, App.tsx
  (unlocked wallet + UTXO stack) loads on unlock, and src/engines/ loads EVM,
  Solana and TRON when the dashboard renders, with modals lazy. A static value
  import of lib/evm|sol|tron (or their components) from Shell, App or Dashboard
  pulls that engine into an earlier chunk (type imports are fine); check the
  chunk sizes `npm run build` prints.
- Hardware path: only signatures come back from a device; hwsign.assembleSigned
  verifies each against our own BIP143 digest and the reviewed outputs/fee
  before anything is broadcast. Never accept a device-serialized transaction.
  Any Ledger protocol fix lands with an emulator case in scripts/check-hw.mjs.
- CSP `connect-src` (public/_headers AND .netlify/netlify.toml — keep in sync)
  must list exactly the hosts called by networks.ts providers + prices.ts +
  evm.ts (Base RPCs + blockscout) + the sol.ts/tron.ts RPCs + solswap.ts
  (Jupiter Swap V2, api.jup.ag). PRIVACY.md lists the same hosts. It promises
  a new effective date with every change, so move the date on its third line
  in the same commit as any edit to its text.
  check-headers B proves both ways (nothing missing, nothing stale) from the
  modules' own configs, and that no other module calls fetch.
- The EVM engine (evm.ts, USDC on Base) is intentionally separate from the
  UTXO stack: account model, viem signing with pinned chainId, no address
  rotation. Never blind-retry a failed EVM broadcast with a FRESH nonce: a
  retry after an unclear failure re-signs at the SAME nonce, +10 % fee, so
  it replaces the first attempt instead of paying twice (a fresh nonce is
  the unsafe one). broadcastEvmSend asks each RPC itself (submitEvmTx) and
  drops the record only when every RPC asked refused (allow-listed reasons);
  never let viem's fallback pick the error (bug audit 2026-10-27, BM1). The
  same-nonce retry ends only in prepareEvmSend, once that nonce is used: an
  attempt on record mined or reverted, or the chain's mined count is past
  it (EvmNonceSettled; BM14) — then the form takes a fresh nonce. Never
  clear the retry nonce on a broadcast failure, "nonce too low" included:
  a refused "Replace it" usually means the send it replaced just mined,
  and only the same-nonce retry finds that out (review 2026-10-28).
- Swaps carry a 0.5% fee (SWAP_FEE_BPS) into SWAP_FEE_ACCOUNT (solswap.ts),
  disclosed on the form, the review screen, README, PRIVACY.md and the store
  description. Changing the rate or the account is a deliberate edit to all
  of those plus the check-swapgate expectations, never a side effect. The
  fee wallet itself pays none (swapFeeBpsFor): its USDC account IS the fee
  account. Routes through a third token get a CloseAccount appended for the
  intermediate token account Jupiter opens (intermediateCloses); without it
  the stranded rent trips the SOL-cost bound and the swap is refused.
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
  Private keys are zeroed on lock/erase; erase must clear every kailah.* key.
- DOGE scans are sequential and cache-seeded on purpose (BlockCypher budget).
  Background polls MUST stay quick-mode (scanAccount quickCheckAgainst) at the
  600s cadence; tip heights come from the kailah.tipcache.v1 fallback (a
  quick poll asks for a live tip only while a payment still shows its
  confirmation count, under 6; review 2026-10-28). Full
  gap scans on every poll previously burned the ~100/hr budget and produced
  CORS-less 429s that browsers report as "Load failed".
- Rate limits are handled in ONE place, the FailoverClient (api.ts). A
  provider that pushes back (a visible 429 from any but BlockCypher, whose
  429 means its hour is spent; or, from a burst-limited esplora host, a
  network error right after a success) is paused for every request and
  retried after 1.5/4/8 s; BlockCypher (budgetLimited) is never spent to
  dodge the active provider's pause; a provider that never answered is down
  for 60 s. The start-up probe starts on the first provider IN CONFIGURED
  ORDER that answers, never on the fastest. After a failed scan, background
  polls of that account back off 1→2→4→8→10 min (lib/pollbackoff.ts; a
  refresh, unlock or mode change never waits): a failed full gap walk used to
  be resent every 60 s. Testnet4's backup is blockstream.info, backupOnly
  and budgetLimited like Litecoin's (700 requests an hour per IP; one
  restore of the test wallet takes ~200): mempool.emzy.de's testnet4 404s
  address lookups, so it is no backup. check-failover proves all of it. Don't add retries inside a provider: a second
  layer multiplies requests, and mempool.space and mempool.emzy.de block a
  whole IP for a while after heavy bursts (2026-10-25). Keep live testnet
  scans and burst tests rare.
- Litecoin's backups are backupOnly (ProviderApi.backupOnly), Bitcore first,
  then BlockCypher: used only while litecoinspace.org has failed or is
  cooling down, never raced at startup, never remembered, never used for a
  mere rate limit. While a backup answers, that chain polls on the slow
  600 s cadence (FailoverClient.onBackup). BlockCypher requests from every chain share one 500 ms
  queue (one per-IP budget, ~100/hr). A full LTC scan through it costs ~70
  requests for the test wallet, so browser-test a failover with Dogecoin's
  BlockCypher blocked. `check-providers.mjs ltc` runs only the Litecoin
  section; `check-providers.mjs bitcore` only Bitcore's (no BlockCypher).
- Bitcore (bitcore.ts, BitPay's api.bitcore.io, keyless, 2026-10-27) is
  Dogecoin's second regular provider and Litecoin's first backup. It has no
  raw-tx endpoint: Dogecoin's legacy funding txs still come from BlockCypher
  through rawtxcache.ts, kept only when they hash to their txid (one request
  per tx per session); never weaken that check, it is what stops a lying
  provider from inflating a coin's value into a huge fee. Balances come from
  its unspent coins, never /balance (which counts a coin a pending send
  spends). Its input order isn't the tx's; Speed up uses the verified raw
  bytes, never provider input order. check-bitcore proves all of it offline.
- The provider layer (api.ts, esplora, BlockCypher, Bitcore) loads with
  App.tsx: Shell.tsx clears the provider preference through providerpref.ts,
  never by importing api.ts (that import put every provider in the
  first-load chunk until 2026-10-27).
- A card's balance never waits for its explorer (EVM, Solana, TRON; review
  2026-10-30): a refresh publishes the balance with historyPending before it
  reads history, and netprefs reads that as "pending", never as "no history".
  Explorer reads have a 20 s deadline (evm.ts explorerGet). A failed lookup, or
  an EVM list with rows missing (`partial`), is lookupFailed: the card says so
  and the next poll reads it again, as it does a read a poll replaced before it
  finished (`unread`). A background poll leaves a refresh under way alone
  (pollbackoff.ts pollMayStart, up to 3 minutes); a refresh the user asks for
  replaces it at any time. A Solana RPC that gave no answer rests 60 s and is
  asked last (sol.ts rpc), but the double-pay guard (rpcEach) asks every server.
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
  Ledger accounts always show. An undecided wallet must never hide a network
  whose scan found funds or history, or couldn't tell. A history, token or
  stake lookup that failed is "couldn't tell" (lookupFailed; EVM history that
  couldn't be read throws rather than returning []); staked or unstaking TRX
  is funds and an activated TRON account is history.
- Sends always build from a fresh scan (no stale-utxo fallback) and change goes
  to the next unused change address. So does Speed up (BumpModal): it waits
  for any attempt the network doesn't show yet (pending.utxoUnseenBlock),
  scans, and adds only confirmed coins no pending payment spends
  (txbuild.bumpExtraUtxos) — a stale snapshot once cancelled a payment.
- The in-flight ledger (lib/pending.ts) covers all four engines: every
  broadcast is recorded BEFORE it goes out, and a new send is refused while
  an attempt may still land (EVM: every attempt per nonce stays recorded,
  a same-nonce retry outbids by 10 %, "unknown" blocks for 10 min; Solana:
  held until the chain's block height passes the blockhash's last valid
  height — mainnet has two RPCs (publicnode, then Pocket Network) and the
  guard asks both (rpcEach): the LOWER height counts, and "landed" or
  "never seen" only when every RPC that answers agrees ("never seen" only
  when every RPC answered; the pruning rule above), so one server alone
  can't end a hold; a refusal after one RPC went quiet keeps the record
  (afterNetworkError) — and a failed broadcast is retried with the SAME
  bytes; TRON: until
  the tx's own window ends on THIS device's clock (holdUntil: the later of
  expiration − timestamp from now and the expiration itself, since nothing
  checks the timestamp), bounded to 10 min, and "Send again" re-posts the
  same signed body; java-tron's "already have it" is DUP_TRANSACTION_ERROR;
  UTXO: 30 min,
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
  Speed up first proves the pending tx carries OUR signatures
  (hwsign.assertSignedByUs): the provider picks what it shows as pending.
- The swap gate pins the Jupiter instruction's source/destination accounts
  and mints to the owner's ATAs, accepts v2 routes only, allows no top-level
  token transfer, and lets helper instructions move value only between the
  owner's own accounts; the input side must move by exactly the input.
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
  form's quote (30 s rebuild, re-route). The form's quote refreshes every
  20 s while the form shows one and the page is visible (a hidden tab or the
  review asks Jupiter nothing). Solana activity calls a row "Swapped" only
  when Jupiter's program ran and our SOL and USDC moved opposite ways
  (sol.isSwapDelta), with no other token of ours moved: a fee beside
  arriving USDC is a claim, not a swap (check-swapgate M). History asks for
  transactions up to version 1 (SOL_HISTORY_TX_VERSION; v1 is live on
  mainnet, and at 0 the node refused them, so payments in one never showed);
  raise it only after checking the new version's jsonParsed shape
  (check-swapgate N).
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
  the browser refused a write. Like the send log, contacts stay on the
  device. Write invisible test characters as \u escapes, through a script:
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
  package.
- The marketing site's demo (site/rob/, "Try to rob Kailah") runs
  copies of lookalike.ts, tron.ts's TRX send check (decodeTronRawTx,
  assertTronEnvelope, prepareTronSend's TRX path, verifyTxId) and
  rawtxcache.ts's coin ID (site/rob-checks.js), and quotes LookalikeWarning,
  RecipientNote and EvmSendWaiting word for word. check-sitedemo holds it to
  the wallet's code, so changing any of those fails CI until the copy and the
  page's words follow; then site/ needs both its deploys. It names no
  version on purpose. It is a folder (rob/index.html, its own files at the
  root as ../) because Netlify's Pretty URLs rewrites links to .html files
  in the HTML it serves (found 2026-11-24): link any new site page as a
  folder, never x.html.
- Test wallet for dev flows: the public BIP39 vector phrase (abandon ×11 +
  about), password irrelevant — NEVER for real funds; erase after testing. Its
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
