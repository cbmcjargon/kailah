# Privacy policy

Effective 2026-12-22. Applies to Kailah Wallet: the web app at
https://kailah-wallet.netlify.app and https://wallet.photoprompting.org, and
the Kailah Wallet Chrome extension.

**In short:** the developer collects no data. There are no accounts, analytics,
cookies, ads or trackers, and no server of ours sees your wallet. Your recovery
phrase, keys and password never leave your device. To show balances and send
coins, the wallet talks directly from your browser to public blockchain
services, and those services see your public addresses and the transactions
you choose to send.

## What stays on your device

Stored in your browser's local storage for this site or extension:

- **The vault:** your recovery phrase, encrypted with AES-256-GCM under a key
  derived from your password with Argon2id. It is never stored or sent
  unencrypted.
- **Encrypted caches:** addresses, balances, history, in-flight sends, the
  networks you chose to show, and the public keys of any Ledger accounts.
  They are encrypted with a key derived from your recovery phrase. On Solana
  this includes the activity the wallet has already shown you (up to 100
  entries per account), because the network's public servers drop payments
  from their lists after a few days. On Dogecoin it includes the public
  transactions your coins came from (up to 200 of them and 100 KB in all,
  none over 10 KB), which the wallet needs to sign a payment, so each is
  downloaded once rather than every time the wallet is opened.
- **A record of the addresses you have sent to,** per network, also
  encrypted. The lookalike-address warning compares new destinations with
  it; it never leaves your device.
- **Your contacts:** the names you give to addresses, with the network each
  was saved on, also encrypted. Send forms and the lookalike-address warning
  read them. They never leave your device, and they don't follow your
  recovery phrase to another one.
- **A record of your swaps from Bitcoin, Dogecoin or Litecoin:** for each
  one the time, the coins and amounts, the addresses involved, its
  transaction ids and how far it has got, also encrypted. The wallet shows a
  swap's progress from it. The record stays on this device and doesn't
  follow your recovery phrase to another one; to check a swap's progress
  the wallet sends its transaction id and nothing else (see "Swaps" below).
- **A few non-sensitive settings, unencrypted:** practice or real mode,
  whether you have confirmed the switch to real mode, whether payment
  alerts are on, whether you dismissed the reminder to keep your recovery
  phrase somewhere safe, the latest block heights, and which data provider
  answered last.

Erasing the wallet removes all of it, with one exception on the website: an
erase made in a tab still running version 2.8.2 or earlier, open since
before an update, leaves behind, still encrypted, the record of your swaps
and the copies of the transactions your Dogecoin coins came from. Reload
such a tab before erasing. Uninstalling the extension deletes its storage
too.

The wallet asks your browser not to keep the answers it gets about your
addresses (balances, history, swap routes) in its own cache, which erasing
the wallet can't reach. Version 2.8.2 and earlier didn't ask: a copy they
left there stays until the browser drops it or you clear its cached files.

## What leaves your device, and to whom

The browser enforces the list of services the wallet may fetch from (its
Content Security Policy). That bounds what the wallet's own code can reach;
it is not a guarantee against code that should not be in the wallet at all,
which is why the builds are reproducible and the dependencies pinned (see
"Verify what you run" in the README).

- **Blockchain data services and network nodes.** They receive the public
  addresses the wallet looks up, the signed transactions you choose to send,
  and what every website request carries: your IP address and browser type.
  They never receive your recovery phrase, private keys or password.
  - **Bitcoin, Litecoin, Dogecoin:** mempool.space, mempool.emzy.de,
    mempool.bitaroo.net, blockstream.info, litecoinspace.org,
    api.blockcypher.com, api.bitcore.io (BitPay, for Dogecoin and Litecoin),
    sochain.com (Block.io, for Dogecoin: it receives the ids of the
    transactions your coins came from, and only when BlockCypher can't
    provide those transactions).
  - **Base, Ethereum, Arbitrum, BNB Chain:** mainnet.base.org,
    sepolia.base.org, base-rpc.publicnode.com, ethereum-rpc.publicnode.com,
    arbitrum-one-rpc.publicnode.com, bsc-rpc.publicnode.com,
    eth.api.pocket.network (Pocket Network, Ethereum's second server),
    arb1.arbitrum.io, bsc-dataseed.bnbchain.org, base.blockscout.com,
    base-sepolia.blockscout.com, eth.blockscout.com, arbitrum.blockscout.com.
  - **Solana:** solana-rpc.publicnode.com, solana.api.pocket.network
    (Pocket Network, a second server for when the first is unreachable,
    and asked alongside it before a held send is released),
    api.devnet.solana.com.
  - **TRON:** api.trongrid.io, nile.trongrid.io.
- **Prices:** api.coinbase.com, api.exchange.coinbase.com, api.coingecko.com.
  These receive price requests only, with no addresses.
- **Swaps:**
  - **Between SOL and USDC:** api.jup.ag (Jupiter) receives the amounts and
    your Solana address, to build the swap you asked for. Each swap includes
    a 0.5% fee, paid in USDC to the developer's fee account and shown before
    you confirm. That transfer is part of the public transaction, like the
    swap itself.
  - **From Bitcoin, Dogecoin or Litecoin to another coin:** these swaps go
    through THORChain, a separate swap network that the developer does not
    run. The wallet asks two of its public servers, gateway.liquify.com
    (Liquify) and lcd-thorchain.keplr.app (Keplr). They receive the coins
    and the amount you ask about; when you review a swap, your own receiving
    address for the other coin; and afterwards the swap's transaction id,
    while the wallet checks its progress. The wallet's other questions to
    them (the network's public lists, its settings and block height, and
    the record of the name the fee is collected under) carry nothing about
    you. The swap itself is an ordinary public transaction, sent through
    the services listed above. It carries its instruction in the open: the
    coin you asked for, your receiving address, the limit that sets the
    least you will accept, and the fee. Anyone can therefore see which
    address the swap pays. Each swap includes a 0.5% fee, collected by the
    swap network for the developer and shown before you confirm.
- **Sites you choose to open.** Buy and exchange pages, block explorers, the
  swap network's tracker and test-coin faucets are third-party sites with
  their own privacy policies.
  - For a swap from Bitcoin, Dogecoin or Litecoin whose progress the wallet
    can't tell you more about, it links the swap network's public tracker
    (thorchain.net). That site receives the swap's transaction id when you
    open the link; the wallet itself never contacts it.
  - The Banxa and Guardarian buy links include your receive address, so it
    is filled in for you; that site receives it when you open the link.
  - The Strike, Kraken and Gemini links are referral links, and the
    developer may receive a referral reward. The wallet tags each one
    "Invite link".
- **Hosting (web app only):**
  - **kailah-wallet.netlify.app** is served by Netlify, which processes
    standard request logs under its own privacy policy.
  - **wallet.photoprompting.org** keeps standard web-server access logs (IP
    address, time, requested file, browser) for 14 days. They are used only
    to operate the site.
  - **The Chrome extension** loads no code from these sites. Chrome Web Store
    installs and updates are handled by Google under its policy.

Each service can see your IP address and the addresses you look up, and so
could link those addresses to each other. If that matters to you, use a VPN.
On Bitcoin, Litecoin and Dogecoin the wallet uses a fresh receive address for
each payment. A swap from one of these coins is the exception: what is left
over returns to the address its first coin was spent from, which is also where
the swap network would send a refund.

## Device features, used only when you ask

- **Camera:** for scanning QR codes. Frames are decoded on your device and
  never sent anywhere.
- **Notifications:** generic "payment received" alerts with no amounts. They
  are created on your device while the wallet is open.
- **Face ID / fingerprint unlock:** uses a passkey (WebAuthn). Your device or
  password manager stores the passkey under its own policy. The passkey only
  unlocks a second encrypted copy of your vault, which is kept on your device.
- **Ledger:** connects over USB in your browser. The wallet sends the
  Ledger the payment to sign; only public keys, addresses, signatures and
  the open app's name and version come back, and the Ledger's keys never
  leave it.

## What we never do

We don't sell or share data, use it for advertising, or use it to judge
creditworthiness or lending. We have no wallet data to begin with. Your
information is used only to provide the wallet's features on your device.

## Children

Kailah Wallet is not directed at children under 13.

## Changes

Changes to this policy are published in the wallet's public source
repository, https://github.com/cbmcjargon/kailah, with a new effective date.

## Contact

Open an issue at https://github.com/cbmcjargon/kailah/issues. To report a
privacy problem privately, use the private reporting described in
SECURITY.md.
