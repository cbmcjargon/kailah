# Cross-chain swap — design (Bitcoin, Dogecoin and Litecoin, through THORChain)

Status: **released in 2.9.0**. The swap
network collects Kailah's fee under a registered name. That name, `klh`, is
registered, and `XSWAP_NAME` in `src/lib/xswapcfg.ts` holds it, beside the
two facts of the name's record that the wallet holds every swap to
(`XSWAP_NAME_OWNER`, `XSWAP_NAME_PAYS`; §6), copied from both servers'
answers. So `xswapOn()` is true, and the wallet shows a Swap button on a
seed account's Bitcoin, Dogecoin and Litecoin cards in real mode. With any
of the three empty (a build of this source with them cleared), `xswapOn()`
is false, no card shows a Swap button, and `prepareXSwap` refuses with
"Swaps to other coins aren't switched on in this version of the wallet."
It was built and tested against answers recorded from the network on
2026-12-08 and 2026-12-09 and against read-only requests to its live
servers, and **its first real swaps were made on 2026-12-17 and
2026-12-18**, before the release: §12 says what they showed and what is
still untried. Every section names the module that realizes it.

## 1. What it is, and what it is not

A swap turns Bitcoin, Dogecoin or Litecoin into another coin the wallet
holds, paid to the wallet's own address on the other chain. It goes through
THORChain, a separate network that Kailah does not run (below, as on the
wallet's screens, "the swap network").

For the wallet, a swap is **one ordinary transaction** on the coin's own
chain. It pays the swap network's address of the hour (the network calls it a
vault) and carries an instruction (a memo) in an `OP_RETURN` output. The
network then pays the other coin to the address the instruction names, or
returns the coins to the address of the first coin spent. The instruction
asks for the swap in one piece, so it is all or nothing: it pays at least the
figure the review shows, or the network returns the coins, less its fee. The
wallet signs that one transaction and nothing else: no contract call, no
token approval, no account with the network. So everything that can go wrong
on the wallet's side is in what it writes into that transaction, and §4 lists
what it checks before it does.

The rest is not the wallet's to control. Once the transaction is sent, the
coins are with the swap network until it pays or returns them. The wallet
reads the network's status and shows it (§7). It cannot hurry, cancel or
complete a swap, and a network that stops holds the coins until it starts
again.

Scope of this version:

- **From:** Bitcoin, Dogecoin or Litecoin, from a seed account, in real mode
  (`XSWAP_FROM`).
- **To:** the wallet's own address, never a typed one, for the coins in
  `XSWAP_ASSETS`:

  | Coin | Wallet network | The swap network's pool |
  | --- | --- | --- |
  | Bitcoin | `btc` | `BTC.BTC` |
  | Litecoin | `ltc` | `LTC.LTC` |
  | Dogecoin | `doge` | `DOGE.DOGE` |
  | ETH on Ethereum | `ethereum` | `ETH.ETH` |
  | USDC on Ethereum | `ethereum` | `ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48` |
  | ETH on Base | `base` | `BASE.ETH` |
  | USDC on Base | `base` | `BASE.USDC-0X833589FCD6EDB6E08F4C7C32D4F71B54BDA02913` |
  | BNB on BNB Chain | `bnb` | `BSC.BNB` |
  | SOL on Solana | `sol` | `SOL.SOL` |
  | TRX on TRON | `tron` | `TRON.TRX` |
  | USDT on TRON | `tron` | `TRON.USDT-TR7NHQJEKQXGTCI8Q8ZY4PL8OTSZGJLJ6T` |

  The three tokens are the contracts the wallet's own cards hold. Being
  listed is not being offered: a coin is offered only while the wallet shows
  its network and holds its address, the network reports its pool available
  and trading, neither chain is halted or its trading paused, payouts are
  paused on neither chain, and its instruction fits (`xswapMarket`). Not
  listed, by the network's pool list of 2026-12-08:
  Arbitrum, which the swap network doesn't serve; USDC on Solana, which has
  no pool; and USDC on BNB Chain, which has one and is left for a later
  version.
- **Not built** (§13 has the path for each): a swap that starts from an
  Ethereum-style, Solana or TRON coin; Ledger accounts; practice mode.

## 2. The network's servers (measured 2026-12-08)

The wallet asks two public servers of the swap network, run by two operators
(`XSWAP_SERVERS` in `xswapcfg.ts`, the one place a host is written):

| Asked | Operator | Host |
| --- | --- | --- |
| first | Liquify | `gateway.liquify.com` |
| second | Keplr | `lcd-thorchain.keplr.app` |

They are different machines with different node ids and software versions,
and both allow any web origin on every call the wallet makes
(`npm run check:health` asks each of those calls from the website, the
mirror and the extension; §12). A third public host, the cosmos.directory
relay, is left out on purpose: its answers carry the marks of the first
operator's gateway, so its agreement would prove nothing.

Every request is a plain `GET` with no header of the wallet's own, so the
browser sends no permission request first. None is answered from the
browser's cache (the vault of an hour ago is the wrong vault), and each has a
15-second deadline on the request and on reading its body (`getOne` in
`src/lib/xswap.ts`), kept by a timer of the wallet's own in a browser that
has no `AbortSignal.timeout`.

| Call | What it answers | Used by | Servers |
| --- | --- | --- | --- |
| `/thorchain/inbound_addresses` | per chain: the vault a deposit should pay now, whether the chain is halted or its trading paused, the network's fee rate, what it keeps of a payout, its dust limit | the form, prepare | prepare: **both**; the form: one |
| `/thorchain/inbound_addresses?height=N` | the same list as of one block | prepare, and only when the two servers each name a good vault and not the same one (§4.1) | **both**, up to three tries each |
| `/thorchain/vaults/asgard` | every vault: its key, its status, its address on each chain | prepare | **both** |
| `/thorchain/pools` | every pool: status, whether trading is halted, depth | the form, prepare | one |
| `/thorchain/mimir` | the network's settings, a number under each name: a pause of payouts, a flag against a vault | the form, prepare | prepare: **both** asked, one answer enough; the form: one |
| `/thorchain/quote/swap` | a quote for a swap in one piece: expected payout, itemized fees, least amount, expiry | the form (no address), prepare (with the wallet's own address) | one |
| `/thorchain/thorname/{name}` | the fee name's record | prepare | **both** |
| `/thorchain/lastblock/BTC` | the network's current block height | prepare | **both** |
| `/thorchain/tx/status/{id}` | how far a swap has got | the progress check | one; both wherever an answer could end a row or reopen one, and for a swap an hour old that the first shows still under way or never seen (§7) |

"Both" means both servers are asked every time. For the vault check (§4.1)
and for the fee name's record and the height (§4.5), one missing answer
refuses the swap. For the settings one answer is enough to go on, and one
server's pause is enough to refuse.

"One" means the first server, and the second only when the first gave no
usable answer: none at all, a server error (5xx), "too many requests" (429),
a reply that isn't JSON, or a refusal (4xx) that isn't the network's own. The
network's own refusal is JSON with a numeric `code` and a `message`. It is
the first server's answer and stands: the second is not asked to contradict
it. A 4xx in any other dress comes from something in front of the network (a
gateway, a proxy), and a server that says its own copy of the chain is behind
has said nothing about the question, so both count as no answer. A status
read goes on to the second server past a refusal too, since the two can
differ on a transaction id.

Both hosts are in the CSP's `connect-src` (`public/_headers` and
`.netlify/netlify.toml`) and in [PRIVACY.md](../PRIVACY.md). check-headers
counts them from `XSWAP_SERVERS`, and proves that `xswap.ts` names no host
itself and that `xswapcfg.ts` holds these two addresses and no other (B3c,
B3d, B6).

## 3. The transaction (`buildSwapTx` in `src/lib/txbuild.ts`)

`xswap.ts` decides the vault, the amount and the instruction; `buildSwapTx`
builds, signs and checks the one transaction that carries them, and returns
signed bytes as `buildTxV2` does. Its shape is the swap network's, read from
its observer's source and its documentation on 2026-12-08:

| Output | What | Rule |
| --- | --- | --- |
| 0 | the vault, the exact amount | only the first output that pays a vault is credited |
| 1 | change, when there is any above dust | to **input 0's address**; smaller change is folded into the fee and there is no such output |
| last | one `OP_RETURN` of value 0 whose single push is the instruction | printable ASCII (0x20 to 0x7E), 1 to 80 bytes; with any other byte the network reads the instruction as empty, and an empty one is not simply returned: since the network's memo-less swaps it is matched against references registered with the network by the amount's last five digits, so it could run someone else's instruction (strangers' deposits, 2026-12-16) |

- **Input 0's address is the refund address.** The network knows the sender
  only as the address of the coin input 0 spends, and returns the coins there
  when a swap can't finish. Change goes back to the same address: the
  network's documentation requires that, although its code today would let
  change go elsewhere. This is the one exception to "change goes to the next
  unused change address" (§11). Input 0 is the largest confirmed coin
  (largest-first selection).
- **The builder proves who owns that address.** The key that signs each input
  must own the coin's address, and on Dogecoin the verified funding
  transaction must pay that address the value the scan reported, in the one
  script the wallet itself would write for it: the network reads the sender
  from those bytes.
- **Every coin once** (`swapCoins`). A data service can name one coin twice
  (BlockCypher's answer is two lists joined), and selection would then count
  its value twice and sign a transaction that spends it twice, which every
  node refuses. A coin listed twice is one coin, and unconfirmed if any copy
  says so; copies that differ in value, address or funding bytes are refused:
  "The list of your coins names one coin twice with different details.
  Refresh and try again."
- **Confirmed coins only.** A swap funded by an unconfirmed payment dies with
  it if that payment is replaced, and the network follows a swap by one
  transaction id.
- **No replace-by-fee signal.** Every sequence is final (`0xffffffff`), so
  history never offers Speed up for it. The network acts on a deposit only
  once it is in a block, so the signal would buy nothing.
- **Locktime 0 and few outputs.** A deposit whose locktime is above the block
  height is never seen and never refunded, and one with more than ten outputs
  of value is ignored the same way.
- **The vault's kind of address.** P2WPKH on Bitcoin and Litecoin, P2PKH on
  Dogecoin: the kinds the network derives from its keys. Coins sent to any
  other kind would not be a deposit.
- **Mainnet only.** The builder refuses a test network.
- **A ceiling on the miner fee** (`maxFee`): 5% of the amount. Above it the
  swap is refused in plain words, with both figures and advice that fits the
  cause. When the same swap from one coin would fit under the ceiling, it is
  the number of small coins that costs too much, and the message says to
  combine them first (send the whole balance to one of the wallet's own
  addresses, a send that pays a network fee of its own) and then swap.
  Otherwise it says to swap a larger amount. "Or try again when fees are
  lower" is added only where the rate moves, so never on Dogecoin.
- **Dogecoin relays it as it stands:** one `OP_RETURN` per transaction, its
  script at most 83 bytes (80 of instruction), and a zero-value `OP_RETURN`
  is not dust there (Dogecoin Core's policy, read 2026-12-08).

Before it returns, the builder decodes its own signed bytes and holds every
input and output to what it meant (`assertSwapTx`): a transaction that pays
another address, carries other words or has an output too many is never
handed back. That decoder (`decodeSwapTx`) names the vault's and the change's
address only when the script is, byte for byte, the one the wallet writes for
that address (`canonicalAddress`). The library's forgiving decoder also reads
a hash pushed the long way as the ordinary address, and on Bitcoin and
Litecoin such bytes are no witness program at all: the coins would sit in a
script that needs no key. The decoders an ordinary send and Speed up use stay
as they were. The coin selection that every send shares learned to price one
more output for this; an ordinary send passes none and comes out byte for
byte as before (check-txv2 Case CB pins three sends' ids and hashes).

**The miner fee rate** (`swapFeeRate`). Bitcoin and Litecoin pay the higher
of the wallet's own fastest estimate and the swap network's figure, but never
more than three times the wallet's own and never above 1,000 per byte: a
deposit that waits can meet a vault that has moved on, so the network's
figure may raise the rate, and it may not run away with it. The network's
figure is the smallest it was given: of the two servers' rows in the vault
check and of the quote, so no single answer can raise the rate alone.
Dogecoin pays the wallet's own fixed rate. The network's figure there is
hundreds of times the relay minimum, it acts on deposits only once they are
in a block, and Dogecoin's blocks have room.

**The instruction** (`buildMemo`) is

```
=:ASSET:DESTINATION:LIMIT/1/1:NAME:50
```

written by the wallet from its own values, never copied from a quote.

- `ASSET`: the network's short code for a chain's own coin (`b` Bitcoin, `l`
  Litecoin, `d` Dogecoin, `e` ETH on Ethereum, `f` ETH on Base, `s` BNB, `o`
  SOL, `tr` TRX). A token is `CHAIN.TICKER-ENDING`, where `ENDING` is the end
  of its contract as the pool list writes it: six characters at least, and as
  many more as the 80 bytes leave.
- `DESTINATION`: the wallet's own address on the other chain.
- `LIMIT`: the limit the network holds the swap to, in 1e8 units of the
  target coin whatever the coin (USDT with its six decimals included). It is
  not what arrives: the network tests it before Kailah's fee comes off, and
  §4.3 says how the wallet works it out and what the least payout under it
  is. The plain number when it fits; otherwise mantissa, `e`, exponent, cut
  **down** to as many leading digits as fit and never fewer than five. Never
  0. The least payout the review shows is worked out from the limit exactly
  as written.
- `/1/1`: in one piece. The swap runs whole, so it ends one way or the
  other: paid at least the least payout, or returned. Left to the network
  (`/1/0`) a swap can be split over several blocks and end partly paid and
  partly returned, and under this wallet's cap the network would have split
  swaps to four coins (by the pools recorded on 2026-12-08: ETH on Base from
  about $35, SOL from about $80, USDC on Base from about $158, TRX from about
  $409). One piece costs a little in price on those: where the network would
  have split a Bitcoin to SOL swap in four, the one-piece quote's price cost
  was 57 basis points against 21. The quote is asked the same way
  (`streaming_interval=1&streaming_quantity=1`), so the amount quoted is the
  amount one piece makes.
- `NAME:50`: the name Kailah's fee is collected under, and its rate in basis
  points (§6).

An instruction that can't fit in 80 bytes is not written, and that coin is
not offered. The fee name's length counts against the 80 bytes. With a
42-character 0x address, USDC on Base fits only under a name of three
characters or fewer and USDC on Ethereum under four or fewer; USDT on TRON
fits up to eleven, and every coin that has a short code fits up to sixteen or
more (computed from `buildMemo` with the public test addresses). At the
longest name a token still fits under, its limit is written with five leading
digits, which can put the limit, and the least payout with it, up to a
hundredth of a percent lower.

## 4. What is checked before anything is signed (`prepareXSwap`)

The servers are asked, never obeyed. Four rules, as the header of
`src/lib/xswap.ts` states them, and the fee name's record.

### 4.1 Where the coins go (`pickVault`, `vaultAddress`)

A wrong address here is the one way a swap could send coins to a thief, so
no server's string is ever paid.

- Both servers must answer the vault list and the address list.
- Neither server may report the source chain or the destination's chain
  halted, or its trading paused. This is judged first, and one server's word
  is enough for it: "The swap network has paused … for now. Nothing was sent;
  try again later."
- **Both** address lists must name the same vault key for the source chain.
- For the key each server names, the wallet derives the address from the key
  itself (`vaultAddress`: a bech32 `thorpub…` string holding five amino bytes
  and a 33-byte compressed secp256k1 key; P2WPKH on Bitcoin and Litecoin,
  P2PKH on Dogecoin). That derivation must be the address beside the key in
  the address list, and **every** vault list must show the key exactly once,
  as an `ActiveVault`, with that address.
- The figures beside the key are the cautious reading of both servers' rows:
  the largest refund cost and dust limit (either can only refuse a swap or
  raise a figure shown) and the smallest fee rate.

One answer missing, or any difference, and nothing is built: "Can't confirm
where to send this swap right now. Nothing was sent." On 2026-12-08 all 27
addresses of the nine listed vaults derived correctly.

**Why both must name the key.** The vault list goes on showing a vault the
network has flagged as compromised or insolvent as active; only an honest
address list leaves it out. If one server's naming were enough, that server
alone could steer a swap to such a vault, and every other check would pass.

**When each names a good vault and not the same one.** The network works out
which active vault its address list names afresh for every block: read live,
the choice moved at 18 of 358 block steps and went through all five active
vaults within 24 minutes. So two honest servers a block apart can name
different keys, and asked at the same moment they did in 1 round of 60. Then,
and only then, both are asked the address list of **one named block**, the
higher of the two heights read for the fee name (§4.5), and the swap goes on
only if both answer for that block with the same key, held to every rule
above. A server that hasn't reached the block answers with a server error and
is asked again, three times in all, a second and a half apart. Asked for one
named block the two servers agreed in 44 rounds of 44. The lower height won't
do: the server that is ahead would be vouching for a block it has already
left. A server that never reaches the block, or names another key for it,
ends in "Can't confirm".

**The network's settings** (`payoutsPaused`, `vaultFlagged`). The address
list's flags don't carry a pause of payouts, and a swap sent during one sits
in the network until the pause ends. A swap needs payouts on two chains, the
destination's for the payout and the source's for a refund, so the settings
are read as well, and a pause on either refuses with the same "has paused"
words. Exactly four names are looked up for a chain: `HALTSIGNING`,
`HALTSIGNING<CHAIN>`, `HALTOUTBOUND` and `HALTOUTBOUND<CHAIN>`. A flag against
the vault itself (`COMPROMISEDVAULT-<KEY>`, or `SOLVENCYHALTVAULT-<KEY>-` and
a chain) refuses with "Can't confirm": an honest address list no longer names
such a vault, so this is a second lock on the same door. A setting is in
force when it is there and above 0. Only those names are read: the live list
also holds names one letter off the real ones, which mean nothing. One
server's settings are enough to go on and one server's pause is enough to
refuse, since this is about whether a swap would wait, not about where its
coins go; with no settings from either server there is no swap.

The address a quote names is never compared with the wallet's: the address
list names one active vault per chain and the choice moves, and a quote named
another active vault in the same minute.

**Its limit, stated plainly.** Two operators agreeing is not proof. Both
lying alike, or both being compromised, would defeat this check, which is why
the most a swap may send is low (§5). The stronger check, for later, is to
verify the vault's record against the network's own signed blocks.

### 4.2 What the instruction says (`buildMemo`, `resolveAsset`, `encodeLimit`)

- The coin is named by a text the wallet proves lands on exactly the intended
  pool under the network's own matching rule (`resolveAsset` follows its
  `fuzzyAssetMatch`, read 2026-12-08): the pool of exactly that name if it
  exists with anything in it; otherwise, among the pools of the same chain
  and ticker whose contract ends with the text's ending, the deepest one. A
  pool's status plays no part there, so a staged look-alike could win. The
  wallet therefore reads the whole pool list, and refuses unless its text
  resolves to the intended pool **and** no other pool matches the text at
  all.
- The destination is the wallet's own address, checked against the rules of
  its network (`addrcheck.isAddressOn`) and made of letters and digits only
  (a `:` or `/` would split the instruction's fields).
- The limit is the wallet's own figure (§4.3), the swap is written as one
  piece, and the fee name and rate are those of the fee the caller passes
  (§6).
- The finished text is parsed back (`parseMemo`) and every field compared
  before it is used.

The quote for a swap carries an instruction the network wrote. It is never
signed: the wallet's own is. Prepare requires only that the network's is for
the same address.

### 4.3 How much comes back (`swapLimit`, `leastPayout`, `checkQuote`, `checkPrices`)

A quote is advice. What binds is the limit the wallet writes into the
instruction, and the limit is not what arrives. The network tests what the
swap made, less its fee for paying out, against the limit, and only **then**
takes Kailah's fee from the whole (read from its source, and 98 recorded
swaps fit that order). A limit of "the quote less 1%" would therefore let
through a swap that pays 1% less and Kailah's fee less again. So the wallet
works out two figures itself:

- **The limit** (`swapLimit`) is the smallest one under which the least
  payout is still the quoted amount less 1% (`XSWAP_SLIPPAGE_BPS`): that
  amount with Kailah's fee put back on top, rounded up.
- **The least payout** (`leastPayout`) is what a swap pays when it passes the
  network's test with nothing to spare: the limit less Kailah's fee, rounded
  against the user, cut down to the step the network pays the coin in (six
  decimals for USDC, USDT and TRX; `XSwapAsset.step`). Prepare works it out
  from the limit as the instruction writes it, which can be a little lower
  than the limit asked for. This is the "at least" the screens show and the
  record keeps.
- Both figures leave room for the payout fee doubling between the quote and
  the swap, and no further: "at least" holds unless that fee more than
  doubles.
- The swap is one piece, so it is all or nothing: it pays at least that
  figure, or the network returns the coins, less its refund fee.
- By the wallet's **own** prices (the price services it already uses, never
  the swap network's) the least payout must be worth at least 90% of what is
  sent. That floor is what stops a lying quote from setting it near zero. No
  price for either coin, no swap; a price service that hasn't answered in 15
  seconds counts as no price. A price is used again only while it is under a
  minute old by both the device's clock and the page's own steady clock
  (`performance.now`, which a change of the device's clock doesn't move); an
  age below zero on either is stale. So a clock that was set back, or put
  right after running ahead, can't make the wallet use a price over a
  minute old: it reads its prices afresh. Two cases stay open: a page with
  no steady clock, where the device's clock alone decides, and a device
  that slept about as long as its clock ran ahead, since a steady clock may
  not count the time asleep. The price history behind a card's small chart
  is kept ten minutes by the same two clocks.
- A quote worth **more** than 105% of what is sent is refused too
  (`XSWAP_PRICE_CEILING_BPS`). The limit is written from the quote, so a
  quote that promises too much writes a limit no swap can meet, and the coins
  come back less the network's refund fee and the miner fee. Honest quotes
  sat 0.3% to 4.9% under the wallet's prices when the ceiling was set.
- A quote more than 3% worse than the wallet's prices is not refused; it sets
  a warning that the screens ask the user to acknowledge.
- The quote must say it is for the pool asked about (figures for another
  coin, read in this one's units, are no quote for this swap), must add up
  (total fees = Kailah's fee + the payout fee + the liquidity fee), must show
  Kailah's fee at the rate the wallet states (§6), and must have at least a
  minute left before it runs out.
- The amount must be more than the network's dust limit and no less than its
  recommended minimum. The dust limit is the larger of what the servers state
  and the wallet's own figure, taken from the network's source
  (`XSWAP_NETWORK_DUST`: 1,000 satoshi, 100,000 litoshi, 1 DOGE), because a
  deposit under it is never credited and never returned, and a server that
  says 0 must not talk the figure down. `checkQuote` holds the amount to the
  quote's figure, and prepare holds it once more, just before signing, to the
  largest any address list gave.

### 4.4 The bytes (`assertSwapTx`, `assertAsReviewed`, `sendXSwap`)

The transaction is read back three times, each from the signed bytes alone:

1. `buildSwapTx` holds its own bytes to its plan (§3).
2. `prepareXSwap` decodes them again (`decodeSwapTx`) and compares them with
   what **it** decided: the vault and the amount at output 0; change only to
   the address of the first coin spent, which must be one this wallet holds
   the key of; the instruction character for character and field by field,
   the limit and the one piece among them; every coin spent one of the scan's
   own confirmed coins, once, read from the same list the builder selected
   from (`swapCoins`), so the two can't disagree about which coins there are;
   final sequences; locktime 0; the fee inside its bound.
3. `sendXSwap` decodes them once more just before they go out, and compares
   the id, the vault, the amount, the instruction, the destination and the
   limit as written with the swap that was reviewed.

A difference found by the builder is "Internal error: the swap transaction
that was built is not the one that was planned (…). Nothing was sent."; one
found by the other two says "…not the one that was reviewed (…)".

### 4.5 The fee name (`checkFeeName`)

A name the network doesn't know, or one that has run out, makes it return
every swap that carries it, less its fee. A name that has changed hands, or
been pointed at another address, is worse: the swap completes and the fee is
paid to someone else. A name that lapses can be registered again by anyone,
and its owner can change what it pays at any time, so the name alone proves
nothing. The wallet therefore holds what the record must say in its own
constants (§6), reads the record and the network's height from **both**
servers before each swap, and requires all of this:

- both servers answered both reads. One that didn't is "Couldn't reach the
  swap network right now", not "on hold": nothing is known about the name;
- every record is the name's, and its owner is exactly the address written
  down (`XSWAP_NAME_OWNER`). Only the owner can change a live record, and a
  name registered again by someone else has another owner;
- every record lists exactly **one** address on the network's own chain, the
  one written down (`XSWAP_NAME_PAYS`): that is where the fee is paid;
- the payout coin is what the wallet says. With none written down the record
  must show none (the network prints that as "."), because with one set the
  fee goes to an address on that coin's chain instead. With one written down
  (`XSWAP_NAME_ASSET`) the record must name it and list exactly one address
  on its chain, `XSWAP_NAME_ASSET_PAYS`;
- the record that runs out first stays registered more than 100,800 of the
  network's blocks (about a week) past the **higher** of the two heights. A
  server that is behind, or says it is, would otherwise make a name about to
  run out look good.

The two records need not be equal as a whole: the balance the network holds
for the name changes from block to block. Anything else: "Swaps are on hold:
the wallet can't confirm its fee record on the swap network. Nothing was
sent." The words are true of every way the record can fail and claim none.

What the network answers, recorded 2026-12-09: a name it has no record of is
HTTP 400 with code 3, "THORName doesn't exist", and that is an answer about
the name (on hold), not silence; a name that has run out answers 200 with a
record that has no owner, no expiry and no addresses (on hold too).

The swap screen reads the record the same way (`xswapNameCheck`: both
records, both heights, nothing else) after its in-flight check and before
its fresh scan, and prepare reads it again. Found only by prepare, a record
on hold cost a full scan of the account's addresses on every Continue, and
on Dogecoin that scan goes through a data service that allows about a
hundred requests an hour (audit 2026-12-16).

### The order of prepare

`prepareXSwap` runs between "Continue" and the review, and sends and records
nothing. In order:

1. The feature is on; the source is the wallet's own mainnet config for
   Bitcoin, Dogecoin or Litecoin; the destination is a coin of the table and
   an address on its network.
2. The wallet's prices for both coins, and the cap.
3. Asked together: the pools, both trading (a halted pool still reads
   "Available", so both flags are read); the fee name's record and the
   network's height, from both servers; the network's settings, and no pause
   of payouts on either chain.
4. A quote **with** the destination, so the network checks the address too.
5. Last of everything asked: both servers' vault and address lists and the
   vault they agree on, with the second look at one named block when they
   differ (§4.1), and no flag against that vault in the settings.
6. Then only the wallet's own work: the quote's rules; the network's own
   instruction is for the same address; the instruction; the least payout
   from the limit as written; the price floor and ceiling; the least amount
   once more; the fee rate; the signed transaction; the bytes read back.

The order is for the review's clock. A review is good for a minute because
the vault moves on, so its age is counted from just before the vault is asked
about (`PreparedXSwap.at`; `goodUntil` is a minute later), and nothing slow
comes after that: a quote that took ten seconds must not be ten seconds of a
vault check growing old unseen. If the servers were so slow all the same that
less than 30 seconds would be left to read the review in
(`XSWAP_REVIEW_MIN_LEFT_MS`), there is no review: "The swap network is
answering slowly. Nothing was sent. Try again." A device clock set back while
the swap was being prepared ends it too.

Prepare is tied to the unlock that started it (`storeSession`): a wallet
locked in between gets "The wallet has been locked since this swap was
started. Start the swap again."

Two kinds of refusal reach the screen as they are. `XSwapUnavailable` means
the servers can't be reached or don't agree: nothing is wrong with the swap,
so try later. `XSwapRefused` means one of the wallet's rules refused this
swap, and the message carries the figure.

## 5. Limits (`src/lib/xswapcfg.ts`)

| Limit | Constant | Value | When it is passed |
| --- | --- | --- | --- |
| Most per swap | `XSWAP_CAP_USD` | $500, by the wallet's own price | "Most per swap is $500 for now. This would be about $…." (the figure rounded up to the cent, so a swap just over the cap never reads "$500.00") |
| Least received | `XSWAP_SLIPPAGE_BPS` | the quote less 1%, after every fee (§4.3) | the network returns the swap |
| Price floor | `XSWAP_PRICE_FLOOR_BPS` | the least payout is worth 90% of what is sent | "The least this swap could pay is worth under 90% of what you'd send, by the wallet's own prices, so the wallet stopped. Nothing was sent." |
| Price ceiling | `XSWAP_PRICE_CEILING_BPS` | the quote is worth at most 105% of what is sent | refused, with both figures: a quote that far above the market is more likely wrong than generous |
| Market-rate warning | `XSWAP_WARN_GAP_BPS` | the quote is more than 3% under the wallet's prices | asks first |
| Total cost | `XSWAP_MAX_COST_BPS` | 5%: all fees against what would arrive without them | "This swap would lose …% of its value to fees, more than the 5% the wallet allows. A larger amount loses less." |
| Cost of a refund | `XSWAP_REFUND_COST_BPS` | the source chain's payout fee, the larger of the two servers' figures, is at most 5% of the amount | "If this swap couldn't finish, the swap network would keep about … of what it returns, more than 5% of this amount. Swap at least …." |
| Least amount | `XSWAP_NETWORK_DUST` and the network's | the larger of the dust limit plus one unit and the network's recommended minimum; the dust limit is the larger of the wallet's own figure and the servers' | "The least you can swap right now is …." |
| Miner fee | (in `xswap.ts`) | 5% of the amount | refused, with both figures and advice by cause (§3) |
| Age of a review | `XSWAP_REVIEW_MAX_AGE_MS` | one minute, counted from just before the vault is asked about | "This review is more than a minute old, and swap prices move. Nothing was sent; review the swap again." |
| Time left to read a review | `XSWAP_REVIEW_MIN_LEFT_MS` | 30 seconds of that minute | "The swap network is answering slowly. Nothing was sent. Try again." |
| Age of a later try | `XSWAP_RETRY_MAX_AGE_MS` (in `xswap.ts`) | ten minutes from the same start | the same bytes are not sent again (§8) |
| Fee name's lease | `XSWAP_NAME_MARGIN_BLOCKS` | 100,800 blocks past the higher of the two heights | swaps on hold (§4.5) |

The cap is low on purpose: the check on where a swap is sent rests on two
servers agreeing, which is weaker than proof from the network's own signed
blocks. It should rise only with that proof in place.

The wallet applies the least amount itself: a quote answered 200 for an
amount under its own recommended minimum. A "swap at least" figure comes from
a server, and nothing stops a server from naming one no swap could reach. So
when the wallet's own price puts that figure above the cap, it is not passed
on as advice: "… can't be swapped right now: the least the swap network would
take is worth more than the $500 this wallet allows per swap. Nothing was
sent; try again later." The refund rule's own "Swap at least" figure (twenty
times the network's fee for returning a swap, so it passes the cap when that
fee spikes) is held the same way, in words that name its own cause rather
than the network's least amount: "… can't be swapped right now: if a swap
couldn't finish, the swap network would keep about … of what it returns. The
wallet only swaps an amount this is at most 5% of, and that would be more
than the $500 it allows per swap. Nothing was sent; try again later." (audit
2026-12-16). The total cost is the wallet's own sum; the network's
`total_bps` is not read, because on the recorded quotes it was the same total
over a larger figure and so read a little lower (82 where the wallet says 83,
210 where it says 214).

Every amount the network states is in 1e8 units whatever the coin, and the
module keeps them so, as `bigint`. A price becomes micro-dollars before it
meets an amount. A float appears only as a percent for display.

## 6. The fee

Each swap includes a 0.5% Kailah fee (`XSWAP_FEE_BPS = 50`, the rate of the
SOL/USDC swap). The swap network takes it from what it pays out and credits
it to the name in the instruction; nothing is paid to an address of the
developer's in the swap's own transaction, and no server of the developer's
is involved. The payout a quote states is already after this fee.

What binds is the instruction's own `:NAME:50`, which the wallet writes.
What the user is shown is the quote's itemized fee, and the wallet refuses a
quote where that item is not 0.5% of the swap (the payout with the payout fee
and the fee itself put back). The item may be off by 2% of itself, or by two
units if that is more: recorded quotes ran 49.998 to 50.009 basis points on
full-size swaps and 48.8 on a tiny one, which is rounding. Unlike the
SOL/USDC swap, there is no simulation that proves the fee before signing.

**Who is paid.** With no payout coin chosen for the name, the network turns
the fee into its own coin and pays it, on every swap, to the one address the
name's record lists for the network's own chain. With a payout coin chosen,
the fee builds up on the network under the name and is paid in that coin, to
the address the record lists on that coin's chain, once it has passed a
threshold. Either way the name's record decides who is paid, and the record
can change: its owner can point it elsewhere, and a name that lapses can be
registered again by anyone.

**The pins.** So the wallet writes down, beside the name, what the record
must say (`xswapcfg.ts`), and checks it before every swap (§4.5):

| Constant | What it holds |
| --- | --- |
| `XSWAP_NAME` | the name |
| `XSWAP_NAME_OWNER` | the address on the network's own chain that owns the record |
| `XSWAP_NAME_PAYS` | the one address the record lists for that chain: where the fee is paid |
| `XSWAP_NAME_ASSET`, `XSWAP_NAME_ASSET_PAYS` | only with a payout coin chosen: that coin's pool, and the address the record lists on its chain. Both set or both empty; empty is what this version recommends |

Swaps stop, in every installed copy, the moment the record says anything
else. That is the point of the pins, and it has a cost: a planned change of
the owner, the address paid or the payout coin needs a release that accepts
both the old record and the new one **before** the record changes, or swaps
are on hold until a release with the new values is out and installed. This
version holds one record only, so that release has to teach `checkFeeName`
to take either.

The rate, the name and the pins are constants. Changing the rate or the name
is a deliberate edit to the form, the review, Settings (which builds its line
from the constant), the README, PRIVACY.md, docs/extension.md, TRADEMARK.md,
the store description, the marketing site and the check expectations, never a
side effect. The pure functions take the whole fee as an argument
(`XSwapFee`: the name, the rate and the pins), so the tests can use a name
recorded from the network; the screens pass `xswapFee()`, which puts it
together from the constants, and never write the object out themselves.

The name is `klh`. It is registered on the network, and it and its two pins
were copied into `xswapcfg.ts` from both servers' answers; `XSWAP_NAME_ASSET`
and `XSWAP_NAME_ASSET_PAYS` are empty (no payout coin). At three characters it
leaves room in the instruction for every coin in §1's table (§3). None of them
is changed by hand, or to try something: a swap that carries a name the
network doesn't know comes back, less the network's fee, a name someone else
holds pays the fee to them, and a record that differs from the pins puts every
swap on hold (§4.5). The secure store's fix of 2026-12-09 that had to come
first (§12, "First real swaps") is in since 2026-12-11.

## 7. Records and progress (`src/lib/xswaplog.ts`, `readStatus`, `pollXSwaps`)

On its own chain a swap is a payment to an address nobody has heard of. Only
the wallet's record says it was a swap, which coin was to arrive, at which of
the wallet's addresses and how much at least.

**What a row holds** (`XSwapRecord`): the source coin, the transaction id,
the time, the amount, the coin to arrive and the wallet's own address for it,
the quoted amount and the least payout, the instruction exactly as signed,
the address paid, the refund address, the state, for an ending the payout's
and the refund's transaction ids, and three notes that belong to the status
check alone (below).

**Where.** The encrypted secure store, as `kailah.sec.xswaps`: ciphertext
while locked, keyed to this seed, removed by erase with every other
`kailah.sec.*` blob. Like the send log and the contact book it does not
follow the recovery phrase to another device: there a past swap shows as an
ordinary payment. Every row the status check still follows is kept, however
old; the other rows fill what is left of 100, newest first.

**Trust.** A record is display state, exactly as a history answer is. It
never makes an address trusted and never feeds a send. What was signed
(amount, instruction, the address paid, destination, least payout, refund
address) is fixed when the row is written, and no later write can touch it.
The network's status moves a row along the table of moves below and nothing
else: never back to an earlier stage, never out of `paid`, `refunded` or
`part`. Of everything a status answer holds only the state and two
transaction ids are kept, each id only if it is made of letters and digits
and only with the state it belongs to. So a lying status server can end a row
with the wrong word. It can't rewrite what the wallet signed, and the
destination card's own scan shows what arrived.

**States**, in order, and then an ending:

| State | Meaning |
| --- | --- |
| `sent` | recorded and broadcast (or about to be) |
| `seen` | the swap network has seen the deposit |
| `swapping` | it is being swapped |
| `paying` | the payout, or the refund, is planned and not yet sent |
| `paid` | paid out in full |
| `refunded` | returned to the refund address, less the network's fees |
| `part` | part paid, and the rest returned. A new swap is one piece and can't end so; the state stays for what the network reports |
| `none` | the network finished and plans to pay nothing (the amount didn't cover its fees) |
| `lost` | the wallet could not find the deposit: neither the swap network nor the coin's own data service had seen it |

**Moves** (`updateXSwap`). The store judges a move by the two states alone;
every rule about time, and about who must have said what, is the status
check's.

| From | To |
| --- | --- |
| `sent` | any other state |
| `seen`, `swapping`, `paying` | a later stage or an ending, never `lost` |
| `lost` | `seen`, `swapping`, `paying`, `paid`, `refunded`, `part` or `none` |
| `none` | `paid`, `refunded` or `part` |
| `paid`, `refunded`, `part` | nowhere: the network reported them, and they are frozen |

`lost` and `none` can be left because both are read from something that was
missing, and what is missing can turn up. `lost` is the one ending the chain
itself doesn't enforce: the signed bytes stay valid until their coins are
spent another way, and a node keeps an unconfirmed Bitcoin or Litecoin
transaction for two weeks by default, so a deposit nobody could find after
half an hour can still be mined days later. No status answer puts a row back
to `sent`: `reopenXSwap` is the one way there, for `sendXSwap` alone (§8).

**Followed rows** (`followedXSwaps`). The status check asks about every row
that can still change: the unfinished ones, and a `lost` or `none` row until
it is marked final. A row is marked final only by a check made at least 14
days after the swap was recorded that still hears the same, never by age
alone, so a wallet that stayed closed through those days still asks once. A
row that is no longer followed is frozen: no state, id or note of it changes
again.

**The status check's notes.** Three optional fields are never shown as
facts, never make anything trusted and never feed a send: `unseenAt` (when
the coin's own data service first said it has never seen the deposit),
`shown` (that service has shown the deposit, and is never asked about this
row again) and `final`. Each is safe to lose: a build that doesn't know one
writes the row back without it, and the cost is one more question to a
server, never a wrong ending.

**Rows this build can't read, and a newer list.** The store opens only with
this wallet's key, so a row that fails the check on the way in was written by
another build of the wallet, such as a later one in a tab opened after an
update. Such a row is carried: kept exactly as stored through every write,
after this build's own rows, outside the limit of 100, up to a hundred of
them. A swap whose row this build can't read is never sent or recorded over.
A list whose version is above this build's is shown as far as it reads and
written by nothing: "Your swaps were saved by a newer version of the wallet.
Reload this window; if this stays, update the wallet."

**Two windows.** Every change first brings its window up to date. A window
whose write storage refused (quota full) still reads storage, and puts its own
unsaved changes back on top (`mergeXSwaps`): before, it kept its own copy, and
its next write that landed erased the rows other windows had written
meanwhile. Where both windows wrote a row, it moves on only by the table of
moves. "Could not be found" (`lost`) and `final` are read from something
missing, so this window's own `lost` overrides nothing the other window wrote
since, and the other window's `final`, when that is all it changed, gives way
to what this window read since: a send of the same bytes about to go out
again, the swap found under way, the deposit shown, a payout, and this
window's removal of a row it read as ended. A row the other window took off
the disk comes back as this window has it only when it was `sent`, `lost` or
`none` there, settled for good or not, and never as this window's own `final`,
nor as its own `lost` where the row wasn't `lost` there (no window drops a
`lost` row): a row that was `seen`, `swapping` or `paying` there leaves only once
the swap has ended in that window and the row is pruned past the limit of 100,
so it stays off. A swap another window ended and pruned from `sent`, `lost` or
`none` can therefore show this window's own reading for a while, which the
next status answer moves on if the row is still followed. There is no lock
across windows (Web Locks) in this version: two windows whose writes cross
within the moment one encryption takes can still lose one of the two changes.
A lost step or note is asked for again by the next status check, and a lost
new row is put back by `sendXSwap`, which knows the swap from the in-flight
ledger (§8).

**Reading a status** (`readStatus`, pure) goes by rule, never by position.

- The fee's own transfer (on the network's own chain, or with an id of 64
  zeros) is listed among the payouts, often first. It is left out before
  anything is counted.
- A payout counts as **the** payout only on the destination chain, to the
  wallet's own address, with the note `OUT:` and the swap's transaction id.
  A refund counts only on the source chain, to the refund address, with the
  note `REFUND:` and that id. Anything else never finishes a swap: the row
  stays `paying`.
- Ids and notes are compared without regard to capitals (the network writes
  them in capitals). A stage that is absent has not been reached; it is never
  read as "false".
- An answer that is about another transaction, or is no status at all,
  changes nothing.

**Moving a row on** (`pollXSwaps`). One swap server that shows a swap under
way, paid or returned is believed alone, as a status answer always was: it
can end a row with the wrong word and nothing more. Nor can the first server
hold a row back by lagging: once a swap the network has shown is an hour
old, the second server is asked too whenever the first says the swap is
still under way, or has never seen it, and the reading furthest along moves
the row (a move back is refused by the store, as ever). Before, a first
server stuck at "swapping" kept a paid swap unfinished for as long as it
answered, and the second was never asked (audit 2026-12-16). The two
answers that are read from something missing are different. Each can end a
row, and a server that lags or lies says them easily, so they count only
when **both** servers say them:

- **"Finished, nothing paid"** ends a row as `none` only from both servers,
  and only for a swap an hour old. Short of that it says the network has the
  deposit and no more: the row reads `swapping`.
- **"Never seen"** from both servers, of a row still `sent` after half an
  hour, is also the honest answer for a deposit still waiting for its first
  block (the swap network reads deposits from blocks only). The row is
  called not found (`lost`) only when all of this holds as well: no send of
  this swap is under way in this window, asked again in the same turn as the
  write; the in-flight ledger, read again from storage, holds no try of this
  transaction from the last half hour (every try re-dates its entry, so this
  counts from the last try); and the coin's own data service has said "never
  seen" twice, ten minutes or more apart. The first of the two is kept on the
  row, so a lock in between doesn't start the count again, and any other
  answer clears it.
- **Out of `lost`**: only when both swap servers agree where the swap stands
  **and** the coin's own data service shows the deposit. A swap can't have
  run on a transaction its own chain has never seen, so swap servers that
  made a swap up get nowhere without it.
- **Out of `none`**: only on a payout or a refund both servers show alike.
- **Final**: a `lost` or `none` row is settled for good only by a check two
  weeks after the swap was recorded that still says the same (for `lost`,
  with the coin's data service saying "never seen" once more). Two weeks is
  how long a Bitcoin node keeps an unmined transaction by default, and
  Litecoin's and Dogecoin's defaults are no longer.

If an answer is missing or can't be read, nothing changes. One swap's failure
never stops the others, and every write carries the unlock it began in, so an
answer that arrives after a lock lands nowhere. The status check never writes
the in-flight ledger.

**The coin's own data service** is the scarce one: Dogecoin's first service
allows about a hundred requests an hour for everything the wallet asks it.
So it is asked "did this ever arrive?" as little as the rule above needs:
never while the ledger still holds a recent try, never again once it has
shown the transaction, and ten minutes after a "never seen". After "couldn't
tell" it waits ten minutes on the swap's first day and a day after that, but
only within one unlock: the wallet keeps that wait in memory, not on the
row, so each unlock may ask once more. A row called not found (`lost`) has
no such wait: until the service has shown its deposit, it is asked at each
of the row's checks while both swap servers agree where the swap stands
(and, two weeks on, while both still say "never seen"). A wait there would
keep a swap both servers call paid marked not found for up to a day. The
service is asked only for a network the wallet shows; a hidden network is
never asked, and its swap waits as it is.

**The pace.** `pollXSwaps` keeps time itself and answers with the rows that
changed and when to come back (`{ changed, next }`). Each row is asked about
at a pace set by its own age, so one new swap doesn't set the pace for every
old row, and a row that never ends costs next to nothing:

| Age of the swap | Asked about |
| --- | --- |
| under an hour | every 30 seconds |
| under a day | every 5 minutes |
| under a week | every 30 minutes |
| under 30 days | every 6 hours |
| older | once at each unlock |
| `lost` or `none`, not yet final | once at each unlock, and every 6 hours |

Each unlock asks about every followed row once. One call asks about four rows
at most, those waiting longest first, and the next call is wanted five
seconds later while rows are still waiting for their turn. The swap servers
are asked about those rows side by side, so one that never answers holds up
nobody else.

**When it runs** (`src/components/XSwapWatch.tsx`). Only while there is a row
to follow, the page is visible and the wallet is unlocked in real mode. The
watcher keeps no pace of its own: one check when the dashboard mounts, which
is every unlock; the next when `next` says; and one at once when a swap
appears that no check has been told of (just recorded, here or in another
window, or put back to `sent` by a fresh review). The status check's own
writes never bring a check forward. One check at a time; one that fails is
tried again in 30 seconds. With no row to follow the module that calls the
network isn't even loaded. A swap that was sent is followed whether or not
swaps are switched on.

## 8. Sending (`sendXSwap`), the in-flight ledger and the send log

- **Recorded before it is sent.** A first try is one with no record and no
  entry in the in-flight ledger. Its review may be a minute old at most. The
  swap's row is written, confirmed stored and read back from storage before
  the bytes go out. A browser that can't keep the record gets no swap, and at
  that point nothing has been sent. The in-flight ledger's entry is written
  before the broadcast too, as for every send.
- **One payment at a time, asked again at Confirm.** The form's in-flight
  check runs before the scan the swap is built from, and a review can stay
  open for a minute. So the form first takes the in-flight ledger's gate for
  the seed account on that coin (the newest try on record, which no check
  clears), and the prepared swap carries it. Just before the record is
  written, a first try asks again: has the ledger recorded a try since that
  gate, or does it, read again from storage, hold another try from the seed
  account on the same coin from the last half hour? Either way that payment
  was started after the form's check, while the swap was being prepared or
  reviewed (in another window), or its entry came back flagged after that
  check because its broadcast then got no clear answer, and it may spend the
  coins this swap was built from. The gate sees a payment even after a
  further Continue somewhere has cleared its entry because the network shows
  it; the entries see one from a window of an older version, which leaves no
  mark on the gate. The swap is refused,
  with nothing recorded or sent: "Another payment from this wallet was
  started recently and may spend the same coins. The swap wasn't sent;
  review it again." A swap the wallet could not find (`lost`) that a fresh
  review built again is held to the same check before its record is
  reopened, and a refusal leaves it as it was, in words that speak of this
  try alone, since the earlier one may still go out: "Another payment from
  this wallet was started recently and may spend the same coins, so the
  wallet didn't send this swap again. Review the swap again to send it. If
  it did go out after all, the swap network's tracker shows where it
  stands." So is every later try (below). The network isn't asked: that it shows the other
  payment says nothing about the coins this swap would spend, and only a
  fresh review scans them again.

  The broadcast's own entry in the ledger is then written under the same
  gate, so a payment another window records in the moments between that
  check and the broadcast refuses the swap there, before anything is
  written to the ledger or sent, and the record is taken back. Until
  2026-12-11 a payment that a further Continue had cleared from the ledger
  got through; the gate, added to the ledger for every send that day,
  closed it. Until 2026-12-14 such a payment could still get through when
  this browser had refused to store this window's record of an earlier
  try and the other window's mark was dated at or before that try's (a
  clock set back, or marks already ahead of the clock): the ledger's fix
  that day dates the other window's mark past this window's own, for every
  send. Two things are left. The ledger's own limit: two windows
  writing it in the very same moment can lose one of the two writes, since
  this version has no lock across windows (§7). And a window of an older
  version of the wallet, which leaves no mark on the gate: its payment is
  seen only while its entry is on the ledger, so one that a further
  Continue has cleared gets through.
- **The wallet locked at that moment.** If the wallet locks after the record
  is stored and before the ledger's entry is written, nothing is sent, but
  nothing may be written after a lock either, so the record can't be taken
  back: it shows as sent until the status check finds nothing. A fresh
  review that builds the same transaction again is held as a first try is
  (below).
- **The browser won't keep the ledger's entry.** The in-flight ledger's
  entry must be on the disk before the bytes go out (as for every send
  since 2026-12-11); when the browser refuses to store it, the entry comes
  back out and nothing is sent. A first try then takes its record back and
  says so ("This browser wouldn't let the wallet save its record of this
  payment, … Nothing was sent; review the swap again in a moment."); a
  later try leaves the record as it was and speaks of itself alone ("…so
  the wallet didn't send this swap again. …"). A Retry of the same
  transaction is covered by its first try's entry and goes out. Every
  other refusal the ledger makes before anything is sent is put in the
  swap's own words the same way.
- **The same path as any send.** The bytes go out through `broadcastUtxo`
  and the coin's ordinary data services, never through the swap network's
  servers.
- **The id it gives back** is always the signed transaction's own, the one
  the record, the swap network and its tracker know, never the data
  service's answer to the broadcast.
- **A refusal, and a lost answer.** A definite refusal of the **first**
  broadcast takes the record back: nothing was sent, and only a first try is
  ever told so. Any other failure leaves the record, because the transaction
  may have gone out.
- **A later try** is every other call with the same bytes: Retry with the
  same prepared swap, or a fresh review that built the very same transaction.
  It is known by the record being there, or, when another window's write has
  taken the record off the disk, by the ledger's entry; the record is then
  put back from the prepared swap. It is written to the ledger flagged before
  it goes out, so a refusal reads as being about this try and the record
  stays: an earlier try going through is a reason a node gives. Like every
  write to the ledger, it starts from a fresh read of storage, so it keeps
  the tries other windows recorded since, and the holds they place.

  Every later try is **held as a first try is**: the check for another
  payment above, then its ledger entry and its broadcast recorded under the
  gate the prepared swap carries. The swap's own records move that gate, so
  a Retry of a swap just sent is refused only in three cases: another
  payment was recorded since its own last try; one from the last half hour
  is on the ledger; or, rarely, another window whose record the browser
  refused has dated the ledger's mark anew (the fix of 2026-12-14 above,
  which any account's refused payment on that coin can set off). While the
  swap's entry is on the ledger no send form gets past its in-flight check,
  so the first two happen only once the network has shown the swap (and it
  is out), something got past a check, or an earlier payment's entry came
  back flagged after its broadcast got no clear answer (rare, and then the
  refusal guards nothing). Nothing is sent, and the words claim nothing of
  the earlier try either way. A fresh
  review that built the same transaction again carries the gate its form
  took. Until the merge review of 2026-12-11 a fresh review of a swap still
  marked `sent` went out with no check, and a first fix that let a try
  skip the check while the swap's own entry was under half an hour old
  turned out to depend on the device's clock; the gate doesn't. An entry of
  these bytes older than the half hour, kept flagged because a form's check
  couldn't ask about it, would let the gate pass the try's write (the
  ledger never refuses a later try of bytes it holds), though it held
  nobody back; so the coin's own data service is asked first (for a swap
  the swap network has reported, the answer it already gave). Not shown,
  the entry is dropped, as the form's check drops one. Shown, it stays: the
  bytes are out, and any scan since sees what they spend. No answer
  refuses: "The wallet couldn't ask the network whether an earlier try of
  this swap went out, so it didn't send it again. Try again in a few
  minutes. If it did go out, the swap network's tracker shows where it
  stands." What else a later try does depends on where the record stands:

  | The record says | What a later try does |
  | --- | --- |
  | `sent` | the same bytes go out again while the review is at most ten minutes old (`XSWAP_RETRY_MAX_AGE_MS`). After that: "This review is over ten minutes old, so the wallet won't send it again. If the first try reached the network, the swap carries on and Activity will show it. If it didn't, nothing has left your wallet, and you can start a new swap once the wallet can tell, which takes up to half an hour." The record stays |
  | `lost` | a review at most a minute old, which is a fresh review that built the same bytes and so checked the address and the price again, is held (above): another payment of the seed account on that coin since the form's gate, or from the last half hour, refuses it, in words that claim nothing of the earlier try, and the record stays `lost`. Its flagged ledger entry is written under the gate before the record is put back to `sent` (`reopenXSwap`), so a payment recorded in the moments between refuses it there too, the record still `lost`; then it sends. If the record can't be put back, the entry stays and nothing goes out. An older review is refused, in words that point at the tracker |
  | anything else | the swap network has reported this swap, which is one server's word and not enough to touch the ledger. The coin's own data service is asked once: if it shows the transaction, the ledger's flag is cleared and the id returned. If it doesn't, or can't tell, the bytes go out again inside the ten minutes, held as above (with an entry past the half hour, "can't tell" refuses), and past them the id is returned with the ledger left alone. Clearing the flag, like every ledger write, starts from a fresh read of storage: a try another window recorded meanwhile is kept |

  Past ten minutes the wallet can no longer say the bytes are worth sending:
  the address they pay rotates, and the least payout was priced then.
- **A record this build can't use.** A list a newer version of the wallet
  wrote, or a row for this very transaction that this build can't read,
  refuses the call before anything else, in words that claim nothing about
  what was sent (§7).
- **After a try.** Whatever the outcome, the swap must still have its row and
  the row must not say `lost`: another window's write, or its status check,
  can have crossed this send. `sendXSwap` puts the row right afterwards, or
  the next try of the same bytes does.
- **Confirm pressed twice is one send.** A second call for the same swap
  joins the first and gets its outcome.
- **Held like any payment.** A swap's deposit is an entry in the in-flight
  ledger (`PendingUtxo.swap`), so the account's next send waits while it may
  still land: the 30-minute rule, unchanged.
- **Never a trusted address.** `broadcastUtxo(…, { swap: true })` keeps the
  address a swap pays out of the send log, whatever the outcome. That address
  is the swap network's of the hour, not someone the user chose to pay:
  logged, it would read "you've paid this address before", be offered for
  naming as a contact, and silence the lookalike warning for an address that
  rotates.
- **No Speed up.** The network follows one transaction id, so a swap's
  transaction is never replaced. It doesn't signal replace-by-fee, so
  Activity never offers Speed up for it (check-txv2 S15b), and the Speed up
  screen refuses a transaction that has a swap record.

## 9. What leaves the device

Each request carries what every web request does: the IP address and the
browser type. Beyond that:

| When | To | What |
| --- | --- | --- |
| The form opens | a swap server | nothing of the wallet's: the pool list, the address list and the network's settings |
| A quote on the form, asked again every 20 seconds while the form shows one (or the error the last ask ended in) and the page is visible | a swap server | the two coins, the amount, the fee name and rate. No address |
| Preparing the review | both swap servers | nothing of the wallet's but the fee name: the address list, the vault list, the settings, the network's height and the fee name's record; and to one of them the pool list and a quote request that now includes the wallet's own receiving address on the other chain |
| Preparing the review | the price services | the two coins' symbols |
| Sending | the coin's own data services | the signed transaction, as for any send |
| Afterwards, while a swap is followed (§7) | one swap server, or both | the swap's transaction id |
| If a swap seems never to have arrived, or is sent again after the network reported it | the coin's own data service | the same id, as for any send that is still in flight |

The swap itself is an ordinary public transaction, and it carries its
instruction in the open: the coin asked for, the receiving address, the least
accepted and the fee. Anyone can therefore see which address a swap pays. Its
change returns to the address the first coin was spent from, so that address
is used again (§11). [PRIVACY.md](../PRIVACY.md) says the same in its own
words.

One link leaves the wallet only when a person opens it: the swap network's
public tracker (a page on thorchain.net, by the swap's transaction id),
offered where the wallet can tell no more itself: for a swap unfinished after
24 hours, and for one it could not find whose payment is in the history all
the same. The wallet itself asks that site nothing, and it is not in the
CSP's host list.

## 10. Screens

The first three are the Swap button on a card, the form and the review
(`src/components/XSwapModal.tsx`). They show whenever `xswapOn()` is true,
as in 2.9.0. The button
is offered only on a seed account's Bitcoin, Dogecoin or Litecoin card in
real mode. What they hold to:

- The destination is chosen from the coins offered. There is no address
  field, no contact picker and nothing to save as a contact; the address
  paid is the wallet's own, shown in full on the review.
- The coins not offered are named, one line for each reason. The swap
  network's reasons come first ("Not available right now: … The swap
  network has paused them for now."). Then a network the wallet shows but
  has no address for yet, because its part of the wallet (the Ethereum-style
  networks, Solana, TRON) loads after the dashboard: "Not listed: … The
  wallet is still loading that network." while it loads, and "… The wallet
  couldn't load that network. Reload the page." when it failed to load.
  Last, a network the user hid in Settings: "Not listed: … That network is
  hidden in Settings, under Networks shown; show it there to swap to its
  coins." These three go by how many networks the coins named are on, not
  how many coins: TRX and USDT on TRON are one network, and coins on several
  read "their networks" ("Their networks are hidden in Settings, under
  Networks shown; show them there to swap to their coins."). The hidden line
  speaks of the setting, never of what the dashboard shows, since a Ledger
  card still shows on a network Settings hides and a swap never pays a
  Ledger account; it is given only for a network Settings really hides. A
  coin whose address arrived after the list was asked for gets no line, and
  the list is asked for again. If that second ask fails, the list on screen
  is not kept: the screen shows why the list couldn't be had (with no
  answer, "Couldn't reach the swap network right now. Nothing was sent; try
  again in a few minutes.") and Try again, and the coin and the amount
  already chosen stay for when the form comes back. A second ask that
  fails when no coin left out has gained an address since (only a new
  receiving address for a coin already offered, say) leaves the list on
  screen as it was.
- The form holds every quote to the same rules as prepare (`checkQuote`,
  `checkPrices`), so the cap, the least amount, the cost limits or a missing
  price show before Continue. Prepare asks again, with fresh prices and both
  servers, and decides.
- The form's quote is asked again every 20 seconds while the page is
  visible, and so is a quote that failed (the network unreachable, a pause),
  for the same coin and amount: the form comes back by itself once the
  network answers. Until the audit of 2026-12-16 a failed quote was never
  asked again without an edit.
- The form and the review both state the fee: "Includes a 0.5% Kailah fee,
  collected by the swap network." The review itemizes it beside the swap
  network's own fees and the coin's network fee.
- The share of the swap the quote's fees take (Kailah's and the swap
  network's) is "Swap fees about …%" on the form and "Swap fees" on the
  review, never a total: the coin's own network fee is paid on top, out of
  what is sent (up to 5% of it, §5), and the form doesn't know it yet, so
  the form says it comes on top and the review shows it in its own row. The
  rate warning compares the quote with what is sent, neither of which holds
  that fee, so it says "after the swap network's fees and Kailah's" (it said
  "Total cost" and "after every fee" until the audit of 2026-12-16).
- The form and the review both show "at least": the least a swap can pay
  under the limit (§4.3), with the line that if the swap network can't reach
  that figure it returns the coins, less its fee. A new swap is one piece,
  so no screen speaks of parts for it. The form works its figure out with
  the same two functions as the review, from the limit before the
  instruction's cut, so the two differ only by that cut.
- The review also shows what is expected, the address to be paid and the
  refund address in full, what the network would keep of a refund, and this
  notice:

  > This swap goes through THORChain, a separate network that Kailah does not
  > run. Your coins leave this wallet when you send. The network pays you on
  > the other chain, usually within a few minutes. If it cannot finish, it
  > returns your coins, less network fees. If the network stops, your coins
  > can wait there until it starts again: in May 2026 it was robbed of about
  > $10.7M and stopped for over five weeks.

- A quote more than 3% under the wallet's prices shows a warning with the
  figures and a box to tick, on the form and again on the review.
- A screen reader hears the form's verdict once each time it changes kind
  (audit 2026-12-16), through one live region that stays in the form: "A
  quote is ready. Its figures are under You receive.", that it comes with a
  warning about its rate, or a refusal or an error in the module's own
  words. A refresh that moves only a figure says nothing. Continue, while
  it is off, is described by the words on screen that say why: the
  amount's, the reason under "You receive", or the warning and its box. On
  the form the warning is a group named by its headline, not an alert,
  which was spoken again, whole, at every refresh that moved a figure; on
  the review, which doesn't change, it stays an alert.
- A review runs out a minute after the wallet began asking where to send
  the swap (`goodUntil`, §4), and part of that minute is spent preparing. So
  the review counts down the time really left ("This review is good for
  another … s.") and names no figure of its own. Confirm stops three seconds
  before the end, so a press is never raced by the module's own refusal. At
  zero the review says it has run out and points back for a fresh quote; a
  press that beats the count, and Back from a review that has run out, go
  back to the form with a note ("That review had run out …") and a fresh
  quote.
- A screen reader hears that time too (audit 2026-12-16). The review takes
  the focus when it arrives (the Continue pressed is gone). The countdown is
  a timer, which is never spoken, so a live region of its own beside it
  says three things, each once (`reviewSays`): "The review is ready. It can
  be confirmed for another … seconds."; "Less than 15 seconds are left to
  confirm this swap."; and that it has run out. Its first words go five
  seconds on, so no old figure stays there. At zero the focus moves to Back,
  since Confirm can't be pressed. Preparing and sending are status regions.
- A message from the swap module, the builder or the broadcast is shown as
  it is, and the screen adds no "nothing was sent" of its own. After a
  failure with no clear answer, Retry hands over the same prepared swap, the
  same bytes. When the wallet itself stopped a try (§8), for instance for
  another payment started recently, the way on is a new review, never
  Retry: "Review again" goes back to the form for a fresh quote, and
  Continue runs the in-flight check, the fee name's check (§4.5) and a
  fresh scan again.
- After a send, the progress screen shows the swap's status from its record
  and the transaction's id with "Copy transaction id": the signed
  transaction's own id (§8), which the record is filed under and the swap
  network's tracker knows. Its last line goes by where the swap stands
  (`xswapCloseLine`): under way, "You can close this. The swap carries on,
  and Activity shows where it is. If the wallet locks, checking picks up
  when you unlock."; paid, returned or part paid, "You can close this.
  Activity keeps this swap's record."; not paid out, the same and that the
  wallet keeps checking it; not found, "You can close this. If the swap
  turns up after all, Activity will show it." Until the audit of 2026-12-16
  a paid or returned swap was told it "carries on".
- When an earlier payment turns out to have gone through after all and it
  was a swap, the notice says "Your earlier swap went through" and the
  button that goes on regardless says "Swap anyway". Its last sentence says
  what going on does there (`landedAfter`), since a swap repeats no payment
  and a send repeats no swap: on the swap screen, after a send, "A swap
  doesn't repeat that payment; go on only if you still want to swap.", and
  after a swap, "Swapping again makes a second swap; only do that if you
  mean to."; on a send form after a swap, "A new send doesn't repeat that
  swap; go on only if you mean to make this payment." Only a send form after
  a send keeps "Sending again would pay a second time" (audit 2026-12-16).
- Screens say "the swap network", and never the technical words for the
  instruction or for the address a swap pays.

These work whether or not swaps are switched on, since they read only the
records (`src/components/xswapwords.ts`, `XSwapStatus.tsx`, `TxRow.tsx`,
`TxDetailModal.tsx`):

- Activity names a swap's row from its record: "Swapping to …", "Swapped to
  …", "Swap returned", "Swapped in part", "Swap not paid out". A refund's or
  a payout's own incoming row, matched by the id the record holds, reads
  "Swap returned" or "From your swap". These are labels and nothing more:
  they never make an address trusted.
- A swap's details show its steps (Sent, Seen, Swapping, Paying out, and
  the ending), one sentence on where it stands, and the payout's or the
  refund's id once known. The address it paid is shown shortened, as "the
  swap network's address", with no copy button and no contact name: a plain
  send to it carries no instruction and would be lost.
- A swap the wallet could not find (§7) is never called "not sent", and no
  sentence says nothing left the wallet: the signed payment stays valid
  while its coins are unspent, so that can't be known from here. Its status
  reads "The wallet couldn't find this swap on the network. It most likely
  never went out, and the wallet keeps checking." (or, once a later check
  has settled it, that the later check found the same). When such a swap's
  payment is in the history all the same, its row reads "Swap to …", with no
  word on how it went, and its details say what the wallet knows and link
  the tracker.
- A swap unfinished for more than 24 hours says so, by where it stands.
  "Your coins wait there until it carries on" is said only of a swap the
  network holds and has not swapped; of one it has only noticed, or is
  paying out, the note says the wallet can't tell why and points at the
  tracker; of one it has not reported at all, that the payment may still be
  waiting to confirm. Each links the tracker. Past 30 days the note is
  instead "The wallet now checks this swap only when you unlock it. The swap
  network's tracker shows where it stands."
- Speed up refuses a swap's transaction: "A swap can't be sped up: the swap
  network follows this exact transaction."
- A send form that waits for a swap still on its way names it "swap from …
  ago", never by the address it paid.
- The CSV export (`src/lib/csvexport.ts`) types the payment that started a
  swap `swap` and writes "THORChain swap to …" with the coin's name where
  the counterparty goes, never the address it paid. A row that arrived is
  exported as any other.

## 11. Invariants this keeps, and the two it bends

Kept:

- Amounts are `bigint` everywhere; no float in money math.
- Only this wallet's keys sign, and only the one transaction. No token
  approval is ever asked for.
- The strict CSP: its host list grows by exactly the two servers, in both
  header files, and PRIVACY.md names them.
- First load stays split. `xswap.ts`, the one module that calls the swap
  network, loads with the swap screen. What the dashboard and Activity need
  (the fee, the table of coins, the records) is in `xswapcfg.ts` and
  `xswaplog.ts`, which import no engine, no transaction builder and nothing
  that calls a network (check-contacts G7 and check-xswap K walk the import
  graph).
- Erase clears every `kailah.*` key: the records live under `kailah.sec.*`.
  An erase made by 2.8.2 or earlier, in a web tab left open across the
  update, removes only the names that build knows and leaves the record of
  swaps, still encrypted; a 2.9.0 window that hears of it only locks.
  PRIVACY.md says so, and to reload such a tab before erasing.
- The lookalike check trusts only the send log and the contact book. A swap
  adds to neither.
- Every broadcast is recorded before it goes out, and a retry sends the same
  bytes.
- Ordinary sends are byte for byte what they were.

Bent, for a swap's transaction only:

- **Change returns to the address of the first coin spent**, not to the next
  unused change address. The swap network refunds to that address and its
  documentation asks for change there. The cost is privacy, not safety: that
  address is used again, in public.
- **No replace-by-fee signal and no Speed up.** A swap whose transaction is
  stuck waits; it can't be bumped.

## 12. Testing

### Offline (CI)

`scripts/check-xswap.mjs` runs on answers recorded from the network
(`scripts/fixtures/thorchain-answers.json`: 2026-12-08, with five quotes for
a swap in one piece and two name lookups added on 2026-12-09) and a fake
network. It was written from the rules and the recorded answers, not from the
code, as a second opinion with its own sums. The fake network answers the
wallet's one-piece question with a quote recorded that way, or with one
recorded the older way only where the network's own answer said it would run
the swap in one piece anyway. It proves:

- **A.** The address paid is worked out by the wallet from the network's key
  and is the address both operators list for it (27 of 27, twice).
- **B.** It is paid only when both operators **name** the same key, both list
  it as active with that address, and neither reports either chain stopped:
  one silent, a key missing or retired, another address, another key (a good
  one too), a halt, or an answer that is no list refuses. The figures beside
  the key are the cautious reading of both answers. The network's settings
  can pause payouts or flag a key, by exactly the names the network uses and
  no look-alike.
- **C.** The instruction is the wallet's own: each coin's text, 80 bytes at
  most, a swap in one piece, a limit rounded down and never 0, a token named
  so that the network can only read it as the pool meant (a deeper look-alike
  refuses), nothing but printable ASCII, and it reads back. Each coin fits
  the fee names §3 says it fits and refuses every longer one, and no
  instruction is built for another network's address or at a fee rate over
  10%, whoever asks for one.
- **D.** The transaction: the network's address first, change back to the
  first input's own address, the instruction last, final sequences, on all
  three coins; confirmed coins only; and a changed output, amount,
  instruction or sequence shows in what the wallet reads back.
- **E.** The limits: the least amount (never under the network's dust limit
  as the wallet holds it), what a refund would cost, the quote's cost,
  Kailah's fee being the 0.5% disclosed (within rounding), the quote's age,
  the limit written and the least a swap can then pay (held to the suite's
  own model of the network's order and rounding), the fee name's record as
  both operators give it (whose it is, the one address it pays, its payout
  coin or none, its lease against the higher height), the miner fee rate, and
  the wallet's own prices (worth, floor, ceiling, warning, a missing price).
- **F.** Progress is read by rule, never by position: every recorded answer,
  the fee's own transfer first or last, both endings, stages left out.
- **G.** The record: ciphertext at rest, gone on lock and erase, every row
  checked on the way back in, nothing written after a lock, another window's
  row kept, a state that never goes back, finished rows left alone,
  unfinished rows never pruned.
- **H.** The whole path over a fake network: what is signed; the order of the
  questions and the review's clock; the second look at one named block; the
  record made and stored before anything is sent; a refusal undone; a lost
  answer kept and sent again as the same bytes; a later try's ten minutes,
  and what it does by where the record stands; a record another window's
  write took off the disk put back from the in-flight ledger; nothing in the
  send log; "could not be found" only when both swap servers and, twice, the
  coin's own service say so, half an hour after the **last** try; one swap
  server alone unable to call a swap not found or finished with nothing paid,
  to move a row out of either, or to touch the in-flight ledger; both endings
  left, and settled for good only by a check two weeks on; each swap asked
  about at its own pace, four to a round; and what a swap costs the coin's
  own data service, counted over the suite's clock. Also: a payment another
  window started during the review stops a first Confirm, and every later
  try (in words that claim nothing of its earlier try), even after a
  further Continue has cleared it from the ledger, or in the moment between
  the check and the ledger's record, and whatever the device's clock says,
  also after the browser refused this window's record of an earlier try;
  a Retry is not stopped by the swap's own earlier tries, and its write to
  the in-flight ledger keeps what other windows wrote there meanwhile; an
  old flagged entry of the swap is asked about before a try and dropped
  when the network doesn't show it; the ledger's gate is the seed
  account's on the coin swapped from; the live
  suite reads an answer as the wallet does; the id handed back is the
  signed transaction's; prices
  are read again once the clock is set back, by as little as a millisecond,
  and are kept only while under a minute old by the page's steady clock
  too, as the price history is at ten minutes; and a lock, or an erase and
  another wallet's restore, landing in the middle of a round of checks, of
  a Retry or of the ledger's re-read asks nothing more and writes nothing.
  From the audit of 2026-12-16: the screen's read of the fee name's record
  asks both servers' records and heights and nothing else; and a first
  server that lags can't hold a swap an hour old back, since the second is
  asked too and the reading furthest along moves the row.
- **J.** The modules' own rules: who may call the network, who imports what,
  the constants.
- **K.** The screens' wiring. The module that calls the swap network loads
  with the swap screen and with nothing the unlocked wallet loads at once,
  and the swap screen brings no engine (the import graph, walked from main,
  Shell and App, and from the swap screen). The screen is a lazy chunk in a
  boundary of its own. The Swap button shows only with swaps on, in real
  mode, on a seed account's real Bitcoin, Dogecoin or Litecoin card. The
  screen has no address field and no contact component, is handed the
  wallet's own addresses, the networks Settings shows and where each part of
  the wallet that loads later stands, and passes Kailah's fee as
  `xswapFee()` puts it together. Retry sends the same prepared swap; a
  review that has run out is not sent, by the module's own deadline less a
  margin. The fee name's record is read after the in-flight check and
  before the scan.
  The status watcher is run for real, over a page with a clock and timers the
  suite holds: it asks nothing with no swap to follow, while the page is
  hidden or in practice mode, stops when the wallet locks, and never asks a
  hidden network's data service. It has no pace of its own: its one timer is
  set to the time the status check names, and to none when the check names
  none (a swap over 30 days old). A wallet whose only swap is one it could
  not find is still watched; a swap put back to `sent` makes a check due at
  once; six swaps due are asked about four and then two; a swap that ends
  twice is told to the dashboard twice; a check that fails is tried again 30
  seconds on.
- **L.** The words: the fee sentence built from the constant, on the form and
  the review; the review's notice word for word, here and on the screen;
  every row title and status line; a swap the wallet could not find claiming
  neither "not sent" nor an outcome; the note on a swap that is taking long,
  by where it stands, with the tracker; none of the technical words in
  anything a screen can show; the address a swap paid shown short with no
  copy button, and never in the history export; both of the wallet's own
  addresses in full on the review; every figure in the units of the coin it
  belongs to; a network still loading never said to be hidden in Settings;
  Speed up's refusal; "swap from … ago" on the send forms. From the audit of
  2026-12-16: no figure called a total that leaves out the network fee; the
  progress screen's last line by where the swap stands; what going on does
  after an earlier payment went through; a failed quote asked again; and
  what a screen reader hears of the form's verdict and the review's time.
- **M.** The store description names the swap and the fee at the rate the
  wallet charges and still keeps the store's keyword limits; from 2.9.0, the
  release that ships the swap, the privacy disclosure in the listing notes
  no longer calls it unreleased (before it, the notes held the description
  back).

K, L and M read the screens as text, except the watcher and the review's
countdown with its live region (K8, K7e), the status display (L5b), the
history export (L7b), the error step (L13) and the form's lines for coins
not listed (L14), which are run, and the words a screen chooses by state
(L11, L13b, L18, L19), whose functions are run. Each of their cases
was seen to fail on a broken copy of the tree before it was trusted. They pin
lines, so a screen that is reworded or rewired on purpose changes its case in
the same commit.

`scripts/check-xswaplog.mjs` holds the record store's rules on a fake browser
storage, each seen to fail on a broken copy of the module first: every move
the table allows and none it doesn't (all 81 pairs); the status check's three
notes, and what a build that doesn't know them does to them; a write
cancelled in the same turn when a send of that swap is under way; `lost` back
to `sent` by `reopenXSwap` alone; followed rows, and pruning that never drops
one; rows this build can't read kept through every write and never recorded
over; a list a newer version wrote, shown and written by nothing; and two
windows run as two copies of the module on one storage, with what each keeps
of the other's writes and what is still lost when two writes cross.

Beside them: check-txv2 Case S (the builder alone: order of outputs, change
at the dust limit and under it, the fee ceiling and its advice by cause,
confirmed coins, a coin listed twice, an address read only from the exact
script, every tampering caught by `assertSwapTx`) and Case CB (ordinary sends
unchanged, byte for byte); check-pending U (a swap's deposit is held like any
send and never reaches the send log, on every outcome of a broadcast);
check-headers B3c, B3d and B6 (the hosts) and E9 to E9q2 (how the health check
reads the swap servers' answers, with a server whose copy of the chain is
behind read as no answer, as the wallet reads it, in E9d2; and that it asks
each of them every call from all three places the wallet runs, in E9q, and
E9q2 running the whole probe offline); check-contacts G7 and G7d (the import
graph) and G10c to G10f (a swap's row and details carry no contact name, the
address it paid has no copy button, a row the network paid or returned is a
label and nothing more, and nothing that shows a swap writes the send log or
the contact book).

### Live, read-only

`scripts/check-xswaplive.mjs` asks the two servers now and hands what they
say to the same functions the offline suite tests, so a change on the
network's side shows there before it shows in a wallet: both servers answer
every call a swap makes, with JSON a browser may read; the network's settings
come as one list that still holds names the wallet reads for a pause of
payouts; the two vault lists agree, and the wallet's own derivation gives
every Bitcoin, Litecoin and Dogecoin address they list; `pickVault` pays only
a vault both servers name today and refuses when each names a good one and
not the same; asked for the address list of one named block, the higher of
their two heights, the two name the same vault; the pool list holds every
pool the wallet names, and each coin's instruction fits and lands on its pool
among today's pools; a one-piece quote for each coin a swap can start from
adds up and itemizes the 0.5% fee, the limit the wallet would write sits
under what the quote's own figures would pass, and the least payout it then
states is the quote less 1%; the fee name's record reads from both servers
against both heights, and the rule puts swaps on hold with any one of its
facts changed; an id the network has never seen reads as "never seen". It
sends plain `GET`s to the two servers and nothing else (about 41 in a run,
and it stops itself after 56), with the public BIP39 test vector's addresses
and a stranger's public fee name. The owner and the addresses of that name's
record are read from the network in the run and the fee is built from them;
none is written in the suite or sent in a request. One quote (D9) is asked
with the wallet's own fee name, klh, and held to the wallet's own
`checkQuote`: the network must itemize Kailah's 0.5% for it. It never calls
`prepareXSwap` or `sendXSwap`. A server that is down or busy, two servers a
vault change apart, or a coin the network has halted is a SKIP: the wallet
refuses or waits then, which is not a fault in it. A refusal is read as the
wallet reads one: only a 4xx in the network's own form (JSON with a numeric
code and a message, other than a server saying its own copy of the chain is
behind) is the network's refusal, and it can fail a check, which then says
what the wallet does with it. Any other 4xx, such as a gateway's page, a
proxy's "bad request" or a bot check, is a server not answering, a SKIP, as
it is no answer to the wallet, which then asks the other server. Where a
swap needs both servers, `check:health` below fails a gateway's or a
proxy's page; a bot check, or a page that asks to try again, it reports as
a note and passes, as it does for every service. The suite's first case
holds the two texts it reads refusals by to the wallet's own, and the
offline suite holds the reading itself: check-xswap H8g lifts the live
suite's `outcome()` from its text and hands it the answers the wallet gets
through its first server, and each must read as the wallet reads it.

`npm run check:health` gives each of the two servers the eight calls a swap
makes (the address list, the vault list, the pools, the network's settings,
the block height, the address list as of a block named by number, a
one-piece quote, a swap's progress), as a browser would send them. A swap
needs both servers, so this is the one job where a single server giving no
usable answer fails the check; one that answers but can't do the work fails
it as everywhere, and a settings list with none of the names the wallet
reads, or a named block answered with another block's list, is that. A
server saying its own copy of the chain is behind is read as the wallet
reads it, as no answer: from the website's origin, that answer on both
tries is a server giving no usable answer, and fails the check as a server
error does. A
server that is busy or behind a bot check is reported and passes, since that
can be the machine asking. So are a coin or a pair the network itself has
halted, payouts it has paused on Bitcoin, Dogecoin or Litecoin, and two
servers listing different active vaults. `XSWAP_NAME` is set (§6), so each
server is also asked for the name's record: the check fails when the wallet's
own `checkFeeName` refuses what the two answered, and a registration that
ends within 60 days is reported. A build with the name empty asks nothing
about it. Each of those calls, the name's included, is sent again from the
mirror's origin and the extension's (the first round came
from the website's), and the check fails when a browser at any of the three
would be refused one of those answers; a server too busy to answer there,
or saying there that its copy of the chain is behind, is reported, with
what went unchecked. "Browsers at … are refused" is said only of an answer
a browser there may not read, or of a 4xx that isn't in the network's own
form; a refusal in the network's own words that it may read, one the call
doesn't expect, still fails the check, named as that. Every other service
is checked from the three origins on its first call only.

Nothing live signs, records or broadcasts, and no test moves real coins.

### What only real swaps prove

The first real swaps of this wallet (2026-12-17 and 2026-12-18, "First
real swaps" below) showed each item below, apart from what is marked untried.
Strangers' swaps, read from the network's public records on 2026-12-16
(read-only, nothing sent), did each of them the way the wallet expects;
what they show is given under each item.

- That a transaction in exactly this layout is seen by the swap network and
  paid: on each of the three chains, with and without a change output, and
  with the instruction pushed as this wallet pushes it. The first real swaps
  showed it from all three chains with a change output and an instruction
  under 76 bytes in a direct push (each named its coin by the network's
  short code); **a deposit with no change output, and an instruction of 76
  to 80 bytes pushed the long way (every swap into USDC or USDT writes one of
  80), are still untried with this wallet.** Strangers' deposits
  of exactly this shape (the network's address first, change back to input
  0's address, the instruction last in one push, every sequence final,
  locktime 0) were seen and paid on Bitcoin, Litecoin and Dogecoin, with and
  without change, and with instructions of 76 to 80 bytes pushed the long
  way; across 55 deposits the instruction the network read was the text on
  the chain in all 49 that had one.
- That a swap written as one piece pays no less than the "at least" the
  review showed. Each paid first real swap (six; the four forced returns
  paid nothing) got more than the limit its instruction wrote, and the "at
  least" is always under that limit (leastPayout); the two "at least"
  figures noted from the screen were under their payouts as well. The
  wallet's two figures follow the network's source, 98
  recorded swaps of strangers, and 250 more one-piece swaps read on
  2026-12-16 (with a limit and a fee name, paid in all eleven coins the
  wallet offers): none paid less than the wallet's least payout, and two
  that paid under their own limit confirm the order the wallet assumes
  (the limit is tested before the fee name's share comes off).
- Where a refund lands and what it costs. The code expects it at the address
  of the first coin spent, less the source chain's payout fee. The first
  real swaps' four forced returns (a one-off build that doubled the limit;
  three from Bitcoin, one from Dogecoin) came back there, less the network's
  fee; no return from Litecoin was made. In 179 of 179
  strangers' refunds of Bitcoin, Litecoin and Dogecoin deposits (2026-11-27
  to 12-16) the coins went to input 0's address, and the cost was exactly
  the payout fee at the block the refund was made in. That fee moves: on
  Bitcoin it went from 982 to 2,449 satoshis in 31 minutes on 2026-12-16,
  so a refund can cost several times the figure the review showed (the
  review says so); Litecoin's and Dogecoin's moved by about a third.
- A payout to a TRON or Solana address that has never been used. The first
  real swaps paid SOL and TRX to never-used addresses; **USDT paid to a
  never-used TRON address is still untried with this wallet** (its flat
  payout fee of about 3 USDT took a swap of about $75 to stay under the
  wallet's 5% limit on 2026-12-17). Strangers' payouts reached never-used SOL, TRX and USDT-on-TRON addresses in full on
  2026-12-16, at the usual payout fee; the network itself drops a SOL or TRX
  payout under 0.001 SOL or 0.1 TRX, far under the wallet's least amounts.
- That Kailah's fee arrives where the name's record says. Each paid swap's
  fee arrived in RUNE at the pinned paid address, at about 0.5% of the
  payout; the returned ones carried none. Strangers' fee
  names were paid in RUNE in the swap's block or the next, at their rate of
  the whole amount the swap made.

The three untried shapes rest on strangers' swaps alone, and the swap is
new: start with small amounts.

### First real swaps (made 2026-12-17 and 2026-12-18)

This code had to take in the secure store's fix of 2026-12-09 before the
constants were set, and did on 2026-12-11: a re-read never undoes this
window's own write. Without it, a re-read of the in-flight ledger that is
still decrypting when the same window marks an ordinary send's lost answer
as failed put the older copy back, without the mark. A Retry of that send
that a node then refused read as "Nothing was sent" and dropped its entry,
although the first try may have gone through, and the next send was not
held for it. Without swaps that took two windows, since only a form the user
opened re-reads the ledger. The swap's status check re-reads it in the
background, so with swaps on it could happen in one window.

Then small amounts, one at a time, with the fee name registered and the
constants set, from a local build of the release candidate:

1. One swap from each of Bitcoin, Dogecoin and Litecoin to another coin.
   Check on an explorer that the transaction has the vault at output 0, the
   change (if any) back at the first input's address and the instruction
   last, that Activity follows it to "Swapped to …" with the payout on the
   destination card, that the payout is no less than the review's "at least",
   and that the fee reached the address the name's record pays.
2. One swap the network returns. The wallet's screens can't produce one,
   since its rules refuse a swap whose limit can't be met: it takes a
   one-off local build, never a released one, that writes a limit above what
   the swap can make. Note where the refund arrives and how much the network
   kept, against what the review said, and that Activity ends on "Swap
   returned".
3. One swap to a TRON address and one to a Solana address that have never
   received anything.
4. Lock the wallet while a swap is under way, unlock, and check that
   progress picks up from the record.

All four were done on 2026-12-17 and 2026-12-18. Six swaps were paid: two
from Bitcoin and one each from Dogecoin and Litecoin into another of the
three, and two from Litecoin, into SOL and TRX at addresses that had never received
anything. Each deposit had the network's address first, the change back at
the first input's address and the instruction last, under 76 bytes; each
payout was above the limit its instruction wrote, so above the review's "at
least" (the two figures noted from the screen were under their payouts
too); each fee reached the address the name's record pays, at about 0.5% of
the payout, in RUNE. Four forced returns, three from Bitcoin and one from
Dogecoin, came back to the first input's address less the network's fee,
with no Kailah fee; the last one's Activity row was seen to end on "Swap
returned", and the review's figure for that cost wasn't noted, so the two
weren't compared. Activity followed the swaps that were checked on screen to
their end, their destination cards showed the payouts, a lock and unlock
in the middle of a swap picked its progress back up, and the network's
address showed nowhere as paid before or as a contact. Dogecoin's first try
was refused before its review, with nothing sent: its data service's hourly
budget was spent, so the form's "try again in a few minutes" meant up to an
hour. Not tried: a deposit with no change output, a swap into USDC or USDT
(an 80-byte instruction, pushed the long way), and USDT paid to a never-used
TRON address.

Anything that differs from this document is a finding: fix the code or the
document, with a recorded answer added to the fixtures.

## 13. Out of scope, and the path for each

- **A swap that starts from an Ethereum-style, Solana or TRON coin.** Each
  would be a different transaction with its own checks. On the Ethereum-style
  networks a token would also need a token approval, which this wallet never
  signs.
- **Ledger accounts.** `buildSwapTx` signs with the seed's keys. A Ledger
  path needs an unsigned planner for this shape beside `prepareTxV2`, an
  emulator case for each app in `check-hw`, and an answer to what each device
  shows for an `OP_RETURN` output and for change that goes back to the first
  input's address. See [hardware-signing.md](hardware-signing.md) §11.
- **Practice mode.** The builder refuses a test network, and the servers
  named here serve the main network only.
- **Arbitrum, USDC on Solana, USDC on BNB Chain.** The swap network doesn't
  serve Arbitrum and has no pool for USDC on Solana (2026-12-08); USDC on
  BNB Chain has a pool and is left for a later version. A coin is added as
  a row of `XSWAP_ASSETS`, and retired by no longer offering it, never by
  deleting its row: a record names its coin by that row's id.
- **A larger cap.** It waits for a proof of the vault from the network's own
  signed blocks, in place of two servers' agreement.
- **A swap in several pieces.** One piece costs a little more in price on the
  thinner pools (§3). Letting the network split a swap would bring back the
  ending "partly paid, partly returned", for which the least payout no
  longer holds as a whole; it would need its own rule and its own words.
- **Another destination address.** A swap pays the wallet's own address and
  no other. Paying someone else through a swap would first need the send
  forms' checks on that address (the lookalike warning, contacts, the note
  on who it is).

## 14. Found while building and in review (2026-12-08 and 2026-12-09)

- **The limit is tested before Kailah's fee comes off.** A limit of "the
  quote less 1%" lets a swap pay 1% less and the fee less again. The limit
  and the least payout are two figures, and the screens show the second
  (§4.3).
- **A flagged vault still reads "active".** The vault list goes on showing a
  vault the network has marked compromised or insolvent; only the address
  list leaves it out. Both servers must name the key (§4.1).
- **The vault named moves by the block.** Two honest servers a block apart
  name different good vaults now and then. One named block settles it, or
  nothing does.
- **A pause of payouts is not in the address list.** It is a setting, and a
  swap sent during one waits in the network. The settings are read too.
- **A name the network doesn't know answers 400, and one that has run out
  answers 200** with a record that has nothing in it. Neither is silence, and
  a name that answers is not yet the wallet's: the record is held to what the
  wallet has written down (§4.5).
- **"Not found" after half an hour was not the end.** About one Bitcoin block
  in twenty takes over half an hour, and a node keeps an unmined transaction
  for two weeks. A swap called not found is asked about again and can be
  found (§7).
- **One coin, listed twice.** A data service's answer of two lists joined can
  name one coin in both. The builder and the review's check read one list in
  which it is one coin (§3).
- **A second server that wasn't one.** The first candidate for the second
  host relayed the first operator's own answers. Two answers from one
  operator prove nothing, so it is not used, and check-headers B6 keeps it
  out.
- **A halted pool still reads "Available".** Both the status and the halt
  flag are read.
- **A quote names another vault.** The address list and a quote named
  different active vaults in the same minute. The quote's address is never
  compared with the wallet's.
- **A quote answers for an amount it won't take.** It returned 200 under its
  own recommended minimum. The wallet applies the minimum itself.
- **A quote's own instruction is no model.** Asked with the pool's full
  name, it named the coin by ticker alone and set a minimum of 0. Neither is
  used.
- **The first payout listed is the fee's.** With a fee, the status lists the
  fee's own transfer first. The payout is picked by chain, address and note.
- **Two sends of one swap at once.** Run side by side, the second call found
  the first one's record in memory before storage had answered for it and
  broadcast at once: with a browser that refused the write, a swap went out
  while the first call reported "nothing was sent" and took the record back.
  Found by test; a second call now joins the first.
- **A retry's refusal took the record back.** A refusal of a later try says
  nothing about the first, which may have gone out. Only the try that made
  the record can be told "nothing was sent" and lose it.
- **A write that crossed a re-read vanished.** The store's re-read put an
  older copy over a row written in the same moment, and a change built on
  that copy took the row off the disk. Found by test; an update now reads
  again whenever one of this window's own writes crossed the read.

A second review, on 2026-12-09, found:

- **A payment started during the review.** The in-flight check ran before
  the review only, so a payment another window sent in that minute could
  share a coin with the swap, and the swap, at a higher rate, could replace
  it. A first try now reads the ledger again and refuses (§8).
- **The id shown was the data service's.** The progress screen showed, and
  looked the record up by, whatever the data service answered to the
  broadcast. It is the signed transaction's own id now (§8, §10).
- **A clock set back froze the prices.** A price read while the clock ran
  ahead still counted as under a minute old once the clock was put right,
  and the cap and the floor were judged by it. A price dated after the
  clock was then read again, but only until the clock caught up with it;
  since the third review (below) a price is used again only while it is
  under a minute old by the page's steady clock too (§4.3).
- **"Hidden in Settings" for a network still loading.** The form said the
  user had hidden networks whose part of the wallet hadn't loaded, or
  couldn't. It now says which (§10).
- **The wait after "couldn't tell" lasts one unlock.** The documents said a
  day; the wallet keeps that wait in memory, so each unlock may ask once
  more (§7).
- **The in-flight ledger's re-read in one window.** The status check re-reads
  the ledger in the background, which lets a known race in the secure store
  happen in one window. Its fix had to come before the swap was switched on
  (§12), and came in on 2026-12-11.
- **Two checks that didn't check what they said.** The live check read a 4xx
  otherwise than the wallet does, and the health check asked from the
  extension's origin about one call of the eight. Both now do what §12 says.

A third review, on 2026-12-09, found:

- **The check at Confirm missed a payment already cleared.** It reads the
  in-flight ledger, and another form's check drops an entry the network
  shows. A payment another window made during the review, followed by one
  more Continue on the same account and coin, was therefore not caught.
  The fix was a change to the in-flight ledger itself, for every send: on
  2026-12-11 it gained a mark per account that no check clears, which the
  swap's form reads before its check and its Confirm reads again (§8).
- **A swap the wallet could not find skipped that check when sent again.**
  A fresh review that built the same bytes again was not held to it. It is
  now, with words that claim nothing of the earlier try, and a later try
  reads the ledger again before writing its entry, so it no longer erases
  the tries other windows recorded meanwhile (§8).
- **The refusal named the wrong moment.** It said the other payment was
  started while the swap was being reviewed, which isn't always so. It now
  says "Another payment from this wallet was started recently and may spend
  the same coins. The swap wasn't sent; review it again." (§8).
- **A price from a clock that ran ahead came back.** If nothing read it
  while the corrected clock was behind its date, the price counted as fresh
  for up to a minute once the clock caught up, however old it really was.
  The page's steady clock now has to agree, for prices and for the price
  history (§4.3).
- **A list asked for too early could stay on screen.** When the list was
  asked for again after a part of the wallet loaded and that ask failed,
  the old list stayed, leaving coins out with no word and no Try again. It
  now gives way to the error and Try again (§10). The lines for coins not
  listed now go by the number of networks, and the hidden line speaks of
  the setting.
- **The health check failed a server whose copy of the chain was behind,**
  and blamed the browser's permission for it. It now reads that answer as
  the wallet does, as no answer (§12).
