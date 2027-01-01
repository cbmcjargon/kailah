# Kailah Wallet

**v2.9.4** — a self-custody wallet for Bitcoin, Dogecoin, Litecoin, USDC + ETH
(Base / Ethereum / Arbitrum), BNB, Solana (SOL + USDC, with in-wallet swaps
and native staking), and TRON (TRX + USDT) that runs entirely in the browser. No servers, no accounts, no custody: keys are
generated on your device, encrypted with your password, and never leave it.

**Live app:** https://kailah-wallet.netlify.app (mirrored at
https://wallet.photoprompting.org) — installable on Android
(Chrome ⋮ → *Add to Home screen*) and iPhone (Safari Share → *Add to Home
Screen*).

## Before you use it

**What it is.** A self-custody wallet maintained by one person.
Nobody can restore your funds, reverse a send or recover a lost recovery
phrase. The code has had AI-assisted security reviews, not a third-party
audit (see [Security model](#security-model)). Keep amounts small.

**Try it risk-free.** Practice mode, the switch in the header, puts every
network family on its test network: Bitcoin testnet4, Base Sepolia, Solana
devnet and TRON Nile. Faucet links are built in, so you can send and receive
worthless coins before using real ones.

**Get it.**

- **Web:** the live app above, installable as an app.
- **Chrome extension:** [on the Chrome Web Store](https://chromewebstore.google.com/detail/kailah-wallet/nlcefhomhhohcegbacldomjpamambmac).
  A new version can reach the store a few days after the website, while Google
  reviews it. You can also build it (below) and load `dist-extension/` unpacked,
  as [docs/extension.md](docs/extension.md) describes.
  You don't have to take our word for what the store's copy contains: you can
  compare it, file by file, with your own build of the public source
  ([how](docs/extension.md#build)).

The extension is the safer way to run the wallet. Its code is fixed by the
signed store package, while a website can serve different code on any visit.

**Verify what you run.**

```bash
git clone https://github.com/cbmcjargon/kailah.git && cd kailah
npm ci            # exact versions from package-lock.json; install scripts are off (.npmrc)
npm run typecheck && npm run check:offline
npm run build && npm run build:extension
npm run digest        # must equal the "Build digests" CI printed for this commit
npm run verify:live   # is each official site serving exactly this build?
```

- **Tests.** `check:offline` runs the offline test suites that CI runs on
  every push.
- **Same build everywhere.** Builds are deterministic: the same commit built
  with the same toolchain (Node 20 and the lockfile's versions) gives
  byte-identical files. CI prints the digests of every push under "Build
  digests", and `npm run digest` prints yours. A clean Linux build in CI and
  a macOS build of the same commit have matched exactly, for both the website
  and the extension.
- **The live site.** `npm run verify:live` fetches every file from both
  official sites and compares each one byte for byte with your build, along
  with all seven security headers on every response. The one difference it
  allows is the fixed HTML comment Netlify adds to HTML pages, and it says
  when it removed one. It proves what you were served just now, not what
  anyone else gets; that guarantee needs the store-signed extension. Build
  the tag of the version the sites serve: a later commit matches only once
  it is deployed. A build of a commit before 2.9.1, for one, lacks
  Dogecoin's backup service, SoChain, in the security headers, where the
  sites have named it since that release.
- **The extension.** Compare the store's extension file by file with
  `dist-extension/` built from the tag of the version the store shows. Only a
  `_metadata/` folder and `manifest.json` should differ: the store adds an
  `update_url` line, and Chrome adds a `key` line when it installs. (Checked
  on the store's 2.7.7, 2.7.9, 2.7.10, 2.7.11, 2.8.0, 2.8.2, 2.9.0, 2.9.1
  and 2.9.2 packages.)

**Privacy.** The developer collects no data. [PRIVACY.md](PRIVACY.md) lists
exactly what stays on your device and which services see what.

**Report a vulnerability** privately, as [SECURITY.md](SECURITY.md)
describes. Please don't open a public issue for a security problem.

**Contributing.** Issues are welcome: bugs, questions and ideas. Pull requests
are by arrangement. Open an issue first so we can agree on the approach,
because every change to wallet code gets a careful review.

**License and name.** The code is MIT-licensed; see [LICENSE](LICENSE). The
name "Kailah Wallet" and its logo are covered by [TRADEMARK.md](TRADEMARK.md):
a build distributed under that name must keep the referral links and the
swap fees (for the swap between SOL and USDC, its rate and the account it is
paid to; for the swap from Bitcoin, Dogecoin or Litecoin, its rate, the fee
name `klh` and that name's owner and paid address, as set in
`src/lib/xswapcfg.ts`) unchanged, and a build that changes them must use a
different name and logo.

## Features

- **Nine networks, one seed** — Bitcoin, Dogecoin, Litecoin, Solana, TRON,
  and four Ethereum-style networks that share one 0x address (Base, Ethereum
  mainnet, Arbitrum One and BNB Chain), all from a single 12-word BIP39
  phrase. The practice accounts come from the same phrase.
- **Solana done natively** — ed25519 keys via SLIP-0010 at the Phantom-standard
  path (restorable in Phantom/Solflare), flat ~0.000005 SOL fees, Solana Pay QR
  support, and a practice twin on devnet; Get coins links to Solana's and
  Circle's faucets for free test SOL and USDC.
- **USDC on Solana** — real SPL-token support: balances, history, and sends
  that handle the token-account layer honestly (sending to a first-time USDC
  holder creates their token account; the one-time deposit is itemized on the
  review screen). A guard refuses the classic paste-a-token-account-address
  mistake. Practice mode points at Circle's devnet faucet.
- **Solana activity the wallet remembers** — Solana's keyless public servers
  drop a payment from their lists after hours to days. The wallet keeps the
  last 100 finalized payments it has shown you, per account, encrypted on the
  device, so they stay in Activity; the card says the list may miss older
  activity and links the account on the explorer. Remembered entries are
  display only, exactly like a fresh answer.
- **Custom ERC-20 tokens, quarantined** — any token that lands at your EVM
  address is detected (via Blockscout) and can be sent with a plain ERC-20
  transfer, but it's shown in a separate "Other tokens" section with a
  sanitized name, its contract address, no USD price, and a standing scam
  warning. Airdropped tokens with hostile names ("Telegram @…", fake domains)
  display as "Unnamed token" — the bait never reaches the screen. The wallet
  never signs token approvals, only transfers.
- **BNB Chain** — hold and send BNB (and Binance-Peg USDC) with the same
  one-address EVM account. Stated honestly: BNB has no keyless explorer API,
  so this card shows live balances and sends but no activity feed.
- **Solana staking, natively** — delegate SOL to a validator (curated list,
  ≤10% commission), watch it activate, unstake and withdraw — with epoch
  timing explained in plain words. Stake accounts are derived from your own
  key, so the 12 words recover them anywhere; the wallet never uses a
  staking pool or third-party contract. The other way round doesn't hold:
  Kailah lists only the stakes it made, so stakes made with the same
  recovery phrase in another wallet aren't listed or counted in the total.
  They're safe, and the wallet that made them still shows them; the stake
  screen says so.
- **TRON + USDT, decoded before signed** — TRX and USDT (TRC-20, the world's
  most-used stablecoin rail) on a fourth engine. TRON nodes build the raw
  transaction, and the wallet never signs those bytes blind: a built-in
  protobuf decoder reads them back and refuses to sign unless they say
  exactly what you asked (for USDT, down to byte-identical calldata the
  wallet constructed itself). Energy/bandwidth costs are estimated live and
  shown before you confirm — including the ~1.1 TRX charge for paying a
  brand-new address. Practice twin on the Nile testnet.
- **TRON staking** — stake TRX for network resources and voting power, vote
  for a Super Representative to earn (~3–5%/yr, set by the network), claim
  rewards, unstake and withdraw. Staking for Energy is the practical win: it
  makes USDT sends cheap or free. Every stake action is decode-verified before
  signing like the rest of the TRON engine, and the 14-day unstaking wait is
  stated up front, not discovered later. Stake made with the same key in
  another wallet (Stake 1.0, or TRX delegated to another account) shows on
  the card and the stake screen and counts toward your voting power, but
  Kailah can't unstake it or take it back: use the wallet you staked it
  with. Kailah manages Stake 2.0 TRX staked for the account's own Energy or
  Bandwidth.
- **Swap, verified before signed** — SOL ↔ USDC on mainnet through Jupiter
  Swap V2, Solana's standard DEX aggregator, keylessly. Jupiter returns the
  route as instructions, and the wallet assembles the transaction itself:
  lookup tables read from the chain, its own blockhash, a compute limit it
  measures. It decodes Jupiter's swap instruction and refuses unless the
  amount, slippage and fee fields say exactly what you asked, then simulates
  the exact bytes and signs only if the balance changes honor the minimum
  decoded from the route. Each swap carries a 0.5% Kailah fee, paid in USDC
  to the developer's published fee account and shown on the form and the
  review screen. The gate checks the route asks for exactly that fee into
  exactly that account, and that the simulation pays it exactly 0.5%. When a
  route runs through a third token, the wallet closes the token account
  Jupiter opens for it in the same transaction, so its rent comes back.
  If the test run fails inside one exchange on the route, the wallet names
  that exchange and asks Jupiter once for a fresh route around it, which
  passes every check again before anything is signed. A quote more than 3%
  under the wallet's own prices needs a confirmation, on the form and again
  on the review screen for the route actually prepared.
  check-swapgate tampers with every part of a recorded build offline;
  check-solswap runs the gate on live mainnet routes.
- **Swap from Bitcoin, Dogecoin or Litecoin (new in 2.9.0)** —
  into another coin the wallet holds, through THORChain, a separate network
  that Kailah does not run: a Swap button on those three cards in real mode.
  A swap is one ordinary transaction that pays the network's current address and carries
  an instruction; the network then pays the other coin to the wallet's own
  address (there is no address field), or returns the coins. The network's
  servers are asked, never obeyed. The wallet works out the address to pay
  from the network's public key itself, and pays it only when two servers
  run by different operators both name that key as the one to pay now and
  both list it as active with that address; it also reads the network's
  settings, and stops when payouts are paused on either chain. It writes
  the instruction itself, proves its name for the coin can only mean the
  intended one, and asks for the swap in one piece, so a swap is paid whole
  or returned. The network tests the limit in the instruction before
  Kailah's fee comes off, so the limit is not what arrives: the wallet
  works out the limit and, from it, the least the swap can pay, which is
  the quote less 1%, the "at least" the review shows. That figure must be
  worth 90% of what you send by the wallet's own prices, so a lying quote
  can't set it near zero, and a quote worth more than 105% of what you send
  is refused as well. A swap that would pay less is returned by the
  network, less its fee. The signed bytes are then read back against the
  plan. Each swap carries a 0.5% Kailah fee, written into the instruction
  and collected by the swap network; a quote that doesn't itemize it at
  that rate is refused, and before each swap both servers' record of the
  fee name must show the owner and the one paid address the wallet has
  written down, or swaps are on hold. At most $500 per swap for now, from
  seed accounts in real mode only, and a swap's transaction can't be sped
  up. check-xswap and check-xswaplog prove the checks offline on answers
  recorded from the network. The design, the limits and what only a real
  swap can prove: [docs/cross-chain-swap.md](docs/cross-chain-swap.md).
- **Stablecoins done honestly** — each network card shows your USDC and the
  ETH that pays fees, with per-network fee truth on the send form (Base and
  Arbitrum cost fractions of a cent; Ethereum mainnet can cost dollars when
  busy). One 0x address serves all EVM networks; the receive screen warns that
  the sender must pick the right one. Practice mode has a Base Sepolia twin
  with faucets.
- **Practice mode** — starts on Bitcoin's test network with faucet links, so you
  can learn with worthless coins before touching real money. Nothing signed
  in practice mode can spend coins in your real accounts, whatever a
  test-network service returns. Bitcoin testnet4, Solana devnet and TRON Nile
  sign with their own keys (BIP44's testnet coin type). Base Sepolia uses
  your real 0x account's key, but every signature includes its chain ID
  (84532), which is fixed in the code, so it isn't valid on a real network.
- **HD address rotation** — a fresh receive address per payment (BIP84 for
  BTC/LTC, BIP44 for DOGE); change returns to fresh change addresses; gap-limit
  scanning with a warm cache. The one exception is a swap's transaction
  (above): its change returns to the address its first coin was spent from,
  because that is where the swap network would send a refund.
- **Transaction history** — classified in/out/self with amounts, fees,
  confirmations, counterparties, explorer links, and CSV export (Bitcoin,
  Dogecoin and Litecoin history; other networks' activity isn't in the file).
- **Send** — live address validation (with wrong-chain and MWEB detection),
  camera QR scanning (BIP21 payment URIs, amount autofill), MAX sweep, fee
  selection, mandatory review screen.
- **Lookalike-address warning** — on every network's send form: an address
  that starts and ends like one you've paid, one of your contacts or one of
  your own, but isn't it, stops the send until you confirm you've checked it. So does one that
  copies only the start, or only the end, for four characters or more (five
  or six on Bitcoin-style and 0x addresses), because fakes copy one end at a
  time. That's the "address poisoning" scam, where a lookalike sends you dust
  so it shows up in your history. Only sends you signed, and contacts you
  saved yourself, make an address trusted, so the attacker's dust, a TRON
  zero-value USDT "send" or a fake-token "send" can't.
- **Contacts** — save a name for an address you pay, on any network. Every
  send form offers your contacts and the addresses this wallet has paid
  before, so you pick the recipient instead of copying an address out of your
  history, which is where a poisoner's lookalike waits. Under the address the
  form says who it is, as far as the wallet itself knows: a contact by name,
  one of your own addresses, one you've paid before, or a new address. The
  review screen shows the name above the full address, never in its place,
  and activity shows the name on payments you sent to exactly that address
  (never on one that arrived: a token's contract can write any sender). An
  address that only looks like a contact's stops the send under the contact's
  name. Only you can add a contact: in Settings, after a send, or by naming an
  address the wallet has already paid. Nothing is added from your history,
  and Settings checks a pasted address against your contacts, your own
  addresses, your history and what the wallet has paid before saving it.
  Contacts are encrypted on the device; practice contacts stay in practice
  mode; one 0x contact covers Base, Ethereum, Arbitrum and BNB Chain, and
  the form says which of them it was saved on.
- **Speed up (RBF)** — replace a stuck Bitcoin/Litecoin transaction with a
  higher-fee version, with the BIP125 rules enforced client-side. Not for a
  swap's transaction: the swap network follows that exact transaction, so it
  is never replaced.
- **Buy** — curated links to licensed onramps (Banxa pre-fills your address)
  plus exchange-withdrawal guides (Strike, Kraken, Gemini, Cash App, Coinbase,
  Robinhood). Referral links are always labeled "Invite link" — Strike is the
  recommended first stop for anyone new to bitcoin.
- **Ledger hardware accounts (Bitcoin, Litecoin)** — add a Ledger account next
  to the seed accounts: the wallet keeps only its public key (encrypted), scans
  balances and history as usual, and every send or Speed up is signed on the
  device after it shows the recipient, amount and fee. The wallet checks each
  signature against its own digest of the reviewed transaction before
  broadcasting, verifies receive addresses on the device screen, and refuses a
  different Ledger. Bitcoin uses the Bitcoin app's PSBT protocol (app 2.1+),
  Litecoin the Litecoin app's trusted-input protocol; Chrome/Edge on a
  computer (WebHID) or Chrome on Android over USB (WebUSB). No new
  dependencies. Design: [docs/hardware-signing.md](docs/hardware-signing.md).
- **Face ID / fingerprint unlock** — WebAuthn PRF: the biometric-released
  hardware secret encrypts a copy of the seed. Password always remains the
  fallback and is required to reveal the phrase.
- **Payment alerts** — balance polling with in-app toasts and (generic,
  amount-free) system notifications while the wallet is open. There is
  deliberately no push server.
- **Networks shown** — pick which networks the dashboard shows (Settings ›
  Networks shown). A new wallet shows every network; an existing or restored
  wallet checks every network once in real mode and keeps Bitcoin, Base and
  each one with funds or history, or that couldn't be read. Hidden networks are not scanned or polled at all (no
  provider requests, no alerts, not in the total), and coins that arrive on
  one stay hidden until you show it again — the dashboard always says how
  many are hidden. An engine whose networks are all hidden isn't even
  downloaded (a Bitcoin + Base wallet never fetches the Solana or TRON code).
  Practice mode mirrors the choice. The choice is wallet-revealing, so it
  lives in the encrypted store, not plain storage.
- **Portfolio** — total USD balance, live prices, 7-day sparklines.
- **PWA** — installable, with an offline screen. The service worker never
  caches application code: every launch runs fresh, so a stale or tampered
  cached wallet can never execute.
- **Browser extension** — the same code also ships as a Manifest V3 Chrome
  extension, where the store's signature, not a web server, decides what runs
  (see [Browser extension](#browser-extension)).

## Security model

| Layer | Design |
| --- | --- |
| Seed storage | AES-256-GCM, key from Argon2id (32 MiB, 3 passes — memory-hard, so offline guessing costs RAM, not just GPU time; legacy PBKDF2-600k vaults upgrade transparently on unlock), fresh salt+IV per save; `localStorage` holds the seed only as ciphertext. Scan caches (addresses, balances, history, the verified Dogecoin funding transactions a payment is signed with) are AES-256-GCM ciphertext under a key derived from the seed — readable only while unlocked, cleared on erase; snapshots are additionally re-derived from the keys before use. Only tip heights and the preferred-provider name stay plain |
| Biometrics | WebAuthn PRF (user verification required); HKDF-SHA256 → AES-256-GCM second ciphertext; never weaker than the password path |
| In memory | Mnemonic and private keys live only in React state; the seed, HD root and intermediates are wiped during derivation and private-key buffers are zeroed on lock/erase (the EVM signer additionally keeps its key as an immutable JS string for the session — a language limitation, dropped on lock); auto-lock after 15 min idle, enforced on resume |
| Network | Strict CSP: the app may only contact the pinned API hosts; no third-party scripts, fonts, or frames; camera restricted to same origin; HSTS (preload) and Cross-Origin-Opener-Policy on both origins. Every request to a data service is made with `cache: 'no-store'`, so the browser's own cache, which neither a lock nor an erase reaches, keeps no answer that names an address (2.8.2 and earlier didn't ask; prices, which name only a coin, are left to the cache) |
| Providers | Fee rates clamped against tampered fee APIs; DOGE funding hex verified against its txid; failover treats network errors and server rejections differently |
| Erase | Removes vault, biometric vault, address map, and preferences; typed-DELETE confirmation |

Reviewed, not audited. The code has had AI-assisted adversarial reviews
(Claude agents), and each finding was confirmed by reading the code or by a
test:

- Address derivation is cross-checked against a second implementation and
  published BIP84 vectors.
- Every transaction signature is re-verified with an independent stack.
- The biometric-unlock crypto review returned no high or critical findings.
- The 2026-10-21 review recorded 35 findings, three of them fund-loss paths. Every
  critical, high and medium finding is fixed; the low tier is fixed or
  documented as accepted.

The full record is in
[SECURITY-REVIEW-2026-10-21.md](SECURITY-REVIEW-2026-10-21.md), including a
regression the fixes introduced and how it was caught. No third-party firm
has audited this code.

## Honest limitations

This wallet is maintained by one person and has had no third-party audit. Keep amounts small.

- One seed = the whole wallet. The 12 words on paper are the only backup.
- Notifications fire only while the app is open (no push server by design).
- Balances come from the pinned RPCs, but activity feeds and received-coin
  alerts each trust a single API source; a compromised explorer could show a
  payment that never happened. Confirm large receipts on a second explorer.
- Solana activity starts with what this device has seen. The public servers
  keep only a few days, so a payment that arrived while the wallet stayed
  closed for longer, or before it was restored on this device, is not listed;
  the balance is always current and the explorer link shows everything.
- Contacts live on this device only, like the wallet's record of what it has
  paid. Restoring the recovery phrase on another device brings back the coins,
  not the contact book, and there is no export or import yet.
- The swap from Bitcoin, Dogecoin or Litecoin is new in 2.9.0. Its first
  real swaps, made before the release (2026-12-17 and 2026-12-18), were
  paid in full from each of the three coins, above the review's "at least",
  with Kailah's fee where the fee name's record says; SOL and TRX were paid
  to addresses never used before; and four made with a test build so the
  network couldn't fill them, three from Bitcoin and one from Dogecoin, came
  back to the address their coins left from, less the network's fee. Not yet tried with this wallet: a
  deposit with no change output, a swap into USDC or USDT (its 80-byte
  instruction is pushed the long way), and USDT paid to a TRON address never
  used before; strangers' swaps of all three shapes were seen and paid
  ([cross-chain-swap.md](docs/cross-chain-swap.md) §12). It depends on THORChain,
  a separate network that Kailah does not run. Your coins leave the wallet
  when you send, and if that network stops they wait there until it starts
  again: in May 2026 it was robbed of about $10.7M and stopped for over five
  weeks. The wallet's check on where a swap is sent rests on two separately
  run servers agreeing, which is not proof, so a swap is capped at $500. The
  wallet's record of a swap stays on this device, like the contact book: on
  another device a past swap shows as an ordinary payment.
- "Other tokens" shows at most 12 detected ERC-20s; a flood of airdrops can
  crowd a real custom token out of the list.
- The real-mode confirmation is shown once per device; after that the
  practice/real toggle is one tap (the banner, header and card colors change).
- Dogecoin reads from two free services, BlockCypher (~100 requests/hour,
  shared with Litecoin's last backup) and BitPay's Bitcore; scans are
  throttled and deliberately frugal. A Dogecoin send still needs each coin's
  funding transaction, which the wallet keeps on the device, encrypted, once
  it hashes to its txid (up to 200 transactions and 100 KB in all, none over
  10 KB), so each is downloaded once, not at every visit. It comes from
  BlockCypher, or, while BlockCypher's allowance is spent, from SoChain
  (2,500 lookups a day per IP), whose answer the wallet turns back into the
  transaction's bytes and holds to the same hash check.
- Practice Bitcoin reads from one free service, mempool.space, with
  blockstream.info as its backup. That backup allows each internet connection
  about 700 requests an hour, for real and practice Bitcoin together, and
  real Bitcoin falls back on it too. To leave some of them for real Bitcoin,
  each open window of the wallet sends it at most 400 an hour for practice
  Bitcoin (a reload starts a new count). Past that, until mempool.space
  answers again or the hour has passed, practice Bitcoin can't be refreshed
  and a new practice payment can't be prepared. The wallet sets no such limit
  for real Bitcoin.
- No MWEB/Monero: confidential-transaction cryptography has no trustworthy
  browser implementation today. MWEB addresses are detected and explained
  rather than mis-rejected. For MWEB/XMR, restore the same seed in Cake Wallet.
- Hardware signing is implemented from Ledger's published protocols and proven
  against a device emulator (byte-identical to the software path), but has not
  yet been run against a physical Ledger — follow the walkthrough in
  docs/hardware-signing.md §10 with small amounts first.
- Buying happens on licensed third-party sites (a wallet cannot legally take
  card payments); tap-to-pay in stores requires a card issuer — pair the wallet
  with a crypto debit card in Google Wallet for that.

## Architecture

```
src/lib/          — all money logic, UI-free, contracts in types.ts
  keys.ts         BIP39/BIP32 derivation, per-chain accounts, xpub encodings
  vault.ts        password vault (Argon2id + AES-GCM; legacy PBKDF2 upgraded on unlock)
  biometric.ts    WebAuthn PRF vault
  networks.ts     chain configs + ordered provider lists
  esplora.ts      mempool.space-style provider (BTC, tBTC, LTC)
  blockcypher.ts  DOGE provider + LTC's last backup (throttled)
  bitcore.ts      BitPay's Bitcore: DOGE's second provider, LTC's first backup
  sochain.ts      SoChain: DOGE's funding txs alone, behind BlockCypher (bytes
                  rebuilt from its answer, kept only if they hash to the txid)
  rawtxcache.ts   legacy funding txs, kept on the device (encrypted) once they hash to their txid
  api.ts          failover client over the provider list
  elapsed.ts      time passed, by the later of two clocks (auto-lock, the phrase on screen)
  providerpref.ts last-good provider per chain (no provider imports)
  scanner.ts      gap-limit account scan → AccountState
  addrcache.ts    warm-scan cache of used indices (public data; cleared on erase)
  history.ts      raw tx → classified TxSummary
  txbuild.ts      coin selection, signing, RBF bump (buildTx/buildTxV2/buildBump);
                  prepareTxV2/prepareBump = the same selection, unsigned;
                  buildSwapTx = a swap's one transaction, checked after signing
  hwaccount.ts    watch-only hardware accounts from a device xpub; encrypted records
  hwsign.ts       funding-tx binding, device request, signature verify + assembly
  ledger/         HID framing, WebHID/WebUSB transports, Bitcoin app (PSBT) and
                  Litecoin legacy clients, sessions/import/verify/signer
  qrparse.ts      BIP21/address QR parsing with wrong-chain detection
  onramp.ts       buy-provider links
  prices.ts       spot prices + 7-day history
  csvexport.ts    formula-injection-safe CSV
  lookalike.ts    the lookalike-address check, and "who is this address"
  sentlog.ts      the wallet's own record of the addresses it has paid
  contacts.ts     the contact book: names for addresses, encrypted, per network scope
  addrcheck.ts    address rules for every network without loading an engine
  utxoaddr.ts     the UTXO chains' one address validator (txbuild re-exports it)
  evm.ts          the whole EVM engine (keys, RPC failover, ERC-20 send with
                  pinned chainId, Blockscout history) — deliberately separate
                  from the UTXO stack
  tron.ts         the TRON engine (BIP44/195 keys, protobuf decode-verify
                  before signing, TronGrid keyless and within its limit
                  per second, energy fee estimation)
  sol.ts          the Solana engine (SLIP-0010 ed25519, micro-sol-signer,
                  JSON-RPC, SPL USDC with ATA handling, devnet airdrop) —
                  third self-contained stack
  solswap.ts      Jupiter SOL↔USDC swaps with the simulation gate: decode,
                  simulate, verify deltas against the quote, only then sign
  xswap.ts        swaps from BTC/DOGE/LTC through THORChain: where to
                  pay, the instruction, the limits, status;
                  the one module that calls the swap network
  xswapcfg.ts     that swap's fee (the name, and what its record must say),
                  limits, two servers and table of coins
  xswaplog.ts     the wallet's own record of its swaps: encrypted, display
                  only; which state may follow which, and the rows still followed
  units.ts        display helpers for amounts, shared by EVM/Solana/TRON
src/Shell.tsx     — first screen: welcome, onboarding, lock; lock/erase/auto-lock
src/App.tsx       — the unlocked wallet's state machine (its own chunk)
src/engines/      — EVM, Solana and TRON as chunks: library + card, modals lazy
src/components/   — React UI
src/platform.ts   — build-time web/extension flag (the few places that differ)
src/extension/    — the extension's background service worker
extension/        — extension build: manifest + CSP derivation, Vite plugin, icons
scripts/          — executable verification suites (see below)
public/           — PWA manifest, icons, service worker, security headers
```

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # strict tsc
npm run build      # production build to dist/
npm run build:extension  # Manifest V3 extension to dist-extension/
```

Verification suites (run with `npx tsx scripts/<name>.mjs`):

| Script | Proves |
| --- | --- |
| check-keys.mjs | derivation matches published BIP84 vectors, all chains |
| check-account.mjs | account xpubs, gap scan, cache behavior (live testnet4) |
| check-txbuild.mjs / check-txv2.mjs | build/sign/decode correctness, fees, dust, RBF rules; Speed up adds only confirmed coins no pending payment spends, selects coins against the replacement floor (not just the rate), compares fee rates with the original's own, and keeps the node's required fee from its refusal; a swap's transaction (buildSwapTx): the swap network's address first with the exact amount, change back to the first input's own address, the instruction last in a single push, confirmed coins only and each coin once (a coin a data service lists twice is one coin), no replace-by-fee signal (so history never offers Speed up), a ceiling on the fee with advice that fits its cause, the address it pays and its change read only from the exact script the wallet writes for them, and its own signed bytes held to the plan before it returns them; three ordinary sends are pinned byte for byte, so the swap builder can't have changed them |
| check-qrparse.mjs | QR/BIP21 parsing incl. wrong-chain and MWEB cases; Solana Pay references, memos and exact amounts (more decimal places than the asset has, or a malformed amount, refuses the request); EIP-681 requests keep their token and amount (exponents allowed, whole units only) |
| check-evm.mjs | ETH derivation vs published vector + independent stack, ERC-20 calldata, sign/recover round-trip, live Base RPC/Blockscout, custom-token detection with hostile-name sanitization proven against real scam airdrops |
| check-sol.mjs | SLIP-0010 vs official spec vectors, ed25519 sign/verify round-trip, and a REAL end-to-end airdrop + send on Solana devnet |
| check-solstake.mjs | hand-built stake-program instruction bytes, a full simulated create+delegate on mainnet (the runtime itself verifies the seed-derived address), and a REAL devnet stake→unstake→withdraw lifecycle when the faucet allows |
| check-tron.mjs | Stake 2.0 contract decoding (live freeze bytes for both resources, hand-built vectors for vote/unfreeze/claim/withdraw, build-time refusal of an over-limit vote), independent address derivation (raw curve + keccak + hand-built base58check), protobuf decoder vs live node bytes on two networks, our-calldata verification for USDT, sign/recover round-trip, and a live negative broadcast the node rejects with SIGERROR — proving the signature wire format; all of it asked through the wallet's own line of requests, at the wallet's pace |
| check-hw.mjs | hardware signing against scripts/ledger-emulator.mjs (device side of both Ledger protocols): framing, merkle/client commands, wallet policy, xpub import (LTC assembled from legacy replies), sends and RBF bumps byte-identical to the software path on BTC/testnet/LTC, a btc-signer-parsed PSBTv2 mock, device display = review screen, and every refusal (tampered digest, wrong key/index, bad DER, lying provider, other Ledger, rejected, locked, wrong app); a Ledger that re-enumerates (an app opened or closed, a replug) is reopened on the next tap, even when the browser never reports the old device gone; a stray frame from another exchange is skipped; a Ledger on this wallet's own recovery phrase isn't added twice; Speed up opens the device before its network fetches; a decline says nothing was signed, and an error from outside the device isn't a "Ledger problem" |
| check-solswap.mjs | independent ATA re-derivation, a REAL devnet USDC send, live Jupiter Swap V2 builds in both directions, the full prepareSwap gate on mainnet (simulation only, including a first-time USDC holder), a route through a third token, the fee wallet swapping for itself, a route made to fail inside one exchange and re-routed around it by Jupiter, and adversarial tests on live routes: a quote promising more than its route, a route whose slippage was raised, and one whose fee was redirected are all refused; a live route capped at 32 accounts (the size retry) passes the whole gate |
| check-netprefs.mjs | networks-shown choice: encrypted and seed-bound, cleared by erase, practice mirroring, the funds/history classifier that never hides a funded or unreadable network, which engine chunks load for a choice (and that the static ids/labels match the engines), and source checks that every scan/poll loop filters hidden networks and every engine load is gated; a failed history, token or stake lookup is "unknown" (EVM history that couldn't be read is an error, not an empty list), a used UTXO address and an activated TRON account are history, staked TRX is funds (Stake 1.0 and TRX delegated to another account included, never TRX others delegated to it), and the portfolio counts staked SOL/TRX and a gas coin without its token's price; a modal whose network was hidden closes for good; the Buy modal's address is fixed when it opens and a Ledger account is sent to verify it; a card shows its balance before its history is read, a history still being read can't hide a network, nor can a background check of any network still under way, or one that failed, and a lookup that failed or was replaced before it finished is read again on the next poll, with a note on the card, never beside an error; a figure never read, or read before something moved and not since (USDC, USDT, a stake, an address's coins), is said to be unread on the card, the Stake screen and in the total, never shown as nothing, and "Nothing here yet" never stands over a payment the card lists, on a Bitcoin, Dogecoin, Litecoin or Ledger card nor over a history that couldn't be read, and is no balance the send and swap forms go by, with the app's own refreshes run on made-up answers, the lists read again at three background checks after a change, and a stake shown, or said to be unread, once its own lookup has ended, whatever the activity's is doing; the total says how many networks it doesn't count in full, and how many have figures that may be out of date, which a refresh still under way neither takes back nor, after a payment, brings up; the total, its bar and its legend stand one under the other at every width, the total's name and its sum too once enlarged text needs the room, and a card's four buttons stay inside it |
| check-trondecode.mjs | the TRON decoder on hand-built protobuf bytes, offline: the honest transfer decodes exactly; expiration is bounded to ten minutes either side of now; the Stake 2.0 resource enum is strict; unknown fields, a Permission_id and a data/memo field are refused |
| check-swapgate.mjs | the Jupiter Swap V2 gate, offline, on two recorded /build answers: honest builds compile to exactly the instructions Jupiter described and sign byte-exactly; any change to the decoded amount, quoted output, slippage, platform fee, positive-slippage share, variant or authority is refused, as are "other"/tip instructions, foreign signers, a second Jupiter instruction, Approve, a CloseAccount paying someone else, any System instruction but a transfer to our own accounts (CreateAccountWithSeed could fund another program's account), unlisted programs, stake accounts, lookup tables that disagree with the chain, and a simulation short of the decoded floor; the fee is exactly 0.5% (none for the fee wallet itself), and a token account opened for an intermediate token is closed in the same transaction; a route that fails its test run in one exchange is named from the innermost log line and re-routed once, through the whole gate again (a dishonest fresh route is still refused), while failures of the transaction's own plumbing are not re-routed; a simulation that runs out of SOL or tokens says so in plain words, and the swap form checks the SOL it needs, takes only the quote for what it shows, and names the swap by its own direction, and asks for a quote as soon as the balance covers what was typed; a swap service that never answers, or stops in the middle of an answer, is given up on after 15 seconds, and what it says in a refusal is cut short; the gate reads balances at the simulation's commitment and measures a mismatch once more (a shared fee account, an unrelated transfer); a first-time holder's USDC account deposit is on the review; the form and review show the rate and route from the quote itself, the form's quote refreshes every 20 s while it is open and visible, and a Jupiter swap reads as "Swapped" in Solana activity (never as "Received" the coin it bought); Solana activity reads version-1 transactions (a recorded one) and skips only what it can't read safely; a route too large for one transaction is caught before any simulation, rebuilt once with fewer accounts through the whole gate, and otherwise refused in plain words; Solana activity is remembered on the device: a finalized payment stays listed after the servers prune it and is never fetched again, the list is ciphertext at rest, checked on the way back in, capped, gone on erase, and never written by a read that a lock or erase overtook |
| check-xswap.mjs | the swap from Bitcoin, Dogecoin or Litecoin, offline, on answers recorded from the swap network on 2026-12-08 and 2026-12-09 and a fake network: the address paid is worked out by the wallet from the network's key, and paid only when both operators name the same key, both list it as active with that address and neither reports either chain stopped (one silent, a key missing or retired, another address, another key, a halt, or an answer that is no list refuses); when each names a good key and not the same, one named block settles it or nothing does; the network's settings pause payouts or flag a key by exactly the names the network uses; the instruction is the wallet's own: 80 bytes at most, a swap in one piece, a limit rounded down and never 0, a token named so that the network can only read it as the pool meant (a deeper look-alike refuses), nothing but printable ASCII; the transaction on all three coins, and a changed output, amount, instruction or sequence shows in what the wallet reads back; the limits: the least amount (never under the network's dust limit as the wallet holds it), what a refund would cost, the quote's cost, the Kailah fee being the 0.5% disclosed (within rounding), the quote's age, the limit written and the least a swap can then pay (against the suite's own model of the network's order and rounding), the fee name's record as both operators give it (its owner, the one address it pays, its payout coin or none, its lease), the miner fee rate and the wallet's own prices (floor, ceiling, warning); progress read by rule, never by position; the record of swaps: ciphertext at rest, gone on lock and erase, every row checked on the way back in, a state that moves only as the store's table allows, finished rows left alone, rows still followed never pruned; the whole path over a fake network: the order of the questions and the review's clock, the record made and stored before anything is sent, a refusal undone, a lost answer kept and sent again as the same bytes within ten minutes, two sends of one swap at once being one, a record another window's write removed put back, nothing in the send log, "could not be found" only when both swap servers and, twice, the coin's own service say so half an hour after the last try, one swap server alone unable to end a swap that way or to undo it, both of those endings left again when the swap turns up, and each swap asked about at its own pace; who may call the network and who imports what; the screens: the module that calls the swap network loads with the swap screen and with nothing the unlocked wallet loads at once, the Swap button shows only with swaps on, in real mode, on a seed account's real card, the screen has no address field and is handed the wallet's own addresses, Retry sends the same prepared swap, and the status watcher, run for real, asks nothing while the page is hidden or in practice mode, keeps its pace when the device's clock is put back, and never asks a hidden network's data service; the words on screen (the fee sentence, the review's notice, every row title and status line, the address a swap paid shown short with no copy button); and the store description's two sentences on the swap |
| check-xswaplog.mjs | the wallet's record of its swaps, offline, on a fake browser storage: a row moves from one state to another only as the store's table allows (all 81 pairs), and what was signed never changes; the status check's three notes, each safe to lose; a write cancelled in the same turn when a send of that swap is under way; "could not be found" put back to "sent" by one call alone, the one that sends; the rows still followed, never pruned; rows this version can't read kept through every write and never recorded over; a list a newer version wrote shown and written by nothing; and two windows on one storage, with what is still lost when two writes cross |
| check-xswaplive.mjs | the same swap against the swap network as it answers today, live and read-only: both servers answer every call a swap makes, with JSON a browser may read; the network's settings still hold the names the wallet reads for a pause of payouts; their lists agree, and the wallet's own working-out gives every Bitcoin, Litecoin and Dogecoin address they list; only an address both servers name is paid, and asked for one named block the two name the same one; the pool list holds every pool the wallet names and each coin's instruction fits; a one-piece quote for each coin a swap can start from adds up and itemizes the 0.5% fee, and the least payout the wallet would state is the quote less 1%; the fee name's record reads from both servers against both heights, and any one of its facts changed puts swaps on hold; an id the network has never seen reads as never seen. Plain GETs to the two servers only (about 41 a run, stopped at 56), with the public test-vector addresses and a stranger's fee name whose record is read in the run, never written down, one quote asked with the wallet's own fee name and held to the wallet's own check of it, and one per coin with a short code, whose instruction from the network must name the coin by the code the wallet writes; nothing is signed, recorded or broadcast. A server down or busy, or a coin the network has halted, is a SKIP |
| check-lookalike.mjs | the send form's lookalike-address check, offline: the real poisoning seen on a Solana wallet is caught; addresses you've paid, your own, new ones and people who paid you don't warn; history an attacker can write (incoming dust, TRON zero-value USDT, EVM custom-token rows) never makes an address trusted; 0x/EVM case, bech32 prefix and case, TRON's T, and the 3-and-3 threshold; case is folded only for real bech32 (bc/tb/ltc) addresses, so a case-flipped twin of a Solana, TRON or legacy Litecoin address warns; one end alone warns when it matches for long enough (four characters on Solana and TRON, five on bech32, six on 0x addresses, five at a legacy start), in the shapes seen dusting a real wallet, on made-up addresses, with one character fewer staying quiet and chance matches among 400 unrelated addresses per network counted |
| check-contacts.mjs | the contact book, offline: its network table is the engines' own; the address rules it restates give each engine's verdict on a few thousand addresses, and no address of one kind passes as another as written, in capitals or in lowercase (a Litecoin address in capitals is often valid base58 of 32 bytes: the Solana engine, its QR reader and the book all refuse it); names hold nothing invisible or blank, while emoji keep the joiners they are built with; one name per address and one address per name within a scope, practice never sharing with real; ciphertext at rest, unreadable while locked or by another wallet, gone on erase, every record checked on the way back in, a write the browser refused known as that, another window's change picked up before this one's; a contact is trusted by the lookalike check and an address that imitates one warns under its name; "who is this" speaks for contacts, own addresses and the send log only; only the save offer (inside the success step) and Settings can add a contact, never a history row; activity names only what the wallet sent, never a custom token's row; the static import graph from main, Shell and App reaches no engine, no transaction builder and not the module that calls the swap network, and the Contacts page sits in a boundary of its own |
| check-scanner.mjs | the scan frontier against a provider that hides or invents usage, snapshot validation and the encrypted caches; a failed worker pool stops taking items; a scan from before a lock or erase writes nothing afterwards (not even into the next wallet's store); snapshots carry their own flag; the dashboard keeps the last complete balance over a partial scan, queues rescans as asked, and a send says when coins couldn't load; confirmations count from a tip no lower than the payment's block and advance on quick polls; a scan for a Ledger account removed meanwhile keeps no address map; a complete Dogecoin scan lets go of the funding transactions no coin needs any more, and an incomplete one, or a segwit chain's, of none; a scan that goes on after an erase writes none into the next wallet's store; the first chunk (main and Shell, the scanner among them) reaches no provider and not that cache; practice Bitcoin's restore on its backup sends no more than the wallet's hourly limit for it, a second scan within that hour sends nothing more, one whose addresses were all read keeps its whole balance and says what is missing, and no full scan is made every ten minutes for a list the limit cut short; a scan nobody waits for any more (its mode left, its network hidden, the wallet locked or erased, its Ledger account removed) sends nothing more in any phase, a refusing service included, but for the requests already out or waiting their turn in a service's queue, and reads as neither a failure nor an answer; Dogecoin's, and a real scan a backup is answering, finish when only the mode was left; a full refresh asked for before leaving is made on coming back, a queued refresh starts from what the scan before it found, and no refresh starts after a lock; a card whose activity came back short says so, after the next unlock too; a background check sees a payment whose first sight is confirmed, to an address already used, a scan that couldn't read an address, a receiving or a change one, says its balance may be low until a check has read them all, and a used address is read past a gap of more than twenty and never offered again, read or not; the copy an unlock starts from is what was stored, field for field, and the card shows what is confirmed and what is pending apart, the last balance staying on screen through a refresh or a failure; a scan that failed says so in the wallet's own words, never in a service's |
| check-failover.mjs | rate limit vs outage in the provider failover: a provider that pushes back (a 429, or the bare network error a browser shows for a CORS-less 429) is paused and retried, a healthy backup covers the pause, timeouts get one retry, a dead provider fails over at once with a 60 s cooldown, BlockCypher's hourly limit is never retried, and a request never waits or retries past its limits; Bitcore's visible 429 is ridden out without spending BlockCypher's budget, the start-up probe keeps the configured order, a chain on a backup reports it (its polls slow to 10 minutes), nothing is remembered after the wallet locked or was erased, and BlockCypher serves up to 500 inputs/outputs per transaction (a bigger one is marked partial) and gives a broadcast 20 s; practice Bitcoin has a backup that answers address lookups (blockstream.info, used only while mempool.space fails, its hourly limit never retried), background polls back off from 1 to 10 minutes after a failed scan, and a test network's failed check is a calm note, not an alert; mainnet Bitcoin's blockstream.info is a backup too, asked only while all three mempool instances fail; a background poll leaves an EVM, Solana or TRON refresh under way alone, for up to three minutes; a source of raw transactions alone (SoChain, Dogecoin) is asked for nothing else, only behind the providers that failed the request or are cooling down, never raced, remembered or sent a broadcast, its 429 final, and its answers never read as running on a backup; practice Bitcoin's backup is sent at most 400 requests in any hour from one page load (a reload or another window starts its own count), a history's further pages and concurrent requests included, then passed over as final with nothing sent to it, in words that say whose limit it is, and a service that failed within the last minute isn't asked again for every lookup; a broadcast and the double-pay guard's question count and are never refused; real Bitcoin's entry for the same service has no such limit; the hour rolls, a clock set back past a request frees it early, one set back by less holds it that much longer, and two clients over one provider spend one allowance; every read asks its caller before each request it sends, so a scan nobody waits for stops between two tries, two pages or two funding transactions, on every kind of service, the second source of Dogecoin's funding transactions included; with the device's clock put back while the wallet is open, no pause lasts longer than eight seconds more nor a cooldown longer than another minute, no request waits longer than its turn, and an answer dated ahead by more than half a minute doesn't make a dead service look alive, while a clock put right by a second or two changes nothing; one success never ends a pause for the lookups still waiting; where nothing answered and a service with a budget of its own was refused, the message says it can take up to an hour, whatever the one asked after it answered, but not for a deadline passed or a device offline, and a web page a service answered with is never shown; where not one service answered, the message says to check the internet connection first, and one that answered with an error is an answer, though its words say "timeout"; background checks of an account whose scan failed never wait longer because the clock was put back; every read and broadcast has a deadline; the app's own pauses, to the millisecond on a clock that only its waits move, and its limits |
| check-pending.mjs | the double-pay guard, offline: every broadcast is recorded before it goes out; a send is refused while an earlier attempt may still land (EVM per nonce, Solana until its blockhash expires by block height, TRON until its expiration by this device's clock, UTXO for 30 minutes); a refusal drops the record, a lost answer keeps it, and an attempt whose broadcast failed but later landed is reported before any new send; an answer to a broadcast is a yes only when it names that transaction or, but for TRON, says the network already has it (TRON's node may name none), on all four engines, and a refusal only when it is one the node gives, so a maintenance page, an answer in nobody's form or another transaction's id reads as "may still go through" and keeps the record, and the question whether the network has a transaction is answered only by one that names it (an EVM server's answer with neither a result nor an error is none, and the next is asked); TRON's "I already know it" is no yes until the chain shows the payment, and "failed there, so nothing was paid" is said only of one whose receipt names its block and doesn't say it ended well there, or whose window was over before the question, never of one that can still land or that landed while the wallet was asking, and everything the next send's check or "Send again" says is held against what became of a thousand made-up payments, the service refusing now and then and answers getting lost (one the network still shows waiting, its trial run good, counts as gone through, though it can yet fail in its block); while the wallet can't find out what became of an earlier TRON try (its service refuses the lookup for too many requests, or the answer is lost) the next send waits, whether or not that try's window is over; a broadcast refused that way goes out once and keeps its record, and one still waiting its turn when the wallet is locked or erased goes out once all the same, while a lookup waiting then is never asked; a stake action asks about an earlier try before the node builds anything; a TRON account is read only from an answer that names it, or from the empty object the node gives for one never used, never as an empty one from any other; a token's contract is blamed for its own refusal alone, whatever its reason mentions, never for a lost connection or a server's own trouble; another window's records count; a Speed up waits for a payment the network doesn't show yet; a send still waiting can be replaced at its nonce (outbidding every attempt by 10 %); a Solana attempt stops holding once the chain passes its blockhash, at any age, and is called expired only then; SOL below the rent minimum to a new address is refused; USDC to a wallet whose USDC-account address holds only SOL someone sent there opens the account, paying only what its deposit lacks, and anything else at that address is refused in plain words; a UTXO attempt holds back only the account that sent it (seed or Ledger); a Solana attempt that landed but failed is reported as failed; a stake deactivated in its activation epoch is withdrawable, and Withdraw re-reads the account; with Solana's two mainnet servers, a read fails over to the second, a hold ends on the lower of their block heights, "landed" or "never seen" counts only when both agree, and a refusal after the first went quiet keeps the record; a server that gave no answer rests for a minute, never longer because the device's clock was put back, and is asked last, and the guard still asks it; an attempt recorded while the clock ran fast is dated now, TRON's hold with it, which also lasts until the transaction's own expiration, however far back the clock was put meanwhile; once a Solana attempt can no longer land, one server still showing it means it went through (the other may have pruned it), and "never seen" needs every server's answer; a swap's transaction is recorded and held like any send, and the swap network's address it pays never enters the wallet's record of addresses paid, whatever becomes of the broadcast |
| check-amounts.mjs | fees and balances, offline: every EVM native send is estimated (Arbitrum's plain transfer needs more than 21 000 gas), Base's L1 data fee is reserved in the fee shown and in MAX, sends to 0x0 are refused; TRON's USDT balance is read from the token contract, USDT fees use the chain's own energy price minus the account's spare energy, the fee cap is sized from the estimate, and TRX fees for new and existing recipients; typed amounts: a decimal comma works on every form, a number that reads as a thousands grouping on this device ("1,234" in the US) is refused, and every amount the wallet fills in reads back exactly in every locale; TRON: the zero address and the USDT contract are refused, other contracts flagged, zero-value TRC-20 rows dropped, a rate-limited history half keeps its rows, a 429 reads plainly, and the wallet stays within what TronGrid allows in a second (300 credits; run against a made-up service that counts as it does, the card, the stake screen and both sends are never refused, from any point of a second and over connections slow to open): three node calls at most or one list, a request counting until a second after its answer; a lookup refused all the same is asked once more after the pause the service names, those that have waited one out give up together at the next, a broadcast goes ahead of every waiting lookup and a refused one is never sent again on its own, and a USDT send whose test run is refused that way shows no review; in a tab hidden for minutes, whose timers a browser runs up to a minute late, the card is still read in seconds; no wait grows or vanishes when the device's clock is put back or forward; EVM errors in plain words, reverted sends marked failed, tiny fees to two significant digits, a hung RPC passed over, a balance no server gave said on the card in the wallet's own words however they failed, on Solana and TRON too, 7702 accounts treated as wallets, Arbitrum's gas room; TRON failed USDT sends listed, MAX for TRX and USDT, reviews rebuilt before they expire; an RPC's fee per gas is held to 1,000 gwei (100 priority), and UTXO fee rates from any service to 1–1,000 sat/vB; an explorer that never answers gives up at 20 seconds as a failed lookup, and a history missing one of its two lists keeps its rows and counts as failed, as does one answered with no list at all; a server that stops in the middle of its answer is given up and passed over in every browser's own way of saying so; when SOL someone sent to the wallet's stake addresses leaves none free for a new stake, the refusal says so and never tells you to withdraw a stake while nothing is staked, and a stake-address answer the wallet can't read, or a short one, is a failed read, for the list of stakes too; USDC on Solana is asked for at the same stage ("confirmed") as the SOL beside it; the Solana stake screen and card say they list only the stakes made in Kailah, never "Nothing staked" of another wallet's; an Unstake's review names the stake account and its balance, so two stakes with one validator read apart; every coin a card draws a 7-day sparkline for has a price-history source (Solana's and BNB's had none), and USDC's has no Coinbase fallback, which Coinbase Exchange can't serve (it has no USDC-USD product); the TRON stake screen counts voting power as the chain does (Stake 1.0 and delegated TRX included) and lists that stake as managed in the wallet that made it, and says so when voting rewards couldn't be read, with a way to check again, never "0 TRX"; and what the TRON node builds is signed only as asked: a TRX or USDT send and the five stake actions are refused with any other recipient, amount, owner, contract, resource, vote, kind, fee limit or id, or anything riding along, and the live suites count such a refusal as a failure, never as a service that is down |
| check-vault.mjs | the vault: Argon2id round trip, the v1 → v2 upgrade, wrong passwords, tampered parameters, a record that can't be read reported as damaged (not "Wrong password"), every BIP39 phrase length (12-24 words), a failed biometric setup giving its passkey back, an erase winning over an unlock in flight, keys zeroed whenever the wallet unmounts, and the password policy; Erase, run as Shell.tsx runs it, leaves none of the storage keys the code names; the idle auto-lock and the recovery phrase's 60 seconds on screen end on time with the device's clock put back |
| check-sw.mjs | the service worker, offline, in a sandbox: install caches exactly the offline screen and its two files; offline, a navigation gets that screen and its stylesheet and icon come from the cache; the app's scripts and styles, API calls and other origins pass straight to the network, and nothing is written to the cache after install; the offline screen's files are pinned to their cache name, so a change needs a new one once the name has shipped, and its words put the coins on their blockchains, never on the device; a payment alert's badge is the mark in white on transparency, which Android draws from its alpha (the app icon came out a white square) |
| check-providers.mjs | live API shapes + failover (spends BlockCypher budget — run sparingly; `bitcore` runs only Bitcore's section and `sochain` only SoChain's, with no BlockCypher requests) |
| check-health.mjs | `npm run check:health`, live, by hand and before every release: gives every service the wallet relies on the calls the wallet really makes, and a browser's permission check for both sites and the extension. It fails if a service answers but can't do its job, or a job has nothing answering (Dogecoin's raw-transaction source, SoChain, a backup alone, is a note while BlockCypher, which serves the same transactions, answers); a service that is busy, silent or turned this machine away is a note. `-- ethereum` narrows it to one network or host. It also measures how much history each Solana server keeps: one keeping less than a day is a note, none keeping a day fails. The swap network's two servers are the one job that needs every server, since the wallet refuses every swap unless both answer and agree: either one giving no usable answer fails that job, and so does one whose settings list holds none of the names the wallet reads, or that answers a block named by number with another block's list, while one that is busy, a coin or pair the network itself has halted, payouts it has paused, or the two listing different active addresses for a while, is a note. The fee name is set, so each server is asked for its record too: the job fails when the wallet's own rule refuses what the two answered, and a registration that ends within 60 days is a note |
| check-headers.mjs | the delivery headers, offline: both copies of the seven security headers agree; the CSP's connect-src lists exactly the hosts the code fetches from (read from the modules' own configs), nothing stale, and no other module calls fetch; every request to a data service, through fetch or viem's transport, asks the browser to keep no copy of the answer, and the price requests left to its cache carry only a coin; PRIVACY.md names each host; the mirror's nginx rewrite, run on a sample site file, puts every header in every location, gives HTML "Cache-Control: no-cache" while keeping a location's own, changes nothing on a second run and stops on input it can't handle; verify:live fails a page a browser may reuse; Ethereum's second server is a working one and the dead one stays out; the swap network's two servers are two operators', written in one place (xswapcfg.ts), with a relay of the first kept out; how the service health check reads answers, including real ones from a dead server and a rate-limited one, and the swap servers'; the page says it is opening, with a reload link, when the app's script doesn't load (in both builds' pages when they are built); SoChain's health probe passes only when the transaction rebuilt from its answer hashes to the one asked for, it is asked nothing the wallet doesn't ask, its tip is held to the Dogecoin data services', and as a job of its own it can't hide an outage of the services that list coins, while its own outage is a note only while BlockCypher, which serves the same transactions, answers |
| check-bitcore.mjs | the Bitcore provider, offline, on answers recorded 2026-10-27: the provider lists and that every provider host is in both CSP copies and PRIVACY.md; transactions parse (outputs by index, BIP125 only on Litecoin, malformed answers refused); balances from unspent coins (a pending send isn't counted twice); Dogecoin's funding txs verified against their txid and fetched once per device (kept encrypted across reloads and bounded, hashed again when read back, written only by the scan that asked under its own unlock, even when the bytes came through Bitcore; a write never pushes anything out, so one new coin costs one fetch; a complete scan lets go of a spent coin's, never another window's new one or another chain's; kept by two windows alike, a refused write included); a rejected broadcast is final; Dogecoin rides out BlockCypher's limit on Bitcore and Litecoin reaches Bitcore before BlockCypher; requests 330 ms apart (bitcore-node allows 200 a minute), a clock put back never making one wait longer; one transaction Bitcore can't describe is left out of the history, not the address's whole history; SoChain serves Dogecoin's funding transactions when BlockCypher can't (answers recorded 2026-12-17): the bytes rebuilt from its answer, kept only if they hash to the txid, every lie refused (an amount, a payee, a signature, input order, a missing input), asked only behind BlockCypher and once per cooldown, never for anything else |
| check-sitedemo.mjs | the marketing site's live demo (site/rob/), offline: its copies of the Solana and 0x address rules, the lookalike check, the TRON send check and the Dogecoin coin-ID check (site/rob-checks.js) give the wallet's own verdict, word for word, on 86,200 seeded cases (`SITEDEMO_SEED` replays a run), the same numbers the page lists; the wallet code the copies follow by hand still reads as they assume; every staged attack, poisoning button and Dogecoin mode ends as the page says, judged by the wallet's modules; the words and numbers the page quotes are the wallet's; its send form tests the address first, as the wallet's forms do, with their hints for what isn't one; the home page's checks console can be paused; the page keeps the site's CSP, loads only its own files and uses no HTML sink, network or storage API |

## Deployment

```bash
npm run build
npx netlify-cli deploy --prod --dir=dist --site <site-id>
```

The nginx mirror is updated with `deploy/vps-redeploy.sh`, which also
regenerates the mirror's security headers and gzip settings from
`public/_headers`, and tells browsers to re-check every page
(`deploy/nginx-site.awk`), so a page kept from before a redeploy never asks
for chunks that are gone.

Security headers live in `public/_headers` **and** `.netlify/netlify.toml` —
keep both in sync, and update the CSP `connect-src` whenever a provider host is
added in `networks.ts` or `prices.ts`, or a swap server in `xswapcfg.ts`.

## Browser extension

The web app's one structural gap is its hosting: whoever controls the Netlify
account, DNS or the mirror can ship new code to every visitor, and other
browser extensions can read the page. The extension build closes that gap by
packaging the same source:

- **Store-signed code.** All code is in the package, so the store's signature
  decides what runs. The store takes a new version only when it is signed
  with the developer's own upload key (Verified CRX Uploads), so someone who
  took over the store account couldn't simply publish an update.
- **Isolated pages.** Other extensions cannot inject into its pages.
- **Durable storage.** Its storage survives "Clear browsing data", and
  `unlimitedStorage` exempts it from eviction.

```bash
npm run build:extension   # → dist-extension/
# chrome://extensions → Developer mode → Load unpacked → pick dist-extension/
```

The wallet opens as a full tab from the toolbar button, not a popup. The page
CSP is the web CSP, read from `public/_headers` at build time, with Trusted
Types kept. The manifest asks only for `notifications` and `unlimitedStorage`,
with no host permissions. The build fails if the package breaks any of these
rules. The web build is unaffected: its output is byte-identical with or
without the extension code.

[docs/extension.md](docs/extension.md) covers what differs from the web app
and why, the verification record, the store-listing checklist, and Firefox
notes.

## Restoring elsewhere

The seed is standard. Paths: BTC `m/84'/0'/0'`, LTC `m/84'/2'/0'` (both native
segwit), DOGE `m/44'/3'/0'`, testnet `m/84'/1'/0'`. Any BIP39/BIP84-capable
wallet (Electrum, Sparrow, Cake Wallet, …) can restore it.
